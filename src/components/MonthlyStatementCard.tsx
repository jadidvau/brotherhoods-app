import { useEffect, useMemo, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  Loader2,
  Lock,
  Shield,
  Users,
  Wallet,
} from 'lucide-react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../config/firebase';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import {
  downloadAdminMonthlyReportPdf,
  downloadPersonalStatementPdf,
} from '../services/pdfService';
import type { InstallmentRecord, LedgerEntry, LoanRequest } from '../types';
import { formatCurrency, toLocalDigits } from '../utils/format';
import { formatBillingMonth, getCurrentBillingMonth } from '../utils/loanUtils';
import { calculateLoanDueAndPenalty } from '../utils/policyUtils';

export function MonthlyStatementCard() {
  const { firebaseUser, profile, isAdmin, isActiveMember, orgSettings, policySettings } = useAuth();
  const { lang } = useLanguage();
  const { showToast } = useToast();
  const currency = orgSettings?.currency || '৳';

  const [selectedMonth, setSelectedMonth] = useState<string>(() => getCurrentBillingMonth());
  const [viewMode, setViewMode] = useState<'personal' | 'org'>('personal');
  const [deposits, setDeposits] = useState<InstallmentRecord[]>([]);
  const [loans, setLoans] = useState<LoanRequest[]>([]);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [publicLoans, setPublicLoans] = useState<LoanRequest[]>([]);
  const [generatingPdf, setGeneratingPdf] = useState(false);

  // Strict privacy: regular members query ONLY their own records; admins may inspect org totals
  useEffect(() => {
    if (!db || !firebaseUser?.uid || !isActiveMember) {
      setDeposits([]);
      setLoans([]);
      return;
    }
    const firestore = db;
    const isOrgView = isAdmin && viewMode === 'org';

    const depQuery = isOrgView
      ? query(collection(firestore, 'installments'), where('status', '==', 'paid'), limit(500))
      : query(
          collection(firestore, 'installments'),
          where('uid', '==', firebaseUser.uid),
          where('status', '==', 'paid'),
          limit(300)
        );

    const loanQuery = isOrgView
      ? query(collection(firestore, 'loan_requests'), limit(200))
      : query(
          collection(firestore, 'loan_requests'),
          where('memberUid', '==', firebaseUser.uid),
          limit(50)
        );

    const unsubDep = onSnapshot(
      depQuery,
      (snap) => {
        setDeposits(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InstallmentRecord, 'id'>) })));
      },
      () => setDeposits([])
    );

    const unsubLoans = onSnapshot(
      loanQuery,
      (snap) => {
        setLoans(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LoanRequest, 'id'>) })));
      },
      () => setLoans([])
    );

    const unsubLedger = onSnapshot(
      query(collection(firestore, 'ledger_entries'), limit(400)),
      (snap) => {
        setLedger(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LedgerEntry, 'id'>) })));
      },
      () => setLedger([])
    );

    const unsubPublicLoans = onSnapshot(
      query(collection(firestore, 'loan_requests'), limit(200)),
      (snap) => {
        setPublicLoans(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LoanRequest, 'id'>) })));
      },
      () => setPublicLoans([])
    );

    return () => {
      unsubDep();
      unsubLoans();
      unsubLedger();
      unsubPublicLoans();
    };
  }, [firebaseUser?.uid, isActiveMember, isAdmin, viewMode]);

  const orgSummary = useMemo(() => {
    let totalCollected = 0;
    let totalIncome = 0;
    let totalExpense = 0;
    for (const e of ledger) {
      const amt = Number(e.amount || 0);
      if (e.type === 'income') {
        totalIncome += amt;
        if (e.category !== 'Loan Repayment') totalCollected += amt;
      } else {
        totalExpense += amt;
      }
    }
    const totalLoanDisbursed = publicLoans
      .filter((l) => l.status === 'disbursed' || l.status === 'completed')
      .reduce((s, l) => s + Number(l.amount || 0), 0);
    const totalLoanRepaid = publicLoans
      .filter((l) => l.status === 'disbursed' || l.status === 'completed')
      .reduce((s, l) => s + Number(l.paidAmount || 0), 0);
    return {
      totalCollected,
      totalLoanDisbursed,
      totalLoanRepaid,
      availableBalance: totalIncome - totalExpense,
    };
  }, [ledger, publicLoans]);

  const monthKeyOf = (rec: InstallmentRecord) =>
    rec.billingMonth || `${rec.year}-${String(rec.month).padStart(2, '0')}`;

  const monthDeposits = useMemo(
    () => deposits.filter((d) => monthKeyOf(d) === selectedMonth),
    [deposits, selectedMonth]
  );

  const monthlySum = useMemo(
    () => monthDeposits.reduce((sum, d) => sum + Number(d.amount || 0), 0),
    [monthDeposits]
  );

  const cumulativeSum = useMemo(
    () => deposits.reduce((sum, d) => sum + Number(d.amount || 0), 0),
    [deposits]
  );

  const activeLoanBalance = useMemo(
    () =>
      loans
        .filter((l) => l.status === 'disbursed')
        .reduce((sum, l) => sum + Number(l.remainingBalance || 0), 0),
    [loans]
  );

  const memberBreakdown = useMemo(() => {
    if (!isAdmin || viewMode !== 'org') return [];
    const map = new Map<
      string,
      { memberName: string; memberId: string; monthPaid: number; cumulativePaid: number; loanBalance: number }
    >();
    deposits.forEach((d) => {
      const uid = d.memberUid || d.uid;
      const cur = map.get(uid) || {
        memberName: d.memberName || 'Member',
        memberId: d.memberId || '—',
        monthPaid: 0,
        cumulativePaid: 0,
        loanBalance: 0,
      };
      const amt = Number(d.amount || 0);
      cur.cumulativePaid += amt;
      if (monthKeyOf(d) === selectedMonth) cur.monthPaid += amt;
      if (d.memberName && cur.memberName === 'Member') cur.memberName = d.memberName;
      if (d.memberId && cur.memberId === '—') cur.memberId = d.memberId;
      map.set(uid, cur);
    });
    loans
      .filter((l) => l.status === 'disbursed')
      .forEach((l) => {
        const cur = map.get(l.memberUid) || {
          memberName: l.memberName || 'Member',
          memberId: l.memberId || '—',
          monthPaid: 0,
          cumulativePaid: 0,
          loanBalance: 0,
        };
        cur.loanBalance += Number(l.remainingBalance || 0);
        map.set(l.memberUid, cur);
      });
    return Array.from(map.values()).sort((a, b) => b.cumulativePaid - a.cumulativePaid);
  }, [isAdmin, viewMode, deposits, loans, selectedMonth]);

  if (!firebaseUser || !profile || !isActiveMember) return null;

  const handleDownloadPdf = async () => {
    if (generatingPdf) return;
    setGeneratingPdf(true);
    try {
      const lateFeesCollected = monthDeposits.reduce(
        (sum, d) => sum + (d.lateFeeWaived ? 0 : Number(d.lateFee || 0)),
        0
      );
      const overdueLoanPenalties = publicLoans.reduce(
        (sum, l) => sum + calculateLoanDueAndPenalty(l, policySettings).penaltyAmount,
        0
      );
      const res =
        isAdmin && viewMode === 'org'
          ? await downloadAdminMonthlyReportPdf({
              org: orgSettings,
              policy: policySettings,
              billingMonth: selectedMonth,
              grandMonthlyTotal: monthlySum,
              grandCumulativeTotal: orgSummary.totalCollected || cumulativeSum,
              activeLoanTotal: activeLoanBalance,
              totalLoanDisbursed: orgSummary.totalLoanDisbursed,
              totalLoanRepaid: orgSummary.totalLoanRepaid,
              availableNetBalance: orgSummary.availableBalance,
              lateFeesCollected,
              overdueLoanPenalties,
              rows: memberBreakdown,
              loanRows: publicLoans.map((l) => {
                const dueInfo = calculateLoanDueAndPenalty(l, policySettings);
                return {
                  memberName: l.memberName,
                  memberId: l.memberId || '—',
                  amount: Number(l.amount || 0),
                  paid: Number(l.paidAmount || 0),
                  remaining: Number(l.remainingBalance || 0),
                  status: l.status,
                  dueDate: dueInfo.dueDateStr || l.dueDate || undefined,
                  overduePenalty: dueInfo.penaltyAmount,
                  penaltyWaived: dueInfo.penaltyWaived,
                };
              }),
              lang,
            })
          : await downloadPersonalStatementPdf({
              member: profile,
              org: orgSettings,
              policy: policySettings,
              billingMonth: selectedMonth,
              monthlyDeposits: monthlySum,
              cumulativeDeposits: cumulativeSum,
              loanBalance: activeLoanBalance,
              deposits: monthDeposits.map((d) => ({
                dateLabel: d.date || formatBillingMonth(monthKeyOf(d), 'en'),
                amount: Number(d.amount || 0),
                lateFee: Number(d.lateFee || 0),
                lateFeeWaived: Boolean(d.lateFeeWaived),
                receiptNumber: d.receiptNumber,
                method: d.method || (d.isManualEntry ? 'CASH' : 'ONLINE'),
                note: d.note || undefined,
              })),
              loans: loans.map((l) => {
                const dueInfo = calculateLoanDueAndPenalty(l, policySettings);
                return {
                  loanId: l.id || 'LOAN',
                  amount: Number(l.amount || 0),
                  paid: Number(l.paidAmount || 0),
                  remaining: Number(l.remainingBalance || 0),
                  status: l.status,
                  durationMonths: l.durationMonths,
                  reason: l.reason,
                  dueDate: dueInfo.dueDateStr || l.dueDate || undefined,
                  overduePenalty: dueInfo.penaltyAmount,
                  penaltyWaived: dueInfo.penaltyWaived,
                };
              }),
              orgSummary,
              lang,
            });

      showToast(
        lang === 'bn'
          ? `PDF সংরক্ষিত হয়েছে: ${res.filename}`
          : `PDF saved: ${res.filename}`,
        'success'
      );
    } catch {
      showToast(
        lang === 'bn' ? 'PDF তৈরি করা যায়নি।' : 'Could not generate statement PDF.',
        'error'
      );
    } finally {
      setGeneratingPdf(false);
    }
  };

  return (
    <div className="rounded-3xl bg-white dark:bg-slate-900 border border-amber-400/35 dark:border-amber-500/30 shadow-sm overflow-hidden">
      {/* Header */}
      <div className="bg-emerald-royal-gradient px-4 py-3.5 text-white flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'ডিজিটাল কন্ট্রিবিউশন কার্ড' : 'Digital Contribution Card'}</span>
          </div>
          <h2 className="text-sm font-bold truncate mt-0.5">
            {lang === 'bn' ? 'আমার মাসিক স্টেটমেন্ট' : 'My Monthly Statement'}
          </h2>
        </div>
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/12 text-[10px] font-semibold text-emerald-100 shrink-0">
          <Lock className="w-3 h-3 text-amber-300" />
          {viewMode === 'org' && isAdmin
            ? lang === 'bn' ? 'অ্যাডমিন রিপোর্ট' : 'Org View'
            : lang === 'bn' ? 'ব্যক্তিগত' : 'Private'}
        </span>
      </div>

      <div className="p-4 space-y-3.5">
        {/* Admin Toggle (Personal vs All Members) */}
        {isAdmin && (
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setViewMode('personal')}
              className={`min-h-[34px] rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                viewMode === 'personal'
                  ? 'bg-white dark:bg-slate-900 text-emerald-800 dark:text-amber-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Wallet className="w-3.5 h-3.5" />
              {lang === 'bn' ? 'আমার হিসাব' : 'My Statement'}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('org')}
              className={`min-h-[34px] rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                viewMode === 'org'
                  ? 'bg-white dark:bg-slate-900 text-emerald-800 dark:text-amber-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              {lang === 'bn' ? 'সকল সদস্য' : 'All Members'}
            </button>
          </div>
        )}

        {/* Member ID + Month Selector */}
        <div className="flex items-center justify-between gap-2">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-data truncate">
            {viewMode === 'org' && isAdmin
              ? `${toLocalDigits(memberBreakdown.length, lang)} ${lang === 'bn' ? 'জন সদস্য' : 'members'}`
              : `ID: ${profile.memberId || 'PENDING'}`}
          </div>
          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => {
              if (e.target.value) setSelectedMonth(e.target.value);
            }}
            className="min-h-[34px] px-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100"
          />
        </div>

        {/* Auto-Summed KPIs */}
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/70 dark:border-emerald-800/60 p-2.5">
            <div className="text-[10px] font-semibold text-emerald-800 dark:text-emerald-300 truncate">
              {formatBillingMonth(selectedMonth, lang)}
            </div>
            <div className="text-sm font-bold text-emerald-900 dark:text-emerald-100 tabular-nums mt-0.5 truncate">
              {formatCurrency(monthlySum, currency, lang)}
            </div>
          </div>
          <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700 p-2.5">
            <div className="text-[10px] font-semibold text-slate-600 dark:text-slate-400 truncate">
              {lang === 'bn' ? 'মোট জমা' : 'Grand Total'}
            </div>
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5 truncate">
              {formatCurrency(cumulativeSum, currency, lang)}
            </div>
          </div>
          <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-800/60 p-2.5">
            <div className="text-[10px] font-semibold text-amber-800 dark:text-amber-300 truncate">
              {lang === 'bn' ? 'ঋণ বাকি' : 'Loan Bal.'}
            </div>
            <div
              className={`text-sm font-bold tabular-nums mt-0.5 truncate ${
                activeLoanBalance > 0
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-emerald-800 dark:text-emerald-300'
              }`}
            >
              {formatCurrency(activeLoanBalance, currency, lang)}
            </div>
          </div>
        </div>

        {/* Admin Org Breakdown Preview */}
        {isAdmin && viewMode === 'org' && memberBreakdown.length > 0 && (
          <div className="max-h-40 overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
            {memberBreakdown.map((m) => (
              <div key={`${m.memberId}-${m.memberName}`} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">{m.memberName}</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono-data">{m.memberId}</div>
                </div>
                <div className="text-right tabular-nums shrink-0">
                  <div className="font-bold text-emerald-800 dark:text-emerald-300">
                    {formatCurrency(m.monthPaid, currency, lang)}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">
                    {lang === 'bn' ? 'মোট' : 'Total'}: {formatCurrency(m.cumulativePaid, currency, lang)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Privacy note + PDF Export */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="inline-flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400 min-w-0">
            <Shield className="w-3 h-3 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span className="truncate">
              {viewMode === 'org' && isAdmin
                ? lang === 'bn' ? 'শুধু অ্যাডমিন দেখতে পারবেন' : 'Visible to Admins only'
                : lang === 'bn' ? 'শুধুমাত্র আপনি দেখতে পারবেন' : 'Private to your account'}
            </span>
          </span>
          <button
            type="button"
            onClick={() => void handleDownloadPdf()}
            disabled={generatingPdf}
            className="min-h-[38px] px-3.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 disabled:opacity-65 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 press-spring"
          >
            {generatingPdf ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {lang === 'bn' ? 'PDF তৈরি হচ্ছে...' : 'Generating PDF...'}
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" />
                {lang === 'bn' ? 'PDF ডাউনলোড' : 'Download PDF'}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
