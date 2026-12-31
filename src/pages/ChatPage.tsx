import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  BellOff,
  Bookmark,
  CalendarPlus,
  Camera,
  Copy,
  Download,
  Edit2,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Info,
  Lock,
  MapPin,
  MessageCircle,
  Mic,
  Paperclip,
  Pin,
  Plus,
  Reply,
  Search,
  Send,
  Smile,
  Square,
  ThumbsUp,
  Trash2,
  Users,
  Volume2,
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
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import { Avatar } from '../components/Avatar';
import { EmptyState } from '../components/EmptyState';
import {
  MentionAutocomplete,
  applyMentionSelection,
  detectMentionTrigger,
} from '../components/MentionAutocomplete';
import { MembersOnlyGate } from '../components/MembersOnlyGate';
import {
  MessageInfoSheet,
  MessageReceiptTicks,
  SeenByRow,
} from '../components/MessageReceiptUI';
import {
  buildReceiptMemberDirectory,
  computeLastSeenViewersByMessage,
  getMessageReceiptStatus,
  getOtherDeliveredOnlyUids,
  getOtherSeenUids,
  queueMessagesDelivered,
  queueMessagesSeen,
} from '../services/chatReceiptService';
import { sendPushNotification } from '../services/pushService';
import { compressImageFile, safeFileName, uploadFileToStorage } from '../services/storageService';
import type {
  AppRoute,
  ChatGroup,
  ChatGroupMember,
  ChatMessage,
  EventItem,
  PollItem,
  PublicMember,
} from '../types';
import { formatRelativeDateGroup, formatTime } from '../utils/format';
import { formatFriendlyError } from '../utils/firestoreErrors';
import {
  EVERYONE_MENTION_UID,
  parseTextWithMentions,
  resolveMentionsForMessage,
} from '../utils/mentionUtils';
import { isAndroidNative, openAndroidNotificationSettings } from '../utils/nativePermissions';

const REACTION_EMOJIS = ['👍', '❤️', '😂', '🤲', '✅'];
const COMPOSER_EMOJIS = ['👍', '❤️', '😊', '😂', '🙏', '🤲', '🎉', '🔥', '✅', '👏', '💯', '🤝'];
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

function getSavedKey(uid: string, groupId: string) {
  return `bh_saved_msgs_${uid}_${groupId}`;
}

function loadSavedIds(uid: string, groupId: string): string[] {
  try {
    const raw = localStorage.getItem(getSavedKey(uid, groupId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function persistSavedIds(uid: string, groupId: string, ids: string[]) {
  try {
    localStorage.setItem(getSavedKey(uid, groupId), JSON.stringify(ids));
  } catch {
    // ignore storage errors
  }
}

export function ChatPage({
  navigate,
  hasActiveTicker = false,
}: {
  navigate: (r: AppRoute) => void;
  hasActiveTicker?: boolean;
}) {
  const { firebaseUser, profile, isAdmin, isActiveMember } = useAuth();
  const { lang, t } = useLanguage();
  const { showToast } = useToast();

  const [groups, setGroups] = useState<ChatGroup[]>([]);
  const [activeGroup, setActiveGroup] = useState<ChatGroup | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [groupMembers, setGroupMembers] = useState<ChatGroupMember[]>([]);
  const [publicMembers, setPublicMembers] = useState<PublicMember[]>([]);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);

  const [text, setText] = useState('');
  const [selectedMentionUids, setSelectedMentionUids] = useState<string[]>([]);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionTriggerStart, setMentionTriggerStart] = useState<number>(-1);
  const [mentionTriggerLen, setMentionTriggerLen] = useState<number>(0);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [selectedMsg, setSelectedMsg] = useState<ChatMessage | null>(null);
  const [infoMsg, setInfoMsg] = useState<ChatMessage | null>(null);
  const [showSearch, setShowSearch] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [showInfo, setShowInfo] = useState(false);
  const [infoTab, setInfoTab] = useState<'members' | 'media'>('members');
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');
  const [muted, setMuted] = useState(false);

  // Messenger-style composer drawers & modals
  const [showFeatureBox, setShowFeatureBox] = useState(false);
  const [showEmojiTray, setShowEmojiTray] = useState(false);
  const [showSavedDrawer, setShowSavedDrawer] = useState(false);
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [showMicModal, setShowMicModal] = useState(false);
  const [sharingLocation, setSharingLocation] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);

  // Poll / Event share or create modals
  const [showPollModal, setShowPollModal] = useState(false);
  const [showEventModal, setShowEventModal] = useState(false);
  const [availablePolls, setAvailablePolls] = useState<PollItem[]>([]);
  const [availableEvents, setAvailableEvents] = useState<EventItem[]>([]);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOpts, setPollOpts] = useState(['', '']);
  const [eventTitle, setEventTitle] = useState('');
  const [eventDate, setEventDate] = useState(new Date().toISOString().split('T')[0]);
  const [eventTime, setEventTime] = useState('');
  const [eventLocation, setEventLocation] = useState('');
  const [creatingShareItem, setCreatingShareItem] = useState(false);

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!db || !isActiveMember) return;
    return onSnapshot(
      query(collection(db, 'groups'), limit(30)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChatGroup, 'id'>) }));
        list.sort((a, b) => (a.isOfficial === b.isOfficial ? 0 : a.isOfficial ? -1 : 1));
        setGroups(list);
        setActiveGroup((prev) => {
          if (prev) return list.find((g) => g.id === prev.id) ?? prev;
          return list.length === 1 ? list[0] : null;
        });
      },
      () => {}
    );
  }, [isActiveMember]);

  useEffect(() => {
    if (!db || !activeGroup?.id || !firebaseUser?.uid) return;
    const gid = activeGroup.id;
    setSavedIds(loadSavedIds(firebaseUser.uid, gid));

    const unsubMsgs = onSnapshot(
      query(collection(db, 'groups', gid, 'messages'), orderBy('createdAt', 'asc'), limit(150)),
      (snap) => {
        setMessages(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) })));
        window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 80);
      },
      () => {}
    );

    const unsubMembers = onSnapshot(
      query(collection(db, 'groups', gid, 'members'), limit(200)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ChatGroupMember);
        setGroupMembers(list);
        const me = list.find((m) => m.uid === firebaseUser.uid);
        setMuted(Boolean(me?.muted));
      },
      () => {}
    );

    const unsubTyping = onSnapshot(
      query(collection(db, 'groups', gid, 'typing'), limit(20)),
      (snap) => {
        const names = snap.docs
          .map((d) => d.data() as { uid: string; name: string; isTyping: boolean })
          .filter((x) => x.isTyping && x.uid !== firebaseUser.uid)
          .map((x) => x.name);
        setTypingUsers(names);
      },
      () => {}
    );

    return () => {
      unsubMsgs();
      unsubMembers();
      unsubTyping();
    };
  }, [activeGroup?.id, firebaseUser?.uid]);

  // One-time lightweight roster fetch for resolving Seen/Delivered member names & avatars
  useEffect(() => {
    if (!db || !isActiveMember) return;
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
  }, [isActiveMember]);

  // Mark received messages as delivered and (only when tab is visible) mark visible messages as seen
  useEffect(() => {
    if (!activeGroup?.id || !firebaseUser?.uid || messages.length === 0) return;
    const gid = activeGroup.id;
    const uid = firebaseUser.uid;
    queueMessagesDelivered(gid, messages, uid);
    queueMessagesSeen(gid, messages, uid);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        queueMessagesSeen(gid, messages, uid);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [activeGroup?.id, firebaseUser?.uid, messages]);

  // Lazy-load real polls only when Poll modal opens
  useEffect(() => {
    if (!showPollModal || !db || !isActiveMember) return;
    return onSnapshot(
      query(collection(db, 'polls'), limit(20)),
      (snap) => {
        setAvailablePolls(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PollItem, 'id'>) })));
      },
      () => {}
    );
  }, [showPollModal, isActiveMember]);

  // Lazy-load real events only when Event modal opens
  useEffect(() => {
    if (!showEventModal || !db || !isActiveMember) return;
    return onSnapshot(
      query(collection(db, 'events'), orderBy('date', 'desc'), limit(20)),
      (snap) => {
        setAvailableEvents(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<EventItem, 'id'>) })));
      },
      () => {}
    );
  }, [showEventModal, isActiveMember]);

  const displayedMessages = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        (m.text || '').toLowerCase().includes(q) ||
        (m.senderName || '').toLowerCase().includes(q) ||
        (m.fileName || '').toLowerCase().includes(q) ||
        (m.metaTitle || '').toLowerCase().includes(q)
    );
  }, [messages, searchTerm]);

  const mediaMessages = useMemo(
    () => messages.filter((m) => (m.type === 'image' || m.type === 'voice' || m.type === 'file') && m.mediaUrl && !m.deleted),
    [messages]
  );

  const savedMessages = useMemo(
    () => messages.filter((m) => m.id && savedIds.includes(m.id) && !m.deleted),
    [messages, savedIds]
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

  const knownMemberNames = useMemo(
    () => groupMembers.map((m) => m.memberName).filter(Boolean),
    [groupMembers]
  );

  const receiptDirectory = useMemo(
    () => buildReceiptMemberDirectory(groupMembers, publicMembers, messages),
    [groupMembers, publicMembers, messages]
  );

  const lastSeenByMsgMap = useMemo(
    () => computeLastSeenViewersByMessage(displayedMessages),
    [displayedMessages]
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

  const liveSelectedMsg = useMemo(
    () => (selectedMsg?.id ? messages.find((m) => m.id === selectedMsg.id) || selectedMsg : null),
    [selectedMsg, messages]
  );

  const liveInfoMsg = useMemo(
    () => (infoMsg?.id ? messages.find((m) => m.id === infoMsg.id) || infoMsg : null),
    [infoMsg, messages]
  );

  if (!firebaseUser || !isActiveMember) {
    return <MembersOnlyGate navigate={navigate} title={t('groupChat')} />;
  }

  const updateTyping = async (isTyping: boolean) => {
    if (!db || !activeGroup?.id || !firebaseUser?.uid) return;
    try {
      await setDoc(doc(db, 'groups', activeGroup.id, 'typing', firebaseUser.uid), {
        uid: firebaseUser.uid,
        name: profile?.fullName || 'Member',
        isTyping,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // ignore typing write failures
    }
  };

  const handleInputChange = (val: string, cursorPos?: number | null) => {
    setText(val);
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
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    void updateTyping(val.trim().length > 0);
    typingTimeoutRef.current = window.setTimeout(() => {
      void updateTyping(false);
    }, 2500);
  };

  const insertMention = (uid: string, name: string) => {
    const nextText = applyMentionSelection(
      text,
      mentionTriggerStart,
      name,
      mentionTriggerLen
    );
    setText(nextText);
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
    window.setTimeout(() => inputRef.current?.focus(), 20);
  };

  const postMessageDoc = async (payload: Record<string, unknown>, lastSummary: string) => {
    if (!db || !activeGroup?.id || !firebaseUser?.uid) return;
    await addDoc(collection(db, 'groups', activeGroup.id, 'messages'), {
      groupId: activeGroup.id,
      senderId: firebaseUser.uid,
      senderName: profile?.fullName || 'Member',
      senderDesignation: profile?.designation || profile?.role || 'Member',
      senderPhotoUrl: profile?.photoUrl || null,
      reactions: {},
      edited: false,
      deleted: false,
      deliveredTo: [],
      seenBy: [],
      seenAt: {},
      seenByCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      ...payload,
    });
    await updateDoc(doc(db, 'groups', activeGroup.id), {
      lastMessageText: lastSummary.slice(0, 120),
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  };

  const sendMessage = async (e?: React.FormEvent, overrideText?: string) => {
    e?.preventDefault();
    if (!db || !activeGroup?.id || !firebaseUser?.uid) return;
    const body = (overrideText ?? text).trim();
    if (!body) return;

    const computedMentions = resolveMentionsForMessage(
      body,
      mentionMemberPool.map((m) => ({ uid: m.uid, name: m.name })),
      overrideText ? [] : selectedMentionUids
    );

    if (!overrideText && editingMsg?.id) {
      try {
        await updateDoc(doc(db, 'groups', activeGroup.id, 'messages', editingMsg.id), {
          text: body,
          mentions: computedMentions,
          edited: true,
          updatedAt: serverTimestamp(),
        });
        setEditingMsg(null);
        setText('');
        setSelectedMentionUids([]);
        setMentionQuery(null);
        setMentionTriggerStart(-1);
      } catch (err) {
        showToast(formatFriendlyError(err, lang), 'error');
      }
      return;
    }

    try {
      await postMessageDoc(
        {
          type: 'text',
          text: body,
          mentions: computedMentions,
          replyTo:
            !overrideText && replyTo?.id
              ? {
                  id: replyTo.id,
                  senderName: replyTo.senderName || 'Member',
                  text: replyTo.text || replyTo.metaTitle || replyTo.fileName || replyTo.type,
                  type: replyTo.type,
                }
              : null,
        },
        body
      );

      // Fire-and-forget push notification for @everyone / specific @mentions
      if (computedMentions.length > 0) {
        const sender = profile?.fullName || 'Member';
        if (computedMentions.includes(EVERYONE_MENTION_UID)) {
          sendPushNotification({
            title: `${sender} mentioned @everyone`,
            body: body.slice(0, 140),
            targetAll: true,
            urlTab: 'chat',
          });
        } else {
          const targetUids = computedMentions.filter((uid) => uid !== firebaseUser.uid);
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

      if (!overrideText) {
        setText('');
        setReplyTo(null);
        setSelectedMentionUids([]);
        setMentionQuery(null);
        setMentionTriggerStart(-1);
        setMentionTriggerLen(0);
      }
      setShowEmojiTray(false);
      void updateTyping(false);
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    }
  };

  const sendImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !db || !activeGroup?.id || !firebaseUser?.uid) return;
    if (file.size > MAX_UPLOAD_BYTES * 2) {
      showToast(t('fileTooLarge'), 'error');
      return;
    }
    setShowFeatureBox(false);
    setUploadingFile(true);
    setUploadProgress(5);
    try {
      const compressed = await compressImageFile(file, 1280, 0.78);
      if (compressed.blob.size > MAX_UPLOAD_BYTES) {
        showToast(t('fileTooLarge'), 'error');
        return;
      }
      const url = await uploadFileToStorage(
        `chat/${activeGroup.id}/${safeFileName(compressed.fileName)}`,
        compressed.blob,
        {
          contentType: compressed.contentType,
          onProgress: (pct) => setUploadProgress(pct),
        }
      );
      await postMessageDoc({ type: 'image', text: '', mediaUrl: url }, '📷 Photo');
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setUploadingFile(false);
      setUploadProgress(0);
    }
  };

  const sendDocumentFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !db || !activeGroup?.id || !firebaseUser?.uid) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      showToast(t('fileTooLarge'), 'error');
      return;
    }
    setShowFeatureBox(false);
    setUploadingFile(true);
    setUploadProgress(5);
    try {
      const isImg = file.type.startsWith('image/');
      const prepared = isImg
        ? await compressImageFile(file, 1280, 0.78)
        : { blob: file, contentType: file.type || 'application/octet-stream', fileName: file.name };
      const url = await uploadFileToStorage(
        `chat/${activeGroup.id}/files/${safeFileName(prepared.fileName)}`,
        prepared.blob,
        {
          contentType: prepared.contentType,
          onProgress: (pct) => setUploadProgress(pct),
        }
      );
      await postMessageDoc(
        {
          type: isImg ? 'image' : 'file',
          text: '',
          mediaUrl: url,
          fileName: prepared.fileName.slice(0, 180),
          mimeType: prepared.contentType,
        },
        isImg ? '📷 Photo' : `📎 ${prepared.fileName}`
      );
      showToast(t('fileUploadSuccess'), 'success');
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setUploadingFile(false);
      setUploadProgress(0);
    }
  };

  const shareCurrentLocation = () => {
    if (!navigator.geolocation) {
      showToast(t('geolocationUnsupported'), 'error');
      return;
    }
    setShowFeatureBox(false);
    setSharingLocation(true);
    showToast(t('sendingLocation'), 'info');
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          const lat = Number(position.coords.latitude.toFixed(6));
          const lng = Number(position.coords.longitude.toFixed(6));
          await postMessageDoc(
            {
              type: 'location',
              text: `${t('shareLocationLabel')} (${lat}, ${lng})`,
              location: {
                lat,
                lng,
                label: t('shareLocationLabel'),
              },
            },
            `📍 ${t('shareLocationLabel')}`
          );
        } catch (err) {
          showToast(formatFriendlyError(err, lang), 'error');
        } finally {
          setSharingLocation(false);
        }
      },
      () => {
        setSharingLocation(false);
        showToast(t('locationPermissionDenied'), 'error');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const shareExistingPoll = async (poll: PollItem) => {
    if (!poll.id) return;
    try {
      const title = lang === 'bn' ? poll.questionBn || poll.questionEn : poll.questionEn;
      await postMessageDoc(
        {
          type: 'poll',
          text: title,
          refId: poll.id,
          metaTitle: title.slice(0, 220),
          metaSubtitle: `${poll.totalVotes || 0} ${t('votes')}`,
        },
        `📊 ${title}`
      );
      setShowPollModal(false);
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    }
  };

  const handleCreateAndSharePoll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !firebaseUser?.uid || !isAdmin) return;
    const cleaned = pollOpts.map((o) => o.trim()).filter(Boolean);
    if (cleaned.length < 2) {
      showToast(t('pollMinOptions'), 'error');
      return;
    }
    setCreatingShareItem(true);
    try {
      const question = pollQuestion.trim();
      const ref = await addDoc(collection(db, 'polls'), {
        questionEn: question,
        questionBn: question,
        descriptionEn: '',
        descriptionBn: '',
        options: cleaned.map((label, idx) => ({ id: `opt_${idx}`, labelEn: label, labelBn: label, votes: 0 })),
        allowMultiple: false,
        anonymous: false,
        deadline: null,
        status: 'active',
        totalVotes: 0,
        createdBy: firebaseUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await postMessageDoc(
        {
          type: 'poll',
          text: question,
          refId: ref.id,
          metaTitle: question.slice(0, 220),
          metaSubtitle: `0 ${t('votes')}`,
        },
        `📊 ${question}`
      );
      setPollQuestion('');
      setPollOpts(['', '']);
      setShowPollModal(false);
      showToast(t('pollPublished'), 'success');
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setCreatingShareItem(false);
    }
  };

  const shareExistingEvent = async (ev: EventItem) => {
    if (!ev.id) return;
    try {
      const title = lang === 'bn' ? ev.titleBn || ev.title : ev.title;
      const subtitle = [ev.date, ev.time, lang === 'bn' ? ev.locationBn || ev.location : ev.location]
        .filter(Boolean)
        .join(' · ');
      await postMessageDoc(
        {
          type: 'event',
          text: title,
          refId: ev.id,
          metaTitle: title.slice(0, 220),
          metaSubtitle: subtitle.slice(0, 360),
        },
        `📅 ${title}`
      );
      setShowEventModal(false);
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    }
  };

  const handleCreateAndShareEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !firebaseUser?.uid || !isAdmin) return;
    setCreatingShareItem(true);
    try {
      const title = eventTitle.trim();
      const loc = eventLocation.trim();
      const ref = await addDoc(collection(db, 'events'), {
        title,
        titleBn: title,
        date: eventDate,
        time: eventTime.trim(),
        location: loc,
        locationBn: loc,
        description: '',
        descriptionBn: '',
        status: 'upcoming',
        rsvpCount: 0,
        createdBy: firebaseUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const subtitle = [eventDate, eventTime.trim(), loc].filter(Boolean).join(' · ');
      await postMessageDoc(
        {
          type: 'event',
          text: title,
          refId: ref.id,
          metaTitle: title.slice(0, 220),
          metaSubtitle: subtitle.slice(0, 360),
        },
        `📅 ${title}`
      );
      sendPushNotification({
        title: 'New Event / Meeting',
        body: [title, subtitle].filter(Boolean).join(' · ').slice(0, 140),
        targetAll: true,
        urlTab: 'events',
      });
      setEventTitle('');
      setEventTime('');
      setEventLocation('');
      setShowEventModal(false);
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setCreatingShareItem(false);
    }
  };

  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast(t('micUnsupported'), 'error');
      return;
    }
    setShowFeatureBox(false);
    setShowEmojiTray(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      audioChunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        if (!db || !activeGroup?.id || !firebaseUser?.uid || blob.size < 200) return;
        try {
          const url = await uploadFileToStorage(`chat/${activeGroup.id}/voice_${Date.now()}.webm`, blob);
          await postMessageDoc(
            { type: 'voice', text: '', mediaUrl: url, mediaDurationSec: recordSec },
            '🎤 Voice note'
          );
        } catch (err) {
          showToast(formatFriendlyError(err, lang), 'error');
        }
        setRecordSec(0);
      };
      mediaRecorderRef.current = mr;
      mr.start();
      setRecording(true);
      setRecordSec(0);
      timerRef.current = window.setInterval(() => setRecordSec((s) => s + 1), 1000);
    } catch {
      setShowMicModal(true);
    }
  };

  const stopRecording = () => {
    if (timerRef.current) window.clearInterval(timerRef.current);
    setRecording(false);
    mediaRecorderRef.current?.stop();
  };

  const toggleReaction = async (msg: ChatMessage, emoji: string) => {
    if (!db || !activeGroup?.id || !msg.id || !firebaseUser?.uid) return;
    const reactions = { ...(msg.reactions || {}) };
    const current = new Set(reactions[emoji] || []);
    if (current.has(firebaseUser.uid)) current.delete(firebaseUser.uid);
    else current.add(firebaseUser.uid);
    reactions[emoji] = Array.from(current);
    try {
      await updateDoc(doc(db, 'groups', activeGroup.id, 'messages', msg.id), {
        reactions,
        updatedAt: serverTimestamp(),
      });
      setSelectedMsg(null);
    } catch {
      // ignore
    }
  };

  const toggleSaveBookmark = (msg: ChatMessage) => {
    if (!msg.id || !activeGroup?.id || !firebaseUser?.uid) return;
    const exists = savedIds.includes(msg.id);
    const next = exists ? savedIds.filter((id) => id !== msg.id) : [...savedIds, msg.id];
    setSavedIds(next);
    persistSavedIds(firebaseUser.uid, activeGroup.id, next);
    setSelectedMsg(null);
    showToast(exists ? t('messageUnsavedToast') : t('messageSavedToast'), 'success');
  };

  const deleteMessage = async (msg: ChatMessage) => {
    if (!db || !activeGroup?.id || !msg.id) return;
    try {
      await updateDoc(doc(db, 'groups', activeGroup.id, 'messages', msg.id), {
        deleted: true,
        text: '',
        updatedAt: serverTimestamp(),
      });
      setSelectedMsg(null);
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    }
  };

  const pinMessage = async (msg: ChatMessage) => {
    if (!db || !activeGroup?.id || !msg.id || !isAdmin) return;
    try {
      await updateDoc(doc(db, 'groups', activeGroup.id), {
        pinnedMessageId: msg.id,
        pinnedText: msg.text || msg.metaTitle || msg.fileName || msg.type,
        updatedAt: serverTimestamp(),
      });
      setSelectedMsg(null);
      showToast(t('messagePinned'), 'success');
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    }
  };

  const toggleMute = async () => {
    if (!db || !activeGroup?.id || !firebaseUser?.uid) return;
    try {
      await updateDoc(doc(db, 'groups', activeGroup.id, 'members', firebaseUser.uid), {
        muted: !muted,
      });
      setMuted((m) => !m);
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    }
  };

  const toggleAdminsOnly = async () => {
    if (!db || !activeGroup?.id || !isAdmin) return;
    try {
      await updateDoc(doc(db, 'groups', activeGroup.id), {
        adminsOnly: !activeGroup.adminsOnly,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    }
  };

  const handleCreateSubGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !firebaseUser?.uid || !isAdmin) return;
    try {
      const ref = await addDoc(collection(db, 'groups'), {
        name: newGroupName.trim(),
        nameBn: newGroupName.trim(),
        description: newGroupDesc.trim(),
        isOfficial: false,
        adminsOnly: false,
        memberCount: 1,
        lastMessageText: 'Group created',
        lastMessageAt: serverTimestamp(),
        createdBy: firebaseUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'groups', ref.id, 'members', firebaseUser.uid), {
        uid: firebaseUser.uid,
        memberName: profile?.fullName || 'Admin',
        memberId: profile?.memberId || null,
        designation: profile?.designation || 'Admin',
        photoUrl: profile?.photoUrl || null,
        role: 'admin',
        muted: false,
        joinedAt: serverTimestamp(),
      });
      setShowCreateGroup(false);
      setNewGroupName('');
      setNewGroupDesc('');
      showToast(t('groupCreated'), 'success');
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    }
  };

  // Group list view when no group is open
  if (!activeGroup) {
    return (
      <div
        className={`animate-fade-up ${
          hasActiveTicker
            ? 'pb-[calc(6.75rem+max(env(safe-area-inset-bottom),0.5rem))]'
            : 'pb-[calc(4.5rem+max(env(safe-area-inset-bottom),0.5rem))]'
        }`}
      >
        <div className="sticky-safe-header bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800/70 px-4 pb-3 flex items-center justify-between">
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">{t('groupChat')}</h1>
          {isAdmin && (
            <button
              onClick={() => setShowCreateGroup(true)}
              className="min-h-[38px] px-3 rounded-xl bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1 press-spring"
            >
              <Plus className="w-3.5 h-3.5" />
              {t('createSubGroup')}
            </button>
          )}
        </div>
        <div className="p-4 space-y-4">
          {groups.length === 0 ? (
            <EmptyState icon={MessageCircle} title={t('noGroupsYet')} />
          ) : (
            <div className="space-y-2.5">
              {groups.map((g) => (
                <button
                  key={g.id}
                  onClick={() => setActiveGroup(g)}
                  className="w-full text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 flex items-center gap-3.5 hover:border-emerald-600/40 transition-colors press-spring"
                >
                  <div className="w-12 h-12 rounded-2xl bg-emerald-royal-gradient text-amber-200 flex items-center justify-center shrink-0 font-bold">
                    <Users className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                      {lang === 'bn' ? g.nameBn || g.name : g.name}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {g.lastMessageText || g.description}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {showCreateGroup && (
            <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm">
              <form onSubmit={handleCreateSubGroup} className="w-full max-w-[460px] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 space-y-3 animate-sheet-up pb-safe border border-slate-200/60 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('createSubGroup')}</h2>
                  <button type="button" onClick={() => setShowCreateGroup(false)} className="p-1.5 text-slate-500 dark:text-slate-400"><X className="w-4 h-4" /></button>
                </div>
                <input required value={newGroupName} onChange={(e) => setNewGroupName(e.target.value)} placeholder="Group Name" className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100" />
                <input value={newGroupDesc} onChange={(e) => setNewGroupDesc(e.target.value)} placeholder="Description" className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100" />
                <button type="submit" className="w-full min-h-[46px] rounded-2xl bg-emerald-800 text-white text-sm font-semibold">{t('save')}</button>
              </form>
            </div>
          )}
        </div>
      </div>
    );
  }

  let lastDateLabel = '';
  const canSend = isAdmin || !activeGroup.adminsOnly;
  const featureItems = [
    {
      id: 'camera',
      label: t('chatActionCamera'),
      icon: Camera,
      color: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
      onClick: () => cameraInputRef.current?.click(),
    },
    {
      id: 'poll',
      label: t('chatActionPoll'),
      icon: BarChart3,
      color: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
      onClick: () => {
        setShowFeatureBox(false);
        setShowPollModal(true);
      },
    },
    {
      id: 'location',
      label: t('chatActionLocation'),
      icon: MapPin,
      color: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300',
      onClick: shareCurrentLocation,
    },
    {
      id: 'files',
      label: t('chatActionFiles'),
      icon: Paperclip,
      color: 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300',
      onClick: () => fileInputRef.current?.click(),
    },
    {
      id: 'saved',
      label: t('chatActionSaved'),
      icon: Bookmark,
      color: 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300',
      onClick: () => {
        setShowFeatureBox(false);
        setShowSavedDrawer(true);
      },
    },
    {
      id: 'event',
      label: t('chatActionEvent'),
      icon: CalendarPlus,
      color: 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300',
      onClick: () => {
        setShowFeatureBox(false);
        setShowEventModal(true);
      },
    },
  ];

  return (
    <div
      className={`flex flex-col bg-slate-100 dark:bg-slate-950 transition-[height] duration-300 ${
        hasActiveTicker
          ? 'h-[calc(100dvh-6.25rem-max(env(safe-area-inset-bottom),0.5rem))]'
          : 'h-[calc(100dvh-4rem-max(env(safe-area-inset-bottom),0.5rem))]'
      }`}
    >
      {/* Hidden native inputs for Camera & Files */}
      <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" onChange={sendImage} className="hidden" />
      <input ref={fileInputRef} type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,.csv,image/*,application/pdf" onChange={sendDocumentFile} className="hidden" />

      {/* Chat Header */}
      <div className="bg-emerald-900 text-white px-3 py-2.5 flex items-center gap-2 shrink-0">
        <button onClick={() => setActiveGroup(null)} className="w-9 h-9 rounded-xl hover:bg-white/10 flex items-center justify-center">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <button onClick={() => setShowInfo(true)} className="flex-1 min-w-0 text-left">
          <div className="text-sm font-bold truncate">
            {lang === 'bn' ? activeGroup.nameBn || activeGroup.name : activeGroup.name}
          </div>
          <div className="text-[11px] text-emerald-200 truncate">
            {typingUsers.length > 0
              ? `${typingUsers[0]} ${t('typingNow')}`
              : `${groupMembers.length} ${t('members')}`}
          </div>
        </button>
        <button onClick={() => setShowSavedDrawer(true)} aria-label={t('savedMessages')} className="w-9 h-9 rounded-xl hover:bg-white/10 flex items-center justify-center">
          <Bookmark className="w-4 h-4" />
        </button>
        <button onClick={() => setShowSearch((s) => !s)} aria-label={t('searchChat')} className="w-9 h-9 rounded-xl hover:bg-white/10 flex items-center justify-center">
          <Search className="w-4 h-4" />
        </button>
        <button onClick={() => setShowInfo(true)} aria-label={t('groupInfo')} className="w-9 h-9 rounded-xl hover:bg-white/10 flex items-center justify-center">
          <Info className="w-4 h-4" />
        </button>
      </div>

      {/* Search bar */}
      {showSearch && (
        <div className="px-3 py-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 shrink-0">
          <input
            autoFocus
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={t('searchChat')}
            className="flex-1 text-sm bg-transparent focus:outline-none text-slate-900 dark:text-slate-100"
          />
          <button onClick={() => { setSearchTerm(''); setShowSearch(false); }}><X className="w-4 h-4 text-slate-400" /></button>
        </div>
      )}

      {/* Pinned banner */}
      {activeGroup.pinnedText && (
        <button
          type="button"
          onClick={() => setShowSavedDrawer(true)}
          className="px-3.5 py-2 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-800/60 flex items-center gap-2 text-xs text-amber-900 dark:text-amber-200 text-left shrink-0"
        >
          <Pin className="w-3.5 h-3.5 shrink-0 text-amber-600" />
          <span className="truncate font-medium">{t('pinnedMessage')}: {activeGroup.pinnedText}</span>
        </button>
      )}

      {/* Messages Feed */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2 chat-wallpaper">
        {displayedMessages.length === 0 ? (
          <div className="py-12">
            <EmptyState icon={MessageCircle} title={t('noMessagesYet')} />
          </div>
        ) : (
          displayedMessages.map((msg) => {
            const dateLabel = formatRelativeDateGroup(msg.createdAt, lang);
            const showDate = dateLabel && dateLabel !== lastDateLabel;
            if (showDate) lastDateLabel = dateLabel;

            const isMine = msg.senderId === firebaseUser.uid;
            const reactionEntries = Object.entries(msg.reactions || {}).filter(([, arr]) => arr.length > 0);
            const isBookmarked = Boolean(msg.id && savedIds.includes(msg.id));
            const viewerUidsHere = msg.id ? lastSeenByMsgMap.get(msg.id) || [] : [];

            return (
              <div key={msg.id} className="space-y-1.5">
                {showDate && (
                  <div className="flex justify-center">
                    <span className="text-[10px] font-semibold px-3 py-1 rounded-lg bg-white/85 dark:bg-slate-800 text-slate-500 dark:text-slate-300 shadow-xs">
                      {dateLabel}
                    </span>
                  </div>
                )}

                {msg.type === 'system' ? (
                  <div className="flex justify-center">
                    <div className="text-[11px] font-medium px-3.5 py-1.5 rounded-xl bg-emerald-100/80 dark:bg-emerald-950/70 text-emerald-900 dark:text-emerald-200 text-center max-w-[90%]">
                      {msg.text}
                    </div>
                  </div>
                ) : (
                  <div className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                    <div
                      onClick={() => setSelectedMsg(msg)}
                      className={`max-w-[82%] rounded-2xl px-3.5 py-2 shadow-xs cursor-pointer relative transition-transform active:scale-[0.99] ${
                        isMine
                          ? 'bg-emerald-800 text-white rounded-br-md'
                          : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-bl-md border border-slate-200/70 dark:border-slate-800'
                      }`}
                    >
                      {!isMine && (
                        <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 mb-0.5 truncate">
                          {msg.senderName}
                          {msg.senderDesignation ? ` · ${msg.senderDesignation}` : ''}
                        </div>
                      )}

                      {msg.replyTo && !msg.deleted && (
                        <div className={`mb-1.5 px-2.5 py-1 rounded-lg text-[11px] border-l-2 ${
                          isMine ? 'bg-white/10 border-amber-300 text-emerald-50' : 'bg-slate-100 dark:bg-slate-800 border-emerald-600 text-slate-600 dark:text-slate-300'
                        }`}>
                          <div className="font-semibold">{msg.replyTo.senderName}</div>
                          <div className="truncate">{msg.replyTo.text}</div>
                        </div>
                      )}

                      {msg.deleted ? (
                        <p className="text-xs italic opacity-75">{t('deletedMsg')}</p>
                      ) : msg.type === 'image' && msg.mediaUrl ? (
                        <img src={msg.mediaUrl} alt="Shared" referrerPolicy="no-referrer" className="rounded-xl max-h-60 object-cover" />
                      ) : msg.type === 'voice' && msg.mediaUrl ? (
                        <div className="flex items-center gap-2 py-1">
                          <Volume2 className="w-4 h-4 shrink-0" />
                          <audio controls src={msg.mediaUrl} className="h-8 max-w-[190px]" />
                        </div>
                      ) : msg.type === 'file' && msg.mediaUrl ? (
                        <a
                          href={msg.mediaUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className={`flex items-center gap-2.5 p-2.5 rounded-xl border ${
                            isMine
                              ? 'bg-white/10 border-white/20 text-white'
                              : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
                          }`}
                        >
                          <FileText className="w-5 h-5 shrink-0 text-amber-300" />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold truncate">{msg.fileName || 'Document'}</div>
                            <div className="text-[10px] opacity-80 flex items-center gap-1 mt-0.5">
                              <Download className="w-3 h-3" />
                              {t('downloadFile')}
                            </div>
                          </div>
                        </a>
                      ) : msg.type === 'location' && msg.location ? (
                        <a
                          href={`https://www.google.com/maps?q=${msg.location.lat},${msg.location.lng}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className={`flex items-center gap-2.5 p-2.5 rounded-xl border ${
                            isMine
                              ? 'bg-white/10 border-white/20 text-white'
                              : 'bg-sky-50 dark:bg-sky-950/50 border-sky-200 dark:border-sky-800 text-sky-950 dark:text-sky-100'
                          }`}
                        >
                          <MapPin className="w-5 h-5 shrink-0 text-amber-300" />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold truncate">{msg.location.label || t('shareLocationLabel')}</div>
                            <div className="text-[10px] opacity-80 font-mono-data">
                              {msg.location.lat.toFixed(4)}, {msg.location.lng.toFixed(4)}
                            </div>
                            <div className="text-[10px] font-semibold flex items-center gap-1 mt-1">
                              <ExternalLink className="w-3 h-3" />
                              {t('openInMaps')}
                            </div>
                          </div>
                        </a>
                      ) : msg.type === 'poll' ? (
                        <div className={`p-2.5 rounded-xl border space-y-2 ${
                          isMine
                            ? 'bg-white/10 border-white/20 text-white'
                            : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/60 text-slate-900 dark:text-slate-100'
                        }`}>
                          <div className="flex items-start gap-2">
                            <BarChart3 className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                            <div className="min-w-0">
                              <div className="text-xs font-bold leading-snug">{msg.metaTitle || msg.text}</div>
                              {msg.metaSubtitle && <div className="text-[10px] opacity-80 mt-0.5">{msg.metaSubtitle}</div>}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate('polls');
                            }}
                            className={`w-full min-h-[32px] rounded-lg text-[11px] font-semibold ${
                              isMine ? 'bg-amber-400 text-emerald-950' : 'bg-emerald-800 text-white'
                            }`}
                          >
                            {t('viewPoll')}
                          </button>
                        </div>
                      ) : msg.type === 'event' ? (
                        <div className={`p-2.5 rounded-xl border space-y-2 ${
                          isMine
                            ? 'bg-white/10 border-white/20 text-white'
                            : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-slate-900 dark:text-slate-100'
                        }`}>
                          <div className="flex items-start gap-2">
                            <CalendarPlus className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                            <div className="min-w-0">
                              <div className="text-xs font-bold leading-snug">{msg.metaTitle || msg.text}</div>
                              {msg.metaSubtitle && <div className="text-[10px] opacity-80 mt-0.5">{msg.metaSubtitle}</div>}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate('events');
                            }}
                            className={`w-full min-h-[32px] rounded-lg text-[11px] font-semibold ${
                              isMine ? 'bg-amber-400 text-emerald-950' : 'bg-emerald-800 text-white'
                            }`}
                          >
                            {t('viewEvent')}
                          </button>
                        </div>
                      ) : (
                        <p className="text-sm whitespace-pre-wrap break-words leading-snug">
                          {parseTextWithMentions(msg.text || '', knownMemberNames).map((seg, i) =>
                            seg.isMention ? (
                              <span
                                key={`${i}-${seg.text}`}
                                className={`inline-block rounded-md px-1.5 py-0.2 font-bold ${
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
                          )}
                        </p>
                      )}

                      <div className={`flex items-center justify-end gap-1 mt-1 text-[10px] ${isMine ? 'text-emerald-200' : 'text-slate-400'}`}>
                        {isBookmarked && <Bookmark className="w-2.5 h-2.5 fill-current text-amber-400" />}
                        {msg.edited && <span>{t('edited')}</span>}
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

                      {reactionEntries.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {reactionEntries.map(([emoji, arr]) => (
                            <span
                              key={emoji}
                              className="animate-reaction-pop text-[11px] px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200/50 dark:border-slate-700"
                            >
                              {emoji} {arr.length}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {msg.type !== 'system' && !msg.deleted && viewerUidsHere.length > 0 && (
                  <SeenByRow
                    viewerUids={viewerUidsHere}
                    directory={receiptDirectory}
                    lang={lang}
                    align={isMine ? 'end' : 'start'}
                    maxNames={3}
                    onClick={() => setInfoMsg(msg)}
                  />
                )}
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Upload / Location indicator */}
      {(uploadingFile || sharingLocation) && (
        <div className="px-4 py-2 bg-emerald-50 dark:bg-emerald-950/60 border-t border-emerald-200/60 dark:border-emerald-800/60 text-[11px] font-medium text-emerald-800 dark:text-emerald-200 shrink-0 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span>
              {sharingLocation
                ? t('sendingLocation')
                : lang === 'bn'
                  ? 'ছবি/ফাইল আপলোড হচ্ছে...'
                  : 'Uploading...'}
            </span>
            {uploadingFile && (
              <span className="tabular-nums font-bold">{uploadProgress}%</span>
            )}
          </div>
          {uploadingFile && (
            <div className="h-1.5 w-full rounded-full bg-emerald-200/70 dark:bg-emerald-900 overflow-hidden">
              <div
                className="h-full bg-emerald-700 dark:bg-amber-400 transition-all duration-150"
                style={{ width: `${Math.max(4, uploadProgress)}%` }}
              />
            </div>
          )}
        </div>
      )}

      {/* Reply / Edit Bar */}
      {(replyTo || editingMsg) && (
        <div className="px-4 py-2 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs shrink-0">
          <div className="truncate text-slate-600 dark:text-slate-300">
            <span className="font-bold text-emerald-700 dark:text-emerald-400">
              {editingMsg ? t('edit') : `${t('replyingTo')} ${replyTo?.senderName}`}:
            </span>{' '}
            {editingMsg ? editingMsg.text : replyTo?.text || replyTo?.metaTitle || replyTo?.fileName}
          </div>
          <button onClick={() => { setReplyTo(null); setEditingMsg(null); setText(''); }}>
            <X className="w-4 h-4 text-slate-400" />
          </button>
        </div>
      )}

      {/* Quick Emoji Tray */}
      {showEmojiTray && canSend && (
        <div className="px-3 py-2 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-1 overflow-x-auto no-scrollbar shrink-0 animate-fade-up">
          {COMPOSER_EMOJIS.map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => handleInputChange(`${text}${em}`)}
              className="w-9 h-9 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-xl flex items-center justify-center shrink-0 active:scale-125 transition-transform"
            >
              {em}
            </button>
          ))}
        </div>
      )}

      {/* Messenger-Style Input Bar with shared @Mention Autocomplete */}
      <div className="relative shrink-0">
        {canSend && (
          <MentionAutocomplete
            query={mentionQuery}
            members={mentionMemberPool}
            lang={lang}
            onSelect={insertMention}
            className="absolute bottom-full left-2 right-2 mb-1.5"
          />
        )}
        {!canSend ? (
          <div className="px-4 py-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
            {t('adminsOnly')}
          </div>
        ) : (
          <form
            onSubmit={(e) => void sendMessage(e)}
            className="px-2 py-2 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center gap-1"
          >
          {/* [+] Expandable Feature Box toggle */}
          <button
            type="button"
            onClick={() => {
              setShowEmojiTray(false);
              setShowFeatureBox((s) => !s);
            }}
            aria-label="More actions"
            className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-all duration-200 ${
              showFeatureBox
                ? 'bg-emerald-800 text-white rotate-45'
                : 'bg-slate-100 dark:bg-slate-800 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-slate-700'
            }`}
          >
            <Plus className="w-5 h-5" />
          </button>

          {/* [Message input...] */}
          <div className="flex-1 min-w-0 flex items-center bg-slate-100 dark:bg-slate-800 rounded-full px-3 min-h-[40px] focus-within:ring-2 focus-within:ring-emerald-700">
            <input
              ref={inputRef}
              value={text}
              onFocus={() => setShowFeatureBox(false)}
              onChange={(e) => handleInputChange(e.target.value, e.target.selectionStart)}
              onClick={(e) => {
                const target = e.currentTarget;
                const trigger = detectMentionTrigger(target.value, target.selectionStart);
                if (trigger) {
                  setMentionQuery(trigger.query);
                  setMentionTriggerStart(trigger.startIndex);
                  setMentionTriggerLen(trigger.query.length);
                }
              }}
              placeholder={recording ? `${t('recordingVoice')} ${recordSec}s` : t('typeMessage')}
              disabled={recording}
              className="w-full min-w-0 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none py-1.5"
            />
            <button
              type="button"
              onClick={() => {
                setShowFeatureBox(false);
                setShowEmojiTray((s) => !s);
              }}
              aria-label="Emoji"
              className="ml-1 text-slate-500 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 shrink-0"
            >
              <Smile className="w-4 h-4" />
            </button>
          </div>

          {/* [Gallery] */}
          <label className="w-8 h-8 rounded-full flex items-center justify-center text-emerald-700 dark:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0">
            <ImageIcon className="w-4.5 h-4.5" />
            <input type="file" accept="image/*" onChange={sendImage} className="hidden" />
          </label>

          {/* [Mic] */}
          {recording ? (
            <button
              type="button"
              onClick={stopRecording}
              aria-label="Stop recording"
              className="w-9 h-9 rounded-full bg-rose-600 text-white flex items-center justify-center shrink-0 animate-pulse"
            >
              <Square className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void startRecording()}
              aria-label="Voice note"
              className="w-8 h-8 rounded-full flex items-center justify-center text-emerald-700 dark:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            >
              <Mic className="w-4.5 h-4.5" />
            </button>
          )}

          {/* [ThumbsUp / Send] */}
          {text.trim() ? (
            <button
              type="submit"
              aria-label="Send"
              className="w-9 h-9 rounded-full bg-emerald-800 text-white flex items-center justify-center shrink-0 press-spring"
            >
              <Send className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={recording}
              onClick={() => void sendMessage(undefined, '👍')}
              aria-label="Quick like"
              className="w-9 h-9 rounded-full bg-emerald-800/10 dark:bg-emerald-400/15 text-emerald-800 dark:text-emerald-300 flex items-center justify-center shrink-0 press-spring disabled:opacity-40"
            >
              <ThumbsUp className="w-4 h-4" />
            </button>
          )}
        </form>
      )}
      </div>

      {/* Expandable 2x3 Messenger Feature Box */}
      {showFeatureBox && canSend && (
        <div className="px-4 py-4 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shrink-0 animate-fade-up">
          <div className="grid grid-cols-3 gap-3">
            {featureItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  className="flex flex-col items-center gap-1.5 py-2.5 px-2 rounded-2xl hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors press-spring"
                >
                  <span className={`w-11 h-11 rounded-2xl flex items-center justify-center ${item.color}`}>
                    <Icon className="w-5 h-5" />
                  </span>
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Message Action Sheet */}
      {liveSelectedMsg && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-end justify-center" onClick={() => setSelectedMsg(null)}>
          <div className="w-full max-w-[460px] rounded-t-3xl bg-white dark:bg-slate-900 p-5 space-y-4 animate-sheet-up pb-safe border-t border-slate-200 dark:border-slate-800" onClick={(e) => e.stopPropagation()}>
            {/* Inline Message Info / Receipt Status Summary */}
            {!liveSelectedMsg.deleted && (
              <button
                type="button"
                onClick={() => {
                  setInfoMsg(liveSelectedMsg);
                  setSelectedMsg(null);
                }}
                className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 text-left hover:border-emerald-500/50 transition-colors"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5 text-emerald-700 dark:text-amber-300 shrink-0" />
                    <span>{lang === 'bn' ? 'মেসেজের তথ্য' : 'Message Info'}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {lang === 'bn'
                      ? `দেখেছেন: ${getOtherSeenUids(liveSelectedMsg).length} · পৌঁছেছে: ${getOtherDeliveredOnlyUids(liveSelectedMsg).length}`
                      : `Seen by ${getOtherSeenUids(liveSelectedMsg).length} · Delivered to ${getOtherDeliveredOnlyUids(liveSelectedMsg).length}`}
                  </div>
                </div>
                <MessageReceiptTicks
                  status={getMessageReceiptStatus(liveSelectedMsg)}
                  lang={lang}
                  showLabel
                  onDark={false}
                />
              </button>
            )}

            <div className="flex justify-around">
              {REACTION_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  onClick={() => void toggleReaction(liveSelectedMsg, emoji)}
                  className="text-2xl p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-transform active:scale-125"
                >
                  {emoji}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
              <button onClick={() => { setReplyTo(liveSelectedMsg); setSelectedMsg(null); }} className="min-h-[42px] rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center gap-2">
                <Reply className="w-4 h-4" />{t('reply')}
              </button>
              {!liveSelectedMsg.deleted && (
                <button onClick={() => toggleSaveBookmark(liveSelectedMsg)} className="min-h-[42px] rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center gap-2">
                  <Bookmark className={`w-4 h-4 ${liveSelectedMsg.id && savedIds.includes(liveSelectedMsg.id) ? 'fill-amber-400 text-amber-500' : ''}`} />
                  {liveSelectedMsg.id && savedIds.includes(liveSelectedMsg.id) ? t('unsaveMessage') : t('saveMessage')}
                </button>
              )}
              {liveSelectedMsg.text && (
                <button onClick={async () => { await navigator.clipboard.writeText(liveSelectedMsg.text || ''); showToast(t('copied'), 'success'); setSelectedMsg(null); }} className="min-h-[42px] rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center gap-2">
                  <Copy className="w-4 h-4" />{t('copy')}
                </button>
              )}
              {liveSelectedMsg.senderId === firebaseUser.uid && !liveSelectedMsg.deleted && liveSelectedMsg.type === 'text' && (
                <button onClick={() => { setEditingMsg(liveSelectedMsg); setText(liveSelectedMsg.text || ''); setSelectedMsg(null); }} className="min-h-[42px] rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center gap-2">
                  <Edit2 className="w-4 h-4" />{t('edit')}
                </button>
              )}
              {isAdmin && !liveSelectedMsg.deleted && (
                <button onClick={() => void pinMessage(liveSelectedMsg)} className="min-h-[42px] rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 flex items-center justify-center gap-2">
                  <Pin className="w-4 h-4" />{t('pin')}
                </button>
              )}
              {(liveSelectedMsg.senderId === firebaseUser.uid || isAdmin) && !liveSelectedMsg.deleted && (
                <button onClick={() => void deleteMessage(liveSelectedMsg)} className="min-h-[42px] rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 flex items-center justify-center gap-2">
                  <Trash2 className="w-4 h-4" />{t('delete')}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Full Message Info / Seen By Bottom Sheet */}
      <MessageInfoSheet
        message={liveInfoMsg}
        directory={receiptDirectory}
        lang={lang}
        currentUid={firebaseUser.uid}
        onClose={() => setInfoMsg(null)}
      />

      {/* Friendly Bilingual Microphone Permission Modal */}
      {showMicModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setShowMicModal(false)}>
          <div className="w-full max-w-[380px] rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 animate-sheet-up" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-300 flex items-center justify-center shrink-0">
                <Mic className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{t('micPermissionTitle')}</h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{t('micPermissionBody')}</p>
              </div>
            </div>
            <div className="flex gap-2">
              {isAndroidNative() && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMicModal(false);
                    void openAndroidNotificationSettings();
                  }}
                  className="flex-1 min-h-[42px] rounded-xl bg-emerald-800 text-white text-xs font-semibold"
                >
                  {t('androidNotificationSettingsBtn')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowMicModal(false)}
                className="flex-1 min-h-[42px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold"
              >
                {t('close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Saved / Pinned Messages Drawer */}
      {showSavedDrawer && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center" onClick={() => setShowSavedDrawer(false)}>
          <div className="w-full max-w-[460px] max-h-[82dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 space-y-3 animate-sheet-up pb-safe border border-slate-200 dark:border-slate-800" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Bookmark className="w-4 h-4 text-amber-500" />
                {t('savedMessages')}
              </h2>
              <button onClick={() => setShowSavedDrawer(false)} className="p-1.5 text-slate-500 dark:text-slate-400"><X className="w-4 h-4" /></button>
            </div>

            {activeGroup.pinnedText && (
              <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 space-y-1">
                <div className="text-[10px] font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1">
                  <Pin className="w-3 h-3" /> {t('pinnedMessage')}
                </div>
                <p className="text-xs text-slate-800 dark:text-slate-100 whitespace-pre-wrap">{activeGroup.pinnedText}</p>
              </div>
            )}

            {savedMessages.length === 0 && !activeGroup.pinnedText ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">{t('noSavedMessages')}</p>
            ) : (
              <div className="space-y-2">
                {savedMessages.map((m) => (
                  <div key={m.id} className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700 space-y-1">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="font-bold text-emerald-700 dark:text-emerald-400">{m.senderName}</span>
                      <button type="button" onClick={() => toggleSaveBookmark(m)} className="text-rose-600 dark:text-rose-400 font-semibold">
                        {t('unsaveMessage')}
                      </button>
                    </div>
                    <p className="text-xs text-slate-800 dark:text-slate-100 whitespace-pre-wrap break-words">
                      {m.text || m.metaTitle || m.fileName || m.type}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Poll Share / Create Modal */}
      {showPollModal && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center" onClick={() => setShowPollModal(false)}>
          <div className="w-full max-w-[460px] max-h-[85dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 space-y-4 animate-sheet-up pb-safe border border-slate-200 dark:border-slate-800" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-amber-500" />
                {t('chatActionPoll')}
              </h2>
              <button onClick={() => setShowPollModal(false)} className="p-1.5 text-slate-500 dark:text-slate-400"><X className="w-4 h-4" /></button>
            </div>

            {isAdmin && (
              <form onSubmit={handleCreateAndSharePoll} className="space-y-2.5 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="text-xs font-bold text-emerald-800 dark:text-emerald-300">{t('createPoll')}</div>
                <input
                  required
                  value={pollQuestion}
                  onChange={(e) => setPollQuestion(e.target.value)}
                  placeholder={lang === 'bn' ? 'পোলের প্রশ্ন লিখুন...' : 'Poll question...'}
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                />
                {pollOpts.map((opt, idx) => (
                  <input
                    key={idx}
                    value={opt}
                    onChange={(e) => {
                      const next = [...pollOpts];
                      next[idx] = e.target.value;
                      setPollOpts(next);
                    }}
                    placeholder={`${lang === 'bn' ? 'অপশন' : 'Option'} ${idx + 1}`}
                    className="w-full min-h-[40px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                  />
                ))}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPollOpts((o) => (o.length < 6 ? [...o, ''] : o))}
                    className="min-h-[38px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    + {lang === 'bn' ? 'অপশন' : 'Option'}
                  </button>
                  <button
                    type="submit"
                    disabled={creatingShareItem}
                    className="flex-1 min-h-[38px] rounded-xl bg-emerald-800 text-white text-xs font-semibold"
                  >
                    {creatingShareItem ? t('loading') : t('createPoll')}
                  </button>
                </div>
              </form>
            )}

            <div className="space-y-2">
              {availablePolls.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-4">{t('noPollsYet')}</p>
              ) : (
                availablePolls.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => void shareExistingPoll(p)}
                    className="w-full text-left p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700 hover:border-emerald-600/50 transition-colors"
                  >
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {lang === 'bn' ? p.questionBn || p.questionEn : p.questionEn}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {p.totalVotes || 0} {t('votes')} · {p.status}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Event Share / Create Modal */}
      {showEventModal && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center" onClick={() => setShowEventModal(false)}>
          <div className="w-full max-w-[460px] max-h-[85dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 space-y-4 animate-sheet-up pb-safe border border-slate-200 dark:border-slate-800" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <CalendarPlus className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                {t('chatActionEvent')}
              </h2>
              <button onClick={() => setShowEventModal(false)} className="p-1.5 text-slate-500 dark:text-slate-400"><X className="w-4 h-4" /></button>
            </div>

            {isAdmin && (
              <form onSubmit={handleCreateAndShareEvent} className="space-y-2.5 pb-4 border-b border-slate-200 dark:border-slate-800">
                <input
                  required
                  value={eventTitle}
                  onChange={(e) => setEventTitle(e.target.value)}
                  placeholder={lang === 'bn' ? 'ইভেন্টের নাম...' : 'Event title...'}
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input required type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100" />
                  <input value={eventTime} onChange={(e) => setEventTime(e.target.value)} placeholder={lang === 'bn' ? 'সময় (ঐচ্ছিক)' : 'Time (optional)'} className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100" />
                </div>
                <input value={eventLocation} onChange={(e) => setEventLocation(e.target.value)} placeholder={lang === 'bn' ? 'স্থান...' : 'Location...'} className="w-full min-h-[40px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100" />
                <button type="submit" disabled={creatingShareItem} className="w-full min-h-[40px] rounded-xl bg-emerald-800 text-white text-xs font-semibold">
                  {creatingShareItem ? t('loading') : t('save')}
                </button>
              </form>
            )}

            <div className="space-y-2">
              {availableEvents.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-4">{t('noEventsYet')}</p>
              ) : (
                availableEvents.map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => void shareExistingEvent(ev)}
                    className="w-full text-left p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700 hover:border-emerald-600/50 transition-colors"
                  >
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {lang === 'bn' ? ev.titleBn || ev.title : ev.title}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {[ev.date, ev.time, ev.location].filter(Boolean).join(' · ')}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Group Info Drawer */}
      {showInfo && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center" onClick={() => setShowInfo(false)}>
          <div className="w-full max-w-[460px] max-h-[85dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 space-y-4 animate-sheet-up pb-safe border border-slate-200 dark:border-slate-800" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('groupInfo')}</h2>
              <button onClick={() => setShowInfo(false)} className="p-1 text-slate-500 dark:text-slate-400"><X className="w-4 h-4" /></button>
            </div>
            <div className="flex gap-2">
              <button onClick={() => void toggleMute()} className="flex-1 min-h-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center justify-center gap-1.5">
                <BellOff className="w-4 h-4" />
                {muted ? t('unmuteGroup') : t('muteGroup')}
              </button>
              {isAdmin && (
                <button onClick={() => void toggleAdminsOnly()} className="flex-1 min-h-[40px] rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-xs font-semibold">
                  {activeGroup.adminsOnly ? 'Unlock Chat' : 'Admins Only'}
                </button>
              )}
            </div>
            <div className="flex gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
              <button onClick={() => setInfoTab('members')} className={`flex-1 min-h-[34px] rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 ${infoTab === 'members' ? 'bg-white dark:bg-slate-900 shadow-sm' : ''}`}>
                {t('members')} ({groupMembers.length})
              </button>
              <button onClick={() => setInfoTab('media')} className={`flex-1 min-h-[34px] rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 ${infoTab === 'media' ? 'bg-white dark:bg-slate-900 shadow-sm' : ''}`}>
                {t('sharedMedia')} ({mediaMessages.length})
              </button>
            </div>
            {infoTab === 'members' ? (
              <div className="space-y-2">
                {groupMembers.map((gm) => (
                  <div key={gm.uid} className="flex items-center gap-3 p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <Avatar src={gm.photoUrl} name={gm.memberName} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{gm.memberName}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{gm.designation || gm.role} · {gm.memberId || '—'}</div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {mediaMessages.map((m) =>
                  m.type === 'image' && m.mediaUrl ? (
                    <img key={m.id} src={m.mediaUrl} alt="Shared" referrerPolicy="no-referrer" className="w-full aspect-square object-cover rounded-xl" />
                  ) : m.type === 'file' && m.mediaUrl ? (
                    <a key={m.id} href={m.mediaUrl} target="_blank" rel="noopener noreferrer" className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 flex flex-col items-center justify-center gap-1 text-[10px] text-center text-slate-700 dark:text-slate-200">
                      <FileText className="w-4 h-4 text-amber-500" />
                      <span className="truncate w-full">{m.fileName || 'File'}</span>
                    </a>
                  ) : (
                    <div key={m.id} className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-[10px] text-slate-700 dark:text-slate-200">
                      Voice
                    </div>
                  )
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
