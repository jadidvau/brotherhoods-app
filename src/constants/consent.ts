import type { Language } from '../types';

export const CONSENT_VERSION = '1.0';

export const CONSENT_TEXT = {
  bn: {
    intro:
      "আমি স্বেচ্ছায় ও সজ্ঞানে Brotherhood'S সংগঠনের সদস্যপদের জন্য আবেদন করছি এবং নিচের শর্তাবলিতে পূর্ণ সম্মতি প্রদান করছি:",
    items: [
      '১. এই অ্যাপে/সংগঠনে আমার জমা দেওয়া সকল টাকা (মাসিক চাঁদা বা অনুদান) আমি সম্পূর্ণ নিজের ইচ্ছায় প্রদান করছি।',
      '২. এই অর্থ কোনো দেশবিরোধী, বেআইনি বা সমাজবিরোধী কাজে কখনোই ব্যবহার করা হবে না।',
      '৩. জমাকৃত সকল অর্থ শুধুমাত্র আমাদের রিইউনিয়ন (Reunion), সামাজিক কল্যাণ এবং ভালো ও জনকল্যাণমূলক কাজে সবার সম্মতিতে (পোল/সিদ্ধান্তের মাধ্যমে) ব্যয় করা হবে।',
      '৪. আমি সংগঠনের নিয়মাবলি ও স্বচ্ছ আর্থিক নীতিমালা মেনে চলতে সম্মত আছি।',
    ],
  },
  en: {
    intro:
      "I voluntarily and consciously apply for membership in Brotherhood'S and agree to the following declaration:",
    items: [
      '1. All funds (monthly installments or contributions) deposited by me into this organization are given completely of my own free will.',
      '2. These funds will never be used for any anti-state, illegal, or unlawful activities.',
      '3. All collected funds will be used solely for our reunion, social welfare, and positive community initiatives with the mutual consent of members.',
      "4. I agree to follow the organization's rules and transparent financial policies.",
    ],
  },
} as const;

export function getConsentDeclaration(lang: Language) {
  return CONSENT_TEXT[lang === 'bn' ? 'bn' : 'en'];
}
