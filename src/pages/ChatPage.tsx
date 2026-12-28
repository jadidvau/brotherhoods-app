import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BellOff,
  CheckCheck,
  Copy,
  Edit2,
  Image as ImageIcon,
  Info,
  Lock,
  MessageCircle,
  Mic,
  Pin,
  Plus,
  Reply,
  Search,
  Send,
  Square,
  Trash2,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import { Avatar } from '../components/Avatar';
import { EmptyState } from '../components/EmptyState';
import { safeFileName, uploadFileToStorage } from '../services/storageService';
import type { AppRoute, ChatGroup, ChatGroupMember, ChatMessage } from '../types';
import { formatRelativeDateGroup, formatTime } from '../utils/format';
import { formatFriendlyError } from '../utils/firestoreErrors';

const REACTION_EMOJIS = ['👍', '❤️', '😂', '🤲', '✅'];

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
  const [typingUsers, setTypingUsers] = useState<string[]>([]);

  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [selectedMsg, setSelectedMsg] = useState<ChatMessage | null>(null);
  const [showSearch, setShowSearch] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [showInfo, setShowInfo] = useState(false);
  const [infoTab, setInfoTab] = useState<'members' | 'media'>('members');
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');
  const [muted, setMuted] = useState(false);

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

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

  const displayedMessages = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter((m) => (m.text || '').toLowerCase().includes(q) || (m.senderName || '').toLowerCase().includes(q));
  }, [messages, searchTerm]);

  const mediaMessages = useMemo(
    () => messages.filter((m) => (m.type === 'image' || m.type === 'voice') && m.mediaUrl && !m.deleted),
    [messages]
  );

  if (!firebaseUser) {
    return (
      <div className="p-5 pt-10">
        <EmptyState
          icon={Lock}
          title={t('signInRequiredTitle')}
          description={t('signInRequiredBody')}
          actionLabel={t('login')}
          onAction={() => navigate('login')}
        />
      </div>
    );
  }

  if (!isActiveMember) {
    return (
      <div className="p-5 pt-10">
        <EmptyState icon={Lock} title={t('activeRequiredTitle')} description={t('activeRequiredBody')} />
      </div>
    );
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

  const handleInputChange = (val: string) => {
    setText(val);
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    void updateTyping(val.trim().length > 0);
    typingTimeoutRef.current = window.setTimeout(() => {
      void updateTyping(false);
    }, 2500);
  };

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !activeGroup?.id || !firebaseUser?.uid) return;
    const body = text.trim();
    if (!body) return;

    if (editingMsg?.id) {
      try {
        await updateDoc(doc(db, 'groups', activeGroup.id, 'messages', editingMsg.id), {
          text: body,
          edited: true,
          updatedAt: serverTimestamp(),
        });
        setEditingMsg(null);
        setText('');
      } catch (err) {
        showToast(formatFriendlyError(err, lang, 'Edit failed.'), 'error');
      }
      return;
    }

    try {
      await addDoc(collection(db, 'groups', activeGroup.id, 'messages'), {
        groupId: activeGroup.id,
        senderId: firebaseUser.uid,
        senderName: profile?.fullName || 'Member',
        senderDesignation: profile?.designation || profile?.role || 'Member',
        senderPhotoUrl: profile?.photoUrl || null,
        type: 'text',
        text: body,
        replyTo: replyTo?.id
          ? {
              id: replyTo.id,
              senderName: replyTo.senderName || 'Member',
              text: replyTo.text || replyTo.type,
              type: replyTo.type,
            }
          : null,
        reactions: {},
        edited: false,
        deleted: false,
        seenByCount: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'groups', activeGroup.id), {
        lastMessageText: body.slice(0, 120),
        lastMessageAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setText('');
      setReplyTo(null);
      void updateTyping(false);
    } catch (err) {
      showToast(formatFriendlyError(err, lang, 'Message failed.'), 'error');
    }
  };

  const sendImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !db || !activeGroup?.id || !firebaseUser?.uid) return;
    try {
      const url = await uploadFileToStorage(`chat/${activeGroup.id}/${safeFileName(file.name)}`, file);
      await addDoc(collection(db, 'groups', activeGroup.id, 'messages'), {
        groupId: activeGroup.id,
        senderId: firebaseUser.uid,
        senderName: profile?.fullName || 'Member',
        senderDesignation: profile?.designation || profile?.role || 'Member',
        senderPhotoUrl: profile?.photoUrl || null,
        type: 'image',
        text: '',
        mediaUrl: url,
        reactions: {},
        edited: false,
        deleted: false,
        seenByCount: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'groups', activeGroup.id), {
        lastMessageText: '📷 Photo',
        lastMessageAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      showToast(formatFriendlyError(err, lang, 'Image upload failed. Check Firebase Storage rules.'), 'error');
    }
  };

  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast('Voice recording is not supported on this browser.', 'error');
      return;
    }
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
          await addDoc(collection(db, 'groups', activeGroup.id, 'messages'), {
            groupId: activeGroup.id,
            senderId: firebaseUser.uid,
            senderName: profile?.fullName || 'Member',
            senderDesignation: profile?.designation || profile?.role || 'Member',
            senderPhotoUrl: profile?.photoUrl || null,
            type: 'voice',
            text: '',
            mediaUrl: url,
            mediaDurationSec: recordSec,
            reactions: {},
            edited: false,
            deleted: false,
            seenByCount: 1,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await updateDoc(doc(db, 'groups', activeGroup.id), {
            lastMessageText: '🎤 Voice note',
            lastMessageAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          showToast(formatFriendlyError(err, lang, 'Voice upload failed. Check Firebase Storage.'), 'error');
        }
        setRecordSec(0);
      };
      mediaRecorderRef.current = mr;
      mr.start();
      setRecording(true);
      setRecordSec(0);
      timerRef.current = window.setInterval(() => setRecordSec((s) => s + 1), 1000);
    } catch {
      showToast('Microphone permission denied.', 'error');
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
      showToast(formatFriendlyError(err, lang, 'Delete failed.'), 'error');
    }
  };

  const pinMessage = async (msg: ChatMessage) => {
    if (!db || !activeGroup?.id || !msg.id || !isAdmin) return;
    try {
      await updateDoc(doc(db, 'groups', activeGroup.id), {
        pinnedMessageId: msg.id,
        pinnedText: msg.text || msg.type,
        updatedAt: serverTimestamp(),
      });
      setSelectedMsg(null);
      showToast('Message pinned.', 'success');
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
      showToast('Group created.', 'success');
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
              className="min-h-[38px] px-3 rounded-xl bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1"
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
                className="w-full text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 flex items-center gap-3.5 hover:border-emerald-600/40 transition-colors"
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
            <form onSubmit={handleCreateSubGroup} className="w-full max-w-[460px] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 space-y-3 animate-sheet-up pb-safe">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold">{t('createSubGroup')}</h2>
                <button type="button" onClick={() => setShowCreateGroup(false)}><X className="w-4 h-4" /></button>
              </div>
              <input required value={newGroupName} onChange={(e) => setNewGroupName(e.target.value)} placeholder="Group Name" className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
              <input value={newGroupDesc} onChange={(e) => setNewGroupDesc(e.target.value)} placeholder="Description" className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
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

  return (
    <div
      className={`flex flex-col bg-slate-100 dark:bg-slate-950 transition-[height] duration-300 ${
        hasActiveTicker
          ? 'h-[calc(100dvh-6.25rem-max(env(safe-area-inset-bottom),0.5rem))]'
          : 'h-[calc(100dvh-4rem-max(env(safe-area-inset-bottom),0.5rem))]'
      }`}
    >
      {/* Chat Header */}
      <div className="bg-emerald-900 text-white px-3 py-2.5 flex items-center gap-2 shrink-0 pt-safe">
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
        <button onClick={() => setShowSearch((s) => !s)} className="w-9 h-9 rounded-xl hover:bg-white/10 flex items-center justify-center">
          <Search className="w-4 h-4" />
        </button>
        <button onClick={() => setShowInfo(true)} className="w-9 h-9 rounded-xl hover:bg-white/10 flex items-center justify-center">
          <Info className="w-4 h-4" />
        </button>
      </div>

      {/* Search bar */}
      {showSearch && (
        <div className="px-3 py-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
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
        <div className="px-3.5 py-2 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-800/60 flex items-center gap-2 text-xs text-amber-900 dark:text-amber-200">
          <Pin className="w-3.5 h-3.5 shrink-0 text-amber-600" />
          <span className="truncate font-medium">{t('pinnedMessage')}: {activeGroup.pinnedText}</span>
        </div>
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

            return (
              <div key={msg.id} className="space-y-2">
                {showDate && (
                  <div className="flex justify-center">
                    <span className="text-[10px] font-semibold px-3 py-1 rounded-lg bg-white/80 dark:bg-slate-800 text-slate-500 dark:text-slate-400 shadow-xs">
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
                      className={`max-w-[82%] rounded-2xl px-3.5 py-2 shadow-xs cursor-pointer relative ${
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
                      ) : (
                        <p className="text-sm whitespace-pre-wrap break-words leading-snug">{msg.text}</p>
                      )}

                      <div className={`flex items-center justify-end gap-1 mt-1 text-[10px] ${isMine ? 'text-emerald-200' : 'text-slate-400'}`}>
                        {msg.edited && <span>{t('edited')}</span>}
                        <span>{formatTime(msg.createdAt, lang)}</span>
                        {isMine && <CheckCheck className="w-3.5 h-3.5 text-amber-300" />}
                      </div>

                      {reactionEntries.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {reactionEntries.map(([emoji, arr]) => (
                            <span key={emoji} className="text-[11px] px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200">
                              {emoji} {arr.length}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Reply / Edit Bar */}
      {(replyTo || editingMsg) && (
        <div className="px-4 py-2 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
          <div className="truncate text-slate-600 dark:text-slate-300">
            <span className="font-bold text-emerald-700 dark:text-emerald-400">
              {editingMsg ? t('edit') : `${t('replyingTo')} ${replyTo?.senderName}`}:
            </span>{' '}
            {editingMsg ? editingMsg.text : replyTo?.text}
          </div>
          <button onClick={() => { setReplyTo(null); setEditingMsg(null); setText(''); }}>
            <X className="w-4 h-4 text-slate-400" />
          </button>
        </div>
      )}

      {/* Input Bar */}
      {!canSend ? (
        <div className="px-4 py-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
          {t('adminsOnly')}
        </div>
      ) : (
        <form onSubmit={sendMessage} className="px-2.5 py-2 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 shrink-0">
          <label className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0">
            <ImageIcon className="w-5 h-5" />
            <input type="file" accept="image/*" onChange={sendImage} className="hidden" />
          </label>
          <input
            value={text}
            onChange={(e) => handleInputChange(e.target.value)}
            placeholder={recording ? `${t('recordingVoice')} ${recordSec}s` : t('typeMessage')}
            disabled={recording}
            className="flex-1 min-h-[42px] px-4 rounded-2xl bg-slate-100 dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
          />
          {text.trim() ? (
            <button type="submit" className="w-10 h-10 rounded-2xl bg-emerald-800 text-white flex items-center justify-center shrink-0">
              <Send className="w-4 h-4" />
            </button>
          ) : recording ? (
            <button type="button" onClick={stopRecording} className="w-10 h-10 rounded-2xl bg-rose-600 text-white flex items-center justify-center shrink-0">
              <Square className="w-4 h-4" />
            </button>
          ) : (
            <button type="button" onClick={() => void startRecording()} className="w-10 h-10 rounded-2xl bg-emerald-800 text-white flex items-center justify-center shrink-0">
              <Mic className="w-4 h-4" />
            </button>
          )}
        </form>
      )}

      {/* Message Action Sheet */}
      {selectedMsg && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end justify-center" onClick={() => setSelectedMsg(null)}>
          <div className="w-full max-w-[460px] rounded-t-3xl bg-white dark:bg-slate-900 p-5 space-y-4 animate-sheet-up pb-safe" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-around">
              {REACTION_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  onClick={() => void toggleReaction(selectedMsg, emoji)}
                  className="text-2xl p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-transform active:scale-125"
                >
                  {emoji}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
              <button onClick={() => { setReplyTo(selectedMsg); setSelectedMsg(null); }} className="min-h-[42px] rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center gap-2">
                <Reply className="w-4 h-4" />{t('reply')}
              </button>
              {selectedMsg.text && (
                <button onClick={async () => { await navigator.clipboard.writeText(selectedMsg.text || ''); showToast(t('copied'), 'success'); setSelectedMsg(null); }} className="min-h-[42px] rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center gap-2">
                  <Copy className="w-4 h-4" />{t('copy')}
                </button>
              )}
              {selectedMsg.senderId === firebaseUser.uid && !selectedMsg.deleted && selectedMsg.type === 'text' && (
                <button onClick={() => { setEditingMsg(selectedMsg); setText(selectedMsg.text || ''); setSelectedMsg(null); }} className="min-h-[42px] rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center gap-2">
                  <Edit2 className="w-4 h-4" />{t('edit')}
                </button>
              )}
              {isAdmin && !selectedMsg.deleted && (
                <button onClick={() => void pinMessage(selectedMsg)} className="min-h-[42px] rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 flex items-center justify-center gap-2">
                  <Pin className="w-4 h-4" />{t('pin')}
                </button>
              )}
              {(selectedMsg.senderId === firebaseUser.uid || isAdmin) && !selectedMsg.deleted && (
                <button onClick={() => void deleteMessage(selectedMsg)} className="min-h-[42px] rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 flex items-center justify-center gap-2">
                  <Trash2 className="w-4 h-4" />{t('delete')}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Group Info Drawer */}
      {showInfo && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center" onClick={() => setShowInfo(false)}>
          <div className="w-full max-w-[460px] max-h-[85dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 space-y-4 animate-sheet-up pb-safe" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">{t('groupInfo')}</h2>
              <button onClick={() => setShowInfo(false)}><X className="w-4 h-4" /></button>
            </div>
            <div className="flex gap-2">
              <button onClick={() => void toggleMute()} className="flex-1 min-h-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5">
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
              <button onClick={() => setInfoTab('members')} className={`flex-1 min-h-[34px] rounded-lg text-xs font-semibold ${infoTab === 'members' ? 'bg-white dark:bg-slate-900 shadow-sm' : ''}`}>
                {t('members')} ({groupMembers.length})
              </button>
              <button onClick={() => setInfoTab('media')} className={`flex-1 min-h-[34px] rounded-lg text-xs font-semibold ${infoTab === 'media' ? 'bg-white dark:bg-slate-900 shadow-sm' : ''}`}>
                {t('sharedMedia')} ({mediaMessages.length})
              </button>
            </div>
            {infoTab === 'members' ? (
              <div className="space-y-2">
                {groupMembers.map((gm) => (
                  <div key={gm.uid} className="flex items-center gap-3 p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <Avatar src={gm.photoUrl} name={gm.memberName} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold truncate">{gm.memberName}</div>
                      <div className="text-[11px] text-slate-500 truncate">{gm.designation || gm.role} · {gm.memberId || '—'}</div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {mediaMessages.map((m) =>
                  m.type === 'image' && m.mediaUrl ? (
                    <img key={m.id} src={m.mediaUrl} alt="Shared" referrerPolicy="no-referrer" className="w-full aspect-square object-cover rounded-xl" />
                  ) : (
                    <div key={m.id} className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-[10px]">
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
