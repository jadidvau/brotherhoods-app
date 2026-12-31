import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  BellRing,
  BookOpen,
  Calendar,
  ChevronRight,
  Code2,
  DownloadCloud,
  Droplets,
  Edit3,
  FileCheck2,
  Globe,
  HandCoins,
  Lock,
  LogOut,
  MessageCircle,
  Moon,
  Receipt,
  Shield,
  Sun,
  Upload,
  Volume2,
  Wallet,
  X,
} from 'lucide-react';
import { collection, doc, limit, onSnapshot, query, serverTimestamp, updateDoc, where } from 'firebase/firestore';
import { db } from '../config/firebase';
import { RULES_VERSION } from '../constants/policy';
import { APP_VERSION_CODE, APP_VERSION_NAME } from '../config/appVersion';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { Avatar } from '../components/Avatar';
import { DigitalIdCard } from '../components/DigitalIdCard';
import { EConsentProofModal } from '../components/EConsent';
import { EmptyState } from '../components/EmptyState';
import { CancellationRequestSheet } from '../components/CancellationRequestSheet';
import { ManualDepositSheet } from '../components/ManualDepositSheet';
import { MonthlyStatementCard } from '../components/MonthlyStatementCard';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { WhatsAppHelpButton } from '../components/WhatsAppHelpButton';
import { chatHead } from '../plugins/chatHead';
import { checkForRemoteUpdate, type UpdateCheckResult } from '../services/updateService';
import { safeFileName, uploadFileToStorage } from '../services/storageService';
import type { AppRoute, BloodGroup, CancellationRequest, RemoteRelease } from '../types';
import { getCancellationCountdown } from '../utils/policyUtils';
import {
  getChatBubbleAlertsEnabled,
  getChatBubbleEnabled,
  setChatBubbleAlertsEnabled,
  setChatBubbleEnabled,
  triggerSubtleVibrate,
} from '../utils/chatPreferences';
import { playCrystalChime } from '../utils/notificationSound';
import { BLOOD_GROUPS, normalizeMobile } from '../utils/format';
import {
  getWebNotificationPermission,
  isAndroidNative,
  isIOSWeb,
  openAndroidNotificationSettings,
  openAndroidOverlaySettings,
  requestAlertPermission,
} from '../utils/nativePermissions';
import { formatFriendlyError } from '../utils/firestoreErrors';

export function ProfilePage({
  navigate,
  onUpdateFound,
  initialUpdateCheck = null,
  onUpdateCheckResult,
  pendingLoansCount = 0,
}: {
  navigate: (r: AppRoute) => void;
  onUpdateFound: (release: RemoteRelease) => void;
  initialUpdateCheck?: UpdateCheckResult | null;
  onUpdateCheckResult?: (res: UpdateCheckResult) => void;
  pendingLoansCount?: number;
}) {
  const { firebaseUser, profile, isAdmin, isManager, isFinanceOfficer, orgSettings, refreshProfile, savePreferences, logout } = useAuth();
  const { lang, toggleLang, t } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const { showToast } = useToast();

  const [editing, setEditing] = useState(false);
  const [showConsent, setShowConsent] = useState(false);
  const [showManualDeposit, setShowManualDeposit] = useState(false);
  const [showCancelSheet, setShowCancelSheet] = useState(false);
  const [myCancelReq, setMyCancelReq] = useState<CancellationRequest | null>(null);
  const [withdrawingCancel, setWithdrawingCancel] = useState(false);
  const [fullName, setFullName] = useState(profile?.fullName || '');
  const [mobile, setMobile] = useState(profile?.mobile || '');
  const [bloodGroup, setBloodGroup] = useState<BloodGroup>(profile?.bloodGroup || 'O+');
  const [presentAddress, setPresentAddress] = useState(profile?.presentAddress || '');
  const [bio, setBio] = useState(profile?.bio || '');
  const [bloodAvailable, setBloodAvailable] = useState(profile?.bloodDonation?.available ?? false);
  const [lastDonatedDate, setLastDonatedDate] = useState(profile?.bloodDonation?.lastDonatedDate || '');
  const [sharePhonePublic, setSharePhonePublic] = useState(profile?.bloodDonation?.sharePhonePublic ?? false);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateCheck, setUpdateCheck] = useState<UpdateCheckResult | null>(initialUpdateCheck);
  const [bubbleEnabled, setBubbleEnabled] = useState(() => getChatBubbleEnabled());
  const [bubbleAlerts, setBubbleAlerts] = useState(() => getChatBubbleAlertsEnabled());
  const [notifPerm, setNotifPerm] = useState(() => getWebNotificationPermission());

  useEffect(() => {
    if (initialUpdateCheck) {
      setUpdateCheck(initialUpdateCheck);
    }
  }, [initialUpdateCheck]);

  useEffect(() => {
    if (!db || !firebaseUser?.uid) {
      setMyCancelReq(null);
      return;
    }
    const q = query(
      collection(db, 'cancellation_requests'),
      where('memberUid', '==', firebaseUser.uid),
      where('status', '==', 'notice_pending'),
      limit(1)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        if (snap.empty) {
          setMyCancelReq(null);
        } else {
          const d = snap.docs[0];
          setMyCancelReq({ id: d.id, ...(d.data() as Omit<CancellationRequest, 'id'>) });
        }
      },
      () => setMyCancelReq(null)
    );
    return () => unsub();
  }, [firebaseUser?.uid]);

  const handleWithdrawCancellation = async () => {
    if (!db || !myCancelReq?.id) return;
    setWithdrawingCancel(true);
    try {
      await updateDoc(doc(db, 'cancellation_requests', myCancelReq.id), {
        status: 'withdrawn',
        withdrawnAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      showToast(
        lang === 'bn'
          ? 'বাতিলের আবেদন প্রত্যাহার করা হয়েছে।'
          : 'Cancellation notice withdrawn.',
        'success'
      );
    } catch (err) {
      showToast(formatFriendlyError(err, lang), 'error');
    } finally {
      setWithdrawingCancel(false);
    }
  };

  useEffect(() => {
    if (!photoFile) {
      setPhotoPreview(null);
      return;
    }
    const url = URL.createObjectURL(photoFile);
    setPhotoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photoFile]);

  const handleToggleBubble = async () => {
    const next = !bubbleEnabled;
    if (next && isAndroidNative()) {
      const granted = await chatHead.canDrawOverlays();
      if (!granted) {
        showToast(t('overlayPermissionRequiredNotice'), 'info');
        void chatHead.requestOverlayPermission();
      }
    }
    setBubbleEnabled(next);
    setChatBubbleEnabled(next);
    if (!next) {
      void chatHead.hideChatHead();
    }
  };

  const handleToggleAlerts = () => {
    const next = !bubbleAlerts;
    setBubbleAlerts(next);
    setChatBubbleAlertsEnabled(next);
  };

  const handleRequestAlerts = async () => {
    const res = await requestAlertPermission();
    if (res === 'granted' || res === 'denied' || res === 'default') {
      setNotifPerm(res);
    }
    showToast(t('permissionsUpdatedToast'), res === 'denied' ? 'info' : 'success');
  };

  if (!firebaseUser || !profile) {
    return (
      <div className="p-5 pt-10 space-y-4">
        <EmptyState
          icon={Lock}
          title={t('signInRequiredTitle')}
          description={t('signInRequiredBody')}
          actionLabel={t('login')}
          onAction={() => navigate('login')}
        />
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
          <button onClick={() => toggleLang()} className="w-full min-h-[52px] px-4 flex items-center justify-between text-sm text-slate-800 dark:text-slate-200">
            <span className="flex items-center gap-3"><Globe className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />{t('languageSetting')}</span>
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">{lang === 'en' ? 'English' : 'বাংলা'}</span>
          </button>
          <button onClick={() => toggleTheme()} className="w-full min-h-[52px] px-4 flex items-center justify-between text-sm text-slate-800 dark:text-slate-200">
            <span className="flex items-center gap-3">
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />}
              {t('themeSetting')}
            </span>
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">{theme === 'dark' ? t('darkMode') : t('lightMode')}</span>
          </button>
          <WhatsAppHelpButton variant="menu" whatsappNumber={orgSettings?.supportWhatsapp || orgSettings?.phone} />
        </div>
        <PWAInstallButton />
      </div>
    );
  }

  const openEditModal = () => {
    setFullName(profile.fullName || '');
    setMobile(profile.mobile || '');
    setBloodGroup(profile.bloodGroup || 'O+');
    setPresentAddress(profile.presentAddress || '');
    setBio(profile.bio || '');
    setBloodAvailable(profile.bloodDonation?.available ?? false);
    setLastDonatedDate(profile.bloodDonation?.lastDonatedDate || '');
    setSharePhonePublic(profile.bloodDonation?.sharePhonePublic ?? false);
    setPhotoFile(null);
    setEditing(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db) return;
    setSaving(true);
    try {
      let photoUrl = profile.photoUrl || null;
      if (photoFile) {
        try {
          photoUrl = await uploadFileToStorage(`avatars/${profile.uid}/${safeFileName(photoFile.name)}`, photoFile);
        } catch {
          // non-fatal
        }
      }
      const cleanName = fullName.trim() || profile.fullName;
      const cleanMobile = normalizeMobile(mobile.trim()) || profile.mobile;
      const cleanBio = bio.trim().slice(0, 400);
      const cleanAddress = presentAddress.trim().slice(0, 400);

      await updateDoc(doc(db, 'users', profile.uid), {
        fullName: cleanName,
        mobile: cleanMobile,
        bloodGroup,
        presentAddress: cleanAddress,
        bio: cleanBio,
        photoUrl,
        bloodDonation: {
          available: bloodAvailable,
          lastDonatedDate: lastDonatedDate || null,
          sharePhonePublic,
        },
        preferences: { lang, theme },
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'public_members', profile.uid), {
        fullName: cleanName,
        bloodGroup,
        bio: cleanBio,
        photoUrl,
        bloodAvailable,
        lastDonatedDate: lastDonatedDate || null,
        phone: sharePhonePublic ? cleanMobile : null,
        updatedAt: serverTimestamp(),
      });
      await refreshProfile();
      showToast(t('profileUpdated'), 'success');
      setPhotoFile(null);
      setEditing(false);
    } catch (err) {
      showToast(formatFriendlyError(err, lang, 'Update failed.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    try {
      const res = await checkForRemoteUpdate({ manual: true });
      setUpdateCheck(res);
      onUpdateCheckResult?.(res);
      if (res.status === 'error') {
        showToast(`${t('couldNotCheckUpdates')}${res.error ? `: ${res.error}` : ''}`, 'error');
      } else if (res.hasUpdate && res.release) {
        onUpdateFound(res.release);
      } else {
        const suffix = res.latestLabel ? ` · ${res.latestLabel}` : ` (v${APP_VERSION_NAME}-${APP_VERSION_CODE})`;
        showToast(`${t('upToDate')}${suffix}`, 'success');
      }
    } catch {
      const failed: UpdateCheckResult = {
        status: 'error',
        hasUpdate: false,
        release: null,
        error: 'Network error',
      };
      setUpdateCheck(failed);
      onUpdateCheckResult?.(failed);
      showToast(`${t('couldNotCheckUpdates')}: Network error`, 'error');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const formatDetectedUpdateLine = (): string | null => {
    if (!updateCheck) return null;
    if (updateCheck.status === 'error') {
      return updateCheck.error || t('couldNotCheckUpdates');
    }
    if (updateCheck.release) {
      return `${t('latestVersion')}: ${updateCheck.release.tagName}`;
    }
    if (updateCheck.status === 'up_to_date') return t('upToDate');
    return null;
  };
  const updateSubLabel = formatDetectedUpdateLine();

  const handleLangSwitch = () => {
    const next = toggleLang();
    void savePreferences({ lang: next });
  };

  const handleThemeSwitch = () => {
    const next = toggleTheme();
    void savePreferences({ theme: next });
  };

  return (
    <div className="pb-8 animate-fade-up">
      <div className="sticky-safe-header bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800/70 px-4 pb-3 flex items-center justify-between">
        <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">{t('navProfile')}</h1>
        <button
          onClick={openEditModal}
          className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 press-spring"
        >
          <Edit3 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
          {t('editProfile')}
        </button>
      </div>
      <div className="p-4 space-y-5">

      {/* Digital Member ID Card */}
      <DigitalIdCard user={profile} org={orgSettings} />

      {/* Prominent Edit Profile CTA for every verified member */}
      <div className="space-y-2.5">
        {profile.bio && (
          <p className="text-xs text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl px-4 py-3 leading-relaxed">
            {profile.bio}
          </p>
        )}
        <button
          type="button"
          onClick={openEditModal}
          className="w-full min-h-[46px] rounded-2xl bg-emerald-800 hover:bg-emerald-900 dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-sm press-spring"
        >
          <Edit3 className="w-4 h-4" />
          <span>{t('editProfile')}</span>
        </button>
      </div>

      <MonthlyStatementCard />

      <PWAInstallButton />

      {/* Menu */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
        {isFinanceOfficer && (
          <>
            <button onClick={() => navigate('admin')} className="w-full min-h-[52px] px-4 flex items-center justify-between text-sm font-semibold text-amber-700 dark:text-amber-300">
              <span className="flex items-center gap-3">
                <Shield className="w-4 h-4" />
                {isAdmin
                  ? t('adminPanel')
                  : lang === 'bn'
                    ? 'ম্যানেজার টুলস'
                    : 'Manager Tools'}
              </span>
              <span className="flex items-center gap-2">
                {pendingLoansCount > 0 && (
                  <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                    {pendingLoansCount}
                  </span>
                )}
                <ChevronRight className="w-4 h-4" />
              </span>
            </button>
            <button onClick={() => setShowManualDeposit(true)} className="w-full min-h-[52px] px-4 flex items-center justify-between text-sm font-semibold text-emerald-800 dark:text-emerald-300">
              <span className="flex items-center gap-3">
                <Banknote className="w-4 h-4" />
                {lang === 'bn' ? 'ক্যাশ / জমা এন্ট্রি' : 'Add Deposit / Manual Entry'}
              </span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </>
        )}
        <button onClick={() => navigate('installments')} className="w-full min-h-[52px] px-4 flex items-center justify-between text-sm text-slate-800 dark:text-slate-200">
          <span className="flex items-center gap-3"><Wallet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />{t('installmentTracker')}</span>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>
        <button onClick={() => navigate('loans')} className="w-full min-h-[52px] px-4 flex items-center justify-between text-sm text-slate-800 dark:text-slate-200">
          <span className="flex items-center gap-3"><HandCoins className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />{lang === 'bn' ? 'টাকা ধার / ঋণ' : 'Loans & Installments'}</span>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>
        <button onClick={() => navigate('receipts')} className="w-full min-h-[52px] px-4 flex items-center justify-between text-sm text-slate-800 dark:text-slate-200">
          <span className="flex items-center gap-3"><Receipt className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />{t('receipts')}</span>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>
        <button onClick={() => navigate('meetings')} className="w-full min-h-[52px] px-4 flex items-center justify-between text-sm text-slate-800 dark:text-slate-200">
          <span className="flex items-center gap-3"><Calendar className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />{t('meetingAttendance')}</span>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>
        <button onClick={() => navigate('rules')} className="w-full min-h-[52px] px-4 flex items-center justify-between text-sm text-slate-800 dark:text-slate-200">
          <span className="flex items-center gap-3"><BookOpen className="w-4 h-4 text-amber-600 dark:text-amber-400" />{lang === 'bn' ? 'নিয়মাবলী ও নীতিমালা' : 'Rules & Policy'}</span>
          <span className="flex items-center gap-1.5 text-[11px] font-semibold">
            {profile.rulesAcceptedVersion === RULES_VERSION ? (
              <span className="text-emerald-700 dark:text-emerald-400">✓ v{RULES_VERSION}</span>
            ) : (
              <span className="text-amber-700 dark:text-amber-300">{lang === 'bn' ? 'পড়ুন' : 'Review'}</span>
            )}
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </span>
        </button>
        <button onClick={() => setShowConsent(true)} className="w-full min-h-[52px] px-4 flex items-center justify-between text-sm text-slate-800 dark:text-slate-200">
          <span className="flex items-center gap-3"><FileCheck2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />{t('myEConsentTitle')}</span>
          <span className="flex items-center gap-1.5 text-[11px] font-semibold">
            {profile.consent?.accepted ? (
              <span className="text-emerald-700 dark:text-emerald-400">✓ v{profile.consent.version}</span>
            ) : null}
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </span>
        </button>
        <button onClick={() => navigate('blood')} className="w-full min-h-[52px] px-4 flex items-center justify-between text-sm text-slate-800 dark:text-slate-200">
          <span className="flex items-center gap-3"><Droplets className="w-4 h-4 text-rose-600 dark:text-rose-400" />{t('bloodDonorStatus')}</span>
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {profile.bloodDonation?.available ? t('availableToDonate') : t('unavailableToDonate')}
          </span>
        </button>
        <button onClick={handleLangSwitch} className="w-full min-h-[52px] px-4 flex items-center justify-between text-sm text-slate-800 dark:text-slate-200">
          <span className="flex items-center gap-3"><Globe className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />{t('languageSetting')}</span>
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">{lang === 'en' ? 'English' : 'বাংলা'}</span>
        </button>
        <button onClick={handleThemeSwitch} className="w-full min-h-[52px] px-4 flex items-center justify-between text-sm text-slate-800 dark:text-slate-200">
          <span className="flex items-center gap-3">
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />}
            {t('themeSetting')}
          </span>
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">{theme === 'dark' ? t('darkMode') : t('lightMode')}</span>
        </button>
        <button onClick={handleToggleBubble} role="switch" aria-checked={bubbleEnabled} className="w-full min-h-[58px] px-4 flex items-center justify-between gap-3 text-left text-sm text-slate-800 dark:text-slate-200">
          <span className="flex items-center gap-3 min-w-0">
            <MessageCircle className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span className="min-w-0">
              <span className="block font-medium">{t('floatingChatBubble')}</span>
              <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">{t('floatingChatBubbleDesc')}</span>
            </span>
          </span>
          <span className="flex items-center gap-2 shrink-0">
            <span className={`text-[10px] font-bold ${bubbleEnabled ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400'}`}>
              {bubbleEnabled ? 'ON' : 'OFF'}
            </span>
            <span className={`w-10 h-6 rounded-full p-0.5 transition-colors ${bubbleEnabled ? 'bg-emerald-700' : 'bg-slate-300 dark:bg-slate-700'}`}>
              <span className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${bubbleEnabled ? 'translate-x-4' : 'translate-x-0'}`} />
            </span>
          </span>
        </button>
        <div className="w-full min-h-[58px] px-4 py-2 flex items-center justify-between gap-2 text-left text-sm text-slate-800 dark:text-slate-200">
          <button
            type="button"
            onClick={handleToggleAlerts}
            role="switch"
            aria-checked={bubbleAlerts}
            className="flex-1 min-w-0 flex items-center gap-3 text-left"
          >
            <Volume2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span className="min-w-0">
              <span className="block">{t('floatingChatAlerts')}</span>
              <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">{t('floatingChatAlertsDesc')}</span>
            </span>
          </button>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                playCrystalChime(true);
                triggerSubtleVibrate();
              }}
              className="min-h-[30px] px-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-300/70 dark:border-amber-700/60 text-[10px] font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors press-spring whitespace-nowrap"
            >
              {lang === 'bn' ? 'সাউন্ড টেস্ট' : 'Test Sound'}
            </button>
            <button
              type="button"
              onClick={handleToggleAlerts}
              aria-label={t('floatingChatAlerts')}
              className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 ${bubbleAlerts ? 'bg-emerald-700' : 'bg-slate-300 dark:bg-slate-700'}`}
            >
              <span className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${bubbleAlerts ? 'translate-x-4' : 'translate-x-0'}`} />
            </button>
          </div>
        </div>
        {!isIOSWeb() && (
          <button onClick={() => void handleCheckUpdate()} className="w-full min-h-[56px] px-4 py-2 flex items-center justify-between gap-3 text-left text-sm text-slate-800 dark:text-slate-200">
            <span className="flex items-center gap-3 min-w-0">
              <DownloadCloud className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span className="min-w-0">
                <span className="block">{t('checkForUpdates')}</span>
                {updateSubLabel && (
                  <span
                    className={`block text-[11px] truncate ${
                      updateCheck?.status === 'error'
                        ? 'text-rose-600 dark:text-rose-400'
                        : updateCheck?.hasUpdate
                          ? 'text-amber-700 dark:text-amber-300 font-semibold'
                          : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {updateSubLabel}
                  </span>
                )}
              </span>
            </span>
            <span className="text-xs font-mono-data text-slate-500 dark:text-slate-400 shrink-0">
              {checkingUpdate ? '...' : `v${APP_VERSION_NAME}-${APP_VERSION_CODE}`}
            </span>
          </button>
        )}
        <WhatsAppHelpButton variant="menu" whatsappNumber={orgSettings?.supportWhatsapp || orgSettings?.phone} />
        <button onClick={() => navigate('developer')} className="w-full min-h-[52px] px-4 flex items-center justify-between text-sm text-slate-800 dark:text-slate-200">
          <span className="flex items-center gap-3"><Code2 className="w-4 h-4 text-amber-600 dark:text-amber-400" />{t('aboutDeveloper')}</span>
          <span className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <span>Jadid Mollik</span>
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </span>
        </button>
      </div>

      {/* Push Notifications & Android Bubble Permissions Prompt Card */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <BellRing className="w-4 h-4" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100">{t('chatNotificationsTitle')}</div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{t('chatNotificationsDesc')}</p>
            </div>
          </div>
          {notifPerm === 'granted' && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 shrink-0">
              {t('notificationsEnabledBadge')}
            </span>
          )}
          {notifPerm === 'denied' && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 shrink-0">
              {t('notificationsBlockedBadge')}
            </span>
          )}
        </div>
        {isAndroidNative() && (
          <p className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-800/50 rounded-xl px-3 py-2 leading-relaxed">
            {t('androidOverlayPrompt')}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {notifPerm !== 'granted' && (
            <button
              type="button"
              onClick={() => void handleRequestAlerts()}
              className="flex-1 min-h-[42px] px-4 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold transition-colors"
            >
              {t('enableNotificationsBtn')}
            </button>
          )}
          {isAndroidNative() && (
            <>
              <button
                type="button"
                onClick={() => void openAndroidNotificationSettings()}
                className="flex-1 min-h-[42px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
              >
                {t('androidNotificationSettingsBtn')}
              </button>
              <button
                type="button"
                onClick={() => void openAndroidOverlaySettings()}
                className="flex-1 min-h-[42px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
              >
                {t('androidOverlaySettingsBtn')}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Membership Status & Rule 2 Cancellation Notice */}
      {profile.status === 'active' && !isAdmin && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
              {lang === 'bn' ? 'সদস্যপদ অবস্থা' : 'Membership Status'}
            </div>
            <span className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold uppercase">
              {profile.status}
            </span>
          </div>
          {myCancelReq ? (
            (() => {
              const cd = getCancellationCountdown(myCancelReq.effectiveDate);
              return (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-rose-800 dark:text-rose-200">
                      {lang === 'bn' ? 'বাতিল নোটিশ চলমান' : 'Cancellation Notice Pending'}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-rose-200/80 dark:bg-rose-900 text-rose-900 dark:text-rose-100 text-[10px] font-extrabold">
                      {cd.isReadyToFinalize
                        ? lang === 'bn' ? '৩০ দিন পূর্ণ' : 'Ready to finalize'
                        : lang === 'bn' ? `${cd.daysRemaining} দিন বাকি` : `${cd.daysRemaining}d left`}
                    </span>
                  </div>
                  <p className="text-[11px] text-rose-700 dark:text-rose-300 leading-relaxed">
                    {lang === 'bn'
                      ? `কার্যকর তারিখ: ${myCancelReq.effectiveDate}`
                      : `Effective date: ${myCancelReq.effectiveDate}`}
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleWithdrawCancellation()}
                    disabled={withdrawingCancel}
                    className="w-full py-2 rounded-xl bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-bold"
                  >
                    {withdrawingCancel
                      ? lang === 'bn' ? 'প্রত্যাহার হচ্ছে...' : 'Withdrawing...'
                      : lang === 'bn' ? 'বাতিলের আবেদন প্রত্যাহার করুন' : 'Withdraw Cancellation Request'}
                  </button>
                </div>
              );
            })()
          ) : (
            <button
              type="button"
              onClick={() => setShowCancelSheet(true)}
              className="w-full min-h-[42px] rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/70 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              {lang === 'bn' ? 'সদস্যপদ বাতিলের আবেদন (৩০ দিন নোটিশ)' : 'Request Membership Cancellation'}
            </button>
          )}
        </div>
      )}

      <button
        onClick={async () => {
          await logout();
          navigate('home');
        }}
        className="w-full min-h-[48px] rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-sm font-semibold flex items-center justify-center gap-2 border border-rose-200/70 dark:border-rose-900 press-spring"
      >
        <LogOut className="w-4 h-4" />
        {t('logout')}
      </button>

      {/* Edit Profile Sheet */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => setEditing(false)}
        >
          <form
            onSubmit={handleSaveProfile}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[460px] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 space-y-3.5 animate-sheet-up max-h-[90dvh] overflow-y-auto pb-safe border border-slate-200/60 dark:border-slate-800"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('editProfile')}</h2>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label={t('close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Avatar Preview + Upload */}
            <div className="flex items-center gap-3.5 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700">
              <Avatar src={photoPreview || profile.photoUrl} name={fullName || profile.fullName} size="lg" />
              <div className="min-w-0 flex-1 space-y-1">
                <label className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-emerald-800 dark:text-emerald-300 cursor-pointer hover:border-emerald-600/50 transition-colors">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{t('uploadPhoto')}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)}
                    className="hidden"
                  />
                </label>
                {photoFile && (
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-400 truncate">
                    {t('photoSelected')}: {photoFile.name}
                  </p>
                )}
              </div>
            </div>

            {/* Protected Read-Only Summary */}
            <div className="rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50 px-3 py-2.5 space-y-1.5">
              <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold">
                <span className="px-2 py-0.5 rounded-md bg-white/80 dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-amber-200/60 dark:border-amber-800/40 font-mono-data">
                  ID: {profile.memberId || '—'}
                </span>
                <span className={`px-2 py-0.5 rounded-md border ${
                  isManager && !isAdmin
                    ? 'bg-amber-100 dark:bg-amber-900/50 text-amber-900 dark:text-amber-200 border-amber-400/70'
                    : 'bg-white/80 dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-amber-200/60 dark:border-amber-800/40'
                }`}>
                  {profile.role === 'manager' ? (lang === 'bn' ? 'Manager (ম্যানেজার)' : 'Manager') : profile.role}
                </span>
                {profile.designation && (
                  <span className="px-2 py-0.5 rounded-md bg-white/80 dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-amber-200/60 dark:border-amber-800/40">
                    {lang === 'bn' ? profile.designationBn || profile.designation : profile.designation}
                  </span>
                )}
                <span className="px-2 py-0.5 rounded-md bg-white/80 dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 border border-amber-200/60 dark:border-amber-800/40">
                  {profile.status}
                </span>
              </div>
              <p className="text-[10px] text-amber-800/90 dark:text-amber-300/90 leading-snug">
                {t('protectedFieldsNote')}
              </p>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">{t('fullName')}</label>
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder={t('fullName')}
                className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">{t('mobileNumber')}</label>
                <input
                  required
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">{t('bloodGroup')}</label>
                <select
                  value={bloodGroup}
                  onChange={(e) => setBloodGroup(e.target.value as BloodGroup)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                >
                  {BLOOD_GROUPS.map((bg) => (
                    <option key={bg} value={bg}>{bg}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">{t('presentAddress')}</label>
              <input
                value={presentAddress}
                onChange={(e) => setPresentAddress(e.target.value)}
                placeholder={t('presentAddress')}
                className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">{t('bioLabel')}</label>
                <span className="text-[10px] text-slate-400 tabular-nums">{bio.length}/400</span>
              </div>
              <textarea
                rows={3}
                maxLength={400}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder={t('bioPlaceholder')}
                className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700 resize-none"
              />
            </div>

            <div className="space-y-2 pt-1 border-t border-slate-100 dark:border-slate-800">
              <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={bloodAvailable}
                  onChange={(e) => setBloodAvailable(e.target.checked)}
                  className="accent-emerald-700 w-4 h-4 rounded"
                />
                {t('availableToDonate')}
              </label>
              <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={sharePhonePublic}
                  onChange={(e) => setSharePhonePublic(e.target.checked)}
                  className="accent-emerald-700 w-4 h-4 rounded"
                />
                {t('sharePhonePublic')}
              </label>
              <div className="space-y-1">
                <label className="text-xs text-slate-500 dark:text-slate-400">{t('lastDonated')}</label>
                <input
                  type="date"
                  value={lastDonatedDate}
                  onChange={(e) => setLastDonatedDate(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full min-h-[46px] rounded-2xl bg-emerald-800 hover:bg-emerald-900 disabled:opacity-60 text-white text-sm font-semibold press-spring"
            >
              {saving ? t('loading') : t('save')}
            </button>
          </form>
        </div>
      )}

      <EConsentProofModal
        open={showConsent}
        consent={profile.consent}
        fallbackName={profile.fullName}
        fallbackPhone={profile.mobile}
        title={t('myEConsentTitle')}
        onClose={() => setShowConsent(false)}
      />
      <ManualDepositSheet
        isOpen={showManualDeposit}
        onClose={() => setShowManualDeposit(false)}
      />
      <CancellationRequestSheet
        isOpen={showCancelSheet}
        onClose={() => setShowCancelSheet(false)}
      />
      </div>
    </div>
  );
}
