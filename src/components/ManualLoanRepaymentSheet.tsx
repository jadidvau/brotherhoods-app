import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  CheckCircle2,
  Loader2,
  HandCoins,
  Calendar,
  FileText,
  AlertCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type { LoanInstallment, LoanPayoutMethod } from '../types';
import { approveLoanRepayment } from '../services/adminActions';
import { formatBillingMonth } from '../utils/loanUtils';
import { formatCurrency } from '../utils/format';

interface ManualLoanRepaymentSheetProps {
  installment: LoanInstallment | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (result: { loanCompleted: boolean; remainingBalance: number }) => void;
}

const REPAY_METHODS: Array<{ id: LoanPayoutMethod; label: string; labelBn: string }> = [
  { id: 'cash', label: 'Cash', labelBn: 'ক্যাশ' },
  { id: 'bkash', label: 'bKash', labelBn: 'বিকাশ' },
  { id: 'nagad', label: 'Nagad', labelBn: 'নগদ' },
  { id: 'rocket', label: 'Rocket', labelBn: 'রকেট' },
  { id: 'bank', label: 'Bank', labelBn: 'ব্যাংক' },
];

export const ManualLoanRepaymentSheet: React.FC<ManualLoanRepaymentSheetProps> = ({
  installment,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { firebaseUser, profile, isAdmin, orgSettings } = useAuth();
  const { lang } = useLanguage();
  const currency = orgSettings?.currency || '৳';

  const [method, setMethod] = useState<LoanPayoutMethod>('cash');
  const [date, setDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [trxId, setTrxId] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ loanCompleted: boolean; remainingBalance: number } | null>(null);

  useEffect(() => {
    if (!isOpen || !installment) return;
    setMethod(installment.repaymentMethod || 'cash');
    setDate(new Date().toISOString().split('T')[0]);
    setTrxId(installment.repaymentTrxId || '');
    setNote(installment.repaymentNote || '');
    setError(null);
    setResult(null);
  }, [isOpen, installment]);

  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isOpen]);

  if (!isOpen || !installment) return null;

  const handleClose = () => {
    if (saving) return;
    setError(null);
    setResult(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !installment) return;
    setError(null);
    setSaving(true);
    try {
      const res = await approveLoanRepayment({
        installment,
        adminUid: firebaseUser.uid,
        actorName: profile?.fullName || (isAdmin ? 'Admin' : 'Manager'),
        overrideMethod: method,
        overrideTrxId: trxId.trim() || undefined,
        overrideNote: note.trim() || undefined,
        overrideDate: date,
      });
      setResult(res);
      onSuccess?.(res);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : lang === 'bn'
            ? 'কিস্তি সংরক্ষণ করা যায়নি।'
            : 'Could not record loan repayment.'
      );
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex flex-col bg-slate-50 dark:bg-[#050d0a] text-slate-900 dark:text-white"
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'bn' ? 'ঋণ পরিশোধ এন্ট্রি' : 'Record Loan Repayment'}
    >
      <div className="shrink-0 bg-[#064e3b] text-white px-4 pt-safe-top pb-3.5 shadow-md flex items-center justify-between gap-3 border-b border-[#d4af37]/40">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#d4af37]/20 border border-[#d4af37]/50 flex items-center justify-center shrink-0">
            <HandCoins className="w-5 h-5 text-[#f5c646]" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-extrabold truncate">
              {lang === 'bn' ? 'ঋণ পরিশোধ রেকর্ড করুন' : 'Record Loan Repayment'}
            </h2>
            <p className="text-[11px] text-emerald-100/80 truncate">
              {lang === 'bn' ? '০% সুদ · অটো লেজার ও বাকি আপডেট' : '0% Interest · Auto ledger & balance update'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleClose}
          disabled={saving}
          className="p-2 rounded-xl bg-white/10 hover:bg-white/20 active:scale-95 transition"
          aria-label="Close"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain px-4 pt-4 pb-36">
        <div className="max-w-lg mx-auto">
          {result ? (
            <div className="bg-white dark:bg-[#0d1f18] rounded-2xl border border-emerald-200 dark:border-emerald-800 p-6 text-center shadow-sm space-y-4">
              <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-9 h-9" />
              </div>
              <div>
                <h3 className="text-lg font-extrabold text-emerald-900 dark:text-emerald-200">
                  {result.loanCompleted
                    ? lang === 'bn'
                      ? 'ঋণ সম্পূর্ণ পরিশোধিত (Cleared)!'
                      : 'Loan Fully Cleared!'
                    : lang === 'bn'
                      ? 'কিস্তি পরিশোধ রেকর্ড হয়েছে!'
                      : 'Repayment Recorded!'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {installment.memberName} · #{installment.installmentNumber}/{installment.totalInstallments}
                </p>
              </div>
              <div className="bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-xl p-4 space-y-1.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">{lang === 'bn' ? 'পরিশোধিত কিস্তি' : 'Amount Paid'}</span>
                  <span className="font-extrabold">{formatCurrency(installment.amount, currency, lang)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">{lang === 'bn' ? 'অবশিষ্ট বাকি' : 'Remaining Due'}</span>
                  <span className="font-extrabold text-emerald-700 dark:text-emerald-300">
                    {formatCurrency(result.remainingBalance, currency, lang)}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={handleClose}
                className="w-full py-3 rounded-xl bg-[#064e3b] text-white text-sm font-extrabold"
              >
                {lang === 'bn' ? 'সম্পন্ন' : 'Done'}
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {/* Installment Summary */}
              <div className="bg-white dark:bg-[#0d1f18] rounded-2xl border border-slate-200 dark:border-emerald-900/70 p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-extrabold">{installment.memberName}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {installment.memberId || '—'} ·{' '}
                      {lang === 'bn'
                        ? `কিস্তি #${installment.installmentNumber}/${installment.totalInstallments}`
                        : `Installment #${installment.installmentNumber}/${installment.totalInstallments}`}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-lg font-extrabold text-emerald-700 dark:text-emerald-300">
                      {formatCurrency(installment.amount, currency, lang)}
                    </p>
                    <p className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                      {formatBillingMonth(installment.dueMonth, lang)} · 0% Int.
                    </p>
                  </div>
                </div>
              </div>

              {/* Method */}
              <div className="bg-white dark:bg-[#0d1f18] rounded-2xl border border-slate-200 dark:border-emerald-900/70 p-4 space-y-2">
                <label className="text-xs font-extrabold text-slate-700 dark:text-emerald-100 block">
                  {lang === 'bn' ? 'পরিশোধের মাধ্যম *' : 'Repayment Method *'}
                </label>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                  {REPAY_METHODS.map((m) => {
                    const active = method === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setMethod(m.id)}
                        className={`py-2.5 px-2 rounded-xl border text-xs font-extrabold transition active:scale-95 ${
                          active
                            ? 'bg-[#064e3b] border-[#d4af37] text-white shadow-sm'
                            : 'bg-slate-50 dark:bg-[#071510] border-slate-200 dark:border-emerald-800/80 text-slate-700 dark:text-emerald-100'
                        }`}
                      >
                        {lang === 'bn' ? m.labelBn : m.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Date & TrxID */}
              <div className="bg-white dark:bg-[#0d1f18] rounded-2xl border border-slate-200 dark:border-emerald-900/70 p-4 space-y-3">
                <div>
                  <label className="text-xs font-extrabold text-slate-700 dark:text-emerald-100 flex items-center gap-1 mb-1.5">
                    <Calendar className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    {lang === 'bn' ? 'তারিখ *' : 'Payment Date *'}
                  </label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-emerald-800 bg-slate-50 dark:bg-[#071510] text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="text-xs font-extrabold text-slate-700 dark:text-emerald-100 block mb-1.5">
                    {lang === 'bn' ? 'TrxID / রেফারেন্স (ঐচ্ছিক)' : 'TrxID / Reference (Optional)'}
                  </label>
                  <input
                    type="text"
                    value={trxId}
                    onChange={(e) => setTrxId(e.target.value)}
                    placeholder={lang === 'bn' ? 'যেমন: CASH / TrxID' : 'e.g., CASH / TrxID'}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-emerald-800 bg-slate-50 dark:bg-[#071510] text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="text-xs font-extrabold text-slate-700 dark:text-emerald-100 flex items-center gap-1 mb-1.5">
                    <FileText className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    {lang === 'bn' ? 'নোট (ঐচ্ছিক)' : 'Note (Optional)'}
                  </label>
                  <textarea
                    rows={2}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder={lang === 'bn' ? 'হাতে নগদ গ্রহণ / অতিরিক্ত তথ্য' : 'Optional note or receipt detail'}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-emerald-800 bg-slate-50 dark:bg-[#071510] text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full py-3.5 rounded-2xl bg-[#064e3b] hover:bg-[#043d2e] text-white font-extrabold text-sm shadow-md flex items-center justify-center gap-2 disabled:opacity-60 active:scale-[0.98] transition"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {lang === 'bn' ? 'রেকর্ড হচ্ছে...' : 'Recording...'}
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-[#f5c646]" />
                    {lang === 'bn'
                      ? `${formatCurrency(installment.amount, currency, lang)} পরিশোধ নিশ্চিত করুন`
                      : `Confirm ${formatCurrency(installment.amount, currency, lang)} Repayment`}
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
