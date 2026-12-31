import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Download,
  Info,
  Lock,
  Receipt,
  Upload,
  X,
} from 'lucide-react';
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import { EmptyState } from '../components/EmptyState';
import { CardSkeleton } from '../components/Skeletons';
import { safeFileName, uploadFileToStorage } from '../services/storageService';
import type {
  AppRoute,
  InstallmentRecord,
  InstallmentSchedule,
  MemberInstallmentOverride,
  PaymentMethodId,
  PaymentSubmission,
} from '../types';
import {
  formatCurrency,
  getMonthName,
  toLocalDigits,
} from '../utils/format';
import { formatFriendlyError } from '../utils/firestoreErrors';
import { computeMemberInstallmentSummary } from '../utils/installmentUtils';
import { calculateInstallmentLateFee } from '../utils/policyUtils';

export function InstallmentsPage({ navigate }: { navigate: (r: AppRoute) => void }) {
  const { firebaseUser, profile, isActiveMember, orgSettings, paymentSettings, policySettings } = useAuth();
  const { lang, t } = useLanguage();
  const { showToast } = useToast();

  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const [schedule, setSchedule] = useState<InstallmentSchedule | null>(null);
  const [override, setOverride] = useState<MemberInstallmentOverride | null>(null);
  const [records, setRecords] = useState<InstallmentRecord[]>([]);
  const [myPayments, setMyPayments] = useState<PaymentSubmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [showPayModal, setShowPayModal] = useState(false);

  // Payment form state
  const [selectedMonths, setSelectedMonths] = useState<number[]>([]);
  const [method, setMethod] = useState<PaymentMethodId>('bkash');
  const [senderNumber, setSenderNumber] = useState('');
  const [trxId, setTrxId] = useState('');
  const [note, setNote] = useState('');
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!db || !firebaseUser?.uid || !isActiveMember) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const firestore = db;
    const uid = firebaseUser.uid;
    let settledCount = 0;
    const markSettled = () => {
      settledCount += 1;
      if (settledCount >= 3) setLoading(false);
    };

    const unsubSchedule = onSnapshot(
      doc(firestore, 'installment_schedules', String(year)),
      (snap) => {
        setSchedule(snap.exists() ? ({ id: snap.id, ...(snap.data() as Omit<InstallmentSchedule, 'id'>) }) : null);
        markSettled();
      },
      () => {
        setSchedule(null);
        markSettled();
      }
    );

    const unsubOverride = onSnapshot(
      doc(firestore, 'installment_schedules', String(year), 'overrides', uid),
      (snap) => {
        setOverride(snap.exists() ? ({ id: snap.id, ...(snap.data() as Omit<MemberInstallmentOverride, 'id'>) }) : null);
        markSettled();
      },
      () => {
        setOverride(null);
        markSettled();
      }
    );

    const unsubInst = onSnapshot(
      query(
        collection(firestore, 'installments'),
        where('uid', '==', uid),
        where('year', '==', year)
      ),
      (snap) => {
        setRecords(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InstallmentRecord, 'id'>) })));
        markSettled();
      },
      () => {
        setRecords([]);
        markSettled();
      }
    );

    const unsubPay = onSnapshot(
      query(collection(firestore, 'payments'), where('uid', '==', uid)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PaymentSubmission, 'id'>) }));
        list.sort((a, b) => Number((b.year || 0) - (a.year || 0)));
        setMyPayments(list);
      },
      () => {}
    );

    return () => {
      unsubSchedule();
      unsubOverride();
      unsubInst();
      unsubPay();
    };
  }, [firebaseUser?.uid, isActiveMember, year]);

  const currency = orgSettings?.currency || '৳';

  const summary = useMemo(
    () => computeMemberInstallmentSummary({ schedule, override, records }),
    [schedule, override, records]
  );

  const getMonthLateFee = (m: number, baseAmt: number) =>
    calculateInstallmentLateFee(baseAmt, year, m, policySettings);

  // Determine payable months: strictly published due months, plus unset months ONLY if Admin enabled allowAdvancePayment and a rate exists
  const getPayableInfo = (m: number): { selectable: boolean; amount: number; baseAmount: number; lateFee: number; overdueMonths: number; isAdvance: boolean } => {
    const item = summary.months[m - 1];
    if (!item) return { selectable: false, amount: 0, baseAmount: 0, lateFee: 0, overdueMonths: 0, isAdvance: false };
    if (item.status === 'due') {
      const lf = getMonthLateFee(m, item.amount);
      return {
        selectable: true,
        amount: lf.totalPayable,
        baseAmount: item.amount,
        lateFee: lf.lateFee,
        overdueMonths: lf.overdueMonths,
        isAdvance: false,
      };
    }
    if (item.status === 'not_set' && summary.allowAdvancePayment) {
      const rate = summary.latestActiveAmount > 0 ? summary.latestActiveAmount : policySettings.monthlyInstallment;
      return { selectable: true, amount: rate, baseAmount: rate, lateFee: 0, overdueMonths: 0, isAdvance: true };
    }
    return { selectable: false, amount: 0, baseAmount: 0, lateFee: 0, overdueMonths: 0, isAdvance: false };
  };

  const totalPendingLateFee = useMemo(
    () =>
      summary.months
        .filter((item) => item.status === 'due')
        .reduce((sum, item) => sum + getMonthLateFee(item.month, item.amount).lateFee, 0),
    [summary.months, year, policySettings]
  );

  const canOpenPay =
    summary.dueCount > 0 || (summary.allowAdvancePayment && summary.latestActiveAmount > 0);

  const enabledMethods = useMemo(() => {
    if (!paymentSettings) return [] as PaymentMethodId[];
    const list: PaymentMethodId[] = [];
    if (paymentSettings.bkash?.enabled) list.push('bkash');
    if (paymentSettings.nagad?.enabled) list.push('nagad');
    if (paymentSettings.rocket?.enabled) list.push('rocket');
    if (paymentSettings.bank?.enabled) list.push('bank');
    if (paymentSettings.cash?.enabled) list.push('cash');
    return list;
  }, [paymentSettings]);

  useEffect(() => {
    if (enabledMethods.length > 0 && !enabledMethods.includes(method)) {
      setMethod(enabledMethods[0]);
    }
  }, [enabledMethods, method]);

  // Reset selected months when changing year
  useEffect(() => {
    setSelectedMonths([]);
  }, [year]);

  const selectedMonthAmounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const m of selectedMonths) {
      const info = getPayableInfo(m);
      map[String(m)] = info.amount;
    }
    return map;
  }, [selectedMonths, summary]);

  const subtotal = useMemo(
    () => selectedMonths.reduce((sum, m) => sum + (selectedMonthAmounts[String(m)] ?? 0), 0),
    [selectedMonths, selectedMonthAmounts]
  );

  const selectedFeeBreakdown = useMemo(() => {
    let baseSubtotal = 0;
    let lateFeeTotal = 0;
    let maxOverdueMonths = 0;
    for (const m of selectedMonths) {
      const info = getPayableInfo(m);
      baseSubtotal += info.baseAmount;
      lateFeeTotal += info.lateFee;
      if (info.overdueMonths > maxOverdueMonths) maxOverdueMonths = info.overdueMonths;
    }
    return { baseSubtotal, lateFeeTotal, maxOverdueMonths };
  }, [selectedMonths, summary, year, policySettings]);

  const charge = useMemo(() => {
    if (!paymentSettings || subtotal <= 0) return 0;
    if (method === 'bkash' || method === 'nagad' || method === 'rocket') {
      const pct = Number(paymentSettings[method]?.chargePercent || 0);
      return Math.round(((subtotal * pct) / 100) * 100) / 100;
    }
    if (method === 'bank') {
      return Number(paymentSettings.bank?.chargeFlat || 0);
    }
    return 0;
  }, [paymentSettings, method, subtotal]);
  const totalPayable = subtotal + charge;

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

  const toggleMonth = (m: number) => {
    setFormError('');
    setSelectedMonths((prev) =>
      prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m].sort((a, b) => a - b)
    );
  };

  const copyText = async (txt: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      showToast(t('copied'), 'success');
    } catch {
      showToast(lang === 'bn' ? 'কপি করা যায়নি।' : 'Copy failed.', 'error');
    }
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !firebaseUser?.uid) return;
    setFormError('');
    if (selectedMonths.length === 0) {
      setFormError(lang === 'bn' ? 'অন্তত একটি মাস নির্বাচন করুন।' : 'Select at least one month to pay.');
      return;
    }
    if (subtotal <= 0) {
      setFormError(t('invalidAmount'));
      return;
    }
    if (method !== 'cash' && !trxId.trim()) {
      setFormError(
        lang === 'bn' ? 'ট্রানজেকশন আইডি (TrxID) আবশ্যক।' : 'Transaction ID (TrxID) is required.'
      );
      return;
    }

    setSubmitting(true);
    try {
      let screenshotUrl: string | null = null;
      if (screenshotFile) {
        try {
          screenshotUrl = await uploadFileToStorage(
            `payments/${firebaseUser.uid}/${safeFileName(screenshotFile.name)}`,
            screenshotFile
          );
        } catch {
          showToast(
            lang === 'bn'
              ? 'স্ক্রিনশট আপলোড হয়নি, তবে পেমেন্ট জমা হচ্ছে।'
              : 'Screenshot upload skipped; continuing with TrxID submission.',
            'info'
          );
        }
      }

      const firestore = db;
      const avgRate = Math.round((subtotal / selectedMonths.length) * 100) / 100;
      const primaryMonth = selectedMonths[0] ?? 1;
      const paymentRef = await addDoc(collection(firestore, 'payments'), {
        uid: firebaseUser.uid,
        memberUid: firebaseUser.uid,
        memberId: profile?.memberId ?? null,
        memberName: profile?.fullName ?? '',
        year,
        months: selectedMonths,
        billingMonth: `${year}-${String(primaryMonth).padStart(2, '0')}`,
        monthAmounts: selectedMonthAmounts,
        ratePerMonth: avgRate,
        subtotal,
        baseAmount: selectedFeeBreakdown.baseSubtotal,
        lateFee: selectedFeeBreakdown.lateFeeTotal,
        overdueMonths: selectedFeeBreakdown.maxOverdueMonths,
        charge,
        totalPayable,
        method,
        senderNumber: senderNumber.trim(),
        trxId: trxId.trim() || (method === 'cash' ? 'CASH' : ''),
        screenshotUrl,
        note: note.trim(),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await Promise.all(
        selectedMonths.map((m) => {
          const info = getPayableInfo(m);
          return setDoc(doc(firestore, 'installments', `${firebaseUser.uid}_${year}_${m}`), {
            id: `${firebaseUser.uid}_${year}_${m}`,
            uid: firebaseUser.uid,
            memberUid: firebaseUser.uid,
            memberId: profile?.memberId ?? null,
            memberName: profile?.fullName ?? '',
            year,
            month: m,
            billingMonth: `${year}-${String(m).padStart(2, '0')}`,
            amount: selectedMonthAmounts[String(m)] ?? avgRate,
            baseAmount: info.baseAmount,
            lateFee: info.lateFee,
            overdueMonths: info.overdueMonths,
            status: 'pending',
            paymentId: paymentRef.id,
            updatedAt: serverTimestamp(),
          });
        })
      );

      showToast(t('paymentSubmitted'), 'success');
      setShowPayModal(false);
      setSelectedMonths([]);
      setSenderNumber('');
      setTrxId('');
      setNote('');
      setScreenshotFile(null);
    } catch (err) {
      const msg = formatFriendlyError(err, lang);
      setFormError(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="pb-8 animate-fade-up">
      <div className="sticky-safe-header bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800/70 px-4 pb-3 flex items-center justify-between gap-2">
        <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
          {t('installmentTracker')}
        </h1>
        <select
          value={year}
          onChange={(e) => setYear(Number(e.target.value))}
          className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200"
        >
          {[currentYear - 1, currentYear, currentYear + 1].map((y) => (
            <option key={y} value={y}>
              {toLocalDigits(y, lang)}
            </option>
          ))}
        </select>
      </div>
      <div className="p-4 space-y-5">

      {/* Info banner when no months have been published yet */}
      {!loading && summary.publishedCount === 0 && (
        <div className="rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300">
          <Info className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
          <span>{t('noPublishedMonths')}</span>
        </div>
      )}

      {/* Rule 1 & 3 Quick Policy Banner */}
      <button
        type="button"
        onClick={() => navigate('rules')}
        className="w-full text-left rounded-2xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-300/70 dark:border-amber-800/60 px-3.5 py-2.5 flex items-center justify-between gap-2 text-[11px] text-amber-900 dark:text-amber-200"
      >
        <span className="font-semibold leading-snug">
          {lang === 'bn'
            ? `নিয়ম: মাসিক কিস্তি ৳${policySettings.monthlyInstallment} · মাসের শেষ দিনের পর প্রতি মাসে ${policySettings.lateFeePercent}% (৳${Math.round(policySettings.monthlyInstallment * policySettings.lateFeePercent / 100)}) জরিমানা`
            : `Policy: ৳${policySettings.monthlyInstallment}/month · ${policySettings.lateFeePercent}% (৳${Math.round(policySettings.monthlyInstallment * policySettings.lateFeePercent / 100)}/mo) late fee past month-end`}
        </span>
        <span className="shrink-0 font-extrabold underline">{lang === 'bn' ? 'নিয়মাবলী' : 'Rules'}</span>
      </button>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl bg-emerald-royal-gradient text-white p-4 space-y-1 shadow-sm">
          <div className="text-xs text-emerald-100/85">{t('totalPaid')}</div>
          <div className="text-xl font-bold tabular-nums">
            {formatCurrency(summary.totalPaid, currency, lang)}
          </div>
          <div className="text-[11px] text-emerald-100/75 tabular-nums">
            {toLocalDigits(summary.paidCount, lang)} {t('paidCountLabel')}
          </div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-1 shadow-xs">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t('totalDue')}</div>
          <div
            className={`text-xl font-bold tabular-nums ${
              summary.totalDue + totalPendingLateFee > 0
                ? 'text-rose-700 dark:text-rose-400'
                : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            {formatCurrency(summary.totalDue + totalPendingLateFee, currency, lang)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {totalPendingLateFee > 0
              ? lang === 'bn'
                ? `জরিমানাসহ: ৳${totalPendingLateFee} ফাইন`
                : `Incl. ৳${totalPendingLateFee} late fine`
              : `${toLocalDigits(summary.dueCount, lang)} ${t('dueCountLabel')}`}
          </div>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          onClick={() => navigate('receipts')}
          className="min-h-[44px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center justify-center gap-1.5 hover:border-emerald-600/40 transition-colors"
        >
          <Download className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
          {t('downloadReceipts')}
        </button>
        <button
          onClick={() => {
            setFormError('');
            setShowPayModal(true);
          }}
          disabled={!canOpenPay}
          className="min-h-[44px] rounded-xl bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
        >
          <CreditCard className="w-4 h-4" />
          {t('payOnline')}
        </button>
      </div>

      {/* 12-Month Visual Grid */}
      {loading ? (
        <CardSkeleton rows={2} />
      ) : (
        <div className="grid grid-cols-3 gap-2.5">
          {summary.months.map((item) => {
            const payable = getPayableInfo(item.month);
            const styles =
              item.status === 'paid'
                ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
                : item.status === 'pending'
                ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200'
                : item.status === 'due'
                ? 'bg-rose-50/70 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800/80 text-rose-900 dark:text-rose-200 hover:border-rose-400'
                : 'bg-slate-100/80 dark:bg-slate-900/70 border-slate-200/80 dark:border-slate-800 text-slate-500 dark:text-slate-400';

            return (
              <button
                key={item.month}
                type="button"
                disabled={!payable.selectable}
                onClick={() => {
                  if (payable.selectable) {
                    setFormError('');
                    setSelectedMonths([item.month]);
                    setShowPayModal(true);
                  }
                }}
                className={`rounded-2xl border p-3 text-left space-y-1.5 transition-all active:scale-[0.98] disabled:active:scale-100 ${styles} ${
                  payable.selectable ? 'cursor-pointer' : 'cursor-default'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-bold">{getMonthName(item.month, lang, true)}</span>
                  {item.status === 'paid' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : item.status === 'pending' ? (
                    <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  ) : null}
                </div>

                <div className="text-[11px] font-semibold leading-tight">
                  {item.status === 'paid'
                    ? t('paid')
                    : item.status === 'pending'
                    ? t('pending')
                    : item.status === 'due'
                    ? t('due')
                    : t('notSet')}
                </div>

                {item.amount > 0 && (
                  <div className="text-[11px] font-bold tabular-nums opacity-95 flex items-center gap-1 flex-wrap">
                    <span>{formatCurrency(item.amount, currency, lang)}</span>
                    {item.isOverride && (
                      <span className="text-[9px] font-bold text-amber-700 dark:text-amber-300">
                        • {t('customOverride')}
                      </span>
                    )}
                  </div>
                )}

                {item.status === 'due' && payable.lateFee > 0 && (
                  <div className="text-[9px] font-extrabold text-amber-800 dark:text-amber-300 leading-tight">
                    +{formatCurrency(payable.lateFee, currency, lang)} ({payable.overdueMonths}m)
                  </div>
                )}

                {item.status === 'due' && item.dueDate && (
                  <div className="text-[10px] opacity-75 flex items-center gap-1 truncate">
                    <Calendar className="w-2.5 h-2.5 shrink-0" />
                    <span className="truncate">{item.dueDate}</span>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Optional Meeting Reference Notes for active published months */}
      {summary.months.some((m) => m.note && m.status !== 'not_set') && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-2">
          <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
            {t('meetingRefOptional')}
          </div>
          <div className="space-y-1.5">
            {summary.months
              .filter((m) => m.note && m.status !== 'not_set')
              .map((m) => (
                <div key={m.month} className="text-xs text-slate-600 dark:text-slate-400">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {getMonthName(m.month, lang, true)}:
                  </span>{' '}
                  {m.note}
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Submission History */}
      <section className="space-y-2.5">
        <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
          {t('receipts')} / {t('pendingVerification')}
        </h2>
        {myPayments.length === 0 ? (
          <EmptyState icon={Receipt} title={t('noPaymentsYet')} />
        ) : (
          <div className="space-y-2.5">
            {myPayments.map((p) => (
              <div
                key={p.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatCurrency(p.totalPayable, currency, lang)}
                  </span>
                  <span
                    className={`text-xs font-semibold ${
                      p.status === 'approved'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : p.status === 'rejected'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {t(p.status)}
                  </span>
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {p.method.toUpperCase()} · {p.months.map((m) => getMonthName(m, lang, true)).join(', ')} ({toLocalDigits(p.year, lang)})
                </div>
                {p.trxId && (
                  <div className="text-[11px] font-mono-data text-slate-600 dark:text-slate-300 break-all">
                    TrxID: {p.trxId}
                    {p.receiptNumber ? ` · ${p.receiptNumber}` : ''}
                  </div>
                )}
                {p.status === 'rejected' && p.rejectionReason && (
                  <div className="text-xs text-red-600 dark:text-red-400">
                    {t('rejectionReason')}: {p.rejectionReason}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Online Payment Sheet */}
      {showPayModal && (
        <div
          className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => !submitting && setShowPayModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[460px] max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 pb-safe space-y-4 animate-sheet-up"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {t('payOnline')} ({toLocalDigits(year, lang)})
              </h2>
              <button
                type="button"
                onClick={() => setShowPayModal(false)}
                className="w-9 h-9 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
                aria-label={t('close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {enabledMethods.length === 0 ? (
              <EmptyState icon={CreditCard} title={t('noPaymentMethods')} />
            ) : !canOpenPay ? (
              <EmptyState icon={CheckCircle2} title={t('noDueMonths')} />
            ) : (
              <form onSubmit={handleSubmitPayment} className="space-y-4">
                {/* Multi-select ONLY published due months (plus advance if Admin enabled) */}
                <div className="space-y-2">
                  <div className="flex justify-between items-center text-xs font-semibold text-slate-700 dark:text-slate-300">
                    <span>{t('selectMonths')}</span>
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {summary.dueCount} {t('dueCountLabel')}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {summary.months.map((item) => {
                      const payable = getPayableInfo(item.month);
                      const active = selectedMonths.includes(item.month);
                      return (
                        <button
                          key={item.month}
                          type="button"
                          disabled={!payable.selectable}
                          onClick={() => toggleMonth(item.month)}
                          className={`min-h-[48px] px-2 py-1.5 rounded-xl text-xs font-semibold border transition-colors flex flex-col items-center justify-center ${
                            !payable.selectable
                              ? 'opacity-40 cursor-not-allowed bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500'
                              : active
                              ? 'bg-emerald-800 text-white border-emerald-800'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-600/50'
                          }`}
                        >
                          <span>{getMonthName(item.month, lang, true)}</span>
                          <span className="text-[10px] opacity-85 tabular-nums">
                            {payable.selectable
                              ? `${formatCurrency(payable.amount, currency, lang)}${payable.isAdvance ? ` · ${t('advancePayment')}` : ''}`
                              : item.status === 'paid'
                              ? t('paid')
                              : item.status === 'pending'
                              ? t('pending')
                              : t('notSet')}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {summary.allowAdvancePayment && summary.latestActiveAmount > 0 && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {t('advanceRateHint')} ({formatCurrency(summary.latestActiveAmount, currency, lang)})
                    </p>
                  )}
                </div>

                {/* Method selector */}
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {t('paymentMethod')}
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {enabledMethods.map((mId) => (
                      <button
                        key={mId}
                        type="button"
                        onClick={() => setMethod(mId)}
                        className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold border uppercase transition-colors ${
                          method === mId
                            ? 'bg-emerald-800 text-white border-emerald-800'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {mId === 'cash' ? t('cash') : mId}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Dynamic Account Details */}
                {paymentSettings && (method === 'bkash' || method === 'nagad' || method === 'rocket') && (
                  <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                          {method.toUpperCase()} ({paymentSettings[method].accountType})
                        </div>
                        <div className="text-sm font-bold font-mono-data text-slate-900 dark:text-slate-100 break-all">
                          {paymentSettings[method].accountNumber}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void copyText(paymentSettings[method].accountNumber)}
                        className="min-h-[36px] px-3 rounded-xl bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1 shrink-0"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        {t('copy')}
                      </button>
                    </div>
                    <p className="text-xs text-emerald-900/80 dark:text-emerald-200/80 leading-relaxed">
                      {lang === 'bn'
                        ? paymentSettings[method].instructionsBn || paymentSettings[method].instructionsEn
                        : paymentSettings[method].instructionsEn || paymentSettings[method].instructionsBn}
                    </p>
                  </div>
                )}

                {paymentSettings && method === 'bank' && (
                  <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3.5 space-y-1 text-xs text-slate-700 dark:text-slate-300">
                    <div><strong>{t('bankName')}:</strong> {paymentSettings.bank.bankName}</div>
                    <div><strong>{t('branch')}:</strong> {paymentSettings.bank.branch}</div>
                    <div><strong>{t('accountName')}:</strong> {paymentSettings.bank.accountName}</div>
                    <div className="flex items-center justify-between pt-1 gap-2">
                      <span className="font-mono-data font-bold break-all">{paymentSettings.bank.accountNumber}</span>
                      <button
                        type="button"
                        onClick={() => void copyText(paymentSettings.bank.accountNumber)}
                        className="text-emerald-700 dark:text-emerald-400 font-semibold shrink-0"
                      >
                        {t('copy')}
                      </button>
                    </div>
                    {paymentSettings.bank.routingNumber && (
                      <div className="font-mono-data">{t('routingNumber')}: {paymentSettings.bank.routingNumber}</div>
                    )}
                  </div>
                )}

                {method !== 'cash' && (
                  <div className="space-y-3">
                    <input
                      value={senderNumber}
                      onChange={(e) => setSenderNumber(e.target.value)}
                      placeholder={t('senderNumber')}
                      className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                    />
                    <input
                      required
                      value={trxId}
                      onChange={(e) => {
                        setTrxId(e.target.value);
                        setFormError('');
                      }}
                      placeholder={t('trxId')}
                      className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono-data text-slate-900 dark:text-slate-100"
                    />
                    <label className="flex items-center gap-2 min-h-[44px] px-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                      <Upload className="w-4 h-4 shrink-0" />
                      <span className="truncate">
                        {screenshotFile ? screenshotFile.name : t('paymentScreenshot')}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => setScreenshotFile(e.target.files?.[0] ?? null)}
                        className="hidden"
                      />
                    </label>
                  </div>
                )}

                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={lang === 'bn' ? 'নোট (ঐচ্ছিক)' : 'Note (optional)'}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                />

                {formError && (
                  <p className="text-xs font-medium text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-xl px-3 py-2">
                    {formError}
                  </p>
                )}

                {/* Calculation Breakdown */}
                <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/70 p-4 space-y-1.5 text-xs tabular-nums">
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>{lang === 'bn' ? 'মূল কিস্তি' : 'Base Installment'} ({toLocalDigits(selectedMonths.length, lang)})</span>
                    <span>{formatCurrency(selectedFeeBreakdown.baseSubtotal, currency, lang)}</span>
                  </div>
                  {selectedFeeBreakdown.lateFeeTotal > 0 && (
                    <div className="flex justify-between text-amber-700 dark:text-amber-300 font-semibold">
                      <span>
                        {lang === 'bn'
                          ? `বিলম্ব জরিমানা (${policySettings.lateFeePercent}%/মাস)`
                          : `Late Fee (${policySettings.lateFeePercent}%/mo)`}
                      </span>
                      <span>+{formatCurrency(selectedFeeBreakdown.lateFeeTotal, currency, lang)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>{t('serviceCharge')}</span>
                    <span>{formatCurrency(charge, currency, lang)}</span>
                  </div>
                  <div className="flex justify-between text-sm font-bold text-emerald-800 dark:text-emerald-300 pt-2 border-t border-slate-200 dark:border-slate-700">
                    <span>{t('totalPayable')}</span>
                    <span>{formatCurrency(totalPayable, currency, lang)}</span>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || selectedMonths.length === 0}
                  className="w-full min-h-[48px] rounded-2xl bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 text-white text-sm font-semibold transition-colors"
                >
                  {submitting ? t('loading') : t('submitPayment')}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
