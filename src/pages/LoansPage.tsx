import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  HandCoins,
  Lock,
  ShieldCheck,
  X,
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
import { CardSkeleton } from '../components/Skeletons';
import type {
  AppRoute,
  LoanInstallment,
  LoanPayoutMethod,
  LoanRequest,
  LoanStatus,
} from '../types';
import { formatCurrency, formatDate, toLocalDigits } from '../utils/format';
import { formatFriendlyError } from '../utils/firestoreErrors';
import {
  buildLoanInstallmentSchedule,
  formatBillingMonth,
  isLoanInstallmentOverdue,
} from '../utils/loanUtils';

const PAYOUT_METHODS: { id: LoanPayoutMethod; en: string; bn: string }[] = [
  { id: 'bkash', en: 'bKash', bn: 'বিকাশ' },
  { id: 'nagad', en: 'Nagad', bn: 'নগদ' },
  { id: 'rocket', en: 'Rocket', bn: 'রকেট' },
  { id: 'cash', en: 'Cash', bn: 'নগদ (হাতে)' },
];

function getStatusMeta(status: LoanStatus, lang: 'en' | 'bn') {
  switch (status) {
    case 'pending':
      return {
        label: lang === 'bn' ? 'অ্যাডমিন অনুমোদনের অপেক্ষায়' : 'Pending Review',
        cls: 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
      };
    case 'approved_awaiting_disbursement':
      return {
        label: lang === 'bn' ? 'অনুমোদিত · বিতরণের অপেক্ষায়' : 'Approved · Awaiting Payout',
        cls: 'bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300 border-sky-200 dark:border-sky-800',
      };
    case 'disbursed':
      return {
        label: lang === 'bn' ? 'বিতরণ সম্পন্ন · চলমান' : 'Active Loan',
        cls: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
      };
    case 'completed':
      return {
        label: lang === 'bn' ? 'সম্পূর্ণ পরিশোধিত' : 'Completed',
        cls: 'bg-emerald-100 dark:bg-emerald-950 text-emerald-900 dark:text-emerald-200 border-emerald-300 dark:border-emerald-700',
      };
    case 'rejected':
      return {
        label: lang === 'bn' ? 'প্রত্যাখ্যাত' : 'Rejected',
        cls: 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800',
      };
  }
}

export function LoansPage({ navigate }: { navigate: (r: AppRoute) => void }) {
  const { firebaseUser, profile, isActiveMember, orgSettings } = useAuth();
  const { lang, t } = useLanguage();
  const { showToast } = useToast();
  const currency = orgSettings?.currency || '৳';

  const [loans, setLoans] = useState<LoanRequest[]>([]);
  const [installments, setInstallments] = useState<LoanInstallment[]>([]);
  const [loading, setLoading] = useState(true);

  // Loan request form state
  const [showRequestForm, setShowRequestForm] = useState(false);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [payoutMethod, setPayoutMethod] = useState<LoanPayoutMethod>('bkash');
  const [accountNumber, setAccountNumber] = useState('');
  const [durationMonths, setDurationMonths] = useState<1 | 3 | 6>(3);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // Repayment modal state
  const [payingInst, setPayingInst] = useState<LoanInstallment | null>(null);
  const [repayMethod, setRepayMethod] = useState<LoanPayoutMethod>('bkash');
  const [repaySender, setRepaySender] = useState('');
  const [repayTrxId, setRepayTrxId] = useState('');
  const [repayNote, setRepayNote] = useState('');
  const [repayError, setRepayError] = useState('');
  const [repayBusy, setRepayBusy] = useState(false);

  // Strict privacy: members read ONLY their own loans & installments
  useEffect(() => {
    if (!db || !firebaseUser?.uid || !isActiveMember) {
      setLoans([]);
      setInstallments([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const firestore = db;
    const uid = firebaseUser.uid;
    let settled = 0;
    const done = () => {
      settled += 1;
      if (settled >= 2) setLoading(false);
    };

    const unsubLoans = onSnapshot(
      query(
        collection(firestore, 'loan_requests'),
        where('memberUid', '==', uid),
        limit(50)
      ),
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
      query(
        collection(firestore, 'loan_installments'),
        where('memberUid', '==', uid),
        limit(200)
      ),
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

    return () => {
      unsubLoans();
      unsubInst();
    };
  }, [firebaseUser?.uid, isActiveMember]);

  const numericAmount = Number(amount);
  const schedulePreview = useMemo(() => {
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) return [];
    return buildLoanInstallmentSchedule(numericAmount, durationMonths);
  }, [numericAmount, durationMonths]);

  const summary = useMemo(() => {
    const activeLoans = loans.filter((l) => l.status === 'disbursed');
    const totalRemaining = activeLoans.reduce((s, l) => s + Number(l.remainingBalance || 0), 0);
    const totalBorrowed = loans
      .filter((l) => l.status === 'disbursed' || l.status === 'completed')
      .reduce((s, l) => s + Number(l.amount || 0), 0);
    const overdueCount = installments.filter((i) => isLoanInstallmentOverdue(i.dueMonth, i.status)).length;
    return { activeCount: activeLoans.length, totalRemaining, totalBorrowed, overdueCount };
  }, [loans, installments]);

  const installmentsByLoan = useMemo(() => {
    const map: Record<string, LoanInstallment[]> = {};
    for (const inst of installments) {
      if (!map[inst.loanId]) map[inst.loanId] = [];
      map[inst.loanId].push(inst);
    }
    return map;
  }, [installments]);

  if (!firebaseUser) {
    return (
      <div className="p-5 pt-10">
        <EmptyState
          icon={Lock}
          title={t('signInRequiredTitle')}
          description={t('signInRequiredBody')}
          actionLabel={t('login')}
          onAction={() => navigate('login')}
        />
      </div>
    );
  }

  if (!isActiveMember) {
    return (
      <div className="p-5 pt-10">
        <EmptyState
          icon={Clock}
          title={t('activeRequiredTitle')}
          description={t('activeRequiredBody')}
        />
      </div>
    );
  }

  const handleSubmitLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !firebaseUser?.uid || !profile) return;
    setFormError('');

    if (!Number.isFinite(numericAmount) || numericAmount < 100 || numericAmount > 500000) {
      setFormError(
        lang === 'bn'
          ? 'ঋণের পরিমাণ ১০০ থেকে ৫,০০,০০০ টাকার মধ্যে হতে হবে।'
          : 'Loan amount must be between 100 and 500,000.'
      );
      return;
    }
    if (!reason.trim()) {
      setFormError(
        lang === 'bn' ? 'কেন টাকা দরকার তা সংক্ষেপে লিখুন।' : 'Please enter the reason for your loan.'
      );
      return;
    }
    if (payoutMethod !== 'cash' && accountNumber.trim().length < 8) {
      setFormError(
        lang === 'bn'
          ? 'সঠিক মোবাইল ব্যাংকিং নম্বর লিখুন।'
          : 'Please enter a valid account number.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const cleanAmt = Math.round(numericAmount * 100) / 100;
      await addDoc(collection(db, 'loan_requests'), {
        memberUid: firebaseUser.uid,
        memberId: profile.memberId ?? null,
        memberName: profile.fullName,
        amount: cleanAmt,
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
      showToast(
        lang === 'bn'
          ? 'ঋণের আবেদন সফলভাবে জমা হয়েছে।'
          : 'Loan request submitted for Admin review.',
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
      showToast(
        lang === 'bn'
          ? 'কিস্তির তথ্য জমা হয়েছে। অ্যাডমিন যাচাই করে অনুমোদন করবেন।'
          : 'Repayment submitted for Admin verification.',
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
        <h1 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
          <HandCoins className="w-4 h-4 text-emerald-700 dark:text-amber-400" />
          {lang === 'bn' ? 'টাকা ধার / ঋণ' : 'Member Loans'}
        </h1>
        <button
          onClick={() => {
            setFormError('');
            setShowRequestForm(true);
          }}
          className="min-h-[36px] px-3 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold press-spring"
        >
          + {lang === 'bn' ? 'আবেদন' : 'Apply'}
        </button>
      </div>

      <div className="p-4 space-y-5">
        {/* Privacy Notice */}
        <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200/70 dark:border-emerald-800/60 px-3.5 py-2.5 flex items-center gap-2 text-[11px] text-emerald-900 dark:text-emerald-200">
          <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-amber-300 shrink-0" />
          <span>
            {lang === 'bn'
              ? 'গোপনীয়: এখানে শুধুমাত্র আপনার নিজের ঋণ ও কিস্তির তথ্য দেখানো হচ্ছে।'
              : 'Private: Only you and Admins can view your loan requests and installments.'}
          </span>
        </div>

        {/* Summary KPI Cards */}
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-emerald-royal-gradient text-white p-4 space-y-1 shadow-sm">
            <div className="text-xs text-emerald-100/85">
              {lang === 'bn' ? 'অবশিষ্ট ঋণ' : 'Remaining Balance'}
            </div>
            <div className="text-xl font-bold tabular-nums">
              {formatCurrency(summary.totalRemaining, currency, lang)}
            </div>
            <div className="text-[11px] text-emerald-100/75">
              {toLocalDigits(summary.activeCount, lang)} {lang === 'bn' ? 'টি চলমান ঋণ' : 'active loan(s)'}
            </div>
          </div>

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-1">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'bn' ? 'মোট গৃহীত ঋণ' : 'Total Borrowed'}
            </div>
            <div className="text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {formatCurrency(summary.totalBorrowed, currency, lang)}
            </div>
            <div className={`text-[11px] font-semibold ${summary.overdueCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
              {summary.overdueCount > 0
                ? `${toLocalDigits(summary.overdueCount, lang)} ${lang === 'bn' ? 'টি বকেয়া কিস্তি' : 'overdue'}`
                : lang === 'bn' ? 'কোনো বকেয়া নেই' : 'No overdue'}
            </div>
          </div>
        </div>

        {/* CTA Banner */}
        <button
          onClick={() => {
            setFormError('');
            setShowRequestForm(true);
          }}
          className="w-full min-h-[48px] rounded-2xl bg-emerald-800 hover:bg-emerald-900 dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-sm press-spring"
        >
          <HandCoins className="w-4 h-4 text-amber-300" />
          <span>{lang === 'bn' ? 'নতুন ঋণের আবেদন করুন' : 'Request a New Loan'}</span>
        </button>

        {/* Loans List */}
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            {lang === 'bn' ? 'আমার ঋণ ও কিস্তি সমূহ' : 'My Loans & Installments'}
          </h2>

          {loading ? (
            <CardSkeleton rows={2} />
          ) : loans.length === 0 ? (
            <EmptyState
              icon={HandCoins}
              title={lang === 'bn' ? 'এখনো কোনো ঋণের আবেদন নেই' : 'No loan requests yet'}
              description={
                lang === 'bn'
                  ? 'জরুরি প্রয়োজনে সহজ ১, ৩ বা ৬ মাসের কিস্তিতে ঋণের জন্য আবেদন করতে পারেন।'
                  : 'Apply for a loan with an automatic 1, 3, or 6 month installment schedule.'
              }
            />
          ) : (
            <div className="space-y-4">
              {loans.map((loan) => {
                const statusMeta = getStatusMeta(loan.status, lang);
                const loanInsts = loan.id ? installmentsByLoan[loan.id] || [] : [];
                const progressPct =
                  loan.amount > 0
                    ? Math.min(100, Math.round((Number(loan.paidAmount || 0) / loan.amount) * 100))
                    : 0;

                return (
                  <div
                    key={loan.id}
                    className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3.5 shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                          {formatCurrency(loan.amount, currency, lang)}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {toLocalDigits(loan.durationMonths, lang)}{' '}
                          {lang === 'bn' ? 'মাসের কিস্তি' : 'month(s)'} ·{' '}
                          {loan.payoutMethod.toUpperCase()} ({loan.accountNumber})
                        </div>
                      </div>
                      <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold border shrink-0 ${statusMeta.cls}`}>
                        {statusMeta.label}
                      </span>
                    </div>

                    <p className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 rounded-xl px-3 py-2 leading-relaxed">
                      {loan.reason}
                    </p>

                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>
                        {lang === 'bn' ? 'আবেদন:' : 'Requested:'} {formatDate(loan.createdAt, lang)}
                      </span>
                      {loan.assignedManagerName && (
                        <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                          {lang === 'bn' ? 'দায়িত্বপ্রাপ্ত:' : 'Manager:'} {loan.assignedManagerName}
                        </span>
                      )}
                      {loan.disbursementTrxId && (
                        <span className="font-mono-data">
                          TrxID: {loan.disbursementTrxId}
                        </span>
                      )}
                    </div>

                    {loan.status === 'rejected' && loan.rejectionReason && (
                      <div className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                        {lang === 'bn' ? 'কারণ:' : 'Reason:'} {loan.rejectionReason}
                      </div>
                    )}

                    {(loan.status === 'disbursed' || loan.status === 'completed') && (
                      <div className="space-y-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                        <div className="flex justify-between text-[11px] font-semibold tabular-nums">
                          <span className="text-emerald-700 dark:text-emerald-400">
                            {lang === 'bn' ? 'পরিশোধিত:' : 'Paid:'}{' '}
                            {formatCurrency(loan.paidAmount || 0, currency, lang)}
                          </span>
                          <span className="text-slate-600 dark:text-slate-300">
                            {lang === 'bn' ? 'বাকি:' : 'Remaining:'}{' '}
                            {formatCurrency(loan.remainingBalance || 0, currency, lang)}
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-emerald-700 to-amber-400 transition-all duration-300"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>

                        {/* Installment Schedule */}
                        {loanInsts.length > 0 && (
                          <div className="space-y-2 pt-2">
                            <div className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                              <Calendar className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                              {lang === 'bn' ? 'কিস্তির তালিকা' : 'Installment Schedule'} (
                              {toLocalDigits(loan.paidInstallments || 0, lang)}/
                              {toLocalDigits(loan.totalInstallments || loanInsts.length, lang)})
                            </div>
                            <div className="space-y-1.5">
                              {loanInsts.map((inst) => {
                                const overdue = isLoanInstallmentOverdue(inst.dueMonth, inst.status);
                                return (
                                  <div
                                    key={inst.id}
                                    className={`rounded-2xl border p-3 flex items-center justify-between gap-2 ${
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
                                          #{toLocalDigits(inst.installmentNumber, lang)} ·{' '}
                                          {formatBillingMonth(inst.dueMonth, lang)}
                                        </span>
                                        {overdue && (
                                          <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-400">
                                            <AlertCircle className="w-3 h-3" />
                                            {lang === 'bn' ? 'বকেয়া' : 'Overdue'}
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[11px] font-semibold tabular-nums text-slate-600 dark:text-slate-300 mt-0.5">
                                        {formatCurrency(inst.amount, currency, lang)}
                                        {inst.repaymentTrxId ? ` · TrxID: ${inst.repaymentTrxId}` : ''}
                                      </div>
                                    </div>

                                    {inst.status === 'paid' ? (
                                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                                        <CheckCircle2 className="w-4 h-4" />
                                        {lang === 'bn' ? 'পরিশোধিত' : 'Paid'}
                                      </span>
                                    ) : inst.status === 'pending_verification' ? (
                                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 dark:text-amber-300 shrink-0">
                                        <Clock className="w-3.5 h-3.5" />
                                        {lang === 'bn' ? 'যাচাই চলছে' : 'Verifying'}
                                      </span>
                                    ) : (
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
                                        className="min-h-[34px] px-3 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-[11px] font-semibold shrink-0 press-spring"
                                      >
                                        {lang === 'bn' ? 'পরিশোধ করুন' : 'Pay Now'}
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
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
                {lang === 'bn' ? 'টাকা ধার / ঋণের আবেদন' : 'Apply for a Loan'}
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

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {lang === 'bn' ? 'ঋণের পরিমাণ (৳) *' : 'Loan Amount (৳) *'}
              </label>
              <input
                required
                type="number"
                min="100"
                max="500000"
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
                placeholder={
                  lang === 'bn'
                    ? 'সংক্ষেপে আপনার প্রয়োজন উল্লেখ করুন...'
                    : 'Briefly describe why you need this loan...'
                }
                className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 resize-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {lang === 'bn' ? 'টাকা গ্রহণের মাধ্যম' : 'Payout Method'}
              </label>
              <div className="grid grid-cols-4 gap-2">
                {PAYOUT_METHODS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPayoutMethod(m.id)}
                    className={`min-h-[40px] rounded-xl text-xs font-bold border transition-colors ${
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
                placeholder={payoutMethod === 'cash' ? 'e.g. Will collect in person' : '01XXXXXXXXX'}
                className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono-data text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {lang === 'bn' ? 'পরিশোধের কিস্তি পরিকল্পনা' : 'Installment Plan'}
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

            {/* Auto-Calculated Schedule Preview */}
            {schedulePreview.length > 0 && (
              <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-3.5 space-y-2">
                <div className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                  {lang === 'bn' ? 'আনুমানিক কিস্তির সময়সূচি' : 'Preview Installment Schedule'}
                </div>
                <div className="divide-y divide-emerald-200/60 dark:divide-emerald-800/60">
                  {schedulePreview.map((item) => (
                    <div
                      key={item.installmentNumber}
                      className="py-1.5 flex items-center justify-between text-xs tabular-nums"
                    >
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
              disabled={submitting}
              className="w-full min-h-[48px] rounded-2xl bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 text-white text-sm font-semibold press-spring"
            >
              {submitting ? t('loading') : lang === 'bn' ? 'ঋণের আবেদন জমা দিন' : 'Submit Loan Request'}
            </button>
          </form>
        </div>
      )}

      {/* Pay Installment Modal */}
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

            <div className="grid grid-cols-4 gap-2">
              {PAYOUT_METHODS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setRepayMethod(m.id)}
                  className={`min-h-[38px] rounded-xl text-xs font-bold border ${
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
    </div>
  );
}
