import type { Language } from '../types';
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
 * Generates exact monthly loan installment schedule.
 * Handles rounding cleanly on the final installment so the sum equals `totalAmount` exactly.
 */
export function buildLoanInstallmentSchedule(
  totalAmount: number,
  durationMonths: 1 | 3 | 6,
  startBillingMonth?: string
): InstallmentPreviewItem[] {
  const safeTotal = Math.max(0, Math.round(Number(totalAmount) * 100) / 100);
  if (safeTotal <= 0) return [];
  const baseMonth = startBillingMonth || addMonthsToBillingMonth(getCurrentBillingMonth(), 1);
  const baseInstallment = Math.floor((safeTotal / durationMonths) * 100) / 100;

  const items: InstallmentPreviewItem[] = [];
  let accumulated = 0;
  for (let i = 1; i <= durationMonths; i++) {
    const isLast = i === durationMonths;
    const amt = isLast
      ? Math.round((safeTotal - accumulated) * 100) / 100
      : baseInstallment;
    accumulated = Math.round((accumulated + amt) * 100) / 100;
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
