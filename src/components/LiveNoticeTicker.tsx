import { useEffect, useMemo, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '../config/firebase';
import { useLanguage } from '../context/LanguageContext';
import type { NoticeItem } from '../types';
import { getNoticeCategoryBadge } from './NoticeDetailModal';

interface LiveNoticeTickerProps {
  hidden?: boolean;
  onSelectNotice: (notice: NoticeItem) => void;
  onActiveChange: (hasActive: boolean) => void;
}

export function LiveNoticeTicker({
  hidden = false,
  onSelectNotice,
  onActiveChange,
}: LiveNoticeTickerProps) {
  const { lang, t } = useLanguage();
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [paused, setPaused] = useState(false);

  // Real-time Firestore listener — instantly reflects Admin post/edit/delete
  useEffect(() => {
    if (!db) return;
    return onSnapshot(
      query(collection(db, 'notices'), orderBy('createdAt', 'desc'), limit(30)),
      (snap) => {
        setNotices(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<NoticeItem, 'id'>),
          }))
        );
        setNow(Date.now());
      },
      () => {
        setNotices([]);
      }
    );
  }, []);

  // Active ticker items filtered by showInTicker and non-expired tickerExpiresAt
  const activeItems = useMemo(() => {
    return notices.filter((n) => {
      if (!n.showInTicker || !n.tickerExpiresAt) return false;
      const exp = new Date(n.tickerExpiresAt).getTime();
      return Number.isFinite(exp) && exp > now;
    });
  }, [notices, now]);

  // Exact expiry timer + 15s safety sweep so expired notices auto-hide promptly
  useEffect(() => {
    if (activeItems.length === 0) return;
    const soonest = Math.min(
      ...activeItems.map((n) => new Date(n.tickerExpiresAt!).getTime())
    );
    const delay = Math.max(1000, Math.min(soonest - Date.now() + 250, 60_000));
    const timer = window.setTimeout(() => setNow(Date.now()), delay);
    return () => window.clearTimeout(timer);
  }, [activeItems]);

  const isVisible = !hidden && activeItems.length > 0;

  useEffect(() => {
    onActiveChange(isVisible);
  }, [isVisible, onActiveChange]);

  // Calculate smooth marquee duration proportional to combined text length
  const durationSec = useMemo(() => {
    const chars = activeItems.reduce((sum, n) => {
      const txt =
        (n.tickerText && n.tickerText.trim()) ||
        (lang === 'bn' ? n.titleBn || n.title : n.title);
      return sum + txt.length + 14;
    }, 0);
    return Math.max(16, Math.min(55, Math.round(chars * 0.24)));
  }, [activeItems, lang]);

  return (
    <div
      aria-live="polite"
      className={`fixed left-1/2 -translate-x-1/2 w-full max-w-[480px] z-[38] bottom-nav-offset overflow-hidden transition-all duration-300 ease-out ${
        isVisible ? 'h-9 opacity-100 translate-y-0' : 'h-0 opacity-0 translate-y-2 pointer-events-none'
      }`}
    >
      <div
        className="h-9 w-full bg-emerald-950/95 dark:bg-slate-900/98 backdrop-blur-md border-t border-amber-400/45 shadow-[0_-4px_16px_rgba(6,78,59,0.22)] flex items-center ticker-viewport"
        onTouchStart={() => setPaused(true)}
        onTouchEnd={() => setPaused(false)}
        onTouchCancel={() => setPaused(false)}
      >
        {/* Fixed LIVE badge */}
        <div className="shrink-0 h-full px-2.5 bg-gradient-to-r from-rose-700 to-rose-600 text-white flex items-center gap-1.5 z-10 shadow-md">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-pulse" />
          <span className="text-[10px] font-extrabold tracking-wider uppercase whitespace-nowrap">
            {t('liveLabel')}
          </span>
        </div>

        {/* Smooth GPU-accelerated marquee track (duplicated for seamless loop) */}
        <div className="flex-1 overflow-hidden h-full flex items-center">
          <div
            className={`ticker-track items-center gap-8 pl-4 ${paused ? 'ticker-paused' : ''}`}
            style={{ ['--ticker-duration' as string]: `${durationSec}s` }}
          >
            {[0, 1].map((loopIdx) => (
              <div key={loopIdx} className="flex items-center gap-8 shrink-0">
                {activeItems.map((item) => {
                  const displayText =
                    (item.tickerText && item.tickerText.trim()) ||
                    (lang === 'bn' ? item.titleBn || item.title : item.title);
                  return (
                    <button
                      key={`${loopIdx}-${item.id}`}
                      type="button"
                      onClick={() => onSelectNotice(item)}
                      className="inline-flex items-center gap-2 text-xs font-medium text-amber-50 hover:text-amber-300 transition-colors whitespace-nowrap py-1 focus:outline-none focus-visible:underline"
                    >
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wide ${getNoticeCategoryBadge(
                          item.category
                        )}`}
                      >
                        {t(item.category)}
                      </span>
                      <span>{displayText}</span>
                      <span className="text-amber-400/50 pl-2">•</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
