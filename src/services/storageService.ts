import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { storage } from '../config/firebase';

export async function uploadFileToStorage(path: string, file: File | Blob): Promise<string> {
  if (!storage) {
    throw new Error('Firebase Storage is not configured.');
  }
  const storageRef = ref(storage, path);
  const snapshot = await uploadBytes(storageRef, file, {
    contentType: file.type || (file instanceof File ? undefined : 'audio/webm'),
  });
  return getDownloadURL(snapshot.ref);
}

export function safeFileName(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `${Date.now()}_${cleaned.slice(-64)}`;
}
