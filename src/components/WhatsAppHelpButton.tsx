import { useLanguage } from '../context/LanguageContext';

const DEFAULT_SUPPORT_WHATSAPP = '8801904031478';
const SUPPORT_MESSAGE =
  "Assalamu Alaikum, I need help regarding Brotherhood'S app.";

/**
 * Normalizes a phone/WhatsApp string into international digits for wa.me links.
 * Falls back to the organization's default WhatsApp support number if blank.
 */
export function normalizeWhatsAppNumber(raw?: string | null): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (!digits) return DEFAULT_SUPPORT_WHATSAPP;
  if (digits.startsWith('880')) return digits;
  if (digits.startsWith('0') && digits.length === 11) return `88${digits}`;
  return digits;
}

export function buildWhatsAppSupportUrl(rawNumber?: string | null): string {
  const number = normalizeWhatsAppNumber(rawNumber);
  return `https://wa.me/${number}?text=${encodeURIComponent(SUPPORT_MESSAGE)}`;
}

export function openWhatsAppSupport(rawNumber?: string | null): void {
  const url = buildWhatsAppSupportUrl(rawNumber);
  window.open(url, '_blank', 'noopener,noreferrer');
}

export function WhatsAppIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M12.04 2C6.51 2 2.02 6.49 2.02 12.02c0 1.77.46 3.5 1.34 5.02L2 22l5.12-1.34a9.97 9.97 0 0 0 4.92 1.26h.01c5.53 0 10.02-4.49 10.02-10.02C22.07 6.49 17.57 2 12.04 2Zm5.84 14.17c-.24.68-1.43 1.3-1.97 1.38-.5.07-1.14.1-1.84-.12-.43-.14-.98-.32-1.69-.63-2.97-1.28-4.91-4.27-5.06-4.47-.15-.2-1.21-1.61-1.21-3.07 0-1.46.76-2.18 1.03-2.48.27-.3.59-.37.79-.37.2 0 .4 0 .57.01.18.01.43-.07.67.51.25.6.84 2.05.91 2.2.07.15.12.32.02.52-.1.2-.15.32-.3.5-.15.17-.31.38-.44.51-.15.15-.3.31-.13.6.17.3.76 1.25 1.63 2.02 1.12 1 2.06 1.31 2.36 1.46.3.15.47.12.64-.07.17-.2.74-.86.94-1.16.2-.3.4-.25.67-.15.27.1 1.72.81 2.02.96.3.15.5.22.57.35.07.12.07.72-.17 1.4Z" />
    </svg>
  );
}

interface WhatsAppHelpButtonProps {
  whatsappNumber?: string | null;
  variant?: 'card' | 'button' | 'menu';
  className?: string;
}

export function WhatsAppHelpButton({
  whatsappNumber,
  variant = 'button',
  className = '',
}: WhatsAppHelpButtonProps) {
  const { t } = useLanguage();

  const handleClick = () => openWhatsAppSupport(whatsappNumber);

  if (variant === 'menu') {
    return (
      <button
        type="button"
        onClick={handleClick}
        className={`w-full min-h-[52px] px-4 flex items-center justify-between text-sm text-slate-800 dark:text-slate-200 hover:bg-emerald-50/60 dark:hover:bg-emerald-950/30 transition-colors ${className}`}
      >
        <span className="flex items-center gap-3 min-w-0">
          <WhatsAppIcon className="w-4 h-4 text-[#25D366] shrink-0" />
          <span className="truncate">{t('helpChatAdmin')}</span>
        </span>
        <span className="text-[11px] font-semibold text-[#128C7E] dark:text-[#25D366] shrink-0">
          WhatsApp
        </span>
      </button>
    );
  }

  if (variant === 'card') {
    return (
      <button
        type="button"
        onClick={handleClick}
        className={`w-full rounded-2xl bg-[#25D366]/10 dark:bg-[#25D366]/15 border border-[#25D366]/35 hover:border-[#25D366]/60 p-4 flex items-center gap-3.5 text-left transition-all active:scale-[0.99] ${className}`}
      >
        <div className="w-11 h-11 rounded-xl bg-[#25D366] text-white flex items-center justify-center shrink-0 shadow-sm">
          <WhatsAppIcon className="w-6 h-6" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
            {t('helpChatAdmin')}
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-300 truncate">
            {t('helpChatAdminSubtitle')}
          </div>
        </div>
        <span className="text-xs font-bold text-[#128C7E] dark:text-[#25D366] shrink-0">
          WhatsApp
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      className={`w-full min-h-[46px] px-4 rounded-2xl bg-[#25D366] hover:bg-[#1ebe5d] text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.98] ${className}`}
    >
      <WhatsAppIcon className="w-5 h-5 shrink-0" />
      <span>{t('helpChatAdmin')}</span>
    </button>
  );
}
