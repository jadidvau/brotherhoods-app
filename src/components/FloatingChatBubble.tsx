import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Maximize2,
  MessageCircle,
  Send,
  X,
} from 'lucide-react';
import {
  addDoc,
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import { DEFAULT_LOGO_URL, OFFICIAL_GROUP_ID } from '../config/appVersion';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import { chatHead } from '../plugins/chatHead';
import {
  MentionAutocomplete,
  applyMentionSelection,
  detectMentionTrigger,
} from './MentionAutocomplete';
import {
  MessageInfoSheet,
  MessageReceiptTicks,
  SeenByRow,
} from './MessageReceiptUI';
import {
  buildReceiptMemberDirectory,
  computeLastSeenViewersByMessage,
  getMessageReceiptStatus,
  queueMessagesDelivered,
  queueMessagesSeen,
} from '../services/chatReceiptService';
import { showMentionAlert } from '../services/localNotificationService';
import { sendPushNotification } from '../services/pushService';
import type { AppRoute, ChatGroup, ChatGroupMember, ChatMessage, PublicMember } from '../types';
import {
  getChatBubbleAlertsEnabled,
  getChatBubbleEnabled,
  getChatBubblePosition,
  getLastSeenGroupMs,
  playSubtleMessageChime,
  setChatBubbleEnabled,
  setChatBubblePosition,
  setLastSeenGroupMs,
  subscribeChatPrefs,
  triggerSubtleVibrate,
  type BubblePosition,
} from '../utils/chatPreferences';
import { formatTime } from '../utils/format';
import { formatFriendlyError } from '../utils/firestoreErrors';
import {
  EVERYONE_MENTION_UID,
  hasMentionForUser,
  parseTextWithMentions,
  resolveMentionsForMessage,
} from '../utils/mentionUtils';

const QUICK_EMOJIS = ['👍', '❤️', '😂', '🤲', '✅'];
const BUBBLE_SIZE = 56;
const EDGE_MARGIN = 12;

interface FloatingChatBubbleProps {
  currentRoute: AppRoute;
  navigate: (r: AppRoute) => void;
  onUnreadCountChange?: (count: number) => void;
  onUnreadMentionChange?: (hasMention: boolean) => void;
}

function toMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof ts === 'object') {
    const maybe = ts as { toMillis?: () => number; seconds?: number };
    if (typeof maybe.toMillis === 'function') return maybe.toMillis();
    if (typeof maybe.seconds === 'number') return maybe.seconds * 1000;
  }
  return 0;
}

function getPreviewSnippet(msg: ChatMessage, lang: 'en' | 'bn'): string {
  if (msg.deleted) return lang === 'bn' ? 'বার্তাটি মুছে ফেলা হয়েছে' : 'Message deleted';
  if (msg.type === 'image') return lang === 'bn' ? '📷 একটি ছবি পাঠিয়েছেন' : '📷 Sent a photo';
  if (msg.type === 'voice') return lang === 'bn' ? '🎤 ভয়েস মেসেজ' : '🎤 Voice message';
  if (msg.type === 'file') return `📎 ${msg.fileName || (lang === 'bn' ? 'ফাইল পাঠিয়েছেন' : 'Sent a file')}`;
  if (msg.type === 'location') return `📍 ${msg.location?.label || (lang === 'bn' ? 'লোকেশন শেয়ার করেছেন' : 'Shared location')}`;
  if (msg.type === 'poll') return `📊 ${msg.metaTitle || (lang === 'bn' ? 'নতুন পোল' : 'Shared a poll')}`;
  if (msg.type === 'event') return `📅 ${msg.metaTitle || (lang === 'bn' ? 'ইভেন্ট' : 'Shared an event')}`;
  const raw = (msg.text || '').trim();
  return raw.length > 48 ? `${raw.slice(0, 48)}…` : raw;
}

export function FloatingChatBubble({
  currentRoute,
  navigate,
  onUnreadCountChange,
  onUnreadMentionChange,
}: FloatingChatBubbleProps) {
  const { firebaseUser, profile, isActiveMember, isAdmin, orgSettings } = useAuth();
  const { lang, t } = useLanguage();
  const { showToast } = useToast();

  const [enabled, setEnabled] = useState<boolean>(() => getChatBubbleEnabled());
  const [alertsEnabled, setAlertsEnabled] = useState<boolean>(() => getChatBubbleAlertsEnabled());
  const [pos, setPos] = useState<BubblePosition>(() => getChatBubblePosition());
  const [dragCoords, setDragCoords] = useState<{ x: number; y: number } | null>(null);
  const [overHideZone, setOverHideZone] = useState(false);

  const [groups, setGroups] = useState<ChatGroup[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<string>('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [groupMembers, setGroupMembers] = useState<ChatGroupMember[]>([]);
  const [publicMembers, setPublicMembers] = useState<PublicMember[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [hasUnreadMention, setHasUnreadMention] = useState(false);
  const [previewMsg, setPreviewMsg] = useState<ChatMessage | null>(null);

  const [open, setOpen] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [selectedMentionUids, setSelectedMentionUids] = useState<string[]>([]);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionTriggerStart, setMentionTriggerStart] = useState<number>(-1);
  const [mentionTriggerLen, setMentionTriggerLen] = useState<number>(0);
  const [sending, setSending] = useState(false);
  const [infoMsg, setInfoMsg] = useState<ChatMessage | null>(null);
  const [inputFocused, setInputFocused] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);

  const pointerStartRef = useRef<{ x: number; y: number; origX: number; origY: number; moved: boolean } | null>(null);
  const previewTimerRef = useRef<number | null>(null);
  const initialLoadDoneRef = useRef<boolean>(false);
  const lastNotifiedMsgIdRef = useRef<string>('');
  const quickBottomRef = useRef<HTMLDivElement>(null);
  const quickInputRef = useRef<HTMLInputElement>(null);

  const isHiddenRoute =
    currentRoute === 'chat' ||
    currentRoute === 'splash' ||
    currentRoute === 'login' ||
    currentRoute === 'register' ||
    currentRoute === 'bootstrap';

  useEffect(() => {
    return subscribeChatPrefs(() => {
      setEnabled(getChatBubbleEnabled());
      setAlertsEnabled(getChatBubbleAlertsEnabled());
    });
  }, []);

  // Auto-hide floating bubble whenever keyboard/input is focused or any modal/drawer is open
  useEffect(() => {
    const isEditable = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        el.isContentEditable
      );
    };
    const onFocusIn = (e: FocusEvent) => {
      if (isEditable(e.target)) setInputFocused(true);
    };
    const onFocusOut = () => {
      window.setTimeout(() => {
        setInputFocused(isEditable(document.activeElement));
      }, 60);
    };
    const checkModals = () => {
      const overlays = document.querySelectorAll('.fixed.inset-0, [role="dialog"]');
      let hasExternalModal = false;
      overlays.forEach((node) => {
        if (node.getAttribute('data-chat-bubble-popup') === 'true') return;
        hasExternalModal = true;
      });
      setModalOpen(hasExternalModal);
    };
    window.addEventListener('focusin', onFocusIn);
    window.addEventListener('focusout', onFocusOut);
    checkModals();
    const observer = new MutationObserver(checkModals);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      window.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('focusout', onFocusOut);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    const safeCount = isActiveMember ? unreadCount : 0;
    const safeMention = isActiveMember ? hasUnreadMention : false;
    onUnreadCountChange?.(safeCount);
    onUnreadMentionChange?.(safeMention);
    void chatHead.updateBadge({ unreadCount: safeCount });
  }, [unreadCount, hasUnreadMention, isActiveMember, onUnreadCountChange, onUnreadMentionChange]);

  // Load real Firestore groups for verified/active members only
  useEffect(() => {
    if (!db || !firebaseUser?.uid || !isActiveMember) {
      setGroups([]);
      setActiveGroupId('');
      return;
    }
    const unsub = onSnapshot(
      query(collection(db, 'groups'), limit(20)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChatGroup, 'id'>) }));
        list.sort((a, b) => (a.isOfficial === b.isOfficial ? 0 : a.isOfficial ? -1 : 1));
        setGroups(list);
        setActiveGroupId((prev) => {
          if (prev && list.some((g) => g.id === prev)) return prev;
          const official = list.find((g) => g.id === OFFICIAL_GROUP_ID || g.isOfficial);
          return official?.id || list[0]?.id || '';
        });
      },
      () => {}
    );
    return () => unsub();
  }, [firebaseUser?.uid, isActiveMember]);

  const activeGroup = useMemo(
    () => groups.find((g) => g.id === activeGroupId) || null,
    [groups, activeGroupId]
  );

  // Mark group read & Firestore seenBy ONLY when Quick-Chat Popup is open AND tab is visible
  // (Full Group Chat route handles its own seenBy only after a specific group is opened.)
  useEffect(() => {
    if (!firebaseUser?.uid || !activeGroupId) return;
    if (currentRoute === 'chat' || open) {
      const latestMs = messages.reduce((max, m) => Math.max(max, toMillis(m.createdAt)), Date.now());
      setLastSeenGroupMs(firebaseUser.uid, activeGroupId, latestMs);
      setUnreadCount(0);
      setHasUnreadMention(false);
      setPreviewMsg(null);
    }
    if (!open) return;

    queueMessagesSeen(activeGroupId, messages, firebaseUser.uid);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        queueMessagesSeen(activeGroupId, messages, firebaseUser.uid);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [currentRoute, open, firebaseUser?.uid, activeGroupId, messages]);

  // Lazy one-time fetch of active public_members when Quick-Chat Popup opens for accurate Seen/Delivered names
  useEffect(() => {
    if (!open || !db || !isActiveMember || publicMembers.length > 0) return;
    let cancelled = false;
    getDocs(query(collection(db, 'public_members'), where('status', '==', 'active'), limit(200)))
      .then((snap) => {
        if (cancelled) return;
        setPublicMembers(snap.docs.map((d) => d.data() as PublicMember));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, isActiveMember, publicMembers.length]);

  // Listen to member roster for accurate mention pill highlighting & resolution
  useEffect(() => {
    if (!db || !firebaseUser?.uid || !isActiveMember || !activeGroupId) {
      setGroupMembers([]);
      return;
    }
    return onSnapshot(
      query(collection(db, 'groups', activeGroupId, 'members'), limit(200)),
      (snap) => {
        setGroupMembers(snap.docs.map((d) => d.data() as ChatGroupMember));
      },
      () => {}
    );
  }, [firebaseUser?.uid, isActiveMember, activeGroupId]);

  const knownMemberNames = useMemo(
    () => groupMembers.map((m) => m.memberName).filter(Boolean),
    [groupMembers]
  );

  const mentionMemberPool = useMemo(
    () =>
      groupMembers
        .filter((m) => m.uid && m.memberName && m.uid !== firebaseUser?.uid)
        .map((m) => ({
          uid: m.uid,
          name: m.memberName,
          designation: m.designation || (m.role === 'admin' ? 'Admin' : 'Member'),
          memberId: m.memberId || '',
          photoUrl: m.photoUrl || null,
        })),
    [groupMembers, firebaseUser?.uid]
  );

  const receiptDirectory = useMemo(
    () => buildReceiptMemberDirectory(groupMembers, publicMembers, messages),
    [groupMembers, publicMembers, messages]
  );

  const lastSeenByMsgMap = useMemo(
    () => computeLastSeenViewersByMessage(messages),
    [messages]
  );

  const latestMyMsgId = useMemo(() => {
    if (!firebaseUser?.uid) return '';
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (m.id && m.senderId === firebaseUser.uid && !m.deleted && m.type !== 'system') {
        return m.id;
      }
    }
    return '';
  }, [messages, firebaseUser?.uid]);

  const liveInfoMsg = useMemo(
    () => (infoMsg?.id ? messages.find((m) => m.id === infoMsg.id) || infoMsg : null),
    [infoMsg, messages]
  );

  // Listen to recent real Firestore messages for active group
  useEffect(() => {
    if (!db || !firebaseUser?.uid || !isActiveMember || !activeGroupId) {
      setMessages([]);
      setUnreadCount(0);
      setHasUnreadMention(false);
      return;
    }
    initialLoadDoneRef.current = false;

    const unsub = onSnapshot(
      query(collection(db, 'groups', activeGroupId, 'messages'), orderBy('createdAt', 'desc'), limit(30)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) }))
          .reverse();
        setMessages(list);

        const lastSeen = getLastSeenGroupMs(firebaseUser.uid, activeGroupId);
        const onChatOrPopup = currentRoute === 'chat' || open;

        // Always mark received messages from others as delivered to this device/account
        queueMessagesDelivered(activeGroupId, list, firebaseUser.uid);

        if (onChatOrPopup) {
          const newestMs = list.reduce((m, x) => Math.max(m, toMillis(x.createdAt)), Date.now());
          setLastSeenGroupMs(firebaseUser.uid, activeGroupId, newestMs);
          setUnreadCount(0);
          setHasUnreadMention(false);
          if (open) {
            queueMessagesSeen(activeGroupId, list, firebaseUser.uid);
          }
        } else {
          const unread = list.filter(
            (m) => m.senderId !== firebaseUser.uid && !m.deleted && toMillis(m.createdAt) > lastSeen
          );
          setUnreadCount(unread.length);
          const unreadMentions = unread.filter((m) => hasMentionForUser(m, firebaseUser.uid));
          setHasUnreadMention(unreadMentions.length > 0);

          // Live arrival preview + crystal chime/vibration + targeted mention banner (never on initial snapshot)
          if (initialLoadDoneRef.current && unread.length > 0) {
            const newest = unread[unread.length - 1];
            if (newest.id && newest.id !== lastNotifiedMsgIdRef.current) {
              lastNotifiedMsgIdRef.current = newest.id;
              const isMention = hasMentionForUser(newest, firebaseUser.uid);
              setPreviewMsg(newest);
              if (previewTimerRef.current) window.clearTimeout(previewTimerRef.current);
              previewTimerRef.current = window.setTimeout(() => setPreviewMsg(null), 5000);

              if (alertsEnabled) {
                playSubtleMessageChime();
                triggerSubtleVibrate();
              }

              if (isMention) {
                void showMentionAlert({
                  senderName: newest.senderName || t('groupChat'),
                  preview: getPreviewSnippet(newest, lang),
                  lang,
                });
              }

              // Browser Notification when hidden and permission granted
              if (
                typeof document !== 'undefined' &&
                document.hidden &&
                typeof Notification !== 'undefined' &&
                Notification.permission === 'granted'
              ) {
                try {
                  new Notification(
                    isMention
                      ? lang === 'bn'
                        ? `${newest.senderName || 'সদস্য'} আপনাকে মেনশন করেছেন`
                        : `${newest.senderName || 'Member'} mentioned you`
                      : newest.senderName || t('groupChat'),
                    {
                      body: getPreviewSnippet(newest, lang),
                      icon: orgSettings?.logoUrl || DEFAULT_LOGO_URL,
                    }
                  );
                } catch {
                  // ignore unsupported Notification constructor inside WebView
                }
              }
            }
          }
        }

        initialLoadDoneRef.current = true;
        if (open) {
          window.setTimeout(() => quickBottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
        }
      },
      () => {}
    );

    return () => {
      unsub();
      if (previewTimerRef.current) window.clearTimeout(previewTimerRef.current);
    };
  }, [firebaseUser?.uid, isActiveMember, activeGroupId, currentRoute, open, alertsEnabled, lang, orgSettings?.logoUrl, t]);

  // Compute safe snapped position inside the centered 480px mobile frame
  const getSnappedCoords = useCallback((p: BubblePosition) => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 400;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 760;
    const frameW = Math.min(vw, 480);
    const frameLeft = (vw - frameW) / 2;
    const x =
      p.side === 'left'
        ? frameLeft + EDGE_MARGIN
        : frameLeft + frameW - BUBBLE_SIZE - EDGE_MARGIN;
    const minY = 64;
    const maxY = Math.max(minY + 40, vh - 160);
    const y = Math.max(minY, Math.min(maxY, p.yRatio * vh));
    return { x, y, frameLeft, frameW, minY, maxY, vh };
  }, []);

  if (!firebaseUser || !isActiveMember || !enabled || isHiddenRoute || groups.length === 0 || (!open && (inputFocused || modalOpen))) {
    return null;
  }

  const { x: snapX, y: snapY, frameLeft, frameW, minY, maxY, vh } = getSnappedCoords(pos);
  const currentX = dragCoords ? dragCoords.x : snapX;
  const currentY = dragCoords ? dragCoords.y : snapY;

  const isInHideZone = (clientX: number, clientY: number) => {
    const centerX = frameLeft + frameW / 2;
    const zoneY = vh - 104;
    return Math.hypot(clientX - centerX, clientY - zoneY) < 62;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      origX: snapX,
      origY: snapY,
      moved: false,
    };
    setDragCoords({ x: snapX, y: snapY });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const start = pointerStartRef.current;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!start.moved && Math.hypot(dx, dy) > 8) {
      start.moved = true;
    }
    if (start.moved) {
      const nextX = Math.max(frameLeft + 4, Math.min(frameLeft + frameW - BUBBLE_SIZE - 4, start.origX + dx));
      const nextY = Math.max(minY, Math.min(vh - 76, start.origY + dy));
      setDragCoords({ x: nextX, y: nextY });
      setOverHideZone(isInHideZone(nextX + BUBBLE_SIZE / 2, nextY + BUBBLE_SIZE / 2));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const start = pointerStartRef.current;
    pointerStartRef.current = null;
    if (!start) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (!start.moved) {
      setDragCoords(null);
      setOverHideZone(false);
      setPreviewMsg(null);
      setOpen(true);
      return;
    }

    const finalX = dragCoords ? dragCoords.x : start.origX;
    const finalY = dragCoords ? dragCoords.y : start.origY;

    if (isInHideZone(finalX + BUBBLE_SIZE / 2, finalY + BUBBLE_SIZE / 2)) {
      setDragCoords(null);
      setOverHideZone(false);
      setChatBubbleEnabled(false);
      showToast(t('bubbleHiddenToast'), 'info');
      return;
    }

    const centerFrame = frameLeft + frameW / 2;
    const side: 'left' | 'right' = finalX + BUBBLE_SIZE / 2 < centerFrame ? 'left' : 'right';
    const clampedY = Math.max(minY, Math.min(maxY, finalY));
    const nextPos: BubblePosition = { side, yRatio: clampedY / vh };
    setPos(nextPos);
    setChatBubblePosition(nextPos);
    setDragCoords(null);
    setOverHideZone(false);
  };

  const canSendInGroup = Boolean(activeGroup && (!activeGroup.adminsOnly || isAdmin));

  const handleQuickInputChange = (val: string, cursorPos?: number | null) => {
    setReplyText(val);
    const trigger = detectMentionTrigger(val, cursorPos);
    if (trigger) {
      setMentionQuery(trigger.query);
      setMentionTriggerStart(trigger.startIndex);
      setMentionTriggerLen(trigger.query.length);
    } else {
      setMentionQuery(null);
      setMentionTriggerStart(-1);
      setMentionTriggerLen(0);
    }
  };

  const insertQuickMention = (uid: string, name: string) => {
    const nextText = applyMentionSelection(
      replyText,
      mentionTriggerStart,
      name,
      mentionTriggerLen
    );
    setReplyText(nextText);
    setSelectedMentionUids((prev) =>
      uid === EVERYONE_MENTION_UID
        ? [EVERYONE_MENTION_UID]
        : prev.includes(uid)
          ? prev
          : [...prev, uid]
    );
    setMentionQuery(null);
    setMentionTriggerStart(-1);
    setMentionTriggerLen(0);
    window.setTimeout(() => quickInputRef.current?.focus(), 20);
  };

  const handleQuickSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !activeGroup?.id || !firebaseUser?.uid || !canSendInGroup) return;
    const body = replyText.trim();
    if (!body) return;
    setSending(true);
    try {
      const mentions = resolveMentionsForMessage(
        body,
        mentionMemberPool.map((m) => ({ uid: m.uid, name: m.name })),
        selectedMentionUids
      );
      await addDoc(collection(db, 'groups', activeGroup.id, 'messages'), {
        groupId: activeGroup.id,
        senderId: firebaseUser.uid,
        senderName: profile?.fullName || 'Member',
        senderDesignation: profile?.designation || profile?.role || 'Member',
        senderPhotoUrl: profile?.photoUrl || null,
        type: 'text',
        text: body,
        mentions,
        replyTo: null,
        reactions: {},
        edited: false,
        deleted: false,
        deliveredTo: [],
        seenBy: [],
        seenAt: {},
        seenByCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'groups', activeGroup.id), {
        lastMessageText: body.slice(0, 120),
        lastMessageAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Fire-and-forget push notification for @everyone / specific @mentions
      if (mentions.length > 0) {
        const sender = profile?.fullName || 'Member';
        if (mentions.includes(EVERYONE_MENTION_UID)) {
          sendPushNotification({
            title: `${sender} mentioned @everyone`,
            body: body.slice(0, 140),
            targetAll: true,
            urlTab: 'chat',
          });
        } else {
          const targetUids = mentions.filter((uid) => uid !== firebaseUser.uid);
          if (targetUids.length > 0) {
            sendPushNotification({
              title: `${sender} mentioned you`,
              body: body.slice(0, 140),
              targetUids,
              urlTab: 'chat',
            });
          }
        }
      }

      setReplyText('');
      setSelectedMentionUids([]);
      setMentionQuery(null);
      setMentionTriggerStart(-1);
      setMentionTriggerLen(0);
      window.setTimeout(() => quickBottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setSending(false);
    }
  };

  const toggleReaction = async (msg: ChatMessage, emoji: string) => {
    if (!db || !activeGroup?.id || !msg.id || !firebaseUser?.uid) return;
    const current = { ...(msg.reactions || {}) };
    const list = new Set(current[emoji] || []);
    if (list.has(firebaseUser.uid)) {
      list.delete(firebaseUser.uid);
    } else {
      list.add(firebaseUser.uid);
    }
    if (list.size === 0) {
      delete current[emoji];
    } else {
      current[emoji] = Array.from(list);
    }
    try {
      await updateDoc(doc(db, 'groups', activeGroup.id, 'messages', msg.id), {
        reactions: current,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // ignore reaction error gracefully
    }
  };

  const isDragging = Boolean(pointerStartRef.current?.moved && dragCoords);

  return (
    <>
      {/* Drag to Hide Drop Zone */}
      {isDragging && (
        <div
          className="fixed left-1/2 -translate-x-1/2 z-[62] flex flex-col items-center gap-1.5 pointer-events-none transition-all duration-150"
          style={{ bottom: 'calc(4.75rem + max(env(safe-area-inset-bottom), 0.5rem))' }}
        >
          <div
            className={`w-14 h-14 rounded-full flex items-center justify-center border-2 transition-all duration-150 ${
              overHideZone
                ? 'bg-rose-600 border-rose-300 text-white scale-110 shadow-xl shadow-rose-900/40'
                : 'bg-slate-900/80 border-white/50 text-white backdrop-blur-md'
            }`}
          >
            <X className="w-6 h-6" />
          </div>
          <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-900/85 text-white whitespace-nowrap">
            {t('dragToHide')}
          </span>
        </div>
      )}

      {/* Message Preview Pill beside Bubble */}
      {!open && !isDragging && previewMsg && (
        <button
          type="button"
          onClick={() => {
            setPreviewMsg(null);
            setOpen(true);
          }}
          style={{
            top: `${Math.max(minY, snapY + 4)}px`,
            ...(pos.side === 'right'
              ? { right: `${Math.max(12, window.innerWidth - snapX + 10)}px` }
              : { left: `${snapX + BUBBLE_SIZE + 10}px` }),
          }}
          className="fixed z-[61] max-w-[210px] rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 shadow-lg px-3.5 py-2 text-left animate-fade-up"
        >
          <div className="text-[11px] font-bold text-emerald-800 dark:text-amber-300 truncate">
            {previewMsg.senderName || t('groupChat')}
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-300 truncate">
            {getPreviewSnippet(previewMsg, lang)}
          </div>
        </button>
      )}

      {/* Draggable Floating Chat Head */}
      {!open && (
        <button
          type="button"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          aria-label={t('floatingChatBubble')}
          style={{
            left: `${currentX}px`,
            top: `${currentY}px`,
            width: `${BUBBLE_SIZE}px`,
            height: `${BUBBLE_SIZE}px`,
            touchAction: 'none',
          }}
          className={`fixed z-[60] rounded-full p-[2.5px] bg-gradient-to-br from-amber-300 via-amber-400 to-emerald-500 shadow-xl shadow-emerald-950/35 select-none ${
            dragCoords ? 'scale-105 cursor-grabbing' : 'transition-all duration-300 ease-out cursor-grab hover:scale-105'
          }`}
        >
          <div className="w-full h-full rounded-full bg-emerald-950 flex items-center justify-center overflow-hidden relative">
            <img
              src={orgSettings?.logoUrl || DEFAULT_LOGO_URL}
              alt={t('groupChat')}
              draggable={false}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover opacity-90"
            />
            <span className="absolute bottom-0 right-0 w-5 h-5 rounded-full bg-emerald-700 border border-amber-300 text-white flex items-center justify-center">
              <MessageCircle className="w-3 h-3" />
            </span>
          </div>

          {hasUnreadMention && (
            <span className="absolute -top-1 -left-1 w-5 h-5 rounded-full bg-amber-400 text-emerald-950 text-[11px] font-black flex items-center justify-center border-2 border-white dark:border-slate-950 shadow-sm animate-bounce">
              @
            </span>
          )}

          {unreadCount > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1.5 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center border-2 border-white dark:border-slate-950 shadow-sm tabular-nums animate-pulse">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </button>
      )}

      {/* Floating Quick-Chat Popup */}
      {open && activeGroup && (
        <div
          data-chat-bubble-popup="true"
          className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-3 pb-[calc(1rem+max(env(safe-area-inset-bottom),0.5rem))]"
        >
          <div className="w-full max-w-[440px] h-[70dvh] max-h-[560px] rounded-3xl bg-white dark:bg-slate-900 border border-emerald-300/40 dark:border-emerald-800/70 shadow-2xl flex flex-col overflow-visible animate-sheet-up">
            {/* Header */}
            <div className="bg-emerald-royal-gradient text-white px-4 py-3 rounded-t-3xl flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src={orgSettings?.logoUrl || DEFAULT_LOGO_URL}
                  alt={activeGroup.name}
                  referrerPolicy="no-referrer"
                  className="w-9 h-9 rounded-xl object-cover border border-amber-300/50 shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-amber-200 truncate">
                    {lang === 'bn' ? activeGroup.nameBn || activeGroup.name : activeGroup.name}
                  </div>
                  <div className="text-[11px] text-emerald-100/90 truncate">
                    {t('quickChatSubtitle')}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    navigate('chat');
                  }}
                  title={t('openFullChat')}
                  aria-label={t('openFullChat')}
                  className="min-w-[36px] min-h-[36px] px-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-[11px] font-semibold inline-flex items-center gap-1 transition-colors"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span className="hidden xs:inline">{t('openFullChat')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label={t('close')}
                  className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Optional Group Switcher */}
            {groups.length > 1 && (
              <div className="px-3 py-2 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200/70 dark:border-slate-800 flex gap-1.5 overflow-x-auto no-scrollbar shrink-0">
                {groups.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setActiveGroupId(g.id)}
                    className={`min-h-[32px] px-3 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      g.id === activeGroup.id
                        ? 'bg-emerald-800 text-amber-200'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {lang === 'bn' ? g.nameBn || g.name : g.name}
                  </button>
                ))}
              </div>
            )}

            {/* Messages */}
            <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2.5 chat-wallpaper">
              {messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-6 space-y-2 text-slate-500 dark:text-slate-400">
                  <MessageCircle className="w-8 h-8 text-emerald-700/50 dark:text-emerald-400/50" />
                  <p className="text-xs font-medium">{t('noMessagesYet')}</p>
                </div>
              ) : (
                messages.map((msg) => {
                  const isMine = msg.senderId === firebaseUser.uid;
                  const reactionEntries = Object.entries(msg.reactions || {}).filter(
                    ([, users]) => Array.isArray(users) && users.length > 0
                  );
                  const viewerUidsHere = msg.id ? lastSeenByMsgMap.get(msg.id) || [] : [];
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                    >
                      {!isMine && (
                        <span className="text-[10px] font-semibold text-emerald-800 dark:text-amber-300 mb-0.5 px-1">
                          {msg.senderName || 'Member'}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setInfoMsg(msg)}
                        className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-left text-xs leading-relaxed shadow-xs transition-transform active:scale-[0.99] ${
                          isMine
                            ? 'bg-emerald-800 text-white rounded-br-md'
                            : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-200/70 dark:border-slate-700 rounded-bl-md'
                        }`}
                      >
                        <div className="whitespace-pre-wrap break-words">
                          {msg.deleted ? (
                            <span className="italic opacity-70">{getPreviewSnippet(msg, lang)}</span>
                          ) : msg.type === 'text' ? (
                            parseTextWithMentions(msg.text || '', knownMemberNames).map((seg, i) =>
                              seg.isMention ? (
                                <span
                                  key={`${i}-${seg.text}`}
                                  className={`inline-block rounded px-1 font-bold ${
                                    seg.isEveryone
                                      ? isMine
                                        ? 'bg-amber-400 text-emerald-950'
                                        : 'bg-amber-100 text-amber-900 dark:bg-amber-500/25 dark:text-amber-200'
                                      : isMine
                                        ? 'bg-amber-300/25 text-amber-200'
                                        : 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200'
                                  }`}
                                >
                                  {seg.text}
                                </span>
                              ) : (
                                <React.Fragment key={i}>{seg.text}</React.Fragment>
                              )
                            )
                          ) : (
                            getPreviewSnippet(msg, lang)
                          )}
                        </div>
                        <div
                          className={`flex items-center justify-end gap-1 text-[9px] mt-1 tabular-nums ${
                            isMine ? 'text-emerald-200' : 'text-slate-400'
                          }`}
                        >
                          <span>{formatTime(msg.createdAt, lang)}</span>
                          {isMine && !msg.deleted && (
                            <MessageReceiptTicks
                              status={getMessageReceiptStatus(msg)}
                              lang={lang}
                              showLabel={msg.id === latestMyMsgId}
                              onDark
                            />
                          )}
                        </div>
                      </button>

                      {/* Reaction Pills */}
                      {reactionEntries.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1 px-1">
                          {reactionEntries.map(([emoji, users]) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => void toggleReaction(msg, emoji)}
                              className={`animate-reaction-pop px-1.5 py-0.5 rounded-full text-[10px] border inline-flex items-center gap-0.5 ${
                                users.includes(firebaseUser.uid)
                                  ? 'bg-emerald-100 border-emerald-400 text-emerald-900 dark:bg-emerald-950 dark:border-emerald-700 dark:text-emerald-200'
                                  : 'bg-white border-slate-200 text-slate-700 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300'
                              }`}
                            >
                              <span>{emoji}</span>
                              <span className="tabular-nums font-semibold">{users.length}</span>
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Meta Messenger-style Seen By Row */}
                      {msg.type !== 'system' && !msg.deleted && viewerUidsHere.length > 0 && (
                        <SeenByRow
                          viewerUids={viewerUidsHere}
                          directory={receiptDirectory}
                          lang={lang}
                          align={isMine ? 'end' : 'start'}
                          maxNames={2}
                          compact
                          onClick={() => setInfoMsg(msg)}
                        />
                      )}
                    </div>
                  );
                })
              )}
              <div ref={quickBottomRef} />
            </div>

            {/* Instant Reply Input + Shared @Mention Autocomplete (no overflow-hidden clipping) */}
            <div className="relative shrink-0 z-20">
              {canSendInGroup && (
                <MentionAutocomplete
                  query={mentionQuery}
                  members={mentionMemberPool}
                  lang={lang}
                  onSelect={insertQuickMention}
                  className="absolute bottom-full left-2 right-2 mb-1.5"
                />
              )}
              <form
                onSubmit={handleQuickSend}
                className="p-3 rounded-b-3xl bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
              >
                {canSendInGroup ? (
                  <>
                    <input
                      ref={quickInputRef}
                      value={replyText}
                      onChange={(e) => handleQuickInputChange(e.target.value, e.target.selectionStart)}
                      onClick={(e) => {
                        const target = e.currentTarget;
                        const trigger = detectMentionTrigger(target.value, target.selectionStart);
                        if (trigger) {
                          setMentionQuery(trigger.query);
                          setMentionTriggerStart(trigger.startIndex);
                          setMentionTriggerLen(trigger.query.length);
                        }
                      }}
                      placeholder={t('typeMessagePlaceholder')}
                      className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                    />
                    <button
                      type="submit"
                      disabled={sending || !replyText.trim()}
                      aria-label={lang === 'bn' ? 'পাঠান' : 'Send'}
                      className="w-11 h-11 rounded-xl bg-emerald-800 hover:bg-emerald-900 disabled:opacity-45 text-white flex items-center justify-center shrink-0 transition-all active:scale-95"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </>
                ) : (
                  <p className="w-full text-center text-xs text-slate-500 dark:text-slate-400 py-1.5">
                    {t('adminsOnlyChat')}
                  </p>
                )}
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Compact Message Info / Seen By + Quick Reactions Sheet */}
      <MessageInfoSheet
        message={liveInfoMsg}
        directory={receiptDirectory}
        lang={lang}
        currentUid={firebaseUser.uid}
        quickEmojis={QUICK_EMOJIS}
        onQuickReact={(m, em) => {
          void toggleReaction(m, em);
        }}
        onClose={() => setInfoMsg(null)}
      />
    </>
  );
}
