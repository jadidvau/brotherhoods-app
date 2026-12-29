import { Capacitor, CapacitorHttp, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { APP_VERSION_CODE, APP_VERSION_NAME } from '../config/appVersion';
import type { RemoteRelease } from '../types';
import { isValidSafeUrl } from '../utils/format';

const UPDATE_MANIFEST_SOURCES: ReadonlyArray<{
  source: 'jsdelivr' | 'raw' | 'release';
  label: string;
  baseUrl: string;
}> = [
  {
    source: 'jsdelivr',
    label: 'jsDelivr',
    baseUrl: 'https://cdn.jsdelivr.net/gh/jadidvau/brotherhoods-app@main/latest.json',
  },
  {
    source: 'raw',
    label: 'GitHub Raw',
    baseUrl: 'https://raw.githubusercontent.com/jadidvau/brotherhoods-app/main/latest.json',
  },
  {
    source: 'release',
    label: 'GitHub Release',
    baseUrl: 'https://github.com/jadidvau/brotherhoods-app/releases/latest/download/latest.json',
  },
];

const DISMISSED_TAG_KEY = 'bh_dismissed_release_tag';
const REQUEST_TIMEOUT_MS = 8000;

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

interface LatestManifestResponse {
  version?: string;
  buildCode?: number | string;
  tag?: string;
  apkUrl?: string;
  forceUpdate?: boolean;
  notes?: string;
  notesEn?: string;
  notesBn?: string;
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
  dismissed?: boolean;
  source?: 'github' | 'jsdelivr' | 'raw' | 'release';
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
 * Robustly parses version strings / release tags like:
 * - "v1.5.1-11" -> { major: 1, minor: 5, patch: 1, buildCode: 11, versionName: "1.5.1", versionCode: 11 }
 * - "1.5.1-11"  -> { major: 1, minor: 5, patch: 1, buildCode: 11, versionName: "1.5.1", versionCode: 11 }
 * - "v1.5.1"    -> { major: 1, minor: 5, patch: 1, buildCode: 0, versionName: "1.5.1", versionCode: 0 }
 * Strips leading "v", splits optional "-<buildCode>" as a separate integer. Zero NaN comparisons.
 */
export function parseVersion(
  raw: string | undefined,
  explicitBuildCode?: number | string
): ParsedVersion | null {
  if (!raw || typeof raw !== 'string') return null;
  const rawTag = raw.trim();
  if (!rawTag) return null;

  const stripped = rawTag.replace(/^v+/i, '').trim();
  if (!stripped) return null;

  let versionPart = stripped;
  let buildCode = toSafeNonNegInt(explicitBuildCode);

  const buildMatch = stripped.match(/^(.*?)-(\d+)$/);
  if (buildMatch && buildMatch[1].trim()) {
    versionPart = buildMatch[1].trim();
    const parsedBuild = toSafeNonNegInt(buildMatch[2]);
    if (parsedBuild > 0 && buildCode === 0) {
      buildCode = parsedBuild;
    }
  }

  const semverCore = versionPart.split('-')[0].split('+')[0].trim();
  const segments = semverCore.split('.');
  if (segments.length === 0 || !/^\d+$/.test(segments[0])) {
    return null;
  }

  const major = toSafeNonNegInt(segments[0]);
  const minor = toSafeNonNegInt(segments[1]);
  const patch = toSafeNonNegInt(segments[2]);
  const versionName = `${major}.${minor}.${patch}`;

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

export const parseReleaseTag = parseVersion;

/**
 * Strictly numeric comparison: major -> minor -> patch -> buildCode.
 * Returns > 0 if a > b, < 0 if a < b, 0 if equal.
 */
export function compareVersions(a: ParsedVersion, b: ParsedVersion): number {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  return a.buildCode - b.buildCode;
}

export function getDismissedReleaseTag(): string | null {
  try {
    return localStorage.getItem(DISMISSED_TAG_KEY);
  } catch {
    return null;
  }
}

export function isReleaseDismissed(tagName: string | undefined): boolean {
  if (!tagName) return false;
  return getDismissedReleaseTag() === tagName;
}

export function dismissRelease(tagName: string | undefined): void {
  if (!tagName) return;
  try {
    localStorage.setItem(DISMISSED_TAG_KEY, tagName);
  } catch {
    // ignore storage errors
  }
}

function toShortError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  const httpMatch = raw.match(/HTTP\s*(\d{3})/i);
  if (httpMatch) return `HTTP ${httpMatch[1]}`;
  if (/abort|timeout|timed out/i.test(raw)) return 'Timeout';
  if (/json|unexpected token|parse/i.test(raw)) return 'Invalid JSON';
  if (/invalid manifest/i.test(raw)) return 'Invalid manifest';
  if (/network|failed to fetch|unable to resolve|connection|enotfound/i.test(raw)) {
    return 'Network error';
  }
  const clean = raw.replace(/\s+/g, ' ').trim();
  return clean ? clean.slice(0, 48) : 'Network error';
}

async function fetchJsonManifest(url: string): Promise<LatestManifestResponse> {
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.get({
      url,
      headers: {
        Accept: 'application/json',
        'Cache-Control': 'no-cache',
      },
      connectTimeout: REQUEST_TIMEOUT_MS,
      readTimeout: REQUEST_TIMEOUT_MS,
      responseType: 'text',
    });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`HTTP ${res.status}`);
    }
    if (res.data && typeof res.data === 'object') {
      return res.data as LatestManifestResponse;
    }
    if (typeof res.data === 'string' && res.data.trim()) {
      return JSON.parse(res.data) as LatestManifestResponse;
    }
    throw new Error('Invalid JSON');
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as LatestManifestResponse;
  } finally {
    window.clearTimeout(timeout);
  }
}

function parseManifestToRelease(
  data: LatestManifestResponse,
  source: 'jsdelivr' | 'raw' | 'release'
): RemoteRelease {
  const parsed =
    parseVersion(data.tag, data.buildCode) || parseVersion(data.version, data.buildCode);
  if (!parsed) {
    throw new Error('Invalid manifest');
  }

  const buildCode = toSafeNonNegInt(data.buildCode) || parsed.buildCode;
  const tagName =
    (typeof data.tag === 'string' && data.tag.trim()) ||
    `v${parsed.versionName}${buildCode > 0 ? `-${buildCode}` : ''}`;

  const rawApkUrl = typeof data.apkUrl === 'string' ? data.apkUrl.trim() : '';
  const apkDownloadUrl = isValidSafeUrl(rawApkUrl) ? rawApkUrl : undefined;
  const isDebugBuild = Boolean(apkDownloadUrl?.toLowerCase().includes('debug'));

  const notesEn =
    (typeof data.notesEn === 'string' && data.notesEn.trim()) ||
    (typeof data.notes === 'string' && data.notes.trim()) ||
    `Version ${parsed.versionName}${buildCode ? ` (${buildCode})` : ''}`;
  const notesBn =
    (typeof data.notesBn === 'string' && data.notesBn.trim()) ||
    (typeof data.notes === 'string' && data.notes.trim()) ||
    `ভার্সন ${parsed.versionName}${buildCode ? ` (${buildCode})` : ''}`;

  return {
    tagName,
    versionName: parsed.versionName,
    versionCode: buildCode,
    releaseChannel: 'stable',
    apkDownloadUrl,
    releaseNotesEn: notesEn.slice(0, 2500),
    releaseNotesBn: notesBn.slice(0, 2500),
    forceUpdate: Boolean(data.forceUpdate),
    source,
    isDebugBuild,
    htmlUrl: `https://github.com/jadidvau/brotherhoods-app/releases/tag/${encodeURIComponent(tagName)}`,
  };
}

/**
 * Checks zero-rate-limit static manifest sources in strict priority order:
 * 1. jsDelivr CDN
 * 2. raw.githubusercontent.com
 * 3. GitHub Releases latest/download/latest.json
 * Uses CapacitorHttp on Android native to bypass all WebView CORS restrictions.
 */
export async function checkForRemoteUpdate(options?: {
  manual?: boolean;
}): Promise<UpdateCheckResult> {
  const manual = Boolean(options?.manual);
  let lastError = 'Network error';

  for (const candidate of UPDATE_MANIFEST_SOURCES) {
    const url = `${candidate.baseUrl}?t=${Date.now()}`;
    try {
      const manifest = await fetchJsonManifest(url);
      const release = parseManifestToRelease(manifest, candidate.source);

      const installedParsed = parseVersion(APP_VERSION_NAME, APP_VERSION_CODE) ?? {
        major: 0,
        minor: 0,
        patch: 0,
        buildCode: APP_VERSION_CODE,
        versionName: APP_VERSION_NAME,
        versionCode: APP_VERSION_CODE,
        rawTag: `v${APP_VERSION_NAME}-${APP_VERSION_CODE}`,
      };

      const remoteParsed = parseVersion(release.versionName, release.versionCode) ??
        parseVersion(release.tagName, release.versionCode) ?? {
          major: 0,
          minor: 0,
          patch: 0,
          buildCode: release.versionCode,
          versionName: release.versionName,
          versionCode: release.versionCode,
          rawTag: release.tagName,
        };

      const isNewer = compareVersions(remoteParsed, installedParsed) > 0;
      const dismissed =
        !manual && !release.forceUpdate && isNewer && isReleaseDismissed(release.tagName);

      return {
        status: isNewer ? 'update_available' : 'up_to_date',
        hasUpdate: isNewer,
        release,
        dismissed,
        source: candidate.source,
        latestLabel: `${release.tagName} (${candidate.label})`,
      };
    } catch (err) {
      lastError = toShortError(err);
    }
  }

  return {
    status: 'error',
    hasUpdate: false,
    release: null,
    error: lastError,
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

function isDirectApkUrl(url: string): boolean {
  return url.split('?')[0].toLowerCase().endsWith('.apk');
}

export function openExternalUrl(url: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

async function downloadAndInstallNative(
  apkUrl: string,
  fileName: string,
  onProgress: (info: UpdateProgress) => void
): Promise<UpdateInstallOutcome> {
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
      // Fall through to @capacitor/filesystem + ApkInstaller.installApk
    } finally {
      if (listener) {
        try {
          await listener.remove();
        } catch {
          // ignore
        }
      }
    }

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
      // Fall through to browser download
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

  openExternalUrl(apkUrl);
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

  if (!isDirectApkUrl(apkUrl)) {
    openExternalUrl(apkUrl);
    onProgress({ percent: 100 });
    return 'browser';
  }

  const fileName = getSafeApkFileName(apkUrl, versionName);

  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    return downloadAndInstallNative(apkUrl, fileName, onProgress);
  }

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
    openExternalUrl(apkUrl);
    onProgress({ percent: 100 });
    return 'browser';
  }
}
