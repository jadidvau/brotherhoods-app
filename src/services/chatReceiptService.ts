import { arrayUnion, doc, writeBatch } from 'firebase/firestore';
import { db } from '../config/firebase';
import type { ChatGroupMember, ChatMessage, Language, PublicMember } from '../types';

export type MessageReceiptStatus = 'sent' | 'delivered' | 'seen';

export interface ReceiptMemberProfile {
  uid: string;
  name: string;
  photoUrl?: string | null;
  designation?: string | null;
}

const MAX_BATCH_MESSAGES = 30;
const FLUSH_DEBOUNCE_MS = 220;

const attemptedDeliveredKeys = new Set<string>();
const attemptedSeenKeys = new Set<string>();

interface PendingQueue {
  groupId: string;
  uid: string;
  delivered: Map<string, ChatMessage>;
  seen: Map<string, ChatMessage>;
  timer: number | null;
}

const pendingQueues = new Map<string, PendingQueue>();

function getQueue(groupId: string, uid: string): PendingQueue {
  const key = `${groupId}:${uid}`;
  let q = pendingQueues.get(key);
  if (!q) {
    q = {
      groupId,
      uid,
      delivered: new Map(),
      seen: new Map(),
      timer: null,
    };
    pendingQueues.set(key, q);
  }
  return q;
}

function scheduleFlush(groupId: string, uid: string) {
  const q = getQueue(groupId, uid);
  if (q.timer !== null) return;
  q.timer = window.setTimeout(() => {
    q.timer = null;
    void flushQueue(groupId, uid);
  }, FLUSH_DEBOUNCE_MS);
}

async function flushQueue(groupId: string, uid: string) {
  if (!db) return;
  const q = getQueue(groupId, uid);
  const deliveredEntries = Array.from(q.delivered.entries());
  const seenEntries = Array.from(q.seen.entries());
  q.delivered.clear();
  q.seen.clear();

  if (deliveredEntries.length === 0 && seenEntries.length === 0) return;

  // Coalesce: if a message is being marked seen, do not write a separate delivered update
  const seenIds = new Set(seenEntries.map(([id]) => id));
  const combined = new Map<string, { msg: ChatMessage; markSeen: boolean }>();

  for (const [id, msg] of deliveredEntries) {
    if (!seenIds.has(id)) {
      combined.set(id, { msg, markSeen: false });
    }
  }
  for (const [id, msg] of seenEntries) {
    combined.set(id, { msg, markSeen: true });
  }

  const batchItems = Array.from(combined.entries()).slice(0, MAX_BATCH_MESSAGES);
  if (batchItems.length === 0) return;

  const batch = writeBatch(db);
  const now = Date.now();
  const committedDelivered: string[] = [];
  const committedSeen: string[] = [];

  for (const [msgId, { msg, markSeen }] of batchItems) {
    const ref = doc(db, 'groups', groupId, 'messages', msgId);
    const key = `${groupId}:${msgId}:${uid}`;

    if (markSeen) {
      const payload: Record<string, unknown> = {
        seenBy: arrayUnion(uid),
        [`seenAt.${uid}`]: now,
      };
      if (!Array.isArray(msg.deliveredTo) || !msg.deliveredTo.includes(uid)) {
        payload.deliveredTo = arrayUnion(uid);
        committedDelivered.push(key);
      }
      batch.update(ref, payload);
      committedSeen.push(key);
    } else {
      batch.update(ref, {
        deliveredTo: arrayUnion(uid),
      });
      committedDelivered.push(key);
    }
  }

  try {
    await batch.commit();
  } catch {
    // Allow retry on next snapshot/focus if write failed (e.g. temporarily offline)
    for (const key of committedDelivered) attemptedDeliveredKeys.delete(key);
    for (const key of committedSeen) attemptedSeenKeys.delete(key);
  }
}

/**
 * Marks received messages (from other members) as delivered to `currentUid`.
 * Safe to call globally when messages arrive in snapshot. Uses in-memory dedupe +
 * batched writes so each message is written at most once per user.
 */
export function queueMessagesDelivered(
  groupId: string,
  messages: ChatMessage[],
  currentUid: string
): void {
  if (!db || !groupId || !currentUid || messages.length === 0) return;

  const recent = messages.slice(-MAX_BATCH_MESSAGES);
  const q = getQueue(groupId, currentUid);
  let added = false;

  for (const msg of recent) {
    if (!msg.id || msg.senderId === currentUid || msg.deleted || msg.type === 'system') continue;
    if (Array.isArray(msg.deliveredTo) && msg.deliveredTo.includes(currentUid)) continue;
    if (Array.isArray(msg.seenBy) && msg.seenBy.includes(currentUid)) continue;

    const dedupeKey = `${groupId}:${msg.id}:${currentUid}`;
    if (attemptedDeliveredKeys.has(dedupeKey)) continue;

    attemptedDeliveredKeys.add(dedupeKey);
    q.delivered.set(msg.id, msg);
    added = true;
  }

  if (added) {
    scheduleFlush(groupId, currentUid);
  }
}

/**
 * Marks visible messages (from other members) as seen by `currentUid` and records `seenAt[uid]`.
 * Only runs when `document.visibilityState === 'visible'`.
 */
export function queueMessagesSeen(
  groupId: string,
  messages: ChatMessage[],
  currentUid: string
): void {
  if (!db || !groupId || !currentUid || messages.length === 0) return;
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;

  const recent = messages.slice(-MAX_BATCH_MESSAGES);
  const q = getQueue(groupId, currentUid);
  let added = false;

  for (const msg of recent) {
    if (!msg.id || msg.senderId === currentUid || msg.deleted || msg.type === 'system') continue;
    if (Array.isArray(msg.seenBy) && msg.seenBy.includes(currentUid)) continue;

    const dedupeKey = `${groupId}:${msg.id}:${currentUid}`;
    if (attemptedSeenKeys.has(dedupeKey)) continue;

    attemptedSeenKeys.add(dedupeKey);
    attemptedDeliveredKeys.add(dedupeKey);
    q.seen.set(msg.id, msg);
    added = true;
  }

  if (added) {
    scheduleFlush(groupId, currentUid);
  }
}

/** Unique UIDs excluding the message sender (never count/show sender as viewing own message). */
export function getOtherSeenUids(msg: ChatMessage): string[] {
  if (!Array.isArray(msg.seenBy) || msg.seenBy.length === 0) return [];
  const seen = new Set<string>();
  for (const uid of msg.seenBy) {
    if (typeof uid === 'string' && uid && uid !== msg.senderId) {
      seen.add(uid);
    }
  }
  return Array.from(seen);
}

/** Delivered-only UIDs: received the message, not sender, and have NOT yet seen it. */
export function getOtherDeliveredOnlyUids(msg: ChatMessage): string[] {
  if (!Array.isArray(msg.deliveredTo) || msg.deliveredTo.length === 0) return [];
  const seenSet = new Set(getOtherSeenUids(msg));
  const delivered = new Set<string>();
  for (const uid of msg.deliveredTo) {
    if (typeof uid === 'string' && uid && uid !== msg.senderId && !seenSet.has(uid)) {
      delivered.add(uid);
    }
  }
  return Array.from(delivered);
}

/** Compute sender's Sent / Delivered / Seen indicator state from real receipt arrays. */
export function getMessageReceiptStatus(msg: ChatMessage): MessageReceiptStatus {
  if (getOtherSeenUids(msg).length > 0) return 'seen';
  if (getOtherDeliveredOnlyUids(msg).length > 0) return 'delivered';
  return 'sent';
}

/**
 * Maps each message ID to the viewer UIDs whose *furthest* seen message is that message
 * (Meta Messenger-style avatars/captions right below each viewer's last-seen message).
 */
export function computeLastSeenViewersByMessage(
  messages: ChatMessage[]
): Map<string, string[]> {
  const viewerToLastMsgId = new Map<string, string>();
  const msgById = new Map<string, ChatMessage>();

  for (const msg of messages) {
    if (!msg.id || msg.deleted || msg.type === 'system') continue;
    msgById.set(msg.id, msg);
    const otherViewers = getOtherSeenUids(msg);
    for (const uid of otherViewers) {
      viewerToLastMsgId.set(uid, msg.id);
    }
  }

  const byMsgId = new Map<string, string[]>();
  for (const [uid, msgId] of viewerToLastMsgId.entries()) {
    const targetMsg = msgById.get(msgId);
    if (!targetMsg || targetMsg.senderId === uid) continue;
    const list = byMsgId.get(msgId) || [];
    list.push(uid);
    byMsgId.set(msgId, list);
  }

  // Sort viewers in each message by seenAt ascending/most recent first for clean display
  for (const [msgId, uids] of byMsgId.entries()) {
    const targetMsg = msgById.get(msgId);
    const seenAtMap = targetMsg?.seenAt || {};
    uids.sort((a, b) => (seenAtMap[b] || 0) - (seenAtMap[a] || 0));
    byMsgId.set(msgId, uids);
  }

  return byMsgId;
}

/** Build a lookup dictionary from group members, public members, and message senders. */
export function buildReceiptMemberDirectory(
  groupMembers: ChatGroupMember[],
  publicMembers: PublicMember[],
  messages: ChatMessage[]
): Map<string, ReceiptMemberProfile> {
  const map = new Map<string, ReceiptMemberProfile>();

  for (const m of messages) {
    if (m.senderId && m.senderName && !map.has(m.senderId)) {
      map.set(m.senderId, {
        uid: m.senderId,
        name: m.senderName,
        photoUrl: m.senderPhotoUrl || null,
        designation: m.senderDesignation || null,
      });
    }
  }

  for (const pm of publicMembers) {
    if (!pm.uid || !pm.fullName) continue;
    map.set(pm.uid, {
      uid: pm.uid,
      name: pm.fullName,
      photoUrl: pm.photoUrl || null,
      designation: pm.designation || null,
    });
  }

  for (const gm of groupMembers) {
    if (!gm.uid || !gm.memberName) continue;
    map.set(gm.uid, {
      uid: gm.uid,
      name: gm.memberName,
      photoUrl: gm.photoUrl || null,
      designation: gm.designation || null,
    });
  }

  return map;
}

export function resolveMemberProfile(
  uid: string,
  directory: Map<string, ReceiptMemberProfile>,
  lang: Language
): ReceiptMemberProfile {
  return (
    directory.get(uid) || {
      uid,
      name: lang === 'bn' ? 'সদস্য' : 'Member',
      photoUrl: null,
      designation: null,
    }
  );
}

export function formatSeenByCaption(
  viewerUids: string[],
  directory: Map<string, ReceiptMemberProfile>,
  lang: Language,
  maxNames = 3
): string {
  if (viewerUids.length === 0) return '';
  const names = viewerUids.map((uid) => resolveMemberProfile(uid, directory, lang).name);
  const visible = names.slice(0, maxNames);
  const remaining = names.length - visible.length;

  const listText = visible.join(', ');
  if (lang === 'bn') {
    return remaining > 0
      ? `দেখেছেন: ${listText} +${remaining} জন`
      : `দেখেছেন: ${listText}`;
  }
  return remaining > 0
    ? `Seen by ${listText} +${remaining} more`
    : `Seen by ${listText}`;
}
