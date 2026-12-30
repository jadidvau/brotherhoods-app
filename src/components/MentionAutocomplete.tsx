import { useMemo } from 'react';
import { Avatar } from './Avatar';
import { EVERYONE_MENTION_UID } from '../utils/mentionUtils';
import type { Language } from '../types';

export interface MentionableMember {
  uid: string;
  name: string;
  designation?: string | null;
  memberId?: string | null;
  photoUrl?: string | null;
}

export interface MentionSuggestionItem {
  uid: string;
  name: string;
  displayName: string;
  designation: string;
  memberId: string;
  photoUrl: string | null;
  isEveryone: boolean;
}

export interface MentionTriggerMatch {
  query: string;
  startIndex: number;
}

/**
 * Detects an active `@query` mention token immediately before the end of the text
 * (or cursor position when provided).
 */
export function detectMentionTrigger(
  value: string,
  cursorPos?: number | null
): MentionTriggerMatch | null {
  const slice =
    typeof cursorPos === 'number' && cursorPos >= 0 && cursorPos <= value.length
      ? value.slice(0, cursorPos)
      : value;
  const match = slice.match(/(?:^|\s)@([^\s@]*)$/);
  if (!match) return null;
  const query = match[1] ?? '';
  const tokenWithAt = `@${query}`;
  const startIndex = slice.lastIndexOf(tokenWithAt);
  if (startIndex < 0) return null;
  return { query, startIndex };
}

/**
 * Applies a selected mention into the input text at the trigger position.
 */
export function applyMentionSelection(
  currentText: string,
  triggerStart: number,
  mentionName: string,
  triggerQueryLength?: number
): string {
  const insertText = `@${mentionName} `;
  if (triggerStart >= 0 && triggerStart <= currentText.length) {
    const afterIndex =
      typeof triggerQueryLength === 'number' && triggerQueryLength >= 0
        ? Math.min(currentText.length, triggerStart + 1 + triggerQueryLength)
        : currentText.length;
    const before = currentText.slice(0, triggerStart);
    const after = currentText.slice(afterIndex).replace(/^\s*/, '');
    return after ? `${before}${insertText}${after}` : `${before}${insertText}`;
  }
  return `${currentText}${currentText && !currentText.endsWith(' ') ? ' ' : ''}${insertText}`;
}

export function buildMentionSuggestions(
  query: string,
  members: MentionableMember[],
  lang: Language
): MentionSuggestionItem[] {
  const q = query.trim().toLowerCase();
  const everyoneLabel = lang === 'bn' ? 'সবাই' : 'everyone';
  const everyoneItem: MentionSuggestionItem = {
    uid: EVERYONE_MENTION_UID,
    name: everyoneLabel,
    displayName: lang === 'bn' ? '@সবাই (Everyone)' : '@everyone (All members)',
    designation:
      lang === 'bn'
        ? 'সকল সদস্যকে নোটিফিকেশন পাঠান'
        : 'Notify all verified members',
    memberId: 'ALL',
    photoUrl: null,
    isEveryone: true,
  };

  // Always show @everyone / @সবাই first on bare "@", "@e", "@a", "@স", etc., even while members load
  const showEveryone =
    !q ||
    'everyone'.includes(q) ||
    'all'.includes(q) ||
    'সবাই'.includes(q);

  const filteredMembers: MentionSuggestionItem[] = members
    .filter((m) => {
      if (!m.uid || !m.name) return false;
      if (!q) return true;
      const nameMatch = m.name.toLowerCase().includes(q);
      const idMatch = (m.memberId || '').toLowerCase().includes(q);
      const desigMatch = (m.designation || '').toLowerCase().includes(q);
      return nameMatch || idMatch || desigMatch;
    })
    .slice(0, 20)
    .map((m) => ({
      uid: m.uid,
      name: m.name,
      displayName: m.name,
      designation: m.designation || 'Member',
      memberId: m.memberId || '',
      photoUrl: m.photoUrl || null,
      isEveryone: false,
    }));

  return showEveryone ? [everyoneItem, ...filteredMembers] : filteredMembers;
}

export interface MentionAutocompleteProps {
  query: string | null;
  members: MentionableMember[];
  lang: Language;
  onSelect: (uid: string, name: string) => void;
  className?: string;
}

export function MentionAutocomplete({
  query,
  members,
  lang,
  onSelect,
  className = '',
}: MentionAutocompleteProps) {
  const suggestions = useMemo(() => {
    if (query === null) return [];
    return buildMentionSuggestions(query, members, lang);
  }, [query, members, lang]);

  if (query === null || suggestions.length === 0) {
    return null;
  }

  return (
    <div
      role="listbox"
      aria-label={lang === 'bn' ? 'সদস্য মেনশন তালিকা' : 'Mention suggestions'}
      className={`z-[90] max-h-52 overflow-y-auto overscroll-contain rounded-2xl bg-white dark:bg-slate-900 border border-amber-300/80 dark:border-amber-600/60 shadow-2xl divide-y divide-slate-100 dark:divide-slate-800 animate-fade-up ${className}`}
    >
      {suggestions.map((item) => (
        <button
          key={item.uid}
          type="button"
          role="option"
          aria-selected="false"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onSelect(item.uid, item.name)}
          className="w-full px-3 py-2.5 flex items-center gap-2.5 text-left hover:bg-emerald-50 dark:hover:bg-emerald-950/50 active:bg-emerald-100/80 dark:active:bg-emerald-900/50 transition-colors"
        >
          {item.isEveryone ? (
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-amber-400 to-emerald-700 text-white text-xs font-extrabold flex items-center justify-center shrink-0">
              @
            </div>
          ) : (
            <Avatar src={item.photoUrl} name={item.name} size="sm" />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`text-xs font-bold truncate ${
                  item.isEveryone
                    ? 'text-amber-700 dark:text-amber-300'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {item.displayName}
              </span>
              {!item.isEveryone && item.memberId && (
                <span className="text-[9px] font-mono-data px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 shrink-0">
                  {item.memberId}
                </span>
              )}
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
              {item.designation}
            </div>
          </div>
        </button>
      ))}
    </div>
  );
}
