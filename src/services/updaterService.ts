import { doc, getDoc } from 'firebase/firestore';
import { db } from '../config/firebase';
import { APP_VERSION_CODE } from '../config/appVersion';
import type { RemoteRelease } from '../types';
import { isValidSafeUrl } from '../utils/format';

export interface UpdateCheckResult {
  hasUpdate: boolean;
  release: RemoteRelease | null;
}

export async function checkForRemoteUpdate(): Promise<UpdateCheckResult> {
  if (!db) return { hasUpdate: false, release: null };
  try {
    const snap = await getDoc(doc(db, 'app_config', 'latest_release'));
    if (!snap.exists()) return { hasUpdate: false, release: null };
    const release = snap.data() as RemoteRelease;
    const hasUpdate = typeof release.versionCode === 'number' && release.versionCode > APP_VERSION_CODE;
    return { hasUpdate, release };
  } catch {
    return { hasUpdate: false, release: null };
  }
}

export async function downloadAndTriggerUpdate(
  apkUrl: string | undefined,
  onProgress: (percent: number) => void
): Promise<'installer' | 'browser' | 'reload'> {
  if (!apkUrl || !isValidSafeUrl(apkUrl)) {
    onProgress(100);
    window.location.reload();
    return 'reload';
  }

  // Stream progress if CORS allows, otherwise open direct download link cleanly
  try {
    const response = await fetch(apkUrl);
    if (!response.ok || !response.body) {
      throw new Error('Fallback to direct link');
    }
    const contentLength = Number(response.headers.get('content-length') || 0);
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        received += value.length;
        if (contentLength > 0) {
          onProgress(Math.min(99, Math.round((received / contentLength) * 100)));
        } else {
          onProgress(Math.min(95, received % 90 + 10));
        }
      }
    }

    onProgress(100);
    const blob = new Blob(chunks as BlobPart[], { type: 'application/vnd.android.package-archive' });
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = apkUrl.split('/').pop() || 'brotherhoods-update.apk';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
    return 'installer';
  } catch {
    onProgress(100);
    const a = document.createElement('a');
    a.href = apkUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
    return 'browser';
  }
}
