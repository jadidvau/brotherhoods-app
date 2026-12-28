import React, { useEffect, useState } from 'react';
import { ArrowLeft, Check, Lock, Plus, Vote, X } from 'lucide-react';
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  limit,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import { EmptyState } from '../components/EmptyState';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { CardSkeleton } from '../components/Skeletons';
import type { AppRoute, PollItem } from '../types';
import { formatDate, toLocalDigits } from '../utils/format';
import { formatFriendlyError } from '../utils/firestoreErrors';

export function PollsPage({
  navigate,
  hasActiveTicker = false,
}: {
  navigate: (r: AppRoute) => void;
  hasActiveTicker?: boolean;
}) {
  const { firebaseUser, profile, isAdmin, isActiveMember } = useAuth();
  const { lang, t } = useLanguage();
  const { showToast } = useToast();

  const [polls, setPolls] = useState<PollItem[]>([]);
  const [loading, setLoading] = useState(Boolean(db && isActiveMember));
  const [myVotes, setMyVotes] = useState<Record<string, string[]>>({});
  const [showCreate, setShowCreate] = useState(false);
  const [confirmCloseId, setConfirmCloseId] = useState<string | null>(null);
  const [closingPoll, setClosingPoll] = useState(false);

  // Create form
  const [questionEn, setQuestionEn] = useState('');
  const [questionBn, setQuestionBn] = useState('');
  const [optionInputs, setOptionInputs] = useState(['', '']);
  const [deadlineAt, setDeadlineAt] = useState('');
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [anonymous, setAnonymous] = useState(false);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!db || !isActiveMember) {
      setLoading(false);
      return;
    }
    const unsub = onSnapshot(
      query(collection(db, 'polls'), orderBy('createdAt', 'desc'), limit(50)),
      (snap) => {
        setPolls(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PollItem, 'id'>) })));
        setLoading(false);
      },
      () => setLoading(false)
    );
    return () => unsub();
  }, [isActiveMember]);

  useEffect(() => {
    if (!db || !firebaseUser?.uid || polls.length === 0) return;
    const firestore = db;
    const unsubs = polls
      .filter((p) => p.id)
      .map((p) =>
        onSnapshot(
          doc(firestore, 'polls', p.id!, 'votes', firebaseUser.uid),
          (snap) => {
            if (snap.exists()) {
              const optionIds = (snap.data()?.optionIds as string[]) || [];
              setMyVotes((prev) => ({ ...prev, [p.id!]: optionIds }));
            }
          },
          () => {}
        )
      );
    return () => unsubs.forEach((u) => u());
  }, [firebaseUser?.uid, polls.length]);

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

  const castVote = async (poll: PollItem, optionId: string) => {
    if (!db || !firebaseUser?.uid || !poll.id || poll.status !== 'active') return;
    const firestore = db;
    if (poll.deadlineAt && new Date(poll.deadlineAt).getTime() < Date.now()) {
      showToast('This poll deadline has passed.', 'error');
      return;
    }

    try {
      await runTransaction(firestore, async (tx) => {
        const pollRef = doc(firestore, 'polls', poll.id!);
        const voteRef = doc(firestore, 'polls', poll.id!, 'votes', firebaseUser.uid);
        const pollSnap = await tx.get(pollRef);
        const voteSnap = await tx.get(voteRef);
        if (!pollSnap.exists()) throw new Error('Poll not found');

        const data = pollSnap.data() as PollItem;
        const prevSelected: string[] = voteSnap.exists() ? (voteSnap.data()?.optionIds as string[]) || [] : [];

        let nextSelected: string[];
        if (data.allowMultiple) {
          nextSelected = prevSelected.includes(optionId)
            ? prevSelected.filter((id) => id !== optionId)
            : [...prevSelected, optionId];
        } else {
          nextSelected = prevSelected.includes(optionId) ? prevSelected : [optionId];
        }

        const updatedOptions = data.options.map((opt) => {
          const had = prevSelected.includes(opt.id);
          const has = nextSelected.includes(opt.id);
          const delta = had === has ? 0 : has ? 1 : -1;
          return { ...opt, votes: Math.max(0, Number(opt.votes || 0) + delta) };
        });

        const totalVotes = updatedOptions.reduce((sum, o) => sum + Number(o.votes || 0), 0);

        tx.update(pollRef, {
          options: updatedOptions,
          totalVotes,
          updatedAt: serverTimestamp(),
        });
        tx.set(voteRef, {
          uid: firebaseUser.uid,
          optionIds: nextSelected,
          voterName: data.anonymous ? 'Anonymous' : profile?.fullName || 'Member',
          votedAt: serverTimestamp(),
        });
      });
      showToast(t('voted'), 'success');
    } catch (err) {
      showToast(formatFriendlyError(err, lang, 'Vote failed.'), 'error');
    }
  };

  const handleCreatePoll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !firebaseUser?.uid) return;
    const validOptions = optionInputs.map((s) => s.trim()).filter(Boolean);
    if (validOptions.length < 2) {
      showToast('Add at least 2 options.', 'error');
      return;
    }
    setCreating(true);
    try {
      await addDoc(collection(db, 'polls'), {
        questionEn: questionEn.trim(),
        questionBn: questionBn.trim() || questionEn.trim(),
        options: validOptions.map((txt, idx) => ({
          id: `opt_${idx + 1}`,
          textEn: txt,
          textBn: txt,
          votes: 0,
        })),
        allowMultiple,
        anonymous,
        status: 'active',
        deadlineAt: deadlineAt || null,
        totalVotes: 0,
        createdBy: firebaseUser.uid,
        createdByName: profile?.fullName || 'Admin',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      showToast('Poll published.', 'success');
      setShowCreate(false);
      setQuestionEn('');
      setQuestionBn('');
      setOptionInputs(['', '']);
      setDeadlineAt('');
    } catch (err) {
      showToast(formatFriendlyError(err, lang, 'Could not create poll.'), 'error');
    } finally {
      setCreating(false);
    }
  };

  const closePoll = async (pollId: string) => {
    if (!db) return;
    setClosingPoll(true);
    try {
      await updateDoc(doc(db, 'polls', pollId), {
        status: 'closed',
        updatedAt: serverTimestamp(),
      });
      showToast(lang === 'bn' ? 'ভোট বন্ধ করা হয়েছে।' : 'Poll closed.', 'info');
      setConfirmCloseId(null);
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setClosingPoll(false);
    }
  };

  const fabBottomClass = hasActiveTicker
    ? 'bottom-[calc(7.5rem+max(env(safe-area-inset-bottom),0.5rem))]'
    : 'bottom-[calc(5.25rem+max(env(safe-area-inset-bottom),0.5rem))]';

  return (
    <div className="pb-8 animate-fade-up">
      <div className="sticky-safe-header bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800/70 px-4 pb-3 flex items-center justify-between gap-2">
        <button
          onClick={() => navigate('home')}
          className="min-h-[40px] px-2 -ml-2 rounded-xl flex items-center gap-1 text-sm font-medium text-slate-600 dark:text-slate-300"
        >
          <ArrowLeft className="w-4 h-4" />
          {t('back')}
        </button>
        <h1 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('pollsTitle')}</h1>
        <div className="w-12" />
      </div>
      <div className="p-4 space-y-5">

      {loading ? (
        <CardSkeleton rows={3} />
      ) : polls.length === 0 ? (
        <EmptyState icon={Vote} title={t('noPollsYet')} />
      ) : (
        <div className="space-y-4">
          {polls.map((poll) => {
            const total = poll.options.reduce((s, o) => s + Number(o.votes || 0), 0);
            const votedIds = poll.id ? myVotes[poll.id] || [] : [];
            const isClosed = poll.status === 'closed' || Boolean(poll.deadlineAt && new Date(poll.deadlineAt).getTime() < Date.now());

            return (
              <div
                key={poll.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
                      {lang === 'bn' ? poll.questionBn || poll.questionEn : poll.questionEn}
                    </h3>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {toLocalDigits(total, lang)} {t('votes')}
                      {poll.anonymous ? ` · ${t('anonymousPoll')}` : ''}
                      {poll.allowMultiple ? ` · ${t('multiChoice')}` : ''}
                      {poll.deadlineAt ? ` · ${t('deadline')}: ${formatDate(poll.deadlineAt, lang)}` : ''}
                      {isClosed ? ` · ${t('closed')}` : ''}
                    </div>
                  </div>
                  {isAdmin && poll.status === 'active' && poll.id && (
                    <button
                      onClick={() => setConfirmCloseId(poll.id!)}
                      className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 shrink-0"
                    >
                      {t('closePoll')}
                    </button>
                  )}
                </div>

                <div className="space-y-2">
                  {poll.options.map((opt) => {
                    const pct = total > 0 ? Math.round((Number(opt.votes || 0) / total) * 100) : 0;
                    const selected = votedIds.includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        disabled={isClosed}
                        onClick={() => void castVote(poll, opt.id)}
                        className={`w-full relative overflow-hidden rounded-xl border text-left p-3 transition-all ${
                          selected
                            ? 'border-emerald-700 dark:border-emerald-500'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        <div
                          className="absolute inset-y-0 left-0 bg-emerald-100/80 dark:bg-emerald-900/40 transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                        <div className="relative flex items-center justify-between gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                          <span className="flex items-center gap-1.5 min-w-0">
                            {selected && <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />}
                            <span className="truncate">{lang === 'bn' ? opt.textBn || opt.textEn : opt.textEn}</span>
                          </span>
                          <span className="tabular-nums shrink-0 text-slate-600 dark:text-slate-300">
                            {toLocalDigits(pct, lang)}% ({toLocalDigits(opt.votes || 0, lang)})
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm">
          <form
            onSubmit={handleCreatePoll}
            className="w-full max-w-[460px] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 space-y-3 animate-sheet-up max-h-[90dvh] overflow-y-auto pb-safe"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('createPoll')}</h2>
              <button type="button" onClick={() => setShowCreate(false)} className="p-2 rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input required value={questionEn} onChange={(e) => setQuestionEn(e.target.value)} placeholder={t('questionEn')} className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input value={questionBn} onChange={(e) => setQuestionBn(e.target.value)} placeholder={t('questionBn')} className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <div className="space-y-2">
              {optionInputs.map((val, idx) => (
                <input
                  key={idx}
                  value={val}
                  onChange={(e) =>
                    setOptionInputs((prev) => prev.map((x, i) => (i === idx ? e.target.value : x)))
                  }
                  placeholder={`Option ${idx + 1}`}
                  className="w-full min-h-[42px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
                />
              ))}
              {optionInputs.length < 8 && (
                <button
                  type="button"
                  onClick={() => setOptionInputs((prev) => [...prev, ''])}
                  className="text-xs font-semibold text-emerald-700 dark:text-emerald-400"
                >
                  + Add option
                </button>
              )}
            </div>
            <input type="date" value={deadlineAt} onChange={(e) => setDeadlineAt(e.target.value)} className="w-full min-h-[42px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <div className="flex items-center gap-4 text-xs text-slate-700 dark:text-slate-300">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={allowMultiple} onChange={(e) => setAllowMultiple(e.target.checked)} />
                {t('multiChoice')}
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} />
                {t('anonymousPoll')}
              </label>
            </div>
            <button type="submit" disabled={creating} className="w-full min-h-[46px] rounded-2xl bg-emerald-800 text-white text-sm font-semibold">
              {creating ? t('loading') : t('submit')}
            </button>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmCloseId)}
        title={t('closePoll')}
        message={
          lang === 'bn'
            ? 'আপনি কি নিশ্চিত যে এই ভোটটি বন্ধ করতে চান? এরপর কেউ আর ভোট দিতে পারবে না।'
            : 'Are you sure you want to close this poll? Members will no longer be able to vote.'
        }
        confirmLabel={t('closePoll')}
        loading={closingPoll}
        onCancel={() => setConfirmCloseId(null)}
        onConfirm={() => {
          if (confirmCloseId) void closePoll(confirmCloseId);
        }}
      />
      </div>

      {isAdmin && (
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          aria-label={t('createPoll')}
          title={t('createPoll')}
          className={`fixed right-[max(1rem,calc(50%-240px+1rem))] ${fabBottomClass} z-30 w-13 h-13 rounded-2xl bg-emerald-800 hover:bg-emerald-900 active:scale-95 text-white border border-amber-300/50 shadow-lg shadow-emerald-950/35 flex items-center justify-center transition-all`}
        >
          <Plus className="w-6 h-6" strokeWidth={2.5} />
        </button>
      )}
    </div>
  );
}
