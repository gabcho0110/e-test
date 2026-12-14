import { initializeApp } from 'firebase/app'
import { getAuth } from 'firebase/auth'
import { getFirestore } from 'firebase/firestore'
import { getStorage } from 'firebase/storage'

/**
 * Firebase project: e-test-c57c0 (EasyExam)
 * Values can be overridden per-environment through Vite env vars (see .env.example).
 */
export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY ?? 'AIzaSyDH2OoxMhGtXmVf9I41fi3XNglf6i0eFUc',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ?? 'e-test-c57c0.firebaseapp.com',
  databaseURL: import.meta.env.VITE_FIREBASE_DB_URL ?? 'https://e-test-c57c0-default-rtdb.firebaseio.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID ?? 'e-test-c57c0',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ?? 'e-test-c57c0.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_SENDER_ID ?? '39916018894',
  appId: import.meta.env.VITE_FIREBASE_APP_ID ?? '1:39916018894:web:8daf2270c4832df952c49f',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID ?? 'G-185B5V5PD6',
}

export const app = initializeApp(firebaseConfig)
export const auth = getAuth(app)
/**
 * Firestore database id. The default database is called `(default)`, but a
 * project may instead hold a named database — this one uses `default`
 * (Firestore Enterprise edition). Override with VITE_FIRESTORE_DATABASE.
 */
export const firestoreDatabaseId = import.meta.env.VITE_FIRESTORE_DATABASE ?? 'default'
export const fs = getFirestore(app, firestoreDatabaseId)
export const storage = getStorage(app)

/** Analytics is optional — it fails silently in unsupported environments (SSR, file://). */
export async function initAnalytics() {
  try {
    const { getAnalytics, isSupported } = await import('firebase/analytics')
    if (await isSupported()) return getAnalytics(app)
  } catch {
    /* ignore */
  }
  return null
}
