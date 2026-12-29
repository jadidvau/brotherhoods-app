import { ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { storage } from '../config/firebase';

export interface UploadOptions {
  contentType?: string;
  onProgress?: (percent: number) => void;
}

/**
 * Compresses an image file on the client side using an offscreen Canvas
 * (max width 1280px, JPEG quality 0.78) so uploads are fast on mobile data.
 */
export async function compressImageFile(
  file: File,
  maxWidth = 1280,
  quality = 0.78
): Promise<{ blob: Blob; contentType: string; fileName: string }> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif' || file.type === 'image/svg+xml') {
    return {
      blob: file,
      contentType: file.type || 'application/octet-stream',
      fileName: file.name,
    };
  }

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    const fallback = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({
        blob: file,
        contentType: file.type || 'image/jpeg',
        fileName: file.name,
      });
    };

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      try {
        const srcW = img.naturalWidth || img.width;
        const srcH = img.naturalHeight || img.height;
        if (!srcW || !srcH) {
          fallback();
          return;
        }
        const scale = srcW > maxWidth ? maxWidth / srcW : 1;
        const targetW = Math.max(1, Math.round(srcW * scale));
        const targetH = Math.max(1, Math.round(srcH * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          fallback();
          return;
        }
        // White fill avoids black background when converting transparent PNGs to JPEG
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);

        canvas.toBlob(
          (blob) => {
            if (!blob || (blob.size >= file.size && scale === 1 && file.type === 'image/jpeg')) {
              resolve({
                blob: file,
                contentType: file.type || 'image/jpeg',
                fileName: file.name,
              });
              return;
            }
            const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo';
            resolve({
              blob,
              contentType: 'image/jpeg',
              fileName: `${baseName}.jpg`,
            });
          },
          'image/jpeg',
          quality
        );
      } catch {
        fallback();
      }
    };

    img.onerror = fallback;
    img.src = objectUrl;
  });
}

function mapStorageError(err: unknown): Error {
  const code = (err as { code?: string })?.code || '';
  if (code === 'storage/unauthorized' || code === 'storage/unauthenticated') {
    return new Error(
      'Storage permission denied (storage/unauthorized). Please enable Firebase Storage rules for signed-in members.'
    );
  }
  if (code === 'storage/quota-exceeded') {
    return new Error('Firebase Storage quota exceeded. Please try a smaller photo.');
  }
  if (code === 'storage/canceled') {
    return new Error('Upload was canceled.');
  }
  if (code === 'storage/retry-limit-exceeded') {
    return new Error('Network timeout while uploading photo. Check your internet connection and retry.');
  }
  return err instanceof Error ? err : new Error('File upload failed.');
}

export async function uploadFileToStorage(
  path: string,
  file: File | Blob,
  options?: UploadOptions
): Promise<string> {
  if (!storage) {
    throw new Error('Firebase Storage is not configured.');
  }

  const resolvedContentType =
    options?.contentType ||
    (file.type && file.type.trim() ? file.type : file instanceof File ? 'application/octet-stream' : 'audio/webm');

  const storageRef = ref(storage, path);
  const task = uploadBytesResumable(storageRef, file, {
    contentType: resolvedContentType,
  });

  return new Promise<string>((resolve, reject) => {
    task.on(
      'state_changed',
      (snapshot) => {
        if (options?.onProgress && snapshot.totalBytes > 0) {
          const pct = Math.max(0, Math.min(99, Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100)));
          options.onProgress(pct);
        }
      },
      (error) => {
        reject(mapStorageError(error));
      },
      async () => {
        try {
          options?.onProgress?.(100);
          const url = await getDownloadURL(task.snapshot.ref);
          resolve(url);
        } catch (err) {
          reject(mapStorageError(err));
        }
      }
    );
  });
}

export function safeFileName(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `${Date.now()}_${cleaned.slice(-64)}`;
}
