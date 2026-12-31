import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CreditCard,
  Download,
  HandCoins,
  Loader2,
  X,
  XCircle,
} from 'lucide-react';
import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import { EmptyState } from '../components/EmptyState';
import { MembersOnlyGate } from '../components/MembersOnlyGate';
import { CardSkeleton } from '../components/Skeletons';
import { ManualLoanRepaymentSheet } from '../components/ManualLoanRepaymentSheet';
import { approveLoanRepayment, disburseLoanWithSchedule, waiveLoanPenalty } from '../services/adminActions';
import { downloadPublicLoansSummaryPdf } from '../services/pdfService';
import { sendPushNotification } from '../services/pushService';
import type {
  AppRoute,
  InstallmentRecord,
  LedgerEntry,
  LoanInstallment,
  LoanPayoutMethod,
  LoanRequest,
} from '../types';
import { formatCurrency, formatDate, toLocalDigits } from '../utils/format';
import { formatFriendlyError } from '../utils/firestoreErrors';
import {
  buildLoanInstallmentSchedule,
  formatBillingMonth,
  getLoanStatusMeta,
  isLoanInstallmentOverdue,
} from '../utils/loanUtils';
import {
  calculateLoanDueAndPenalty,
  calculateLoanLimits,
  getLoanEligibility,
} from '../utils/policyUtils';

const PAYOUT_METHODS: { id: LoanPayoutMethod; en: string; bn: string }[] = [
  { id: 'bkash', en: 'bKash', bn: 'বিকাশ' },
  { id: 'nagad', en: 'Nagad', bn: 'নগদ' },
  { id: 'rocket', en: 'Rocket', bn: 'রকেট' },
  { id: 'bank', en: 'Bank', bn: 'ব্যাংক' },
  { id: 'cash', en: 'Cash', bn: 'নগদ' },
];

type LoanFilter = 'all' | 'mine' | 'pending' | 'active' | 'cleared';

export function LoansPage({ navigate }: { navigate: (r: AppRoute) => void }) {
  const { firebaseUser, profile, isAdmin, isFinanceOfficer, isActiveMember, orgSettings, policySettings } = useAuth();
  const { lang, t } = useLanguage();
  const { showToast } = useToast();
  const currency = orgSettings?.currency || '৳';

  const [loans, setLoans] = useState<LoanRequest[]>([]);
  const [installments, setInstallments] = useState<LoanInstallment[]>([]);
  const [orgTotalDeposits, setOrgTotalDeposits] = useState(0);
  const [myTotalDeposits, setMyTotalDeposits] = useState(0);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<LoanFilter>('all');
  const [expandedLoans, setExpandedLoans] = useState<Record<string, boolean>>({});
  const [generatingPdf, setGeneratingPdf] = useState(false);

  // Loan request form state
  const [showRequestForm, setShowRequestForm] = useState(false);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [payoutMethod, setPayoutMethod] = useState<LoanPayoutMethod>('bkash');
  const [accountNumber, setAccountNumber] = useState('');
  const [durationMonths, setDurationMonths] = useState<1 | 3 | 6>(3);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // Borrower online TrxID repayment modal state
  const [payingInst, setPayingInst] = useState<LoanInstallment | null>(null);
  const [repayMethod, setRepayMethod] = useState<LoanPayoutMethod>('bkash');
  const [repaySender, setRepaySender] = useState('');
  const [repayTrxId, setRepayTrxId] = useState('');
  const [repayNote, setRepayNote] = useState('');
  const [repayError, setRepayError] = useState('');
  const [repayBusy, setRepayBusy] = useState(false);

  // Officer (Admin / Manager) inline controls
  const [approvingLoan, setApprovingLoan] = useState<LoanRequest | null>(null);
  const [approveTrxId, setApproveTrxId] = useState('');
  const [approveNote, setApproveNote] = useState('');
  const [approveBusy, setApproveBusy] = useState(false);

  const [rejectingLoan, setRejectingLoan] = useState<LoanRequest | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectBusy, setRejectBusy] = useState(false);

  const [manualRepayInst, setManualRepayInst] = useState<LoanInstallment | null>(null);
  const [verifyingInstId, setVerifyingInstId] = useState<string | null>(null);

  // Admin waive overdue penalty modal state
  const [waivingLoan, setWaivingLoan] = useState<LoanRequest | null>(null);
  const [waiveReason, setWaiveReason] = useState('');
  const [waiveBusy, setWaiveBusy] = useState(false);

  // Public Interest-Free Loan Transparency: all verified active members can read all loans & schedules
  useEffect(() => {
    if (!db || !firebaseUser?.uid || !isActiveMember) {
      setLoans([]);
      setInstallments([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const firestore = db;
    let settled = 0;
    const done = () => {
      settled += 1;
      if (settled >= 2) setLoading(false);
    };

    const unsubLoans = onSnapshot(
      query(collection(firestore, 'loan_requests'), limit(200)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LoanRequest, 'id'>) }));
        list.sort((a, b) => {
          const ta = (a.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
          const tb = (b.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
          return tb - ta;
        });
        setLoans(list);
        done();
      },
      () => {
        setLoans([]);
        done();
      }
    );

    const unsubInst = onSnapshot(
      query(collection(firestore, 'loan_installments'), limit(500)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LoanInstallment, 'id'>) }));
        list.sort((a, b) => a.dueMonth.localeCompare(b.dueMonth) || a.installmentNumber - b.installmentNumber);
        setInstallments(list);
        done();
      },
      () => {
        setInstallments([]);
        done();
      }
    );

    const unsubLedger = onSnapshot(
      query(collection(firestore, 'ledger_entries'), limit(400)),
      (snap) => {
        let collected = 0;
        snap.docs.forEach((d) => {
          const e = d.data() as LedgerEntry;
          if (e.type === 'income' && e.category !== 'Loan Repayment') {
            collected += Number(e.amount || 0);
          }
        });
        setOrgTotalDeposits(collected);
      },
      () => setOrgTotalDeposits(0)
    );

    const unsubMyDeposits = onSnapshot(
      query(
        collection(firestore, 'installments'),
        where('uid', '==', firebaseUser.uid),
        where('status', '==', 'paid'),
        limit(300)
      ),
      (snap) => {
        let mine = 0;
        snap.docs.forEach((d) => {
          const rec = d.data() as InstallmentRecord;
          mine += Number(rec.baseAmount ?? rec.amount ?? 0);
        });
        setMyTotalDeposits(mine);
      },
      () => setMyTotalDeposits(0)
    );

    return () => {
      unsubLoans();
      unsubInst();
      unsubLedger();
      unsubMyDeposits();
    };
  }, [firebaseUser?.uid, isActiveMember]);

  const numericAmount = Number(amount);
  const schedulePreview = useMemo(() => {
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) return [];
    return buildLoanInstallmentSchedule(numericAmount, durationMonths);
  }, [numericAmount, durationMonths]);

  const summary = useMemo(() => {
    const activeLoans = loans.filter((l) => l.status === 'disbursed');
    const clearedLoans = loans.filter((l) => l.status === 'completed');
    const pendingLoans = loans.filter((l) => l.status === 'pending' || l.status === 'approved_awaiting_disbursement');
    const totalActiveDue = activeLoans.reduce((s, l) => s + Number(l.remainingBalance || 0), 0);
    const totalDisbursed = loans
      .filter((l) => l.status === 'disbursed' || l.status === 'completed')
      .reduce((s, l) => s + Number(l.amount || 0), 0);
    const totalRepaid = loans
      .filter((l) => l.status === 'disbursed' || l.status === 'completed')
      .reduce((s, l) => s + Number(l.paidAmount || 0), 0);
    return {
      activeCount: activeLoans.length,
      clearedCount: clearedLoans.length,
      pendingCount: pendingLoans.length,
      totalActiveDue,
      totalDisbursed,
      totalRepaid,
    };
  }, [loans]);

  const eligibility = useMemo(
    () =>
      getLoanEligibility(
        profile?.joinedAt || profile?.joiningDate || profile?.createdAt,
        policySettings
      ),
    [profile?.joinedAt, profile?.joiningDate, profile?.createdAt, policySettings]
  );

  const limits = useMemo(
    () =>
      calculateLoanLimits({
        memberDeposits: myTotalDeposits,
        orgTotalDeposits,
        activeUnpaidLoans: summary.totalActiveDue,
        policy: policySettings,
      }),
    [myTotalDeposits, orgTotalDeposits, summary.totalActiveDue, policySettings]
  );

  const filteredLoans = useMemo(() => {
    if (filter === 'mine') return loans.filter((l) => l.memberUid === firebaseUser?.uid);
    if (filter === 'pending') return loans.filter((l) => l.status === 'pending' || l.status === 'approved_awaiting_disbursement');
    if (filter === 'active') return loans.filter((l) => l.status === 'disbursed');
    if (filter === 'cleared') return loans.filter((l) => l.status === 'completed');
    return loans;
  }, [loans, filter, firebaseUser?.uid]);

  const installmentsByLoan = useMemo(() => {
    const map: Record<string, LoanInstallment[]> = {};
    for (const inst of installments) {
      if (!map[inst.loanId]) map[inst.loanId] = [];
      map[inst.loanId].push(inst);
    }
    return map;
  }, [installments]);

  if (!firebaseUser || !isActiveMember) {
    return (
      <MembersOnlyGate
        navigate={navigate}
        title={lang === 'bn' ? 'টাকা ধার / ঋণ (০% সুদ)' : 'Loans / Dhar (0% Interest)'}
        showBack
      />
    );
  }

  const toggleExpand = (loanId: string) => {
    setExpandedLoans((prev) => ({ ...prev, [loanId]: !prev[loanId] }));
  };

  const handleDownloadPdf = async () => {
    if (generatingPdf) return;
    setGeneratingPdf(true);
    try {
      const res = await downloadPublicLoansSummaryPdf({
        org: orgSettings,
        policy: policySettings,
        loans: loans.map((l) => {
          const dueInfo = calculateLoanDueAndPenalty(l, policySettings);
          return {
            id: l.id || 'LOAN',
            memberName: l.memberName,
            memberId: l.memberId || '—',
            amount: Number(l.amount || 0),
            reason: l.reason || '',
            durationMonths: l.durationMonths,
            paidAmount: Number(l.paidAmount || 0),
            remainingBalance: Number(l.remainingBalance || 0),
            status: l.status,
            dueDate: dueInfo.dueDateStr || l.dueDate || undefined,
            overduePenalty: dueInfo.penaltyAmount,
            penaltyWaived: dueInfo.penaltyWaived,
          };
        }),
        installments: installments.map((inst) => ({
          loanId: inst.loanId,
          memberName: inst.memberName,
          installmentNumber: inst.installmentNumber,
          totalInstallments: inst.totalInstallments,
          dueMonth: inst.dueMonth,
          amount: Number(inst.amount || 0),
          status: inst.status,
          repaymentMethod: inst.repaymentMethod || null,
        })),
        lang,
      });
      showToast(
        lang === 'bn' ? `PDF সংরক্ষিত হয়েছে: ${res.filename}` : `PDF saved: ${res.filename}`,
        'success'
      );
    } catch {
      showToast(lang === 'bn' ? 'PDF তৈরি করা যায়নি।' : 'Could not generate Loan PDF.', 'error');
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handleSubmitLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !firebaseUser?.uid || !profile) return;
    setFormError('');

    if (!eligibility.eligible) {
      setFormError(
        lang === 'bn'
          ? `ঋণের জন্য ন্যূনতম ${policySettings.loanMinMonths} মাস (${eligibility.daysRequired} দিন) সদস্যপদ থাকতে হবে। বাকি ${eligibility.daysRemaining} দিন।`
          : `You must be a member for ${policySettings.loanMinMonths} months (${eligibility.daysRequired} days) to apply. ${eligibility.daysRemaining} days remaining.`
      );
      return;
    }

    if (!Number.isFinite(numericAmount) || numericAmount < 100 || numericAmount > 500000) {
      setFormError(
        lang === 'bn'
          ? 'ঋণের পরিমাণ ১০০ থেকে ৫,০০,০০০ টাকার মধ্যে হতে হবে।'
          : 'Loan amount must be between 100 and 500,000.'
      );
      return;
    }

    if (numericAmount > limits.allowedAmount) {
      const capMsg =
        limits.cappedBy === 'org_pool'
          ? lang === 'bn'
            ? `সংগঠনের মোট তহবিলের ${policySettings.loanOrgPoolLimitPercent}% ঋণ সীমা পূর্ণ। বর্তমানে সর্বোচ্চ ${formatCurrency(limits.allowedAmount, currency, lang)} আবেদন করা যাবে।`
            : `Organization ${policySettings.loanOrgPoolLimitPercent}% pool limit reached. Max available: ${formatCurrency(limits.allowedAmount, currency, lang)}.`
          : lang === 'bn'
            ? `আপনার ব্যক্তিগত জমার ${policySettings.loanPersonalLimitPercent}% সীমা অনুযায়ী সর্বোচ্চ ${formatCurrency(limits.allowedAmount, currency, lang)} আবেদন করা যাবে।`
            : `Your ${policySettings.loanPersonalLimitPercent}% personal deposit cap allows up to ${formatCurrency(limits.allowedAmount, currency, lang)}.`;
      setFormError(capMsg);
      return;
    }
    if (!reason.trim()) {
      setFormError(
        lang === 'bn' ? 'কেন টাকা দরকার তা সংক্ষেপে লিখুন।' : 'Please enter the reason for your loan.'
      );
      return;
    }
    if (payoutMethod !== 'cash' && accountNumber.trim().length < 6) {
      setFormError(
        lang === 'bn'
          ? 'সঠিক অ্যাকাউন্ট / মোবাইল নম্বর লিখুন।'
          : 'Please enter a valid account number.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const cleanAmt = Math.round(numericAmount);
      await addDoc(collection(db, 'loan_requests'), {
        memberUid: firebaseUser.uid,
        memberId: profile.memberId ?? null,
        memberName: profile.fullName,
        amount: cleanAmt,
        interestRate: 0,
        reason: reason.trim().slice(0, 800),
        payoutMethod,
        accountNumber: payoutMethod === 'cash' ? (accountNumber.trim() || 'In-person Cash') : accountNumber.trim(),
        durationMonths,
        status: 'pending',
        paidAmount: 0,
        remainingBalance: cleanAmt,
        totalInstallments: durationMonths,
        paidInstallments: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      sendPushNotification({
        title: 'New Interest-Free Loan Request',
        body: `${profile.fullName} requested ৳${cleanAmt} (${durationMonths}m · 0% Interest)`,
        targetAdmins: true,
        urlTab: 'loans',
      });
      showToast(
        lang === 'bn'
          ? 'ঋণের আবেদন সফলভাবে জমা হয়েছে।'
          : 'Interest-free loan request submitted.',
        'success'
      );
      setShowRequestForm(false);
      setAmount('');
      setReason('');
      setAccountNumber('');
      setDurationMonths(3);
    } catch (err) {
      const msg = formatFriendlyError(err, lang);
      setFormError(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitRepayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !payingInst?.id) return;
    setRepayError('');

    if (repayMethod !== 'cash' && !repayTrxId.trim()) {
      setRepayError(
        lang === 'bn'
          ? 'ট্রানজেকশন আইডি (TrxID) আবশ্যক।'
          : 'Transaction ID (TrxID) is required.'
      );
      return;
    }

    setRepayBusy(true);
    try {
      await updateDoc(doc(db, 'loan_installments', payingInst.id), {
        status: 'pending_verification',
        repaymentMethod: repayMethod,
        repaymentTrxId: repayTrxId.trim() || (repayMethod === 'cash' ? 'CASH' : ''),
        repaymentSenderNumber: repaySender.trim() || null,
        repaymentNote: repayNote.trim() || null,
        repaymentSubmittedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      sendPushNotification({
        title: 'Loan Repayment Submitted',
        body: `${payingInst.memberName} submitted ৳${payingInst.amount} (#${payingInst.installmentNumber}) for verification.`,
        targetAdmins: true,
        urlTab: 'loans',
      });
      showToast(
        lang === 'bn'
          ? 'কিস্তির তথ্য জমা হয়েছে। অ্যাডমিন/ম্যানেজার যাচাই করে অনুমোদন করবেন।'
          : 'Repayment submitted for verification.',
        'success'
      );
      setPayingInst(null);
      setRepaySender('');
      setRepayTrxId('');
      setRepayNote('');
    } catch (err) {
      const msg = formatFriendlyError(err, lang);
      setRepayError(msg);
      showToast(msg, 'error');
    } finally {
      setRepayBusy(false);
    }
  };

  const handleOfficerApproveDisburse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approvingLoan || !firebaseUser) return;
    setApproveBusy(true);
    try {
      await disburseLoanWithSchedule({
        loan: approvingLoan,
        adminUid: firebaseUser.uid,
        actorName: profile?.fullName || (isAdmin ? 'Admin' : 'Manager'),
        trxId: approveTrxId.trim() || undefined,
        note: approveNote.trim() || undefined,
        repayDays: policySettings.loanRepayDays,
      });
      showToast(
        lang === 'bn'
          ? 'ঋণ অনুমোদিত ও বিতরণ সম্পন্ন হয়েছে! কিস্তি তৈরি হয়েছে।'
          : 'Loan approved & disbursed! Installments created.',
        'success'
      );
      setApprovingLoan(null);
      setApproveTrxId('');
      setApproveNote('');
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setApproveBusy(false);
    }
  };

  const handleOfficerReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !rejectingLoan?.id) return;
    setRejectBusy(true);
    try {
      await updateDoc(doc(db, 'loan_requests', rejectingLoan.id), {
        status: 'rejected',
        rejectionReason: rejectReason.trim() || 'Not approved',
        updatedAt: serverTimestamp(),
      });
      sendPushNotification({
        title: 'Loan Request Rejected',
        body: `Your loan request for ৳${rejectingLoan.amount} was rejected.`,
        targetUids: [rejectingLoan.memberUid],
        urlTab: 'loans',
      });
      showToast(lang === 'bn' ? 'আবেদন প্রত্যাখ্যান করা হয়েছে।' : 'Loan request rejected.', 'info');
      setRejectingLoan(null);
      setRejectReason('');
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setRejectBusy(false);
    }
  };

  const handleQuickVerifyRepayment = async (inst: LoanInstallment) => {
    if (!firebaseUser || !inst.id) return;
    setVerifyingInstId(inst.id);
    try {
      const res = await approveLoanRepayment({
        installment: inst,
        adminUid: firebaseUser.uid,
        actorName: profile?.fullName || (isAdmin ? 'Admin' : 'Manager'),
      });
      showToast(
        res.loanCompleted
          ? lang === 'bn' ? 'ঋণ সম্পূর্ণ পরিশোধিত (Cleared)!' : 'Loan fully cleared!'
          : lang === 'bn' ? 'কিস্তি অনুমোদিত হয়েছে।' : 'Repayment approved.',
        'success'
      );
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setVerifyingInstId(null);
    }
  };

  const handleConfirmWaivePenalty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!waivingLoan?.id || !firebaseUser || !isAdmin) return;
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

  const maskAccountNumber = (raw: string, method: LoanPayoutMethod) => {
    if (method === 'cash') return 'In-person Cash';
    if (!raw || raw.length <= 4) return '••••';
    return `${raw.slice(0, 3)}••••${raw.slice(-2)}`;
  };

  return (
    <div className="pb-10 animate-fade-up">
      {/* Sticky Safe Header */}
      <div className="sticky-safe-header bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800/70 px-4 pb-3 flex items-center justify-between gap-2">
        <button
          onClick={() => navigate('home')}
          className="min-h-[38px] px-2 -ml-2 flex items-center gap-1 text-sm text-slate-600 dark:text-slate-300"
        >
          <ArrowLeft className="w-4 h-4" />
          {t('back')}
        </button>
        <h1 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 truncate">
          <HandCoins className="w-4 h-4 text-emerald-700 dark:text-amber-400 shrink-0" />
          <span className="truncate">{lang === 'bn' ? 'ধার / ঋণ (০% সুদ)' : 'Loans (0% Interest)'}</span>
        </h1>
        <button
          onClick={() => {
            setFormError('');
            setShowRequestForm(true);
          }}
          className="min-h-[36px] px-3 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold press-spring shrink-0"
        >
          + {lang === 'bn' ? 'আবেদন' : 'Apply'}
        </button>
      </div>

      <div className="p-4 space-y-4">
        {/* Public 0% Interest Transparency Banner */}
        <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 px-3.5 py-2.5 flex items-center justify-between gap-2">
          <div className="text-[11px] text-emerald-900 dark:text-emerald-200 leading-snug">
            <strong className="font-extrabold">
              {lang === 'bn' ? '০% সুদ / বিনা সুদে ধার:' : '0% Interest (Dhar):'}
            </strong>{' '}
            {lang === 'bn'
              ? 'স্বচ্ছতার জন্য সকল সদস্যের ঋণ ও পরিশোধের তথ্য সবার কাছে উন্মুক্ত।'
              : 'All loan requests, dues, and repayments are openly visible to verified members.'}
          </div>
          <button
            type="button"
            onClick={() => void handleDownloadPdf()}
            disabled={generatingPdf}
            className="min-h-[34px] px-2.5 rounded-xl bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold inline-flex items-center gap-1 shrink-0 press-spring"
          >
            {generatingPdf ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
            PDF
          </button>
        </div>

        {/* Public Loan KPI Grid */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-2xl bg-emerald-royal-gradient text-white p-3.5 space-y-0.5 shadow-sm">
            <div className="text-[10px] text-emerald-100/85">
              {lang === 'bn' ? 'বর্তমান মোট বাকি' : 'Total Active Due'}
            </div>
            <div className="text-lg font-extrabold tabular-nums">
              {formatCurrency(summary.totalActiveDue, currency, lang)}
            </div>
            <div className="text-[10px] text-amber-200">
              {toLocalDigits(summary.activeCount, lang)} {lang === 'bn' ? 'টি চলমান' : 'active'}
            </div>
          </div>
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-0.5">
            <div className="text-[10px] text-slate-500 dark:text-slate-400">
              {lang === 'bn' ? 'মোট ধার দেওয়া' : 'Total Disbursed'}
            </div>
            <div className="text-lg font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
              {formatCurrency(summary.totalDisbursed, currency, lang)}
            </div>
            <div className="text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold">
              {lang === 'bn' ? 'পরিশোধিত:' : 'Repaid:'} {formatCurrency(summary.totalRepaid, currency, lang)}
            </div>
          </div>
        </div>

        {/* Filter Pills */}
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {(
            [
              { id: 'all', en: `All (${loans.length})`, bn: `সব (${toLocalDigits(loans.length, 'bn')})` },
              { id: 'mine', en: 'My Loans', bn: 'আমার ঋণ' },
              { id: 'pending', en: `Pending (${summary.pendingCount})`, bn: `অপেক্ষমাণ (${toLocalDigits(summary.pendingCount, 'bn')})` },
              { id: 'active', en: `Active Due (${summary.activeCount})`, bn: `বাকি আছে (${toLocalDigits(summary.activeCount, 'bn')})` },
              { id: 'cleared', en: `Cleared (${summary.clearedCount})`, bn: `পরিশোধিত (${toLocalDigits(summary.clearedCount, 'bn')})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setFilter(tab.id)}
              className={`min-h-[34px] px-3 rounded-xl text-[11px] font-bold shrink-0 border transition-colors ${
                filter === tab.id
                  ? 'bg-emerald-800 border-emerald-800 text-white'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {lang === 'bn' ? tab.bn : tab.en}
            </button>
          ))}
        </div>

        {/* Public Loans List */}
        {loading ? (
          <CardSkeleton rows={3} />
        ) : filteredLoans.length === 0 ? (
          <EmptyState
            icon={HandCoins}
            title={lang === 'bn' ? 'কোনো ঋণের রেকর্ড নেই' : 'No loans found'}
            description={
              lang === 'bn'
                ? 'জরুরি প্রয়োজনে ০% সুদে ১, ৩ বা ৬ মাসের কিস্তিতে ধারের জন্য আবেদন করুন।'
                : 'Apply for a 0% interest loan with 1, 3, or 6 monthly installments.'
            }
          />
        ) : (
          <div className="space-y-3.5">
            {filteredLoans.map((loan) => {
              const statusMeta = getLoanStatusMeta(loan.status, lang);
              const loanInsts = loan.id ? installmentsByLoan[loan.id] || [] : [];
              const isMine = loan.memberUid === firebaseUser.uid;
              const canSeeAccount = isMine || isFinanceOfficer;
              const isExpanded = loan.id ? Boolean(expandedLoans[loan.id]) : false;
              const progressPct =
                loan.amount > 0
                  ? Math.min(100, Math.round((Number(loan.paidAmount || 0) / loan.amount) * 100))
                  : 0;
              const dueInfo = calculateLoanDueAndPenalty(loan, policySettings);

              return (
                <div
                  key={loan.id}
                  className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3 shadow-xs"
                >
                  {/* Borrower Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                          {loan.memberName}
                        </span>
                        {loan.memberId && (
                          <span className="text-[10px] font-mono-data text-slate-500 dark:text-slate-400">
                            ({loan.memberId})
                          </span>
                        )}
                        {isMine && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-[9px] font-bold">
                            {lang === 'bn' ? 'আমি' : 'You'}
                          </span>
                        )}
                      </div>
                      <div className="text-xl font-extrabold text-emerald-900 dark:text-amber-300 tabular-nums mt-0.5">
                        {formatCurrency(loan.amount, currency, lang)}
                        <span className="ml-2 text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                          {lang === 'bn' ? '০% সুদ' : '0% Interest'}
                        </span>
                      </div>
                    </div>
                    <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold border shrink-0 ${statusMeta.cls}`}>
                      {statusMeta.label}
                    </span>
                  </div>

                  {/* Reason */}
                  <p className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 rounded-xl px-3 py-2 leading-relaxed">
                    <span className="font-semibold text-slate-500 dark:text-slate-400 mr-1">
                      {lang === 'bn' ? 'কারণ:' : 'Purpose:'}
                    </span>
                    {loan.reason}
                  </p>

                  {/* Meta */}
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>
                      {toLocalDigits(loan.durationMonths, lang)}{' '}
                      {lang === 'bn' ? 'মাসের কিস্তি' : loan.durationMonths === 1 ? 'Month' : 'Months'}
                    </span>
                    <span>
                      · {loan.payoutMethod.toUpperCase()} ({canSeeAccount ? loan.accountNumber : maskAccountNumber(loan.accountNumber, loan.payoutMethod)})
                    </span>
                    <span>· {formatDate(loan.createdAt, lang)}</span>
                    {loan.approvedByName && (
                      <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                        · {lang === 'bn' ? 'অনুমোদন:' : 'Approved by:'} {loan.approvedByName}
                      </span>
                    )}
                  </div>

                  {loan.status === 'rejected' && loan.rejectionReason && (
                    <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                      {lang === 'bn' ? 'প্রত্যাখ্যানের কারণ:' : 'Reason:'} {loan.rejectionReason}
                    </div>
                  )}

                  {/* Officer Approve / Reject Actions for Pending Requests */}
                  {isFinanceOfficer && (loan.status === 'pending' || loan.status === 'approved_awaiting_disbursement') && (
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setApprovingLoan(loan);
                          setApproveTrxId('');
                          setApproveNote('');
                        }}
                        className="flex-1 min-h-[40px] rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-bold flex items-center justify-center gap-1.5 press-spring"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-amber-300" />
                        {lang === 'bn' ? 'অনুমোদন ও বিতরণ' : 'Approve & Disburse'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRejectingLoan(loan);
                          setRejectReason('');
                        }}
                        className="min-h-[40px] px-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center justify-center gap-1"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        {lang === 'bn' ? 'বাতিল' : 'Reject'}
                      </button>
                    </div>
                  )}

                  {/* Paid vs Remaining Due Progress */}
                  {(loan.status === 'disbursed' || loan.status === 'completed') && (
                    <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex justify-between text-[11px] font-bold tabular-nums">
                        <span className="text-emerald-700 dark:text-emerald-400">
                          {lang === 'bn' ? 'পরিশোধিত:' : 'Paid:'}{' '}
                          {formatCurrency(loan.paidAmount || 0, currency, lang)}
                        </span>
                        <span className={loan.remainingBalance > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}>
                          {lang === 'bn' ? 'বাকি:' : 'Due:'}{' '}
                          {formatCurrency(loan.remainingBalance || 0, currency, lang)}
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-emerald-700 to-amber-400 transition-all duration-300"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>

                      {/* Rule 6: 45-Day Due Date Countdown & 10% Overdue Penalty */}
                      {loan.status === 'disbursed' && dueInfo.dueDateStr && (
                        <div
                          className={`rounded-xl px-3 py-2 border text-[11px] flex flex-wrap items-center justify-between gap-2 ${
                            dueInfo.isOverdue
                              ? dueInfo.penaltyWaived
                                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                              : 'bg-emerald-50/70 dark:bg-emerald-950/35 border-emerald-200/80 dark:border-emerald-800/60 text-emerald-900 dark:text-emerald-200'
                          }`}
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div className="font-bold flex items-center gap-1.5 flex-wrap">
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                              {dueInfo.isOverdue ? (
                                <span>
                                  {lang === 'bn'
                                    ? `মেয়াদোত্তীর্ণ (${toLocalDigits(dueInfo.daysOverdue, lang)} দিন বিলম্ব)`
                                    : `Overdue (${dueInfo.daysOverdue}d late)`}
                                </span>
                              ) : (
                                <span>
                                  {lang === 'bn'
                                    ? `${toLocalDigits(dueInfo.daysRemaining, lang)} দিন বাকি (${toLocalDigits(policySettings.loanRepayDays, lang)} দিনের মধ্যে পরিশোধ)`
                                    : `${dueInfo.daysRemaining} days left (${policySettings.loanRepayDays}-day window)`}
                                </span>
                              )}
                              {dueInfo.penaltyWaived && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/70 text-emerald-800 dark:text-emerald-200 text-[9px] font-extrabold">
                                  {lang === 'bn' ? 'মওকুফকৃত' : 'Waived'}
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] opacity-85 tabular-nums">
                              {lang === 'bn' ? 'শেষ তারিখ:' : 'Due date:'} {dueInfo.dueDateStr}
                              {dueInfo.isOverdue && !dueInfo.penaltyWaived && dueInfo.penaltyAmount > 0 && (
                                <span className="font-extrabold ml-2">
                                  · {lang === 'bn' ? `জরিমানা (${policySettings.loanOverduePenaltyPercent}%):` : `Penalty (${policySettings.loanOverduePenaltyPercent}%):`}{' '}
                                  {formatCurrency(dueInfo.penaltyAmount, currency, lang)}
                                </span>
                              )}
                            </div>
                          </div>
                          {isAdmin && dueInfo.isOverdue && !dueInfo.penaltyWaived && (
                            <button
                              type="button"
                              onClick={() => {
                                setWaivingLoan(loan);
                                setWaiveReason('');
                              }}
                              className="min-h-[28px] px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 text-[10px] font-bold shrink-0"
                            >
                              {lang === 'bn' ? 'জরিমানা মওকুফ' : 'Waive Penalty'}
                            </button>
                          )}
                        </div>
                      )}

                      {loanInsts.length > 0 && loan.id && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => toggleExpand(loan.id!)}
                            className="w-full py-1.5 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200"
                          >
                            <span className="flex items-center gap-1.5">
                              <Calendar className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                              {lang === 'bn' ? 'কিস্তির তালিকা' : 'Installment Schedule'} (
                              {toLocalDigits(loan.paidInstallments || 0, lang)}/
                              {toLocalDigits(loan.totalInstallments || loanInsts.length, lang)})
                            </span>
                            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                          </button>

                          {(isExpanded || isMine) && (
                            <div className="space-y-1.5 mt-1.5">
                              {loanInsts.map((inst) => {
                                const overdue = isLoanInstallmentOverdue(inst.dueMonth, inst.status);
                                return (
                                  <div
                                    key={inst.id}
                                    className={`rounded-2xl border p-2.5 flex items-center justify-between gap-2 ${
                                      inst.status === 'paid'
                                        ? 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800'
                                        : inst.status === 'pending_verification'
                                          ? 'bg-amber-50/70 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800'
                                          : overdue
                                            ? 'bg-rose-50/80 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800'
                                            : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
                                        <span>
                                          #{toLocalDigits(inst.installmentNumber, lang)} · {formatBillingMonth(inst.dueMonth, lang)}
                                        </span>
                                        {overdue && (
                                          <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-400">
                                            <AlertCircle className="w-3 h-3" />
                                            {lang === 'bn' ? 'বকেয়া' : 'Overdue'}
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[11px] font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                                        {formatCurrency(inst.amount, currency, lang)}
                                        {inst.repaymentMethod ? ` · ${inst.repaymentMethod.toUpperCase()}` : ''}
                                        {inst.repaymentTrxId && (isMine || isFinanceOfficer) ? ` · ${inst.repaymentTrxId}` : ''}
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-1.5 shrink-0">
                                      {inst.status === 'paid' ? (
                                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                                          <CheckCircle2 className="w-4 h-4" />
                                          {lang === 'bn' ? 'পরিশোধিত' : 'Paid'}
                                        </span>
                                      ) : inst.status === 'pending_verification' ? (
                                        isFinanceOfficer ? (
                                          <button
                                            type="button"
                                            disabled={verifyingInstId === inst.id}
                                            onClick={() => void handleQuickVerifyRepayment(inst)}
                                            className="min-h-[32px] px-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-emerald-950 text-[10px] font-extrabold"
                                          >
                                            {verifyingInstId === inst.id ? '...' : lang === 'bn' ? 'অনুমোদন' : 'Approve'}
                                          </button>
                                        ) : (
                                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                            <Clock className="w-3.5 h-3.5" />
                                            {lang === 'bn' ? 'যাচাই চলছে' : 'Verifying'}
                                          </span>
                                        )
                                      ) : (
                                        <>
                                          {isMine && (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setPayingInst(inst);
                                                setRepayMethod(loan.payoutMethod || 'bkash');
                                                setRepaySender('');
                                                setRepayTrxId('');
                                                setRepayNote('');
                                                setRepayError('');
                                              }}
                                              className="min-h-[32px] px-2.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-[10px] font-semibold"
                                            >
                                              {lang === 'bn' ? 'পরিশোধ' : 'Pay'}
                                            </button>
                                          )}
                                          {isFinanceOfficer && (
                                            <button
                                              type="button"
                                              onClick={() => setManualRepayInst(inst)}
                                              className="min-h-[32px] px-2.5 rounded-xl bg-amber-500/20 border border-amber-500/50 text-amber-800 dark:text-amber-300 text-[10px] font-bold"
                                            >
                                              {lang === 'bn' ? 'এন্ট্রি' : 'Record'}
                                            </button>
                                          )}
                                        </>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* New Loan Request Modal */}
      {showRequestForm && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => !submitting && setShowRequestForm(false)}
        >
          <form
            onSubmit={handleSubmitLoan}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[460px] max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 pb-32 sm:pb-6 space-y-4 animate-sheet-up border border-slate-200/70 dark:border-slate-800"
          >
            <div className="sticky top-0 -mx-5 -mt-5 px-5 pt-4 pb-3 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between z-10">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <HandCoins className="w-4 h-4 text-emerald-700 dark:text-amber-400" />
                {lang === 'bn' ? 'ধার / ঋণের আবেদন (০% সুদ)' : 'Apply for 0% Interest Loan'}
              </h2>
              <button
                type="button"
                onClick={() => setShowRequestForm(false)}
                className="w-9 h-9 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
                aria-label={t('close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Rule 4: 3-Month Membership Eligibility Banner */}
            {!eligibility.eligible ? (
              <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/45 border border-rose-200 dark:border-rose-800 p-3.5 text-xs text-rose-800 dark:text-rose-200 space-y-1">
                <div className="font-extrabold flex items-center gap-1.5">
                  <Clock className="w-4 h-4 shrink-0" />
                  {lang === 'bn'
                    ? `ঋণের জন্য অপেক্ষমাণ (${toLocalDigits(eligibility.daysRemaining, lang)} দিন বাকি)`
                    : `Not yet eligible (${eligibility.daysRemaining} days remaining)`}
                </div>
                <p className="text-[11px] leading-snug opacity-90">
                  {lang === 'bn'
                    ? `নিয়ম অনুযায়ী ঋণের আবেদনের জন্য ন্যূনতম ${toLocalDigits(policySettings.loanMinMonths, lang)} মাস (${toLocalDigits(eligibility.daysRequired, lang)} দিন) সদস্যপদ থাকতে হবে।`
                    : `Per Rule 4, members become eligible after ${policySettings.loanMinMonths} months (${eligibility.daysRequired} days) of membership.`}
                </p>
              </div>
            ) : (
              /* Rule 5: Dynamic 50% Personal / 80% Org Pool Cap Card */
              <div className="rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-extrabold text-emerald-950 dark:text-emerald-100">
                    {lang === 'bn' ? 'সর্বোচ্চ ঋণ সীমা (স্বয়ংক্রিয়)' : 'Your Dynamic Loan Cap'}
                  </span>
                  <span className="text-sm font-extrabold text-emerald-800 dark:text-amber-300 tabular-nums">
                    {formatCurrency(limits.allowedAmount, currency, lang)}
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-emerald-200/70 dark:bg-emerald-900 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      numericAmount > limits.allowedAmount
                        ? 'bg-rose-600'
                        : 'bg-gradient-to-r from-emerald-700 to-amber-400'
                    }`}
                    style={{
                      width: `${limits.allowedAmount > 0 ? Math.min(100, Math.round(((Number.isFinite(numericAmount) ? Math.max(0, numericAmount) : 0) / limits.allowedAmount) * 100)) : 100}%`,
                    }}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2 text-[10px] text-emerald-900/85 dark:text-emerald-200/85 tabular-nums">
                  <div>
                    {lang === 'bn' ? `ব্যক্তিগত জমা (${policySettings.loanPersonalLimitPercent}%):` : `Personal (${policySettings.loanPersonalLimitPercent}%):`}{' '}
                    <strong>{formatCurrency(limits.personalMax, currency, lang)}</strong>
                  </div>
                  <div className="text-right">
                    {lang === 'bn' ? `তহবিল বাকি (${policySettings.loanOrgPoolLimitPercent}%):` : `Org pool (${policySettings.loanOrgPoolLimitPercent}%):`}{' '}
                    <strong>{formatCurrency(limits.orgPoolRemaining, currency, lang)}</strong>
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {lang === 'bn' ? 'ঋণের পরিমাণ (৳) *' : 'Loan Amount (৳) *'}
              </label>
              <input
                required
                type="number"
                min="100"
                max={limits.allowedAmount > 0 ? limits.allowedAmount : 500000}
                step="1"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="e.g. 5000"
                className="w-full min-h-[46px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base font-bold tabular-nums text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {lang === 'bn' ? 'কেন টাকা দরকার (কারণ) *' : 'Reason for Loan *'}
              </label>
              <textarea
                required
                rows={3}
                maxLength={800}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={lang === 'bn' ? 'সংক্ষেপে আপনার প্রয়োজন উল্লেখ করুন...' : 'Briefly describe why you need this loan...'}
                className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 resize-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {lang === 'bn' ? 'টাকা গ্রহণের মাধ্যম' : 'Payout Method'}
              </label>
              <div className="grid grid-cols-5 gap-1.5">
                {PAYOUT_METHODS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPayoutMethod(m.id)}
                    className={`min-h-[38px] rounded-xl text-[11px] font-bold border transition-colors ${
                      payoutMethod === m.id
                        ? 'bg-emerald-800 text-white border-emerald-800'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {lang === 'bn' ? m.bn : m.en}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {payoutMethod === 'cash'
                  ? lang === 'bn' ? 'যোগাযোগ / মন্তব্য (ঐচ্ছিক)' : 'Contact Note (Optional)'
                  : lang === 'bn' ? `${payoutMethod.toUpperCase()} নম্বর *` : `${payoutMethod.toUpperCase()} Account Number *`}
              </label>
              <input
                required={payoutMethod !== 'cash'}
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                placeholder={payoutMethod === 'cash' ? 'e.g. Will collect in person' : 'Account / Mobile Number'}
                className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono-data text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {lang === 'bn' ? 'পরিশোধের কিস্তি পরিকল্পনা (০% সুদ)' : 'Installment Plan (0% Interest)'}
              </label>
              <div className="grid grid-cols-3 gap-2">
                {([1, 3, 6] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setDurationMonths(m)}
                    className={`min-h-[44px] rounded-xl text-xs font-bold border transition-colors ${
                      durationMonths === m
                        ? 'bg-emerald-800 text-white border-emerald-800'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {toLocalDigits(m, lang)} {lang === 'bn' ? 'মাস' : m === 1 ? 'Month' : 'Months'}
                  </button>
                ))}
              </div>
            </div>

            {schedulePreview.length > 0 && (
              <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-3.5 space-y-2">
                <div className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                  {lang === 'bn' ? 'কিস্তির সময়সূচি (০% সুদ)' : 'Installment Schedule Preview (0% Interest)'}
                </div>
                <div className="divide-y divide-emerald-200/60 dark:divide-emerald-800/60">
                  {schedulePreview.map((item) => (
                    <div key={item.installmentNumber} className="py-1.5 flex items-center justify-between text-xs tabular-nums">
                      <span className="text-emerald-800 dark:text-emerald-300">
                        #{toLocalDigits(item.installmentNumber, lang)} · {formatBillingMonth(item.dueMonth, lang)}
                      </span>
                      <span className="font-bold text-emerald-950 dark:text-emerald-100">
                        {formatCurrency(item.amount, currency, lang)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {formError && (
              <p className="text-xs font-medium text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl px-3 py-2">
                {formError}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting || !eligibility.eligible || limits.allowedAmount <= 0 || numericAmount > limits.allowedAmount}
              className="w-full min-h-[48px] rounded-2xl bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 text-white text-sm font-semibold press-spring"
            >
              {submitting ? t('loading') : lang === 'bn' ? 'ঋণের আবেদন জমা দিন' : 'Submit Loan Request'}
            </button>
          </form>
        </div>
      )}

      {/* Borrower Online TrxID Repayment Modal */}
      {payingInst && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => !repayBusy && setPayingInst(null)}
        >
          <form
            onSubmit={handleSubmitRepayment}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[460px] max-h-[90dvh] overflow-y-auto overscroll-contain rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 pb-32 sm:pb-6 space-y-3.5 animate-sheet-up border border-slate-200/70 dark:border-slate-800"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                {lang === 'bn'
                  ? `কিস্তি #${toLocalDigits(payingInst.installmentNumber, lang)} পরিশোধ`
                  : `Repay Installment #${payingInst.installmentNumber}`}
              </h2>
              <button
                type="button"
                onClick={() => setPayingInst(null)}
                className="w-9 h-9 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
                aria-label={t('close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/70 p-3.5 flex items-center justify-between">
              <span className="text-xs text-slate-600 dark:text-slate-300">
                {formatBillingMonth(payingInst.dueMonth, lang)}
              </span>
              <span className="text-lg font-bold text-emerald-800 dark:text-emerald-300 tabular-nums">
                {formatCurrency(payingInst.amount, currency, lang)}
              </span>
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {PAYOUT_METHODS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setRepayMethod(m.id)}
                  className={`min-h-[38px] rounded-xl text-[11px] font-bold border ${
                    repayMethod === m.id
                      ? 'bg-emerald-800 text-white border-emerald-800'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {lang === 'bn' ? m.bn : m.en}
                </button>
              ))}
            </div>

            {repayMethod !== 'cash' && (
              <>
                <input
                  value={repaySender}
                  onChange={(e) => setRepaySender(e.target.value)}
                  placeholder={lang === 'bn' ? 'প্রেরকের নম্বর (ঐচ্ছিক)' : 'Sender Number (optional)'}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono-data"
                />
                <input
                  required
                  value={repayTrxId}
                  onChange={(e) => setRepayTrxId(e.target.value)}
                  placeholder="TrxID *"
                  className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono-data"
                />
              </>
            )}

            <input
              value={repayNote}
              onChange={(e) => setRepayNote(e.target.value)}
              placeholder={lang === 'bn' ? 'মন্তব্য (ঐচ্ছিক)' : 'Note (optional)'}
              className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
            />

            {repayError && (
              <p className="text-xs font-medium text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl px-3 py-2">
                {repayError}
              </p>
            )}

            <button
              type="submit"
              disabled={repayBusy}
              className="w-full min-h-[48px] rounded-2xl bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 text-white text-sm font-semibold"
            >
              {repayBusy ? t('loading') : lang === 'bn' ? 'পরিশোধ জমা দিন' : 'Submit Repayment'}
            </button>
          </form>
        </div>
      )}

      {/* Officer Approve & Disburse Modal */}
      {approvingLoan && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => !approveBusy && setApprovingLoan(null)}
        >
          <form
            onSubmit={handleOfficerApproveDisburse}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[440px] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 pb-safe space-y-3.5 animate-sheet-up border border-slate-200/70 dark:border-slate-800"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {lang === 'bn' ? 'ঋণ অনুমোদন ও বিতরণ' : 'Approve & Disburse Loan'}
              </h2>
              <button type="button" onClick={() => setApprovingLoan(null)} className="p-1.5">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-3 text-xs space-y-1">
              <div className="font-bold text-emerald-950 dark:text-emerald-100">
                {approvingLoan.memberName} ({approvingLoan.memberId || '—'})
              </div>
              <div className="text-emerald-800 dark:text-emerald-300">
                {formatCurrency(approvingLoan.amount, currency, lang)} · {approvingLoan.durationMonths}m · 0% Interest · {approvingLoan.payoutMethod.toUpperCase()} ({approvingLoan.accountNumber})
              </div>
            </div>
            <input
              value={approveTrxId}
              onChange={(e) => setApproveTrxId(e.target.value)}
              placeholder={lang === 'bn' ? 'বিতরণ TrxID / রেফ (ঐচ্ছিক)' : 'Disbursement TrxID / Ref (optional)'}
              className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
            />
            <textarea
              rows={2}
              value={approveNote}
              onChange={(e) => setApproveNote(e.target.value)}
              placeholder={lang === 'bn' ? 'মন্তব্য (ঐচ্ছিক)' : 'Note (optional)'}
              className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
            />
            <button
              type="submit"
              disabled={approveBusy}
              className="w-full min-h-[46px] rounded-2xl bg-emerald-800 text-white text-sm font-bold flex items-center justify-center gap-2"
            >
              {approveBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4 text-amber-300" />}
              {lang === 'bn' ? 'অনুমোদন ও কিস্তি তৈরি করুন' : 'Approve, Disburse & Create Schedule'}
            </button>
          </form>
        </div>
      )}

      {/* Officer Reject Modal */}
      {rejectingLoan && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => !rejectBusy && setRejectingLoan(null)}
        >
          <form
            onSubmit={handleOfficerReject}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[440px] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 pb-safe space-y-3 animate-sheet-up border border-slate-200/70 dark:border-slate-800"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-rose-700 dark:text-rose-400">
                {lang === 'bn' ? 'ঋণের আবেদন বাতিল' : 'Reject Loan Request'}
              </h2>
              <button type="button" onClick={() => setRejectingLoan(null)} className="p-1.5">
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              required
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder={lang === 'bn' ? 'বাতিলের কারণ লিখুন...' : 'Enter rejection reason...'}
              className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
            />
            <button
              type="submit"
              disabled={rejectBusy}
              className="w-full min-h-[46px] rounded-2xl bg-rose-700 text-white text-sm font-bold"
            >
              {rejectBusy ? t('loading') : lang === 'bn' ? 'বাতিল নিশ্চিত করুন' : 'Confirm Reject'}
            </button>
          </form>
        </div>
      )}

      {/* Admin Waive Overdue Penalty Modal */}
      {waivingLoan && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => !waiveBusy && setWaivingLoan(null)}
        >
          <form
            onSubmit={handleConfirmWaivePenalty}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[440px] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 pb-safe space-y-3 animate-sheet-up border border-slate-200/70 dark:border-slate-800"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {lang === 'bn' ? 'বিলম্ব জরিমানা মওকুফ করুন' : 'Waive Overdue Loan Penalty'}
              </h2>
              <button type="button" onClick={() => setWaivingLoan(null)} className="p-1.5">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {waivingLoan.memberName} · {lang === 'bn' ? 'বাকি:' : 'Due:'}{' '}
              {formatCurrency(waivingLoan.remainingBalance || 0, currency, lang)}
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
              className="w-full min-h-[46px] rounded-2xl bg-emerald-800 disabled:opacity-50 text-white text-sm font-bold"
            >
              {waiveBusy ? t('loading') : lang === 'bn' ? 'মওকুফ নিশ্চিত করুন' : 'Confirm Waiver'}
            </button>
          </form>
        </div>
      )}

      {/* Manual Loan Repayment Sheet (Admin / Manager) */}
      <ManualLoanRepaymentSheet
        installment={manualRepayInst}
        isOpen={Boolean(manualRepayInst)}
        onClose={() => setManualRepayInst(null)}
      />
    </div>
  );
}
