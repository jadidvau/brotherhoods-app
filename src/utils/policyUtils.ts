import { DEFAULT_POLICY_SETTINGS } from '../constants/policy';
import type { LoanRequest, PolicySettings } from '../types';

const DAY_MS = 24 * 60 * 60 * 1000;

export function parseDateMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    const ms = new Date(value).getTime();
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof value === 'object' && value !== null) {
    if ('toMillis' in value && typeof (value as { toMillis: () => number }).toMillis === 'function') {
      return Number((value as { toMillis: () => number }).toMillis()) || 0;
    }
    if ('seconds' in value && typeof (value as { seconds: number }).seconds === 'number') {
      return (value as { seconds: number }).seconds * 1000;
    }
  }
  return 0;
}

export function resolvePolicy(policy?: Partial<PolicySettings> | null): PolicySettings {
  return {
    monthlyInstallment:
      typeof policy?.monthlyInstallment === 'number' && policy.monthlyInstallment > 0
        ? policy.monthlyInstallment
        : DEFAULT_POLICY_SETTINGS.monthlyInstallment,
    lateFeePercent:
      typeof policy?.lateFeePercent === 'number' && policy.lateFeePercent >= 0
        ? policy.lateFeePercent
        : DEFAULT_POLICY_SETTINGS.lateFeePercent,
    loanMinMonths:
      typeof policy?.loanMinMonths === 'number' && policy.loanMinMonths >= 0
        ? policy.loanMinMonths
        : DEFAULT_POLICY_SETTINGS.loanMinMonths,
    loanPersonalLimitPercent:
      typeof policy?.loanPersonalLimitPercent === 'number' && policy.loanPersonalLimitPercent > 0
        ? policy.loanPersonalLimitPercent
        : DEFAULT_POLICY_SETTINGS.loanPersonalLimitPercent,
    loanOrgPoolLimitPercent:
      typeof policy?.loanOrgPoolLimitPercent === 'number' && policy.loanOrgPoolLimitPercent > 0
        ? policy.loanOrgPoolLimitPercent
        : DEFAULT_POLICY_SETTINGS.loanOrgPoolLimitPercent,
    loanRepayDays:
      typeof policy?.loanRepayDays === 'number' && policy.loanRepayDays > 0
        ? policy.loanRepayDays
        : DEFAULT_POLICY_SETTINGS.loanRepayDays,
    loanOverduePenaltyPercent:
      typeof policy?.loanOverduePenaltyPercent === 'number' && policy.loanOverduePenaltyPercent >= 0
        ? policy.loanOverduePenaltyPercent
        : DEFAULT_POLICY_SETTINGS.loanOverduePenaltyPercent,
    cancellationNoticeDays:
      typeof policy?.cancellationNoticeDays === 'number' && policy.cancellationNoticeDays > 0
        ? policy.cancellationNoticeDays
        : DEFAULT_POLICY_SETTINGS.cancellationNoticeDays,
  };
}

export interface LateFeeResult {
  isOverdue: boolean;
  overdueMonths: number;
  baseAmount: number;
  lateFee: number;
  totalPayable: number;
  monthEndDate: string; // YYYY-MM-DD
}

/**
 * Rule 1 & 3: Calculate late fee for an unpaid billing month past its last calendar day.
 * Any time after 23:59:59.999 on the month's final calendar day counts as at least 1 overdue month.
 */
export function calculateInstallmentLateFee(
  amount: number,
  year: number,
  month: number, // 1..12
  policyInput?: Partial<PolicySettings> | null,
  nowInput: Date = new Date()
): LateFeeResult {
  const policy = resolvePolicy(policyInput);
  const baseAmount = Math.max(0, Number(amount) || policy.monthlyInstallment);

  // Last calendar day of (year, month) in local time
  const lastDay = new Date(year, month, 0).getDate();
  const monthEndDate = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  const monthEndEndOfDay = new Date(year, month - 1, lastDay, 23, 59, 59, 999);

  if (nowInput.getTime() <= monthEndEndOfDay.getTime()) {
    return {
      isOverdue: false,
      overdueMonths: 0,
      baseAmount,
      lateFee: 0,
      totalPayable: baseAmount,
      monthEndDate,
    };
  }

  // Started calendar months elapsed after the billing month ended (min 1)
  const monthDiff =
    (nowInput.getFullYear() - year) * 12 + (nowInput.getMonth() + 1 - month);
  const overdueMonths = Math.max(1, monthDiff);
  const lateFee = Math.round(baseAmount * (policy.lateFeePercent / 100) * overdueMonths);

  return {
    isOverdue: true,
    overdueMonths,
    baseAmount,
    lateFee,
    totalPayable: baseAmount + lateFee,
    monthEndDate,
  };
}

export interface LoanEligibilityResult {
  eligible: boolean;
  daysMember: number;
  daysRequired: number;
  daysRemaining: number;
  joinedDateStr: string | null;
}

/**
 * Rule 4: Loan eligibility after `loanMinMonths * 30` (default 90) days of membership.
 */
export function getLoanEligibility(
  joinedAt: unknown,
  policyInput?: Partial<PolicySettings> | null,
  nowMs: number = Date.now()
): LoanEligibilityResult {
  const policy = resolvePolicy(policyInput);
  const daysRequired = Math.max(0, Math.round(policy.loanMinMonths * 30));
  const joinedMs = parseDateMs(joinedAt);

  if (joinedMs <= 0) {
    return {
      eligible: daysRequired === 0,
      daysMember: 0,
      daysRequired,
      daysRemaining: daysRequired,
      joinedDateStr: null,
    };
  }

  const daysMember = Math.max(0, Math.floor((nowMs - joinedMs) / DAY_MS));
  const daysRemaining = Math.max(0, daysRequired - daysMember);
  const joinedDateStr = new Date(joinedMs).toISOString().split('T')[0];

  return {
    eligible: daysMember >= daysRequired,
    daysMember,
    daysRequired,
    daysRemaining,
    joinedDateStr,
  };
}

export interface LoanLimitsResult {
  personalMax: number;
  orgPoolMax: number;
  orgPoolRemaining: number;
  allowedAmount: number;
  cappedBy: 'personal' | 'org_pool' | 'none';
}

/**
 * Rule 5: Dynamic loan cap: min(50% of own approved deposits, 80% of org deposits - active loans).
 */
export function calculateLoanLimits(params: {
  memberDeposits: number;
  orgTotalDeposits: number;
  activeUnpaidLoans: number;
  policy?: Partial<PolicySettings> | null;
}): LoanLimitsResult {
  const policy = resolvePolicy(params.policy);
  const memberDeposits = Math.max(0, Number(params.memberDeposits) || 0);
  const orgTotalDeposits = Math.max(0, Number(params.orgTotalDeposits) || 0);
  const activeUnpaidLoans = Math.max(0, Number(params.activeUnpaidLoans) || 0);

  const personalMax = Math.floor(memberDeposits * (policy.loanPersonalLimitPercent / 100));
  const orgPoolMax = Math.floor(orgTotalDeposits * (policy.loanOrgPoolLimitPercent / 100));
  const orgPoolRemaining = Math.max(0, orgPoolMax - activeUnpaidLoans);
  const allowedAmount = Math.min(personalMax, orgPoolRemaining);

  let cappedBy: 'personal' | 'org_pool' | 'none' = 'none';
  if (allowedAmount === 0 && (personalMax === 0 || orgPoolRemaining === 0)) {
    cappedBy = personalMax <= orgPoolRemaining ? 'personal' : 'org_pool';
  } else if (personalMax < orgPoolRemaining) {
    cappedBy = 'personal';
  } else if (orgPoolRemaining < personalMax) {
    cappedBy = 'org_pool';
  }

  return {
    personalMax,
    orgPoolMax,
    orgPoolRemaining,
    allowedAmount,
    cappedBy,
  };
}

export interface LoanDuePenaltyResult {
  dueDateMs: number;
  dueDateStr: string | null;
  daysRemaining: number;
  daysOverdue: number;
  isOverdue: boolean;
  rawPenaltyAmount: number;
  penaltyAmount: number;
  penaltyWaived: boolean;
  totalDueWithPenalty: number;
}

/**
 * Rule 6: 45-day repayment due date & 10% overdue penalty on remaining unpaid balance (0% interest).
 */
export function calculateLoanDueAndPenalty(
  loan: Pick<
    LoanRequest,
    'status' | 'disbursedAt' | 'dueDate' | 'remainingBalance' | 'overduePenalty' | 'penaltyWaived'
  >,
  policyInput?: Partial<PolicySettings> | null,
  nowMs: number = Date.now()
): LoanDuePenaltyResult {
  const policy = resolvePolicy(policyInput);
  const remaining = Math.max(0, Number(loan.remainingBalance || 0));
  const penaltyWaived = Boolean(loan.penaltyWaived);

  let dueDateMs = parseDateMs(loan.dueDate);
  if (dueDateMs <= 0) {
    const disbursedMs = parseDateMs(loan.disbursedAt);
    if (disbursedMs > 0) {
      dueDateMs = disbursedMs + policy.loanRepayDays * DAY_MS;
    }
  }

  if (dueDateMs <= 0 || loan.status !== 'disbursed') {
    return {
      dueDateMs,
      dueDateStr: dueDateMs > 0 ? new Date(dueDateMs).toISOString().split('T')[0] : null,
      daysRemaining: 0,
      daysOverdue: 0,
      isOverdue: false,
      rawPenaltyAmount: 0,
      penaltyAmount: 0,
      penaltyWaived,
      totalDueWithPenalty: remaining,
    };
  }

  const dueDateStr = new Date(dueDateMs).toISOString().split('T')[0];
  const diffMs = dueDateMs - nowMs;
  const isOverdue = remaining > 0 && diffMs < 0;
  const daysRemaining = isOverdue ? 0 : Math.max(0, Math.ceil(diffMs / DAY_MS));
  const daysOverdue = isOverdue ? Math.max(1, Math.ceil(Math.abs(diffMs) / DAY_MS)) : 0;

  const computedPenalty = isOverdue
    ? Math.round(remaining * (policy.loanOverduePenaltyPercent / 100))
    : 0;
  const rawPenaltyAmount =
    isOverdue && typeof loan.overduePenalty === 'number' && loan.overduePenalty > 0
      ? Math.max(loan.overduePenalty, computedPenalty)
      : computedPenalty;
  const penaltyAmount = penaltyWaived ? 0 : rawPenaltyAmount;

  return {
    dueDateMs,
    dueDateStr,
    daysRemaining,
    daysOverdue,
    isOverdue,
    rawPenaltyAmount,
    penaltyAmount,
    penaltyWaived,
    totalDueWithPenalty: Math.round((remaining + penaltyAmount) * 100) / 100,
  };
}

export interface CancellationCountdownResult {
  daysRemaining: number;
  isReadyToFinalize: boolean;
  effectiveDateStr: string;
}

/**
 * Rule 2: 30-day advance notice countdown before Admin can finalize cancellation.
 */
export function getCancellationCountdown(
  effectiveDate: unknown,
  nowMs: number = Date.now()
): CancellationCountdownResult {
  const effMs = parseDateMs(effectiveDate);
  if (effMs <= 0) {
    return {
      daysRemaining: 30,
      isReadyToFinalize: false,
      effectiveDateStr: '—',
    };
  }
  const diffMs = effMs - nowMs;
  const isReadyToFinalize = diffMs <= 0;
  const daysRemaining = isReadyToFinalize ? 0 : Math.max(1, Math.ceil(diffMs / DAY_MS));
  const effectiveDateStr = new Date(effMs).toISOString().split('T')[0];

  return {
    daysRemaining,
    isReadyToFinalize,
    effectiveDateStr,
  };
}
