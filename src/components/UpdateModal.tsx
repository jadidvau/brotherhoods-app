import { useState } from 'react';
import {
  AlertTriangle,
  DownloadCloud,
  ExternalLink,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { APP_VERSION_CODE, APP_VERSION_NAME } from '../config/appVersion';
import { useLanguage } from '../context/LanguageContext';
import {
  dismissRelease,
  downloadAndTriggerUpdate,
  openExternalUrl,
} from '../services/updateService';
import type { RemoteRelease } from '../types';

interface UpdateModalProps {
  release: RemoteRelease;
  onDismiss: () => void;
}

function formatMb(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function UpdateModal({ release, onDismiss }: UpdateModalProps) {
  const { lang, t } = useLanguage();
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [receivedBytes, setReceivedBytes] = useState<number | undefined>();
  const [totalBytes, setTotalBytes] = useState<number | undefined>();
  const [statusText, setStatusText] = useState('');
  const [noticeType, setNoticeType] = useState<'none' | 'permission' | 'error'>('none');

  const isForced = Boolean(release.forceUpdate);

  const handleDismiss = () => {
    if (isForced) return;
    dismissRelease(release.tagName);
    onDismiss();
  };

  const handleUpdate = async () => {
    setNoticeType('none');
    setDownloading(true);
    setProgress(2);
    setReceivedBytes(undefined);
    setTotalBytes(undefined);
    setStatusText(lang === 'bn' ? 'আপডেট ডাউনলোড হচ্ছে...' : 'Downloading update...');

    try {
      const result = await downloadAndTriggerUpdate(
        release.apkDownloadUrl,
        (info) => {
          setProgress(info.percent);
          if (info.receivedBytes !== undefined) setReceivedBytes(info.receivedBytes);
          if (info.totalBytes !== undefined) setTotalBytes(info.totalBytes);
          if (info.percent >= 100) {
            setStatusText(lang === 'bn' ? 'ইনস্টলার খোলা হচ্ছে...' : 'Opening installer...');
          }
        },
        release.versionName
      );

      if (result === 'permission_required') {
        setNoticeType('permission');
        setStatusText('');
        setDownloading(false);
        return;
      }

      if (result === 'error') {
        setNoticeType('error');
        setStatusText('');
        setDownloading(false);
        return;
      }

      setStatusText(
        result === 'reload'
          ? t('loading')
          : lang === 'bn'
            ? 'ডাউনলোড সম্পন্ন হয়েছে।'
            : 'Download complete.'
      );
      if (result !== 'reload') {
        window.setTimeout(() => setDownloading(false), 1800);
      }
    } catch {
      setNoticeType('error');
      setStatusText('');
      setDownloading(false);
    }
  };

  const notes =
    lang === 'bn'
      ? release.releaseNotesBn || release.releaseNotesEn
      : release.releaseNotesEn || release.releaseNotesBn;

  const sizeProgress =
    totalBytes && totalBytes > 0
      ? `${formatMb(receivedBytes)} / ${formatMb(totalBytes)}`
      : formatMb(receivedBytes);

  const actionButtonLabel = downloading
    ? lang === 'bn'
      ? 'ডাউনলোড হচ্ছে...'
      : 'Downloading...'
    : noticeType === 'error'
      ? lang === 'bn'
        ? 'আবার চেষ্টা করুন'
        : 'Retry Update'
      : lang === 'bn'
        ? 'এখনই আপডেট করুন'
        : 'Update Now';

  // Full-screen non-dismissible override for mandatory force updates
  if (isForced) {
    return (
      <div
        role="alertdialog"
        aria-modal="true"
        className="fixed inset-0 z-[120] bg-[#06241C] text-white flex flex-col justify-between p-6 pt-[max(env(safe-area-inset-top),2rem)] pb-[max(env(safe-area-inset-bottom),2rem)] overflow-y-auto"
      >
        <div className="max-w-sm w-full mx-auto flex-1 flex flex-col justify-center space-y-6">
          <div className="text-center space-y-4">
            <div className="w-20 h-20 mx-auto rounded-3xl bg-gradient-to-br from-emerald-700 to-emerald-950 border-2 border-amber-400/70 shadow-2xl flex items-center justify-center">
              <DownloadCloud className="w-10 h-10 text-amber-300" />
            </div>

            <div className="space-y-1.5">
              <span className="inline-block px-3 py-1 rounded-full bg-amber-400/15 border border-amber-300/40 text-amber-300 text-[11px] font-bold uppercase tracking-wider">
                {lang === 'bn' ? 'বাধ্যতামূলক আপডেট' : 'Required Update'}
              </span>
              <h1 className="text-2xl font-bold text-white tracking-tight">
                {lang === 'bn' ? 'নতুন আপডেট বাধ্যতামূলক' : 'Update Required'}
              </h1>
              <p className="text-sm text-emerald-100/85 leading-relaxed">
                {lang === 'bn'
                  ? 'অ্যাপটি ব্যবহার চালিয়ে যেতে অনুগ্রহ করে সর্বশেষ ভার্সনে আপডেট করুন। আপনার কোনো ডেটা মুছে যাবে না।'
                  : 'Please update to the latest version to continue using Brotherhood\'S. Your data stays completely safe.'}
              </p>
            </div>

            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-white/10 border border-white/15 text-xs font-mono-data tabular-nums">
              <span className="text-emerald-200/80">
                v{APP_VERSION_NAME}-{APP_VERSION_CODE}
              </span>
              <span className="text-amber-300">→</span>
              <span className="text-amber-200 font-bold">{release.tagName}</span>
            </div>
          </div>

          {notes && (
            <div className="rounded-2xl bg-white/8 border border-white/12 p-4 space-y-1.5 max-h-40 overflow-y-auto">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
                <Sparkles className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'নতুন কী থাকছে' : "What's New"}</span>
              </div>
              <p className="text-xs text-emerald-50/90 whitespace-pre-line leading-relaxed break-words">
                {notes}
              </p>
            </div>
          )}

          {release.isDebugBuild && (
            <div className="rounded-xl bg-amber-500/15 border border-amber-400/40 px-3.5 py-2.5 flex items-start gap-2 text-xs text-amber-200 leading-snug">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
              <span>{t('debugBuildWarningShort')}</span>
            </div>
          )}

          {noticeType === 'permission' && (
            <div className="rounded-xl bg-amber-500/15 border border-amber-400/50 px-3.5 py-3 flex items-start gap-2.5 text-xs text-amber-100 leading-relaxed">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
              <span>
                {lang === 'bn'
                  ? 'অনুগ্রহ করে "Install unknown apps" অনুমতি চালু করে আবার "এখনই আপডেট করুন" চাপুন।'
                  : 'Please allow "Install unknown apps" permission, then return and tap Update Now.'}
              </span>
            </div>
          )}

          {noticeType === 'error' && (
            <div className="rounded-xl bg-rose-500/20 border border-rose-400/50 px-3.5 py-3 text-xs text-rose-100 leading-relaxed">
              {lang === 'bn'
                ? 'ডাউনলোডে সমস্যা হয়েছে। আবার চেষ্টা করুন অথবা ব্রাউজার থেকে ডাউনলোড করুন।'
                : 'Download failed. Please retry or download directly in your browser.'}
            </div>
          )}

          {downloading && (
            <div className="space-y-2 rounded-2xl bg-white/8 border border-white/12 p-3.5">
              <div className="flex justify-between gap-2 text-xs text-emerald-100 tabular-nums">
                <span className="truncate">{statusText}</span>
                <span className="shrink-0 font-bold text-amber-300">
                  {sizeProgress ? `${sizeProgress} · ` : ''}
                  {progress}%
                </span>
              </div>
              <div className="h-3 w-full rounded-full bg-white/15 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-emerald-400 via-amber-300 to-amber-400 rounded-full transition-all duration-200"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => void handleUpdate()}
              disabled={downloading}
              className="w-full min-h-[52px] rounded-2xl bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-emerald-950 text-sm font-bold shadow-lg flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
            >
              <DownloadCloud className="w-5 h-5" />
              <span>{actionButtonLabel}</span>
            </button>

            {release.apkDownloadUrl && noticeType === 'error' && (
              <button
                type="button"
                onClick={() => openExternalUrl(release.apkDownloadUrl!)}
                className="w-full min-h-[44px] rounded-xl bg-white/10 hover:bg-white/15 text-emerald-100 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'ব্রাউজারে ডাউনলোড করুন' : 'Download in Browser'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Standard dismissible modal when forceUpdate is false
  return (
    <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-4 pb-[max(env(safe-area-inset-bottom),1rem)]">
      <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-amber-400/40 shadow-2xl overflow-hidden animate-sheet-up max-h-[88dvh] flex flex-col">
        <div className="bg-emerald-royal-gradient px-6 py-5 text-white relative shrink-0">
          {!downloading && (
            <button
              onClick={handleDismiss}
              aria-label={t('close')}
              className="absolute top-4 right-4 w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <div className="w-12 h-12 rounded-2xl bg-amber-400/20 border border-amber-300/40 flex items-center justify-center mb-3">
            <DownloadCloud className="w-6 h-6 text-amber-300" />
          </div>
          <h2 className="text-lg font-semibold">{t('updateAvailable')}</h2>
          <p className="mt-1 text-xs text-emerald-100 tabular-nums">
            {t('currentVersion')}: v{APP_VERSION_NAME}-{APP_VERSION_CODE} → {t('latestVersion')}: {release.tagName}
          </p>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto">
          {notes && (
            <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/70 p-4 border border-slate-200/70 dark:border-slate-700/70 max-h-44 overflow-y-auto">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 mb-1.5">
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{release.tagName}</span>
                </span>
                <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  Brotherhood&apos;S
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed break-words">
                {notes}
              </p>
            </div>
          )}

          {release.isDebugBuild && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 px-3 py-2.5 flex items-start gap-2 text-[11px] text-amber-800 dark:text-amber-300 leading-snug">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{t('debugBuildWarningShort')}</span>
            </div>
          )}

          {noticeType === 'permission' && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300/70 dark:border-amber-800 px-3.5 py-3 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <span>{t('installPermissionRequired')}</span>
            </div>
          )}

          {noticeType === 'error' && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-3.5 py-3 text-xs text-rose-700 dark:text-rose-300 leading-relaxed">
              {t('updateDownloadError')}
            </div>
          )}

          {downloading && (
            <div className="space-y-1.5">
              <div className="flex justify-between gap-2 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                <span className="truncate">{statusText}</span>
                <span className="shrink-0 font-semibold">
                  {sizeProgress ? `${sizeProgress} · ` : ''}
                  {progress}%
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-700 rounded-full transition-all duration-200"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex flex-col gap-2">
            <button
              onClick={() => void handleUpdate()}
              disabled={downloading}
              className="w-full min-h-[46px] rounded-xl bg-emerald-800 hover:bg-emerald-900 disabled:opacity-60 text-white text-sm font-semibold transition-all active:scale-[0.98]"
            >
              {actionButtonLabel}
            </button>
            {!downloading && (
              <button
                onClick={handleDismiss}
                className="w-full min-h-[44px] rounded-xl text-slate-600 dark:text-slate-400 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                {t('later')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
