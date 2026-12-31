import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  FileCheck2,
  FileText,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { CONSENT_VERSION, getConsentDeclaration } from '../constants/consent';
import type { Language, MemberConsent } from '../types';
import { formatDate, formatTime } from '../utils/format';

interface EConsentCardProps {
  accepted: boolean;
  onChange: (checked: boolean) => void;
  error?: string;
  onOpenRules?: () => void;
}

export function EConsentCard({ accepted, onChange, error, onOpenRules }: EConsentCardProps) {
  const { lang, t } = useLanguage();
  const [openModal, setOpenModal] = useState(false);
  const declaration = getConsentDeclaration(lang);

  return (
    <>
      <div
        className={`rounded-2xl border p-4 space-y-3 transition-colors ${
          error
            ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-400 dark:border-rose-700'
            : accepted
              ? 'bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-700'
              : 'bg-white dark:bg-slate-900 border-amber-300/80 dark:border-amber-700/60'
        }`}
      >
        <div className="flex items-start gap-2.5">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              accepted
                ? 'bg-emerald-700 text-white'
                : 'bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300'
            }`}
          >
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                {t('eConsentTitle')}
              </h3>
              <span className="text-[10px] font-mono-data px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                v{CONSENT_VERSION}
              </span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed mt-0.5">
              {declaration.intro}
            </p>
          </div>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setOpenModal(true)}
            className="flex-1 min-h-[38px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-100/70 dark:hover:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
          >
            <FileText className="w-3.5 h-3.5" />
            {t('readFullDeclaration')}
          </button>
          {onOpenRules && (
            <button
              type="button"
              onClick={onOpenRules}
              className="min-h-[38px] px-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 border border-amber-300/60 dark:border-amber-700/60 text-amber-900 dark:text-amber-300 text-xs font-semibold flex items-center justify-center gap-1 shrink-0 transition-colors"
            >
              {lang === 'bn' ? 'নিয়মাবলী' : 'Rules'}
            </button>
          )}
        </div>

        <label className="flex items-start gap-2.5 cursor-pointer select-none pt-1">
          <input
            type="checkbox"
            checked={accepted}
            onChange={(e) => onChange(e.target.checked)}
            className="mt-0.5 w-4 h-4 rounded accent-emerald-700 shrink-0"
          />
          <span className="text-xs font-medium text-slate-800 dark:text-slate-200 leading-snug">
            {t('eConsentCheckboxLabel')}
          </span>
        </label>

        {error && (
          <p className="text-[11px] font-semibold text-rose-700 dark:text-rose-400">
            {error}
          </p>
        )}
      </div>

      <EConsentModal
        open={openModal}
        onClose={() => setOpenModal(false)}
        onAccept={() => {
          onChange(true);
          setOpenModal(false);
        }}
        showAcceptButton
      />
    </>
  );
}

interface EConsentModalProps {
  open: boolean;
  initialLang?: Language;
  onClose: () => void;
  onAccept?: () => void;
  showAcceptButton?: boolean;
}

export function EConsentModal({
  open,
  initialLang,
  onClose,
  onAccept,
  showAcceptButton = false,
}: EConsentModalProps) {
  const { lang, t } = useLanguage();
  const [viewLang, setViewLang] = useState<Language>(initialLang || lang);

  useEffect(() => {
    if (open) setViewLang(initialLang || lang);
  }, [open, initialLang, lang]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const declaration = getConsentDeclaration(viewLang);

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[440px] max-h-[85dvh] flex flex-col rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl animate-sheet-up overflow-hidden"
      >
        <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <FileCheck2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
              {t('eConsentTitle')}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t('consentVersionLabel')}: v{CONSENT_VERSION}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 shrink-0"
            aria-label={t('close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pt-3 flex gap-1.5 shrink-0">
          {(['bn', 'en'] as const).map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => setViewLang(code)}
              className={`flex-1 min-h-[34px] rounded-lg text-xs font-semibold transition-colors ${
                viewLang === code
                  ? 'bg-emerald-800 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {code === 'bn' ? 'বাংলা' : 'English'}
            </button>
          ))}
        </div>

        <div className="p-5 overflow-y-auto space-y-3 text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
          <p className="font-semibold text-slate-900 dark:text-slate-100">
            {declaration.intro}
          </p>
          <div className="space-y-2.5">
            {declaration.items.map((line, i) => (
              <div
                key={i}
                className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 p-3 text-xs leading-relaxed"
              >
                {line}
              </div>
            ))}
          </div>
        </div>

        <div className="p-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex gap-2 shrink-0 pb-safe">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold"
          >
            {t('close')}
          </button>
          {showAcceptButton && onAccept && (
            <button
              type="button"
              onClick={onAccept}
              className="flex-1 min-h-[44px] rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              {t('eConsentAgreeBtn')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

interface EConsentProofModalProps {
  open: boolean;
  consent?: MemberConsent | null;
  fallbackName?: string;
  fallbackPhone?: string;
  title?: string;
  onClose: () => void;
}

export function EConsentProofModal({
  open,
  consent,
  fallbackName,
  fallbackPhone,
  title,
  onClose,
}: EConsentProofModalProps) {
  const { lang, t } = useLanguage();
  const [viewLang, setViewLang] = useState<Language>(consent?.language || lang);

  useEffect(() => {
    if (open) setViewLang(consent?.language || lang);
  }, [open, consent?.language, lang]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const declaration = getConsentDeclaration(viewLang);
  const accepted = Boolean(consent?.accepted);
  const dateStr = consent?.acceptedAt ? formatDate(consent.acceptedAt, lang) : '';
  const timeStr = consent?.acceptedAt ? formatTime(consent.acceptedAt, lang) : '';

  return (
    <div
      className="fixed inset-0 z-[92] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[440px] max-h-[85dvh] flex flex-col rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl animate-sheet-up overflow-hidden"
      >
        <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <div className="space-y-1 min-w-0">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <FileCheck2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span className="truncate">{title || t('myEConsentTitle')}</span>
            </h2>
            {accepted ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 text-[11px] font-bold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {t('eConsentAcceptedBadge')}
              </span>
            ) : (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 text-[11px] font-semibold">
                {t('consentNotRecorded')}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 shrink-0"
            aria-label={t('close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {accepted && consent && (
            <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/35 border border-emerald-200/80 dark:border-emerald-800/70 p-3.5 space-y-1.5 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t('signedByLabel')}</span>
                <span className="font-bold text-slate-900 dark:text-slate-100 text-right truncate">
                  {consent.fullName || fallbackName || '—'}
                </span>
              </div>
              {(consent.phone || fallbackPhone) && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">{t('mobileNumber')}</span>
                  <span className="font-mono-data text-slate-800 dark:text-slate-200">
                    {consent.phone || fallbackPhone}
                  </span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t('consentDateLabel')}</span>
                <span className="font-medium text-slate-800 dark:text-slate-200 tabular-nums text-right">
                  {dateStr ? `${dateStr}${timeStr ? ` · ${timeStr}` : ''}` : '—'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t('consentVersionLabel')}</span>
                <span className="font-mono-data font-semibold text-emerald-800 dark:text-emerald-300">
                  v{consent.version || CONSENT_VERSION}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t('consentLanguageLabel')}</span>
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {consent.language === 'bn' ? 'বাংলা' : 'English'}
                </span>
              </div>
            </div>
          )}

          <div className="flex gap-1.5">
            {(['bn', 'en'] as const).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setViewLang(code)}
                className={`flex-1 min-h-[34px] rounded-lg text-xs font-semibold transition-colors ${
                  viewLang === code
                    ? 'bg-emerald-800 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {code === 'bn' ? 'বাংলা' : 'English'}
              </button>
            ))}
          </div>

          <div className="space-y-2.5 text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
            <p className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
              {declaration.intro}
            </p>
            {declaration.items.map((line, i) => (
              <div
                key={i}
                className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 p-3"
              >
                {line}
              </div>
            ))}
          </div>
        </div>

        <div className="p-4 pt-3 border-t border-slate-100 dark:border-slate-800 shrink-0 pb-safe">
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[44px] rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold"
          >
            {t('close')}
          </button>
        </div>
      </div>
    </div>
  );
}
