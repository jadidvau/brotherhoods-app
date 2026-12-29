import { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { DEFAULT_BRAND_NAME, DEFAULT_LOGO_URL } from '../config/appVersion';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

export function SplashPage({ onEnter }: { onEnter: () => void }) {
  const { orgSettings, savePreferences } = useAuth();
  const { lang, toggleLang, t } = useLanguage();
  const [exiting, setExiting] = useState(false);
  const enteredRef = useRef(false);
  const pausedRef = useRef(false);

  const finish = () => {
    if (enteredRef.current) return;
    enteredRef.current = true;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      onEnter();
      return;
    }
    setExiting(true);
    window.setTimeout(() => onEnter(), 300);
  };

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const delay = prefersReduced ? 450 : 1550;
    const timer = window.setTimeout(() => {
      if (!pausedRef.current) {
        finish();
      }
    }, delay);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const orgName =
    lang === 'bn'
      ? orgSettings?.nameBn || orgSettings?.name || DEFAULT_BRAND_NAME
      : orgSettings?.name || DEFAULT_BRAND_NAME;

  const handleLangClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    pausedRef.current = true;
    const next = toggleLang();
    void savePreferences({ lang: next });
  };

  return (
    <div
      onClick={finish}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') finish();
      }}
      className={`min-h-dvh bg-emerald-royal-gradient text-white flex flex-col justify-between p-6 pt-safe pb-safe relative overflow-hidden cursor-pointer select-none ${
        exiting ? 'animate-splash-exit' : ''
      }`}
    >
      {/* Ambient gold glow backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[360px] h-[360px] rounded-full bg-amber-400/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 right-0 w-[280px] h-[280px] rounded-full bg-emerald-400/15 blur-3xl"
      />

      <div className="relative z-10 flex justify-end">
        <button
          type="button"
          onClick={handleLangClick}
          className="min-h-[38px] px-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold transition-colors"
        >
          {lang === 'en' ? 'বাংলা' : 'EN'}
        </button>
      </div>

      <div className="relative z-10 flex flex-col items-center text-center space-y-5">
        {/* Animated SVG Shield Crest */}
        <div className="relative w-36 h-40 flex items-center justify-center">
          <svg
            viewBox="0 0 140 160"
            className="w-full h-full drop-shadow-[0_14px_30px_rgba(0,0,0,0.45)]"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="bhGoldStroke" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#FDE68A" />
                <stop offset="50%" stopColor="#D4AF37" />
                <stop offset="100%" stopColor="#B48811" />
              </linearGradient>
              <linearGradient id="bhShieldFill" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#065F46" />
                <stop offset="100%" stopColor="#042F24" />
              </linearGradient>
              <clipPath id="bhShieldClip">
                <path d="M70 8 L128 28 V78 C128 116 102 141 70 152 C38 141 12 116 12 78 V28 Z" />
              </clipPath>
            </defs>
            <path
              d="M70 8 L128 28 V78 C128 116 102 141 70 152 C38 141 12 116 12 78 V28 Z"
              fill="url(#bhShieldFill)"
              opacity="0.96"
            />
            <path
              d="M70 8 L128 28 V78 C128 116 102 141 70 152 C38 141 12 116 12 78 V28 Z"
              fill="none"
              stroke="url(#bhGoldStroke)"
              strokeWidth="4"
              strokeLinejoin="round"
              pathLength={100}
              className="animate-shield-draw"
            />
            <path
              d="M70 16 L120 33 V77 C120 110 98 132 70 142 C42 132 20 110 20 77 V33 Z"
              fill="none"
              stroke="#FDE68A"
              strokeOpacity="0.35"
              strokeWidth="1.2"
              pathLength={100}
              className="animate-shield-draw"
            />
            <g clipPath="url(#bhShieldClip)">
              <rect
                x="-60"
                y="0"
                width="48"
                height="160"
                fill="#FDE68A"
                fillOpacity="0.22"
                transform="skewX(-22)"
                className="animate-gold-sweep"
              />
            </g>
          </svg>
          <div className="absolute inset-0 flex items-center justify-center pb-2">
            <div className="w-20 h-20 rounded-2xl overflow-hidden border border-amber-300/60 shadow-xl bg-emerald-950">
              <img
                src={orgSettings?.logoUrl || DEFAULT_LOGO_URL}
                alt={orgName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>

        <div className="space-y-1.5 animate-fade-up">
          <h1 className="text-3xl font-bold tracking-tight text-amber-200 text-balance">
            {orgName}
          </h1>
          {orgSettings?.estYear && (
            <p className="text-xs font-medium tracking-wide text-emerald-100/80">
              {t('est')} {orgSettings.estYear}
            </p>
          )}
          {(orgSettings?.motto || orgSettings?.mottoBn) && (
            <p className="text-sm text-emerald-50/90 max-w-[280px] mx-auto pt-1 leading-relaxed">
              {lang === 'bn'
                ? orgSettings.mottoBn || orgSettings.motto
                : orgSettings.motto || orgSettings.mottoBn}
            </p>
          )}
        </div>
      </div>

      <div className="relative z-10 space-y-2.5 pb-4">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            finish();
          }}
          className="w-full min-h-[52px] rounded-2xl bg-amber-400 hover:bg-amber-300 text-emerald-950 text-sm font-bold flex items-center justify-center gap-2 shadow-lg press-spring"
        >
          <span>{t('getStarted')}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
        <p className="text-center text-[11px] text-emerald-100/70">{t('tapToSkip')}</p>
      </div>
    </div>
  );
}
