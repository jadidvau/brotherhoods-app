import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import {
  initializeFirestore,
  getFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  memoryLocalCache,
  doc,
  getDocFromServer,
  type Firestore,
} from 'firebase/firestore';
import { getStorage, type FirebaseStorage } from 'firebase/storage';
import appletConfig from '../../firebase-applet-config.json';

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  firestoreDatabaseId?: string;
}

function resolveFirebaseConfig(): FirebaseWebConfig | null {
  const envKey = import.meta.env.VITE_FIREBASE_API_KEY;
  if (envKey && import.meta.env.VITE_FIREBASE_PROJECT_ID && import.meta.env.VITE_FIREBASE_APP_ID) {
    return {
      apiKey: envKey,
      authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '',
      projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
      storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '',
      messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
      appId: import.meta.env.VITE_FIREBASE_APP_ID,
      firestoreDatabaseId: import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || undefined,
    };
  }

  const raw = appletConfig as Partial<FirebaseWebConfig>;
  if (raw && raw.apiKey && raw.projectId && raw.appId && raw.projectId !== 'remixed-project-id') {
    return {
      apiKey: raw.apiKey,
      authDomain: raw.authDomain || '',
      projectId: raw.projectId,
      storageBucket: raw.storageBucket || '',
      messagingSenderId: raw.messagingSenderId || '',
      appId: raw.appId,
      firestoreDatabaseId: raw.firestoreDatabaseId || undefined,
    };
  }
  return null;
}

export const firebaseConfig = resolveFirebaseConfig();
export const isFirebaseConfigured = firebaseConfig !== null;

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;
let storageInstance: FirebaseStorage | null = null;

if (firebaseConfig) {
  appInstance = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  authInstance = getAuth(appInstance);

  try {
    dbInstance = initializeFirestore(
      appInstance,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
        experimentalForceLongPolling: true,
        experimentalLongPollingOptions: { timeoutSeconds: 20 },
        ignoreUndefinedProperties: true,
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    try {
      dbInstance = initializeFirestore(
        appInstance,
        {
          localCache: memoryLocalCache(),
          experimentalForceLongPolling: true,
          experimentalLongPollingOptions: { timeoutSeconds: 20 },
          ignoreUndefinedProperties: true,
        },
        firebaseConfig.firestoreDatabaseId
      );
    } catch {
      dbInstance = firebaseConfig.firestoreDatabaseId
        ? getFirestore(appInstance, firebaseConfig.firestoreDatabaseId)
        : getFirestore(appInstance);
    }
  }

  storageInstance = getStorage(appInstance);
}

export const app = appInstance;
export const auth = authInstance;
export const db = dbInstance;
export const storage = storageInstance;

export async function testConnection(): Promise<boolean> {
  if (!dbInstance) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  try {
    await getDocFromServer(doc(dbInstance, 'test', 'connection'));
    return true;
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    const code = (error as { code?: string })?.code ?? '';
    // permission-denied on the probe doc confirms live server reachability
    if (code === 'permission-denied' || msg.includes('permission')) {
      return true;
    }
    const isOffline =
      code === 'unavailable' ||
      msg.includes('the client is offline') ||
      msg.includes('could not reach') ||
      msg.includes('unavailable');
    if (isOffline) {
      console.warn('Firestore is temporarily unavailable; operating with cached data until reconnected.');
      return false;
    }
    return true;
  }
}

void testConnection();
