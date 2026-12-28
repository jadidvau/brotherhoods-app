import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../config/firebase';
import { APP_VERSION_CODE } from '../config/appVersion';
import type { RemoteRelease } from '../types';
import { isValidSafeUrl } from '../utils/format';

const GITHUB_LATEST_RELEASE_URL =
  'https://api.github.com/repos/jadidvau/brotherhoods-app/releases/latest';

interface ApkInstallerProgressEvent {
  percent: number;
  receivedBytes?: number;
  totalBytes?: number;
}

interface ApkInstallerPlugin {
  downloadAndInstall(options: {
    url: string;
    fileName: string;
  }): Promise<{ status: 'installer' | 'permission_required' }>;
  installApk(options: {
    filePath: string;
  }): Promise<{ status: 'installer' | 'permission_required' }>;
  addListener(
    eventName: 'progress',
    listenerFunc: (event: ApkInstallerProgressEvent) => void
  ): Promise<PluginListenerHandle>;
}

const ApkInstaller = registerPlugin<ApkInstallerPlugin>('ApkInstaller');

interface GitHubAsset {
  name?: string;
  browser_download_url?: string;
  content_type?: string;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: GitHubAsset[];
}

export interface UpdateCheckResult {
  hasUpdate: boolean;
  release: RemoteRelease | null;
  source?: 'github' | 'admin';
}

export interface UpdateProgress {
  percent: number;
  receivedBytes?: number;
  totalBytes?: number;
}

export type UpdateInstallOutcome =
  | 'installer'
  | 'permission_required'
  | 'browser'
  | 'reload'
  | 'error';

/**
 * Parses tags like "v1.1.1-3" or "1.2.0-5" into { versionName, versionCode }.
 */
export function parseReleaseTag(tag: string | undefined): {
  versionName: string;
  versionCode: number;
} | null {
  if (!tag) return null;
  const cleaned = tag.trim().replace(/^v/i, '');
  const match = cleaned.match(/^(.+)-(\d+)$/);
  if (!match) return null;
  const versionName = match[1].trim();
  const versionCode = Number.parseInt(match[2], 10);
  if (!versionName || !Number.isFinite(versionCode) || versionCode <= 0) {
    return null;
  }
  return { versionName, versionCode };
}

function cleanReleaseBody(body: string | undefined): string {
  if (!body) return '';
  return body
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, 2000);
}

async function fetchLatestFromGitHub(): Promise<RemoteRelease | null> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(GITHUB_LATEST_RELEASE_URL, {
      method: 'GET',
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as GitHubReleaseResponse;
    if (data.draft) return null;

    const parsed = parseReleaseTag(data.tag_name);
    if (!parsed) return null;

    const apkAssets = (data.assets || []).filter((a) =>
      (a.name || '').toLowerCase().endsWith('.apk') && Boolean(a.browser_download_url)
    );
    const preferredAsset =
      apkAssets.find((a) => !(a.name || '').toLowerCase().includes('debug')) || apkAssets[0];

    const apkDownloadUrl = preferredAsset?.browser_download_url;
    if (apkDownloadUrl && !isValidSafeUrl(apkDownloadUrl)) return null;

    const body = cleanReleaseBody(data.body);
    const isDebugBuild =
      Boolean(preferredAsset?.name?.toLowerCase().includes('debug')) ||
      /`debug`|debug-signed|unsigned\/random debug key/i.test(body);

    return {
      versionName: parsed.versionName,
      versionCode: parsed.versionCode,
      releaseChannel: data.prerelease ? 'beta' : 'stable',
      apkDownloadUrl,
      releaseNotesEn: body || `Version ${parsed.versionName} (${parsed.versionCode})`,
      releaseNotesBn: body || `ভার্সন ${parsed.versionName} (${parsed.versionCode})`,
      forceUpdate: false,
      releasedAt: data.published_at,
      source: 'github',
      isDebugBuild,
      htmlUrl: data.html_url,
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeout);
  }
}

async function fetchLatestFromFirestore(): Promise<RemoteRelease | null> {
  if (!db) return null;
  try {
    const snap = await getDoc(doc(db, 'app_config', 'latest_release'));
    if (!snap.exists()) return null;
    const data = snap.data() as RemoteRelease;
    if (typeof data.versionCode !== 'number' || !Number.isFinite(data.versionCode)) {
      return null;
    }
    return {
      ...data,
      source: 'admin',
    };
  } catch {
    return null;
  }
}

export async function checkForRemoteUpdate(): Promise<UpdateCheckResult> {
  const [githubRelease, adminRelease] = await Promise.all([
    fetchLatestFromGitHub(),
    fetchLatestFromFirestore(),
  ]);

  let winner: RemoteRelease | null = null;

  if (githubRelease && adminRelease) {
    if (adminRelease.versionCode >= githubRelease.versionCode) {
      winner = {
        ...githubRelease,
        ...adminRelease,
        apkDownloadUrl: adminRelease.apkDownloadUrl || githubRelease.apkDownloadUrl,
        releaseNotesEn: adminRelease.releaseNotesEn || githubRelease.releaseNotesEn,
        releaseNotesBn: adminRelease.releaseNotesBn || githubRelease.releaseNotesBn,
        forceUpdate: Boolean(adminRelease.forceUpdate),
        source: 'admin',
      };
    } else {
      // GitHub has a newer versionCode; still honor Admin forceUpdate if Admin forced an update above current
      const honorForce =
        Boolean(adminRelease.forceUpdate) && adminRelease.versionCode > APP_VERSION_CODE;
      winner = {
        ...githubRelease,
        forceUpdate: honorForce,
        source: 'github',
      };
    }
  } else {
    winner = adminRelease || githubRelease;
  }

  if (!winner) return { hasUpdate: false, release: null };

  const hasUpdate = winner.versionCode > APP_VERSION_CODE;
  return {
    hasUpdate,
    release: winner,
    source: winner.source,
  };
}

function getSafeApkFileName(apkUrl: string, versionName?: string): string {
  const raw = apkUrl.split('?')[0].split('/').pop() || '';
  const cleaned = raw.replace(/[^a-zA-Z0-9._-]/g, '');
  if (cleaned.toLowerCase().endsWith('.apk') && cleaned.length <= 80) {
    return cleaned;
  }
  const safeVer = (versionName || 'latest').replace(/[^a-zA-Z0-9._-]/g, '');
  return `brotherhoods-v${safeVer}.apk`;
}

async function downloadAndInstallNative(
  apkUrl: string,
  fileName: string,
  onProgress: (info: UpdateProgress) => void
): Promise<UpdateInstallOutcome> {
  // Primary native path: custom ApkInstallerPlugin streams straight to disk (follows redirects, zero CORS, zero OOM)
  if (Capacitor.isPluginAvailable('ApkInstaller')) {
    let listener: PluginListenerHandle | undefined;
    try {
      listener = await ApkInstaller.addListener('progress', (ev) => {
        onProgress({
          percent: Math.max(0, Math.min(100, Math.round(ev.percent || 0))),
          receivedBytes: ev.receivedBytes,
          totalBytes: ev.totalBytes,
        });
      });
      const res = await ApkInstaller.downloadAndInstall({ url: apkUrl, fileName });
      onProgress({ percent: 100 });
      return res.status === 'permission_required' ? 'permission_required' : 'installer';
    } catch {
      // Fall through to @capacitor/filesystem + ApkInstaller.installApk fallback
    } finally {
      if (listener) {
        try {
          await listener.remove();
        } catch {
          // ignore
        }
      }
    }

    // Secondary native path: @capacitor/filesystem downloadFile + installApk
    let fsListener: PluginListenerHandle | undefined;
    try {
      fsListener = await Filesystem.addListener('progress', (ev) => {
        const pct = ev.contentLength > 0 ? Math.round((ev.bytes / ev.contentLength) * 100) : 50;
        onProgress({
          percent: Math.max(0, Math.min(99, pct)),
          receivedBytes: ev.bytes,
          totalBytes: ev.contentLength,
        });
      });
      const dl = await Filesystem.downloadFile({
        url: apkUrl,
        path: fileName,
        directory: Directory.Cache,
        progress: true,
      });
      if (!dl.path) {
        throw new Error('Download returned empty path');
      }
      onProgress({ percent: 100 });
      const res = await ApkInstaller.installApk({ filePath: dl.path });
      return res.status === 'permission_required' ? 'permission_required' : 'installer';
    } catch {
      // Fall through to external browser download
    } finally {
      if (fsListener) {
        try {
          await fsListener.remove();
        } catch {
          // ignore
        }
      }
    }
  }

  // Fallback inside Android WebView when plugin unavailable: open download in system browser
  const a = document.createElement('a');
  a.href = apkUrl;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  a.remove();
  onProgress({ percent: 100 });
  return 'browser';
}

export async function downloadAndTriggerUpdate(
  apkUrl: string | undefined,
  onProgress: (info: UpdateProgress) => void,
  versionName?: string
): Promise<UpdateInstallOutcome> {
  if (!apkUrl || !isValidSafeUrl(apkUrl)) {
    onProgress({ percent: 100 });
    window.location.reload();
    return 'reload';
  }

  const fileName = getSafeApkFileName(apkUrl, versionName);

  // Native Android APK: true in-app download + overwrite install via FileProvider
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    return downloadAndInstallNative(apkUrl, fileName, onProgress);
  }

  // Web / browser path: stream progress if CORS allows, otherwise open direct download link cleanly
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
          onProgress({
            percent: Math.min(99, Math.round((received / contentLength) * 100)),
            receivedBytes: received,
            totalBytes: contentLength,
          });
        } else {
          onProgress({
            percent: Math.min(95, (received % 90) + 10),
            receivedBytes: received,
          });
        }
      }
    }

    onProgress({ percent: 100, receivedBytes: received, totalBytes: contentLength || received });
    const blob = new Blob(chunks as BlobPart[], {
      type: 'application/vnd.android.package-archive',
    });
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
    return 'installer';
  } catch {
    onProgress({ percent: 100 });
    const a = document.createElement('a');
    a.href = apkUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
    return 'browser';
  }
}
