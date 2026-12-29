import { useEffect, useMemo, useState } from 'react';
import { Clock, X } from 'lucide-react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '../config/firebase';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type { NoticeItem } from '../types';
import { getNoticeTickerSnippet, getTickerCountdown } from '../utils/noticeUtils';
import { getNoticeCategoryBadge } from './NoticeDetailModal';

const DISMISS_KEY = 'bh_ticker_dismissed_sig';

interface LiveNoticeTickerProps {
  hidden?: boolean;
  onSelectNotice: (notice: NoticeItem) => void;
  onActiveChange: (hasActive: boolean) => void;
}

function getVersionToken(n: NoticeItem): string {
  const raw = n.updatedAt || n.createdAt;
  if (!raw) return '';
  if (typeof raw === 'string' || typeof raw === 'number') return String(raw);
  if (typeof raw === 'object' && 'seconds' in (raw as Record<string, unknown>)) {
    return String((raw as { seconds?: number }).seconds ?? '');
  }
  return '';
}

export function LiveNoticeTicker({
  hidden = false,
  onSelectNotice,
  onActiveChange,
}: LiveNoticeTickerProps) {
  const { firebaseUser, isActiveMember } = useAuth();
  const { lang, t } = useLanguage();
  const canAccessTicker = Boolean(firebaseUser && isActiveMember);
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [paused, setPaused] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [dismissedSig, setDismissedSig] = useState<string>(() => {
    try {
      return sessionStorage.getItem(DISMISS_KEY) || '';
    } catch {
      return '';
    }
  });

  // Real-time Firestore listener — strictly for logged-in verified members only
  useEffect(() => {
    if (!db || !canAccessTicker) {
      setNotices([]);
      return;
    }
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
  }, [canAccessTicker]);

  // Auto-hide ticker when mobile virtual keyboard is open so typing has room
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const baseHeight = window.innerHeight;
    const onResize = () => {
      const shrink = baseHeight - vv.height;
      setKeyboardOpen(shrink > 150);
    };
    vv.addEventListener('resize', onResize);
    return () => vv.removeEventListener('resize', onResize);
  }, []);

  // Active ticker items filtered by showInTicker and non-expired tickerExpiresAt
  const activeItems = useMemo(() => {
    return notices.filter((n) => {
      if (!n.showInTicker || !n.tickerExpiresAt) return false;
      const exp = new Date(n.tickerExpiresAt).getTime();
      return Number.isFinite(exp) && exp > now;
    });
  }, [notices, now]);

  // Content signature — if Admin posts or updates any active ticker notice, it automatically reappears
  const activeSig = useMemo(
    () =>
      activeItems
        .map((n) => `${n.id}:${n.tickerExpiresAt}:${getVersionToken(n)}`)
        .join('|'),
    [activeItems]
  );

  // Refresh countdown + exact expiry sweep every 30s (or sooner if expiring)
  useEffect(() => {
    if (activeItems.length === 0) return;
    const soonest = Math.min(
      ...activeItems.map((n) => new Date(n.tickerExpiresAt!).getTime())
    );
    const delay = Math.max(1000, Math.min(soonest - Date.now() + 250, 30_000));
    const timer = window.setTimeout(() => setNow(Date.now()), delay);
    return () => window.clearTimeout(timer);
  }, [activeItems, now]);

  const isDismissed = Boolean(activeSig && dismissedSig === activeSig);
  const isVisible = canAccessTicker && !hidden && !keyboardOpen && !isDismissed && activeItems.length > 0;

  useEffect(() => {
    onActiveChange(isVisible);
  }, [isVisible, onActiveChange]);

  const handleDismiss = () => {
    setDismissedSig(activeSig);
    try {
      sessionStorage.setItem(DISMISS_KEY, activeSig);
    } catch {
      // ignore storage quota errors
    }
  };

  // Smooth marquee duration proportional to combined text length
  const durationSec = useMemo(() => {
    const chars = activeItems.reduce((sum, n) => {
      const { title, snippet } = getNoticeTickerSnippet(n, lang);
      return sum + title.length + snippet.length + 26;
    }, 0);
    return Math.max(18, Math.min(60, Math.round(chars * 0.22)));
  }, [activeItems, lang]);

  if (!canAccessTicker || hidden) {
    return null;
  }

  return (
    <div
      aria-live="polite"
      className={`fixed left-1/2 -translate-x-1/2 w-full max-w-[480px] z-[38] bottom-nav-offset overflow-hidden transition-all duration-300 ease-out ${
        isVisible ? 'h-10 opacity-100 translate-y-0' : 'h-0 opacity-0 translate-y-2 pointer-events-none'
      }`}
    >
      <div
        className="h-10 w-full bg-emerald-950/95 dark:bg-[#09201a]/98 backdrop-blur-md border-t border-amber-400/45 shadow-[0_-4px_16px_rgba(6,78,59,0.22)] flex items-center ticker-viewport"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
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

        {/* Truly seamless infinite loop: 2 identical sibling tracks with symmetric pr-8 */}
        <div className="flex-1 overflow-hidden h-full flex items-center">
          <div
            className={`ticker-track items-center ${paused ? 'ticker-paused' : ''}`}
            style={{ ['--ticker-duration' as string]: `${durationSec}s` }}
          >
            {[0, 1].map((loopIdx) => (
              <div
                key={loopIdx}
                aria-hidden={loopIdx === 1 ? true : undefined}
                className="flex items-center gap-6 pr-6 shrink-0"
              >
                {activeItems.map((item) => {
                  const { title, snippet } = getNoticeTickerSnippet(item, lang);
                  const countdown = getTickerCountdown(item.tickerExpiresAt, lang, now);
                  return (
                    <button
                      key={`${loopIdx}-${item.id}`}
                      type="button"
                      tabIndex={loopIdx === 1 ? -1 : undefined}
                      onClick={() => onSelectNotice(item)}
                      className="inline-flex items-center gap-2 text-xs font-medium text-amber-50 hover:text-amber-300 transition-colors whitespace-nowrap py-1 focus:outline-none focus-visible:underline"
                    >
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wide shrink-0 ${getNoticeCategoryBadge(
                          item.category
                        )}`}
                      >
                        {t(item.category)}
                      </span>
                      <span className="font-semibold text-white">{title}</span>
                      {snippet && (
                        <span className="text-emerald-100/80 font-normal">— {snippet}</span>
                      )}
                      {countdown && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-amber-300/95 bg-white/10 px-1.5 py-0.5 rounded shrink-0">
                          <Clock className="w-2.5 h-2.5" />
                          {countdown}
                        </span>
                      )}
                      <span className="text-amber-400/50 pl-1">•</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        {/* Subtle session dismiss button */}
        <button
          type="button"
          onClick={handleDismiss}
          aria-label={t('dismissTicker')}
          title={t('dismissTicker')}
          className="shrink-0 w-8 h-full flex items-center justify-center text-emerald-200/75 hover:text-white hover:bg-white/10 transition-colors z-10"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
