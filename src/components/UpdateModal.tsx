import { useState } from 'react';
import { AlertTriangle, DownloadCloud, ShieldAlert, Sparkles, X } from 'lucide-react';
import { APP_VERSION_CODE, APP_VERSION_NAME } from '../config/appVersion';
import { useLanguage } from '../context/LanguageContext';
import { dismissRelease, downloadAndTriggerUpdate } from '../services/updaterService';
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

  const handleDismiss = () => {
    if (!release.forceUpdate) {
      dismissRelease(release.tagName);
    }
    onDismiss();
  };

  const handleUpdate = async () => {
    setNoticeType('none');
    setDownloading(true);
    setProgress(2);
    setReceivedBytes(undefined);
    setTotalBytes(undefined);
    setStatusText(t('downloadingUpdate'));

    try {
      const result = await downloadAndTriggerUpdate(
        release.apkDownloadUrl,
        (info) => {
          setProgress(info.percent);
          if (info.receivedBytes !== undefined) setReceivedBytes(info.receivedBytes);
          if (info.totalBytes !== undefined) setTotalBytes(info.totalBytes);
          if (info.percent >= 100) {
            setStatusText(t('openingInstaller'));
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

      setStatusText(result === 'reload' ? t('loading') : t('downloadComplete'));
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

  return (
    <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-4 pb-[max(env(safe-area-inset-bottom),1rem)]">
      <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-amber-400/40 shadow-2xl overflow-hidden animate-sheet-up max-h-[88dvh] flex flex-col">
        <div className="bg-emerald-royal-gradient px-6 py-5 text-white relative shrink-0">
          {!release.forceUpdate && !downloading && (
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
                  GitHub Release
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

          {release.forceUpdate && (
            <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
              {t('forceUpdateNotice')}
            </p>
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
              {downloading
                ? t('downloadingUpdate')
                : noticeType === 'error'
                  ? t('retryUpdate')
                  : t('updateNow')}
            </button>
            {!release.forceUpdate && !downloading && (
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
