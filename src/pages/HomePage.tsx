import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Bell,
  BookOpen,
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
import { ManualDepositSheet } from '../components/ManualDepositSheet';
import type {
  AppRoute,
  CancellationRequest,
  EventItem,
  InstallmentRecord,
  InstallmentSchedule,
  LedgerEntry,
  LoanRequest,
  MemberInstallmentOverride,
  NoticeItem,
} from '../types';
import { formatCurrency, formatDate, toLocalDigits } from '../utils/format';
import { computeMemberInstallmentSummary } from '../utils/installmentUtils';
import { getLoanStatusMeta } from '../utils/loanUtils';
import { getNoticeBody, getNoticeTitle } from '../utils/noticeUtils';
import { calculateInstallmentLateFee, getCancellationCountdown } from '../utils/policyUtils';

export function HomePage({ navigate }: { navigate: (r: AppRoute) => void }) {
  const {
    firebaseUser,
    profile,
    isAdmin,
    isManager,
    isFinanceOfficer,
    isActiveMember,
    bootstrapInitialized,
    orgSettings,
    policySettings,
    unreadNotifications,
    savePreferences,
  } = useAuth();
  const { lang, toggleLang, t } = useLanguage();
  const { theme, toggleTheme } = useTheme();

  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedNotice, setSelectedNotice] = useState<NoticeItem | null>(null);
  const [showManualDeposit, setShowManualDeposit] = useState(false);

  // Public Organization Fund Overview & 0% Interest Loans Transparency
  const [ledgerEntries, setLedgerEntries] = useState<LedgerEntry[]>([]);
  const [publicLoans, setPublicLoans] = useState<LoanRequest[]>([]);
  const [pendingCancellations, setPendingCancellations] = useState<CancellationRequest[]>([]);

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
    const unsubLedger = onSnapshot(
      query(collection(firestore, 'ledger_entries'), limit(400)),
      (s) => setLedgerEntries(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LedgerEntry, 'id'>) }))),
      () => setLedgerEntries([])
    );
    const unsubLoans = onSnapshot(
      query(collection(firestore, 'loan_requests'), limit(200)),
      (s) => {
        const list = s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LoanRequest, 'id'>) }));
        list.sort((a, b) => {
          const ta = (a.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
          const tb = (b.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
          return tb - ta;
        });
        setPublicLoans(list);
      },
      () => setPublicLoans([])
    );
    const unsubCancel = onSnapshot(
      query(collection(firestore, 'cancellation_requests'), where('status', '==', 'notice_pending'), limit(20)),
      (s) => setPendingCancellations(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CancellationRequest, 'id'>) }))),
      () => setPendingCancellations([])
    );
    return () => {
      unsubSched();
      unsubOver();
      unsubInst();
      unsubLedger();
      unsubLoans();
      unsubCancel();
    };
  }, [firebaseUser?.uid, isActiveMember, currentYear]);

  const dueSummary = useMemo(
    () => computeMemberInstallmentSummary({ schedule, override, records: instRecords }),
    [schedule, override, instRecords]
  );

  const totalPendingLateFee = useMemo(
    () =>
      dueSummary.months
        .filter((item) => item.status === 'due')
        .reduce(
          (sum, item) => sum + calculateInstallmentLateFee(item.amount, currentYear, item.month, policySettings).lateFee,
          0
        ),
    [dueSummary.months, currentYear, policySettings]
  );
  const displayTotalDue = dueSummary.totalDue + totalPendingLateFee;

  const orgFundSummary = useMemo(() => {
    let totalCollected = 0;
    let totalIncome = 0;
    let totalExpense = 0;
    for (const e of ledgerEntries) {
      const amt = Number(e.amount || 0);
      if (e.type === 'income') {
        totalIncome += amt;
        if (e.category !== 'Loan Repayment') totalCollected += amt;
      } else {
        totalExpense += amt;
      }
    }
    const activeLoans = publicLoans.filter((l) => l.status === 'disbursed');
    const clearedLoans = publicLoans.filter((l) => l.status === 'completed');
    const totalLoanDisbursed = publicLoans
      .filter((l) => l.status === 'disbursed' || l.status === 'completed')
      .reduce((s, l) => s + Number(l.amount || 0), 0);
    const totalLoanRepaid = publicLoans
      .filter((l) => l.status === 'disbursed' || l.status === 'completed')
      .reduce((s, l) => s + Number(l.paidAmount || 0), 0);
    const totalActiveDue = activeLoans.reduce((s, l) => s + Number(l.remainingBalance || 0), 0);
    return {
      totalCollected,
      totalLoanDisbursed,
      totalLoanRepaid,
      totalActiveDue,
      availableBalance: totalIncome - totalExpense,
      activeCount: activeLoans.length,
      clearedCount: clearedLoans.length,
    };
  }, [ledgerEntries, publicLoans]);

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
    { label: lang === 'bn' ? 'নিয়মাবলী' : 'Rules', route: 'rules', icon: BookOpen },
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

          {firebaseUser && isFinanceOfficer && (
            <div className={`grid gap-2 ${isAdmin || isManager ? 'grid-cols-2' : 'grid-cols-1'}`}>
              <button
                onClick={() => navigate('admin')}
                className="min-h-[42px] rounded-xl bg-amber-400 hover:bg-amber-300 text-emerald-950 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors px-2"
              >
                <Shield className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  {isAdmin
                    ? t('adminPanel')
                    : lang === 'bn'
                      ? 'ম্যানেজার টুলস'
                      : 'Manager Tools'}
                </span>
              </button>
              <button
                onClick={() => setShowManualDeposit(true)}
                className="min-h-[42px] rounded-xl bg-white/18 hover:bg-white/28 border border-amber-300/40 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors px-2"
              >
                <Banknote className="w-4 h-4 text-amber-300 shrink-0" />
                <span className="truncate">{lang === 'bn' ? 'জমা এন্ট্রি' : 'Add Deposit'}</span>
              </button>
            </div>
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
                  displayTotalDue > 0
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
                    displayTotalDue > 0
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {formatCurrency(displayTotalDue, currency, lang)}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {dueSummary.publishedCount === 0
                    ? t('notSet')
                    : `${toLocalDigits(dueSummary.paidCount, lang)} ${t('paidCountLabel')} · ${toLocalDigits(dueSummary.dueCount, lang)} ${t('dueCountLabel')}${
                        totalPendingLateFee > 0
                          ? lang === 'bn'
                            ? ` · জরিমানা ${formatCurrency(totalPendingLateFee, currency, lang)}`
                            : ` · Incl. ${formatCurrency(totalPendingLateFee, currency, lang)} fine`
                          : ''
                      }`}
                </div>
              </div>
            </div>
            <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-emerald-800 dark:text-emerald-400 shrink-0">
              {t('viewFees')}
              <ChevronRight className="w-4 h-4" />
            </span>
          </button>
        )}

        {/* Public Organization Fund Overview (Real-Time Auto Totals, Strict Individual Deposit Privacy) */}
        {firebaseUser && isActiveMember && (
          <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-xs font-extrabold text-slate-900 dark:text-slate-100 uppercase tracking-wide flex items-center gap-1.5">
                  <Wallet className="w-3.5 h-3.5 text-emerald-700 dark:text-amber-400" />
                  {lang === 'bn' ? 'সংগঠনের মোট তহবিল' : 'Organization Fund Overview'}
                </h2>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {lang === 'bn'
                    ? 'সবার জন্য উন্মুক্ত মোট হিসাব · ব্যক্তিগত জমা গোপন'
                    : 'Live org totals · Individual deposits stay private'}
                </p>
              </div>
              <button
                onClick={() => navigate('ledger')}
                className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-400 inline-flex items-center gap-0.5 shrink-0"
              >
                {t('ledger')}
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/70 dark:border-emerald-800/60 p-3">
                <div className="text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
                  {lang === 'bn' ? 'মোট জমা ফান্ড' : 'Total Collected'}
                </div>
                <div className="text-base font-extrabold text-emerald-950 dark:text-emerald-100 tabular-nums mt-0.5">
                  {formatCurrency(orgFundSummary.totalCollected, currency, lang)}
                </div>
              </div>
              <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-800/60 p-3">
                <div className="text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                  {lang === 'bn' ? 'বর্তমান ব্যালেন্স' : 'Net Balance'}
                </div>
                <div className="text-base font-extrabold text-amber-950 dark:text-amber-200 tabular-nums mt-0.5">
                  {formatCurrency(orgFundSummary.availableBalance, currency, lang)}
                </div>
              </div>
              <div className="rounded-2xl bg-rose-50/80 dark:bg-rose-950/40 border border-rose-200/70 dark:border-rose-800/60 p-3">
                <div className="text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                  {lang === 'bn' ? 'মোট ধার দেওয়া' : 'Total Loans Out'}
                </div>
                <div className="text-base font-extrabold text-rose-900 dark:text-rose-200 tabular-nums mt-0.5">
                  {formatCurrency(orgFundSummary.totalLoanDisbursed, currency, lang)}
                </div>
              </div>
              <div className="rounded-2xl bg-sky-50/80 dark:bg-sky-950/40 border border-sky-200/70 dark:border-sky-800/60 p-3">
                <div className="text-[10px] font-semibold text-sky-800 dark:text-sky-300">
                  {lang === 'bn' ? 'মোট পরিশোধিত' : 'Total Repaid'}
                </div>
                <div className="text-base font-extrabold text-sky-950 dark:text-sky-200 tabular-nums mt-0.5">
                  {formatCurrency(orgFundSummary.totalLoanRepaid, currency, lang)}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Compact Public Interest-Free Loans Widget (0% Interest) */}
        {firebaseUser && isActiveMember && (
          <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-xs font-extrabold text-slate-900 dark:text-slate-100 uppercase tracking-wide flex items-center gap-1.5">
                  <HandCoins className="w-3.5 h-3.5 text-emerald-700 dark:text-amber-400" />
                  {lang === 'bn' ? 'ধার / ঋণ (০% সুদ)' : 'Loans / Dhar (0% Interest)'}
                </h2>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {toLocalDigits(orgFundSummary.activeCount, lang)}{' '}
                  {lang === 'bn' ? 'টি চলমান' : 'active'} ·{' '}
                  {formatCurrency(orgFundSummary.totalActiveDue, currency, lang)}{' '}
                  {lang === 'bn' ? 'বাকি' : 'due'} ·{' '}
                  {toLocalDigits(orgFundSummary.clearedCount, lang)}{' '}
                  {lang === 'bn' ? 'টি পরিশোধিত' : 'cleared'}
                </p>
              </div>
              <button
                onClick={() => navigate('loans')}
                className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-400 inline-flex items-center gap-0.5 shrink-0"
              >
                {t('viewAll')}
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {publicLoans.length > 0 ? (
              <div className="space-y-2">
                {publicLoans.slice(0, 2).map((ln) => {
                  const meta = getLoanStatusMeta(ln.status, lang);
                  return (
                    <button
                      key={ln.id}
                      onClick={() => navigate('loans')}
                      className="w-full text-left rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 px-3 py-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                          {ln.memberName}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          {formatCurrency(ln.amount, currency, lang)} · {toLocalDigits(ln.durationMonths, lang)}m · 0% Int.
                        </div>
                      </div>
                      <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold border shrink-0 ${meta.cls}`}>
                        {meta.shortLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {lang === 'bn'
                  ? 'এখনো কোনো ঋণের রেকর্ড নেই। সব ঋণ ০% সুদে ও সবার জন্য উন্মুক্ত।'
                  : 'No loans recorded yet. All loans are 0% interest and openly visible to members.'}
              </p>
            )}
          </section>
        )}

        {/* Pending 30-day cancellation notices banner (Rule 2 public transparency) */}
        {firebaseUser && isActiveMember && pendingCancellations.length > 0 && (
          <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-900/70 p-4 space-y-2">
            <div className="flex items-center gap-2 text-rose-800 dark:text-rose-300 text-xs font-extrabold">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                {lang === 'bn'
                  ? `সদস্যপদ বাতিলের অগ্রিম নোটিশ (${toLocalDigits(pendingCancellations.length, lang)})`
                  : `Membership Cancellation Notice (${pendingCancellations.length})`}
              </span>
            </div>
            <div className="space-y-1.5">
              {pendingCancellations.slice(0, 3).map((req) => {
                const cd = getCancellationCountdown(req.effectiveDate);
                return (
                  <div
                    key={req.id}
                    className="rounded-xl bg-white/80 dark:bg-slate-900/70 border border-rose-200/70 dark:border-rose-900/50 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                        {req.memberName} {req.memberId ? `(${req.memberId})` : ''}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {req.reason}
                      </div>
                    </div>
                    <span className="shrink-0 px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-900/60 text-rose-800 dark:text-rose-200 text-[10px] font-bold whitespace-nowrap">
                      {cd.isReadyToFinalize
                        ? lang === 'bn' ? '৩০ দিন পূর্ণ' : 'Notice Complete'
                        : lang === 'bn' ? `${toLocalDigits(cd.daysRemaining, lang)} দিন বাকি` : `${cd.daysRemaining}d left`}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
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
      <ManualDepositSheet
        isOpen={showManualDeposit}
        onClose={() => setShowManualDeposit(false)}
      />
    </div>
  );
}
