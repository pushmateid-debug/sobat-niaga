import { initializeApp } from "firebase/app";

import { getAuth, GoogleAuthProvider, setPersistence, browserLocalPersistence } from "firebase/auth";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, getFirestore } from "firebase/firestore";
import { getFunctions } from "firebase/functions";
import { getDatabase } from "firebase/database";
import { getStorage } from "firebase/storage";
import { getMessaging } from "firebase/messaging";

const firebaseConfig = {
  apiKey: "AIzaSyCp8Rjx2SuTxNabf51uFjmKHwbJyBgU7Ps",
  authDomain: "sobatniaga.firebaseapp.com",
  databaseURL: "https://sobatniaga-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "sobatniaga",
  storageBucket: "sobatniaga.firebasestorage.app",
  messagingSenderId: "198089863049",
  appId: "1:198089863049:web:15db89ba8985b802ae7b58",
  measurementId: "G-B3DMR942QC"
};

export const app = initializeApp(firebaseConfig);
export const functions = getFunctions(app, "asia-southeast1");
export const auth = getAuth(app);

// Pastikan Auth Persistence diatur ke LOCAL (Tahan Refresh)
setPersistence(auth, browserLocalPersistence).catch((error) => {
  console.error("Gagal set persistence:", error);
});

export const googleProvider = new GoogleAuthProvider();
export const db = getDatabase(app);
// Firestore persistence is shared by all consumers of this instance.
let firestore;
try {
  firestore = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
} catch {
  firestore = getFirestore(app);
}
export const dbFirestore = firestore;
export const storage = getStorage(app);

const canUseMessaging = typeof window !== "undefined"
  && "Notification" in window
  && "serviceWorker" in navigator
  && "PushManager" in window;

let messagingInstance = null;
if (canUseMessaging) {
  try {
    messagingInstance = getMessaging(app);
  } catch (error) {
    console.warn("Firebase Messaging tidak tersedia di browser ini:", error);
  }
}

export const messaging = messagingInstance;