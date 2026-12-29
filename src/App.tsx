/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, Home, MessageCircle, User, Wallet } from 'lucide-react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { isFirebaseConfigured } from './config/firebase';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LanguageProvider, useLanguage } from './context/LanguageContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LiveNoticeTicker } from './components/LiveNoticeTicker';
import { FloatingChatBubble } from './components/FloatingChatBubble';
import { NoticeDetailModal } from './components/NoticeDetailModal';
import { OfflineBanner } from './components/PWAInstallButton';
import { UpdateModal } from './components/UpdateModal';
import { chatHead } from './plugins/chatHead';
import {
  checkForRemoteUpdate,
  dismissRelease,
  type UpdateCheckResult,
} from './services/updaterService';
import { getChatBubbleEnabled } from './utils/chatPreferences';
import type { AppRoute, NoticeItem, RemoteRelease } from './types';

import { FirebaseSetupScreen } from './pages/FirebaseSetupScreen';
import { SplashPage } from './pages/SplashPage';
import { BootstrapAdminPage, LoginPage, RegisterPage } from './pages/AuthPages';
import { HomePage } from './pages/HomePage';
import { InstallmentsPage } from './pages/InstallmentsPage';
import { LedgerPage } from './pages/LedgerPage';
import { PollsPage } from './pages/PollsPage';
import { ChatPage } from './pages/ChatPage';
import { ProfilePage } from './pages/ProfilePage';
import { AdminPage } from './pages/AdminPage';
import { DeveloperPage } from './pages/DeveloperPage';
import {
  AboutPage,
  BloodPage,
  DirectoryPage,
  EventsPage,
  GalleryPage,
  MeetingsPage,
  MembersPage,
  NoticesPage,
  NotificationsPage,
  ReceiptsPage,
} from './pages/CommunityPages';

const SPLASH_SEEN_KEY = 'bh_splash_seen';
const AUTO_UPDATE_THROTTLE_MS = 3 * 60 * 1000;

function AppShell() {
  const { authReady, isActiveMember } = useAuth();
  const { t } = useLanguage();

  const [route, setRoute] = useState<AppRoute>(() => {
    try {
      return sessionStorage.getItem(SPLASH_SEEN_KEY) === '1' ? 'home' : 'splash';
    } catch {
      return 'splash';
    }
  });
  const [availableRelease, setAvailableRelease] = useState<RemoteRelease | null>(null);
  const [lastUpdateCheck, setLastUpdateCheck] = useState<UpdateCheckResult | null>(null);
  const [hasActiveTicker, setHasActiveTicker] = useState(false);
  const [tickerNotice, setTickerNotice] = useState<NoticeItem | null>(null);
  const [developerOrigin, setDeveloperOrigin] = useState<AppRoute>('profile');

  const routeRef = useRef<AppRoute>(route);
  const tickerNoticeRef = useRef<NoticeItem | null>(tickerNotice);
  const releaseRef = useRef<RemoteRelease | null>(availableRelease);
  const isActiveMemberRef = useRef<boolean>(isActiveMember);
  const latestUnreadRef = useRef<number>(0);
  const lastAutoCheckMsRef = useRef<number>(0);

  useEffect(() => {
    routeRef.current = route;
  }, [route]);

  useEffect(() => {
    tickerNoticeRef.current = tickerNotice;
  }, [tickerNotice]);

  useEffect(() => {
    releaseRef.current = availableRelease;
  }, [availableRelease]);

  useEffect(() => {
    isActiveMemberRef.current = isActiveMember;
  }, [isActiveMember]);

  const navigate = useCallback((r: AppRoute, replaceHistory = false) => {
    setTickerNotice(null);
    if (r === 'developer' && routeRef.current !== 'developer') {
      setDeveloperOrigin(routeRef.current === 'about' ? 'about' : 'profile');
    }
    setRoute(r);
    try {
      if (replaceHistory) {
        window.history.replaceState({ route: r }, '');
      } else if (routeRef.current !== r) {
        window.history.pushState({ route: r }, '');
      }
    } catch {
      // ignore history errors inside restricted webviews
    }
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  // Browser back button / swipe-back support
  useEffect(() => {
    const onPopState = (e: PopStateEvent) => {
      if (tickerNoticeRef.current) {
        setTickerNotice(null);
        return;
      }
      if (releaseRef.current) {
        setAvailableRelease(null);
        return;
      }
      const next = (e.state as { route?: AppRoute } | null)?.route;
      if (next) {
        setRoute(next);
      } else if (routeRef.current !== 'home' && routeRef.current !== 'splash') {
        setRoute('home');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const runAutoUpdateCheck = useCallback(async (respectThrottle = false) => {
    if (!isFirebaseConfigured) return;
    const now = Date.now();
    if (respectThrottle && now - lastAutoCheckMsRef.current < AUTO_UPDATE_THROTTLE_MS) {
      return;
    }
    lastAutoCheckMsRef.current = now;
    const res = await checkForRemoteUpdate({ manual: false });
    setLastUpdateCheck(res);
    if (res.hasUpdate && res.release && !res.dismissed) {
      setAvailableRelease(res.release);
    }
  }, []);

  const handleOpenTabIntent = useCallback(
    (tab: string | null) => {
      if (tab === 'group') {
        try {
          sessionStorage.setItem(SPLASH_SEEN_KEY, '1');
        } catch {
          // ignore
        }
        navigate('chat', true);
      }
    },
    [navigate]
  );

  // Check cold-launch openTab intent and subscribe for warm-resume intents
  useEffect(() => {
    let cleanupListener: (() => void) | undefined;
    let cancelled = false;

    const init = async () => {
      const initialTab = await chatHead.consumeOpenTab();
      if (!cancelled) handleOpenTabIntent(initialTab);
      const remove = await chatHead.addOpenTabListener((tab) => {
        handleOpenTabIntent(tab);
      });
      if (cancelled) {
        remove();
      } else {
        cleanupListener = remove;
      }
    };
    void init();

    return () => {
      cancelled = true;
      cleanupListener?.();
    };
  }, [handleOpenTabIntent]);

  // Capacitor Android hardware back button & appStateChange lifecycle
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let removed = false;
    const removers: Array<() => void | Promise<void>> = [];

    const register = async () => {
      try {
        const backHandle = await CapApp.addListener('backButton', () => {
          if (tickerNoticeRef.current) {
            setTickerNotice(null);
            return;
          }
          if (releaseRef.current) {
            if (!releaseRef.current.forceUpdate) {
              dismissRelease(releaseRef.current.tagName);
            }
            setAvailableRelease(null);
            return;
          }
          const current = routeRef.current;
          if (current !== 'home' && current !== 'splash') {
            navigate('home', true);
            return;
          }
          void CapApp.exitApp();
        });
        if (removed) {
          void backHandle.remove();
        } else {
          removers.push(() => backHandle.remove());
        }

        const stateHandle = await CapApp.addListener('appStateChange', ({ isActive }) => {
          if (isActive) {
            void chatHead.hideChatHead();
            void chatHead.consumeOpenTab().then((tab) => {
              if (tab) handleOpenTabIntent(tab);
            });
            void runAutoUpdateCheck(true);
          } else {
            if (isActiveMemberRef.current && getChatBubbleEnabled()) {
              void chatHead.canDrawOverlays().then((granted) => {
                if (granted) {
                  void chatHead.showChatHead({ unreadCount: latestUnreadRef.current });
                }
              });
            }
          }
        });
        if (removed) {
          void stateHandle.remove();
        } else {
          removers.push(() => stateHandle.remove());
        }
      } catch {
        // ignore if plugin unavailable
      }
    };
    void register();

    return () => {
      removed = true;
      removers.forEach((fn) => void fn());
    };
  }, [navigate, handleOpenTabIntent, runAutoUpdateCheck]);

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    const timer = window.setTimeout(() => void runAutoUpdateCheck(false), 1800);
    return () => {
      window.clearTimeout(timer);
    };
  }, [runAutoUpdateCheck]);

  if (!isFirebaseConfigured) {
    return <FirebaseSetupScreen />;
  }

  if (!authReady) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center gap-3 bg-emerald-950 text-amber-200 text-sm font-medium">
        <span className="w-7 h-7 rounded-full border-2 border-amber-300/30 border-t-amber-300 animate-spin" />
        <span>{t('loading')}</span>
      </div>
    );
  }

  const enterFromSplash = () => {
    try {
      sessionStorage.setItem(SPLASH_SEEN_KEY, '1');
    } catch {
      // ignore
    }
    navigate('home', true);
  };

  const hideBottomNav = route === 'splash' || route === 'login' || route === 'register';

  const navItems: { id: AppRoute; label: string; icon: typeof Home }[] = [
    { id: 'home', label: t('navHome'), icon: Home },
    { id: 'installments', label: t('navInstallments'), icon: Wallet },
    { id: 'chat', label: t('navChat'), icon: MessageCircle },
    { id: 'notices', label: t('navNotices'), icon: Bell },
    { id: 'profile', label: t('navProfile'), icon: User },
  ];

  const renderPage = () => {
    switch (route) {
      case 'splash':
        return <SplashPage onEnter={enterFromSplash} />;
      case 'login':
        return <LoginPage navigate={navigate} />;
      case 'register':
        return <RegisterPage navigate={navigate} />;
      case 'bootstrap':
        return <BootstrapAdminPage navigate={navigate} />;
      case 'home':
        return <HomePage navigate={navigate} />;
      case 'installments':
        return <InstallmentsPage navigate={navigate} />;
      case 'chat':
        return <ChatPage navigate={navigate} hasActiveTicker={hasActiveTicker} />;
      case 'notices':
        return <NoticesPage navigate={navigate} hasActiveTicker={hasActiveTicker} />;
      case 'profile':
        return (
          <ProfilePage
            navigate={navigate}
            onUpdateFound={(rel) => setAvailableRelease(rel)}
            initialUpdateCheck={lastUpdateCheck}
            onUpdateCheckResult={setLastUpdateCheck}
          />
        );
      case 'events':
        return <EventsPage navigate={navigate} hasActiveTicker={hasActiveTicker} />;
      case 'blood':
        return <BloodPage navigate={navigate} />;
      case 'members':
        return <MembersPage navigate={navigate} />;
      case 'gallery':
        return <GalleryPage navigate={navigate} />;
      case 'about':
        return <AboutPage navigate={navigate} />;
      case 'developer':
        return <DeveloperPage onBack={() => navigate(developerOrigin, true)} />;
      case 'ledger':
        return <LedgerPage navigate={navigate} />;
      case 'polls':
        return <PollsPage navigate={navigate} hasActiveTicker={hasActiveTicker} />;
      case 'notifications':
        return <NotificationsPage navigate={navigate} />;
      case 'meetings':
        return <MeetingsPage navigate={navigate} />;
      case 'receipts':
        return <ReceiptsPage navigate={navigate} />;
      case 'directory':
        return <DirectoryPage navigate={navigate} />;
      case 'admin':
        return <AdminPage navigate={navigate} />;
      default:
        return <HomePage navigate={navigate} />;
    }
  };

  const mainPaddingClass =
    hideBottomNav || route === 'chat'
      ? ''
      : hasActiveTicker
        ? 'pb-[calc(6.75rem+max(env(safe-area-inset-bottom),0.5rem))]'
        : 'pb-[calc(4.5rem+max(env(safe-area-inset-bottom),0.5rem))]';

  return (
    <div className="min-h-dvh bg-slate-200/70 dark:bg-black flex justify-center">
      <div className="w-full max-w-[480px] min-h-dvh bg-slate-50 dark:bg-slate-950 shadow-xl flex flex-col relative overflow-x-clip">
        <div
          aria-hidden="true"
          className="sticky top-0 z-50 w-full h-[env(safe-area-inset-top)] bg-[#064E3B] shrink-0"
        />
        <OfflineBanner />
        <main className={`flex-1 transition-[padding] duration-300 ${mainPaddingClass}`}>
          <div key={route} className={route === 'chat' ? 'h-full' : 'animate-fade-up'}>
            {renderPage()}
          </div>
        </main>

        <LiveNoticeTicker
          hidden={hideBottomNav}
          onSelectNotice={setTickerNotice}
          onActiveChange={setHasActiveTicker}
        />

        <FloatingChatBubble
          currentRoute={route}
          navigate={navigate}
          onUnreadCountChange={(count) => {
            latestUnreadRef.current = count;
          }}
        />

        {!hideBottomNav && (
          <nav
            aria-label="Primary"
            className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[480px] z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
          >
            <div className="relative grid grid-cols-5 h-16 items-center">
              {(() => {
                const activeIdx = navItems.findIndex((item) => item.id === route);
                if (activeIdx < 0) return null;
                return (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 left-0 h-[3px] w-1/5 flex justify-center transition-transform duration-300 ease-out"
                    style={{ transform: `translateX(${activeIdx * 100}%)` }}
                  >
                    <span className="h-full w-10 rounded-b-full bg-gradient-to-r from-emerald-700 via-amber-400 to-emerald-700 dark:from-emerald-400 dark:via-amber-300 dark:to-emerald-400" />
                  </span>
                );
              })()}
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = route === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => navigate(item.id)}
                    className={`flex flex-col items-center justify-center gap-0.5 min-h-[48px] transition-all duration-200 active:scale-95 ${
                      active
                        ? 'text-emerald-800 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <Icon
                      className={`w-5 h-5 transition-transform duration-200 ${active ? '-translate-y-0.5' : ''}`}
                      strokeWidth={active ? 2.4 : 1.9}
                    />
                    <span className={`text-[10px] whitespace-nowrap ${active ? 'font-bold' : 'font-medium'}`}>
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </nav>
        )}

        <NoticeDetailModal
          notice={tickerNotice}
          onClose={() => setTickerNotice(null)}
        />

        {availableRelease && (
          <UpdateModal
            release={availableRelease}
            onDismiss={() => {
              if (!availableRelease.forceUpdate) {
                dismissRelease(availableRelease.tagName);
              }
              setAvailableRelease(null);
            }}
          />
        )}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <LanguageProvider>
          <ToastProvider>
            <AuthProvider>
              <AppShell />
            </AuthProvider>
          </ToastProvider>
        </LanguageProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
