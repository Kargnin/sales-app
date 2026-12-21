import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { config } from '../config.js';

export const firebaseApp = initializeApp({ projectId: config.GCLOUD_PROJECT });
export const db = getFirestore(firebaseApp);

export async function closeDatabase(): Promise<void> {
  try {
    await db.terminate();
  } finally {
    await deleteApp(firebaseApp);
  }
}
