import { useEffect } from 'react';
import { Clock, Download, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import type { NoticeItem } from '../types';
import { formatDate, formatTime, isValidSafeUrl } from '../utils/format';
import { getNoticeBody, getNoticeTitle } from '../utils/noticeUtils';

export function getNoticeCategoryBadge(category: NoticeItem['category']) {
  switch (category) {
    case 'urgent':
      return 'bg-rose-600 text-white border border-amber-300/70';
    case 'meeting':
      return 'bg-emerald-600 text-white border border-emerald-300/50';
    case 'event':
      return 'bg-sky-600 text-white border border-sky-300/50';
    default:
      return 'bg-slate-600 text-white border border-slate-400/40';
  }
}

export function NoticeDetailModal({
  notice,
  onClose,
}: {
  notice: NoticeItem | null;
  onClose: () => void;
}) {
  const { lang, t } = useLanguage();

  useEffect(() => {
    if (!notice) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [notice, onClose]);

  if (!notice) return null;

  const isTickerActive = Boolean(
    notice.showInTicker &&
      notice.tickerExpiresAt &&
      new Date(notice.tickerExpiresAt).getTime() > Date.now()
  );

  return (
    <div
      className="fixed inset-0 z-[85] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[440px] max-h-[85dvh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 animate-sheet-up shadow-2xl pb-safe"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide ${getNoticeCategoryBadge(
                  notice.category
                )}`}
              >
                {t(notice.category)}
              </span>
              {isTickerActive && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-600 dark:text-rose-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-600 animate-pulse" />
                  {t('liveLabel')}
                </span>
              )}
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {formatDate(notice.createdAt, lang)}
              </span>
            </div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 leading-snug">
              {getNoticeTitle(notice, lang)}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center shrink-0 text-slate-500"
            aria-label={t('close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-line leading-relaxed">
          {getNoticeBody(notice, lang)}
        </p>

        {isTickerActive && notice.tickerExpiresAt && (
          <div className="flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 rounded-xl px-3 py-2">
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span>
              {t('expiresAt')}: {formatDate(notice.tickerExpiresAt, lang)}{' '}
              {formatTime(notice.tickerExpiresAt, lang)}
            </span>
          </div>
        )}

        {notice.attachmentUrl && isValidSafeUrl(notice.attachmentUrl) && (
          <a
            href={notice.attachmentUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-semibold hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors"
          >
            <Download className="w-4 h-4" />
            {t('download')}
          </a>
        )}
      </div>
    </div>
  );
}
