import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Radio, X } from 'lucide-react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from '../config/firebase';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import { sendPushNotification } from '../services/pushService';
import { formatFriendlyError } from '../utils/firestoreErrors';

function toDatetimeLocalPlusHours(hours: number): string {
  const d = new Date(Date.now() + hours * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface AddNoticeSheetProps {
  open: boolean;
  onClose: () => void;
}

export function AddNoticeSheet({ open, onClose }: AddNoticeSheetProps) {
  const { firebaseUser, profile, isAdmin } = useAuth();
  const { lang, t } = useLanguage();
  const { showToast } = useToast();

  const [titleEn, setTitleEn] = useState('');
  const [titleBn, setTitleBn] = useState('');
  const [category, setCategory] = useState<'urgent' | 'meeting' | 'event' | 'general'>('general');
  const [bodyEn, setBodyEn] = useState('');
  const [bodyBn, setBodyBn] = useState('');
  const [showInTicker, setShowInTicker] = useState(false);
  const [tickerText, setTickerText] = useState('');
  const [tickerExpiresAt, setTickerExpiresAt] = useState(() => toDatetimeLocalPlusHours(24));
  const [saving, setSaving] = useState(false);

  // Reset fields cleanly each time the sheet opens
  useEffect(() => {
    if (!open) return;
    setTitleEn('');
    setTitleBn('');
    setCategory('general');
    setBodyEn('');
    setBodyBn('');
    setShowInTicker(false);
    setTickerText('');
    setTickerExpiresAt(toDatetimeLocalPlusHours(24));
  }, [open]);

  // Lock background scroll & support Escape key while open
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, saving, onClose]);

  if (!open) return null;

  const handlePostNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !firebaseUser?.uid || !isAdmin) return;
    if (!titleEn.trim() || !bodyEn.trim()) {
      showToast(t('validationRequired'), 'error');
      return;
    }

    let expiresIso: string | null = null;
    if (showInTicker) {
      const dt = new Date(tickerExpiresAt);
      if (!tickerExpiresAt || Number.isNaN(dt.getTime())) {
        showToast(t('tickerExpiryRequired'), 'error');
        return;
      }
      expiresIso = dt.toISOString();
    }

    setSaving(true);
    try {
      const tEn = titleEn.trim();
      const tBn = titleBn.trim() || tEn;
      const bEn = bodyEn.trim();
      const bBn = bodyBn.trim() || bEn;
      await addDoc(collection(db, 'notices'), {
        title: tEn,
        titleBn: tBn,
        body: bEn,
        bodyBn: bBn,
        category,
        showInTicker: Boolean(showInTicker),
        tickerText: showInTicker ? tickerText.trim() || null : null,
        tickerExpiresAt: showInTicker ? expiresIso : null,
        createdBy: firebaseUser.uid,
        createdByName: profile?.fullName || 'Admin',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await addDoc(collection(db, 'notifications'), {
        targetUid: 'all',
        titleEn: tEn,
        titleBn: tBn,
        bodyEn: bEn.slice(0, 140),
        bodyBn: bBn.slice(0, 140),
        category: 'notice',
        linkTab: 'notices',
        read: false,
        createdAt: serverTimestamp(),
      });
      sendPushNotification({
        title: `New Notice: ${tEn}`,
        body: bEn.slice(0, 140),
        targetAll: true,
        urlTab: 'notices',
      });
      showToast(t('noticePublished'), 'success');
      onClose();
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setSaving(false);
    }
  };

  const sheet = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'bn' ? 'নতুন নোটিশ' : 'Add Notice'}
      className="fixed inset-0 z-[999] flex flex-col bg-slate-50 dark:bg-emerald-950"
    >
      {/* Sticky Top Header */}
      <header className="shrink-0 bg-white dark:bg-emerald-950 border-b border-slate-200 dark:border-emerald-900 pt-[max(env(safe-area-inset-top),0.75rem)] pb-3 px-4">
        <div className="w-full max-w-[480px] mx-auto flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="min-h-[40px] px-2 -ml-2 rounded-xl flex items-center gap-1 text-sm font-medium text-slate-600 dark:text-emerald-200 hover:bg-slate-100 dark:hover:bg-emerald-900/60 disabled:opacity-50"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t('back')}</span>
          </button>

          <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
            {lang === 'bn' ? 'নতুন নোটিশ' : 'Add Notice'}
          </h2>

          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label={t('close')}
            className="w-10 h-10 -mr-2 rounded-xl flex items-center justify-center text-slate-600 dark:text-emerald-200 hover:bg-slate-100 dark:hover:bg-emerald-900/60 disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Full-Height Scrollable Form Body (no items-center / justify-center) */}
      <form
        onSubmit={handlePostNotice}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-4 pb-24 space-y-4"
      >
        <div className="w-full max-w-[480px] mx-auto space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700 dark:text-emerald-100">
              {lang === 'bn' ? 'শিরোনাম (ইংরেজি) *' : 'Title (EN) *'}
            </label>
            <input
              required
              value={titleEn}
              onChange={(e) => setTitleEn(e.target.value)}
              placeholder={lang === 'bn' ? 'নোটিশের ইংরেজি শিরোনাম লিখুন' : 'Enter notice title in English'}
              className="w-full min-h-[46px] px-4 rounded-xl bg-white dark:bg-[#0E241E] border border-slate-300 dark:border-emerald-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-emerald-200/40 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700 dark:text-emerald-100">
              {lang === 'bn' ? 'শিরোনাম (বাংলা, ঐচ্ছিক)' : 'Title (BN, optional)'}
            </label>
            <input
              value={titleBn}
              onChange={(e) => setTitleBn(e.target.value)}
              placeholder={lang === 'bn' ? 'নোটিশের বাংলা শিরোনাম লিখুন' : 'Enter notice title in Bangla'}
              className="w-full min-h-[46px] px-4 rounded-xl bg-white dark:bg-[#0E241E] border border-slate-300 dark:border-emerald-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-emerald-200/40 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700 dark:text-emerald-100">
              {lang === 'bn' ? 'ধরন / ক্যাটাগরি' : 'Category'}
            </label>
            <select
              value={category}
              onChange={(e) => {
                const v = e.target.value as 'urgent' | 'meeting' | 'event' | 'general';
                setCategory(v);
                if (v === 'urgent' && !showInTicker) {
                  setShowInTicker(true);
                  setTickerExpiresAt(toDatetimeLocalPlusHours(24));
                }
              }}
              className="w-full min-h-[46px] px-3.5 rounded-xl bg-white dark:bg-[#0E241E] border border-slate-300 dark:border-emerald-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              <option value="general">{t('general')}</option>
              <option value="urgent">{t('urgent')}</option>
              <option value="meeting">{t('meeting')}</option>
              <option value="event">{t('event')}</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700 dark:text-emerald-100">
              {lang === 'bn' ? 'বিস্তারিত বিবরণ (ইংরেজি) *' : 'Notice Details (EN) *'}
            </label>
            <textarea
              required
              rows={4}
              value={bodyEn}
              onChange={(e) => setBodyEn(e.target.value)}
              placeholder={lang === 'bn' ? 'নোটিশের বিস্তারিত ইংরেজিতে লিখুন...' : 'Write full notice details in English...'}
              className="w-full p-3.5 rounded-xl bg-white dark:bg-[#0E241E] border border-slate-300 dark:border-emerald-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-emerald-200/40 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700 dark:text-emerald-100">
              {lang === 'bn' ? 'বিস্তারিত বিবরণ (বাংলা, ঐচ্ছিক)' : 'Notice Details (BN, optional)'}
            </label>
            <textarea
              rows={4}
              value={bodyBn}
              onChange={(e) => setBodyBn(e.target.value)}
              placeholder={lang === 'bn' ? 'নোটিশের বিস্তারিত বাংলায় লিখুন...' : 'Write full notice details in Bangla...'}
              className="w-full p-3.5 rounded-xl bg-white dark:bg-[#0E241E] border border-slate-300 dark:border-emerald-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-emerald-200/40 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          {/* Live Ticker Controls */}
          <div className="rounded-2xl bg-emerald-50/80 dark:bg-[#0E241E] border border-emerald-200 dark:border-emerald-800 p-4 space-y-3">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-xs font-bold text-emerald-950 dark:text-emerald-100 flex items-center gap-2">
                <Radio className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{t('showInTicker')}</span>
              </span>
              <input
                type="checkbox"
                checked={showInTicker}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setShowInTicker(checked);
                  if (checked && !tickerExpiresAt) {
                    setTickerExpiresAt(toDatetimeLocalPlusHours(24));
                  }
                }}
                className="w-5 h-5 accent-emerald-700 shrink-0"
              />
            </label>

            {showInTicker && (
              <div className="space-y-3 pt-1">
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-emerald-200">
                    {t('tickerExpiryLabel')} *
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: t('preset6h'), hours: 6 },
                      { label: t('preset24h'), hours: 24 },
                      { label: t('preset3d'), hours: 72 },
                      { label: t('preset7d'), hours: 168 },
                    ].map((preset) => (
                      <button
                        key={preset.hours}
                        type="button"
                        onClick={() => setTickerExpiresAt(toDatetimeLocalPlusHours(preset.hours))}
                        className="min-h-[34px] px-3 rounded-lg bg-white dark:bg-emerald-950 border border-emerald-300 dark:border-emerald-700 text-xs font-semibold text-emerald-900 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/60"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="datetime-local"
                    required={showInTicker}
                    value={tickerExpiresAt}
                    onChange={(e) => setTickerExpiresAt(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-white dark:bg-emerald-950 border border-slate-300 dark:border-emerald-700 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-emerald-200">
                    {t('tickerTextOptional')}
                  </label>
                  <input
                    value={tickerText}
                    onChange={(e) => setTickerText(e.target.value)}
                    maxLength={240}
                    placeholder={t('tickerTextPlaceholder')}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-emerald-950 border border-slate-300 dark:border-emerald-700 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[48px] rounded-2xl bg-emerald-800 hover:bg-emerald-900 dark:bg-amber-400 dark:hover:bg-amber-300 dark:text-emerald-950 disabled:opacity-50 text-white text-sm font-bold transition-colors shadow-sm"
          >
            {saving ? t('loading') : t('postNotice')}
          </button>
        </div>
      </form>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(sheet, document.body);
  }
  return sheet;
}
