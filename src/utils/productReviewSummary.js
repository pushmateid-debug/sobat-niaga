export function summarizeProductReviews(reviews = []) {
  const ratings = reviews
    .map(review => Number(review.rating))
    .filter(rating => Number.isInteger(rating) && rating >= 1 && rating <= 5);
  const count = ratings.length;
  const average = count ? Math.round(ratings.reduce((sum, rating) => sum + rating, 0) * 10 / count) / 10 : 0;
  const distribution = [5, 4, 3, 2, 1].map(rating => ({
    rating,
    count: ratings.filter(value => value === rating).length
  }));
  const label = !count ? 'Belum ada ulasan'
    : average >= 5 ? 'Sempurna'
    : average >= 4.5 ? 'Sangat Baik'
    : average >= 4 ? 'Baik'
    : average >= 3 ? 'Cukup / Perlu Dicek'
    : 'Buruk / Bermasalah';
  return { count, average, distribution, label };
}

export const formatProductScore = score => Number(score).toFixed(1).replace('.', ',');
