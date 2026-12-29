import { useEffect, useState } from 'react';
import { Download, Share, WifiOff, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { isIOSDevice, isIOSWeb, isStandaloneMode } from '../utils/nativePermissions';

const IOS_HINT_DISMISSED_KEY = 'bh_ios_install_hint_dismissed_v1';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(() => isStandaloneMode());
  const [isIOS, setIsIOS] = useState(() => isIOSDevice());

  useEffect(() => {
    setIsInstalled(isStandaloneMode());
    setIsIOS(isIOSDevice());

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return { isInstallable: !!deferredPrompt, isInstalled, isIOS, install };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  useEffect(() => {
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return isOnline;
}

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { t } = useLanguage();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        onClick={() => void install()}
        className={`inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-xl bg-emerald-800 text-white font-medium hover:bg-emerald-900 active:scale-[0.98] transition-all ${
          compact ? 'min-h-[38px] px-3 text-xs' : 'min-h-[44px] px-4 text-sm w-full'
        }`}
      >
        <Download className="w-4 h-4" />
        {t('installApp')}
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-xl border border-emerald-700/30 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 font-medium transition-colors ${
            compact ? 'min-h-[38px] px-3 text-xs' : 'min-h-[44px] px-4 text-sm w-full'
          }`}
        >
          <Share className="w-4 h-4" />
          {t('installApp')}
        </button>
        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
            <div className="w-full max-w-xs rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 animate-sheet-up">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {t('iosInstallTitle')}
                </h3>
                <button
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {t('iosInstallBody')}
              </p>
              <button
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full min-h-[44px] rounded-xl bg-emerald-800 text-white text-sm font-medium"
              >
                {t('close')}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

export function IOSInstallBanner() {
  const { lang } = useLanguage();
  const [visible, setVisible] = useState(() => {
    if (!isIOSWeb() || isStandaloneMode()) return false;
    try {
      return localStorage.getItem(IOS_HINT_DISMISSED_KEY) !== '1';
    } catch {
      return true;
    }
  });

  if (!visible) return null;

  const dismiss = () => {
    setVisible(false);
    try {
      localStorage.setItem(IOS_HINT_DISMISSED_KEY, '1');
    } catch {
      // ignore storage errors
    }
  };

  return (
    <div
      role="status"
      className="bg-emerald-950 text-emerald-50 border-b border-amber-400/35 px-3.5 py-2.5 flex items-center gap-2.5 text-xs animate-fade-up"
    >
      <span className="w-7 h-7 rounded-lg bg-amber-400/20 border border-amber-400/40 text-amber-300 flex items-center justify-center shrink-0">
        <Share className="w-3.5 h-3.5" />
      </span>
      <p className="flex-1 min-w-0 leading-snug font-medium">
        {lang === 'bn' ? (
          <>
            <strong className="text-amber-300">আইফোনে ইনস্টল করুন:</strong> Share (↑) ট্যাপ করুন → Add to Home Screen
          </>
        ) : (
          <>
            <strong className="text-amber-300">Install on iPhone:</strong> Tap Share (↑) → Add to Home Screen
          </>
        )}
      </p>
      <button
        type="button"
        onClick={dismiss}
        aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Dismiss'}
        className="w-7 h-7 rounded-lg hover:bg-white/10 text-emerald-200 flex items-center justify-center shrink-0 transition-colors"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

export function OfflineBanner() {
  const isOnline = useOnlineStatus();
  const { t } = useLanguage();
  if (isOnline) return null;
  return (
    <div className="bg-amber-600 text-white text-xs font-medium px-4 py-2 flex items-center justify-center gap-2">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>{t('offlineBanner')}</span>
    </div>
  );
}
