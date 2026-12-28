import type {
  InstallmentRecord,
  InstallmentSchedule,
  MemberInstallmentOverride,
} from '../types';

export type ComputedMonthStatus = 'paid' | 'pending' | 'due' | 'not_set';

export interface ComputedMonthItem {
  month: number;
  status: ComputedMonthStatus;
  amount: number;
  isPublished: boolean;
  isOverride: boolean;
  dueDate: string | null;
  note: string | null;
  receiptNumber?: string;
}

export interface ComputedInstallmentSummary {
  months: ComputedMonthItem[];
  totalPaid: number;
  totalDue: number;
  paidCount: number;
  pendingCount: number;
  dueCount: number;
  notSetCount: number;
  publishedCount: number;
  allowAdvancePayment: boolean;
  latestActiveAmount: number;
}

/**
 * Computes member installment status strictly from published Admin billing schedules,
 * optional per-member custom overrides, and real Firestore installment payment records.
 * Unset months default to `'not_set'` and contribute 0 to Total Due.
 */
export function computeMemberInstallmentSummary(params: {
  schedule: InstallmentSchedule | null;
  override: MemberInstallmentOverride | null;
  records: InstallmentRecord[];
}): ComputedInstallmentSummary {
  const { schedule, override, records } = params;

  const recordMap = new Map<number, InstallmentRecord>();
  for (const r of records) {
    recordMap.set(r.month, r);
  }

  let latestActiveAmount = 0;
  if (schedule?.months) {
    for (let m = 12; m >= 1; m--) {
      const rule = schedule.months[String(m)];
      if (rule?.active && Number(rule.amount) > 0) {
        latestActiveAmount = Number(rule.amount);
        break;
      }
    }
  }

  const months: ComputedMonthItem[] = [];
  let totalPaid = 0;
  let totalDue = 0;
  let paidCount = 0;
  let pendingCount = 0;
  let dueCount = 0;
  let notSetCount = 0;
  let publishedCount = 0;

  for (let m = 1; m <= 12; m++) {
    const key = String(m);
    const rule = schedule?.months?.[key];
    const overrideVal = override?.months?.[key];
    const hasOverride = typeof overrideVal === 'number' && Number.isFinite(overrideVal) && overrideVal >= 0;
    const isPublished = Boolean((rule?.active && Number(rule.amount) > 0) || (hasOverride && Number(overrideVal) > 0));
    const scheduledAmount = hasOverride
      ? Number(overrideVal)
      : rule?.active && Number(rule.amount) > 0
      ? Number(rule.amount)
      : 0;

    const record = recordMap.get(m);

    if (isPublished) {
      publishedCount += 1;
    }

    if (record?.status === 'paid') {
      const paidAmt = Number(record.amount ?? scheduledAmount ?? 0);
      totalPaid += paidAmt;
      paidCount += 1;
      months.push({
        month: m,
        status: 'paid',
        amount: paidAmt,
        isPublished,
        isOverride: hasOverride,
        dueDate: rule?.dueDate ?? null,
        note: rule?.note ?? null,
        receiptNumber: record.receiptNumber,
      });
    } else if (record?.status === 'pending') {
      pendingCount += 1;
      months.push({
        month: m,
        status: 'pending',
        amount: Number(record.amount ?? scheduledAmount ?? 0),
        isPublished,
        isOverride: hasOverride,
        dueDate: rule?.dueDate ?? null,
        note: rule?.note ?? null,
      });
    } else if (isPublished && scheduledAmount > 0) {
      totalDue += scheduledAmount;
      dueCount += 1;
      months.push({
        month: m,
        status: 'due',
        amount: scheduledAmount,
        isPublished: true,
        isOverride: hasOverride,
        dueDate: rule?.dueDate ?? null,
        note: rule?.note ?? null,
      });
    } else {
      notSetCount += 1;
      months.push({
        month: m,
        status: 'not_set',
        amount: 0,
        isPublished: false,
        isOverride: false,
        dueDate: null,
        note: null,
      });
    }
  }

  return {
    months,
    totalPaid,
    totalDue,
    paidCount,
    pendingCount,
    dueCount,
    notSetCount,
    publishedCount,
    allowAdvancePayment: Boolean(schedule?.allowAdvancePayment),
    latestActiveAmount,
  };
}
