import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Download,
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
import { safeFileName, uploadFileToStorage } from '../services/storageService';
import type {
  AppRoute,
  InstallmentRecord,
  PaymentMethodId,
  PaymentSubmission,
} from '../types';
import {
  formatCurrency,
  getMonthName,
  toLocalDigits,
} from '../utils/format';

export function InstallmentsPage({ navigate }: { navigate: (r: AppRoute) => void }) {
  const { firebaseUser, profile, isActiveMember, orgSettings, paymentSettings } = useAuth();
  const { lang, t } = useLanguage();
  const { showToast } = useToast();

  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const [records, setRecords] = useState<InstallmentRecord[]>([]);
  const [myPayments, setMyPayments] = useState<PaymentSubmission[]>([]);
  const [showPayModal, setShowPayModal] = useState(false);

  // Payment form state
  const [selectedMonths, setSelectedMonths] = useState<number[]>([]);
  const [method, setMethod] = useState<PaymentMethodId>('bkash');
  const [senderNumber, setSenderNumber] = useState('');
  const [trxId, setTrxId] = useState('');
  const [note, setNote] = useState('');
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!db || !firebaseUser?.uid || !isActiveMember) return;
    const unsubInst = onSnapshot(
      query(
        collection(db, 'installments'),
        where('uid', '==', firebaseUser.uid),
        where('year', '==', year)
      ),
      (snap) => {
        setRecords(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InstallmentRecord, 'id'>) })));
      },
      () => {}
    );
    const unsubPay = onSnapshot(
      query(collection(db, 'payments'), where('uid', '==', firebaseUser.uid)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PaymentSubmission, 'id'>) }));
        list.sort((a, b) => Number((b.year || 0) - (a.year || 0)));
        setMyPayments(list);
      },
      () => {}
    );
    return () => {
      unsubInst();
      unsubPay();
    };
  }, [firebaseUser?.uid, isActiveMember, year]);

  const rate = orgSettings?.monthlyFee ?? 0;
  const currency = orgSettings?.currency || '৳';

  const statusByMonth = useMemo(() => {
    const map: Record<number, 'paid' | 'pending' | 'due'> = {};
    for (let m = 1; m <= 12; m++) map[m] = 'due';
    for (const r of records) {
      map[r.month] = r.status;
    }
    return map;
  }, [records]);

  const totalPaid = useMemo(
    () => records.filter((r) => r.status === 'paid').reduce((s, r) => s + Number(r.amount || rate), 0),
    [records, rate]
  );

  const unpaidMonths = useMemo(
    () => Array.from({ length: 12 }, (_, i) => i + 1).filter((m) => statusByMonth[m] === 'due'),
    [statusByMonth]
  );

  const totalDue = unpaidMonths.length * rate;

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

  const subtotal = selectedMonths.length * rate;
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
    setSelectedMonths((prev) =>
      prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m].sort((a, b) => a - b)
    );
  };

  const copyText = async (txt: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      showToast(t('copied'), 'success');
    } catch {
      showToast('Copy failed', 'error');
    }
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !firebaseUser?.uid) return;
    if (selectedMonths.length === 0) {
      showToast('Select at least one month.', 'error');
      return;
    }
    if (method !== 'cash' && !trxId.trim()) {
      showToast('Transaction ID (TrxID) is required.', 'error');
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
          // continue even if storage bucket rules need manual setup
        }
      }

      const paymentRef = await addDoc(collection(db, 'payments'), {
        uid: firebaseUser.uid,
        memberId: profile?.memberId ?? null,
        memberName: profile?.fullName ?? '',
        year,
        months: selectedMonths,
        ratePerMonth: rate,
        subtotal,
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

      // Mark selected months pending verification
      const firestore = db;
      await Promise.all(
        selectedMonths.map((m) =>
          setDoc(doc(firestore, 'installments', `${firebaseUser.uid}_${year}_${m}`), {
            id: `${firebaseUser.uid}_${year}_${m}`,
            uid: firebaseUser.uid,
            memberId: profile?.memberId ?? null,
            memberName: profile?.fullName ?? '',
            year,
            month: m,
            amount: rate,
            status: 'pending',
            paymentId: paymentRef.id,
            updatedAt: serverTimestamp(),
          })
        )
      );

      showToast(t('paymentSubmitted'), 'success');
      setShowPayModal(false);
      setSelectedMonths([]);
      setSenderNumber('');
      setTrxId('');
      setNote('');
      setScreenshotFile(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Submission failed.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="p-4 pb-8 space-y-5 animate-fade-up">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
          {t('installmentTracker')}
        </h1>
        <select
          value={year}
          onChange={(e) => setYear(Number(e.target.value))}
          className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200"
        >
          {[currentYear - 1, currentYear, currentYear + 1].map((y) => (
            <option key={y} value={y}>{toLocalDigits(y, lang)}</option>
          ))}
        </select>
      </div>

      {rate <= 0 && (
        <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300/60 dark:border-amber-700/60 p-3.5 text-xs text-amber-800 dark:text-amber-300">
          {t('feeNotSet')}
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl bg-emerald-royal-gradient text-white p-4 space-y-1">
          <div className="text-xs text-emerald-100/85">{t('totalPaid')}</div>
          <div className="text-xl font-bold tabular-nums">
            {formatCurrency(totalPaid, currency, lang)}
          </div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-1">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t('totalDue')}</div>
          <div className="text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {formatCurrency(totalDue, currency, lang)}
          </div>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          onClick={() => navigate('receipts')}
          className="min-h-[44px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center justify-center gap-1.5"
        >
          <Download className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
          {t('downloadReceipts')}
        </button>
        <button
          onClick={() => setShowPayModal(true)}
          disabled={rate <= 0}
          className="min-h-[44px] rounded-xl bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
        >
          <CreditCard className="w-4 h-4" />
          {t('payOnline')}
        </button>
      </div>

      {/* 12-Month Visual Grid */}
      <div className="grid grid-cols-3 gap-2.5">
        {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => {
          const st = statusByMonth[m];
          const styles =
            st === 'paid'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
              : st === 'pending'
              ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300';
          return (
            <button
              key={m}
              type="button"
              onClick={() => {
                if (st === 'due' && rate > 0) {
                  setSelectedMonths([m]);
                  setShowPayModal(true);
                }
              }}
              className={`rounded-2xl border p-3 text-left space-y-1.5 transition-all ${styles}`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold">{getMonthName(m, lang, true)}</span>
                {st === 'paid' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                ) : st === 'pending' ? (
                  <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                ) : null}
              </div>
              <div className="text-[11px] font-medium opacity-85">
                {st === 'paid' ? t('paid') : st === 'pending' ? t('pending') : t('due')}
              </div>
            </button>
          );
        })}
      </div>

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
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    {t(p.status)}
                  </span>
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {p.method.toUpperCase()} · {p.months.map((m) => getMonthName(m, lang, true)).join(', ')} ({toLocalDigits(p.year, lang)})
                </div>
                {p.trxId && (
                  <div className="text-[11px] font-mono-data text-slate-600 dark:text-slate-300">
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
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-[460px] max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 space-y-4 animate-sheet-up">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {t('payOnline')}
              </h2>
              <button
                onClick={() => setShowPayModal(false)}
                className="w-9 h-9 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {enabledMethods.length === 0 ? (
              <EmptyState icon={CreditCard} title={t('noPaymentMethods')} />
            ) : (
              <form onSubmit={handleSubmitPayment} className="space-y-4">
                {/* Multi-select months */}
                <div className="space-y-2">
                  <div className="flex justify-between text-xs font-semibold text-slate-700 dark:text-slate-300">
                    <span>{t('selectMonths')}</span>
                    <span className="tabular-nums">{t('monthlyRate')}: {formatCurrency(rate, currency, lang)}</span>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => {
                      const locked = statusByMonth[m] !== 'due';
                      const active = selectedMonths.includes(m);
                      return (
                        <button
                          key={m}
                          type="button"
                          disabled={locked}
                          onClick={() => toggleMonth(m)}
                          className={`min-h-[38px] rounded-xl text-xs font-semibold border transition-colors ${
                            locked
                              ? 'opacity-40 cursor-not-allowed bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                              : active
                              ? 'bg-emerald-800 text-white border-emerald-800'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {getMonthName(m, lang, true)}
                        </button>
                      );
                    })}
                  </div>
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
                      <div>
                        <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                          {method.toUpperCase()} ({paymentSettings[method].accountType})
                        </div>
                        <div className="text-sm font-bold font-mono-data text-slate-900 dark:text-slate-100">
                          {paymentSettings[method].accountNumber}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void copyText(paymentSettings[method].accountNumber)}
                        className="min-h-[36px] px-3 rounded-xl bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1"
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
                    <div className="flex items-center justify-between pt-1">
                      <span className="font-mono-data font-bold">{paymentSettings.bank.accountNumber}</span>
                      <button
                        type="button"
                        onClick={() => void copyText(paymentSettings.bank.accountNumber)}
                        className="text-emerald-700 dark:text-emerald-400 font-semibold"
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
                      className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
                    />
                    <input
                      required
                      value={trxId}
                      onChange={(e) => setTrxId(e.target.value)}
                      placeholder={t('trxId')}
                      className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono-data"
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
                  placeholder="Note (optional)"
                  className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
                />

                {/* Calculation Breakdown */}
                <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/70 p-4 space-y-1.5 text-xs tabular-nums">
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>{t('subtotal')} ({selectedMonths.length})</span>
                    <span>{formatCurrency(subtotal, currency, lang)}</span>
                  </div>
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
                  className="w-full min-h-[48px] rounded-2xl bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 text-white text-sm font-semibold"
                >
                  {submitting ? t('loading') : t('submitPayment')}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
