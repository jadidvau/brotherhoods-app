import { ArrowLeft, Clock, Lock, LogIn, UserPlus, UserRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type { AppRoute } from '../types';

interface MembersOnlyGateProps {
  navigate: (r: AppRoute) => void;
  title?: string;
  showBack?: boolean;
  backRoute?: AppRoute;
  compact?: boolean;
  compactLabel?: string;
}

export function MembersOnlyGate({
  navigate,
  title,
  showBack = false,
  backRoute = 'home',
  compact = false,
  compactLabel,
}: MembersOnlyGateProps) {
  const { firebaseUser, profile } = useAuth();
  const { lang, t } = useLanguage();

  const isLoggedOut = !firebaseUser;
  const isPending = Boolean(firebaseUser && profile?.status === 'pending');
  const isRejected = Boolean(firebaseUser && profile?.status === 'rejected');

  const heading = isLoggedOut
    ? lang === 'bn'
      ? 'শুধুমাত্র সদস্যদের জন্য — লগইন করুন'
      : 'Members Only — Please Login'
    : isPending
      ? lang === 'bn'
        ? 'সদস্যপদ যাচাইয়ের অপেক্ষায়'
        : 'Membership Pending Verification'
      : isRejected
        ? lang === 'bn'
          ? 'সদস্যপদের অনুমোদন নেই'
          : 'Membership Access Restricted'
        : lang === 'bn'
          ? 'শুধুমাত্র অনুমোদিত সদস্যদের জন্য'
          : 'Verified Members Only';

  const description = isLoggedOut
    ? lang === 'bn'
      ? 'নোটিশ, ইভেন্ট, গ্রুপ চ্যাট, ফান্ড লেজার, ঋণ, পোল এবং সদস্য তালিকা দেখতে অনুগ্রহ করে লগইন করুন অথবা সদস্যপদের জন্য আবেদন করুন।'
      : 'Please login or apply for membership to access notices, events, group chat, fund ledger, loans, polls, and directory.'
    : isPending
      ? lang === 'bn'
        ? 'আপনার সদস্যপদের আবেদন অ্যাডমিন অনুমোদনের অপেক্ষায় আছে। অনুমোদনের পর এই বিভাগগুলো স্বয়ংক্রিয়ভাবে চালু হবে।'
        : 'Your membership application is awaiting Admin approval. Verified sections unlock automatically once approved.'
      : isRejected
        ? lang === 'bn'
          ? 'এই মুহূর্তে আপনার অ্যাকাউন্টটি অনুমোদিত নয়। বিস্তারিত জানতে অ্যাডমিনের সাথে যোগাযোগ করুন।'
          : 'Your account is not currently approved to view member-only content. Please contact an Admin for assistance.'
        : lang === 'bn'
          ? 'অ্যাডমিন আপনার সদস্যপদ অনুমোদন করার পর এই বিভাগটি স্বয়ংক্রিয়ভাবে চালু হবে।'
          : 'This section unlocks automatically once Admin verifies your membership.';

  const Icon = isPending ? Clock : Lock;

  if (compact) {
    return (
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-dashed border-emerald-300/80 dark:border-emerald-800/80 p-4 flex flex-col gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/70 text-emerald-800 dark:text-amber-300 flex items-center justify-center shrink-0">
            <Icon className="w-5 h-5" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
              {heading}
            </h3>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
              {compactLabel || description}
            </p>
          </div>
        </div>
        {isLoggedOut && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => navigate('login')}
              className="flex-1 min-h-[38px] px-3 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <LogIn className="w-3.5 h-3.5" />
              {t('login')}
            </button>
            <button
              type="button"
              onClick={() => navigate('register')}
              className="flex-1 min-h-[38px] px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <UserPlus className="w-3.5 h-3.5" />
              {t('applyMembership')}
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="pb-10 animate-fade-up">
      {title && (
        <div className="sticky-safe-header bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800/70 px-4 pb-3 flex items-center justify-between gap-2">
          {showBack ? (
            <button
              type="button"
              onClick={() => navigate(backRoute)}
              className="min-h-[40px] px-2 -ml-2 flex items-center gap-1 text-sm text-slate-600 dark:text-slate-300"
            >
              <ArrowLeft className="w-4 h-4" />
              {t('back')}
            </button>
          ) : (
            <div className="w-2" />
          )}
          <h1 className={`font-bold text-slate-900 dark:text-slate-100 ${showBack ? 'text-base' : 'text-lg flex-1'}`}>
            {title}
          </h1>
          {showBack ? <div className="w-12" /> : null}
        </div>
      )}

      <div className="px-4 py-10">
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-emerald-900/70 shadow-sm p-6 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-50 dark:bg-emerald-950/80 border border-amber-300/60 dark:border-amber-700/50 text-emerald-800 dark:text-amber-300 flex items-center justify-center">
            <Icon className="w-7 h-7" />
          </div>

          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {heading}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed max-w-[300px] mx-auto">
              {description}
            </p>
          </div>

          {isLoggedOut ? (
            <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => navigate('login')}
                className="flex-1 min-h-[46px] px-4 rounded-2xl bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors press-spring"
              >
                <LogIn className="w-4 h-4" />
                {t('login')}
              </button>
              <button
                type="button"
                onClick={() => navigate('register')}
                className="flex-1 min-h-[46px] px-4 rounded-2xl bg-amber-400 hover:bg-amber-300 text-emerald-950 text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors press-spring"
              >
                <UserPlus className="w-4 h-4" />
                {t('applyMembership')}
              </button>
            </div>
          ) : (
            <div className="pt-2">
              <button
                type="button"
                onClick={() => navigate('profile')}
                className="w-full min-h-[44px] px-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <UserRound className="w-4 h-4" />
                {lang === 'bn' ? 'প্রোফাইল ও স্ট্যাটাস দেখুন' : 'View Profile & Status'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
