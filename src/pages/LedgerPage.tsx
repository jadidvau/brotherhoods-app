import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Banknote,
  Lock,
  Plus,
  Wallet,
  X,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import {
  addDoc,
  collection,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  limit,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import { EmptyState } from '../components/EmptyState';
import { MembersOnlyGate } from '../components/MembersOnlyGate';
import { CardSkeleton } from '../components/Skeletons';
import { ManualDepositSheet } from '../components/ManualDepositSheet';
import { safeFileName, uploadFileToStorage } from '../services/storageService';
import type { AppRoute, LedgerEntry, LoanRequest } from '../types';
import {
  formatCurrency,
  LEDGER_CATEGORIES,
  LEDGER_CATEGORIES_BN,
} from '../utils/format';
import { formatFriendlyError } from '../utils/firestoreErrors';

export function LedgerPage({ navigate }: { navigate: (r: AppRoute) => void }) {
  const { firebaseUser, isAdmin, isFinanceOfficer, isActiveMember, orgSettings } = useAuth();
  const { lang, t } = useLanguage();
  const { showToast } = useToast();

  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [loans, setLoans] = useState<LoanRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'income' | 'expense'>('all');
  const [showAdd, setShowAdd] = useState(false);
  const [showManualDeposit, setShowManualDeposit] = useState(false);

  // Add form state
  const [type, setType] = useState<'income' | 'expense'>('expense');
  const [title, setTitle] = useState('');
  const [titleBn, setTitleBn] = useState('');
  const [category, setCategory] = useState<string>(LEDGER_CATEGORIES[2]);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [responsiblePerson, setResponsiblePerson] = useState('');
  const [notes, setNotes] = useState('');
  const [voucherFile, setVoucherFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  const canView = isAdmin || (isActiveMember && orgSettings?.ledgerVisibleToMembers !== false);

  useEffect(() => {
    if (!db || !canView) {
      setLoading(false);
      return;
    }
    const unsub = onSnapshot(
      query(collection(db, 'ledger_entries'), orderBy('date', 'desc'), limit(200)),
      (snap) => {
        setEntries(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LedgerEntry, 'id'>) })));
        setLoading(false);
      },
      () => setLoading(false)
    );
    const unsubLoans = onSnapshot(
      query(collection(db, 'loan_requests'), limit(200)),
      (snap) => {
        setLoans(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LoanRequest, 'id'>) })));
      },
      () => setLoans([])
    );
    return () => {
      unsub();
      unsubLoans();
    };
  }, [canView]);

  const totals = useMemo(() => {
    let income = 0;
    let totalCollected = 0;
    let expense = 0;
    for (const e of entries) {
      const amt = Number(e.amount || 0);
      if (e.type === 'income') {
        income += amt;
        if (e.category !== 'Loan Repayment') totalCollected += amt;
      } else {
        expense += amt;
      }
    }
    const totalLoansOut = loans
      .filter((l) => l.status === 'disbursed' || l.status === 'completed')
      .reduce((s, l) => s + Number(l.amount || 0), 0);
    const totalRepaid = loans
      .filter((l) => l.status === 'disbursed' || l.status === 'completed')
      .reduce((s, l) => s + Number(l.paidAmount || 0), 0);
    return { income, totalCollected, expense, totalLoansOut, totalRepaid, balance: income - expense };
  }, [entries, loans]);

  const chartData = useMemo(() => {
    const map: Record<string, number> = {};
    for (const e of entries) {
      map[e.category] = (map[e.category] || 0) + Number(e.amount || 0);
    }
    return Object.entries(map).map(([cat, total]) => ({
      name: lang === 'bn' ? LEDGER_CATEGORIES_BN[cat] || cat : cat,
      total,
    }));
  }, [entries, lang]);

  const filtered = filter === 'all' ? entries : entries.filter((e) => e.type === filter);
  const currency = orgSettings?.currency || '৳';

  if (!firebaseUser || !isActiveMember) {
    return <MembersOnlyGate navigate={navigate} title={t('ledger')} showBack />;
  }

  if (!canView) {
    return (
      <div className="p-5 pt-10">
        <EmptyState icon={Lock} title={t('ledgerHidden')} />
      </div>
    );
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !firebaseUser?.uid) return;
    setSaving(true);
    try {
      let voucherUrl: string | null = null;
      if (voucherFile) {
        try {
          voucherUrl = await uploadFileToStorage(`vouchers/${safeFileName(voucherFile.name)}`, voucherFile);
        } catch {
          // non-fatal
        }
      }
      await addDoc(collection(db, 'ledger_entries'), {
        type,
        title: title.trim(),
        titleBn: titleBn.trim() || title.trim(),
        category,
        amount: Number(amount),
        date,
        responsiblePerson: responsiblePerson.trim(),
        notes: notes.trim(),
        voucherUrl,
        createdBy: firebaseUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      showToast(t('ledgerSaved'), 'success');
      setShowAdd(false);
      setTitle('');
      setTitleBn('');
      setAmount('');
      setResponsiblePerson('');
      setNotes('');
      setVoucherFile(null);
    } catch (err) {
      showToast(formatFriendlyError(err, lang, 'Save failed.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-4 pb-8 space-y-5 animate-fade-up">
      <div className="flex items-center justify-between gap-2">
        <button
          onClick={() => navigate('home')}
          className="min-h-[40px] px-2 -ml-2 rounded-xl flex items-center gap-1 text-sm font-medium text-slate-600 dark:text-slate-300"
        >
          <ArrowLeft className="w-4 h-4" />
          {t('back')}
        </button>
        <h1 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
          {t('fundLedgerTitle')}
        </h1>
        <div className="flex items-center gap-1.5 shrink-0">
          {isFinanceOfficer && (
            <button
              onClick={() => setShowManualDeposit(true)}
              className="min-h-[38px] px-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-emerald-950 text-xs font-bold flex items-center gap-1"
            >
              <Banknote className="w-3.5 h-3.5" />
              {lang === 'bn' ? 'জমা' : 'Deposit'}
            </button>
          )}
          {isAdmin && (
            <button
              onClick={() => setShowAdd(true)}
              className="min-h-[38px] px-3 rounded-xl bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              {t('addEntry')}
            </button>
          )}
        </div>
      </div>

      {/* Balance Hero (4 Public KPIs) */}
      <div className="rounded-3xl bg-emerald-royal-gradient text-white p-5 space-y-4">
        <div>
          <div className="text-xs text-emerald-100/80">
            {lang === 'bn' ? 'বর্তমান নিট ব্যালেন্স' : 'Available Net Balance'}
          </div>
          <div className="text-2xl font-bold tabular-nums mt-0.5">
            {formatCurrency(totals.balance, currency, lang)}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 pt-3 border-t border-white/15">
          <div>
            <div className="text-[11px] text-emerald-100/80 flex items-center gap-1">
              <ArrowDownLeft className="w-3.5 h-3.5 text-amber-300" />
              {lang === 'bn' ? 'মোট জমা ফান্ড' : 'Total Collected'}
            </div>
            <div className="text-base font-bold tabular-nums">
              {formatCurrency(totals.totalCollected, currency, lang)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-emerald-100/80 flex items-center gap-1">
              <ArrowUpRight className="w-3.5 h-3.5 text-rose-300" />
              {lang === 'bn' ? 'মোট ধার দেওয়া' : 'Total Loans Out'}
            </div>
            <div className="text-base font-bold tabular-nums">
              {formatCurrency(totals.totalLoansOut, currency, lang)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-emerald-100/80 flex items-center gap-1">
              <ArrowDownLeft className="w-3.5 h-3.5 text-sky-300" />
              {lang === 'bn' ? 'মোট পরিশোধিত' : 'Total Repaid'}
            </div>
            <div className="text-base font-bold tabular-nums">
              {formatCurrency(totals.totalRepaid, currency, lang)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-emerald-100/80 flex items-center gap-1">
              <ArrowUpRight className="w-3.5 h-3.5 text-orange-300" />
              {t('totalSpent')}
            </div>
            <div className="text-base font-bold tabular-nums">
              {formatCurrency(totals.expense, currency, lang)}
            </div>
          </div>
        </div>
      </div>

      {/* Category Chart */}
      {chartData.length > 0 && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3 overflow-x-hidden">
          <h2 className="text-xs font-bold text-slate-700 dark:text-slate-200">
            {t('categoryBreakdown')}
          </h2>
          <div className="h-44 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} angle={-18} textAnchor="end" height={45} />
                <YAxis tick={{ fontSize: 10 }} width={40} />
                <Tooltip />
                <Bar dataKey="total" fill="#065F46" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Filter Tabs */}
      <div className="flex gap-1.5 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-xl">
        {(['all', 'income', 'expense'] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setFilter(tab)}
            className={`flex-1 min-h-[36px] rounded-lg text-xs font-semibold transition-colors ${
              filter === tab
                ? 'bg-white dark:bg-slate-900 text-emerald-900 dark:text-emerald-300 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {t(tab)}
          </button>
        ))}
      </div>

      {/* Entries */}
      {loading ? (
        <CardSkeleton rows={3} />
      ) : filtered.length === 0 ? (
        <EmptyState icon={Wallet} title={t('noLedgerEntries')} />
      ) : (
        <div className="space-y-2.5">
          {filtered.map((entry) => {
            // Strict deposit privacy: mask any individual deposit metadata for non-admins (including legacy entries)
            const isPrivateDep =
              entry.isPrivateDeposit === true ||
              entry.category === 'Deposit' ||
              entry.category === 'Installments';
            const maskDetails = isPrivateDep && !isAdmin;
            const displayTitle = maskDetails
              ? lang === 'bn'
                ? 'সদস্য জমা'
                : 'Member Deposit'
              : lang === 'bn'
                ? entry.titleBn || entry.title
                : entry.title;
            const displayPerson = maskDetails ? '' : entry.responsiblePerson || '';

            return (
              <div
                key={entry.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {displayTitle}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {lang === 'bn' ? LEDGER_CATEGORIES_BN[entry.category] || entry.category : entry.category} · {entry.date}
                  </div>
                  {displayPerson && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {displayPerson}
                    </div>
                  )}
                </div>
                <div
                  className={`text-sm font-bold tabular-nums shrink-0 ${
                    entry.type === 'income'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {entry.type === 'income' ? '+' : '-'}
                  {formatCurrency(entry.amount, currency, lang)}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm">
          <form
            onSubmit={handleSave}
            className="w-full max-w-[460px] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 space-y-3 animate-sheet-up max-h-[90dvh] overflow-y-auto pb-safe"
          >
            <div className="flex items-center justify-between mb-1">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('addEntry')}</h2>
              <button type="button" onClick={() => setShowAdd(false)} className="p-2 rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(['income', 'expense'] as const).map((tp) => (
                <button
                  key={tp}
                  type="button"
                  onClick={() => setType(tp)}
                  className={`min-h-[42px] rounded-xl text-xs font-bold border ${
                    type === tp
                      ? 'bg-emerald-800 text-white border-emerald-800'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {t(tp)}
                </button>
              ))}
            </div>
            <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title (English)" className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input value={titleBn} onChange={(e) => setTitleBn(e.target.value)} placeholder="Title (Bangla)" className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm">
              {LEDGER_CATEGORIES.map((c) => (
                <option key={c} value={c}>{lang === 'bn' ? LEDGER_CATEGORIES_BN[c] || c : c}</option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input required type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount" className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
              <input required type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            </div>
            <input value={responsiblePerson} onChange={(e) => setResponsiblePerson(e.target.value)} placeholder="Responsible Person" className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (optional)" rows={2} className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input type="file" accept="image/*" onChange={(e) => setVoucherFile(e.target.files?.[0] ?? null)} className="text-xs text-slate-600 dark:text-slate-300" />
            <button type="submit" disabled={saving} className="w-full min-h-[46px] rounded-2xl bg-emerald-800 text-white text-sm font-semibold">
              {saving ? t('loading') : t('save')}
            </button>
          </form>
        </div>
      )}
      <ManualDepositSheet
        isOpen={showManualDeposit}
        onClose={() => setShowManualDeposit(false)}
      />
    </div>
  );
}
