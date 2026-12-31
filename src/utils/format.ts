import { Timestamp } from 'firebase/firestore';
import type { Language } from '../types';

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toLocalDigits(value: string | number, lang: Language): string {
  const str = String(value);
  if (lang !== 'bn') return str;
  return str.replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function formatCurrency(amount: number, currency = '৳', lang: Language = 'en'): string {
  const formatted = new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 2,
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
  }).format(Number.isFinite(amount) ? amount : 0);
  return `${currency}${toLocalDigits(formatted, lang)}`;
}

export function toDateObj(val: unknown): Date | null {
  if (!val) return null;
  if (val instanceof Date) return val;
  if (val instanceof Timestamp) return val.toDate();
  if (typeof val === 'object' && val !== null && 'seconds' in val && typeof (val as { seconds: number }).seconds === 'number') {
    return new Date((val as { seconds: number }).seconds * 1000);
  }
  if (typeof val === 'string' || typeof val === 'number') {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function formatDate(val: unknown, lang: Language = 'en'): string {
  const d = toDateObj(val);
  if (!d) return '';
  return d.toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatTime(val: unknown, lang: Language = 'en'): string {
  const d = toDateObj(val);
  if (!d) return '';
  return d.toLocaleTimeString(lang === 'bn' ? 'bn-BD' : 'en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatRelativeDateGroup(val: unknown, lang: Language): string {
  const d = toDateObj(val);
  if (!d) return '';
  const today = new Date();
  const isSameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  if (isSameDay(d, today)) return lang === 'bn' ? 'আজ' : 'Today';
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (isSameDay(d, yesterday)) return lang === 'bn' ? 'গতকাল' : 'Yesterday';
  return formatDate(d, lang);
}

export const MONTHS_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
export const MONTHS_SHORT_EN = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];
export const MONTHS_BN = [
  'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
  'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর',
];
export const MONTHS_SHORT_BN = [
  'জানু', 'ফেব্রু', 'মার্চ', 'এপ্রি', 'মে', 'জুন',
  'জুলা', 'আগ', 'সেপ্ট', 'অক্টো', 'নভে', 'ডিসে',
];

export function getMonthName(month1Based: number, lang: Language, short = false): string {
  const idx = Math.max(0, Math.min(11, month1Based - 1));
  if (lang === 'bn') return short ? MONTHS_SHORT_BN[idx] : MONTHS_BN[idx];
  return short ? MONTHS_SHORT_EN[idx] : MONTHS_EN[idx];
}

export function normalizeMobile(input: string): string {
  return input.replace(/[^\d+]/g, '');
}

export function mobileToAuthEmail(mobile: string): string {
  const digits = mobile.replace(/\D/g, '');
  return `m_${digits}@brotherhoods.local`;
}

export function isValidSafeUrl(url?: string | null): boolean {
  if (!url) return false;
  if (url.startsWith('/')) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function formatMemberId(seq: number, year = new Date().getFullYear()): string {
  return `BH-${year}-${String(seq).padStart(3, '0')}`;
}

export function formatReceiptNumber(seq: number, year = new Date().getFullYear()): string {
  return `RC-${year}-${String(seq).padStart(5, '0')}`;
}

export function isAdminRole(role?: string | null): boolean {
  return role === 'admin' || role === 'super_admin';
}

export function isManagerRole(role?: string | null): boolean {
  return role === 'manager';
}

export function isFinanceOfficerRole(role?: string | null): boolean {
  return isAdminRole(role) || isManagerRole(role);
}

export function getRoleLabel(role?: string | null, lang: Language = 'en'): string {
  switch (role) {
    case 'super_admin':
      return lang === 'bn' ? 'সুপার অ্যাডমিন' : 'Super Admin';
    case 'admin':
      return lang === 'bn' ? 'অ্যাডমিন' : 'Admin';
    case 'manager':
      return lang === 'bn' ? 'ম্যানেজার' : 'Manager';
    case 'committee':
      return lang === 'bn' ? 'কমিটি' : 'Committee';
    case 'applicant':
      return lang === 'bn' ? 'আবেদনকারী' : 'Applicant';
    default:
      return lang === 'bn' ? 'সদস্য' : 'Member';
  }
}

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'] as const;

export const LEDGER_CATEGORIES = [
  'Deposit',
  'Installments',
  'Loan Disbursement',
  'Loan Repayment',
  'Donations',
  'Programs & Events',
  'Charity & Relief',
  'Religious & Social',
  'Operations',
  'Emergency Aid',
  'Miscellaneous',
] as const;

export const LEDGER_CATEGORIES_BN: Record<string, string> = {
  Deposit: 'ফান্ড জমা',
  Installments: 'মাসিক চাঁদা',
  'Loan Disbursement': 'ঋণ প্রদান (ধার)',
  'Loan Repayment': 'ঋণ পরিশোধ',
  Donations: 'বিশেষ অনুদান',
  'Programs & Events': 'অনুষ্ঠান ও ইভেন্ট',
  'Charity & Relief': 'ত্রাণ ও জনসেবা',
  'Religious & Social': 'ধর্মীয় ও সামাজিক',
  Operations: 'পরিচালনা ব্যয়',
  'Emergency Aid': 'জরুরি সহায়তা',
  Miscellaneous: 'বিবিধ',
};
