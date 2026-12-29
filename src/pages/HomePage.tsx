import { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Calendar,
  ChevronRight,
  Clock,
  Droplets,
  HandCoins,
  Image as ImageIcon,
  Info,
  Moon,
  Phone,
  Shield,
  Sun,
  Users,
  Vote,
  Wallet,
} from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import { DEFAULT_BRAND_NAME, DEFAULT_LOGO_URL } from '../config/appVersion';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { EmptyState } from '../components/EmptyState';
import { LocationWeatherCard } from '../components/LocationWeatherCard';
import { MembersOnlyGate } from '../components/MembersOnlyGate';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { WhatsAppHelpButton } from '../components/WhatsAppHelpButton';
import { CardSkeleton } from '../components/Skeletons';
import { NoticeDetailModal, getNoticeCategoryBadge } from '../components/NoticeDetailModal';
import type {
  AppRoute,
  EventItem,
  InstallmentRecord,
  InstallmentSchedule,
  MemberInstallmentOverride,
  NoticeItem,
} from '../types';
import { formatCurrency, formatDate, toLocalDigits } from '../utils/format';
import { computeMemberInstallmentSummary } from '../utils/installmentUtils';
import { getNoticeBody, getNoticeTitle } from '../utils/noticeUtils';

export function HomePage({ navigate }: { navigate: (r: AppRoute) => void }) {
  const {
    firebaseUser,
    profile,
    isAdmin,
    isActiveMember,
    bootstrapInitialized,
    orgSettings,
    unreadNotifications,
    savePreferences,
  } = useAuth();
  const { lang, toggleLang, t } = useLanguage();
  const { theme, toggleTheme } = useTheme();

  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedNotice, setSelectedNotice] = useState<NoticeItem | null>(null);

  // Member real-time due card state (strictly from published schedule + override + paid records)
  const currentYear = new Date().getFullYear();
  const [schedule, setSchedule] = useState<InstallmentSchedule | null>(null);
  const [override, setOverride] = useState<MemberInstallmentOverride | null>(null);
  const [instRecords, setInstRecords] = useState<InstallmentRecord[]>([]);

  const canViewMemberContent = Boolean(firebaseUser && isActiveMember);

  useEffect(() => {
    if (!db || !canViewMemberContent) {
      setNotices([]);
      setEvents([]);
      setSelectedNotice(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    const firestore = db;
    const unsubNotices = onSnapshot(
      query(collection(firestore, 'notices'), orderBy('createdAt', 'desc'), limit(3)),
      (snap) => {
        setNotices(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<NoticeItem, 'id'>) })));
        setLoading(false);
      },
      () => {
        setLoading(false);
      }
    );

    const fetchEvents = async () => {
      try {
        const eSnap = await getDocs(
          query(collection(firestore, 'events'), orderBy('date', 'desc'), limit(3))
        );
        setEvents(eSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<EventItem, 'id'>) })));
      } catch {
        setEvents([]);
      }
    };
    void fetchEvents();

    return () => {
      unsubNotices();
    };
  }, [canViewMemberContent]);

  useEffect(() => {
    if (!db || !firebaseUser?.uid || !isActiveMember) {
      setSchedule(null);
      setOverride(null);
      setInstRecords([]);
      return;
    }
    const firestore = db;
    const uid = firebaseUser.uid;
    const unsubSched = onSnapshot(
      doc(firestore, 'installment_schedules', String(currentYear)),
      (s) => setSchedule(s.exists() ? ({ id: s.id, ...(s.data() as Omit<InstallmentSchedule, 'id'>) }) : null),
      () => setSchedule(null)
    );
    const unsubOver = onSnapshot(
      doc(firestore, 'installment_schedules', String(currentYear), 'overrides', uid),
      (s) => setOverride(s.exists() ? ({ id: s.id, ...(s.data() as Omit<MemberInstallmentOverride, 'id'>) }) : null),
      () => setOverride(null)
    );
    const unsubInst = onSnapshot(
      query(collection(firestore, 'installments'), where('uid', '==', uid), where('year', '==', currentYear)),
      (s) => setInstRecords(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InstallmentRecord, 'id'>) }))),
      () => setInstRecords([])
    );
    return () => {
      unsubSched();
      unsubOver();
      unsubInst();
    };
  }, [firebaseUser?.uid, isActiveMember, currentYear]);

  const dueSummary = useMemo(
    () => computeMemberInstallmentSummary({ schedule, override, records: instRecords }),
    [schedule, override, instRecords]
  );

  const currency = orgSettings?.currency || '৳';
  const orgName =
    lang === 'bn'
      ? orgSettings?.nameBn || orgSettings?.name || DEFAULT_BRAND_NAME
      : orgSettings?.name || DEFAULT_BRAND_NAME;

  const quickItems: { label: string; route: AppRoute; icon: typeof Users; memberOnly?: boolean }[] = [
    { label: t('events'), route: 'events', icon: Calendar, memberOnly: true },
    { label: t('bloodDonors'), route: 'blood', icon: Droplets },
    { label: t('members'), route: 'members', icon: Users, memberOnly: true },
    { label: t('gallery'), route: 'gallery', icon: ImageIcon },
    { label: t('ledger'), route: 'ledger', icon: Wallet, memberOnly: true },
    { label: lang === 'bn' ? 'ঋণ / ধার' : 'Loans', route: 'loans', icon: HandCoins, memberOnly: true },
    { label: t('polls'), route: 'polls', icon: Vote, memberOnly: true },
    { label: t('directory'), route: 'directory', icon: Phone, memberOnly: true },
    { label: t('about'), route: 'about', icon: Info },
  ];

  return (
    <div className="space-y-5 pb-6 animate-fade-up">
      {/* Header Hero Card */}
      <div className="bg-emerald-royal-gradient text-white px-5 pt-safe pb-6 rounded-b-[2rem] shadow-md space-y-5">
        <div className="flex items-center justify-between gap-2 pt-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={orgSettings?.logoUrl || DEFAULT_LOGO_URL}
              alt={orgName}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-xl object-cover border border-amber-400/50 shrink-0"
            />
            <div className="min-w-0">
              <div className="text-base font-bold text-amber-200 truncate">{orgName}</div>
              {orgSettings?.estYear && (
                <div className="text-[11px] text-emerald-100/80">
                  {t('est')} {orgSettings.estYear}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => {
                const next = toggleLang();
                if (firebaseUser) void savePreferences({ lang: next });
              }}
              className="min-h-[36px] px-2.5 rounded-xl bg-white/12 hover:bg-white/20 text-xs font-semibold transition-colors press-spring"
              aria-label="Toggle language"
            >
              {lang === 'en' ? 'বাংলা' : 'EN'}
            </button>
            <button
              onClick={() => {
                const next = toggleTheme();
                if (firebaseUser) void savePreferences({ theme: next });
              }}
              className="w-9 h-9 rounded-xl bg-white/12 hover:bg-white/20 flex items-center justify-center transition-colors press-spring"
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              onClick={() => navigate('notifications')}
              className="relative w-9 h-9 rounded-xl bg-white/12 hover:bg-white/20 flex items-center justify-center transition-colors"
              aria-label={t('notifications')}
            >
              <Bell className="w-4 h-4" />
              {unreadNotifications > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-400 text-emerald-950 text-[10px] font-bold flex items-center justify-center">
                  {unreadNotifications}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Hero Status Panel */}
        <div className="glass-hero rounded-2xl p-4 space-y-3">
          <div>
            <p className="text-xs text-emerald-100/90">
              {profile ? t('memberGreeting') : t('guestGreeting')}
            </p>
            <h1 className="text-xl font-bold text-white mt-0.5 truncate">
              {profile?.fullName || orgName}
            </h1>
            {profile?.memberId && (
              <p className="text-xs text-amber-200 font-mono-data mt-0.5 truncate">
                {profile.memberId} · {lang === 'bn' ? profile.designationBn || profile.designation : profile.designation}
              </p>
            )}
          </div>

          {!firebaseUser && (
            <div className="flex gap-2.5 pt-1">
              <button
                onClick={() => navigate('login')}
                className="flex-1 min-h-[44px] rounded-xl bg-amber-400 hover:bg-amber-300 text-emerald-950 text-xs font-bold transition-colors"
              >
                {t('login')}
              </button>
              <button
                onClick={() => navigate('register')}
                className="flex-1 min-h-[44px] rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold transition-colors"
              >
                {t('applyMembership')}
              </button>
            </div>
          )}

          {firebaseUser && isAdmin && (
            <button
              onClick={() => navigate('admin')}
              className="w-full min-h-[42px] rounded-xl bg-amber-400 hover:bg-amber-300 text-emerald-950 text-xs font-bold flex items-center justify-center gap-2 transition-colors"
            >
              <Shield className="w-4 h-4" />
              {t('adminPanel')}
            </button>
          )}
        </div>
      </div>

      <div className="px-4 space-y-5">
        {/* First-time Super Admin Bootstrap banner */}
        {bootstrapInitialized === false && (
          <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300/70 dark:border-amber-700/60 p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200 text-sm font-semibold">
              <Shield className="w-4 h-4 shrink-0" />
              <span>{t('bootstrapTitle')}</span>
            </div>
            <p className="text-xs text-amber-800 dark:text-amber-300/90 leading-relaxed">
              {t('bootstrapSubtitle')}
            </p>
            <button
              onClick={() => navigate(firebaseUser ? 'bootstrap' : 'login')}
              className="min-h-[40px] px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
            >
              {firebaseUser ? t('claimSuperAdmin') : t('login')}
            </button>
          </div>
        )}

        {/* Member Installment Due Card (strictly from published schedule — starts at ৳0) */}
        {firebaseUser && isActiveMember && (
          <button
            onClick={() => navigate('installments')}
            className="w-full text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 flex items-center justify-between gap-3 hover:border-emerald-600/40 transition-all active:scale-[0.99] shadow-xs"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                  dueSummary.totalDue > 0
                    ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-400'
                    : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                }`}
              >
                <Wallet className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {t('totalDue')} ({toLocalDigits(currentYear, lang)})
                </div>
                <div
                  className={`text-lg font-bold tabular-nums leading-tight ${
                    dueSummary.totalDue > 0
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {formatCurrency(dueSummary.totalDue, currency, lang)}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {dueSummary.publishedCount === 0
                    ? t('notSet')
                    : `${toLocalDigits(dueSummary.paidCount, lang)} ${t('paidCountLabel')} · ${toLocalDigits(dueSummary.dueCount, lang)} ${t('dueCountLabel')}`}
                </div>
              </div>
            </div>
            <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-emerald-800 dark:text-emerald-400 shrink-0">
              {t('viewFees')}
              <ChevronRight className="w-4 h-4" />
            </span>
          </button>
        )}

        {/* Pending approval banner */}
        {firebaseUser && profile?.status === 'pending' && !isAdmin && (
          <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 p-4 flex items-start gap-3">
            <Clock className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                {t('pendingBannerTitle')}
              </h3>
              <p className="text-xs text-emerald-800/80 dark:text-emerald-300/80 leading-relaxed">
                {t('pendingBannerBody')}
              </p>
            </div>
          </div>
        )}

        {/* PWA Install Banner if installable */}
        <PWAInstallButton />

        {/* Live Weather Forecast */}
        <LocationWeatherCard />

        {/* Quick Actions Grid */}
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            {t('quickActions')}
          </h2>
          <div className="grid grid-cols-4 gap-2.5">
            {quickItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.route}
                  onClick={() => navigate(item.route)}
                  className="flex flex-col items-center gap-2 p-2.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-emerald-600/50 transition-all active:scale-[0.97] min-h-[82px] justify-center"
                >
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 flex items-center justify-center">
                    <Icon className="w-5 h-5 text-emerald-800 dark:text-emerald-400" />
                  </div>
                  <span className="text-[11px] font-medium text-slate-700 dark:text-slate-200 leading-tight text-center line-clamp-2">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Latest Notices */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {t('latestNotices')}
            </h2>
            <button
              onClick={() => navigate('notices')}
              className="text-xs font-semibold text-emerald-800 dark:text-emerald-400 inline-flex items-center gap-0.5"
            >
              {t('viewAll')}
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {!canViewMemberContent ? (
            <MembersOnlyGate
              navigate={navigate}
              compact
              compactLabel={
                lang === 'bn'
                  ? 'সংগঠনের সাম্প্রতিক নোটিশ দেখতে অনুমোদিত সদস্য হিসেবে লগইন করুন।'
                  : 'Login as a verified member to view the latest organization notices.'
              }
            />
          ) : loading ? (
            <CardSkeleton rows={2} />
          ) : notices.length === 0 ? (
            <EmptyState icon={Bell} title={t('noNoticesYet')} />
          ) : (
            <div className="space-y-2.5">
              {notices.map((notice) => (
                <button
                  key={notice.id}
                  onClick={() => setSelectedNotice(notice)}
                  className="w-full text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 hover:border-emerald-600/40 transition-all active:scale-[0.99]"
                >
                  <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${getNoticeCategoryBadge(notice.category)}`}>
                      {t(notice.category)}
                    </span>
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {formatDate(notice.createdAt, lang)}
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 line-clamp-1">
                    {getNoticeTitle(notice, lang)}
                  </h3>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                    {getNoticeBody(notice, lang)}
                  </p>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Upcoming Events */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {t('upcomingEvents')}
            </h2>
            <button
              onClick={() => navigate('events')}
              className="text-xs font-semibold text-emerald-800 dark:text-emerald-400 inline-flex items-center gap-0.5"
            >
              {t('viewAll')}
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {!canViewMemberContent ? (
            <MembersOnlyGate
              navigate={navigate}
              compact
              compactLabel={
                lang === 'bn'
                  ? 'আসন্ন ইভেন্ট ও মিটিংয়ের সময়সূচি দেখতে লগইন করুন।'
                  : 'Login as a verified member to view upcoming events and meetings.'
              }
            />
          ) : loading ? (
            <CardSkeleton rows={1} />
          ) : events.length === 0 ? (
            <EmptyState icon={Calendar} title={t('noEventsYet')} />
          ) : (
            <div className="space-y-2.5">
              {events.map((ev) => (
                <button
                  key={ev.id}
                  onClick={() => navigate('events')}
                  className="w-full text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 flex items-center justify-between gap-3 hover:border-emerald-600/40 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                      {ev.date}{ev.time ? ` · ${ev.time}` : ''}
                    </div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {lang === 'bn' ? ev.titleBn || ev.title : ev.title}
                    </div>
                    {(ev.location || ev.locationBn) && (
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {lang === 'bn' ? ev.locationBn || ev.location : ev.location}
                      </div>
                    )}
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          )}
        </section>

        {(!firebaseUser || !isActiveMember) && (
          <WhatsAppHelpButton
            variant="card"
            whatsappNumber={orgSettings?.supportWhatsapp || orgSettings?.phone}
          />
        )}
      </div>

      <NoticeDetailModal notice={selectedNotice} onClose={() => setSelectedNotice(null)} />
    </div>
  );
}
