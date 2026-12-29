import type { ChatMessage } from '../types';

export const EVERYONE_MENTION_UID = 'ALL';

export interface MentionSegment {
  text: string;
  isMention: boolean;
  isEveryone?: boolean;
}

/**
 * Returns true if the given message targets the specified user UID (either directly or via @everyone).
 */
export function hasMentionForUser(
  msg: Pick<ChatMessage, 'mentions' | 'senderId' | 'text'>,
  uid?: string | null
): boolean {
  if (!uid || msg.senderId === uid) return false;
  if (Array.isArray(msg.mentions) && msg.mentions.length > 0) {
    if (msg.mentions.includes(EVERYONE_MENTION_UID) || msg.mentions.includes(uid)) {
      return true;
    }
  }
  const lower = (msg.text || '').toLowerCase();
  if (/(^|\s)@(everyone|all|সবাই)(?=\s|$|[.,!?।])/i.test(lower)) {
    return true;
  }
  return false;
}

/**
 * Extracts matching mention UIDs (or ["ALL"]) from a message draft using known member names and tracked selections.
 */
export function resolveMentionsForMessage(
  text: string,
  members: Array<{ uid: string; name: string }>,
  preselectedUids: string[] = []
): string[] {
  const result = new Set<string>();
  const raw = text || '';

  if (/(^|\s)@(everyone|all|সবাই)(?=\s|$|[.,!?।])/i.test(raw)) {
    result.add(EVERYONE_MENTION_UID);
    return Array.from(result);
  }

  for (const uid of preselectedUids) {
    if (uid === EVERYONE_MENTION_UID) {
      return [EVERYONE_MENTION_UID];
    }
    if (uid) {
      // Only keep preselected UID if an @Name mention is still present for them
      const member = members.find((m) => m.uid === uid);
      if (member && raw.toLowerCase().includes(`@${member.name.toLowerCase()}`)) {
        result.add(uid);
      }
    }
  }

  const lower = raw.toLowerCase();
  for (const member of members) {
    const cleanName = member.name.trim();
    if (!cleanName) continue;
    if (lower.includes(`@${cleanName.toLowerCase()}`)) {
      result.add(member.uid);
    }
  }

  return Array.from(result);
}

/**
 * Splits chat message text into plain and @mention segments for highlighted pill rendering.
 */
export function parseTextWithMentions(
  text: string,
  knownNames: string[] = []
): MentionSegment[] {
  if (!text) return [];

  const uniqueNames = Array.from(
    new Set(
      knownNames
        .map((n) => n.trim())
        .filter((n) => n.length >= 2)
    )
  ).sort((a, b) => b.length - a.length);

  const escapedNames = uniqueNames.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const everyoneAlt = 'everyone|all|সবাই';
  const patternParts = [`@(${everyoneAlt})(?=\\s|$|[.,!?।:;)])`];
  if (escapedNames.length > 0) {
    patternParts.push(`@(${escapedNames.join('|')})(?=\\s|$|[.,!?।:;)])`);
  }
  // Fallback single-token @mention (handles names not yet loaded in roster)
  patternParts.push('@([\\p{L}\\p{N}_.-]{2,32})');

  const regex = new RegExp(`(^|\\s)(${patternParts.join('|')})`, 'giu');
  const segments: MentionSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const prefixWs = match[1] || '';
    const token = match[2];
    const tokenStart = match.index + prefixWs.length;

    if (tokenStart > lastIndex) {
      segments.push({ text: text.slice(lastIndex, tokenStart), isMention: false });
    }

    const tokenBody = token.slice(1).toLowerCase();
    const isEveryone =
      tokenBody === 'everyone' || tokenBody === 'all' || tokenBody === 'সবাই';

    segments.push({
      text: token,
      isMention: true,
      isEveryone,
    });

    lastIndex = tokenStart + token.length;
  }

  if (lastIndex < text.length) {
    segments.push({ text: text.slice(lastIndex), isMention: false });
  }

  return segments.length > 0 ? segments : [{ text, isMention: false }];
}
