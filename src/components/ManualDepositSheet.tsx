import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import {
  X,
  Search,
  CheckCircle2,
  Loader2,
  Banknote,
  Calendar,
  FileText,
  UserCheck,
  AlertCircle,
} from 'lucide-react';
import { db } from '../config/firebase';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type { PaymentMethodId, PublicMember } from '../types';
import { recordManualDeposit } from '../services/adminActions';
import { getCurrentBillingMonth } from '../utils/loanUtils';
import { calculateInstallmentLateFee } from '../utils/policyUtils';
import { formatCurrency } from '../utils/format';

interface ManualDepositSheetProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (receiptNumber: string) => void;
  initialMemberUid?: string;
}

const METHODS: Array<{ id: PaymentMethodId; label: string; labelBn: string }> = [
  { id: 'cash', label: 'Cash', labelBn: 'ক্যাশ' },
  { id: 'bkash', label: 'bKash', labelBn: 'বিকাশ' },
  { id: 'nagad', label: 'Nagad', labelBn: 'নগদ' },
  { id: 'rocket', label: 'Rocket', labelBn: 'রকেট' },
  { id: 'bank', label: 'Bank', labelBn: 'ব্যাংক' },
];

export const ManualDepositSheet: React.FC<ManualDepositSheetProps> = ({
  isOpen,
  onClose,
  onSuccess,
  initialMemberUid,
}) => {
  const { firebaseUser, profile, isAdmin, orgSettings, policySettings } = useAuth();
  const { lang } = useLanguage();
  const isSuperAdmin = profile?.role === 'super_admin';
  const org = orgSettings;
  const currency = orgSettings?.currency || '৳';
  const defaultFee = policySettings.monthlyInstallment || org?.monthlyFee || 510;

  const [members, setMembers] = useState<PublicMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedUid, setSelectedUid] = useState(initialMemberUid || '');
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const [amount, setAmount] = useState(String(defaultFee));
  const [method, setMethod] = useState<PaymentMethodId>('cash');
  const [billingMonth, setBillingMonth] = useState(getCurrentBillingMonth());
  const [date, setDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [note, setNote] = useState('');
  const [waiveLateFee, setWaiveLateFee] = useState(false);
  const [waiveReason, setWaiveReason] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receiptNumber, setReceiptNumber] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !db) return;
    setError(null);
    setReceiptNumber(null);
    if (initialMemberUid) setSelectedUid(initialMemberUid);
    if (!amount) setAmount(String(defaultFee));

    setLoadingMembers(true);
    const q = query(collection(db, 'public_members'), where('status', '==', 'active'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as PublicMember)
          .sort((a, b) => (a.memberId || 'ZZZ').localeCompare(b.memberId || 'ZZZ'));
        setMembers(list);
        setLoadingMembers(false);
      },
      () => {
        setLoadingMembers(false);
      }
    );
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialMemberUid]);

  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isOpen]);

  const selectedMember = useMemo(
    () => members.find((m) => m.uid === selectedUid) || null,
    [members, selectedUid]
  );

  const filteredMembers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) =>
        m.fullName.toLowerCase().includes(q) ||
        (m.memberId || '').toLowerCase().includes(q)
    );
  }, [members, searchTerm]);

  const lateFeeInfo = useMemo(() => {
    const [yStr, mStr] = billingMonth.split('-');
    const y = Number.parseInt(yStr, 10) || new Date().getFullYear();
    const m = Math.max(1, Math.min(12, Number.parseInt(mStr, 10) || new Date().getMonth() + 1));
    const base = Math.max(0, Number(amount) || defaultFee);
    return calculateInstallmentLateFee(base, y, m, policySettings);
  }, [billingMonth, amount, defaultFee, policySettings]);

  const appliedLateFee = lateFeeInfo.isOverdue && !waiveLateFee ? lateFeeInfo.lateFee : 0;
  const totalWithLateFee = (Number(amount) || 0) + appliedLateFee;

  if (!isOpen) return null;

  const handleClose = () => {
    if (saving) return;
    setError(null);
    setReceiptNumber(null);
    setDropdownOpen(false);
    setSearchTerm('');
    onClose();
  };

  const handleResetForAnother = () => {
    setReceiptNumber(null);
    setError(null);
    setSelectedUid('');
    setSearchTerm('');
    setNote('');
    setAmount(String(defaultFee));
    setWaiveLateFee(false);
    setWaiveReason('');
    setDate(new Date().toISOString().split('T')[0]);
    setBillingMonth(getCurrentBillingMonth());
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setError(null);

    if (!selectedMember) {
      setError(lang === 'bn' ? 'অনুগ্রহ করে একজন যাচাইকৃত সদস্য নির্বাচন করুন।' : 'Please select a verified member.');
      return;
    }
    const numAmount = Number(amount);
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      setError(lang === 'bn' ? 'সঠিক জমার পরিমাণ (৳) লিখুন।' : 'Enter a valid deposit amount (৳).');
      return;
    }
    if (!/^\d{4}-\d{2}$/.test(billingMonth)) {
      setError(lang === 'bn' ? 'মাস YYYY-MM ফরম্যাটে হতে হবে।' : 'Billing month must be in YYYY-MM format.');
      return;
    }

    setSaving(true);
    try {
      const officerRole = isSuperAdmin
        ? 'super_admin'
        : isAdmin
          ? 'admin'
          : profile?.role || 'manager';
      const issued = await recordManualDeposit({
        member: {
          uid: selectedMember.uid,
          fullName: selectedMember.fullName,
          memberId: selectedMember.memberId ?? null,
        },
        amount: totalWithLateFee,
        baseAmount: numAmount,
        lateFee: appliedLateFee,
        overdueMonths: lateFeeInfo.overdueMonths,
        lateFeeWaived: Boolean(lateFeeInfo.isOverdue && waiveLateFee),
        lateFeeWaiveReason: lateFeeInfo.isOverdue && waiveLateFee ? waiveReason.trim() || 'Waived by officer' : null,
        method,
        billingMonth,
        date,
        note,
        officerUid: firebaseUser.uid,
        officerName: profile?.fullName || (isAdmin ? 'Admin' : 'Manager'),
        officerRole,
      });
      setReceiptNumber(issued);
      onSuccess?.(issued);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : lang === 'bn'
            ? 'জমা সংরক্ষণ করা যায়নি।'
            : 'Could not save deposit entry.'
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
      aria-label={lang === 'bn' ? 'ক্যাশ / জমা এন্ট্রি' : 'Add Deposit / Manual Entry'}
    >
      {/* Top Bar */}
      <div className="shrink-0 bg-[#064e3b] text-white px-4 pt-safe-top pb-3.5 shadow-md flex items-center justify-between gap-3 border-b border-[#d4af37]/40">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#d4af37]/20 border border-[#d4af37]/50 flex items-center justify-center shrink-0">
            <Banknote className="w-5 h-5 text-[#f5c646]" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-extrabold truncate">
              {lang === 'bn' ? 'ক্যাশ / জমা এন্ট্রি' : 'Add Deposit / Manual Entry'}
            </h2>
            <p className="text-[11px] text-emerald-100/80 truncate">
              {lang === 'bn'
                ? 'অটো রসিদ, লেজার আপডেট ও সদস্যকে নোটিফিকেশন'
                : 'Auto receipt, fund ledger & member push alert'}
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

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto overscroll-contain px-4 pt-4 pb-36">
        <div className="max-w-lg mx-auto">
          {receiptNumber ? (
            <div className="bg-white dark:bg-[#0d1f18] rounded-2xl border border-emerald-200 dark:border-emerald-800/70 p-6 text-center shadow-sm space-y-4">
              <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-9 h-9" />
              </div>
              <div>
                <h3 className="text-lg font-extrabold text-emerald-900 dark:text-emerald-200">
                  {lang === 'bn' ? 'জমা সফলভাবে সংরক্ষিত হয়েছে!' : 'Deposit Recorded Successfully!'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {selectedMember?.fullName} ({selectedMember?.memberId || '—'})
                </p>
              </div>
              <div className="bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-xl p-4 space-y-1.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">{lang === 'bn' ? 'রসিদ নং' : 'Receipt No.'}</span>
                  <span className="font-mono font-extrabold text-emerald-800 dark:text-emerald-300">{receiptNumber}</span>
                </div>
                {lateFeeInfo.isOverdue && (
                  <>
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-slate-400">{lang === 'bn' ? 'মূল কিস্তি' : 'Base Amount'}</span>
                      <span className="font-semibold tabular-nums">{formatCurrency(Number(amount), currency, lang)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-slate-400">
                        {lang === 'bn' ? 'বিলম্ব জরিমানা' : 'Late Fee'}
                      </span>
                      <span className={`font-semibold tabular-nums ${waiveLateFee ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                        {waiveLateFee
                          ? (lang === 'bn' ? '৳০ (মওকুফ)' : '৳0 (Waived)')
                          : formatCurrency(appliedLateFee, currency, lang)}
                      </span>
                    </div>
                  </>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">{lang === 'bn' ? 'মোট পরিমাণ' : 'Total Amount'}</span>
                  <span className="font-extrabold tabular-nums">{formatCurrency(totalWithLateFee, currency, lang)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">{lang === 'bn' ? 'মাধ্যম' : 'Method'}</span>
                  <span className="font-bold uppercase">{method}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">{lang === 'bn' ? 'মাস' : 'Billing Month'}</span>
                  <span className="font-bold">{billingMonth}</span>
                </div>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {lang === 'bn'
                  ? 'ফান্ড লেজার ও সদস্যের ব্যক্তিগত জমা আপডেট হয়েছে এবং নোটিফিকেশন পাঠানো হয়েছে। (ব্যক্তিগত জমা অন্য সদস্যদের কাছে গোপন থাকবে।)'
                  : 'Fund Ledger & member totals are updated, and a push notification has been sent. Individual deposit stays private from other members.'}
              </p>
              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={handleResetForAnother}
                  className="flex-1 py-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-sm font-bold active:scale-[0.98]"
                >
                  {lang === 'bn' ? 'আরও এন্ট্রি দিন' : 'Add Another'}
                </button>
                <button
                  type="button"
                  onClick={handleClose}
                  className="flex-1 py-3 rounded-xl bg-[#064e3b] text-white text-sm font-extrabold active:scale-[0.98]"
                >
                  {lang === 'bn' ? 'সম্পন্ন' : 'Done'}
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {/* Searchable Member Selector */}
              <div className="bg-white dark:bg-[#0d1f18] rounded-2xl border border-slate-200 dark:border-emerald-900/70 p-4 space-y-2.5">
                <label className="text-xs font-extrabold text-slate-700 dark:text-emerald-100 flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  {lang === 'bn' ? 'যাচাইকৃত সদস্য নির্বাচন করুন *' : 'Select Verified Member *'}
                </label>

                <div className="relative">
                  <div className="flex items-center gap-2 border border-slate-200 dark:border-emerald-800 rounded-xl bg-slate-50 dark:bg-[#071510] px-3 py-2.5">
                    <Search className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      type="text"
                      value={
                        dropdownOpen
                          ? searchTerm
                          : selectedMember
                            ? `${selectedMember.fullName}${selectedMember.memberId ? ` (${selectedMember.memberId})` : ''}`
                            : searchTerm
                      }
                      onFocus={() => {
                        setDropdownOpen(true);
                        if (selectedMember) setSearchTerm('');
                      }}
                      onChange={(e) => {
                        setSearchTerm(e.target.value);
                        setDropdownOpen(true);
                      }}
                      placeholder={
                        loadingMembers
                          ? lang === 'bn'
                            ? 'সদস্য লোড হচ্ছে...'
                            : 'Loading members...'
                          : lang === 'bn'
                            ? 'নাম বা সদস্য আইডি লিখে খুঁজুন...'
                            : 'Search by name or Member ID...'
                      }
                      className="w-full bg-transparent text-sm focus:outline-none placeholder:text-slate-400"
                    />
                    {selectedMember && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedUid('');
                          setSearchTerm('');
                          setDropdownOpen(true);
                        }}
                        className="text-slate-400 hover:text-slate-600 p-0.5"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {dropdownOpen && (
                    <div className="mt-1.5 max-h-56 overflow-y-auto rounded-xl border border-slate-200 dark:border-emerald-800 bg-white dark:bg-[#091812] shadow-lg divide-y divide-slate-100 dark:divide-emerald-900/50">
                      {loadingMembers ? (
                        <div className="p-4 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                          <Loader2 className="w-4 h-4 animate-spin" />
                          {lang === 'bn' ? 'লোড হচ্ছে...' : 'Loading...'}
                        </div>
                      ) : filteredMembers.length === 0 ? (
                        <div className="p-4 text-center text-xs text-slate-500">
                          {lang === 'bn' ? 'কোনো সদস্য পাওয়া যায়নি।' : 'No verified members found.'}
                        </div>
                      ) : (
                        filteredMembers.map((m) => {
                          const isSelected = m.uid === selectedUid;
                          return (
                            <button
                              key={m.uid}
                              type="button"
                              onClick={() => {
                                setSelectedUid(m.uid);
                                setSearchTerm('');
                                setDropdownOpen(false);
                              }}
                              className={`w-full text-left px-3 py-2.5 flex items-center justify-between gap-2 transition ${
                                isSelected
                                  ? 'bg-emerald-50 dark:bg-emerald-900/40'
                                  : 'hover:bg-slate-50 dark:hover:bg-emerald-950/60'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-bold truncate">{m.fullName}</p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {m.memberId || '—'}
                                  {m.role === 'manager' ? ' · Manager' : ''}
                                </p>
                              </div>
                              {isSelected && (
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Amount & Method */}
              <div className="bg-white dark:bg-[#0d1f18] rounded-2xl border border-slate-200 dark:border-emerald-900/70 p-4 space-y-4">
                <div>
                  <label className="text-xs font-extrabold text-slate-700 dark:text-emerald-100 block mb-1.5">
                    {lang === 'bn' ? 'পরিমাণ (৳) *' : 'Amount (৳) *'}
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-base font-extrabold text-emerald-700 dark:text-emerald-400">
                      ৳
                    </span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min="1"
                      step="any"
                      required
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      placeholder="1000"
                      className="w-full pl-9 pr-4 py-3 rounded-xl border border-slate-200 dark:border-emerald-800 bg-slate-50 dark:bg-[#071510] text-lg font-extrabold focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-extrabold text-slate-700 dark:text-emerald-100 block mb-2">
                    {lang === 'bn' ? 'পেমেন্ট মাধ্যম *' : 'Payment Method *'}
                  </label>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {METHODS.map((m) => {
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
              </div>

              {/* Billing Month & Date */}
              <div className="bg-white dark:bg-[#0d1f18] rounded-2xl border border-slate-200 dark:border-emerald-900/70 p-4 grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-extrabold text-slate-700 dark:text-emerald-100 flex items-center gap-1 mb-1.5">
                    <Calendar className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    {lang === 'bn' ? 'মাস (YYYY-MM) *' : 'Billing Month *'}
                  </label>
                  <input
                    type="month"
                    required
                    value={billingMonth}
                    onChange={(e) => setBillingMonth(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-emerald-800 bg-slate-50 dark:bg-[#071510] text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="text-xs font-extrabold text-slate-700 dark:text-emerald-100 block mb-1.5">
                    {lang === 'bn' ? 'তারিখ *' : 'Date *'}
                  </label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-emerald-800 bg-slate-50 dark:bg-[#071510] text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

              {/* Automatic Late Fee Enforcement (Rule 3) */}
              {lateFeeInfo.isOverdue && (
                <div className="bg-amber-50 dark:bg-amber-950/40 rounded-2xl border border-amber-300/80 dark:border-amber-800 p-4 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2 font-extrabold text-amber-900 dark:text-amber-200">
                    <span>
                      {lang === 'bn'
                        ? `বিলম্ব জরিমানা (${policySettings.lateFeePercent}% × ${lateFeeInfo.overdueMonths} মাস)`
                        : `Late Fee (${policySettings.lateFeePercent}% × ${lateFeeInfo.overdueMonths} mo)`}
                    </span>
                    <span className="tabular-nums">
                      {waiveLateFee ? '৳0 (Waived)' : `৳${lateFeeInfo.lateFee}`}
                    </span>
                  </div>
                  <div className="flex justify-between text-[11px] text-amber-800 dark:text-amber-300">
                    <span>{lang === 'bn' ? 'মূল কিস্তি' : 'Base Amount'}</span>
                    <span className="font-bold tabular-nums">৳{Number(amount) || 0}</span>
                  </div>
                  <div className="flex justify-between text-xs font-extrabold text-emerald-900 dark:text-emerald-200 border-t border-amber-300/50 dark:border-amber-800 pt-1.5">
                    <span>{lang === 'bn' ? 'মোট প্রদেয়' : 'Total Payable'}</span>
                    <span className="tabular-nums">৳{totalWithLateFee}</span>
                  </div>
                  <label className="flex items-center gap-2 pt-1 cursor-pointer font-semibold text-amber-900 dark:text-amber-200">
                    <input
                      type="checkbox"
                      checked={waiveLateFee}
                      onChange={(e) => setWaiveLateFee(e.target.checked)}
                      className="w-4 h-4 accent-emerald-700 rounded"
                    />
                    <span>{lang === 'bn' ? 'জরিমানা মওকুফ করুন (Waive Fine)' : 'Waive late fee'}</span>
                  </label>
                  {waiveLateFee && (
                    <input
                      value={waiveReason}
                      onChange={(e) => setWaiveReason(e.target.value)}
                      placeholder={lang === 'bn' ? 'মওকুফের কারণ লিখুন...' : 'Reason for waiving late fee...'}
                      className="w-full px-3 py-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-[#071510] text-xs"
                    />
                  )}
                </div>
              )}

              {/* Optional Note */}
              <div className="bg-white dark:bg-[#0d1f18] rounded-2xl border border-slate-200 dark:border-emerald-900/70 p-4 space-y-1.5">
                <label className="text-xs font-extrabold text-slate-700 dark:text-emerald-100 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  {lang === 'bn' ? 'নোট / রেফারেন্স (ঐচ্ছিক)' : 'Note / Reference (Optional)'}
                </label>
                <textarea
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={lang === 'bn' ? 'যেমন: হাতে নগদ গ্রহণ করা হয়েছে' : 'e.g., Hand cash received / TrxID'}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-emerald-800 bg-slate-50 dark:bg-[#071510] text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div className="p-3 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200/70 dark:border-emerald-900 text-[11px] text-emerald-900 dark:text-emerald-200 leading-relaxed">
                {lang === 'bn'
                  ? 'গোপনীয়তা সুরক্ষা: এই জমা ফান্ড লেজারে "সদস্য জমা" হিসেবে মোট তহবিলে যোগ হবে। অন্য সাধারণ সদস্যরা কার কত জমা হয়েছে তা দেখতে পারবে না।'
                  : 'Privacy Protected: Added to the Fund Ledger anonymously as "Member Deposit" so only the organization grand total is public.'}
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full py-3.5 rounded-2xl bg-[#064e3b] hover:bg-[#043d2e] text-white font-extrabold text-sm shadow-md flex items-center justify-center gap-2 disabled:opacity-60 active:scale-[0.98] transition"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {lang === 'bn' ? 'সংরক্ষণ হচ্ছে...' : 'Saving Entry...'}
                  </>
                ) : (
                  <>
                    <Banknote className="w-4 h-4 text-[#f5c646]" />
                    {lang === 'bn' ? 'জমা সংরক্ষণ ও রসিদ তৈরি করুন' : 'Save Deposit & Issue Receipt'}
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
