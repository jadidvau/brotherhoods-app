import { useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Coins,
  Hourglass,
  Loader2,
  Percent,
  Scale,
  Settings,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import { getOfficialRules, RULES_VERSION } from '../constants/policy';
import type { AppRoute } from '../types';
import { formatDate, toLocalDigits } from '../utils/format';

const RULE_ICONS = [Coins, ShieldAlert, Percent, Hourglass, Scale, CalendarClock, Users];

export function RulesPage({ navigate }: { navigate: (r: AppRoute) => void }) {
  const { firebaseUser, profile, isAdmin, policySettings, acknowledgeRules, orgSettings } = useAuth();
  const { lang, toggleLang } = useLanguage();
  const { showToast } = useToast();
  const [saving, setSaving] = useState(false);

  const rules = getOfficialRules(policySettings);
  const hasAcceptedCurrent = profile?.rulesAcceptedVersion === RULES_VERSION;
  const acceptedDate = profile?.rulesAcceptedAt ? formatDate(profile.rulesAcceptedAt, lang) : '';

  const handleAcknowledge = async () => {
    if (!firebaseUser) {
      navigate('login');
      return;
    }
    setSaving(true);
    try {
      await acknowledgeRules();
      showToast(
        lang === 'bn'
          ? 'ধন্যবাদ! আপনি সকল নিয়মাবলী মেনে নিয়েছেন।'
          : 'Thank you! Rules & Policy acknowledgement recorded.',
        'success'
      );
    } catch {
      showToast(
        lang === 'bn' ? 'সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।' : 'Could not save acknowledgement.',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const accentClasses = (accent: 'emerald' | 'gold' | 'rose' | 'teal') => {
    switch (accent) {
      case 'gold':
        return {
          card: 'border-amber-300/60 dark:border-amber-600/40',
          badge: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300/70 dark:border-amber-700/60',
          iconWrap: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-400/35',
          num: 'bg-amber-500 text-emerald-950',
        };
      case 'rose':
        return {
          card: 'border-rose-200 dark:border-rose-900/60',
          badge: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70',
          iconWrap: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-300/50 dark:border-rose-800/60',
          num: 'bg-rose-600 text-white',
        };
      case 'teal':
        return {
          card: 'border-teal-200 dark:border-teal-900/60',
          badge: 'bg-teal-100 text-teal-900 dark:bg-teal-950/60 dark:text-teal-300 border border-teal-200 dark:border-teal-800/70',
          iconWrap: 'bg-teal-500/12 text-teal-700 dark:text-teal-300 border border-teal-300/50 dark:border-teal-800/60',
          num: 'bg-teal-700 text-white',
        };
      default:
        return {
          card: 'border-emerald-200 dark:border-emerald-900/70',
          badge: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70',
          iconWrap: 'bg-emerald-600/12 text-emerald-800 dark:text-emerald-300 border border-emerald-300/50 dark:border-emerald-800/60',
          num: 'bg-[#064e3b] text-[#f5c646]',
        };
    }
  };

  return (
    <div className="min-h-dvh bg-slate-50 dark:bg-slate-950 pb-12">
      {/* Top Bar */}
      <div className="sticky top-[env(safe-area-inset-top)] z-30 bg-[#064e3b] text-white px-4 py-3.5 shadow-md border-b border-[#d4af37]/40 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => navigate('home')}
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 active:scale-95 transition"
            aria-label={lang === 'bn' ? 'পিছনে' : 'Back'}
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="text-sm font-extrabold truncate">
              {lang === 'bn' ? 'নিয়মাবলী ও নীতিমালা' : 'Rules & Policy'}
            </h1>
            <p className="text-[11px] text-emerald-100/80 truncate">
              {orgSettings?.name || "Brotherhood'S"} · v{RULES_VERSION}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={toggleLang}
          className="px-3 py-1.5 rounded-xl bg-white/12 hover:bg-white/20 border border-[#d4af37]/40 text-xs font-bold text-[#f5c646] shrink-0 active:scale-95"
        >
          {lang === 'bn' ? 'EN' : 'বাংলা'}
        </button>
      </div>

      <div className="p-4 space-y-4">
        {/* Hero Policy Summary Card */}
        <div className="rounded-3xl bg-emerald-royal-gradient p-5 text-white border border-[#d4af37]/35 shadow-sm space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                <BookOpen className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'অফিসিয়াল গঠনতন্ত্র ও নীতিমালা' : 'Official Constitution & Rules'}</span>
              </div>
              <h2 className="text-lg font-extrabold leading-snug">
                {lang === 'bn'
                  ? 'স্বচ্ছতা ও ভ্রাতৃত্বের ৭টি মূল নিয়ম'
                  : '7 Official Brotherhood’S Rules'}
              </h2>
              <p className="text-xs text-emerald-100/85 leading-relaxed">
                {lang === 'bn'
                  ? 'কিস্তি, জরিমানা, ঋণ এবং সদস্যপদ বাতিলের নিয়মগুলো অ্যাপে স্বয়ংক্রিয়ভাবে কার্যকর থাকে।'
                  : 'Installments, late fees, loan eligibility, limits, 45-day repayment, and cancellation notice rules are automatically enforced in the app.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-2xl bg-white/10 border border-white/15 p-2.5 text-center">
              <div className="text-sm font-extrabold text-amber-300 tabular-nums">
                ৳{toLocalDigits(policySettings.monthlyInstallment, lang)}
              </div>
              <div className="text-[10px] text-emerald-100/80">
                {lang === 'bn' ? 'মাসিক কিস্তি' : 'Monthly Fee'}
              </div>
            </div>
            <div className="rounded-2xl bg-white/10 border border-white/15 p-2.5 text-center">
              <div className="text-sm font-extrabold text-amber-300 tabular-nums">
                {toLocalDigits(policySettings.loanPersonalLimitPercent, lang)}% / {toLocalDigits(policySettings.loanOrgPoolLimitPercent, lang)}%
              </div>
              <div className="text-[10px] text-emerald-100/80">
                {lang === 'bn' ? 'ঋণ সীমা' : 'Loan Cap'}
              </div>
            </div>
            <div className="rounded-2xl bg-white/10 border border-white/15 p-2.5 text-center">
              <div className="text-sm font-extrabold text-amber-300 tabular-nums">
                {toLocalDigits(policySettings.loanRepayDays, lang)}{lang === 'bn' ? ' দিন' : 'd'}
              </div>
              <div className="text-[10px] text-emerald-100/80">
                {lang === 'bn' ? 'পরিশোধের সময়' : 'Loan Due'}
              </div>
            </div>
          </div>

          {isAdmin && (
            <button
              type="button"
              onClick={() => navigate('admin')}
              className="w-full py-2.5 rounded-xl bg-white/12 hover:bg-white/20 border border-amber-300/40 text-xs font-bold text-amber-200 flex items-center justify-center gap-1.5"
            >
              <Settings className="w-3.5 h-3.5" />
              {lang === 'bn' ? 'অ্যাডমিন প্যানেল থেকে নিয়ম পরিবর্তন করুন' : 'Edit Policy Values in Admin Panel'}
            </button>
          )}
        </div>

        {/* 7 Rule Cards */}
        <div className="space-y-3">
          {rules.map((rule, idx) => {
            const Icon = RULE_ICONS[idx] || BookOpen;
            const cls = accentClasses(rule.accent);
            return (
              <div
                key={rule.id}
                className={`rounded-2xl bg-white dark:bg-slate-900 border ${cls.card} p-4 shadow-xs space-y-2.5`}
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${cls.iconWrap}`}>
                      <Icon className="w-4.5 h-4.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-md text-[10px] font-black ${cls.num}`}>
                          {toLocalDigits(rule.number, lang)}
                        </span>
                        <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                          {lang === 'bn' ? rule.titleBn : rule.titleEn}
                        </h3>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {lang === 'bn' ? rule.titleEn : rule.titleBn}
                      </p>
                    </div>
                  </div>
                  <span className={`shrink-0 px-2 py-0.5 rounded-md text-[10px] font-extrabold whitespace-nowrap ${cls.badge}`}>
                    {lang === 'bn' ? rule.badgeBn : rule.badgeEn}
                  </span>
                </div>

                <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                  {lang === 'bn' ? rule.bodyBn : rule.bodyEn}
                </p>
              </div>
            );
          })}
        </div>

        {/* Read & Acknowledge Rules Box */}
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-amber-300/60 dark:border-amber-600/40 p-4 space-y-3 shadow-xs">
          {hasAcceptedCurrent ? (
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                <BadgeCheck className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-emerald-800 dark:text-emerald-300">
                  {lang === 'bn'
                    ? 'আপনি নিয়মাবলী মেনে নিয়েছেন'
                    : 'Rules & Policy Acknowledged'}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  v{RULES_VERSION}
                  {acceptedDate ? ` · ${acceptedDate}` : ''}
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="space-y-1">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  {lang === 'bn' ? 'সম্মতি নিশ্চিত করুন' : 'Confirm Acknowledgement'}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {lang === 'bn'
                    ? 'উপরোক্ত ৭টি নিয়ম আমি সম্পূর্ণ পড়েছি ও মেনে চলতে সম্মত আছি।'
                    : 'I have read and agree to follow all 7 official Brotherhood’S rules and policies.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleAcknowledge()}
                disabled={saving}
                className="w-full min-h-[46px] rounded-2xl bg-[#064e3b] hover:bg-[#043d2e] disabled:opacity-60 text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm active:scale-[0.98] transition"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {lang === 'bn' ? 'সংরক্ষণ হচ্ছে...' : 'Saving...'}
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-[#f5c646]" />
                    {lang === 'bn' ? 'নিয়মাবলী মেনে নিয়েছি' : 'Read & Acknowledge Rules'}
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
