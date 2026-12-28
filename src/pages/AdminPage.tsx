import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  DownloadCloud,
  Lock,
  Plus,
  Settings,
  Shield,
  Users,
  X,
} from 'lucide-react';
import {
  addDoc,
  collection,
  doc,
  getCountFromServer,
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
import { APP_VERSION_CODE, APP_VERSION_NAME } from '../config/appVersion';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import { EmptyState } from '../components/EmptyState';
import {
  approveMemberAndJoinGroup,
  approvePaymentWithReceipt,
  recordCashInstallment,
} from '../services/adminActions';
import { safeFileName, uploadFileToStorage } from '../services/storageService';
import type {
  AppRoute,
  PaymentMethodsSettings,
  PaymentSubmission,
  UserProfile,
  UserRole,
} from '../types';
import { formatCurrency, getMonthName, isValidSafeUrl, toLocalDigits } from '../utils/format';

type AdminTab = 'overview' | 'members' | 'payments' | 'settings' | 'content' | 'release';

export function AdminPage({ navigate }: { navigate: (r: AppRoute) => void }) {
  const { firebaseUser, isAdmin, orgSettings, paymentSettings, refreshSettings } = useAuth();
  const { lang, t } = useLanguage();
  const { showToast } = useToast();

  const [tab, setTab] = useState<AdminTab>('overview');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [payments, setPayments] = useState<PaymentSubmission[]>([]);
  const [activePollsCount, setActivePollsCount] = useState(0);
  const [netBalance, setNetBalance] = useState(0);

  // Member approval dialog
  const [approvingUser, setApprovingUser] = useState<UserProfile | null>(null);
  const [designation, setDesignation] = useState('General Member');
  const [designationBn, setDesignationBn] = useState('সাধারণ সদস্য');
  const [assignRole, setAssignRole] = useState<UserRole>('member');

  // Cash entry dialog
  const [cashUser, setCashUser] = useState<UserProfile | null>(null);
  const [cashMonth, setCashMonth] = useState(new Date().getMonth() + 1);
  const [cashYear, setCashYear] = useState(new Date().getFullYear());

  // Payment rejection dialog
  const [rejectingPayment, setRejectingPayment] = useState<PaymentSubmission | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');

  // Org settings state
  const [orgName, setOrgName] = useState(orgSettings?.name || "Brotherhood'S");
  const [orgNameBn, setOrgNameBn] = useState(orgSettings?.nameBn || "Brotherhood'S");
  const [motto, setMotto] = useState(orgSettings?.motto || '');
  const [estYear, setEstYear] = useState(orgSettings?.estYear || '');
  const [monthlyFee, setMonthlyFee] = useState(String(orgSettings?.monthlyFee ?? 0));
  const [phone, setPhone] = useState(orgSettings?.phone || '');
  const [email, setEmail] = useState(orgSettings?.email || '');
  const [address, setAddress] = useState(orgSettings?.address || '');
  const [facebookUrl, setFacebookUrl] = useState(orgSettings?.facebookUrl || '');
  const [missionEn, setMissionEn] = useState(orgSettings?.missionEn || '');
  const [visionEn, setVisionEn] = useState(orgSettings?.visionEn || '');
  const [privacyEn, setPrivacyEn] = useState(orgSettings?.privacyEn || '');
  const [ledgerVisible, setLedgerVisible] = useState(orgSettings?.ledgerVisibleToMembers !== false);
  const [logoFile, setLogoFile] = useState<File | null>(null);

  // Payment gateways state
  const [gw, setGw] = useState<PaymentMethodsSettings>({
    bkash: paymentSettings?.bkash ?? { enabled: false, accountNumber: '', accountType: 'Personal', chargePercent: 0, instructionsEn: '', instructionsBn: '' },
    nagad: paymentSettings?.nagad ?? { enabled: false, accountNumber: '', accountType: 'Personal', chargePercent: 0, instructionsEn: '', instructionsBn: '' },
    rocket: paymentSettings?.rocket ?? { enabled: false, accountNumber: '', accountType: 'Personal', chargePercent: 0, instructionsEn: '', instructionsBn: '' },
    bank: paymentSettings?.bank ?? { enabled: false, bankName: '', branch: '', accountName: '', accountNumber: '', routingNumber: '', chargeFlat: 0, instructionsEn: '', instructionsBn: '' },
    cash: paymentSettings?.cash ?? { enabled: true, instructionsEn: 'Hand over to treasurer.', instructionsBn: 'কোষাধ্যক্ষের নিকট নগদ প্রদান করুন।' },
  });

  // Content creators
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeTitleBn, setNoticeTitleBn] = useState('');
  const [noticeBody, setNoticeBody] = useState('');
  const [noticeCat, setNoticeCat] = useState<'urgent' | 'meeting' | 'event' | 'general'>('general');

  const [eventTitle, setEventTitle] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [eventLocation, setEventLocation] = useState('');

  const [galleryTitle, setGalleryTitle] = useState('');
  const [galleryCategory, setGalleryCategory] = useState('Events');
  const [galleryFile, setGalleryFile] = useState<File | null>(null);

  const [dirName, setDirName] = useState('');
  const [dirRole, setDirRole] = useState('');
  const [dirPhone, setDirPhone] = useState('');

  // Release manager
  const [relVersionName, setRelVersionName] = useState(APP_VERSION_NAME);
  const [relVersionCode, setRelVersionCode] = useState(String(APP_VERSION_CODE + 1));
  const [relApkUrl, setRelApkUrl] = useState('');
  const [relNotesEn, setRelNotesEn] = useState('');
  const [relNotesBn, setRelNotesBn] = useState('');
  const [relForce, setRelForce] = useState(false);

  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!db || !isAdmin) return;
    const unsubUsers = onSnapshot(query(collection(db, 'users'), limit(200)), (s) => {
      setUsers(s.docs.map((d) => d.data() as UserProfile));
    }, () => {});
    const unsubPay = onSnapshot(query(collection(db, 'payments'), orderBy('createdAt', 'desc'), limit(100)), (s) => {
      setPayments(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PaymentSubmission, 'id'>) })));
    }, () => {});
    const unsubLedger = onSnapshot(query(collection(db, 'ledger_entries'), limit(300)), (s) => {
      let inc = 0;
      let exp = 0;
      s.forEach((d) => {
        const data = d.data() as { type: string; amount: number };
        if (data.type === 'income') inc += Number(data.amount || 0);
        else exp += Number(data.amount || 0);
      });
      setNetBalance(inc - exp);
    }, () => {});

    void (async () => {
      try {
        const cnt = await getCountFromServer(query(collection(db, 'polls'), where('status', '==', 'active')));
        setActivePollsCount(cnt.data().count);
      } catch {
        setActivePollsCount(0);
      }
    })();

    return () => {
      unsubUsers();
      unsubPay();
      unsubLedger();
    };
  }, [isAdmin]);

  useEffect(() => {
    if (!orgSettings) return;
    setOrgName(orgSettings.name || "Brotherhood'S");
    setOrgNameBn(orgSettings.nameBn || orgSettings.name || "Brotherhood'S");
    setMotto(orgSettings.motto || '');
    setEstYear(orgSettings.estYear || '');
    setMonthlyFee(String(orgSettings.monthlyFee ?? 0));
    setPhone(orgSettings.phone || '');
    setEmail(orgSettings.email || '');
    setAddress(orgSettings.address || '');
    setFacebookUrl(orgSettings.facebookUrl || '');
    setMissionEn(orgSettings.missionEn || '');
    setVisionEn(orgSettings.visionEn || '');
    setPrivacyEn(orgSettings.privacyEn || '');
    setLedgerVisible(orgSettings.ledgerVisibleToMembers !== false);
  }, [orgSettings]);

  useEffect(() => {
    if (!paymentSettings) return;
    setGw(paymentSettings);
  }, [paymentSettings]);

  if (!firebaseUser || !isAdmin) {
    return (
      <div className="p-5 pt-10">
        <EmptyState icon={Lock} title="Admin access required" actionLabel={t('back')} onAction={() => navigate('home')} />
      </div>
    );
  }

  const pendingUsers = users.filter((u) => u.status === 'pending');
  const activeUsers = users.filter((u) => u.status === 'active');
  const pendingPayments = payments.filter((p) => p.status === 'pending');

  const handleApproveMember = async () => {
    if (!approvingUser) return;
    setSaving(true);
    try {
      const assignedId = await approveMemberAndJoinGroup({
        targetUser: approvingUser,
        role: assignRole,
        designation,
        designationBn,
        adminUid: firebaseUser.uid,
      });
      showToast(`Approved ${approvingUser.fullName} (${assignedId}) & added to Official Group.`, 'success');
      setApprovingUser(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Approval failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRejectUser = async (uid: string) => {
    if (!db) return;
    await updateDoc(doc(db, 'users', uid), { status: 'rejected', updatedAt: serverTimestamp() });
    await updateDoc(doc(db, 'public_members', uid), { status: 'rejected', updatedAt: serverTimestamp() });
    showToast('Application rejected.', 'info');
  };

  const handleToggleMemberActive = async (u: UserProfile) => {
    if (!db) return;
    const next = u.status === 'active' ? 'inactive' : 'active';
    await updateDoc(doc(db, 'users', u.uid), { status: next, updatedAt: serverTimestamp() });
    await updateDoc(doc(db, 'public_members', u.uid), { status: next, updatedAt: serverTimestamp() });
  };

  const handleApprovePayment = async (p: PaymentSubmission) => {
    setSaving(true);
    try {
      const rc = await approvePaymentWithReceipt({ payment: p, adminUid: firebaseUser.uid });
      showToast(`Verified! Receipt ${rc} issued.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Approval failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRejectPayment = async () => {
    if (!db || !rejectingPayment?.id || !rejectionReason.trim()) return;
    await updateDoc(doc(db, 'payments', rejectingPayment.id), {
      status: 'rejected',
      rejectionReason: rejectionReason.trim(),
      reviewedBy: firebaseUser.uid,
      reviewedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    setRejectingPayment(null);
    setRejectionReason('');
    showToast('Payment rejected.', 'info');
  };

  const handleRecordCash = async () => {
    if (!cashUser || !orgSettings?.monthlyFee) {
      showToast('Set monthly installment fee first in Settings.', 'error');
      return;
    }
    setSaving(true);
    try {
      const rc = await recordCashInstallment({
        member: cashUser,
        year: cashYear,
        months: [cashMonth],
        ratePerMonth: orgSettings.monthlyFee,
        adminUid: firebaseUser.uid,
      });
      showToast(`Cash entry recorded (${rc}).`, 'success');
      setCashUser(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Cash entry failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const saveOrgSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db) return;
    setSaving(true);
    try {
      let logoUrl = orgSettings?.logoUrl || '';
      if (logoFile) {
        try {
          logoUrl = await uploadFileToStorage(`organization/${safeFileName(logoFile.name)}`, logoFile);
        } catch {
          // non-fatal
        }
      }
      await setDoc(
        doc(db, 'settings', 'organization'),
        {
          name: orgName.trim() || "Brotherhood'S",
          nameBn: orgNameBn.trim() || orgName.trim(),
          motto: motto.trim(),
          estYear: estYear.trim(),
          monthlyFee: Number(monthlyFee) || 0,
          currency: '৳',
          logoUrl,
          phone: phone.trim(),
          email: email.trim(),
          address: address.trim(),
          facebookUrl: facebookUrl.trim(),
          missionEn: missionEn.trim(),
          visionEn: visionEn.trim(),
          privacyEn: privacyEn.trim(),
          ledgerVisibleToMembers: ledgerVisible,
          updatedAt: serverTimestamp(),
          updatedBy: firebaseUser.uid,
        },
        { merge: true }
      );
      await refreshSettings();
      showToast('Organization settings saved.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Save failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const savePaymentSettings = async () => {
    if (!db) return;
    setSaving(true);
    try {
      await setDoc(doc(db, 'settings', 'payment_methods'), {
        ...gw,
        updatedAt: serverTimestamp(),
        updatedBy: firebaseUser.uid,
      });
      await refreshSettings();
      showToast('Payment gateways updated.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Save failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const publishNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db) return;
    await addDoc(collection(db, 'notices'), {
      title: noticeTitle.trim(),
      titleBn: noticeTitleBn.trim() || noticeTitle.trim(),
      body: noticeBody.trim(),
      bodyBn: noticeBody.trim(),
      category: noticeCat,
      createdBy: firebaseUser.uid,
      createdByName: 'Admin',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await addDoc(collection(db, 'notifications'), {
      targetUid: 'all',
      titleEn: noticeTitle.trim(),
      titleBn: noticeTitleBn.trim() || noticeTitle.trim(),
      bodyEn: noticeBody.trim().slice(0, 140),
      bodyBn: noticeBody.trim().slice(0, 140),
      category: 'notice',
      linkTab: 'notices',
      read: false,
      createdAt: serverTimestamp(),
    });
    setNoticeTitle('');
    setNoticeTitleBn('');
    setNoticeBody('');
    showToast('Notice published.', 'success');
  };

  const publishEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db) return;
    await addDoc(collection(db, 'events'), {
      title: eventTitle.trim(),
      titleBn: eventTitle.trim(),
      date: eventDate,
      location: eventLocation.trim(),
      status: 'upcoming',
      rsvpCount: 0,
      createdBy: firebaseUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    setEventTitle('');
    setEventDate('');
    setEventLocation('');
    showToast('Event added.', 'success');
  };

  const uploadGalleryPhoto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !galleryFile) return;
    const url = await uploadFileToStorage(`gallery/${safeFileName(galleryFile.name)}`, galleryFile);
    await addDoc(collection(db, 'gallery'), {
      title: galleryTitle.trim(),
      titleBn: galleryTitle.trim(),
      category: galleryCategory.trim() || 'Events',
      imageUrl: url,
      uploadedBy: firebaseUser.uid,
      createdAt: serverTimestamp(),
    });
    setGalleryTitle('');
    setGalleryFile(null);
    showToast('Photo uploaded to gallery.', 'success');
  };

  const addDirectoryContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db) return;
    await addDoc(collection(db, 'directory'), {
      name: dirName.trim(),
      role: dirRole.trim(),
      phone: dirPhone.trim(),
      category: 'General',
      updatedBy: firebaseUser.uid,
      createdAt: serverTimestamp(),
    });
    setDirName('');
    setDirRole('');
    setDirPhone('');
    showToast('Contact saved.', 'success');
  };

  const publishRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db) return;
    await setDoc(doc(db, 'app_config', 'latest_release'), {
      versionName: relVersionName.trim(),
      versionCode: Number(relVersionCode),
      releaseChannel: 'stable',
      apkDownloadUrl: relApkUrl.trim(),
      releaseNotesEn: relNotesEn.trim(),
      releaseNotesBn: relNotesBn.trim() || relNotesEn.trim(),
      forceUpdate: relForce,
      releasedAt: serverTimestamp(),
      updatedBy: firebaseUser.uid,
    });
    showToast(`Release v${relVersionName} published!`, 'success');
  };

  const tabs: { id: AdminTab; label: string }[] = [
    { id: 'overview', label: 'KPI' },
    { id: 'members', label: `${t('members')} (${pendingUsers.length})` },
    { id: 'payments', label: `TrxID (${pendingPayments.length})` },
    { id: 'settings', label: t('orgSettings') },
    { id: 'content', label: 'Content' },
    { id: 'release', label: 'APK' },
  ];

  return (
    <div className="p-4 pb-10 space-y-5 animate-fade-up">
      <div className="flex items-center justify-between">
        <button onClick={() => navigate('home')} className="min-h-[40px] px-2 -ml-2 flex items-center gap-1 text-sm text-slate-600 dark:text-slate-300">
          <ArrowLeft className="w-4 h-4" />
          {t('back')}
        </button>
        <h1 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
          <Shield className="w-4 h-4 text-amber-500" />
          {t('adminPanel')}
        </h1>
        <div className="w-10" />
      </div>

      {/* Scrollable Tabs */}
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {tabs.map((tb) => (
          <button
            key={tb.id}
            onClick={() => setTab(tb.id)}
            className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              tab === tb.id
                ? 'bg-emerald-800 text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            {tb.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="grid grid-cols-2 gap-3">
          {[
            { label: t('activeMembers'), value: toLocalDigits(activeUsers.length, lang) },
            { label: t('pendingApplicants'), value: toLocalDigits(pendingUsers.length, lang) },
            { label: t('pendingPayments'), value: toLocalDigits(pendingPayments.length, lang) },
            { label: t('activePolls'), value: toLocalDigits(activePollsCount, lang) },
          ].map((kpi) => (
            <div key={kpi.label} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">{kpi.label}</div>
              <div className="text-2xl font-bold text-emerald-900 dark:text-emerald-300 tabular-nums mt-1">{kpi.value}</div>
            </div>
          ))}
          <div className="col-span-2 rounded-2xl bg-emerald-royal-gradient text-white p-5">
            <div className="text-xs text-emerald-100/80">{t('netFundBalance')}</div>
            <div className="text-2xl font-bold tabular-nums mt-1">
              {formatCurrency(netBalance, orgSettings?.currency || '৳', lang)}
            </div>
          </div>
        </div>
      )}

      {tab === 'members' && (
        <div className="space-y-5">
          <section className="space-y-2.5">
            <h2 className="text-xs font-bold text-amber-700 dark:text-amber-300">{t('pendingApplicants')}</h2>
            {pendingUsers.length === 0 ? (
              <EmptyState icon={Users} title={t('noPendingApplicants')} />
            ) : (
              pendingUsers.map((u) => (
                <div key={u.uid} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
                  <div>
                    <div className="text-sm font-bold">{u.fullName}</div>
                    <div className="text-xs text-slate-500">{u.mobile} · {u.bloodGroup} · {u.presentAddress}</div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => {
                        setApprovingUser(u);
                        setDesignation('General Member');
                        setDesignationBn('সাধারণ সদস্য');
                        setAssignRole('member');
                      }}
                      className="flex-1 min-h-[40px] rounded-xl bg-emerald-800 text-white text-xs font-semibold"
                    >
                      {t('approveAndJoinGroup')}
                    </button>
                    <button onClick={() => void handleRejectUser(u.uid)} className="min-h-[40px] px-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-xs font-semibold">
                      {t('reject')}
                    </button>
                  </div>
                </div>
              ))
            )}
          </section>

          <section className="space-y-2.5">
            <h2 className="text-xs font-bold text-slate-700 dark:text-slate-300">{t('activeMembers')}</h2>
            {activeUsers.map((u) => (
              <div key={u.uid} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-bold truncate">{u.fullName}</div>
                  <div className="text-[11px] text-slate-500 font-mono-data">{u.memberId || '—'} · {u.designation || u.role}</div>
                </div>
                <div className="flex gap-1.5 shrink-0">
                  <button onClick={() => setCashUser(u)} className="min-h-[34px] px-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[11px] font-semibold">
                    Cash
                  </button>
                  <button onClick={() => void handleToggleMemberActive(u)} className="min-h-[34px] px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold">
                    {u.status === 'active' ? 'Pause' : 'Enable'}
                  </button>
                </div>
              </div>
            ))}
          </section>
        </div>
      )}

      {tab === 'payments' && (
        <div className="space-y-3">
          {pendingPayments.length === 0 ? (
            <EmptyState icon={CreditCard} title={t('noPendingPayments')} />
          ) : (
            pendingPayments.map((p) => (
              <div key={p.id} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
                <div className="flex justify-between">
                  <span className="text-sm font-bold">{p.memberName || 'Member'} ({p.memberId || '—'})</span>
                  <span className="text-sm font-bold text-emerald-700 tabular-nums">
                    {formatCurrency(p.totalPayable, orgSettings?.currency || '৳', lang)}
                  </span>
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-300 font-mono-data">
                  {p.method.toUpperCase()} · TrxID: {p.trxId || 'N/A'} {p.senderNumber ? `· From: ${p.senderNumber}` : ''}
                </div>
                <div className="text-xs text-slate-500">
                  {p.months.map((m) => getMonthName(m, lang, true)).join(', ')} {p.year}
                </div>
                {p.screenshotUrl && isValidSafeUrl(p.screenshotUrl) && (
                  <a href={p.screenshotUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-emerald-700 underline inline-block">
                    View Screenshot
                  </a>
                )}
                <div className="flex gap-2">
                  <button disabled={saving} onClick={() => void handleApprovePayment(p)} className="flex-1 min-h-[40px] rounded-xl bg-emerald-800 text-white text-xs font-semibold flex items-center justify-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {t('approve')}
                  </button>
                  <button onClick={() => { setRejectingPayment(p); setRejectionReason(''); }} className="min-h-[40px] px-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-xs font-semibold">
                    {t('reject')}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'settings' && (
        <div className="space-y-6">
          <form onSubmit={saveOrgSettings} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <h2 className="text-sm font-bold flex items-center gap-2"><Settings className="w-4 h-4 text-emerald-700" />{t('orgSettings')}</h2>
            <input value={orgName} onChange={(e) => setOrgName(e.target.value)} placeholder="Org Name (EN)" className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input value={orgNameBn} onChange={(e) => setOrgNameBn(e.target.value)} placeholder="Org Name (BN)" className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input value={motto} onChange={(e) => setMotto(e.target.value)} placeholder="Motto / Tagline" className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <div className="grid grid-cols-2 gap-2">
              <input value={estYear} onChange={(e) => setEstYear(e.target.value)} placeholder="Est. Year" className="min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
              <input type="number" min="0" value={monthlyFee} onChange={(e) => setMonthlyFee(e.target.value)} placeholder="Monthly Fee" className="min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            </div>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Official Phone" className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Official Email" className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Address" className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input value={facebookUrl} onChange={(e) => setFacebookUrl(e.target.value)} placeholder="Facebook URL" className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <textarea value={missionEn} onChange={(e) => setMissionEn(e.target.value)} placeholder="Mission" rows={2} className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <textarea value={visionEn} onChange={(e) => setVisionEn(e.target.value)} placeholder="Vision" rows={2} className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <textarea value={privacyEn} onChange={(e) => setPrivacyEn(e.target.value)} placeholder="Privacy Policy" rows={2} className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={ledgerVisible} onChange={(e) => setLedgerVisible(e.target.checked)} />
              Show Fund Ledger to verified members
            </label>
            <input type="file" accept="image/*" onChange={(e) => setLogoFile(e.target.files?.[0] ?? null)} className="text-xs" />
            <button type="submit" disabled={saving} className="w-full min-h-[44px] rounded-xl bg-emerald-800 text-white text-sm font-semibold">{t('save')}</button>
          </form>

          {/* Payment Gateways */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-4">
            <h2 className="text-sm font-bold flex items-center gap-2"><CreditCard className="w-4 h-4 text-emerald-700" />{t('paymentSettings')}</h2>
            {(['bkash', 'nagad', 'rocket'] as const).map((k) => (
              <div key={k} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase">{k}</span>
                  <label className="flex items-center gap-1.5 text-xs">
                    <input type="checkbox" checked={gw[k].enabled} onChange={(e) => setGw({ ...gw, [k]: { ...gw[k], enabled: e.target.checked } })} />
                    Enabled
                  </label>
                </div>
                <input value={gw[k].accountNumber} onChange={(e) => setGw({ ...gw, [k]: { ...gw[k], accountNumber: e.target.value } })} placeholder="Account Number" className="w-full min-h-[38px] px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono-data" />
                <div className="grid grid-cols-2 gap-2">
                  <select value={gw[k].accountType} onChange={(e) => setGw({ ...gw, [k]: { ...gw[k], accountType: e.target.value as 'Personal' | 'Agent' | 'Merchant' } })} className="min-h-[38px] px-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs">
                    <option value="Personal">Personal</option>
                    <option value="Agent">Agent</option>
                    <option value="Merchant">Merchant</option>
                  </select>
                  <input type="number" step="0.1" value={gw[k].chargePercent} onChange={(e) => setGw({ ...gw, [k]: { ...gw[k], chargePercent: Number(e.target.value) } })} placeholder="Charge %" className="min-h-[38px] px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs" />
                </div>
                <input value={gw[k].instructionsEn} onChange={(e) => setGw({ ...gw, [k]: { ...gw[k], instructionsEn: e.target.value } })} placeholder="Instructions (EN)" className="w-full min-h-[38px] px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs" />
              </div>
            ))}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase">Bank Transfer</span>
                <label className="flex items-center gap-1.5 text-xs">
                  <input type="checkbox" checked={gw.bank.enabled} onChange={(e) => setGw({ ...gw, bank: { ...gw.bank, enabled: e.target.checked } })} />
                  Enabled
                </label>
              </div>
              <input value={gw.bank.bankName} onChange={(e) => setGw({ ...gw, bank: { ...gw.bank, bankName: e.target.value } })} placeholder="Bank Name" className="w-full min-h-[38px] px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs" />
              <input value={gw.bank.branch} onChange={(e) => setGw({ ...gw, bank: { ...gw.bank, branch: e.target.value } })} placeholder="Branch" className="w-full min-h-[38px] px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs" />
              <input value={gw.bank.accountName} onChange={(e) => setGw({ ...gw, bank: { ...gw.bank, accountName: e.target.value } })} placeholder="Account Name" className="w-full min-h-[38px] px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs" />
              <input value={gw.bank.accountNumber} onChange={(e) => setGw({ ...gw, bank: { ...gw.bank, accountNumber: e.target.value } })} placeholder="Account Number" className="w-full min-h-[38px] px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono-data" />
              <input value={gw.bank.routingNumber} onChange={(e) => setGw({ ...gw, bank: { ...gw.bank, routingNumber: e.target.value } })} placeholder="Routing No" className="w-full min-h-[38px] px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono-data" />
            </div>
            <button onClick={() => void savePaymentSettings()} disabled={saving} className="w-full min-h-[44px] rounded-xl bg-emerald-800 text-white text-sm font-semibold">
              {t('save')}
            </button>
          </div>
        </div>
      )}

      {tab === 'content' && (
        <div className="space-y-4">
          <form onSubmit={publishNotice} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
            <h3 className="text-sm font-bold flex items-center gap-1.5"><Plus className="w-4 h-4" />Post Notice</h3>
            <input required value={noticeTitle} onChange={(e) => setNoticeTitle(e.target.value)} placeholder="Title (EN)" className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input value={noticeTitleBn} onChange={(e) => setNoticeTitleBn(e.target.value)} placeholder="Title (BN)" className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <select value={noticeCat} onChange={(e) => setNoticeCat(e.target.value as 'urgent' | 'meeting' | 'event' | 'general')} className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm">
              <option value="general">General</option>
              <option value="urgent">Urgent</option>
              <option value="meeting">Meeting</option>
              <option value="event">Event</option>
            </select>
            <textarea required value={noticeBody} onChange={(e) => setNoticeBody(e.target.value)} placeholder="Notice details..." rows={3} className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <button type="submit" className="w-full min-h-[42px] rounded-xl bg-emerald-800 text-white text-xs font-semibold">Publish Notice</button>
          </form>

          <form onSubmit={publishEvent} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
            <h3 className="text-sm font-bold">Add Event</h3>
            <input required value={eventTitle} onChange={(e) => setEventTitle(e.target.value)} placeholder="Event Title" className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input required type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input value={eventLocation} onChange={(e) => setEventLocation(e.target.value)} placeholder="Location" className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <button type="submit" className="w-full min-h-[42px] rounded-xl bg-emerald-800 text-white text-xs font-semibold">Save Event</button>
          </form>

          <form onSubmit={uploadGalleryPhoto} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
            <h3 className="text-sm font-bold">Upload Gallery Photo</h3>
            <input required value={galleryTitle} onChange={(e) => setGalleryTitle(e.target.value)} placeholder="Photo Title" className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input value={galleryCategory} onChange={(e) => setGalleryCategory(e.target.value)} placeholder="Category" className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input required type="file" accept="image/*" onChange={(e) => setGalleryFile(e.target.files?.[0] ?? null)} className="text-xs" />
            <button type="submit" className="w-full min-h-[42px] rounded-xl bg-emerald-800 text-white text-xs font-semibold">Upload</button>
          </form>

          <form onSubmit={addDirectoryContact} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
            <h3 className="text-sm font-bold">Add Directory Contact</h3>
            <input required value={dirName} onChange={(e) => setDirName(e.target.value)} placeholder="Name" className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input value={dirRole} onChange={(e) => setDirRole(e.target.value)} placeholder="Role / Department" className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input required type="tel" value={dirPhone} onChange={(e) => setDirPhone(e.target.value)} placeholder="Phone Number" className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <button type="submit" className="w-full min-h-[42px] rounded-xl bg-emerald-800 text-white text-xs font-semibold">Save Contact</button>
          </form>
        </div>
      )}

      {tab === 'release' && (
        <form onSubmit={publishRelease} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <h2 className="text-sm font-bold flex items-center gap-2"><DownloadCloud className="w-4 h-4 text-emerald-700" />{t('releaseManager')}</h2>
          <p className="text-xs text-slate-500">Installed web/APK version: v{APP_VERSION_NAME} (code {APP_VERSION_CODE})</p>
          <div className="grid grid-cols-2 gap-2">
            <input required value={relVersionName} onChange={(e) => setRelVersionName(e.target.value)} placeholder={t('versionName')} className="min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input required type="number" value={relVersionCode} onChange={(e) => setRelVersionCode(e.target.value)} placeholder={t('versionCode')} className="min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
          </div>
          <input value={relApkUrl} onChange={(e) => setRelApkUrl(e.target.value)} placeholder="https://github.com/.../brotherhoods-v1.0.1.apk" className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
          <textarea value={relNotesEn} onChange={(e) => setRelNotesEn(e.target.value)} placeholder={t('releaseNotesEn')} rows={2} className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
          <textarea value={relNotesBn} onChange={(e) => setRelNotesBn(e.target.value)} placeholder={t('releaseNotesBn')} rows={2} className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={relForce} onChange={(e) => setRelForce(e.target.checked)} />
            {t('forceUpdate')}
          </label>
          <button type="submit" className="w-full min-h-[44px] rounded-xl bg-emerald-800 text-white text-sm font-semibold">
            {t('publishRelease')}
          </button>
        </form>
      )}

      {/* Approve Member Modal */}
      {approvingUser && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 p-5 space-y-3 animate-sheet-up">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{approvingUser.fullName}</h3>
              <button onClick={() => setApprovingUser(null)}><X className="w-4 h-4" /></button>
            </div>
            <input value={designation} onChange={(e) => setDesignation(e.target.value)} placeholder="Designation (EN)" className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <input value={designationBn} onChange={(e) => setDesignationBn(e.target.value)} placeholder="Designation (BN)" className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
            <select value={assignRole} onChange={(e) => setAssignRole(e.target.value as UserRole)} className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm">
              <option value="member">General Member</option>
              <option value="committee">Committee</option>
              <option value="admin">Admin</option>
            </select>
            <button disabled={saving} onClick={() => void handleApproveMember()} className="w-full min-h-[46px] rounded-2xl bg-emerald-800 text-white text-sm font-semibold">
              {saving ? t('loading') : t('approveAndJoinGroup')}
            </button>
          </div>
        </div>
      )}

      {/* Cash Installment Modal */}
      {cashUser && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 p-5 space-y-3 animate-sheet-up">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{t('recordCashPayment')}</h3>
              <button onClick={() => setCashUser(null)}><X className="w-4 h-4" /></button>
            </div>
            <p className="text-xs text-slate-500">{cashUser.fullName} ({cashUser.memberId})</p>
            <div className="grid grid-cols-2 gap-2">
              <select value={cashMonth} onChange={(e) => setCashMonth(Number(e.target.value))} className="min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border text-sm">
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <option key={m} value={m}>{getMonthName(m, lang)}</option>
                ))}
              </select>
              <input type="number" value={cashYear} onChange={(e) => setCashYear(Number(e.target.value))} className="min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border text-sm" />
            </div>
            <button disabled={saving} onClick={() => void handleRecordCash()} className="w-full min-h-[46px] rounded-2xl bg-emerald-800 text-white text-sm font-semibold">
              {saving ? t('loading') : t('confirm')}
            </button>
          </div>
        </div>
      )}

      {/* Reject Payment Modal */}
      {rejectingPayment && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 p-5 space-y-3 animate-sheet-up">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{t('reject')}</h3>
              <button onClick={() => setRejectingPayment(null)}><X className="w-4 h-4" /></button>
            </div>
            <input
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              placeholder={t('rejectionReason')}
              className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
            />
            <button
              disabled={!rejectionReason.trim()}
              onClick={() => void handleRejectPayment()}
              className="w-full min-h-[46px] rounded-2xl bg-rose-700 disabled:opacity-50 text-white text-sm font-semibold"
            >
              {t('confirm')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
