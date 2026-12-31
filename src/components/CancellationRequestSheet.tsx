import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { AlertTriangle, CalendarClock, CheckCircle2, Loader2, X } from 'lucide-react';
import { db } from '../config/firebase';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { sendPushNotification } from '../services/pushService';
import { toLocalDigits } from '../utils/format';

interface CancellationRequestSheetProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmitted?: () => void;
}

export const CancellationRequestSheet: React.FC<CancellationRequestSheetProps> = ({
  isOpen,
  onClose,
  onSubmitted,
}) => {
  const { firebaseUser, profile, policySettings } = useAuth();
  const { lang } = useLanguage();
  const noticeDays = policySettings.cancellationNoticeDays || 30;

  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [doneDate, setDoneDate] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setDoneDate(null);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const computeEffectiveDate = () => {
    const d = new Date(Date.now() + noticeDays * 24 * 60 * 60 * 1000);
    return d.toISOString().split('T')[0];
  };

  const handleClose = () => {
    if (saving) return;
    setReason('');
    setConfirmed(false);
    setError('');
    setDoneDate(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !firebaseUser || !profile) return;
    setError('');
    const cleanReason = reason.trim();
    if (cleanReason.length < 5) {
      setError(
        lang === 'bn'
          ? 'অনুগ্রহ করে সদস্যপদ বাতিলের কারণ সংক্ষেপে লিখুন।'
          : 'Please provide a brief reason for cancellation.'
      );
      return;
    }
    if (!confirmed) {
      setError(
        lang === 'bn'
          ? 'অনুগ্রহ করে ৩০ দিনের অগ্রিম নোটিশ নীতিতে সম্মতি দিন।'
          : `Please confirm the ${noticeDays}-day advance public notice policy.`
      );
      return;
    }

    const effectiveDate = computeEffectiveDate();
    setSaving(true);
    try {
      await addDoc(collection(db, 'cancellation_requests'), {
        memberUid: firebaseUser.uid,
        memberId: profile.memberId ?? null,
        memberName: profile.fullName || 'Member',
        reason: cleanReason.slice(0, 1000),
        effectiveDate,
        status: 'notice_pending',
        requestedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Public in-app broadcast notification so ALL members are informed (Rule 2)
      await addDoc(collection(db, 'notifications'), {
        targetUid: 'all',
        titleEn: `Cancellation Notice: ${profile.fullName}`,
        titleBn: `সদস্যপদ বাতিলের নোটিশ: ${profile.fullName}`,
        bodyEn: `${profile.fullName}${profile.memberId ? ` (${profile.memberId})` : ''} submitted a ${noticeDays}-day membership cancellation notice. Effective date: ${effectiveDate}. Reason: ${cleanReason.slice(0, 300)}`,
        bodyBn: `${profile.fullName}${profile.memberId ? ` (${profile.memberId})` : ''} ${noticeDays} দিনের অগ্রিম সদস্যপদ বাতিলের নোটিশ দিয়েছেন। কার্যকর তারিখ: ${effectiveDate}। কারণ: ${cleanReason.slice(0, 300)}`,
        category: 'cancellation',
        linkTab: 'home',
        read: false,
        createdAt: serverTimestamp(),
      });

      // Fire-and-forget OneSignal push to all members
      sendPushNotification({
        title: `Cancellation Notice: ${profile.fullName}`,
        body: `${noticeDays}-day notice started · Effective ${effectiveDate}.`,
        targetAll: true,
        urlTab: 'home',
      });

      setDoneDate(effectiveDate);
      onSubmitted?.();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : lang === 'bn'
            ? 'আবেদন জমা দেওয়া যায়নি।'
            : 'Could not submit cancellation request.'
      );
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[92] flex flex-col bg-slate-50 dark:bg-[#050d0a] text-slate-900 dark:text-white"
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'bn' ? 'সদস্যপদ বাতিলের আবেদন' : 'Request Membership Cancellation'}
    >
      <div className="shrink-0 bg-rose-700 text-white px-4 pt-safe-top pb-3.5 shadow-md flex items-center justify-between gap-3 border-b border-rose-400/40">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5 text-amber-200" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-extrabold truncate">
              {lang === 'bn' ? 'সদস্যপদ বাতিলের আবেদন' : 'Request Membership Cancellation'}
            </h2>
            <p className="text-[11px] text-rose-100/90 truncate">
              {lang === 'bn'
                ? `নিয়ম ২: ${toLocalDigits(noticeDays, lang)} দিনের অগ্রিম নোটিশ`
                : `Rule 2: ${noticeDays}-day public advance notice`}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleClose}
          disabled={saving}
          className="p-2 rounded-xl bg-white/15 hover:bg-white/25 active:scale-95"
          aria-label="Close"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain px-4 pt-4 pb-32">
        <div className="max-w-lg mx-auto">
          {doneDate ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-emerald-200 dark:border-emerald-800 p-6 text-center space-y-4 shadow-sm">
              <div className="w-14 h-14 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-extrabold">
                  {lang === 'bn' ? '৩০ দিনের নোটিশ শুরু হয়েছে' : `${noticeDays}-Day Notice Started`}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {lang === 'bn'
                    ? `সকল সদস্যকে অবগত করা হয়েছে। ${doneDate} তারিখের পর অ্যাডমিন আপনার সদস্যপদ চূড়ান্তভাবে বাতিল করতে পারবেন।`
                    : `All members have been notified. An Admin can finalize your cancellation after ${doneDate}.`}
                </p>
              </div>
              <button
                type="button"
                onClick={handleClose}
                className="w-full py-3 rounded-xl bg-[#064e3b] text-white text-sm font-bold"
              >
                {lang === 'bn' ? 'সম্পন্ন' : 'Done'}
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300/70 dark:border-amber-800/70 p-4 space-y-1.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                <div className="flex items-center gap-1.5 font-extrabold">
                  <CalendarClock className="w-4 h-4 shrink-0" />
                  <span>
                    {lang === 'bn' ? 'গুরুত্বপূর্ণ নীতিমালা (নিয়ম ২)' : 'Important Policy (Rule 2)'}
                  </span>
                </div>
                <p>
                  {lang === 'bn'
                    ? `সদস্যপদ বাতিল করার অন্তত ১ মাস (${toLocalDigits(noticeDays, lang)} দিন) পূর্বে সকলকে অবগত করতে হবে। আবেদন জমা দিলে স্বয়ংক্রিয়ভাবে সবার কাছে নোটিশ ও পুশ অ্যালার্ট যাবে। ${toLocalDigits(noticeDays, lang)} দিন পূর্ণ হওয়ার আগে অ্যাডমিন এটি বাতিল করতে পারবেন না।`
                    : `You must inform all members at least 1 month (${noticeDays} days) in advance. Submitting sends a public notice and push alert to everyone. Admins cannot finalize cancellation until ${noticeDays} days elapse.`}
                </p>
                <div className="pt-1 font-bold">
                  {lang === 'bn' ? 'সম্ভাব্য কার্যকর তারিখ:' : 'Earliest Effective Date:'}{' '}
                  <span className="font-mono-data">{computeEffectiveDate()}</span>
                </div>
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold">
                  {error}
                </div>
              )}

              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                <label className="text-xs font-extrabold text-slate-800 dark:text-slate-100 block">
                  {lang === 'bn' ? 'সদস্যপদ বাতিলের কারণ *' : 'Reason for Cancellation *'}
                </label>
                <textarea
                  rows={4}
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={1000}
                  placeholder={
                    lang === 'bn'
                      ? 'আপনার কারণ বিস্তারিত লিখুন...'
                      : 'Explain why you are requesting membership cancellation...'
                  }
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-rose-600"
                />
              </div>

              <label className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex items-start gap-2.5 cursor-pointer text-xs leading-relaxed">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-rose-700 rounded shrink-0"
                />
                <span>
                  {lang === 'bn'
                    ? `আমি বুঝতে পারছি যে এই নোটিশটি সকল সদস্য দেখতে পারবেন এবং ${toLocalDigits(noticeDays, lang)} দিন পরই কেবল সদস্যপদ বাতিল কার্যকর হবে। আমি প্রয়োজনে এর মধ্যে আবেদন প্রত্যাহার করতে পারব।`
                    : `I understand this notice will be visible to all members and my membership can only be finalized after ${noticeDays} days. I can withdraw this request before then.`}
                </span>
              </label>

              <button
                type="submit"
                disabled={saving}
                className="w-full py-3.5 rounded-2xl bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white font-extrabold text-sm shadow-md flex items-center justify-center gap-2 active:scale-[0.98]"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {lang === 'bn' ? 'জমা হচ্ছে...' : 'Submitting Notice...'}
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-4 h-4" />
                    {lang === 'bn' ? '৩০ দিনের বাতিল নোটিশ জমা দিন' : `Submit ${noticeDays}-Day Notice`}
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
