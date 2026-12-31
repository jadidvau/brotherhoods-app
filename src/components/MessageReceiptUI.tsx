import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, CheckCheck, Eye, X } from 'lucide-react';
import type { ChatMessage, Language } from '../types';
import {
  formatSeenByCaption,
  getMessageReceiptStatus,
  getOtherDeliveredOnlyUids,
  getOtherSeenUids,
  resolveMemberProfile,
  type MessageReceiptStatus,
  type ReceiptMemberProfile,
} from '../services/chatReceiptService';
import { formatTime, isValidSafeUrl } from '../utils/format';

function MiniAvatar({
  src,
  name,
  sizeClass = 'w-4 h-4 text-[7px]',
  ringClass = 'ring-1 ring-slate-100 dark:ring-slate-950',
}: {
  src?: string | null;
  name: string;
  sizeClass?: string;
  ringClass?: string;
}) {
  const [failed, setFailed] = useState(false);
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() ?? '')
      .join('') || 'M';

  if (src && !failed && isValidSafeUrl(src)) {
    return (
      <img
        src={src}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${sizeClass} rounded-full object-cover shrink-0 bg-emerald-900 ${ringClass}`}
      />
    );
  }

  return (
    <span
      aria-label={name}
      className={`${sizeClass} rounded-full shrink-0 inline-flex items-center justify-center font-bold bg-emerald-royal-gradient text-amber-200 ${ringClass}`}
    >
      {initials}
    </span>
  );
}

/** Single muted check (Sent), double muted checks (Delivered), or double gold checks (Seen). */
export function MessageReceiptTicks({
  status,
  lang,
  showLabel = false,
  onDark = true,
}: {
  status: MessageReceiptStatus;
  lang: Language;
  showLabel?: boolean;
  onDark?: boolean;
}) {
  const label =
    status === 'seen'
      ? lang === 'bn'
        ? 'দেখেছেন'
        : 'Seen'
      : status === 'delivered'
        ? lang === 'bn'
          ? 'পৌঁছেছে'
          : 'Delivered'
        : lang === 'bn'
          ? 'পাঠানো হয়েছে'
          : 'Sent';

  const iconClass =
    status === 'seen'
      ? onDark
        ? 'text-amber-300'
        : 'text-emerald-600 dark:text-amber-300'
      : onDark
        ? 'text-emerald-200/75'
        : 'text-slate-400 dark:text-slate-500';

  return (
    <span
      className="inline-flex items-center gap-0.5 shrink-0"
      title={label}
      aria-label={label}
    >
      {status === 'sent' ? (
        <Check className={`w-3.5 h-3.5 ${iconClass}`} strokeWidth={2.2} />
      ) : (
        <CheckCheck className={`w-3.5 h-3.5 ${iconClass}`} strokeWidth={2.2} />
      )}
      {showLabel && (
        <span
          className={`text-[9px] font-medium leading-none ${
            status === 'seen'
              ? onDark
                ? 'text-amber-200'
                : 'text-emerald-700 dark:text-amber-300'
              : onDark
                ? 'text-emerald-200/80'
                : 'text-slate-400'
          }`}
        >
          {label}
        </span>
      )}
    </span>
  );
}

/**
 * Meta Messenger-style tiny circular avatars + "Seen by Name1, Name2 +N more" caption.
 * Returns null if NO other member has seen the message.
 */
export function SeenByRow({
  viewerUids,
  directory,
  lang,
  align = 'end',
  maxNames = 3,
  compact = false,
  onClick,
}: {
  viewerUids: string[];
  directory: Map<string, ReceiptMemberProfile>;
  lang: Language;
  align?: 'start' | 'end';
  maxNames?: number;
  compact?: boolean;
  onClick?: () => void;
}) {
  if (!viewerUids || viewerUids.length === 0) return null;

  const caption = formatSeenByCaption(viewerUids, directory, lang, maxNames);
  const avatarUids = viewerUids.slice(0, compact ? 3 : 4);

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick?.();
      }}
      className={`group flex items-center gap-1.5 mt-0.5 px-1 max-w-full text-left hover:opacity-90 active:scale-[0.98] transition-all ${
        align === 'end' ? 'ml-auto justify-end' : 'mr-auto justify-start'
      }`}
    >
      <span className="flex items-center -space-x-1.5 shrink-0">
        {avatarUids.map((uid) => {
          const member = resolveMemberProfile(uid, directory, lang);
          return (
            <MiniAvatar
              key={uid}
              src={member.photoUrl}
              name={member.name}
              sizeClass={compact ? 'w-3.5 h-3.5 text-[6px]' : 'w-4 h-4 text-[7px]'}
              ringClass="ring-1 ring-slate-100 dark:ring-slate-950"
            />
          );
        })}
      </span>
      <span
        className={`${
          compact ? 'text-[9.5px]' : 'text-[10px]'
        } leading-tight text-slate-500 dark:text-slate-400 group-hover:text-emerald-700 dark:group-hover:text-amber-300 truncate max-w-[230px]`}
      >
        {caption}
      </span>
    </button>
  );
}

/** Format a receipt timestamp safely using existing app clock format. */
function formatSeenTimestamp(ms: number | undefined, lang: Language): string {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return '';
  try {
    return formatTime(ms, lang);
  } catch {
    return '';
  }
}

/** Compact "Message Info / মেসেজের তথ্য" bottom sheet rendered via portal. */
export function MessageInfoSheet({
  message,
  directory,
  lang,
  currentUid,
  quickEmojis,
  onQuickReact,
  onClose,
}: {
  message: ChatMessage | null;
  directory: Map<string, ReceiptMemberProfile>;
  lang: Language;
  currentUid: string;
  quickEmojis?: string[];
  onQuickReact?: (msg: ChatMessage, emoji: string) => void;
  onClose: () => void;
}) {
  if (!message || typeof document === 'undefined') return null;

  const seenUids = getOtherSeenUids(message);
  const seenAtMap = message.seenAt || {};
  seenUids.sort((a, b) => (seenAtMap[b] || 0) - (seenAtMap[a] || 0));

  const deliveredOnlyUids = getOtherDeliveredOnlyUids(message);
  const isMine = message.senderId === currentUid;
  const status = getMessageReceiptStatus(message);

  const previewText = message.deleted
    ? lang === 'bn'
      ? 'বার্তাটি মুছে ফেলা হয়েছে'
      : 'Message deleted'
    : message.type === 'image'
      ? lang === 'bn'
        ? '📷 ছবি'
        : '📷 Photo'
      : message.type === 'voice'
        ? lang === 'bn'
          ? '🎤 ভয়েস নোট'
          : '🎤 Voice note'
        : message.type === 'file'
          ? `📎 ${message.fileName || 'File'}`
          : message.type === 'location'
            ? `📍 ${message.location?.label || 'Location'}`
            : message.text || message.metaTitle || '';

  return createPortal(
    <div
      data-chat-bubble-popup="true"
      className="fixed inset-0 z-[90] bg-black/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={lang === 'bn' ? 'মেসেজের তথ্য' : 'Message Info'}
        className="w-full max-w-[460px] max-h-[82dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl animate-sheet-up pb-safe overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Eye className="w-4 h-4 text-emerald-700 dark:text-amber-300 shrink-0" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
              {lang === 'bn' ? 'মেসেজের তথ্য' : 'Message Info'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
            className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-300 flex items-center justify-center hover:bg-slate-200 dark:hover:bg-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto px-5 py-4 space-y-4">
          {/* Message Preview */}
          <div
            className={`rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
              isMine
                ? 'bg-emerald-800 text-white ml-auto max-w-[90%]'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 max-w-[90%]'
            }`}
          >
            {!isMine && message.senderName && (
              <div className="text-[10px] font-bold text-emerald-700 dark:text-amber-300 mb-0.5">
                {message.senderName}
              </div>
            )}
            <p className="whitespace-pre-wrap break-words line-clamp-4">{previewText}</p>
            <div
              className={`flex items-center justify-end gap-1.5 mt-1 text-[10px] ${
                isMine ? 'text-emerald-200' : 'text-slate-400'
              }`}
            >
              <span>{formatTime(message.createdAt, lang)}</span>
              {isMine && (
                <MessageReceiptTicks status={status} lang={lang} showLabel onDark />
              )}
            </div>
          </div>

          {/* Optional Quick Reaction Bar (used from Quick-Chat Popup) */}
          {quickEmojis && quickEmojis.length > 0 && onQuickReact && !message.deleted && (
            <div className="flex items-center justify-around py-1 px-2 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70">
              {quickEmojis.map((em) => {
                const reacted = (message.reactions?.[em] || []).includes(currentUid);
                return (
                  <button
                    key={em}
                    type="button"
                    onClick={() => onQuickReact(message, em)}
                    className={`w-10 h-10 rounded-xl text-xl flex items-center justify-center transition-transform active:scale-125 ${
                      reacted
                        ? 'bg-emerald-100 dark:bg-emerald-950 ring-1 ring-emerald-500/60'
                        : 'hover:bg-slate-200/70 dark:hover:bg-slate-700'
                    }`}
                  >
                    {em}
                  </button>
                );
              })}
            </div>
          )}

          {/* Seen By Section */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-emerald-800 dark:text-amber-300">
              <span className="inline-flex items-center gap-1.5">
                <CheckCheck className="w-3.5 h-3.5 text-amber-500 dark:text-amber-300" />
                {lang === 'bn' ? 'দেখেছেন' : 'Seen by'}
              </span>
              <span className="tabular-nums">{seenUids.length}</span>
            </div>

            {seenUids.length === 0 ? (
              <p className="text-xs text-slate-400 dark:text-slate-500 py-2 px-3 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                {lang === 'bn'
                  ? 'এখনো কেউ দেখেননি'
                  : 'No other member has seen this message yet'}
              </p>
            ) : (
              <div className="space-y-1.5">
                {seenUids.map((uid) => {
                  const member = resolveMemberProfile(uid, directory, lang);
                  const seenTime = formatSeenTimestamp(seenAtMap[uid], lang);
                  return (
                    <div
                      key={uid}
                      className="flex items-center gap-3 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/50 dark:border-slate-700/50"
                    >
                      <MiniAvatar
                        src={member.photoUrl}
                        name={member.name}
                        sizeClass="w-8 h-8 text-[10px]"
                        ringClass="ring-1 ring-amber-400/50"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                          {member.name}
                        </div>
                        {member.designation && (
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                            {member.designation}
                          </div>
                        )}
                      </div>
                      {seenTime && (
                        <span className="text-[10px] font-medium text-emerald-700 dark:text-amber-300 tabular-nums shrink-0">
                          {seenTime}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Delivered To Section */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <CheckCheck className="w-3.5 h-3.5" />
                {lang === 'bn' ? 'পৌঁছেছে (এখনো দেখেননি)' : 'Delivered to'}
              </span>
              <span className="tabular-nums">{deliveredOnlyUids.length}</span>
            </div>

            {deliveredOnlyUids.length === 0 ? (
              <p className="text-xs text-slate-400 dark:text-slate-500 py-2 px-3 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                {seenUids.length > 0
                  ? lang === 'bn'
                    ? 'অপেক্ষমাণ কেউ নেই'
                    : 'No pending deliveries'
                  : lang === 'bn'
                    ? 'এখনো অন্য কোনো ডিভাইসে পৌঁছায়নি'
                    : 'Not yet delivered to other members'}
              </p>
            ) : (
              <div className="space-y-1.5">
                {deliveredOnlyUids.map((uid) => {
                  const member = resolveMemberProfile(uid, directory, lang);
                  return (
                    <div
                      key={uid}
                      className="flex items-center gap-3 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/40 dark:border-slate-700/40"
                    >
                      <MiniAvatar
                        src={member.photoUrl}
                        name={member.name}
                        sizeClass="w-8 h-8 text-[10px]"
                        ringClass="ring-1 ring-slate-300 dark:ring-slate-600"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                          {member.name}
                        </div>
                        {member.designation && (
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                            {member.designation}
                          </div>
                        )}
                      </div>
                      <span className="text-[10px] text-slate-400 dark:text-slate-500 shrink-0">
                        {lang === 'bn' ? 'পৌঁছেছে' : 'Delivered'}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
