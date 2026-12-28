import { useState } from 'react';
import { DownloadCloud, Sparkles, X } from 'lucide-react';
import { APP_VERSION_NAME } from '../config/appVersion';
import { useLanguage } from '../context/LanguageContext';
import { downloadAndTriggerUpdate } from '../services/updaterService';
import type { RemoteRelease } from '../types';

interface UpdateModalProps {
  release: RemoteRelease;
  onDismiss: () => void;
}

export function UpdateModal({ release, onDismiss }: UpdateModalProps) {
  const { lang, t } = useLanguage();
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState('');

  const handleUpdate = async () => {
    setDownloading(true);
    setProgress(5);
    setStatusText(t('downloadingUpdate'));
    const result = await downloadAndTriggerUpdate(release.apkDownloadUrl, (p) => setProgress(p));
    setStatusText(result === 'reload' ? t('loading') : t('downloadComplete'));
    if (result !== 'reload') {
      window.setTimeout(() => setDownloading(false), 1800);
    }
  };

  const notes = lang === 'bn' ? release.releaseNotesBn || release.releaseNotesEn : release.releaseNotesEn || release.releaseNotesBn;

  return (
    <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-amber-400/40 shadow-2xl overflow-hidden animate-sheet-up">
        <div className="bg-emerald-royal-gradient px-6 py-5 text-white relative">
          {!release.forceUpdate && !downloading && (
            <button
              onClick={onDismiss}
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
            {t('currentVersion')}: v{APP_VERSION_NAME} · {t('latestVersion')}: v{release.versionName}
          </p>
        </div>

        <div className="p-6 space-y-4">
          {notes && (
            <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/70 p-4 border border-slate-200/70 dark:border-slate-700/70">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 mb-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>v{release.versionName}</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed">
                {notes}
              </p>
            </div>
          )}

          {release.forceUpdate && (
            <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
              {t('forceUpdateNotice')}
            </p>
          )}

          {downloading && (
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                <span>{statusText}</span>
                <span>{progress}%</span>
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
              {downloading ? t('downloadingUpdate') : t('updateNow')}
            </button>
            {!release.forceUpdate && !downloading && (
              <button
                onClick={onDismiss}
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
