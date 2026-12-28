import { Database, ShieldAlert } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

export function FirebaseSetupScreen() {
  const { lang, toggleLang, t } = useLanguage();
  return (
    <div className="min-h-dvh flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-5">
      <div className="w-full max-w-[440px] rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-7 text-center shadow-sm space-y-4">
        <div className="flex justify-end">
          <button
            onClick={toggleLang}
            className="min-h-[34px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            {lang === 'en' ? 'বাংলা' : 'EN'}
          </button>
        </div>
        <div className="mx-auto w-16 h-16 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 flex items-center justify-center">
          <Database className="w-8 h-8 text-emerald-800 dark:text-emerald-400" />
        </div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          {t('firebaseMissingTitle')}
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          {t('firebaseMissingBody')}
        </p>
        <div className="text-left rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-4 text-xs font-mono-data text-slate-700 dark:text-slate-300 space-y-1">
          <div className="flex items-center gap-1.5 font-sans font-semibold text-amber-700 dark:text-amber-300 mb-2">
            <ShieldAlert className="w-4 h-4" />
            <span>Required Environment Variables</span>
          </div>
          <div>VITE_FIREBASE_API_KEY</div>
          <div>VITE_FIREBASE_AUTH_DOMAIN</div>
          <div>VITE_FIREBASE_PROJECT_ID</div>
          <div>VITE_FIREBASE_STORAGE_BUCKET</div>
          <div>VITE_FIREBASE_MESSAGING_SENDER_ID</div>
          <div>VITE_FIREBASE_APP_ID</div>
          <div>VITE_FIREBASE_FIRESTORE_DATABASE_ID</div>
        </div>
      </div>
    </div>
  );
}
