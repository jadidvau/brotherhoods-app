import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  BellRing,
  Calendar,
  CheckCircle2,
  CreditCard,
  DownloadCloud,
  Edit3,
  FileCheck2,
  HandCoins,
  Lock,
  Plus,
  Radio,
  RotateCcw,
  Settings,
  Shield,
  SlidersHorizontal,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import { APP_VERSION_CODE, APP_VERSION_NAME } from '../config/appVersion';
import { RULES_VERSION } from '../constants/policy';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import { EmptyState } from '../components/EmptyState';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EConsentProofModal } from '../components/EConsent';
import { ManualDepositSheet } from '../components/ManualDepositSheet';
import { ManualLoanRepaymentSheet } from '../components/ManualLoanRepaymentSheet';
import {
  approveLoanRepayment,
  approveMemberAndJoinGroup,
  approvePaymentWithReceipt,
  disburseLoanWithSchedule,
  finalizeMembershipCancellation,
  recordCashInstallment,
  updateMemberManagerRole,
  waiveLoanPenalty,
} from '../services/adminActions';
import { sendPushNotification } from '../services/pushService';
import { safeFileName, uploadFileToStorage } from '../services/storageService';
import type {
  AppRoute,
  CancellationRequest,
  DirectoryContact,
  EventItem,
  InstallmentMonthRule,
  InstallmentSchedule,
  LoanInstallment,
  LoanRequest,
  MemberInstallmentOverride,
  NoticeItem,
  PaymentMethodsSettings,
  PaymentSubmission,
  PolicySettings,
  UserProfile,
  UserRole,
} from '../types';
import {
  formatCurrency,
  formatDate,
  formatTime,
  getMonthName,
  isValidSafeUrl,
  toLocalDigits,
} from '../utils/format';
import { formatFriendlyError } from '../utils/firestoreErrors';
import { formatBillingMonth } from '../utils/loanUtils';
import { calculateLoanDueAndPenalty, getCancellationCountdown } from '../utils/policyUtils';

type AdminTab = 'overview' | 'schedule' | 'members' | 'payments' | 'loans' | 'settings' | 'content';

function toDatetimeLocalValue(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function addHoursToLocal(hours: number): string {
  return toDatetimeLocalValue(new Date(Date.now() + hours * 3600_000).toISOString());
}

export function AdminPage({ navigate }: { navigate: (r: AppRoute) => void }) {
  const { firebaseUser, profile, isAdmin, isManager, isFinanceOfficer, orgSettings, paymentSettings, policySettings, refreshSettings } = useAuth();
  const { lang, t } = useLanguage();
  const { showToast } = useToast();
  const isManagerOnly = isManager && !isAdmin;

  const currentYear = new Date().getFullYear();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [payments, setPayments] = useState<PaymentSubmission[]>([]);
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [contacts, setContacts] = useState<DirectoryContact[]>([]);
  const [loans, setLoans] = useState<LoanRequest[]>([]);
  const [allLoanInstallments, setAllLoanInstallments] = useState<LoanInstallment[]>([]);
  const [cancellationRequests, setCancellationRequests] = useState<CancellationRequest[]>([]);
  const [finalizingReqId, setFinalizingReqId] = useState<string | null>(null);
  const [activePollsCount, setActivePollsCount] = useState(0);
  const [netBalance, setNetBalance] = useState(0);
  const [showManualDeposit, setShowManualDeposit] = useState(false);
  const [manualRepayInst, setManualRepayInst] = useState<LoanInstallment | null>(null);
  const [togglingManagerUid, setTogglingManagerUid] = useState<string | null>(null);
  const [waivingLoan, setWaivingLoan] = useState<LoanRequest | null>(null);
  const [waiveReason, setWaiveReason] = useState('');
  const [waiveBusy, setWaiveBusy] = useState(false);
  const [policyForm, setPolicyForm] = useState<PolicySettings>(policySettings);

  // Confirm Dialog state
  const [confirmState, setConfirmState] = useState<{
    message: string;
    confirmLabel?: string;
    destructive?: boolean;
    onConfirm: () => Promise<void> | void;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Installment Schedule Manager state
  const [schedYear, setSchedYear] = useState(currentYear);
  const [schedule, setSchedule] = useState<InstallmentSchedule | null>(null);
  const [overridesMap, setOverridesMap] = useState<Record<string, MemberInstallmentOverride>>({});
  const [schedSelectedMonths, setSchedSelectedMonths] = useState<number[]>([]);
  const [schedAmount, setSchedAmount] = useState('');
  const [schedDueDate, setSchedDueDate] = useState('');
  const [schedNote, setSchedNote] = useState('');

  // Individual member override state
  const [overrideUid, setOverrideUid] = useState('');
  const [overrideMonths, setOverrideMonths] = useState<number[]>([]);
  const [overrideAmount, setOverrideAmount] = useState('');
  const [overrideNote, setOverrideNote] = useState('');

  // Member approval dialog
  const [approvingUser, setApprovingUser] = useState<UserProfile | null>(null);
  const [viewingConsentUser, setViewingConsentUser] = useState<UserProfile | null>(null);
  const [designation, setDesignation] = useState('General Member');
  const [designationBn, setDesignationBn] = useState('সাধারণ সদস্য');
  const [assignRole, setAssignRole] = useState<UserRole>('member');

  // Cash entry dialog
  const [cashUser, setCashUser] = useState<UserProfile | null>(null);
  const [cashMonth, setCashMonth] = useState(new Date().getMonth() + 1);
  const [cashYear, setCashYear] = useState(currentYear);
  const [cashAmount, setCashAmount] = useState('');

  // Payment rejection dialog
  const [rejectingPayment, setRejectingPayment] = useState<PaymentSubmission | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');

  // Loan workflow dialogs
  const [approvingLoan, setApprovingLoan] = useState<LoanRequest | null>(null);
  const [loanManagerUid, setLoanManagerUid] = useState('');
  const [disbursingLoan, setDisbursingLoan] = useState<LoanRequest | null>(null);
  const [disburseTrxId, setDisburseTrxId] = useState('');
  const [disburseNote, setDisburseNote] = useState('');
  const [rejectingLoan, setRejectingLoan] = useState<LoanRequest | null>(null);
  const [loanRejectReason, setLoanRejectReason] = useState('');

  // Org settings state
  const [orgName, setOrgName] = useState(orgSettings?.name || "Brotherhood'S");
  const [orgNameBn, setOrgNameBn] = useState(orgSettings?.nameBn || "Brotherhood'S");
  const [motto, setMotto] = useState(orgSettings?.motto || '');
  const [estYear, setEstYear] = useState(orgSettings?.estYear || '');
  const [monthlyFee, setMonthlyFee] = useState(String(orgSettings?.monthlyFee ?? 0));
  const [phone, setPhone] = useState(orgSettings?.phone || '');
  const [supportWhatsapp, setSupportWhatsapp] = useState(orgSettings?.supportWhatsapp || '');
  const [email, setEmail] = useState(orgSettings?.email || '');
  const [address, setAddress] = useState(orgSettings?.address || '');
  const [facebookUrl, setFacebookUrl] = useState(orgSettings?.facebookUrl || '');
  const [missionEn, setMissionEn] = useState(orgSettings?.missionEn || '');
  const [visionEn, setVisionEn] = useState(orgSettings?.visionEn || '');
  const [privacyEn, setPrivacyEn] = useState(orgSettings?.privacyEn || '');
  const [ledgerVisible, setLedgerVisible] = useState(orgSettings?.ledgerVisibleToMembers !== false);
  const [logoFile, setLogoFile] = useState<File | null>(null);

  // Payment gateways state
  const [gw, setGw] = useState<PaymentMethodsSettings>({
    bkash: paymentSettings?.bkash ?? { enabled: false, accountNumber: '', accountType: 'Personal', chargePercent: 0, instructionsEn: '', instructionsBn: '' },
    nagad: paymentSettings?.nagad ?? { enabled: false, accountNumber: '', accountType: 'Personal', chargePercent: 0, instructionsEn: '', instructionsBn: '' },
    rocket: paymentSettings?.rocket ?? { enabled: false, accountNumber: '', accountType: 'Personal', chargePercent: 0, instructionsEn: '', instructionsBn: '' },
    bank: paymentSettings?.bank ?? { enabled: false, bankName: '', branch: '', accountName: '', accountNumber: '', routingNumber: '', chargeFlat: 0, instructionsEn: '', instructionsBn: '' },
    cash: paymentSettings?.cash ?? { enabled: true, instructionsEn: 'Hand over to treasurer.', instructionsBn: 'কোষাধ্যক্ষের নিকট নগদ প্রদান করুন।' },
  });

  // Notice creator / editor with live ticker options
  const [editingNoticeId, setEditingNoticeId] = useState<string | null>(null);
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeTitleBn, setNoticeTitleBn] = useState('');
  const [noticeBody, setNoticeBody] = useState('');
  const [noticeBodyBn, setNoticeBodyBn] = useState('');
  const [noticeCat, setNoticeCat] = useState<'urgent' | 'meeting' | 'event' | 'general'>('general');
  const [showInTicker, setShowInTicker] = useState(false);
  const [tickerText, setTickerText] = useState('');
  const [tickerExpiresAt, setTickerExpiresAt] = useState('');

  // Other content creators
  const [eventTitle, setEventTitle] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [eventLocation, setEventLocation] = useState('');

  const [galleryTitle, setGalleryTitle] = useState('');
  const [galleryCategory, setGalleryCategory] = useState('Events');
  const [galleryFile, setGalleryFile] = useState<File | null>(null);

  const [dirName, setDirName] = useState('');
  const [dirRole, setDirRole] = useState('');
  const [dirPhone, setDirPhone] = useState('');

  const [saving, setSaving] = useState(false);

  // Admin "Push Update Alert to All Members" state
  const [updateAlertNotes, setUpdateAlertNotes] = useState(
    'New Rules & Policy System (নিয়মাবলী): ৳510 monthly fee, 10% late fee, 30-day cancellation notice, 3-month loan eligibility, 50%/80% loan caps, 45-day repayment window, Multi-ID support & updated PDFs.'
  );
  const [updateAlertForce, setUpdateAlertForce] = useState(true);
  const [pushingUpdateAlert, setPushingUpdateAlert] = useState(false);

  // Strict role-based subscriptions: Managers NEVER read users/payments/private deposits
  useEffect(() => {
    if (!db || !isFinanceOfficer) return;
    const firestore = db;
    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(query(collection(firestore, 'ledger_entries'), limit(300)), (s) => {
        let inc = 0;
        let exp = 0;
        s.forEach((d) => {
          const data = d.data() as { type: string; amount: number };
          if (data.type === 'income') inc += Number(data.amount || 0);
          else exp += Number(data.amount || 0);
        });
        setNetBalance(inc - exp);
      }, () => {})
    );

    unsubs.push(
      onSnapshot(
        query(collection(firestore, 'loan_requests'), orderBy('createdAt', 'desc'), limit(150)),
        (s) => {
          setLoans(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LoanRequest, 'id'>) })));
        },
        () => setLoans([])
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(firestore, 'loan_installments'), limit(500)),
        (s) => {
          const list = s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LoanInstallment, 'id'>) }));
          list.sort((a, b) => a.dueMonth.localeCompare(b.dueMonth) || a.installmentNumber - b.installmentNumber);
          setAllLoanInstallments(list);
        },
        () => setAllLoanInstallments([])
      )
    );

    if (isAdmin) {
      unsubs.push(
        onSnapshot(query(collection(firestore, 'users'), limit(200)), (s) => {
          setUsers(s.docs.map((d) => d.data() as UserProfile));
        }, () => {}),
        onSnapshot(query(collection(firestore, 'payments'), orderBy('createdAt', 'desc'), limit(100)), (s) => {
          setPayments(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PaymentSubmission, 'id'>) })));
        }, () => {}),
        onSnapshot(query(collection(firestore, 'notices'), orderBy('createdAt', 'desc'), limit(40)), (s) => {
          setNotices(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<NoticeItem, 'id'>) })));
        }, () => {}),
        onSnapshot(query(collection(firestore, 'events'), orderBy('date', 'desc'), limit(30)), (s) => {
          setEvents(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<EventItem, 'id'>) })));
        }, () => {}),
        onSnapshot(query(collection(firestore, 'directory'), limit(50)), (s) => {
          setContacts(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DirectoryContact, 'id'>) })));
        }, () => {}),
        onSnapshot(query(collection(firestore, 'cancellation_requests'), limit(100)), (s) => {
          const list = s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CancellationRequest, 'id'>) }));
          list.sort((a, b) => (b.effectiveDate || '').localeCompare(a.effectiveDate || ''));
          setCancellationRequests(list);
        }, () => setCancellationRequests([]))
      );

      void (async () => {
        try {
          const cnt = await getCountFromServer(query(collection(firestore, 'polls'), where('status', '==', 'active')));
          setActivePollsCount(cnt.data().count);
        } catch {
          setActivePollsCount(0);
        }
      })();
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [isAdmin, isFinanceOfficer]);

  // Listen to selected year's installment schedule & overrides
  useEffect(() => {
    if (!db || !isAdmin) return;
    const firestore = db;
    const unsubSched = onSnapshot(
      doc(firestore, 'installment_schedules', String(schedYear)),
      (snap) => {
        setSchedule(
          snap.exists()
            ? { id: snap.id, ...(snap.data() as Omit<InstallmentSchedule, 'id'>) }
            : null
        );
      },
      () => setSchedule(null)
    );
    const unsubOver = onSnapshot(
      collection(firestore, 'installment_schedules', String(schedYear), 'overrides'),
      (snap) => {
        const map: Record<string, MemberInstallmentOverride> = {};
        snap.docs.forEach((d) => {
          map[d.id] = { id: d.id, ...(d.data() as Omit<MemberInstallmentOverride, 'id'>) };
        });
        setOverridesMap(map);
      },
      () => setOverridesMap({})
    );
    return () => {
      unsubSched();
      unsubOver();
    };
  }, [isAdmin, schedYear]);

  // Auto-populate cash amount from schedule/override when opening modal or changing month
  useEffect(() => {
    if (!cashUser) return;
    const key = String(cashMonth);
    const ov = overridesMap[cashUser.uid]?.months?.[key];
    const rule = schedule?.months?.[key];
    const resolved =
      typeof ov === 'number' && ov > 0
        ? ov
        : rule?.active && Number(rule.amount) > 0
        ? Number(rule.amount)
        : 0;
    setCashAmount(resolved > 0 ? String(resolved) : '');
  }, [cashUser, cashMonth, schedule, overridesMap]);

  useEffect(() => {
    if (!orgSettings) return;
    setOrgName(orgSettings.name || "Brotherhood'S");
    setOrgNameBn(orgSettings.nameBn || orgSettings.name || "Brotherhood'S");
    setMotto(orgSettings.motto || '');
    setEstYear(orgSettings.estYear || '');
    setMonthlyFee(String(orgSettings.monthlyFee ?? 0));
    setPhone(orgSettings.phone || '');
    setSupportWhatsapp(orgSettings.supportWhatsapp || '');
    setEmail(orgSettings.email || '');
    setAddress(orgSettings.address || '');
    setFacebookUrl(orgSettings.facebookUrl || '');
    setMissionEn(orgSettings.missionEn || '');
    setVisionEn(orgSettings.visionEn || '');
    setPrivacyEn(orgSettings.privacyEn || '');
    setLedgerVisible(orgSettings.ledgerVisibleToMembers !== false);
  }, [orgSettings]);

  useEffect(() => {
    if (!paymentSettings) return;
    setGw(paymentSettings);
  }, [paymentSettings]);

  useEffect(() => {
    setPolicyForm(policySettings);
  }, [policySettings]);

  const activeUsers = useMemo(() => users.filter((u) => u.status === 'active'), [users]);
  const pendingUsers = useMemo(() => users.filter((u) => u.status === 'pending'), [users]);
  const pendingPayments = useMemo(() => payments.filter((p) => p.status === 'pending'), [payments]);
  const pendingLoans = useMemo(() => loans.filter((l) => l.status === 'pending'), [loans]);
  const pendingRepayments = useMemo(
    () => allLoanInstallments.filter((i) => i.status === 'pending_verification'),
    [allLoanInstallments]
  );
  const awaitingDisbursementLoans = useMemo(
    () => loans.filter((l) => l.status === 'approved_awaiting_disbursement'),
    [loans]
  );
  const currency = orgSettings?.currency || '৳';

  if (!firebaseUser || !isFinanceOfficer) {
    return (
      <div className="p-5 pt-10">
        <EmptyState
          icon={Lock}
          title={lang === 'bn' ? 'অ্যাডমিন / ম্যানেজার অ্যাক্সেস প্রয়োজন' : 'Admin or Manager access required'}
          actionLabel={t('back')}
          onAction={() => navigate('home')}
        />
      </div>
    );
  }

  const runConfirm = async () => {
    if (!confirmState) return;
    setConfirmBusy(true);
    try {
      await confirmState.onConfirm();
      setConfirmState(null);
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setConfirmBusy(false);
    }
  };

  // --- Installment Schedule actions ---
  const toggleSchedMonth = (m: number) => {
    setSchedSelectedMonths((prev) =>
      prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m].sort((a, b) => a - b)
    );
  };

  const handlePublishSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db) return;
    const amt = Number(schedAmount);
    if (schedSelectedMonths.length === 0) {
      showToast(lang === 'bn' ? 'অন্তত একটি মাস নির্বাচন করুন।' : 'Select at least one month.', 'error');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      showToast(t('invalidAmount'), 'error');
      return;
    }

    setSaving(true);
    try {
      const nextMonths: Record<string, InstallmentMonthRule> = {
        ...(schedule?.months || {}),
      };
      for (const m of schedSelectedMonths) {
        nextMonths[String(m)] = {
          active: true,
          amount: amt,
          dueDate: schedDueDate || null,
          note: schedNote.trim() || null,
        };
      }
      await setDoc(
        doc(db, 'installment_schedules', String(schedYear)),
        {
          year: schedYear,
          allowAdvancePayment: Boolean(schedule?.allowAdvancePayment),
          months: nextMonths,
          updatedAt: serverTimestamp(),
          updatedBy: firebaseUser.uid,
        },
        { merge: true }
      );
      showToast(t('scheduleSaved'), 'success');
      setSchedSelectedMonths([]);
      setSchedAmount('');
      setSchedDueDate('');
      setSchedNote('');
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleAllowAdvance = async (allow: boolean) => {
    if (!db) return;
    try {
      await setDoc(
        doc(db, 'installment_schedules', String(schedYear)),
        {
          year: schedYear,
          allowAdvancePayment: allow,
          months: schedule?.months || {},
          updatedAt: serverTimestamp(),
          updatedBy: firebaseUser.uid,
        },
        { merge: true }
      );
      showToast(t('scheduleSaved'), 'success');
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    }
  };

  const handleClearMonthRule = (m: number) => {
    setConfirmState({
      message: `${getMonthName(m, lang)} ${toLocalDigits(schedYear, lang)} — ${t('clearMonthConfirm')}`,
      confirmLabel: t('clearMonthRule'),
      destructive: true,
      onConfirm: async () => {
        if (!db) return;
        const nextMonths: Record<string, InstallmentMonthRule> = { ...(schedule?.months || {}) };
        delete nextMonths[String(m)];
        await setDoc(
          doc(db, 'installment_schedules', String(schedYear)),
          {
            year: schedYear,
            allowAdvancePayment: Boolean(schedule?.allowAdvancePayment),
            months: nextMonths,
            updatedAt: serverTimestamp(),
            updatedBy: firebaseUser.uid,
          },
          { merge: true }
        );
        showToast(t('scheduleSaved'), 'info');
      },
    });
  };

  const editMonthRule = (m: number) => {
    const rule = schedule?.months?.[String(m)];
    setSchedSelectedMonths([m]);
    setSchedAmount(rule?.amount ? String(rule.amount) : '');
    setSchedDueDate(rule?.dueDate || '');
    setSchedNote(rule?.note || '');
  };

  const handleSaveOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db) return;
    if (!overrideUid) {
      showToast(t('selectMember'), 'error');
      return;
    }
    if (overrideMonths.length === 0) {
      showToast(lang === 'bn' ? 'অন্তত একটি মাস নির্বাচন করুন।' : 'Select at least one month.', 'error');
      return;
    }
    const amt = Number(overrideAmount);
    if (!Number.isFinite(amt) || amt < 0) {
      showToast(t('invalidAmount'), 'error');
      return;
    }

    setSaving(true);
    try {
      const existing = overridesMap[overrideUid];
      const nextMonths: Record<string, number | null> = { ...(existing?.months || {}) };
      for (const m of overrideMonths) {
        nextMonths[String(m)] = amt;
      }
      await setDoc(
        doc(db, 'installment_schedules', String(schedYear), 'overrides', overrideUid),
        {
          uid: overrideUid,
          year: schedYear,
          months: nextMonths,
          note: overrideNote.trim() || null,
          updatedAt: serverTimestamp(),
          updatedBy: firebaseUser.uid,
        },
        { merge: true }
      );
      showToast(t('overrideSaved'), 'success');
      setOverrideMonths([]);
      setOverrideAmount('');
      setOverrideNote('');
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveOverride = (uid: string) => {
    const memberName = users.find((u) => u.uid === uid)?.fullName || uid;
    setConfirmState({
      message: `${memberName} — ${t('clearOverride')}?`,
      confirmLabel: t('clearOverride'),
      destructive: true,
      onConfirm: async () => {
        if (!db) return;
        await deleteDoc(doc(db, 'installment_schedules', String(schedYear), 'overrides', uid));
        showToast(t('overrideCleared'), 'info');
      },
    });
  };

  // --- Member actions ---
  const handleApproveMember = async () => {
    if (!approvingUser) return;
    setSaving(true);
    try {
      const assignedId = await approveMemberAndJoinGroup({
        targetUser: approvingUser,
        role: assignRole,
        designation,
        designationBn,
        adminUid: firebaseUser.uid,
      });
      showToast(
        lang === 'bn'
          ? `${approvingUser.fullName} অনুমোদিত (${assignedId}) এবং অফিসিয়াল গ্রুপে যুক্ত হয়েছেন।`
          : `Approved ${approvingUser.fullName} (${assignedId}) & added to Official Group.`,
        'success'
      );
      setApprovingUser(null);
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRejectUser = (u: UserProfile) => {
    setConfirmState({
      message: `${u.fullName} — ${t('rejectApplicantConfirm')}`,
      confirmLabel: t('reject'),
      destructive: true,
      onConfirm: async () => {
        if (!db) return;
        await updateDoc(doc(db, 'users', u.uid), { status: 'rejected', updatedAt: serverTimestamp() });
        await updateDoc(doc(db, 'public_members', u.uid), { status: 'rejected', updatedAt: serverTimestamp() });
        showToast(lang === 'bn' ? 'আবেদন প্রত্যাখ্যাত হয়েছে।' : 'Application rejected.', 'info');
      },
    });
  };

  const handleToggleMemberActive = (u: UserProfile) => {
    const next = u.status === 'active' ? 'inactive' : 'active';
    setConfirmState({
      message: `${u.fullName} — ${next === 'inactive' ? t('pauseMemberConfirm') : t('enableMemberConfirm')}`,
      confirmLabel: next === 'inactive' ? 'Pause' : 'Enable',
      destructive: next === 'inactive',
      onConfirm: async () => {
        if (!db) return;
        await updateDoc(doc(db, 'users', u.uid), { status: next, updatedAt: serverTimestamp() });
        await updateDoc(doc(db, 'public_members', u.uid), { status: next, updatedAt: serverTimestamp() });
        showToast(lang === 'bn' ? 'সদস্যের অবস্থা হালনাগাদ হয়েছে।' : 'Member status updated.', 'success');
      },
    });
  };

  const handleToggleManager = async (u: UserProfile) => {
    const makeManager = u.role !== 'manager';
    setTogglingManagerUid(u.uid);
    try {
      await updateMemberManagerRole({ targetUser: u, makeManager });
      showToast(
        makeManager
          ? lang === 'bn'
            ? `${u.fullName}-কে Manager করা হয়েছে।`
            : `${u.fullName} promoted to Manager.`
          : lang === 'bn'
            ? `${u.fullName}-কে সাধারণ সদস্যে পরিবর্তন করা হয়েছে।`
            : `${u.fullName} changed to General Member.`,
        'success'
      );
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setTogglingManagerUid(null);
    }
  };

  const handleApprovePayment = async (p: PaymentSubmission) => {
    setSaving(true);
    try {
      const rc = await approvePaymentWithReceipt({ payment: p, adminUid: firebaseUser.uid });
      showToast(`Verified! Receipt ${rc} issued.`, 'success');
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRejectPayment = async () => {
    if (!db || !rejectingPayment?.id || !rejectionReason.trim()) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'payments', rejectingPayment.id), {
        status: 'rejected',
        rejectionReason: rejectionReason.trim(),
        reviewedBy: firebaseUser.uid,
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setRejectingPayment(null);
      setRejectionReason('');
      showToast(lang === 'bn' ? 'পেমেন্ট প্রত্যাখ্যাত হয়েছে।' : 'Payment rejected.', 'info');
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRecordCash = async () => {
    const amt = Number(cashAmount);
    if (!cashUser) return;
    if (!Number.isFinite(amt) || amt <= 0) {
      showToast(t('invalidAmount'), 'error');
      return;
    }
    setSaving(true);
    try {
      const rc = await recordCashInstallment({
        member: cashUser,
        year: cashYear,
        months: [cashMonth],
        ratePerMonth: amt,
        monthAmounts: { [String(cashMonth)]: amt },
        adminUid: firebaseUser.uid,
      });
      showToast(`Cash entry recorded (${rc}).`, 'success');
      setCashUser(null);
      setCashAmount('');
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setSaving(false);
    }
  };

  // --- Loan workflow actions ---
  const handleApproveLoanRequest = async () => {
    if (!db || !approvingLoan?.id) return;
    const manager =
      users.find((u) => u.uid === loanManagerUid) ||
      users.find((u) => u.uid === firebaseUser.uid);
    setSaving(true);
    try {
      await updateDoc(doc(db, 'loan_requests', approvingLoan.id), {
        status: 'approved_awaiting_disbursement',
        assignedManagerUid: manager?.uid || firebaseUser.uid,
        assignedManagerName: manager?.fullName || 'Admin',
        updatedAt: serverTimestamp(),
      });
      await addDoc(collection(db, 'notifications'), {
        targetUid: approvingLoan.memberUid,
        titleEn: 'Loan Approved — Awaiting Payout',
        titleBn: 'ঋণের আবেদন অনুমোদিত হয়েছে',
        bodyEn: `Your loan of ${approvingLoan.amount} is approved and assigned to ${manager?.fullName || 'Admin'} for payout.`,
        bodyBn: `আপনার ${approvingLoan.amount} টাকার ঋণ অনুমোদিত হয়েছে। বিতরণের দায়িত্ব: ${manager?.fullName || 'অ্যাডমিন'}।`,
        category: 'loan',
        linkTab: 'loans',
        read: false,
        createdAt: serverTimestamp(),
      });
      showToast(
        lang === 'bn' ? 'ঋণ অনুমোদিত ও দায়িত্বপ্রাপ্ত ব্যক্তি নির্ধারিত হয়েছে।' : 'Loan approved & assigned for payout.',
        'success'
      );
      setApprovingLoan(null);
      setLoanManagerUid('');
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDisbursement = async () => {
    if (!disbursingLoan) return;
    setSaving(true);
    try {
      await disburseLoanWithSchedule({
        loan: disbursingLoan,
        adminUid: firebaseUser.uid,
        actorName: profile?.fullName || (isAdmin ? 'Admin' : 'Manager'),
        trxId: disburseTrxId,
        note: disburseNote,
        repayDays: policySettings.loanRepayDays,
      });
      showToast(
        lang === 'bn' ? 'ঋণ অনুমোদিত ও বিতরণ নিশ্চিত, কিস্তি তৈরি হয়েছে।' : 'Loan approved, disbursed & installments generated.',
        'success'
      );
      setDisbursingLoan(null);
      setDisburseTrxId('');
      setDisburseNote('');
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRejectLoanRequest = async () => {
    if (!db || !rejectingLoan?.id || !loanRejectReason.trim()) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'loan_requests', rejectingLoan.id), {
        status: 'rejected',
        rejectionReason: loanRejectReason.trim(),
        updatedAt: serverTimestamp(),
      });
      showToast(lang === 'bn' ? 'ঋণের আবেদন প্রত্যাখ্যাত হয়েছে।' : 'Loan request rejected.', 'info');
      setRejectingLoan(null);
      setLoanRejectReason('');
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleApproveRepayment = async (inst: LoanInstallment) => {
    setSaving(true);
    try {
      const res = await approveLoanRepayment({
        installment: inst,
        adminUid: firebaseUser.uid,
        actorName: profile?.fullName || (isAdmin ? 'Admin' : 'Manager'),
      });
      showToast(
        res.loanCompleted
          ? lang === 'bn' ? 'কিস্তি অনুমোদিত — ঋণ সম্পূর্ণ পরিশোধ হয়েছে!' : 'Repayment verified — loan completed!'
          : lang === 'bn' ? 'কিস্তি অনুমোদিত হয়েছে।' : 'Repayment verified & ledger updated.',
        'success'
      );
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setSaving(false);
    }
  };

  // --- Push Update Alert to All Members (OneSignal + Firestore app_updates/latest) ---
  const handlePushUpdateAlert = async () => {
    if (!db || !isAdmin) return;
    const tag = `v${APP_VERSION_NAME}-${APP_VERSION_CODE}`;
    const apkUrl = `https://github.com/jadidvau/brotherhoods-app/releases/download/${tag}/brotherhoods-${tag}.apk`;
    const cleanNotes = updateAlertNotes.trim().slice(0, 1800);
    setPushingUpdateAlert(true);
    try {
      await setDoc(doc(db, 'app_updates', 'latest'), {
        version: APP_VERSION_NAME,
        buildCode: APP_VERSION_CODE,
        tag,
        apkUrl,
        notes: cleanNotes || `Brotherhood'S ${tag} is now available.`,
        notesBn: cleanNotes
          ? `নতুন আপডেট (${tag}): ${cleanNotes}`
          : `নতুন আপডেট (${tag}) এখন পাওয়া যাচ্ছে!`,
        forceUpdate: Boolean(updateAlertForce),
        publishedAt: new Date().toISOString(),
        pushedByUid: firebaseUser.uid,
        pushedByName: profile?.fullName || 'Admin',
      });

      const shortNotes = cleanNotes ? ` ${cleanNotes.slice(0, 110)}` : '';
      sendPushNotification({
        title: `New Brotherhood'S Update (v${APP_VERSION_NAME})`,
        body: `নতুন আপডেট এসেছে! আপডেট করতে অ্যাপ ওপেন করুন।${shortNotes}`,
        targetAll: true,
        urlTab: 'home',
      });

      showToast(
        lang === 'bn'
          ? `সব সদস্যের ফোনে আপডেট অ্যালার্ট পাঠানো হয়েছে (${tag})!`
          : `Update alert pushed to all members (${tag})!`,
        'success'
      );
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setPushingUpdateAlert(false);
    }
  };

  // --- Settings actions ---
  const saveOrgSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db) return;
    setSaving(true);
    try {
      let logoUrl = orgSettings?.logoUrl || '';
      if (logoFile) {
        try {
          logoUrl = await uploadFileToStorage(`organization/${safeFileName(logoFile.name)}`, logoFile);
        } catch {
          showToast(lang === 'bn' ? 'লোগো আপলোড হয়নি, অন্য তথ্য সংরক্ষিত হচ্ছে।' : 'Logo upload skipped; saving other details.', 'info');
        }
      }
      await setDoc(
        doc(db, 'settings', 'organization'),
        {
          name: orgName.trim() || "Brotherhood'S",
          nameBn: orgNameBn.trim() || orgName.trim(),
          motto: motto.trim(),
          estYear: estYear.trim(),
          monthlyFee: Number(monthlyFee) || 0,
          currency: '৳',
          logoUrl,
          phone: phone.trim(),
          supportWhatsapp: supportWhatsapp.trim(),
          email: email.trim(),
          address: address.trim(),
          facebookUrl: facebookUrl.trim(),
          missionEn: missionEn.trim(),
          visionEn: visionEn.trim(),
          privacyEn: privacyEn.trim(),
          ledgerVisibleToMembers: ledgerVisible,
          updatedAt: serverTimestamp(),
          updatedBy: firebaseUser.uid,
        },
        { merge: true }
      );
      await refreshSettings();
      showToast(lang === 'bn' ? 'সংগঠনের তথ্য সংরক্ষিত হয়েছে।' : 'Organization settings saved.', 'success');
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setSaving(false);
    }
  };

  const savePaymentSettings = async () => {
    if (!db) return;
    setSaving(true);
    try {
      await setDoc(doc(db, 'settings', 'payment_methods'), {
        ...gw,
        updatedAt: serverTimestamp(),
        updatedBy: firebaseUser.uid,
      });
      await refreshSettings();
      showToast(lang === 'bn' ? 'পেমেন্ট গেটওয়ে হালনাগাদ হয়েছে।' : 'Payment gateways updated.', 'success');
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setSaving(false);
    }
  };

  const savePolicySettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !isAdmin) return;
    setSaving(true);
    try {
      await setDoc(
        doc(db, 'settings', 'policy'),
        {
          monthlyInstallment: Math.max(1, Number(policyForm.monthlyInstallment) || 510),
          lateFeePercent: Math.max(0, Number(policyForm.lateFeePercent) || 0),
          loanMinMonths: Math.max(0, Number(policyForm.loanMinMonths) || 0),
          loanPersonalLimitPercent: Math.min(100, Math.max(1, Number(policyForm.loanPersonalLimitPercent) || 50)),
          loanOrgPoolLimitPercent: Math.min(100, Math.max(1, Number(policyForm.loanOrgPoolLimitPercent) || 80)),
          loanRepayDays: Math.max(1, Number(policyForm.loanRepayDays) || 45),
          loanOverduePenaltyPercent: Math.max(0, Number(policyForm.loanOverduePenaltyPercent) || 0),
          cancellationNoticeDays: Math.max(1, Number(policyForm.cancellationNoticeDays) || 30),
          updatedAt: serverTimestamp(),
          updatedBy: firebaseUser.uid,
        },
        { merge: true }
      );
      showToast(
        lang === 'bn' ? 'নিয়মাবলী ও নীতিমালা সংরক্ষিত হয়েছে।' : 'Rules & policy settings saved.',
        'success'
      );
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleFinalizeCancellation = async (req: CancellationRequest) => {
    if (!req.id || !isAdmin) return;
    setFinalizingReqId(req.id);
    try {
      await finalizeMembershipCancellation({
        request: req,
        adminUid: firebaseUser.uid,
        adminName: profile?.fullName || 'Admin',
      });
      showToast(
        lang === 'bn' ? `${req.memberName}-এর সদস্যপদ বাতিল চূড়ান্ত হয়েছে।` : `Cancellation finalized for ${req.memberName}.`,
        'success'
      );
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setFinalizingReqId(null);
    }
  };

  const handleConfirmWaivePenalty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!waivingLoan?.id || !isAdmin) return;
    setWaiveBusy(true);
    try {
      await waiveLoanPenalty({
        loanId: waivingLoan.id,
        adminUid: firebaseUser.uid,
        reason: waiveReason.trim() || 'Waived by Admin',
      });
      showToast(
        lang === 'bn' ? 'বিলম্ব জরিমানা মওকুফ করা হয়েছে।' : 'Overdue loan penalty waived.',
        'success'
      );
      setWaivingLoan(null);
      setWaiveReason('');
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setWaiveBusy(false);
    }
  };

  // --- Notice Create/Edit/Delete with Live Ticker controls ---
  const resetNoticeForm = () => {
    setEditingNoticeId(null);
    setNoticeTitle('');
    setNoticeTitleBn('');
    setNoticeBody('');
    setNoticeBodyBn('');
    setNoticeCat('general');
    setShowInTicker(false);
    setTickerText('');
    setTickerExpiresAt('');
  };

  const startEditNotice = (n: NoticeItem) => {
    setEditingNoticeId(n.id || null);
    setNoticeTitle(n.title);
    setNoticeTitleBn(n.titleBn || '');
    setNoticeBody(n.body);
    setNoticeBodyBn(n.bodyBn || '');
    setNoticeCat(n.category);
    setShowInTicker(Boolean(n.showInTicker));
    setTickerText(n.tickerText || '');
    setTickerExpiresAt(toDatetimeLocalValue(n.tickerExpiresAt));
  };

  const publishNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db) return;
    if (!noticeTitle.trim() || !noticeBody.trim()) {
      showToast(t('validationRequired'), 'error');
      return;
    }
    if (showInTicker && !tickerExpiresAt) {
      showToast(t('tickerExpiryRequired'), 'error');
      return;
    }
    let expiresIso: string | null = null;
    if (showInTicker && tickerExpiresAt) {
      const dt = new Date(tickerExpiresAt);
      if (Number.isNaN(dt.getTime())) {
        showToast(t('tickerExpiryRequired'), 'error');
        return;
      }
      expiresIso = dt.toISOString();
    }

    setSaving(true);
    try {
      const payload = {
        title: noticeTitle.trim(),
        titleBn: noticeTitleBn.trim() || noticeTitle.trim(),
        body: noticeBody.trim(),
        bodyBn: noticeBodyBn.trim() || noticeBody.trim(),
        category: noticeCat,
        showInTicker: Boolean(showInTicker),
        tickerText: showInTicker ? tickerText.trim() || null : null,
        tickerExpiresAt: showInTicker ? expiresIso : null,
        updatedAt: serverTimestamp(),
      };

      if (editingNoticeId) {
        await updateDoc(doc(db, 'notices', editingNoticeId), payload);
        showToast(t('noticeUpdated'), 'success');
      } else {
        await addDoc(collection(db, 'notices'), {
          ...payload,
          createdBy: firebaseUser.uid,
          createdByName: 'Admin',
          createdAt: serverTimestamp(),
        });
        await addDoc(collection(db, 'notifications'), {
          targetUid: 'all',
          titleEn: noticeTitle.trim(),
          titleBn: noticeTitleBn.trim() || noticeTitle.trim(),
          bodyEn: noticeBody.trim().slice(0, 140),
          bodyBn: (noticeBodyBn.trim() || noticeBody.trim()).slice(0, 140),
          category: 'notice',
          linkTab: 'notices',
          read: false,
          createdAt: serverTimestamp(),
        });
        sendPushNotification({
          title: `New Notice: ${noticeTitle.trim()}`,
          body: noticeBody.trim().slice(0, 140),
          targetAll: true,
          urlTab: 'notices',
        });
        showToast(t('noticePublished'), 'success');
      }
      resetNoticeForm();
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setSaving(false);
    }
  };

  const confirmDeleteNotice = (n: NoticeItem) => {
    if (!n.id) return;
    setConfirmState({
      message: `${n.title} — ${t('deleteNoticeConfirm')}`,
      confirmLabel: t('deleteBtn'),
      destructive: true,
      onConfirm: async () => {
        if (!db || !n.id) return;
        await deleteDoc(doc(db, 'notices', n.id));
        if (editingNoticeId === n.id) resetNoticeForm();
        showToast(t('noticeDeleted'), 'info');
      },
    });
  };

  const publishEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db) return;
    setSaving(true);
    try {
      await addDoc(collection(db, 'events'), {
        title: eventTitle.trim(),
        titleBn: eventTitle.trim(),
        date: eventDate,
        location: eventLocation.trim(),
        status: 'upcoming',
        rsvpCount: 0,
        createdBy: firebaseUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      sendPushNotification({
        title: `New Event / Meeting`,
        body: [eventTitle.trim(), eventDate, eventLocation.trim()].filter(Boolean).join(' · ').slice(0, 140),
        targetAll: true,
        urlTab: 'events',
      });
      setEventTitle('');
      setEventDate('');
      setEventLocation('');
      showToast(lang === 'bn' ? 'ইভেন্ট যুক্ত হয়েছে।' : 'Event added.', 'success');
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setSaving(false);
    }
  };

  const confirmDeleteEvent = (ev: EventItem) => {
    if (!ev.id) return;
    setConfirmState({
      message: `${ev.title} — ${t('deleteEventConfirm')}`,
      confirmLabel: t('deleteBtn'),
      destructive: true,
      onConfirm: async () => {
        if (!db || !ev.id) return;
        await deleteDoc(doc(db, 'events', ev.id));
        showToast(lang === 'bn' ? 'ইভেন্ট মুছে ফেলা হয়েছে।' : 'Event deleted.', 'info');
      },
    });
  };

  const uploadGalleryPhoto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !galleryFile) return;
    setSaving(true);
    try {
      const url = await uploadFileToStorage(`gallery/${safeFileName(galleryFile.name)}`, galleryFile);
      await addDoc(collection(db, 'gallery'), {
        title: galleryTitle.trim(),
        titleBn: galleryTitle.trim(),
        category: galleryCategory.trim() || 'Events',
        imageUrl: url,
        uploadedBy: firebaseUser.uid,
        createdAt: serverTimestamp(),
      });
      setGalleryTitle('');
      setGalleryFile(null);
      showToast(lang === 'bn' ? 'গ্যালারিতে ছবি আপলোড হয়েছে।' : 'Photo uploaded to gallery.', 'success');
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setSaving(false);
    }
  };

  const addDirectoryContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db) return;
    setSaving(true);
    try {
      await addDoc(collection(db, 'directory'), {
        name: dirName.trim(),
        role: dirRole.trim(),
        phone: dirPhone.trim(),
        category: 'General',
        updatedBy: firebaseUser.uid,
        createdAt: serverTimestamp(),
      });
      setDirName('');
      setDirRole('');
      setDirPhone('');
      showToast(lang === 'bn' ? 'নম্বর সংরক্ষিত হয়েছে।' : 'Contact saved.', 'success');
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setSaving(false);
    }
  };

  const confirmDeleteContact = (c: DirectoryContact) => {
    if (!c.id) return;
    setConfirmState({
      message: `${c.name} — ${t('deleteContactConfirm')}`,
      confirmLabel: t('deleteBtn'),
      destructive: true,
      onConfirm: async () => {
        if (!db || !c.id) return;
        await deleteDoc(doc(db, 'directory', c.id));
        showToast(lang === 'bn' ? 'নম্বর মুছে ফেলা হয়েছে।' : 'Contact deleted.', 'info');
      },
    });
  };

  const loanActionCount = pendingLoans.length + awaitingDisbursementLoans.length + pendingRepayments.length;
  const tabs: { id: AdminTab; label: string }[] = isManagerOnly
    ? [
        { id: 'overview', label: lang === 'bn' ? 'ম্যানেজার টুলস' : 'Manager Tools' },
        { id: 'loans', label: `${lang === 'bn' ? 'ঋণ / কিস্তি' : 'Loans'} (${loanActionCount})` },
      ]
    : [
        { id: 'overview', label: 'KPI' },
        { id: 'schedule', label: t('feeRules') },
        { id: 'members', label: `${t('members')} (${pendingUsers.length})` },
        { id: 'payments', label: `TrxID (${pendingPayments.length})` },
        { id: 'loans', label: `${lang === 'bn' ? 'ঋণ' : 'Loans'} (${loanActionCount})` },
        { id: 'content', label: lang === 'bn' ? 'নোটিশ/কনটেন্ট' : 'Content' },
        { id: 'settings', label: t('orgSettings') },
      ];
  const effectiveTab: AdminTab = isManagerOnly && tab !== 'overview' && tab !== 'loans' ? 'overview' : tab;

  const publishedMonthsCount = Object.values(schedule?.months || {}).filter(
    (r) => r?.active && Number(r.amount) > 0
  ).length;

  return (
    <div className="p-4 pb-10 space-y-5 animate-fade-up">
      <div className="flex items-center justify-between gap-2">
        <button
          onClick={() => navigate('home')}
          className="min-h-[40px] px-2 -ml-2 flex items-center gap-1 text-sm text-slate-600 dark:text-slate-300"
        >
          <ArrowLeft className="w-4 h-4" />
          {t('back')}
        </button>
        <h1 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 truncate">
          <Shield className="w-4 h-4 text-amber-500 shrink-0" />
          <span className="truncate">
            {isManagerOnly
              ? lang === 'bn'
                ? 'ম্যানেজার টুলস'
                : 'Manager Tools'
              : t('adminPanel')}
          </span>
        </h1>
        <div className="w-8" />
      </div>

      {/* Prominent Manual Cash / Deposit Entry CTA for Admin, Super Admin & Manager */}
      <button
        type="button"
        onClick={() => setShowManualDeposit(true)}
        className="w-full min-h-[48px] px-4 rounded-2xl bg-[#064e3b] hover:bg-[#043d2e] text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm border border-[#d4af37]/50 press-spring"
      >
        <Banknote className="w-4 h-4 text-[#f5c646]" />
        <span>
          {lang === 'bn'
            ? 'ক্যাশ / জমা এন্ট্রি (Add Deposit)'
            : 'Add Deposit / Manual Entry'}
        </span>
      </button>

      {/* Scrollable Tabs */}
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {tabs.map((tb) => (
          <button
            key={tb.id}
            onClick={() => setTab(tb.id)}
            className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              effectiveTab === tb.id
                ? 'bg-emerald-800 text-white shadow-xs'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            {tb.label}
          </button>
        ))}
      </div>

      {/* OVERVIEW */}
      {effectiveTab === 'overview' && (
        <div className="grid grid-cols-2 gap-3">
          {isManagerOnly ? (
            <>
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'bn' ? 'অপেক্ষমাণ ঋণ' : 'Pending Loans'}
                </div>
                <div className="text-2xl font-bold text-amber-700 dark:text-amber-300 tabular-nums mt-1">
                  {toLocalDigits(pendingLoans.length, lang)}
                </div>
              </div>
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'bn' ? 'কিস্তি যাচাই বাকি' : 'Pending Repayments'}
                </div>
                <div className="text-2xl font-bold text-emerald-900 dark:text-emerald-300 tabular-nums mt-1">
                  {toLocalDigits(pendingRepayments.length, lang)}
                </div>
              </div>
              <div className="col-span-2 rounded-2xl bg-emerald-royal-gradient text-white p-5">
                <div className="text-xs text-emerald-100/80">{t('netFundBalance')}</div>
                <div className="text-2xl font-bold tabular-nums mt-1">
                  {formatCurrency(netBalance, currency, lang)}
                </div>
              </div>
              <div className="col-span-2 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                {lang === 'bn'
                  ? 'ম্যানেজার অনুমতি: আপনি সদস্যদের ক্যাশ/জমা এন্ট্রি, ঋণ অনুমোদন/বিতরণ ও কিস্তি রেকর্ড করতে পারবেন। অ্যাডমিন পরিবর্তন, সেটিংস, মুছে ফেলা এবং সকল সদস্যের জমার তালিকা শুধু অ্যাডমিনদের জন্য সংরক্ষিত।'
                  : 'Manager Permissions: You can add manual deposits, approve/disburse loans, and record loan repayments. Admin roles, settings, record deletions, and all-members deposit breakdowns remain restricted to Admins.'}
              </div>
            </>
          ) : (
            <>
              {[
                { label: t('activeMembers'), value: toLocalDigits(activeUsers.length, lang) },
                { label: t('pendingApplicants'), value: toLocalDigits(pendingUsers.length, lang) },
                { label: t('pendingPayments'), value: toLocalDigits(pendingPayments.length, lang) },
                { label: t('activePolls'), value: toLocalDigits(activePollsCount, lang) },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4"
                >
                  <div className="text-xs text-slate-500 dark:text-slate-400">{kpi.label}</div>
                  <div className="text-2xl font-bold text-emerald-900 dark:text-emerald-300 tabular-nums mt-1">
                    {kpi.value}
                  </div>
                </div>
              ))}
              <div className="col-span-2 rounded-2xl bg-emerald-royal-gradient text-white p-5">
                <div className="text-xs text-emerald-100/80">{t('netFundBalance')}</div>
                <div className="text-2xl font-bold tabular-nums mt-1">
                  {formatCurrency(netBalance, currency, lang)}
                </div>
              </div>
              <button
                onClick={() => setTab('schedule')}
                className="col-span-2 rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 p-4 flex items-center justify-between text-left hover:border-emerald-500 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 flex items-center justify-center">
                    <SlidersHorizontal className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {t('installmentSchedule')}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {toLocalDigits(schedYear, lang)} · {toLocalDigits(publishedMonthsCount, lang)} / {toLocalDigits(12, lang)} {t('publishedMonthsSummary')}
                    </div>
                  </div>
                </div>
                <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  {t('edit')} →
                </span>
              </button>

              {/* Push Update Alert to All Members (Admin / Super Admin only) */}
              {isAdmin && (
                <div className="col-span-2 rounded-2xl bg-white dark:bg-slate-900 border border-amber-300/60 dark:border-amber-700/60 p-4 space-y-3 shadow-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                        <DownloadCloud className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                          {lang === 'bn'
                            ? 'সব সদস্যকে আপডেট অ্যালার্ট পাঠান'
                            : 'Push Update Alert to All Members'}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {lang === 'bn' ? 'বর্তমান ভার্সন:' : 'Current version:'}{' '}
                          <span className="font-bold text-emerald-800 dark:text-amber-300">
                            v{APP_VERSION_NAME}-{APP_VERSION_CODE}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <textarea
                    rows={2}
                    value={updateAlertNotes}
                    onChange={(e) => setUpdateAlertNotes(e.target.value)}
                    placeholder={
                      lang === 'bn'
                        ? 'আপডেটের সংক্ষিপ্ত বিবরণ লিখুন...'
                        : 'Short release notes for members...'
                    }
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />

                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={updateAlertForce}
                      onChange={(e) => setUpdateAlertForce(e.target.checked)}
                      className="w-4 h-4 rounded accent-emerald-700"
                    />
                    <span>
                      {lang === 'bn'
                        ? 'বাধ্যতামূলক আপডেট (Force Update Popup)'
                        : 'Required / Force Update popup'}
                    </span>
                  </label>

                  <button
                    type="button"
                    disabled={pushingUpdateAlert}
                    onClick={() => void handlePushUpdateAlert()}
                    className="w-full min-h-[44px] px-4 rounded-xl bg-emerald-800 hover:bg-emerald-900 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors press-spring"
                  >
                    <BellRing className="w-4 h-4 text-amber-300" />
                    <span>
                      {pushingUpdateAlert
                        ? lang === 'bn'
                          ? 'পাঠানো হচ্ছে...'
                          : 'Sending alert...'
                        : lang === 'bn'
                          ? 'Push Update Alert to All Members'
                          : 'Push Update Alert to All Members'}
                    </span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* CUSTOM INSTALLMENT SCHEDULE / FEE RULES */}
      {tab === 'schedule' && (
        <div className="space-y-5">
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <SlidersHorizontal className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                {t('installmentSchedule')}
              </h2>
              <select
                value={schedYear}
                onChange={(e) => {
                  setSchedYear(Number(e.target.value));
                  setSchedSelectedMonths([]);
                  setOverrideMonths([]);
                }}
                className="min-h-[36px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold"
              >
                {[currentYear - 1, currentYear, currentYear + 1].map((y) => (
                  <option key={y} value={y}>{toLocalDigits(y, lang)}</option>
                ))}
              </select>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {t('scheduleIntro')}
            </p>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 pt-1">
              <input
                type="checkbox"
                checked={Boolean(schedule?.allowAdvancePayment)}
                onChange={(e) => void handleToggleAllowAdvance(e.target.checked)}
                className="rounded accent-emerald-700 w-4 h-4"
              />
              {t('allowAdvanceToggle')}
            </label>
          </div>

          {/* Bulk / Edit Monthly Rule Form */}
          <form
            onSubmit={handlePublishSchedule}
            className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                {t('activeBillingMonths')} ({toLocalDigits(schedYear, lang)})
              </h3>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setSchedSelectedMonths(Array.from({ length: 12 }, (_, i) => i + 1))}
                  className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400"
                >
                  {t('selectAllMonths')}
                </button>
                <button
                  type="button"
                  onClick={() => setSchedSelectedMonths([])}
                  className="text-[11px] font-semibold text-slate-500"
                >
                  {t('clearSelection')}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => {
                const selected = schedSelectedMonths.includes(m);
                const rule = schedule?.months?.[String(m)];
                const active = Boolean(rule?.active && Number(rule.amount) > 0);
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => toggleSchedMonth(m)}
                    className={`min-h-[44px] rounded-xl border text-xs font-semibold flex flex-col items-center justify-center transition-colors ${
                      selected
                        ? 'bg-emerald-800 text-white border-emerald-800'
                        : active
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 border-emerald-300 dark:border-emerald-700'
                        : 'bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <span>{getMonthName(m, lang, true)}</span>
                    <span className="text-[9px] tabular-nums opacity-80">
                      {active ? formatCurrency(Number(rule!.amount), currency, lang) : t('notSet')}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  {t('customAmountPerMonth')}
                </label>
                <input
                  required
                  type="number"
                  min="1"
                  step="1"
                  value={schedAmount}
                  onChange={(e) => setSchedAmount(e.target.value)}
                  placeholder="e.g. 500"
                  className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  {t('dueDateOptional')}
                </label>
                <input
                  type="date"
                  value={schedDueDate}
                  onChange={(e) => setSchedDueDate(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                />
              </div>
            </div>

            <input
              value={schedNote}
              onChange={(e) => setSchedNote(e.target.value)}
              placeholder={t('meetingRefOptional')}
              className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
            />

            <button
              type="submit"
              disabled={saving || schedSelectedMonths.length === 0}
              className="w-full min-h-[44px] rounded-xl bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
            >
              {saving ? t('loading') : `${t('applySelectedMonths')} (${toLocalDigits(schedSelectedMonths.length, lang)})`}
            </button>
          </form>

          {/* 12-Month Published Overview */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
            <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
              {t('publishedMonthsSummary')} — {toLocalDigits(schedYear, lang)}
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => {
                const rule = schedule?.months?.[String(m)];
                const isSet = Boolean(rule?.active && Number(rule.amount) > 0);
                return (
                  <div key={m} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <span>{getMonthName(m, lang)}</span>
                        {isSet ? (
                          <span className="text-emerald-700 dark:text-emerald-400 tabular-nums">
                            {formatCurrency(Number(rule!.amount), currency, lang)}
                          </span>
                        ) : (
                          <span className="text-[10px] font-medium text-slate-500 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                            {t('notSet')}
                          </span>
                        )}
                      </div>
                      {(rule?.dueDate || rule?.note) && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {rule.dueDate ? `${rule.dueDate}` : ''}
                          {rule.dueDate && rule.note ? ' · ' : ''}
                          {rule.note || ''}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => editMonthRule(m)}
                        className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 flex items-center justify-center text-slate-600 dark:text-slate-300"
                        aria-label={t('edit')}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      {isSet && (
                        <button
                          type="button"
                          onClick={() => handleClearMonthRule(m)}
                          className="w-8 h-8 rounded-lg bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 flex items-center justify-center text-rose-600 dark:text-rose-400"
                          aria-label={t('clearMonthRule')}
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Individual Member Override Form */}
          <form
            onSubmit={handleSaveOverride}
            className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3"
          >
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {t('memberOverrides')}
            </h3>
            <select
              value={overrideUid}
              onChange={(e) => {
                setOverrideUid(e.target.value);
                setOverrideNote(overridesMap[e.target.value]?.note || '');
              }}
              className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
            >
              <option value="">— {t('selectMember')} —</option>
              {activeUsers.map((u) => (
                <option key={u.uid} value={u.uid}>
                  {u.fullName} ({u.memberId || u.mobile})
                </option>
              ))}
            </select>

            <div className="grid grid-cols-6 gap-1.5">
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => {
                const selected = overrideMonths.includes(m);
                const ovVal = overrideUid ? overridesMap[overrideUid]?.months?.[String(m)] : null;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() =>
                      setOverrideMonths((prev) =>
                        prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m].sort((a, b) => a - b)
                      )
                    }
                    className={`min-h-[36px] rounded-lg border text-[11px] font-semibold transition-colors ${
                      selected
                        ? 'bg-amber-600 text-white border-amber-600'
                        : typeof ovVal === 'number'
                        ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 border-amber-300 dark:border-amber-700'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {getMonthName(m, lang, true)}
                  </button>
                );
              })}
            </div>

            <input
              type="number"
              min="0"
              value={overrideAmount}
              onChange={(e) => setOverrideAmount(e.target.value)}
              placeholder={t('overrideAmountLabel')}
              className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm tabular-nums"
            />
            <input
              value={overrideNote}
              onChange={(e) => setOverrideNote(e.target.value)}
              placeholder={t('overrideNoteOptional')}
              className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
            />
            <button
              type="submit"
              disabled={saving || !overrideUid || overrideMonths.length === 0}
              className="w-full min-h-[44px] rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
            >
              {t('saveOverride')}
            </button>

            {Object.keys(overridesMap).length > 0 && (
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                {Object.values(overridesMap).map((ov) => {
                  const member = users.find((u) => u.uid === ov.uid);
                  const entries = Object.entries(ov.months || {}).filter(([, v]) => typeof v === 'number');
                  if (entries.length === 0) return null;
                  return (
                    <div
                      key={ov.uid}
                      className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                          {member?.fullName || ov.uid}
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-400">
                          {entries
                            .map(([m, amt]) => `${getMonthName(Number(m), lang, true)}: ${formatCurrency(Number(amt), currency, lang)}`)
                            .join(', ')}
                        </div>
                        {ov.note && (
                          <div className="text-[10px] text-slate-500 mt-0.5">{ov.note}</div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveOverride(ov.uid)}
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 shrink-0"
                        aria-label={t('clearOverride')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </form>
        </div>
      )}

      {/* MEMBERS */}
      {tab === 'members' && (
        <div className="space-y-5">
          <section className="space-y-2.5">
            <h2 className="text-xs font-bold text-amber-700 dark:text-amber-300">{t('pendingApplicants')}</h2>
            {pendingUsers.length === 0 ? (
              <EmptyState icon={Users} title={t('noPendingApplicants')} />
            ) : (
              pendingUsers.map((u) => (
                <div key={u.uid} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-sm font-bold text-slate-900 dark:text-slate-100">{u.fullName}</div>
                      {u.consent?.accepted ? (
                        <button
                          type="button"
                          onClick={() => setViewingConsentUser(u)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold shrink-0 hover:bg-emerald-200/70"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          {t('eConsentAcceptedBadge')}
                        </button>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 text-[10px] font-medium shrink-0">
                          {t('consentNotRecorded')}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 break-words">{u.mobile} · {u.bloodGroup} · {u.presentAddress}</div>
                    {u.consent?.accepted && Boolean(u.consent.acceptedAt) && (
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                        <FileCheck2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {formatDate(u.consent.acceptedAt, lang)} {formatTime(u.consent.acceptedAt, lang)} · v{u.consent.version}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => {
                        setApprovingUser(u);
                        setDesignation('General Member');
                        setDesignationBn('সাধারণ সদস্য');
                        setAssignRole('member');
                      }}
                      className="flex-1 min-h-[40px] rounded-xl bg-emerald-800 text-white text-xs font-semibold"
                    >
                      {t('approveAndJoinGroup')}
                    </button>
                    <button
                      onClick={() => handleRejectUser(u)}
                      className="min-h-[40px] px-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-xs font-semibold"
                    >
                      {t('reject')}
                    </button>
                  </div>
                </div>
              ))
            )}
          </section>

          <section className="space-y-2.5">
            <h2 className="text-xs font-bold text-slate-700 dark:text-slate-300">{t('activeMembers')}</h2>
            {activeUsers.length === 0 ? (
              <EmptyState icon={Users} title={t('noMembersYet')} />
            ) : (
              activeUsers.map((u) => {
                const isTargetAdmin = u.role === 'admin' || u.role === 'super_admin';
                const isTargetManager = u.role === 'manager';
                return (
                  <div key={u.uid} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                          <span className="text-sm font-bold truncate">{u.fullName}</span>
                          {isTargetManager && (
                            <span className="px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/70 border border-amber-400/70 text-amber-900 dark:text-amber-300 text-[9px] font-extrabold uppercase shrink-0">
                              Manager
                            </span>
                          )}
                          {u.rulesAcceptedVersion === RULES_VERSION && (
                            <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 text-[9px] font-bold shrink-0">
                              Rules v{RULES_VERSION} ✓
                            </span>
                          )}
                          {u.accountGroupTag && (
                            <span className="px-1.5 py-0.5 rounded-full bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300 text-[9px] font-bold shrink-0">
                              {u.accountGroupTag}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono-data truncate">
                          {u.memberId || '—'} · {u.designation || u.role}
                          {u.linkedOwnerPhone ? ` · Linked: ${u.linkedOwnerPhone}` : ''}
                        </div>
                      </div>
                      <div className="flex gap-1.5 shrink-0">
                        <button
                          onClick={() => {
                            setCashYear(schedYear);
                            setCashUser(u);
                          }}
                          className="min-h-[34px] px-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[11px] font-semibold"
                        >
                          Cash
                        </button>
                        <button
                          onClick={() => handleToggleMemberActive(u)}
                          className="min-h-[34px] px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold"
                        >
                          {u.status === 'active' ? 'Pause' : 'Enable'}
                        </button>
                      </div>
                    </div>
                    {isAdmin && !isTargetAdmin && (
                      <button
                        type="button"
                        disabled={togglingManagerUid === u.uid}
                        onClick={() => void handleToggleManager(u)}
                        className={`w-full min-h-[34px] rounded-xl text-[11px] font-bold border transition-colors ${
                          isTargetManager
                            ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300'
                            : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-emerald-800 dark:text-emerald-300'
                        }`}
                      >
                        {togglingManagerUid === u.uid
                          ? t('loading')
                          : isTargetManager
                            ? lang === 'bn'
                              ? 'Manager পদ সরান'
                              : 'Remove Manager'
                            : lang === 'bn'
                              ? 'Manager নিয়োগ করুন'
                              : 'Make Manager'}
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </section>

          {/* Rule 2: Cancellation Requests Panel (30-Day Notice Enforcement) */}
          {cancellationRequests.length > 0 && (
            <section className="space-y-2.5 pt-2">
              <h2 className="text-xs font-bold text-rose-700 dark:text-rose-300">
                {lang === 'bn' ? 'সদস্যপদ বাতিলের আবেদন (৩০ দিনের নোটিশ)' : 'Cancellation Requests (30-Day Notice)'}
              </h2>
              {cancellationRequests.map((req) => {
                const cd = getCancellationCountdown(req.effectiveDate);
                const isPending = req.status === 'notice_pending';
                return (
                  <div
                    key={req.id}
                    className="rounded-2xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800/70 p-3.5 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                          {req.memberName} ({req.memberId || '—'})
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {lang === 'bn' ? 'কার্যকর তারিখ:' : 'Effective:'} {cd.effectiveDateStr}
                          {req.reason ? ` · ${req.reason}` : ''}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                          req.status === 'cancelled'
                            ? 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                            : req.status === 'withdrawn'
                              ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                              : cd.isReadyToFinalize
                                ? 'bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300'
                                : 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                        }`}
                      >
                        {req.status === 'cancelled'
                          ? lang === 'bn' ? 'বাতিলকৃত' : 'Cancelled'
                          : req.status === 'withdrawn'
                            ? lang === 'bn' ? 'প্রত্যাহারকৃত' : 'Withdrawn'
                            : cd.isReadyToFinalize
                              ? lang === 'bn' ? 'চূড়ান্ত করা যাবে' : 'Ready'
                              : lang === 'bn'
                                ? `${toLocalDigits(cd.daysRemaining, lang)} দিন বাকি`
                                : `${cd.daysRemaining}d left`}
                      </span>
                    </div>
                    {isPending && (
                      <button
                        type="button"
                        disabled={!cd.isReadyToFinalize || finalizingReqId === req.id}
                        onClick={() => void handleFinalizeCancellation(req)}
                        className="w-full min-h-[36px] rounded-xl bg-rose-700 hover:bg-rose-800 disabled:opacity-45 disabled:cursor-not-allowed text-white text-[11px] font-bold"
                      >
                        {finalizingReqId === req.id
                          ? t('loading')
                          : cd.isReadyToFinalize
                            ? lang === 'bn' ? 'সদস্যপদ বাতিল চূড়ান্ত করুন' : 'Finalize Cancellation'
                            : lang === 'bn'
                              ? `নোটিশ মেয়াদ চলছে (${toLocalDigits(cd.daysRemaining, lang)} দিন বাকি)`
                              : `Notice Period Active (${cd.daysRemaining} days left)`}
                      </button>
                    )}
                  </div>
                );
              })}
            </section>
          )}
        </div>
      )}

      {/* PAYMENTS */}
      {tab === 'payments' && (
        <div className="space-y-3">
          {pendingPayments.length === 0 ? (
            <EmptyState icon={CreditCard} title={t('noPendingPayments')} />
          ) : (
            pendingPayments.map((p) => (
              <div key={p.id} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
                <div className="flex justify-between gap-2">
                  <span className="text-sm font-bold truncate">{p.memberName || 'Member'} ({p.memberId || '—'})</span>
                  <span className="text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums shrink-0">
                    {formatCurrency(p.totalPayable, currency, lang)}
                  </span>
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-300 font-mono-data break-all">
                  {p.method.toUpperCase()} · TrxID: {p.trxId || 'N/A'} {p.senderNumber ? `· From: ${p.senderNumber}` : ''}
                </div>
                <div className="text-xs text-slate-500">
                  {p.months.map((m) => getMonthName(m, lang, true)).join(', ')} {toLocalDigits(p.year, lang)}
                </div>
                {p.screenshotUrl && isValidSafeUrl(p.screenshotUrl) && (
                  <a href={p.screenshotUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 underline inline-block">
                    View Screenshot
                  </a>
                )}
                <div className="flex gap-2">
                  <button
                    disabled={saving}
                    onClick={() => void handleApprovePayment(p)}
                    className="flex-1 min-h-[40px] rounded-xl bg-emerald-800 text-white text-xs font-semibold flex items-center justify-center gap-1 disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {t('approve')}
                  </button>
                  <button
                    onClick={() => {
                      setRejectingPayment(p);
                      setRejectionReason('');
                    }}
                    className="min-h-[40px] px-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-xs font-semibold"
                  >
                    {t('reject')}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* LOANS MANAGEMENT */}
      {tab === 'loans' && (
        <div className="space-y-5">
          {/* Pending Repayment Verifications */}
          <section className="space-y-2.5">
            <h2 className="text-xs font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
              <HandCoins className="w-4 h-4" />
              {lang === 'bn' ? 'কিস্তি যাচাই বাকি' : 'Pending Repayments'} ({toLocalDigits(pendingRepayments.length, lang)})
            </h2>
            {pendingRepayments.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5">
                {lang === 'bn' ? 'কোনো কিস্তি যাচাই বাকি নেই।' : 'No repayments awaiting verification.'}
              </p>
            ) : (
              pendingRepayments.map((inst) => (
                <div key={inst.id} className="rounded-2xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/70 p-4 space-y-2">
                  <div className="flex justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-bold truncate">{inst.memberName} ({inst.memberId || '—'})</div>
                      <div className="text-[11px] text-slate-500">
                        #{toLocalDigits(inst.installmentNumber, lang)}/{toLocalDigits(inst.totalInstallments, lang)} · {formatBillingMonth(inst.dueMonth, lang)}
                      </div>
                    </div>
                    <span className="text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums shrink-0">
                      {formatCurrency(inst.amount, currency, lang)}
                    </span>
                  </div>
                  <div className="text-xs font-mono-data text-slate-600 dark:text-slate-300 break-all">
                    {(inst.repaymentMethod || 'cash').toUpperCase()} · TrxID: {inst.repaymentTrxId || 'N/A'}
                    {inst.repaymentSenderNumber ? ` · From: ${inst.repaymentSenderNumber}` : ''}
                  </div>
                  <button
                    disabled={saving}
                    onClick={() => void handleApproveRepayment(inst)}
                    className="w-full min-h-[40px] rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {lang === 'bn' ? 'কিস্তি অনুমোদন করুন' : 'Approve Repayment'}
                  </button>
                </div>
              ))
            )}
          </section>

          {/* Pending Loan Requests */}
          <section className="space-y-2.5">
            <h2 className="text-xs font-bold text-slate-800 dark:text-slate-200">
              {lang === 'bn' ? 'নতুন ঋণের আবেদন' : 'Pending Loan Requests'} ({toLocalDigits(pendingLoans.length, lang)})
            </h2>
            {pendingLoans.length === 0 ? (
              <EmptyState icon={HandCoins} title={lang === 'bn' ? 'কোনো নতুন আবেদন নেই' : 'No pending loan requests'} />
            ) : (
              pendingLoans.map((l) => (
                <div key={l.id} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
                  <div className="flex justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-bold truncate">{l.memberName} ({l.memberId || '—'})</div>
                      <div className="text-[11px] text-slate-500">
                        {toLocalDigits(l.durationMonths, lang)}m · {l.payoutMethod.toUpperCase()} ({l.accountNumber})
                      </div>
                    </div>
                    <span className="text-base font-bold text-emerald-800 dark:text-emerald-300 tabular-nums shrink-0">
                      {formatCurrency(l.amount, currency, lang)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 rounded-xl p-2.5">{l.reason}</p>
                  <div className="flex gap-2">
                    <button
                      onClick={() => {
                        setDisbursingLoan(l);
                        setDisburseTrxId('');
                        setDisburseNote('');
                      }}
                      className="flex-1 min-h-[40px] rounded-xl bg-emerald-800 text-white text-xs font-semibold"
                    >
                      {lang === 'bn' ? 'অনুমোদন ও বিতরণ (কিস্তি তৈরি)' : 'Approve & Disburse'}
                    </button>
                    <button
                      onClick={() => {
                        setRejectingLoan(l);
                        setLoanRejectReason('');
                      }}
                      className="min-h-[40px] px-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-xs font-semibold"
                    >
                      {t('reject')}
                    </button>
                  </div>
                </div>
              ))
            )}
          </section>

          {/* Awaiting Disbursement */}
          {awaitingDisbursementLoans.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="text-xs font-bold text-sky-700 dark:text-sky-300">
                {lang === 'bn' ? 'বিতরণের অপেক্ষায়' : 'Awaiting Disbursement'} ({toLocalDigits(awaitingDisbursementLoans.length, lang)})
              </h2>
              {awaitingDisbursementLoans.map((l) => (
                <div key={l.id} className="rounded-2xl bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-800/70 p-4 space-y-2.5">
                  <div className="flex justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-bold truncate">{l.memberName} ({l.memberId || '—'})</div>
                      <div className="text-[11px] text-slate-500">
                        {lang === 'bn' ? 'দায়িত্বপ্রাপ্ত:' : 'Manager:'} {l.assignedManagerName || 'Admin'} · {l.payoutMethod.toUpperCase()} ({l.accountNumber})
                      </div>
                    </div>
                    <span className="text-base font-bold text-sky-700 dark:text-sky-300 tabular-nums shrink-0">
                      {formatCurrency(l.amount, currency, lang)}
                    </span>
                  </div>
                  <button
                    onClick={() => {
                      setDisbursingLoan(l);
                      setDisburseTrxId('');
                      setDisburseNote('');
                    }}
                    className="w-full min-h-[40px] rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold"
                  >
                    {lang === 'bn' ? 'বিতরণ নিশ্চিত করুন ও কিস্তি তৈরি করুন' : 'Confirm Disbursement'}
                  </button>
                </div>
              ))}
            </section>
          )}

          {/* Active & Completed Loans Overview */}
          <section className="space-y-2.5">
            <h2 className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {lang === 'bn' ? 'চলমান ও সম্পন্ন ঋণ' : 'Active & Completed Loans'}
            </h2>
            {loans.filter((l) => l.status === 'disbursed' || l.status === 'completed').length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'bn' ? 'এখনো কোনো বিতরণকৃত ঋণ নেই।' : 'No disbursed loans yet.'}
              </p>
            ) : (
              loans
                .filter((l) => l.status === 'disbursed' || l.status === 'completed')
                .map((l) => {
                  const unpaidInsts = allLoanInstallments.filter(
                    (i) => i.loanId === l.id && i.status === 'unpaid'
                  );
                  const dueInfo = calculateLoanDueAndPenalty(l, policySettings);
                  return (
                    <div key={l.id} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-bold truncate">{l.memberName} ({l.memberId || '—'})</div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            {lang === 'bn' ? 'বাকি' : 'Due'}: {formatCurrency(l.remainingBalance || 0, currency, lang)} · {toLocalDigits(l.paidInstallments || 0, lang)}/{toLocalDigits(l.totalInstallments || l.durationMonths, lang)} · 0% Int.
                          </div>
                          {l.status === 'disbursed' && dueInfo.dueDateStr && (
                            <div className={`text-[10px] font-semibold mt-0.5 ${dueInfo.isOverdue ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                              {dueInfo.isOverdue
                                ? lang === 'bn'
                                  ? `মেয়াদোত্তীর্ণ (${dueInfo.dueDateStr}) · জরিমানা: ${dueInfo.penaltyWaived ? 'মওকুফ' : formatCurrency(dueInfo.penaltyAmount, currency, lang)}`
                                  : `Overdue (${dueInfo.dueDateStr}) · Penalty: ${dueInfo.penaltyWaived ? 'Waived' : formatCurrency(dueInfo.penaltyAmount, currency, lang)}`
                                : lang === 'bn'
                                  ? `শেষ তারিখ: ${dueInfo.dueDateStr} (${toLocalDigits(dueInfo.daysRemaining, lang)} দিন বাকি)`
                                  : `Due: ${dueInfo.dueDateStr} (${dueInfo.daysRemaining}d left)`}
                            </div>
                          )}
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                            l.status === 'completed'
                              ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                              : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                          }`}>
                            {l.status === 'completed' ? (lang === 'bn' ? 'Cleared (পরিশোধিত)' : 'Cleared') : (lang === 'bn' ? 'Active Due (বাকি)' : 'Active Due')}
                          </span>
                          {isAdmin && l.status === 'disbursed' && dueInfo.isOverdue && !dueInfo.penaltyWaived && (
                            <button
                              type="button"
                              onClick={() => {
                                setWaivingLoan(l);
                                setWaiveReason('');
                              }}
                              className="px-2 py-0.5 rounded-md border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 text-[9px] font-bold"
                            >
                              {lang === 'bn' ? 'জরিমানা মওকুফ' : 'Waive Penalty'}
                            </button>
                          )}
                        </div>
                      </div>
                      {unpaidInsts.length > 0 && (
                        <div className="space-y-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                          {unpaidInsts.slice(0, 3).map((inst) => (
                            <div key={inst.id} className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="text-slate-600 dark:text-slate-300 truncate">
                                #{toLocalDigits(inst.installmentNumber, lang)} · {formatBillingMonth(inst.dueMonth, lang)} · {formatCurrency(inst.amount, currency, lang)}
                              </span>
                              <button
                                type="button"
                                onClick={() => setManualRepayInst(inst)}
                                className="min-h-[28px] px-2.5 rounded-lg bg-amber-500/20 border border-amber-500/50 text-amber-800 dark:text-amber-300 font-bold shrink-0"
                              >
                                {lang === 'bn' ? 'পরিশোধ এন্ট্রি' : 'Record Repay'}
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
            )}
          </section>
        </div>
      )}

      {/* SETTINGS */}
      {tab === 'settings' && (
        <div className="space-y-6">
          {/* Rules & Policy Parameters Editor (Admin / Super Admin) */}
          {isAdmin && (
            <form onSubmit={savePolicySettings} className="rounded-2xl bg-white dark:bg-slate-900 border border-amber-300/70 dark:border-amber-700/60 p-4 space-y-3">
              <h2 className="text-sm font-bold flex items-center gap-2 text-emerald-900 dark:text-amber-300">
                <SlidersHorizontal className="w-4 h-4 text-amber-500" />
                {lang === 'bn' ? 'নিয়মাবলী ও নীতিমালা প্যারামিটার' : 'Rules & Policy Parameters'}
              </h2>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    {lang === 'bn' ? 'মাসিক কিস্তি (৳)' : 'Monthly Fee (৳)'}
                  </span>
                  <input
                    type="number"
                    min="1"
                    value={policyForm.monthlyInstallment}
                    onChange={(e) => setPolicyForm({ ...policyForm, monthlyInstallment: Number(e.target.value) })}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    {lang === 'bn' ? 'কিস্তি বিলম্ব জরিমানা (%)' : 'Late Fee (% / mo)'}
                  </span>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={policyForm.lateFeePercent}
                    onChange={(e) => setPolicyForm({ ...policyForm, lateFeePercent: Number(e.target.value) })}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    {lang === 'bn' ? 'ঋণের ন্যূনতম মেয়াদ (মাস)' : 'Loan Min Months'}
                  </span>
                  <input
                    type="number"
                    min="0"
                    max="60"
                    value={policyForm.loanMinMonths}
                    onChange={(e) => setPolicyForm({ ...policyForm, loanMinMonths: Number(e.target.value) })}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    {lang === 'bn' ? 'ব্যক্তিগত ঋণ সীমা (%)' : 'Personal Cap (%)'}
                  </span>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={policyForm.loanPersonalLimitPercent}
                    onChange={(e) => setPolicyForm({ ...policyForm, loanPersonalLimitPercent: Number(e.target.value) })}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    {lang === 'bn' ? 'মোট তহবিল ঋণ সীমা (%)' : 'Org Pool Cap (%)'}
                  </span>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={policyForm.loanOrgPoolLimitPercent}
                    onChange={(e) => setPolicyForm({ ...policyForm, loanOrgPoolLimitPercent: Number(e.target.value) })}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    {lang === 'bn' ? 'ঋণ পরিশোধ মেয়াদ (দিন)' : 'Loan Repay Days'}
                  </span>
                  <input
                    type="number"
                    min="1"
                    max="365"
                    value={policyForm.loanRepayDays}
                    onChange={(e) => setPolicyForm({ ...policyForm, loanRepayDays: Number(e.target.value) })}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    {lang === 'bn' ? 'ঋণ বিলম্ব জরিমানা (%)' : 'Overdue Penalty (%)'}
                  </span>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={policyForm.loanOverduePenaltyPercent}
                    onChange={(e) => setPolicyForm({ ...policyForm, loanOverduePenaltyPercent: Number(e.target.value) })}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    {lang === 'bn' ? 'বাতিল নোটিশ (দিন)' : 'Cancel Notice (Days)'}
                  </span>
                  <input
                    type="number"
                    min="1"
                    max="180"
                    value={policyForm.cancellationNoticeDays}
                    onChange={(e) => setPolicyForm({ ...policyForm, cancellationNoticeDays: Number(e.target.value) })}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 tabular-nums"
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={saving}
                className="w-full min-h-[44px] rounded-xl bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 text-white text-sm font-semibold"
              >
                {saving ? t('loading') : lang === 'bn' ? 'নীতিমালা সংরক্ষণ করুন' : 'Save Policy Settings'}
              </button>
            </form>
          )}

          <form onSubmit={saveOrgSettings} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <h2 className="text-sm font-bold flex items-center gap-2"><Settings className="w-4 h-4 text-emerald-700" />{t('orgSettings')}</h2>
            <input value={orgName} onChange={(e) => setOrgName(e.target.value)} placeholder="Org Name (EN)" className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input value={orgNameBn} onChange={(e) => setOrgNameBn(e.target.value)} placeholder="Org Name (BN)" className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input value={motto} onChange={(e) => setMotto(e.target.value)} placeholder="Motto / Tagline" className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <div className="grid grid-cols-2 gap-2">
              <input value={estYear} onChange={(e) => setEstYear(e.target.value)} placeholder="Est. Year" className="min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
              <input type="number" min="0" value={monthlyFee} onChange={(e) => setMonthlyFee(e.target.value)} placeholder="Reference Rate (optional)" className="min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            </div>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Official Phone" className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{t('supportWhatsappLabel')}</label>
              <input value={supportWhatsapp} onChange={(e) => setSupportWhatsapp(e.target.value)} placeholder={t('supportWhatsappPlaceholder')} className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            </div>
            <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Official Email" className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Address" className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input value={facebookUrl} onChange={(e) => setFacebookUrl(e.target.value)} placeholder="Facebook URL" className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <textarea value={missionEn} onChange={(e) => setMissionEn(e.target.value)} placeholder="Mission" rows={2} className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <textarea value={visionEn} onChange={(e) => setVisionEn(e.target.value)} placeholder="Vision" rows={2} className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <textarea value={privacyEn} onChange={(e) => setPrivacyEn(e.target.value)} placeholder="Privacy Policy" rows={2} className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={ledgerVisible} onChange={(e) => setLedgerVisible(e.target.checked)} className="accent-emerald-700 w-4 h-4" />
              Show Fund Ledger to verified members
            </label>
            <input type="file" accept="image/*" onChange={(e) => setLogoFile(e.target.files?.[0] ?? null)} className="text-xs w-full" />
            <button type="submit" disabled={saving} className="w-full min-h-[44px] rounded-xl bg-emerald-800 text-white text-sm font-semibold disabled:opacity-50">{t('save')}</button>
          </form>

          {/* Payment Gateways */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-4">
            <h2 className="text-sm font-bold flex items-center gap-2"><CreditCard className="w-4 h-4 text-emerald-700" />{t('paymentSettings')}</h2>
            {(['bkash', 'nagad', 'rocket'] as const).map((k) => (
              <div key={k} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase">{k}</span>
                  <label className="flex items-center gap-1.5 text-xs">
                    <input type="checkbox" checked={gw[k].enabled} onChange={(e) => setGw({ ...gw, [k]: { ...gw[k], enabled: e.target.checked } })} className="accent-emerald-700" />
                    Enabled
                  </label>
                </div>
                <input value={gw[k].accountNumber} onChange={(e) => setGw({ ...gw, [k]: { ...gw[k], accountNumber: e.target.value } })} placeholder="Account Number" className="w-full min-h-[38px] px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono-data" />
                <div className="grid grid-cols-2 gap-2">
                  <select value={gw[k].accountType} onChange={(e) => setGw({ ...gw, [k]: { ...gw[k], accountType: e.target.value as 'Personal' | 'Agent' | 'Merchant' } })} className="min-h-[38px] px-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs">
                    <option value="Personal">Personal</option>
                    <option value="Agent">Agent</option>
                    <option value="Merchant">Merchant</option>
                  </select>
                  <input type="number" step="0.1" value={gw[k].chargePercent} onChange={(e) => setGw({ ...gw, [k]: { ...gw[k], chargePercent: Number(e.target.value) } })} placeholder="Charge %" className="min-h-[38px] px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs" />
                </div>
                <input value={gw[k].instructionsEn} onChange={(e) => setGw({ ...gw, [k]: { ...gw[k], instructionsEn: e.target.value } })} placeholder="Instructions (EN)" className="w-full min-h-[38px] px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs" />
              </div>
            ))}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase">Bank Transfer</span>
                <label className="flex items-center gap-1.5 text-xs">
                  <input type="checkbox" checked={gw.bank.enabled} onChange={(e) => setGw({ ...gw, bank: { ...gw.bank, enabled: e.target.checked } })} className="accent-emerald-700" />
                  Enabled
                </label>
              </div>
              <input value={gw.bank.bankName} onChange={(e) => setGw({ ...gw, bank: { ...gw.bank, bankName: e.target.value } })} placeholder="Bank Name" className="w-full min-h-[38px] px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs" />
              <input value={gw.bank.branch} onChange={(e) => setGw({ ...gw, bank: { ...gw.bank, branch: e.target.value } })} placeholder="Branch" className="w-full min-h-[38px] px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs" />
              <input value={gw.bank.accountName} onChange={(e) => setGw({ ...gw, bank: { ...gw.bank, accountName: e.target.value } })} placeholder="Account Name" className="w-full min-h-[38px] px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs" />
              <input value={gw.bank.accountNumber} onChange={(e) => setGw({ ...gw, bank: { ...gw.bank, accountNumber: e.target.value } })} placeholder="Account Number" className="w-full min-h-[38px] px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono-data" />
              <input value={gw.bank.routingNumber} onChange={(e) => setGw({ ...gw, bank: { ...gw.bank, routingNumber: e.target.value } })} placeholder="Routing No" className="w-full min-h-[38px] px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono-data" />
            </div>
            <button onClick={() => void savePaymentSettings()} disabled={saving} className="w-full min-h-[44px] rounded-xl bg-emerald-800 text-white text-sm font-semibold disabled:opacity-50">
              {t('save')}
            </button>
          </div>
        </div>
      )}

      {/* CONTENT & LIVE TICKER NOTICES */}
      {tab === 'content' && (
        <div className="space-y-4">
          {/* Notice Create / Edit Form with Live Ticker */}
          <form onSubmit={publishNotice} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold flex items-center gap-1.5">
                {editingNoticeId ? <Edit3 className="w-4 h-4 text-amber-500" /> : <Plus className="w-4 h-4 text-emerald-700" />}
                {editingNoticeId ? t('editNotice') : t('postNotice')}
              </h3>
              {editingNoticeId && (
                <button type="button" onClick={resetNoticeForm} className="text-xs font-semibold text-slate-500">
                  {t('cancel')}
                </button>
              )}
            </div>

            <input required value={noticeTitle} onChange={(e) => setNoticeTitle(e.target.value)} placeholder="Title (EN)" className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input value={noticeTitleBn} onChange={(e) => setNoticeTitleBn(e.target.value)} placeholder="Title (BN)" className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />

            <select
              value={noticeCat}
              onChange={(e) => {
                const cat = e.target.value as 'urgent' | 'meeting' | 'event' | 'general';
                setNoticeCat(cat);
                if (cat === 'urgent' && !editingNoticeId) {
                  setShowInTicker(true);
                  if (!tickerExpiresAt) setTickerExpiresAt(addHoursToLocal(24));
                }
              }}
              className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
            >
              <option value="general">{t('general')}</option>
              <option value="urgent">{t('urgent')}</option>
              <option value="meeting">{t('meeting')}</option>
              <option value="event">{t('event')}</option>
            </select>

            <textarea required value={noticeBody} onChange={(e) => setNoticeBody(e.target.value)} placeholder="Notice details (EN)..." rows={3} className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <textarea value={noticeBodyBn} onChange={(e) => setNoticeBodyBn(e.target.value)} placeholder="Notice details (BN, optional)..." rows={2} className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />

            {/* Live TV-Style Ticker Controls */}
            <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-3 space-y-2.5">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="text-xs font-bold text-emerald-950 dark:text-emerald-200 flex items-center gap-1.5">
                  <Radio className="w-4 h-4 text-rose-600" />
                  {t('showInTicker')}
                </span>
                <input
                  type="checkbox"
                  checked={showInTicker}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setShowInTicker(checked);
                    if (checked && !tickerExpiresAt) {
                      setTickerExpiresAt(addHoursToLocal(24));
                    }
                  }}
                  className="w-4 h-4 accent-emerald-700"
                />
              </label>

              {showInTicker && (
                <div className="space-y-2.5 pt-1">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      {t('tickerExpiryLabel')} *
                    </label>
                    <div className="flex flex-wrap gap-1.5 pb-1">
                      {[
                        { label: t('preset6h'), hours: 6 },
                        { label: t('preset24h'), hours: 24 },
                        { label: t('preset3d'), hours: 72 },
                        { label: t('preset7d'), hours: 168 },
                      ].map((preset) => (
                        <button
                          key={preset.hours}
                          type="button"
                          onClick={() => setTickerExpiresAt(addHoursToLocal(preset.hours))}
                          className="min-h-[30px] px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                    <input
                      required={showInTicker}
                      type="datetime-local"
                      value={tickerExpiresAt}
                      onChange={(e) => setTickerExpiresAt(e.target.value)}
                      className="w-full min-h-[40px] px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      {t('tickerTextOptional')}
                    </label>
                    <input
                      value={tickerText}
                      onChange={(e) => setTickerText(e.target.value)}
                      maxLength={240}
                      placeholder={t('tickerTextPlaceholder')}
                      className="w-full min-h-[40px] px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                    />
                  </div>
                </div>
              )}
            </div>

            <button type="submit" disabled={saving} className="w-full min-h-[42px] rounded-xl bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 text-white text-xs font-semibold transition-colors">
              {saving ? t('loading') : editingNoticeId ? t('updateNotice') : t('postNotice')}
            </button>
          </form>

          {/* Existing Notices List (Edit / Delete) */}
          {notices.length > 0 && (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
              <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                {t('manageNotices')} ({toLocalDigits(notices.length, lang)})
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {notices.map((n) => {
                  const isLive = Boolean(
                    n.showInTicker && n.tickerExpiresAt && new Date(n.tickerExpiresAt).getTime() > Date.now()
                  );
                  const isExpired = Boolean(
                    n.showInTicker && n.tickerExpiresAt && new Date(n.tickerExpiresAt).getTime() <= Date.now()
                  );
                  return (
                    <div key={n.id} className="py-2.5 flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                          {lang === 'bn' ? n.titleBn || n.title : n.title}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span className="text-slate-500 uppercase font-semibold">{t(n.category)}</span>
                          {isLive && (
                            <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-bold">
                              <span className="w-1.5 h-1.5 rounded-full bg-rose-600 animate-pulse" />
                              {t('tickerActive')} ({formatDate(n.tickerExpiresAt, lang)} {formatTime(n.tickerExpiresAt, lang)})
                            </span>
                          )}
                          {isExpired && (
                            <span className="text-slate-400 font-medium">{t('tickerExpired')}</span>
                          )}
                        </div>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEditNotice(n)}
                          className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300"
                          aria-label={t('edit')}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => confirmDeleteNotice(n)}
                          className="w-8 h-8 rounded-lg bg-rose-50 dark:bg-rose-950/50 flex items-center justify-center text-rose-600 dark:text-rose-400"
                          aria-label={t('delete')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Events */}
          <form onSubmit={publishEvent} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
            <h3 className="text-sm font-bold flex items-center gap-1.5"><Calendar className="w-4 h-4 text-emerald-700" />Add Event</h3>
            <input required value={eventTitle} onChange={(e) => setEventTitle(e.target.value)} placeholder="Event Title" className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input required type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input value={eventLocation} onChange={(e) => setEventLocation(e.target.value)} placeholder="Location" className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <button type="submit" disabled={saving} className="w-full min-h-[42px] rounded-xl bg-emerald-800 text-white text-xs font-semibold">Save Event</button>
            {events.length > 0 && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                {events.slice(0, 8).map((ev) => (
                  <div key={ev.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate text-slate-700 dark:text-slate-300">{ev.title} ({ev.date})</span>
                    <button type="button" onClick={() => confirmDeleteEvent(ev)} className="p-1.5 text-rose-600 shrink-0" aria-label={t('delete')}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </form>

          {/* Gallery */}
          <form onSubmit={uploadGalleryPhoto} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
            <h3 className="text-sm font-bold">Upload Gallery Photo</h3>
            <input required value={galleryTitle} onChange={(e) => setGalleryTitle(e.target.value)} placeholder="Photo Title" className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input value={galleryCategory} onChange={(e) => setGalleryCategory(e.target.value)} placeholder="Category" className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input required type="file" accept="image/*" onChange={(e) => setGalleryFile(e.target.files?.[0] ?? null)} className="text-xs w-full" />
            <button type="submit" disabled={saving} className="w-full min-h-[42px] rounded-xl bg-emerald-800 text-white text-xs font-semibold">Upload</button>
          </form>

          {/* Directory */}
          <form onSubmit={addDirectoryContact} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
            <h3 className="text-sm font-bold">Add Directory Contact</h3>
            <input required value={dirName} onChange={(e) => setDirName(e.target.value)} placeholder="Name" className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input value={dirRole} onChange={(e) => setDirRole(e.target.value)} placeholder="Role / Department" className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input required type="tel" value={dirPhone} onChange={(e) => setDirPhone(e.target.value)} placeholder="Phone Number" className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <button type="submit" disabled={saving} className="w-full min-h-[42px] rounded-xl bg-emerald-800 text-white text-xs font-semibold">Save Contact</button>
            {contacts.length > 0 && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                {contacts.slice(0, 10).map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate text-slate-700 dark:text-slate-300">{c.name} · {c.phone}</span>
                    <button type="button" onClick={() => confirmDeleteContact(c)} className="p-1.5 text-rose-600 shrink-0" aria-label={t('delete')}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </form>
        </div>
      )}

      {/* Approve Member Modal */}
      {approvingUser && (
        <div className="fixed inset-0 z-[75] bg-black/60 flex items-end sm:items-center justify-center p-4" onClick={() => setApprovingUser(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 p-5 pb-safe space-y-3 animate-sheet-up">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold truncate">{approvingUser.fullName}</h3>
              <button onClick={() => setApprovingUser(null)} aria-label={t('close')}><X className="w-4 h-4" /></button>
            </div>
            <div className="rounded-2xl border p-3 flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700">
              <div className="min-w-0 space-y-0.5">
                {approvingUser.consent?.accepted ? (
                  <>
                    <div className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{t('eConsentAcceptedBadge')}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {approvingUser.consent.acceptedAt
                        ? `${formatDate(approvingUser.consent.acceptedAt, lang)} · ${formatTime(approvingUser.consent.acceptedAt, lang)}`
                        : '—'}{' '}
                      · v{approvingUser.consent.version}
                    </div>
                  </>
                ) : (
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {t('consentNotRecorded')}
                  </div>
                )}
              </div>
              {approvingUser.consent?.accepted && (
                <button
                  type="button"
                  onClick={() => setViewingConsentUser(approvingUser)}
                  className="shrink-0 min-h-[32px] px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 text-[11px] font-semibold"
                >
                  {t('viewDeclaration')}
                </button>
              )}
            </div>
            <input value={designation} onChange={(e) => setDesignation(e.target.value)} placeholder="Designation (EN)" className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input value={designationBn} onChange={(e) => setDesignationBn(e.target.value)} placeholder="Designation (BN)" className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <select value={assignRole} onChange={(e) => setAssignRole(e.target.value as UserRole)} className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm">
              <option value="member">General Member</option>
              <option value="committee">Committee</option>
              <option value="manager">Manager</option>
              <option value="admin">Admin</option>
            </select>
            <button disabled={saving} onClick={() => void handleApproveMember()} className="w-full min-h-[46px] rounded-2xl bg-emerald-800 text-white text-sm font-semibold disabled:opacity-50">
              {saving ? t('loading') : t('approveAndJoinGroup')}
            </button>
          </div>
        </div>
      )}

      {/* Cash Installment Modal */}
      {cashUser && (
        <div className="fixed inset-0 z-[75] bg-black/60 flex items-end sm:items-center justify-center p-4" onClick={() => setCashUser(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 p-5 pb-safe space-y-3 animate-sheet-up">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{t('recordCashPayment')}</h3>
              <button onClick={() => setCashUser(null)} aria-label={t('close')}><X className="w-4 h-4" /></button>
            </div>
            <p className="text-xs text-slate-500">{cashUser.fullName} ({cashUser.memberId})</p>
            <div className="grid grid-cols-2 gap-2">
              <select value={cashMonth} onChange={(e) => setCashMonth(Number(e.target.value))} className="min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm">
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <option key={m} value={m}>{getMonthName(m, lang)}</option>
                ))}
              </select>
              <input type="number" value={cashYear} onChange={(e) => setCashYear(Number(e.target.value))} className="min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            </div>
            <input
              type="number"
              min="1"
              value={cashAmount}
              onChange={(e) => setCashAmount(e.target.value)}
              placeholder={t('customAmountPerMonth')}
              className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm tabular-nums"
            />
            <button disabled={saving} onClick={() => void handleRecordCash()} className="w-full min-h-[46px] rounded-2xl bg-emerald-800 text-white text-sm font-semibold disabled:opacity-50">
              {saving ? t('loading') : t('confirm')}
            </button>
          </div>
        </div>
      )}

      {/* Reject Payment Modal */}
      {rejectingPayment && (
        <div className="fixed inset-0 z-[75] bg-black/60 flex items-end sm:items-center justify-center p-4" onClick={() => setRejectingPayment(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 p-5 pb-safe space-y-3 animate-sheet-up">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{t('reject')}</h3>
              <button onClick={() => setRejectingPayment(null)} aria-label={t('close')}><X className="w-4 h-4" /></button>
            </div>
            <input
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              placeholder={t('rejectionReason')}
              className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
            />
            <button
              disabled={saving || !rejectionReason.trim()}
              onClick={() => void handleRejectPayment()}
              className="w-full min-h-[46px] rounded-2xl bg-rose-700 disabled:opacity-50 text-white text-sm font-semibold"
            >
              {saving ? t('loading') : t('confirm')}
            </button>
          </div>
        </div>
      )}

      {/* Approve Loan & Assign Physical Manager Modal */}
      {approvingLoan && (
        <div className="fixed inset-0 z-[75] bg-black/60 flex items-end sm:items-center justify-center p-4" onClick={() => setApprovingLoan(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 p-5 pb-safe space-y-3 animate-sheet-up">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{lang === 'bn' ? 'ঋণ অনুমোদন করুন' : 'Approve Loan'}</h3>
              <button onClick={() => setApprovingLoan(null)} aria-label={t('close')}><X className="w-4 h-4" /></button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {approvingLoan.memberName} · {formatCurrency(approvingLoan.amount, currency, lang)} ({toLocalDigits(approvingLoan.durationMonths, lang)}m)
            </p>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {lang === 'bn' ? 'দায়িত্বপ্রাপ্ত ম্যানেজার / কোষাধ্যক্ষ' : 'Assign Physical Manager / Treasurer'}
              </label>
              <select
                value={loanManagerUid}
                onChange={(e) => setLoanManagerUid(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
              >
                {activeUsers.map((u) => (
                  <option key={u.uid} value={u.uid}>
                    {u.fullName} ({u.designation || u.role})
                  </option>
                ))}
              </select>
            </div>
            <button
              disabled={saving}
              onClick={() => void handleApproveLoanRequest()}
              className="w-full min-h-[46px] rounded-2xl bg-emerald-800 disabled:opacity-50 text-white text-sm font-semibold"
            >
              {saving ? t('loading') : lang === 'bn' ? 'অনুমোদন নিশ্চিত করুন' : 'Approve & Assign'}
            </button>
          </div>
        </div>
      )}

      {/* Confirm Loan Disbursement Modal */}
      {disbursingLoan && (
        <div className="fixed inset-0 z-[75] bg-black/60 flex items-end sm:items-center justify-center p-4" onClick={() => setDisbursingLoan(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 p-5 pb-safe space-y-3 animate-sheet-up">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{lang === 'bn' ? 'ঋণ বিতরণ নিশ্চিত করুন' : 'Confirm Disbursement'}</h3>
              <button onClick={() => setDisbursingLoan(null)} aria-label={t('close')}><X className="w-4 h-4" /></button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {disbursingLoan.memberName} · {formatCurrency(disbursingLoan.amount, currency, lang)} via {disbursingLoan.payoutMethod.toUpperCase()} ({disbursingLoan.accountNumber})
            </p>
            <input
              value={disburseTrxId}
              onChange={(e) => setDisburseTrxId(e.target.value)}
              placeholder={lang === 'bn' ? 'TrxID / রেফারেন্স নম্বর' : 'Payout TrxID / Reference'}
              className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono-data"
            />
            <input
              value={disburseNote}
              onChange={(e) => setDisburseNote(e.target.value)}
              placeholder={lang === 'bn' ? 'মন্তব্য (ঐচ্ছিক)' : 'Note (optional)'}
              className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
            />
            <button
              disabled={saving}
              onClick={() => void handleConfirmDisbursement()}
              className="w-full min-h-[46px] rounded-2xl bg-sky-700 disabled:opacity-50 text-white text-sm font-semibold"
            >
              {saving ? t('loading') : lang === 'bn' ? 'বিতরণ ও কিস্তি তৈরি করুন' : 'Confirm Disbursement'}
            </button>
          </div>
        </div>
      )}

      {/* Reject Loan Modal */}
      {rejectingLoan && (
        <div className="fixed inset-0 z-[75] bg-black/60 flex items-end sm:items-center justify-center p-4" onClick={() => setRejectingLoan(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 p-5 pb-safe space-y-3 animate-sheet-up">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{lang === 'bn' ? 'ঋণ প্রত্যাখ্যান' : 'Reject Loan'}</h3>
              <button onClick={() => setRejectingLoan(null)} aria-label={t('close')}><X className="w-4 h-4" /></button>
            </div>
            <input
              value={loanRejectReason}
              onChange={(e) => setLoanRejectReason(e.target.value)}
              placeholder={t('rejectionReason')}
              className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
            />
            <button
              disabled={saving || !loanRejectReason.trim()}
              onClick={() => void handleRejectLoanRequest()}
              className="w-full min-h-[46px] rounded-2xl bg-rose-700 disabled:opacity-50 text-white text-sm font-semibold"
            >
              {saving ? t('loading') : t('confirm')}
            </button>
          </div>
        </div>
      )}

      <EConsentProofModal
        open={Boolean(viewingConsentUser)}
        consent={viewingConsentUser?.consent}
        fallbackName={viewingConsentUser?.fullName}
        fallbackPhone={viewingConsentUser?.mobile}
        title={t('eConsentTitle')}
        onClose={() => setViewingConsentUser(null)}
      />

      <ConfirmDialog
        open={Boolean(confirmState)}
        message={confirmState?.message || ''}
        confirmLabel={confirmState?.confirmLabel}
        destructive={confirmState?.destructive}
        loading={confirmBusy}
        onConfirm={() => void runConfirm()}
        onCancel={() => setConfirmState(null)}
      />

      {/* Admin Waive Overdue Penalty Modal */}
      {waivingLoan && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[80] bg-black/60 flex items-end sm:items-center justify-center p-4"
          onClick={() => !waiveBusy && setWaivingLoan(null)}
        >
          <form
            onSubmit={handleConfirmWaivePenalty}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 p-5 pb-safe space-y-3 animate-sheet-up"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{lang === 'bn' ? 'বিলম্ব জরিমানা মওকুফ করুন' : 'Waive Overdue Loan Penalty'}</h3>
              <button type="button" onClick={() => setWaivingLoan(null)} aria-label={t('close')}><X className="w-4 h-4" /></button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {waivingLoan.memberName} · {lang === 'bn' ? 'বাকি:' : 'Due:'} {formatCurrency(waivingLoan.remainingBalance || 0, currency, lang)}
            </p>
            <input
              required
              value={waiveReason}
              onChange={(e) => setWaiveReason(e.target.value)}
              placeholder={lang === 'bn' ? 'মওকুফের কারণ লিখুন...' : 'Reason for waiving penalty...'}
              className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
            />
            <button
              type="submit"
              disabled={waiveBusy || !waiveReason.trim()}
              className="w-full min-h-[46px] rounded-2xl bg-emerald-800 disabled:opacity-50 text-white text-sm font-semibold"
            >
              {waiveBusy ? t('loading') : lang === 'bn' ? 'মওকুফ নিশ্চিত করুন' : 'Confirm Waiver'}
            </button>
          </form>
        </div>
      )}

      <ManualDepositSheet
        isOpen={showManualDeposit}
        onClose={() => setShowManualDeposit(false)}
      />

      <ManualLoanRepaymentSheet
        installment={manualRepayInst}
        isOpen={Boolean(manualRepayInst)}
        onClose={() => setManualRepayInst(null)}
      />
    </div>
  );
}
