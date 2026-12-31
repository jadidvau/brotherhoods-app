import type { Language, LoanStatus } from '../types';
import { toLocalDigits } from './format';

export interface InstallmentPreviewItem {
  installmentNumber: number;
  dueMonth: string; // YYYY-MM
  amount: number;
}

export function getCurrentBillingMonth(baseDate: Date = new Date()): string {
  const y = baseDate.getFullYear();
  const m = String(baseDate.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function addMonthsToBillingMonth(yyyyMm: string, offset: number): string {
  const [yStr, mStr] = yyyyMm.split('-');
  const y = Number.parseInt(yStr, 10);
  const m = Number.parseInt(mStr, 10);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return getCurrentBillingMonth();
  const dt = new Date(y, m - 1 + offset, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Generates exact 0% interest monthly loan installment schedule.
 * Uses clean integer rounding with the remainder placed on the final installment
 * so the sum equals `totalAmount` exactly.
 */
export function buildLoanInstallmentSchedule(
  totalAmount: number,
  durationMonths: 1 | 3 | 6,
  startBillingMonth?: string
): InstallmentPreviewItem[] {
  const safeTotal = Math.max(0, Math.round(Number(totalAmount)));
  if (safeTotal <= 0) return [];
  const baseMonth = startBillingMonth || addMonthsToBillingMonth(getCurrentBillingMonth(), 1);
  const baseInstallment = Math.floor(safeTotal / durationMonths);

  const items: InstallmentPreviewItem[] = [];
  let accumulated = 0;
  for (let i = 1; i <= durationMonths; i++) {
    const isLast = i === durationMonths;
    const amt = isLast ? safeTotal - accumulated : baseInstallment;
    accumulated += amt;
    items.push({
      installmentNumber: i,
      dueMonth: addMonthsToBillingMonth(baseMonth, i - 1),
      amount: amt,
    });
  }
  return items;
}

export function formatBillingMonth(yyyyMm: string, lang: Language = 'en'): string {
  const [yStr, mStr] = yyyyMm.split('-');
  const y = Number.parseInt(yStr, 10);
  const m = Number.parseInt(mStr, 10);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return yyyyMm;
  const dt = new Date(y, m - 1, 1);
  const label = dt.toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-US', {
    month: 'short',
    year: 'numeric',
  });
  return lang === 'bn' ? toLocalDigits(label, 'bn') : label;
}

export function isLoanInstallmentOverdue(dueMonth: string, status: string): boolean {
  if (status === 'paid') return false;
  return dueMonth < getCurrentBillingMonth();
}

export function getLoanStatusMeta(status: LoanStatus, lang: Language) {
  switch (status) {
    case 'pending':
      return {
        label: lang === 'bn' ? 'Pending (অপেক্ষমাণ)' : 'Pending',
        shortLabel: 'Pending',
        cls: 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
      };
    case 'approved_awaiting_disbursement':
      return {
        label: lang === 'bn' ? 'অনুমোদিত · বিতরণের অপেক্ষায়' : 'Approved · Awaiting Payout',
        shortLabel: 'Approved',
        cls: 'bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300 border-sky-200 dark:border-sky-800',
      };
    case 'disbursed':
      return {
        label: lang === 'bn' ? 'Active Due (বাকি আছে)' : 'Active Due (বাকি আছে)',
        shortLabel: 'Active Due',
        cls: 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800',
      };
    case 'completed':
      return {
        label: lang === 'bn' ? 'Cleared (পরিশোধিত)' : 'Cleared (পরিশোধিত)',
        shortLabel: 'Cleared',
        cls: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
      };
    case 'rejected':
      return {
        label: lang === 'bn' ? 'Rejected (প্রত্যাখ্যাত)' : 'Rejected',
        shortLabel: 'Rejected',
        cls: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
      };
  }
}
