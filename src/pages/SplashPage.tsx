import { ArrowRight } from 'lucide-react';
import { DEFAULT_BRAND_NAME, DEFAULT_LOGO_URL } from '../config/appVersion';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

export function SplashPage({ onEnter }: { onEnter: () => void }) {
  const { orgSettings } = useAuth();
  const { lang, toggleLang, t } = useLanguage();

  const orgName =
    lang === 'bn'
      ? orgSettings?.nameBn || orgSettings?.name || DEFAULT_BRAND_NAME
      : orgSettings?.name || DEFAULT_BRAND_NAME;

  return (
    <div className="min-h-dvh bg-emerald-royal-gradient text-white flex flex-col justify-between p-6 pt-safe pb-safe relative overflow-hidden">
      <div className="flex justify-end">
        <button
          onClick={toggleLang}
          className="min-h-[38px] px-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold transition-colors"
        >
          {lang === 'en' ? 'বাংলা' : 'EN'}
        </button>
      </div>

      <div className="flex flex-col items-center text-center space-y-5 animate-fade-up">
        <div className="w-28 h-28 rounded-3xl overflow-hidden border-2 border-amber-400/70 shadow-2xl bg-emerald-950">
          <img
            src={orgSettings?.logoUrl || DEFAULT_LOGO_URL}
            alt={orgName}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
        <div className="space-y-1.5">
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
              {lang === 'bn' ? orgSettings.mottoBn || orgSettings.motto : orgSettings.motto || orgSettings.mottoBn}
            </p>
          )}
        </div>
      </div>

      <div className="space-y-3 pb-4">
        <button
          onClick={onEnter}
          className="w-full min-h-[52px] rounded-2xl bg-amber-400 hover:bg-amber-300 text-emerald-950 text-sm font-bold flex items-center justify-center gap-2 shadow-lg transition-all active:scale-[0.98]"
        >
          <span>{t('getStarted')}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
