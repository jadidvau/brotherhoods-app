import type { PolicySettings } from '../types';

export const RULES_VERSION = '1.6.2';

export const DEFAULT_POLICY_SETTINGS: PolicySettings = {
  monthlyInstallment: 510,
  lateFeePercent: 10,
  loanMinMonths: 3,
  loanPersonalLimitPercent: 50,
  loanOrgPoolLimitPercent: 80,
  loanRepayDays: 45,
  loanOverduePenaltyPercent: 10,
  cancellationNoticeDays: 30,
};

export interface OfficialRuleItem {
  number: number;
  id: string;
  badgeEn: string;
  badgeBn: string;
  titleEn: string;
  titleBn: string;
  bodyEn: string;
  bodyBn: string;
  accent: 'emerald' | 'gold' | 'rose' | 'teal';
}

export function getOfficialRules(policy: PolicySettings = DEFAULT_POLICY_SETTINGS): OfficialRuleItem[] {
  const finePerMonth = Math.round(policy.monthlyInstallment * (policy.lateFeePercent / 100));
  const minDays = policy.loanMinMonths * 30;

  return [
    {
      number: 1,
      id: 'monthly-installment',
      badgeEn: `৳${policy.monthlyInstallment} / month`,
      badgeBn: `মাসিক ৳${policy.monthlyInstallment}`,
      titleEn: 'Monthly Installment',
      titleBn: 'মাসিক কিস্তি',
      bodyEn: `Every member must pay a monthly installment of ৳${policy.monthlyInstallment} to maintain active membership and fund eligibility.`,
      bodyBn: `প্রত্যেক সদস্যকে মাসিক ৳${policy.monthlyInstallment} কিস্তি প্রদান করতে হবে।`,
      accent: 'emerald',
    },
    {
      number: 2,
      id: 'cancellation-notice',
      badgeEn: `${policy.cancellationNoticeDays} Days Notice`,
      badgeBn: `${policy.cancellationNoticeDays} দিন পূর্বে নোটিশ`,
      titleEn: 'Membership Cancellation Notice',
      titleBn: 'সদস্যপদ বাতিল নীতি',
      bodyEn: `Members must publicly notify everyone at least 1 month (${policy.cancellationNoticeDays} days) before canceling membership. Otherwise, the cancellation will not be considered valid.`,
      bodyBn: `সদস্যপদ বাতিল করার ১ মাস (${policy.cancellationNoticeDays} দিন) পূর্বে সকলকে অবগত করতে হবে। অন্যথায় সদস্যপদ বাতিল হিসাবে গণ্য হবে না।`,
      accent: 'rose',
    },
    {
      number: 3,
      id: 'late-fee',
      badgeEn: `${policy.lateFeePercent}% Fine (৳${finePerMonth}/mo)`,
      badgeBn: `${policy.lateFeePercent}% জরিমানা (৳${finePerMonth}/মাস)`,
      titleEn: 'Due Date & Late Fee',
      titleBn: 'কিস্তির শেষ সময় ও জরিমানা',
      bodyEn: `Installments must be paid before the last calendar day of each month. Overdue months incur a ${policy.lateFeePercent}% late fee (৳${finePerMonth} per overdue month).`,
      bodyBn: `মাসের শেষ দিনের মাঝে কিস্তির টাকা পরিশোধ করতে হবে। অন্যথায় প্রতি বকেয়া মাসে ${policy.lateFeePercent}% (৳${finePerMonth}) জরিমানা যুক্ত হবে।`,
      accent: 'gold',
    },
    {
      number: 4,
      id: 'loan-eligibility',
      badgeEn: `${policy.loanMinMonths} Months (${minDays}d)`,
      badgeBn: `${policy.loanMinMonths} মাস (${minDays} দিন)`,
      titleEn: 'Loan Eligibility',
      titleBn: 'ঋণের যোগ্যতা',
      bodyEn: `A member becomes eligible to request an interest-free (0%) loan only after completing ${policy.loanMinMonths} months (${minDays} days) of active membership.`,
      bodyBn: `সদস্য হওয়ার অন্তত ${policy.loanMinMonths} মাস (${minDays} দিন) পর সুদমুক্ত (০%) ঋণের জন্য আবেদন করা যাবে।`,
      accent: 'teal',
    },
    {
      number: 5,
      id: 'loan-limit',
      badgeEn: `${policy.loanPersonalLimitPercent}% Personal · ${policy.loanOrgPoolLimitPercent}% Org`,
      badgeBn: `${policy.loanPersonalLimitPercent}% নিজস্ব · ${policy.loanOrgPoolLimitPercent}% ফান্ড`,
      titleEn: 'Loan Limit Cap',
      titleBn: 'ঋণের সর্বোচ্চ সীমা',
      bodyEn: `Maximum loan allowed is up to ${policy.loanPersonalLimitPercent}% of the member's own total approved deposits AND within ${policy.loanOrgPoolLimitPercent}% of the organization's total approved fund pool (minus active loans).`,
      bodyBn: `সদস্য তার নিজের মোট অনুমোদিত জমার সর্বোচ্চ ${policy.loanPersonalLimitPercent}% এবং সংগঠনের মোট অনুমোদিত ফান্ডের সর্বোচ্চ ${policy.loanOrgPoolLimitPercent}% সীমার মধ্যে (চলমান ঋণ বাদে) ঋণ নিতে পারবেন।`,
      accent: 'emerald',
    },
    {
      number: 6,
      id: 'loan-repayment',
      badgeEn: `${policy.loanRepayDays} Days · ${policy.loanOverduePenaltyPercent}% Overdue`,
      badgeBn: `${policy.loanRepayDays} দিন · ${policy.loanOverduePenaltyPercent}% জরিমানা`,
      titleEn: '45-Day Repayment & Overdue Penalty',
      titleBn: '৪৫ দিনে পরিশোধ ও বিলম্ব জরিমানা',
      bodyEn: `All loans carry 0% interest and must be repaid within ${policy.loanRepayDays} days of disbursement. Unpaid balances past ${policy.loanRepayDays} days incur a ${policy.loanOverduePenaltyPercent}% overdue penalty.`,
      bodyBn: `সকল ঋণ ০% সুদমুক্ত এবং বিতরণের ${policy.loanRepayDays} দিনের মধ্যে পরিশোধ করতে হবে। নির্ধারিত সময়ের পর বাকি থাকলে ${policy.loanOverduePenaltyPercent}% বিলম্ব জরিমানা প্রযোজ্য হবে।`,
      accent: 'gold',
    },
    {
      number: 7,
      id: 'multi-id-policy',
      badgeEn: 'Independent per ID',
      badgeBn: 'প্রতিটি আইডিতে আলাদা',
      titleEn: 'Multi-ID Membership Policy',
      titleBn: 'একাধিক সদস্য আইডি নীতি',
      bodyEn: `One person may hold multiple memberships using unique Member IDs and distinct display names. Every rule (৳${policy.monthlyInstallment} installment, ${policy.lateFeePercent}% late fee, loan caps, and ${policy.cancellationNoticeDays}-day cancellation notice) applies independently to each ID.`,
      bodyBn: `একই ব্যক্তি ইউনিক সদস্য আইডি ও আলাদা নাম ব্যবহার করে একাধিক সদস্যপদ নিতে পারবেন। মাসিক ৳${policy.monthlyInstallment} কিস্তি, জরিমানা, ঋণের সীমা এবং ${policy.cancellationNoticeDays} দিনের বাতিল নীতি প্রতিটি আইডির জন্য আলাদাভাবে প্রযোজ্য হবে।`,
      accent: 'teal',
    },
  ];
}
