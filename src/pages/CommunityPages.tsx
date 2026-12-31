import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Calendar,
  CheckCheck,
  ChevronRight,
  Code2,
  Download,
  Droplets,
  Image as ImageIcon,
  Info,
  Lock,
  Phone,
  Plus,
  Receipt,
  Search,
  Users,
  X,
} from 'lucide-react';
import {
  addDoc,
  collection,
  doc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import { DEFAULT_LOGO_URL } from '../config/appVersion';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import { AddNoticeSheet } from '../components/AddNoticeSheet';
import { Avatar } from '../components/Avatar';
import { WhatsAppHelpButton } from '../components/WhatsAppHelpButton';
import { EmptyState } from '../components/EmptyState';
import { MembersOnlyGate } from '../components/MembersOnlyGate';
import { NoticeDetailModal, getNoticeCategoryBadge } from '../components/NoticeDetailModal';
import { CardSkeleton } from '../components/Skeletons';
import { downloadReceiptPdf } from '../services/pdfService';
import { sendPushNotification } from '../services/pushService';
import { formatFriendlyError } from '../utils/firestoreErrors';
import { getNoticeBody, getNoticeTitle } from '../utils/noticeUtils';
import type {
  AppRoute,
  BloodGroup,
  BloodRequestItem,
  DirectoryContact,
  EventItem,
  GalleryItem,
  MeetingItem,
  NoticeItem,
  NotificationItem,
  PublicMember,
  ReceiptRecord,
} from '../types';
import {
  BLOOD_GROUPS,
  formatCurrency,
  formatDate,
  isValidSafeUrl,
  toLocalDigits,
} from '../utils/format';

export function NoticesPage({
  navigate,
  hasActiveTicker = false,
}: {
  navigate: (r: AppRoute) => void;
  hasActiveTicker?: boolean;
}) {
  const { firebaseUser, isAdmin, isActiveMember } = useAuth();
  const { lang, t } = useLanguage();
  const canView = Boolean(firebaseUser && isActiveMember);
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [loading, setLoading] = useState(Boolean(db && canView));
  const [filter, setFilter] = useState<'all' | 'urgent' | 'meeting' | 'event'>('all');
  const [selected, setSelected] = useState<NoticeItem | null>(null);

  // Full-screen Add Notice sheet state (admin)
  const [showPostModal, setShowPostModal] = useState(false);

  useEffect(() => {
    if (!db || !canView) {
      setNotices([]);
      setSelected(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    return onSnapshot(
      query(collection(db, 'notices'), orderBy('createdAt', 'desc'), limit(50)),
      (snap) => {
        setNotices(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<NoticeItem, 'id'>) })));
        setLoading(false);
      },
      () => setLoading(false)
    );
  }, [canView]);

  if (!canView) {
    return <MembersOnlyGate navigate={navigate} title={t('navNotices')} />;
  }

  const filtered = filter === 'all' ? notices : notices.filter((n) => n.category === filter);
  const now = Date.now();
  const fabBottomClass = hasActiveTicker
    ? 'bottom-[calc(7.5rem+max(env(safe-area-inset-bottom),0.5rem))]'
    : 'bottom-[calc(5.25rem+max(env(safe-area-inset-bottom),0.5rem))]';

  return (
    <div className="pb-8 animate-fade-up">
      <div className="sticky-safe-header bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800/70 px-4 pb-3 flex items-center justify-between gap-2">
        <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">{t('navNotices')}</h1>
        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
          {toLocalDigits(filtered.length, lang)}
        </span>
      </div>

      <div className="p-4 space-y-4">
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {(['all', 'urgent', 'meeting', 'event'] as const).map((cat) => (
            <button
              key={cat}
              onClick={() => setFilter(cat)}
              className={`min-h-[36px] px-4 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                filter === cat
                  ? 'bg-emerald-800 text-white'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              {t(cat)}
            </button>
          ))}
        </div>

        {loading ? (
          <CardSkeleton rows={3} />
        ) : filtered.length === 0 ? (
          <EmptyState icon={Bell} title={t('noNoticesYet')} />
        ) : (
          <div className="space-y-3 pb-20">
            {filtered.map((n) => {
              const isLive = Boolean(
                n.showInTicker && n.tickerExpiresAt && new Date(n.tickerExpiresAt).getTime() > now
              );
              const fullBody = getNoticeBody(n, lang);
              return (
                <button
                  key={n.id}
                  onClick={() => setSelected(n)}
                  className="w-full text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-1.5 hover:border-emerald-600/40 press-spring"
                >
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wide ${getNoticeCategoryBadge(n.category)}`}>
                      {t(n.category)}
                    </span>
                    {isLive && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-600 dark:text-rose-400">
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-600 animate-pulse" />
                        {t('liveLabel')}
                      </span>
                    )}
                    <span>{formatDate(n.createdAt, lang)}</span>
                  </div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
                    {getNoticeTitle(n, lang)}
                  </h3>
                  {fullBody && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed">
                      {fullBody}
                    </p>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {isAdmin && (
        <button
          type="button"
          onClick={() => setShowPostModal(true)}
          aria-label={t('postNotice')}
          title={t('postNotice')}
          className={`fixed right-[max(1rem,calc(50%-240px+1rem))] ${fabBottomClass} z-30 w-13 h-13 rounded-2xl bg-emerald-800 hover:bg-emerald-900 active:scale-95 text-white border border-amber-300/50 shadow-lg shadow-emerald-950/35 flex items-center justify-center transition-all`}
        >
          <Plus className="w-6 h-6" strokeWidth={2.5} />
        </button>
      )}

      <AddNoticeSheet
        open={showPostModal}
        onClose={() => setShowPostModal(false)}
      />

      <NoticeDetailModal notice={selected} onClose={() => setSelected(null)} />
    </div>
  );
}

export function EventsPage({
  navigate,
  hasActiveTicker = false,
}: {
  navigate: (r: AppRoute) => void;
  hasActiveTicker?: boolean;
}) {
  const { firebaseUser, profile, isAdmin, isActiveMember } = useAuth();
  const { lang, t } = useLanguage();
  const { showToast } = useToast();
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(Boolean(db));
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');

  // Quick Add Event modal state (admin)
  const [showAddModal, setShowAddModal] = useState(false);
  const [titleEn, setTitleEn] = useState('');
  const [titleBn, setTitleBn] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<'upcoming' | 'past'>('upcoming');
  const [saving, setSaving] = useState(false);

  const canView = Boolean(firebaseUser && isActiveMember);

  useEffect(() => {
    if (!db || !canView) {
      setEvents([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    return onSnapshot(
      query(collection(db, 'events'), orderBy('date', 'desc'), limit(50)),
      (snap) => {
        setEvents(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<EventItem, 'id'>) })));
        setLoading(false);
      },
      () => setLoading(false)
    );
  }, [canView]);

  if (!canView) {
    return <MembersOnlyGate navigate={navigate} title={t('events')} showBack />;
  }

  const resetEventForm = () => {
    setTitleEn('');
    setTitleBn('');
    setDate('');
    setTime('');
    setLocation('');
    setDescription('');
    setStatus('upcoming');
  };

  const handleAddEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !firebaseUser?.uid || !isAdmin) return;
    if (!titleEn.trim() || !date.trim()) {
      showToast(t('validationRequired'), 'error');
      return;
    }
    setSaving(true);
    try {
      await addDoc(collection(db, 'events'), {
        title: titleEn.trim(),
        titleBn: titleBn.trim() || titleEn.trim(),
        description: description.trim(),
        date: date.trim(),
        time: time.trim(),
        location: location.trim(),
        status,
        rsvpCount: 0,
        createdBy: firebaseUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      sendPushNotification({
        title: 'New Event / Meeting',
        body: [titleEn.trim(), date.trim(), time.trim(), location.trim()].filter(Boolean).join(' · ').slice(0, 140),
        targetAll: true,
        urlTab: 'events',
      });
      showToast(lang === 'bn' ? 'ইভেন্ট যুক্ত হয়েছে।' : 'Event added.', 'success');
      setTab(status);
      resetEventForm();
      setShowAddModal(false);
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setSaving(false);
    }
  };

  const rsvp = async (ev: EventItem, response: 'going' | 'maybe' | 'not_going') => {
    if (!db || !firebaseUser?.uid || !ev.id) {
      navigate('login');
      return;
    }
    if (!isActiveMember) {
      showToast(t('activeRequiredBody'), 'info');
      return;
    }
    try {
      await setDoc(doc(db, 'events', ev.id, 'rsvps', firebaseUser.uid), {
        uid: firebaseUser.uid,
        memberName: profile?.fullName || 'Member',
        response,
        updatedAt: serverTimestamp(),
      });
      if (response === 'going') {
        await updateDoc(doc(db, 'events', ev.id), {
          rsvpCount: increment(1),
          updatedAt: serverTimestamp(),
        });
      }
      showToast(t('rsvpUpdated'), 'success');
    } catch (err) {
      showToast(formatFriendlyError(err, lang, 'RSVP failed.'), 'error');
    }
  };

  const filtered = events.filter((e) => e.status === tab);
  const fabBottomClass = hasActiveTicker
    ? 'bottom-[calc(7.5rem+max(env(safe-area-inset-bottom),0.5rem))]'
    : 'bottom-[calc(5.25rem+max(env(safe-area-inset-bottom),0.5rem))]';

  return (
    <div className="pb-8 animate-fade-up">
      <div className="sticky-safe-header bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800/70 px-4 pb-3 flex items-center justify-between">
        <button onClick={() => navigate('home')} className="min-h-[40px] px-2 -ml-2 flex items-center gap-1 text-sm text-slate-600 dark:text-slate-300">
          <ArrowLeft className="w-4 h-4" />
          {t('back')}
        </button>
        <h1 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('events')}</h1>
        <div className="w-12" />
      </div>

      <div className="p-4 space-y-4">
        <div className="flex gap-1.5 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-xl">
          {(['upcoming', 'past'] as const).map((k) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`flex-1 min-h-[38px] rounded-lg text-xs font-semibold ${
                tab === k ? 'bg-white dark:bg-slate-900 text-emerald-900 dark:text-emerald-300 shadow-sm' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t(k)}
            </button>
          ))}
        </div>

        {loading ? (
          <CardSkeleton rows={3} />
        ) : filtered.length === 0 ? (
          <EmptyState icon={Calendar} title={t('noEventsYet')} />
        ) : (
          <div className="space-y-3">
            {filtered.map((ev) => (
              <div key={ev.id} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-2.5">
                <div className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  {ev.date}{ev.time ? ` · ${ev.time}` : ''} · {toLocalDigits(ev.rsvpCount || 0, lang)} {t('going')}
                </div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {lang === 'bn' ? ev.titleBn || ev.title : ev.title}
                </h3>
                {(ev.description || ev.descriptionBn) && (
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {lang === 'bn' ? ev.descriptionBn || ev.description : ev.description}
                  </p>
                )}
                {(ev.location || ev.locationBn) && (
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {lang === 'bn' ? ev.locationBn || ev.location : ev.location}
                  </div>
                )}
                {tab === 'upcoming' && (
                  <div className="flex gap-2 pt-1">
                    {(['going', 'maybe', 'not_going'] as const).map((resp) => (
                      <button
                        key={resp}
                        onClick={() => void rsvp(ev, resp)}
                        className="flex-1 min-h-[36px] rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 text-xs font-semibold hover:bg-emerald-100 dark:hover:bg-emerald-900/60"
                      >
                        {resp === 'not_going' ? t('notGoing') : t(resp)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {isAdmin && (
        <button
          type="button"
          onClick={() => {
            resetEventForm();
            setShowAddModal(true);
          }}
          aria-label={lang === 'bn' ? 'ইভেন্ট যুক্ত করুন' : 'Add Event'}
          title={lang === 'bn' ? 'ইভেন্ট যুক্ত করুন' : 'Add Event'}
          className={`fixed right-[max(1rem,calc(50%-240px+1rem))] ${fabBottomClass} z-30 w-13 h-13 rounded-2xl bg-emerald-800 hover:bg-emerald-900 active:scale-95 text-white border border-amber-300/50 shadow-lg shadow-emerald-950/35 flex items-center justify-center transition-all`}
        >
          <Plus className="w-6 h-6" strokeWidth={2.5} />
        </button>
      )}

      {showAddModal && (
        <div
          className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => !saving && setShowAddModal(false)}
        >
          <form
            onSubmit={handleAddEvent}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[460px] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 space-y-3 animate-sheet-up max-h-[90dvh] overflow-y-auto pb-safe"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {lang === 'bn' ? 'নতুন ইভেন্ট যুক্ত করুন' : 'Add Event'}
              </h2>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="w-9 h-9 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
                aria-label={t('close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              required
              value={titleEn}
              onChange={(e) => setTitleEn(e.target.value)}
              placeholder={lang === 'bn' ? 'ইভেন্টের নাম (ইংরেজি) *' : 'Event Title (EN) *'}
              className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
            />
            <input
              value={titleBn}
              onChange={(e) => setTitleBn(e.target.value)}
              placeholder={lang === 'bn' ? 'ইভেন্টের নাম (বাংলা, ঐচ্ছিক)' : 'Event Title (BN, optional)'}
              className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <input
                required
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
              />
              <input
                value={time}
                onChange={(e) => setTime(e.target.value)}
                placeholder={lang === 'bn' ? 'সময় (ঐচ্ছিক)' : 'Time (optional)'}
                className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <input
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder={lang === 'bn' ? 'স্থান (ঐচ্ছিক)' : 'Location (optional)'}
              className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
            />
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as 'upcoming' | 'past')}
              className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
            >
              <option value="upcoming">{t('upcoming')}</option>
              <option value="past">{t('past')}</option>
            </select>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={lang === 'bn' ? 'বিবরণ (ঐচ্ছিক)' : 'Description (optional)'}
              className="w-full p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={saving}
              className="w-full min-h-[46px] rounded-2xl bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 text-white text-sm font-semibold transition-colors"
            >
              {saving ? t('loading') : lang === 'bn' ? 'ইভেন্ট সংরক্ষণ করুন' : 'Add Event'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

export function BloodPage({ navigate }: { navigate: (r: AppRoute) => void }) {
  const { firebaseUser, profile } = useAuth();
  const { lang, t } = useLanguage();
  const { showToast } = useToast();

  const [donors, setDonors] = useState<PublicMember[]>([]);
  const [requests, setRequests] = useState<BloodRequestItem[]>([]);
  const [loading, setLoading] = useState(Boolean(db));
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [showReqModal, setShowReqModal] = useState(false);

  const [patientName, setPatientName] = useState('');
  const [bloodGroup, setBloodGroup] = useState<BloodGroup>('O+');
  const [hospital, setHospital] = useState('');
  const [area, setArea] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [urgency, setUrgency] = useState<'critical' | 'urgent' | 'normal'>('urgent');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!db) {
      setLoading(false);
      return;
    }
    const unsubD = onSnapshot(
      query(collection(db, 'public_members'), where('bloodAvailable', '==', true), limit(100)),
      (snap) => {
        setDonors(snap.docs.map((d) => d.data() as PublicMember));
        setLoading(false);
      },
      () => setLoading(false)
    );
    const unsubR = onSnapshot(
      query(collection(db, 'blood_requests'), orderBy('createdAt', 'desc'), limit(30)),
      (snap) => setRequests(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BloodRequestItem, 'id'>) }))),
      () => {}
    );
    return () => {
      unsubD();
      unsubR();
    };
  }, []);

  const filteredDonors = donors.filter((d) => {
    if (groupFilter !== 'all' && d.bloodGroup !== groupFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      d.fullName.toLowerCase().includes(q) ||
      (d.areaName || '').toLowerCase().includes(q)
    );
  });

  const submitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !firebaseUser?.uid) {
      navigate('login');
      return;
    }
    setSaving(true);
    try {
      await addDoc(collection(db, 'blood_requests'), {
        patientName: patientName.trim(),
        bloodGroup,
        hospital: hospital.trim(),
        area: area.trim(),
        contactPhone: contactPhone.trim(),
        urgency,
        status: 'open',
        createdBy: firebaseUser.uid,
        createdByName: profile?.fullName || 'Member',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      showToast(t('bloodRequestPosted'), 'success');
      setShowReqModal(false);
      setPatientName('');
      setHospital('');
      setArea('');
      setContactPhone('');
    } catch (err) {
      showToast(formatFriendlyError(err, lang, 'Failed to post request.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-4 pb-8 space-y-5 animate-fade-up">
      <div className="flex items-center justify-between gap-2">
        <button onClick={() => navigate('home')} className="min-h-[40px] px-2 -ml-2 flex items-center gap-1 text-sm text-slate-600 dark:text-slate-300">
          <ArrowLeft className="w-4 h-4" />
          {t('back')}
        </button>
        <h1 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('bloodDonors')}</h1>
        <button
          onClick={() => (firebaseUser ? setShowReqModal(true) : navigate('login'))}
          className="min-h-[36px] px-3 rounded-xl bg-rose-700 text-white text-xs font-semibold flex items-center gap-1"
        >
          <Plus className="w-3.5 h-3.5" />
          {lang === 'bn' ? 'আবেদন' : 'Request'}
        </button>
      </div>

      {/* Emergency Requests */}
      {requests.filter((r) => r.status === 'open').length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-bold text-rose-700 dark:text-rose-400">{t('bloodRequests')}</h2>
          {requests
            .filter((r) => r.status === 'open')
            .map((req) => (
              <div key={req.id} className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {req.bloodGroup} · {req.patientName}
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-300 truncate">
                    {req.hospital}{req.area ? `, ${req.area}` : ''}
                  </div>
                </div>
                <a
                  href={`tel:${req.contactPhone}`}
                  className="min-h-[40px] px-3 rounded-xl bg-rose-700 text-white text-xs font-semibold flex items-center gap-1 shrink-0"
                >
                  <Phone className="w-3.5 h-3.5" />
                  Call
                </a>
              </div>
            ))}
        </section>
      )}

      {/* Search & Blood Group Chips */}
      <div className="space-y-2.5">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('search')}
            className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm"
          />
        </div>
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {['all', ...BLOOD_GROUPS].map((bg) => (
            <button
              key={bg}
              onClick={() => setGroupFilter(bg)}
              className={`min-h-[36px] px-3.5 rounded-xl text-xs font-bold shrink-0 ${
                groupFilter === bg
                  ? 'bg-emerald-800 text-white'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              {bg === 'all' ? t('all') : bg}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <CardSkeleton rows={3} />
      ) : filteredDonors.length === 0 ? (
        <EmptyState icon={Droplets} title={t('noDonorsYet')} />
      ) : (
        <div className="space-y-2.5">
          {filteredDonors.map((d) => (
            <div key={d.uid} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar src={d.photoUrl} name={d.fullName} size="md" />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                    {d.fullName}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {d.bloodGroup} {d.areaName ? `· ${d.areaName}` : ''}
                  </div>
                </div>
              </div>
              {d.phone && (
                <a
                  href={`tel:${d.phone}`}
                  className="min-h-[38px] px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-semibold flex items-center gap-1 shrink-0"
                >
                  <Phone className="w-3.5 h-3.5" />
                  Call
                </a>
              )}
            </div>
          ))}
        </div>
      )}

      {showReqModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm">
          <form onSubmit={submitRequest} className="w-full max-w-[460px] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 space-y-3 animate-sheet-up pb-safe max-h-[90dvh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('requestBlood')}</h2>
              <button type="button" onClick={() => setShowReqModal(false)} className="p-2"><X className="w-4 h-4" /></button>
            </div>
            <input required value={patientName} onChange={(e) => setPatientName(e.target.value)} placeholder="Patient Name" className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <div className="grid grid-cols-2 gap-2">
              <select value={bloodGroup} onChange={(e) => setBloodGroup(e.target.value as BloodGroup)} className="min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm">
                {BLOOD_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
              <select value={urgency} onChange={(e) => setUrgency(e.target.value as 'critical' | 'urgent' | 'normal')} className="min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm">
                <option value="critical">Critical</option>
                <option value="urgent">Urgent</option>
                <option value="normal">Normal</option>
              </select>
            </div>
            <input required value={hospital} onChange={(e) => setHospital(e.target.value)} placeholder="Hospital Name" className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input value={area} onChange={(e) => setArea(e.target.value)} placeholder="Area / City" className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input required type="tel" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} placeholder="Contact Mobile Number" className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <button type="submit" disabled={saving} className="w-full min-h-[46px] rounded-2xl bg-rose-700 text-white text-sm font-semibold">
              {saving ? t('loading') : t('submit')}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

export function MembersPage({ navigate }: { navigate: (r: AppRoute) => void }) {
  const { firebaseUser, isActiveMember } = useAuth();
  const { lang, t } = useLanguage();
  const [members, setMembers] = useState<PublicMember[]>([]);
  const [loading, setLoading] = useState(Boolean(db && isActiveMember));
  const [filter, setFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!db || !isActiveMember) {
      setLoading(false);
      return;
    }
    return onSnapshot(
      query(collection(db, 'public_members'), limit(200)),
      (snap) => {
        setMembers(snap.docs.map((d) => d.data() as PublicMember));
        setLoading(false);
      },
      () => setLoading(false)
    );
  }, [isActiveMember]);

  if (!firebaseUser || !isActiveMember) {
    return <MembersOnlyGate navigate={navigate} title={t('members')} showBack />;
  }

  const verified = members.filter((m) => m.status === 'active' || m.status === 'inactive');
  const filtered = verified.filter((m) => {
    if (filter !== 'all' && m.status !== filter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return m.fullName.toLowerCase().includes(q) || (m.memberId || '').toLowerCase().includes(q);
  });

  return (
    <div className="p-4 pb-8 space-y-4 animate-fade-up">
      <div className="flex items-center justify-between">
        <button onClick={() => navigate('home')} className="min-h-[40px] px-2 -ml-2 flex items-center gap-1 text-sm text-slate-600 dark:text-slate-300">
          <ArrowLeft className="w-4 h-4" />
          {t('back')}
        </button>
        <h1 className="text-base font-bold text-slate-900 dark:text-slate-100">
          {t('members')} ({toLocalDigits(verified.length, lang)})
        </h1>
        <div className="w-12" />
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('search')} className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm" />
      </div>

      <div className="flex gap-1.5 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-xl">
        {(['all', 'active', 'inactive'] as const).map((k) => (
          <button key={k} onClick={() => setFilter(k)} className={`flex-1 min-h-[36px] rounded-lg text-xs font-semibold ${filter === k ? 'bg-white dark:bg-slate-900 text-emerald-900 dark:text-emerald-300 shadow-sm' : 'text-slate-600 dark:text-slate-400'}`}>
            {t(k)}
          </button>
        ))}
      </div>

      {loading ? (
        <CardSkeleton rows={4} />
      ) : filtered.length === 0 ? (
        <EmptyState icon={Users} title={t('noMembersYet')} />
      ) : (
        <div className="space-y-2.5">
          {filtered.map((m) => (
            <div key={m.uid} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5 flex items-center gap-3">
              <Avatar src={m.photoUrl} name={m.fullName} size="md" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{m.fullName}</div>
                  {m.role === 'manager' && (
                    <span className="px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/70 border border-amber-400/60 text-amber-800 dark:text-amber-300 text-[9px] font-extrabold uppercase shrink-0">
                      Manager
                    </span>
                  )}
                </div>
                <div className="text-xs text-amber-700 dark:text-amber-300 truncate">
                  {lang === 'bn' ? m.designationBn || m.designation || m.role : m.designation || m.role}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-data">
                  {m.memberId || '—'} · {m.bloodGroup} · {t(m.status)}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function GalleryPage({ navigate }: { navigate: (r: AppRoute) => void }) {
  const { lang, t } = useLanguage();
  const [items, setItems] = useState<GalleryItem[]>([]);
  const [loading, setLoading] = useState(Boolean(db));
  const [cat, setCat] = useState('all');
  const [lightbox, setLightbox] = useState<GalleryItem | null>(null);

  useEffect(() => {
    if (!db) {
      setLoading(false);
      return;
    }
    return onSnapshot(
      query(collection(db, 'gallery'), orderBy('createdAt', 'desc'), limit(60)),
      (snap) => {
        setItems(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<GalleryItem, 'id'>) })));
        setLoading(false);
      },
      () => setLoading(false)
    );
  }, []);

  const categories = ['all', ...Array.from(new Set(items.map((i) => i.category)))];
  const filtered = cat === 'all' ? items : items.filter((i) => i.category === cat);

  return (
    <div className="p-4 pb-8 space-y-4 animate-fade-up">
      <div className="flex items-center justify-between">
        <button onClick={() => navigate('home')} className="min-h-[40px] px-2 -ml-2 flex items-center gap-1 text-sm text-slate-600 dark:text-slate-300">
          <ArrowLeft className="w-4 h-4" />
          {t('back')}
        </button>
        <h1 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('gallery')}</h1>
        <div className="w-12" />
      </div>

      {categories.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {categories.map((c) => (
            <button key={c} onClick={() => setCat(c)} className={`min-h-[36px] px-3.5 rounded-xl text-xs font-semibold shrink-0 ${cat === c ? 'bg-emerald-800 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'}`}>
              {c === 'all' ? t('all') : c}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <CardSkeleton rows={2} />
      ) : filtered.length === 0 ? (
        <EmptyState icon={ImageIcon} title={t('noGalleryYet')} />
      ) : (
        <div className="grid grid-cols-2 gap-2.5">
          {filtered.map((item) => (
            <button key={item.id} onClick={() => setLightbox(item)} className="rounded-2xl overflow-hidden aspect-square bg-slate-200 dark:bg-slate-800 relative group">
              <img src={item.imageUrl} alt={item.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent p-2.5 text-left">
                <div className="text-xs font-semibold text-white truncate">
                  {lang === 'bn' ? item.titleBn || item.title : item.title}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {lightbox && (
        <div className="fixed inset-0 z-[80] bg-black/95 flex flex-col items-center justify-center p-4 pt-safe pb-safe" onClick={() => setLightbox(null)}>
          <button onClick={() => setLightbox(null)} className="absolute top-4 right-4 mt-safe w-10 h-10 rounded-full bg-white/15 text-white flex items-center justify-center">
            <X className="w-5 h-5" />
          </button>
          <img src={lightbox.imageUrl} alt={lightbox.title} referrerPolicy="no-referrer" className="max-h-[78dvh] max-w-full rounded-2xl object-contain" />
          <p className="mt-3 text-sm font-medium text-white text-center">{lang === 'bn' ? lightbox.titleBn || lightbox.title : lightbox.title}</p>
        </div>
      )}
    </div>
  );
}

export function DirectoryPage({ navigate }: { navigate: (r: AppRoute) => void }) {
  const { firebaseUser, isActiveMember } = useAuth();
  const { lang, t } = useLanguage();
  const canView = Boolean(firebaseUser && isActiveMember);
  const [contacts, setContacts] = useState<DirectoryContact[]>([]);
  const [loading, setLoading] = useState(Boolean(db && canView));
  useEffect(() => {
    if (!db || !canView) {
      setContacts([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    return onSnapshot(
      query(collection(db, 'directory'), limit(100)),
      (s) => {
        setContacts(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DirectoryContact, 'id'>) })));
        setLoading(false);
      },
      () => setLoading(false)
    );
  }, [canView]);

  if (!canView) {
    return <MembersOnlyGate navigate={navigate} title={t('directory')} showBack />;
  }

  return (
    <div className="p-4 pb-8 space-y-4 animate-fade-up">
      <div className="flex items-center justify-between">
        <button onClick={() => navigate('home')} className="min-h-[40px] px-2 -ml-2 flex items-center gap-1 text-sm text-slate-600 dark:text-slate-300">
          <ArrowLeft className="w-4 h-4" />
          {t('back')}
        </button>
        <h1 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('directory')}</h1>
        <div className="w-12" />
      </div>
      {loading ? (
        <CardSkeleton rows={3} />
      ) : contacts.length === 0 ? (
        <EmptyState icon={Phone} title={t('noDirectoryYet')} />
      ) : (
        <div className="space-y-2.5">
          {contacts.map((c) => (
            <div key={c.id} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  {lang === 'bn' ? c.nameBn || c.name : c.name}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {c.role || c.category} · <span className="font-mono-data">{c.phone}</span>
                </div>
              </div>
              <a href={`tel:${c.phone}`} className="min-h-[40px] px-3 rounded-xl bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1 shrink-0">
                <Phone className="w-3.5 h-3.5" />
                Call
              </a>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function MeetingsPage({ navigate }: { navigate: (r: AppRoute) => void }) {
  const { isActiveMember } = useAuth();
  const { lang, t } = useLanguage();
  const [meetings, setMeetings] = useState<MeetingItem[]>([]);
  const [loading, setLoading] = useState(Boolean(db && isActiveMember));

  useEffect(() => {
    if (!db || !isActiveMember) {
      setLoading(false);
      return;
    }
    return onSnapshot(
      query(collection(db, 'meetings'), orderBy('date', 'desc'), limit(50)),
      (s) => {
        setMeetings(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MeetingItem, 'id'>) })));
        setLoading(false);
      },
      () => setLoading(false)
    );
  }, [isActiveMember]);

  return (
    <div className="p-4 pb-8 space-y-4 animate-fade-up">
      <div className="flex items-center justify-between">
        <button onClick={() => navigate('profile')} className="min-h-[40px] px-2 -ml-2 flex items-center gap-1 text-sm text-slate-600 dark:text-slate-300">
          <ArrowLeft className="w-4 h-4" />
          {t('back')}
        </button>
        <h1 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('meetingAttendance')}</h1>
        <div className="w-10" />
      </div>
      {!isActiveMember ? (
        <EmptyState icon={Lock} title={t('activeRequiredTitle')} description={t('activeRequiredBody')} />
      ) : loading ? (
        <CardSkeleton rows={3} />
      ) : meetings.length === 0 ? (
        <EmptyState icon={Calendar} title={t('noMeetingsYet')} />
      ) : (
        <div className="space-y-3">
          {meetings.map((m) => (
            <div key={m.id} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
              <div className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                {m.date}{m.location ? ` · ${m.location}` : ''}
              </div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {lang === 'bn' ? m.titleBn || m.title : m.title}
              </h3>
              {m.agenda && <p className="text-xs text-slate-600 dark:text-slate-400">{m.agenda}</p>}
              {m.resolutions && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 whitespace-pre-line">
                  {m.resolutions}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ReceiptsPage({ navigate }: { navigate: (r: AppRoute) => void }) {
  const { firebaseUser, orgSettings } = useAuth();
  const { lang, t } = useLanguage();
  const { showToast } = useToast();
  const [receipts, setReceipts] = useState<ReceiptRecord[]>([]);
  const [loading, setLoading] = useState(Boolean(db && firebaseUser?.uid));
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  useEffect(() => {
    if (!db || !firebaseUser?.uid) {
      setLoading(false);
      return;
    }
    return onSnapshot(
      query(collection(db, 'receipts'), where('uid', '==', firebaseUser.uid), limit(100)),
      (snap) => {
        setReceipts(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ReceiptRecord, 'id'>) })));
        setLoading(false);
      },
      () => setLoading(false)
    );
  }, [firebaseUser?.uid]);

  const handleDownload = async (rc: ReceiptRecord) => {
    const key = rc.id || rc.receiptNumber;
    if (downloadingId) return;
    setDownloadingId(key);
    try {
      const res = await downloadReceiptPdf(rc, orgSettings, lang);
      showToast(
        lang === 'bn'
          ? `PDF সংরক্ষিত হয়েছে: ${res.filename}`
          : `PDF saved: ${res.filename}`,
        'success'
      );
    } catch (err) {
      showToast(formatFriendlyError(err, lang, 'Could not download receipt PDF.'), 'error');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="p-4 pb-8 space-y-4 animate-fade-up">
      <div className="flex items-center justify-between">
        <button onClick={() => navigate('installments')} className="min-h-[40px] px-2 -ml-2 flex items-center gap-1 text-sm text-slate-600 dark:text-slate-300">
          <ArrowLeft className="w-4 h-4" />
          {t('back')}
        </button>
        <h1 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('receipts')}</h1>
        <div className="w-12" />
      </div>
      {loading ? (
        <CardSkeleton rows={3} />
      ) : receipts.length === 0 ? (
        <EmptyState icon={Receipt} title={t('noReceiptsYet')} />
      ) : (
        <div className="space-y-3">
          {receipts.map((rc) => {
            const isBusy = downloadingId === (rc.id || rc.receiptNumber);
            return (
              <div key={rc.id} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <div className="text-sm font-bold font-mono-data text-emerald-800 dark:text-emerald-300 truncate">
                    {rc.receiptNumber}
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                    {formatCurrency(rc.totalPaid, orgSettings?.currency || '৳', lang)} · {rc.method.toUpperCase()}
                  </div>
                  <div className="text-[11px] text-slate-500">{formatDate(rc.issuedAt, lang)}</div>
                </div>
                <button
                  onClick={() => void handleDownload(rc)}
                  disabled={Boolean(downloadingId)}
                  className="min-h-[40px] px-3.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 disabled:opacity-65 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
                >
                  <Download className={`w-3.5 h-3.5 ${isBusy ? 'animate-pulse' : ''}`} />
                  {isBusy
                    ? lang === 'bn' ? 'PDF তৈরি হচ্ছে...' : 'Generating PDF...'
                    : t('downloadPdf')}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function NotificationsPage({ navigate }: { navigate: (r: AppRoute) => void }) {
  const { firebaseUser, isActiveMember } = useAuth();
  const { lang, t } = useLanguage();
  const { showToast } = useToast();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(Boolean(db && firebaseUser));

  useEffect(() => {
    if (!db || !firebaseUser?.uid) {
      setItems([]);
      setLoading(false);
      return;
    }
    const firestore = db;
    setLoading(true);
    const load = async () => {
      try {
        const results: NotificationItem[] = [];
        if (isActiveMember) {
          const bSnap = await getDocs(
            query(collection(firestore, 'notifications'), where('targetUid', '==', 'all'), limit(25))
          );
          bSnap.forEach((d) => results.push({ id: d.id, ...(d.data() as Omit<NotificationItem, 'id'>) }));
        }
        const pSnap = await getDocs(
          query(collection(firestore, 'notifications'), where('targetUid', '==', firebaseUser.uid), limit(25))
        );
        pSnap.forEach((d) => results.push({ id: d.id, ...(d.data() as Omit<NotificationItem, 'id'>) }));
        setItems(results);
      } catch {
        setItems([]);
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [firebaseUser?.uid, isActiveMember]);

  if (!firebaseUser) {
    return <MembersOnlyGate navigate={navigate} title={t('notifications')} showBack />;
  }

  const markAllRead = async () => {
    if (!db || !firebaseUser?.uid) return;
    try {
      const firestore = db;
      const batch = writeBatch(firestore);
      items
        .filter((i) => i.id && i.targetUid === firebaseUser.uid && !i.read)
        .forEach((i) => batch.update(doc(firestore, 'notifications', i.id!), { read: true }));
      await batch.commit();
      setItems((prev) => prev.map((i) => (i.targetUid === firebaseUser.uid ? { ...i, read: true } : i)));
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    }
  };

  return (
    <div className="p-4 pb-8 space-y-4 animate-fade-up">
      <div className="flex items-center justify-between gap-2">
        <button onClick={() => navigate('home')} className="min-h-[40px] px-2 -ml-2 flex items-center gap-1 text-sm text-slate-600 dark:text-slate-300">
          <ArrowLeft className="w-4 h-4" />
          {t('back')}
        </button>
        <h1 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('notifications')}</h1>
        {firebaseUser && items.some((i) => !i.read && i.targetUid === firebaseUser.uid) ? (
          <button onClick={() => void markAllRead()} className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1 shrink-0">
            <CheckCheck className="w-4 h-4" />
            {t('markAllRead')}
          </button>
        ) : (
          <div className="w-10" />
        )}
      </div>

      {loading ? (
        <CardSkeleton rows={3} />
      ) : items.length === 0 ? (
        <EmptyState icon={Bell} title={t('noNotificationsYet')} />
      ) : (
        <div className="space-y-2.5">
          {items.map((n) => (
            <button
              key={n.id}
              onClick={() => {
                if (n.linkTab) navigate(n.linkTab as AppRoute);
              }}
              className={`w-full text-left rounded-2xl border p-4 space-y-1 ${
                n.read
                  ? 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800'
                  : 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800'
              }`}
            >
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {lang === 'bn' ? n.titleBn || n.titleEn : n.titleEn}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {lang === 'bn' ? n.bodyBn || n.bodyEn : n.bodyEn}
              </p>
              <div className="text-[11px] text-slate-400">{formatDate(n.createdAt, lang)}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function AboutPage({ navigate }: { navigate: (r: AppRoute) => void }) {
  const { orgSettings } = useAuth();
  const { lang, t } = useLanguage();
  const [committee, setCommittee] = useState<PublicMember[]>([]);

  useEffect(() => {
    if (!db) return;
    return onSnapshot(
      query(collection(db, 'public_members'), where('role', 'in', ['committee', 'manager', 'admin', 'super_admin']), limit(50)),
      (snap) => setCommittee(snap.docs.map((d) => d.data() as PublicMember)),
      () => {}
    );
  }, []);

  return (
    <div className="p-4 pb-8 space-y-5 animate-fade-up">
      <div className="flex items-center justify-between">
        <button onClick={() => navigate('home')} className="min-h-[40px] px-2 -ml-2 flex items-center gap-1 text-sm text-slate-600 dark:text-slate-300">
          <ArrowLeft className="w-4 h-4" />
          {t('back')}
        </button>
        <h1 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('about')}</h1>
        <div className="w-12" />
      </div>

      <div className="rounded-3xl bg-emerald-royal-gradient text-white p-6 text-center space-y-2.5">
        <img
          src={orgSettings?.logoUrl || DEFAULT_LOGO_URL}
          alt={orgSettings?.name || "Brotherhood'S"}
          referrerPolicy="no-referrer"
          className="w-20 h-20 rounded-2xl mx-auto object-cover border-2 border-amber-400/60"
        />
        <h2 className="text-xl font-bold text-amber-200">
          {lang === 'bn' ? orgSettings?.nameBn || orgSettings?.name || "Brotherhood'S" : orgSettings?.name || "Brotherhood'S"}
        </h2>
        {orgSettings?.estYear && (
          <p className="text-xs text-emerald-100">{t('est')} {orgSettings.estYear}</p>
        )}
      </div>

      {(orgSettings?.missionEn || orgSettings?.missionBn) && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{t('mission')}</h3>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
            {lang === 'bn' ? orgSettings.missionBn || orgSettings.missionEn : orgSettings.missionEn || orgSettings.missionBn}
          </p>
        </div>
      )}

      {(orgSettings?.visionEn || orgSettings?.visionBn) && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{t('vision')}</h3>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
            {lang === 'bn' ? orgSettings.visionBn || orgSettings.visionEn : orgSettings.visionEn || orgSettings.visionBn}
          </p>
        </div>
      )}

      <section className="space-y-2.5">
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{t('committee')}</h3>
        {committee.length === 0 ? (
          <EmptyState icon={Info} title={t('noMembersYet')} />
        ) : (
          <div className="space-y-2">
            {committee.map((m) => (
              <div key={m.uid} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 flex items-center gap-3">
                <Avatar src={m.photoUrl} name={m.fullName} size="md" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{m.fullName}</div>
                    {m.role === 'manager' && (
                      <span className="px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/70 border border-amber-400/60 text-amber-800 dark:text-amber-300 text-[9px] font-extrabold uppercase shrink-0">
                        Manager
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-medium text-amber-700 dark:text-amber-300">
                    {lang === 'bn' ? m.designationBn || m.designation || m.role : m.designation || m.role}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {(orgSettings?.address || orgSettings?.phone || orgSettings?.email || orgSettings?.facebookUrl) && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2 text-xs text-slate-600 dark:text-slate-300">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{t('contactInfo')}</h3>
          {(orgSettings.address || orgSettings.addressBn) && (
            <p>{lang === 'bn' ? orgSettings.addressBn || orgSettings.address : orgSettings.address}</p>
          )}
          {orgSettings.phone && (
            <a href={`tel:${orgSettings.phone}`} className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
              <Phone className="w-3.5 h-3.5" />
              {orgSettings.phone}
            </a>
          )}
          {orgSettings.email && <p>{orgSettings.email}</p>}
          {orgSettings.facebookUrl && isValidSafeUrl(orgSettings.facebookUrl) && (
            <a href={orgSettings.facebookUrl} target="_blank" rel="noopener noreferrer" className="block font-semibold text-emerald-700 dark:text-emerald-400 hover:underline">
              Facebook Page
            </a>
          )}
        </div>
      )}

      {(orgSettings?.privacyEn || orgSettings?.privacyBn) && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{t('privacyPolicy')}</h3>
          <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed">
            {lang === 'bn' ? orgSettings.privacyBn || orgSettings.privacyEn : orgSettings.privacyEn || orgSettings.privacyBn}
          </p>
        </div>
      )}

      {/* Direct WhatsApp Admin Support */}
      <WhatsAppHelpButton
        variant="card"
        whatsappNumber={orgSettings?.supportWhatsapp || orgSettings?.phone}
      />

      {/* About Developer Footer Entry */}
      <button
        type="button"
        onClick={() => navigate('developer')}
        className="w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-800 p-4 flex items-center gap-3.5 text-left transition-colors active:scale-[0.99]"
      >
        <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-amber-300/60 dark:border-amber-700/50 text-emerald-800 dark:text-amber-300 flex items-center justify-center shrink-0">
          <Code2 className="w-5 h-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
            {t('aboutDeveloper')}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
            {t('devFooterNote')}
          </div>
        </div>
        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
      </button>
    </div>
  );
}
