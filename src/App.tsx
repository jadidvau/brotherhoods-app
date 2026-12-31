/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, Home, MessageCircle, User, Wallet } from 'lucide-react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { collection, doc, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db, isFirebaseConfigured } from './config/firebase';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LanguageProvider, useLanguage } from './context/LanguageContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LiveNoticeTicker } from './components/LiveNoticeTicker';
import { FloatingChatBubble } from './components/FloatingChatBubble';
import { NoticeDetailModal } from './components/NoticeDetailModal';
import { IOSInstallBanner, OfflineBanner } from './components/PWAInstallButton';
import { UpdateModal } from './components/UpdateModal';
import { isIOSWeb } from './utils/nativePermissions';
import { chatHead } from './plugins/chatHead';
import {
  initLocalNotificationTapHandler,
  showPhoneAlert,
} from './services/localNotificationService';
import {
  bindOneSignalUser,
  initOneSignal,
  requestOneSignalPermission,
} from './services/oneSignalService';
import {
  checkForRemoteUpdate,
  compareVersions,
  dismissRelease,
  parseAppUpdateToRelease,
  parseVersion,
  type AppUpdateDoc,
  type UpdateCheckResult,
} from './services/updateService';
import { getChatBubbleEnabled } from './utils/chatPreferences';
import { playCrystalChime } from './utils/notificationSound';
import type { AppRoute, EventItem, LoanRequest, NoticeItem, RemoteRelease } from './types';

import { FirebaseSetupScreen } from './pages/FirebaseSetupScreen';
import { SplashPage } from './pages/SplashPage';
import { BootstrapAdminPage, LoginPage, RegisterPage } from './pages/AuthPages';
import { HomePage } from './pages/HomePage';
import { InstallmentsPage } from './pages/InstallmentsPage';
import { LedgerPage } from './pages/LedgerPage';
import { LoansPage } from './pages/LoansPage';
import { PollsPage } from './pages/PollsPage';
import { ChatPage } from './pages/ChatPage';
import { ProfilePage } from './pages/ProfilePage';
import { AdminPage } from './pages/AdminPage';
import { DeveloperPage } from './pages/DeveloperPage';
import { RulesPage } from './pages/RulesPage';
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
const AUTO_UPDATE_DEDUPE_MS = 1500;

function AppShell() {
  const { firebaseUser, profile, authReady, isActiveMember, isAdmin, isFinanceOfficer } = useAuth();
  const canViewMemberContent = Boolean(firebaseUser && isActiveMember);
  const { lang, t } = useLanguage();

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
  const [unseenNoticesCount, setUnseenNoticesCount] = useState(0);
  const [hasUnreadMention, setHasUnreadMention] = useState(false);
  const [pendingLoansCount, setPendingLoansCount] = useState(0);
  const [bootFallbackReady, setBootFallbackReady] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setBootFallbackReady(true), 5000);
    return () => window.clearTimeout(timer);
  }, []);

  const routeRef = useRef<AppRoute>(route);
  const tickerNoticeRef = useRef<NoticeItem | null>(tickerNotice);
  const releaseRef = useRef<RemoteRelease | null>(availableRelease);
  const isActiveMemberRef = useRef<boolean>(isActiveMember);
  const langRef = useRef<'en' | 'bn'>(lang);
  const latestUnreadRef = useRef<number>(0);
  const lastAutoCheckMsRef = useRef<number>(0);
  const bootMsRef = useRef<number>(Date.now());
  const seenAlertIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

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
    if (r === 'notices') {
      setUnseenNoticesCount(0);
    }
    if (r === 'chat') {
      setHasUnreadMention(false);
    }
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
        if (!releaseRef.current.forceUpdate) {
          setAvailableRelease(null);
        }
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

  const runAutoUpdateCheck = useCallback(async (respectDedupe = false) => {
    if (!isFirebaseConfigured || isIOSWeb()) return;
    const now = Date.now();
    if (respectDedupe && now - lastAutoCheckMsRef.current < AUTO_UPDATE_DEDUPE_MS) {
      return;
    }
    lastAutoCheckMsRef.current = now;
    const res = await checkForRemoteUpdate({ manual: false });
    setLastUpdateCheck(res);
    if (res.hasUpdate && res.release && (!res.dismissed || res.release.forceUpdate)) {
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
      try {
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
      } catch {
        // ignore native ChatHead plugin errors so startup never hangs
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
              setAvailableRelease(null);
            }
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

  // Real-time in-app update broadcast listener (`app_updates/latest`)
  useEffect(() => {
    if (!db || !isFirebaseConfigured || !firebaseUser?.uid || isIOSWeb()) return;
    const unsub = onSnapshot(
      doc(db, 'app_updates', 'latest'),
      (snap) => {
        if (!snap.exists()) return;
        const parsed = parseAppUpdateToRelease(snap.data() as AppUpdateDoc);
        if (!parsed || !parsed.isNewer) return;
        const { release } = parsed;
        setAvailableRelease((prev) => {
          if (!prev) return release;
          const prevV = parseVersion(prev.tagName, prev.versionCode);
          const nextV = parseVersion(release.tagName, release.versionCode);
          if (prevV && nextV && compareVersions(nextV, prevV) > 0) {
            return release;
          }
          if (release.versionCode > prev.versionCode) {
            return release;
          }
          return prev;
        });
      },
      () => {}
    );
    return () => unsub();
  }, [firebaseUser?.uid]);

  // Initialize OneSignal push SDK (Android native + Web/iOS PWA) without blocking startup
  useEffect(() => {
    void initOneSignal((target) => {
      navigate(target, true);
    });
  }, [navigate]);

  // Bind verified member identity & tags in OneSignal for targeted @mention & admin push
  useEffect(() => {
    if (!firebaseUser?.uid || !isActiveMember) return;
    const role = profile?.role || (isAdmin ? 'admin' : 'member');
    const memberId = profile?.memberId || '';
    void bindOneSignalUser({
      uid: firebaseUser.uid,
      role,
      memberId,
    });

    if (Capacitor.isNativePlatform()) {
      const promptKey = `bh_os_prompted_${firebaseUser.uid}`;
      try {
        if (localStorage.getItem(promptKey) !== '1') {
          localStorage.setItem(promptKey, '1');
          void requestOneSignalPermission(false);
        }
      } catch {
        // ignore storage errors
      }
    }
  }, [firebaseUser?.uid, isActiveMember, isAdmin, profile?.role, profile?.memberId]);

  // Register Android notification tap router
  useEffect(() => {
    let cleanup: (() => void) | undefined;
    let cancelled = false;
    void initLocalNotificationTapHandler((target) => {
      navigate(target, true);
    }).then((fn) => {
      if (cancelled) fn();
      else cleanup = fn;
    });
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [navigate]);

  // Clear any notice state when user logs out or loses verified member access
  useEffect(() => {
    if (!canViewMemberContent) {
      setTickerNotice(null);
      setHasActiveTicker(false);
      setUnseenNoticesCount(0);
      setHasUnreadMention(false);
    }
  }, [canViewMemberContent]);

  // Real-time phone alerts for NEW notices & events (verified members only, after app boot)
  useEffect(() => {
    if (!db || !isFirebaseConfigured || !canViewMemberContent) return;
    const firestore = db;
    const extractMs = (ts: unknown): number => {
      if (!ts) return 0;
      if (typeof ts === 'object' && ts !== null && 'toMillis' in ts) {
        return Number((ts as { toMillis: () => number }).toMillis());
      }
      if (typeof ts === 'string' || typeof ts === 'number') {
        const ms = new Date(ts).getTime();
        return Number.isFinite(ms) ? ms : 0;
      }
      return 0;
    };

    let initNotices = true;
    const unsubNotices = onSnapshot(
      query(collection(firestore, 'notices'), orderBy('createdAt', 'desc'), limit(5)),
      (snap) => {
        if (initNotices) {
          snap.docs.forEach((d) => seenAlertIdsRef.current.add(`notice_${d.id}`));
          initNotices = false;
          return;
        }
        snap.docChanges().forEach((change) => {
          if (change.type !== 'added') return;
          const key = `notice_${change.doc.id}`;
          if (seenAlertIdsRef.current.has(key)) return;
          seenAlertIdsRef.current.add(key);
          const data = change.doc.data() as NoticeItem;
          const createdMs = extractMs(data.createdAt);
          if (createdMs > 0 && createdMs < bootMsRef.current - 5000) return;

          if (routeRef.current !== 'notices') {
            setUnseenNoticesCount((c) => c + 1);
          }
          const isBn = langRef.current === 'bn';
          playCrystalChime(false);
          void showPhoneAlert({
            title: isBn ? `নতুন নোটিশ: ${data.titleBn || data.title}` : `New Notice: ${data.title}`,
            body: (isBn ? data.bodyBn || data.body : data.body || '').slice(0, 140),
            route: 'notices',
          });
        });
      },
      () => {}
    );

    let initEvents = true;
    const unsubEvents = onSnapshot(
      query(collection(firestore, 'events'), orderBy('createdAt', 'desc'), limit(5)),
      (snap) => {
        if (initEvents) {
          snap.docs.forEach((d) => seenAlertIdsRef.current.add(`event_${d.id}`));
          initEvents = false;
          return;
        }
        snap.docChanges().forEach((change) => {
          if (change.type !== 'added') return;
          const key = `event_${change.doc.id}`;
          if (seenAlertIdsRef.current.has(key)) return;
          seenAlertIdsRef.current.add(key);
          const data = change.doc.data() as EventItem;
          const createdMs = extractMs(data.createdAt);
          if (createdMs > 0 && createdMs < bootMsRef.current - 5000) return;

          const isBn = langRef.current === 'bn';
          playCrystalChime(false);
          void showPhoneAlert({
            title: isBn ? `নতুন মিটিং / ইভেন্ট` : `New Event / Meeting`,
            body: `${isBn ? data.titleBn || data.title : data.title}${data.date ? ` · ${data.date}` : ''}`,
            route: 'events',
          });
        });
      },
      () => {}
    );

    return () => {
      unsubNotices();
      unsubEvents();
    };
  }, [canViewMemberContent]);

  // Admin & Manager real-time alerts & badge count for new loan requests
  useEffect(() => {
    if (!db || !isFinanceOfficer) {
      setPendingLoansCount(0);
      return;
    }
    const firestore = db;
    let initLoans = true;
    const unsub = onSnapshot(
      query(collection(firestore, 'loan_requests'), orderBy('createdAt', 'desc'), limit(20)),
      (snap) => {
        const pendingCount = snap.docs.filter((d) => {
          const st = (d.data() as LoanRequest).status;
          return st === 'pending' || st === 'approved_awaiting_disbursement';
        }).length;
        setPendingLoansCount(pendingCount);

        if (initLoans) {
          snap.docs.forEach((d) => seenAlertIdsRef.current.add(`loan_${d.id}`));
          initLoans = false;
          return;
        }
        snap.docChanges().forEach((change) => {
          if (change.type !== 'added') return;
          const key = `loan_${change.doc.id}`;
          if (seenAlertIdsRef.current.has(key)) return;
          seenAlertIdsRef.current.add(key);
          const data = change.doc.data() as LoanRequest;
          if (data.status !== 'pending') return;
          const isBn = langRef.current === 'bn';
          playCrystalChime(false);
          void showPhoneAlert({
            title: isBn ? 'নতুন ঋণের আবেদন' : 'New Loan Request',
            body: `${data.memberName} — ৳${data.amount} (${data.durationMonths}m)`,
            route: 'admin',
          });
        });
      },
      () => setPendingLoansCount(0)
    );
    return () => unsub();
  }, [isFinanceOfficer]);

  if (!isFirebaseConfigured) {
    return <FirebaseSetupScreen />;
  }

  if (!authReady && !bootFallbackReady) {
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
            pendingLoansCount={pendingLoansCount}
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
      case 'rules':
        return <RulesPage navigate={navigate} />;
      case 'developer':
        return <DeveloperPage onBack={() => navigate(developerOrigin, true)} />;
      case 'ledger':
        return <LedgerPage navigate={navigate} />;
      case 'loans':
        return <LoansPage navigate={navigate} />;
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
      <div className="w-full max-w-[480px] min-h-dvh bg-slate-50 dark:bg-slate-950 shadow-xl flex flex-col relative overflow-x-clip px-safe">
        <div
          aria-hidden="true"
          className="sticky top-0 z-50 w-full h-[env(safe-area-inset-top)] bg-[#064E3B] shrink-0"
        />
        <OfflineBanner />
        {route !== 'splash' && <IOSInstallBanner />}
        <main className={`flex-1 transition-[padding] duration-300 ${mainPaddingClass}`}>
          <div key={route} className={route === 'chat' ? 'h-full' : 'animate-fade-up'}>
            {renderPage()}
          </div>
        </main>

        <LiveNoticeTicker
          hidden={hideBottomNav || !canViewMemberContent}
          onSelectNotice={setTickerNotice}
          onActiveChange={setHasActiveTicker}
        />

        <FloatingChatBubble
          currentRoute={route}
          navigate={navigate}
          onUnreadCountChange={(count) => {
            latestUnreadRef.current = count;
          }}
          onUnreadMentionChange={setHasUnreadMention}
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
                const badgeCount =
                  item.id === 'notices'
                    ? unseenNoticesCount
                    : item.id === 'profile' && isFinanceOfficer
                      ? pendingLoansCount
                      : 0;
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
                    <span className="relative">
                      <Icon
                        className={`w-5 h-5 transition-transform duration-200 ${active ? '-translate-y-0.5' : ''}`}
                        strokeWidth={active ? 2.4 : 1.9}
                      />
                      {item.id === 'chat' && hasUnreadMention && (
                        <span
                          aria-label="Unread mention"
                          className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-amber-400 text-emerald-950 text-[10px] font-black flex items-center justify-center leading-none shadow-xs animate-pulse"
                        >
                          @
                        </span>
                      )}
                      {badgeCount > 0 && (
                        <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[9px] font-bold flex items-center justify-center leading-none">
                          {badgeCount > 9 ? '9+' : badgeCount}
                        </span>
                      )}
                    </span>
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
          notice={canViewMemberContent ? tickerNotice : null}
          onClose={() => setTickerNotice(null)}
        />

        {availableRelease && !isIOSWeb() && (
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
