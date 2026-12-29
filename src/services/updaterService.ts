import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { APP_VERSION_CODE, APP_VERSION_NAME } from '../config/appVersion';
import type { RemoteRelease } from '../types';
import { isValidSafeUrl } from '../utils/format';

const GITHUB_LATEST_RELEASE_URL =
  'https://api.github.com/repos/jadidvau/brotherhoods-app/releases/latest';
const DISMISSED_TAG_KEY = 'bh_dismissed_release_tag';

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
  dismissed?: boolean;
  source?: 'github';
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
 * - "v1.4.1-9" -> { major: 1, minor: 4, patch: 1, buildCode: 9, versionName: "1.4.1", versionCode: 9 }
 * - "1.4.1-9"  -> { major: 1, minor: 4, patch: 1, buildCode: 9, versionName: "1.4.1", versionCode: 9 }
 * - "v1.4.1"   -> { major: 1, minor: 4, patch: 1, buildCode: 0, versionName: "1.4.1", versionCode: 0 }
 * Strips leading "v", splits optional "-<buildCode>" as a separate integer. Zero NaN comparisons.
 */
export function parseVersion(
  raw: string | undefined,
  explicitBuildCode?: number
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
    if (parsedBuild > 0) buildCode = parsedBuild;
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

function cleanReleaseBody(body: string | undefined): string {
  if (!body) return '';
  return body.replace(/\r\n/g, '\n').trim().slice(0, 2500);
}

function formatLatestLabel(release: RemoteRelease): string {
  return `${release.tagName} (GitHub)`;
}

async function fetchLatestFromGitHub(): Promise<RemoteRelease | null> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(`${GITHUB_LATEST_RELEASE_URL}?t=${Date.now()}`, {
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

    const parsed = parseVersion(data.tag_name);
    if (!parsed) {
      throw new Error(`Invalid release tag: ${String(data.tag_name || '')}`);
    }

    const apkAssets = (data.assets || []).filter(
      (a) => (a.name || '').toLowerCase().endsWith('.apk') && Boolean(a.browser_download_url)
    );
    const preferredAsset =
      apkAssets.find((a) => !(a.name || '').toLowerCase().includes('debug')) || apkAssets[0];

    const rawDownloadUrl = preferredAsset?.browser_download_url || data.html_url || '';
    const apkDownloadUrl = isValidSafeUrl(rawDownloadUrl) ? rawDownloadUrl : undefined;

    const body = cleanReleaseBody(data.body);
    const isDebugBuild =
      Boolean(preferredAsset?.name?.toLowerCase().includes('debug')) ||
      /`debug`|debug-signed|unsigned\/random debug key/i.test(body);

    const tagName =
      (data.tag_name || '').trim() ||
      `v${parsed.versionName}${parsed.buildCode > 0 ? `-${parsed.buildCode}` : ''}`;

    return {
      tagName,
      versionName: parsed.versionName,
      versionCode: parsed.buildCode,
      releaseChannel: data.prerelease ? 'beta' : 'stable',
      apkDownloadUrl,
      releaseNotesEn:
        body || `Version ${parsed.versionName}${parsed.buildCode ? ` (${parsed.buildCode})` : ''}`,
      releaseNotesBn:
        body || `ভার্সন ${parsed.versionName}${parsed.buildCode ? ` (${parsed.buildCode})` : ''}`,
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

/**
 * Checks GitHub Releases directly (100% zero-touch, zero Firestore dependency).
 * `manual: true` always bypasses tag-based dismissal.
 */
export async function checkForRemoteUpdate(options?: {
  manual?: boolean;
}): Promise<UpdateCheckResult> {
  const manual = Boolean(options?.manual);
  try {
    const release = await fetchLatestFromGitHub();
    if (!release) {
      return {
        status: 'up_to_date',
        hasUpdate: false,
        release: null,
      };
    }

    const installedParsed = parseVersion(APP_VERSION_NAME, APP_VERSION_CODE) ?? {
      major: 0,
      minor: 0,
      patch: 0,
      buildCode: APP_VERSION_CODE,
      versionName: APP_VERSION_NAME,
      versionCode: APP_VERSION_CODE,
      rawTag: `v${APP_VERSION_NAME}-${APP_VERSION_CODE}`,
    };

    const remoteParsed = parseVersion(release.tagName, release.versionCode) ?? {
      major: 0,
      minor: 0,
      patch: 0,
      buildCode: release.versionCode,
      versionName: release.versionName,
      versionCode: release.versionCode,
      rawTag: release.tagName,
    };

    const isNewer = compareVersions(remoteParsed, installedParsed) > 0;
    const dismissed = !manual && isNewer && isReleaseDismissed(release.tagName);

    return {
      status: isNewer ? 'update_available' : 'up_to_date',
      hasUpdate: isNewer,
      release,
      dismissed,
      source: 'github',
      latestLabel: formatLatestLabel(release),
    };
  } catch {
    return {
      status: 'error',
      hasUpdate: false,
      release: null,
      error: 'Could not check for updates right now.',
    };
  }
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

function openExternalUrl(url: string): void {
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

  // Fallback to GitHub Release HTML page when no direct .apk asset is attached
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
