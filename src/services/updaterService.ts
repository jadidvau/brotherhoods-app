import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../config/firebase';
import { APP_VERSION_CODE, APP_VERSION_NAME } from '../config/appVersion';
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

export interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  buildCode: number;
  versionName: string;
  versionCode: number;
  rawTag: string;
}

export interface UpdateCheckResult {
  status: 'update_available' | 'up_to_date' | 'error';
  hasUpdate: boolean;
  release: RemoteRelease | null;
  source?: 'github' | 'admin';
  latestLabel?: string;
  error?: string;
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

function toSafeNonNegInt(raw: string | number | undefined): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : 0;
  }
  if (typeof raw !== 'string') return 0;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return 0;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

/**
 * Safely parses release tags such as:
 * - "v1.4.1-9" -> { major: 1, minor: 4, patch: 1, buildCode: 9, versionName: "1.4.1", versionCode: 9 }
 * - "v1.4.0-8" -> { major: 1, minor: 4, patch: 0, buildCode: 8, versionName: "1.4.0", versionCode: 8 }
 * - "v1.4.0"   -> { major: 1, minor: 4, patch: 0, buildCode: 0, versionName: "1.4.0", versionCode: 0 }
 * - "1.4.1"    -> { major: 1, minor: 4, patch: 1, buildCode: 0, versionName: "1.4.1", versionCode: 0 }
 * Never parses "0-8" as a number or produces NaN.
 */
export function parseReleaseTag(
  tag: string | undefined,
  explicitBuildCode?: number
): ParsedVersion | null {
  if (!tag || typeof tag !== 'string') return null;
  const rawTag = tag.trim();
  if (!rawTag) return null;

  const stripped = rawTag.replace(/^v+/i, '').trim();
  if (!stripped) return null;

  let versionPart = stripped;
  let buildCode = toSafeNonNegInt(explicitBuildCode);

  // Split off trailing "-<digits>" build code (e.g. "1.4.0-8" -> "1.4.0" and 8)
  const buildMatch = stripped.match(/^(.*?)-(\d+)$/);
  if (buildMatch && buildMatch[1].trim()) {
    versionPart = buildMatch[1].trim();
    const parsedBuild = toSafeNonNegInt(buildMatch[2]);
    if (parsedBuild > 0) buildCode = parsedBuild;
  }

  // Strip any remaining prerelease/metadata suffix after semver core (e.g. "1.4.1-beta.1")
  const semverCore = versionPart.split('-')[0].split('+')[0].trim();
  const segments = semverCore.split('.');
  if (segments.length === 0 || !/^\d+$/.test(segments[0])) {
    return null;
  }

  const major = toSafeNonNegInt(segments[0]);
  const minor = toSafeNonNegInt(segments[1]);
  const patch = toSafeNonNegInt(segments[2]);
  const versionName =
    segments.length >= 3
      ? `${major}.${minor}.${patch}`
      : segments.length === 2
        ? `${major}.${minor}.0`
        : `${major}.0.0`;

  return {
    major,
    minor,
    patch,
    buildCode,
    versionName,
    versionCode: buildCode,
    rawTag,
  };
}

/**
 * Compares two versions strictly numerically: major -> minor -> patch -> buildCode.
 * Returns > 0 if a > b, < 0 if a < b, 0 if equal.
 */
export function compareVersions(a: ParsedVersion, b: ParsedVersion): number {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  return a.buildCode - b.buildCode;
}

function toParsedFromRelease(release: RemoteRelease): ParsedVersion {
  const fromName = parseReleaseTag(release.versionName, release.versionCode);
  if (fromName) {
    return {
      ...fromName,
      buildCode: Math.max(fromName.buildCode, toSafeNonNegInt(release.versionCode)),
      versionCode: Math.max(fromName.versionCode, toSafeNonNegInt(release.versionCode)),
    };
  }
  return {
    major: 0,
    minor: 0,
    patch: 0,
    buildCode: toSafeNonNegInt(release.versionCode),
    versionName: String(release.versionName || '0.0.0'),
    versionCode: toSafeNonNegInt(release.versionCode),
    rawTag: String(release.versionName || ''),
  };
}

function formatReleaseTagLabel(release: RemoteRelease): string {
  const base = release.versionName.startsWith('v')
    ? release.versionName
    : `v${release.versionName}`;
  const codePart = release.versionCode > 0 ? `-${release.versionCode}` : '';
  const sourcePart =
    release.source === 'github'
      ? 'GitHub'
      : release.source === 'admin'
        ? 'Admin'
        : '';
  return sourcePart ? `${base}${codePart} (${sourcePart})` : `${base}${codePart}`;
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
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const url = `${GITHUB_LATEST_RELEASE_URL}?t=${Date.now()}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!res.ok) {
      throw new Error(`GitHub HTTP ${res.status}`);
    }
    const data = (await res.json()) as GitHubReleaseResponse;
    if (data.draft) return null;

    const parsed = parseReleaseTag(data.tag_name);
    if (!parsed) {
      throw new Error(`Unparseable GitHub tag: ${String(data.tag_name || '')}`);
    }

    const apkAssets = (data.assets || []).filter(
      (a) => (a.name || '').toLowerCase().endsWith('.apk') && Boolean(a.browser_download_url)
    );
    const preferredAsset =
      apkAssets.find((a) => !(a.name || '').toLowerCase().includes('debug')) || apkAssets[0];

    const apkDownloadUrl = preferredAsset?.browser_download_url;
    if (apkDownloadUrl && !isValidSafeUrl(apkDownloadUrl)) {
      throw new Error('Invalid APK download URL');
    }

    const body = cleanReleaseBody(data.body);
    const isDebugBuild =
      Boolean(preferredAsset?.name?.toLowerCase().includes('debug')) ||
      /`debug`|debug-signed|unsigned\/random debug key/i.test(body);

    return {
      versionName: parsed.versionName,
      versionCode: parsed.buildCode,
      releaseChannel: data.prerelease ? 'beta' : 'stable',
      apkDownloadUrl,
      releaseNotesEn: body || `Version ${parsed.versionName}${parsed.buildCode ? ` (${parsed.buildCode})` : ''}`,
      releaseNotesBn: body || `ভার্সন ${parsed.versionName}${parsed.buildCode ? ` (${parsed.buildCode})` : ''}`,
      forceUpdate: false,
      releasedAt: data.published_at,
      source: 'github',
      isDebugBuild,
      htmlUrl: data.html_url,
    };
  } finally {
    window.clearTimeout(timeout);
  }
}

async function fetchLatestFromFirestore(): Promise<RemoteRelease | null> {
  if (!db) {
    throw new Error('Firestore not configured');
  }
  const snap = await getDoc(doc(db, 'app_config', 'latest_release'));
  if (!snap.exists()) return null;
  const data = snap.data() as RemoteRelease;
  const parsed = parseReleaseTag(data.versionName, data.versionCode);
  if (!parsed) {
    throw new Error('Invalid Firestore release version');
  }
  return {
    ...data,
    versionName: parsed.versionName,
    versionCode: Math.max(parsed.buildCode, toSafeNonNegInt(data.versionCode)),
    source: 'admin',
  };
}

export async function checkForRemoteUpdate(): Promise<UpdateCheckResult> {
  const [githubSettled, adminSettled] = await Promise.allSettled([
    fetchLatestFromGitHub(),
    fetchLatestFromFirestore(),
  ]);

  const githubOk = githubSettled.status === 'fulfilled';
  const adminOk = adminSettled.status === 'fulfilled';

  if (!githubOk && !adminOk) {
    return {
      status: 'error',
      hasUpdate: false,
      release: null,
      error: 'Could not check for updates',
    };
  }

  const githubRelease = githubOk ? githubSettled.value : null;
  const adminRelease = adminOk ? adminSettled.value : null;

  const installedParsed = parseReleaseTag(APP_VERSION_NAME, APP_VERSION_CODE) ?? {
    major: 0,
    minor: 0,
    patch: 0,
    buildCode: APP_VERSION_CODE,
    versionName: APP_VERSION_NAME,
    versionCode: APP_VERSION_CODE,
    rawTag: `v${APP_VERSION_NAME}-${APP_VERSION_CODE}`,
  };

  let winner: RemoteRelease | null = null;

  if (githubRelease && adminRelease) {
    const ghParsed = toParsedFromRelease(githubRelease);
    const adParsed = toParsedFromRelease(adminRelease);
    const diff = compareVersions(adParsed, ghParsed);

    if (diff >= 0) {
      // Admin release is equal or strictly newer than GitHub
      winner = {
        ...githubRelease,
        ...adminRelease,
        apkDownloadUrl: adminRelease.apkDownloadUrl || githubRelease.apkDownloadUrl,
        releaseNotesEn: adminRelease.releaseNotesEn || githubRelease.releaseNotesEn,
        releaseNotesBn: adminRelease.releaseNotesBn || githubRelease.releaseNotesBn,
        forceUpdate: Boolean(adminRelease.forceUpdate),
        source: diff === 0 ? adminRelease.source || 'admin' : 'admin',
      };
    } else {
      // GitHub has a strictly higher version/buildCode — never let older Firestore hide it
      const honorForce =
        Boolean(adminRelease.forceUpdate) && compareVersions(adParsed, installedParsed) > 0;
      winner = {
        ...githubRelease,
        forceUpdate: honorForce,
        source: 'github',
      };
    }
  } else {
    winner = adminRelease || githubRelease;
  }

  if (!winner) {
    // At least one source succeeded, and no release document exists yet
    return {
      status: 'up_to_date',
      hasUpdate: false,
      release: null,
    };
  }

  const winnerParsed = toParsedFromRelease(winner);
  const hasUpdate = compareVersions(winnerParsed, installedParsed) > 0;
  return {
    status: hasUpdate ? 'update_available' : 'up_to_date',
    hasUpdate,
    release: winner,
    source: winner.source,
    latestLabel: formatReleaseTagLabel(winner),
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
