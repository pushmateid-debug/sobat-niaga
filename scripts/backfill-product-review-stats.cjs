// Run against a staging project with application default credentials.
// Without --apply this only reports the number of affected products.
const { initializeApp } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');
const { getFirestore } = require('firebase-admin/firestore');
const { validRating, withRating } = require('../server/productReviewLogic');

async function main() {
  const projectId = process.env.GCLOUD_PROJECT;
  const databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!projectId || !databaseURL) throw new Error('Set GCLOUD_PROJECT and FIREBASE_DATABASE_URL for the intended environment.');
  initializeApp({ projectId, databaseURL });
  const db = getDatabase();
  const store = getFirestore();
  const snapshot = await db.ref('reviews').get();
  const groups = new Map();
  for (const review of Object.values(snapshot.val() || {})) {
    const id = String(review.productId || '');
    const rating = Number(review.rating);
    if (!id || /[.#$\[\]/]/.test(id) || !validRating(rating)) continue;
    const group = groups.get(id) || { count: 0, sum: 0, version: 0 };
    group.count++;
    group.sum += rating;
    groups.set(id, group);
  }
  if (!process.argv.includes('--apply')) {
    console.log('Dry run:', groups.size, 'products with valid reviews.');
    return;
  }
  let initialized = 0;
  for (const [productId, base] of groups) {
    const productRef = db.ref('products/' + productId);
    if (!(await productRef.get()).exists()) continue;
    const statRef = store.collection('product_review_stats').doc(productId);
    const stats = { productId, ...withRating(base, 0, 0) };
    const created = await store.runTransaction(async tx => {
      if ((await tx.get(statRef)).exists) return false;
      tx.set(statRef, stats);
      return true;
    });
    if (!created) continue;
    initialized++;
    // The Firestore projection trigger also retries this update after deployment.
    await productRef.transaction(product => {
      if (!product || (product.reviewStatsVersion || 0) >= stats.version) return;
      const next = { ...product, rating: stats.rawAverage, reviewCount: stats.count,
        reviewRawAverage: stats.rawAverage, reviewStatsVersion: stats.version,
        reviewRecommendationEligible: stats.recommendationEligible, reviewSearchWeight: stats.searchWeight };
      if (stats.shouldSuspend && !product.reviewSuspended &&
          (!product.moderationStatus || product.moderationStatus === 'approved')) {
        next.reviewSuspended = true;
        next.reviewPreviousModerationStatus = product.moderationStatus || 'approved';
        next.moderationStatus = 'suspended';
      }
      return next;
    });
  }
  console.log('Initialized:', initialized, 'products.');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
