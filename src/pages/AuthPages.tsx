import React, { useState } from 'react';
import { ArrowLeft, Camera, Eye, EyeOff, Shield } from 'lucide-react';
import { DEFAULT_LOGO_URL } from '../config/appVersion';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import { EConsentCard } from '../components/EConsent';
import { WhatsAppHelpButton } from '../components/WhatsAppHelpButton';
import { bootstrapSuperAdmin } from '../services/adminActions';
import { safeFileName, uploadFileToStorage } from '../services/storageService';
import type { AppRoute, BloodGroup } from '../types';
import { BLOOD_GROUPS } from '../utils/format';
import { formatFriendlyError } from '../utils/firestoreErrors';

export function LoginPage({ navigate }: { navigate: (r: AppRoute) => void }) {
  const { loginWithIdentifier, loginWithGoogle, completeGoogleRegistration, logout, sendReset, orgSettings } = useAuth();
  const { lang, toggleLang, t } = useLanguage();
  const { showToast } = useToast();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [showGoogleConsent, setShowGoogleConsent] = useState(false);
  const [googleConsentAccepted, setGoogleConsentAccepted] = useState(false);
  const [googleConsentError, setGoogleConsentError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await loginWithIdentifier(identifier, password);
      showToast(t('welcomeBack'), 'success');
      navigate('home');
    } catch (err) {
      setError(formatFriendlyError(err, lang, 'Login failed.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogle = async () => {
    setError('');
    setSubmitting(true);
    try {
      const result = await loginWithGoogle();
      if (result === 'needs_consent') {
        setGoogleConsentAccepted(false);
        setGoogleConsentError('');
        setShowGoogleConsent(true);
        return;
      }
      showToast(t('welcomeBack'), 'success');
      navigate('home');
    } catch (err) {
      setError(formatFriendlyError(err, lang, 'Google Sign-In failed.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmGoogleConsent = async () => {
    if (!googleConsentAccepted) {
      setGoogleConsentError(t('eConsentRequiredError'));
      return;
    }
    setSubmitting(true);
    setGoogleConsentError('');
    try {
      await completeGoogleRegistration(true, lang);
      setShowGoogleConsent(false);
      showToast(t('applicationSubmitted'), 'success');
      navigate('home');
    } catch (err) {
      setGoogleConsentError(formatFriendlyError(err, lang));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelGoogleConsent = async () => {
    setShowGoogleConsent(false);
    setGoogleConsentAccepted(false);
    setGoogleConsentError('');
    try {
      await logout();
    } catch {
      // ignore
    }
  };

  const handleForgot = async () => {
    if (!identifier.trim()) {
      setError('Enter your registered email address above first.');
      return;
    }
    try {
      await sendReset(identifier);
      showToast(t('resetEmailSent'), 'success');
    } catch (err) {
      setError(formatFriendlyError(err, lang, 'Could not send reset email.'));
    }
  };

  return (
    <div className="min-h-dvh bg-slate-50 dark:bg-slate-950 p-5 flex flex-col justify-between">
      <div className="flex items-center justify-between">
        <button
          onClick={() => navigate('home')}
          className="min-h-[42px] px-3 rounded-xl flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800"
        >
          <ArrowLeft className="w-4 h-4" />
          {t('back')}
        </button>
        <button
          onClick={toggleLang}
          className="min-h-[36px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200"
        >
          {lang === 'en' ? 'বাংলা' : 'EN'}
        </button>
      </div>

      <div className="my-6 space-y-6 animate-fade-up">
        <div className="text-center space-y-2">
          <img
            src={orgSettings?.logoUrl || DEFAULT_LOGO_URL}
            alt={orgSettings?.name || "Brotherhood'S"}
            referrerPolicy="no-referrer"
            className="w-16 h-16 rounded-2xl mx-auto object-cover border border-amber-400/50 shadow-sm"
          />
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            {t('welcomeBack')}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t('loginSubtitle')}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t('identifierLabel')}
            </label>
            <input
              type="text"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder={t('identifierPlaceholder')}
              className="w-full min-h-[48px] px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t('passwordLabel')}
              </label>
              <button
                type="button"
                onClick={() => void handleForgot()}
                className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                {t('forgotPassword')}
              </button>
            </div>
            <div className="relative">
              <input
                type={showPw ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full min-h-[48px] pl-4 pr-12 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
              <button
                type="button"
                onClick={() => setShowPw((s) => !s)}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-600"
                aria-label="Toggle password"
              >
                {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {error && (
            <p className="text-xs font-medium text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/50 p-3 rounded-xl">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[48px] rounded-2xl bg-emerald-800 hover:bg-emerald-900 disabled:opacity-60 text-white text-sm font-semibold shadow-sm transition-all active:scale-[0.98]"
          >
            {submitting ? t('loading') : t('login')}
          </button>
        </form>

        <div className="space-y-3">
          <button
            type="button"
            onClick={() => void handleGoogle()}
            disabled={submitting}
            className="w-full min-h-[46px] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            {t('signInWithGoogle')}
          </button>

          <button
            type="button"
            onClick={() => navigate('home')}
            className="w-full min-h-[42px] text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
          >
            {t('continueAsGuest')}
          </button>

          <WhatsAppHelpButton
            variant="card"
            whatsappNumber={orgSettings?.supportWhatsapp || orgSettings?.phone}
          />
        </div>
      </div>

      <p className="text-center text-xs text-slate-600 dark:text-slate-400 pb-2">
        {t('noAccount')}{' '}
        <button
          onClick={() => navigate('register')}
          className="font-semibold text-emerald-800 dark:text-emerald-400 hover:underline"
        >
          {t('applyMembership')}
        </button>
      </p>

      {showGoogleConsent && (
        <div className="fixed inset-0 z-[85] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-[440px] max-h-[90dvh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 pb-safe space-y-4 animate-sheet-up shadow-2xl">
            <div className="space-y-1">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {t('googleConsentHeading')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {t('googleConsentBody')}
              </p>
            </div>
            <EConsentCard
              accepted={googleConsentAccepted}
              onChange={(checked) => {
                setGoogleConsentAccepted(checked);
                if (checked) setGoogleConsentError('');
              }}
              onOpenRules={() => {
                setShowGoogleConsent(false);
                navigate('rules');
              }}
              error={googleConsentError}
            />
            <div className="flex gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleCancelGoogleConsent()}
                className="flex-1 min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                aria-disabled={!googleConsentAccepted || submitting}
                onClick={() => void handleConfirmGoogleConsent()}
                className={`flex-1 min-h-[44px] rounded-xl text-white text-xs font-semibold transition-all ${
                  googleConsentAccepted && !submitting
                    ? 'bg-emerald-800 hover:bg-emerald-900'
                    : 'bg-emerald-800/45 cursor-not-allowed'
                }`}
              >
                {submitting ? t('loading') : t('submitApplication')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function RegisterPage({ navigate }: { navigate: (r: AppRoute) => void }) {
  const { registerApplicant } = useAuth();
  const { lang, t } = useLanguage();
  const { showToast } = useToast();

  const [fullName, setFullName] = useState('');
  const [fatherName, setFatherName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [bloodGroup, setBloodGroup] = useState<BloodGroup>('O+');
  const [presentAddress, setPresentAddress] = useState('');
  const [permanentAddress, setPermanentAddress] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [consentError, setConsentError] = useState('');
  const [isAdditionalId, setIsAdditionalId] = useState(false);
  const [linkedOwnerPhone, setLinkedOwnerPhone] = useState('');
  const [accountGroupTag, setAccountGroupTag] = useState('');

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoFile(file);
    setPhotoPreview(URL.createObjectURL(file));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setConsentError('');
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (mobile.replace(/\D/g, '').length < 9) {
      setError('Please enter a valid mobile number.');
      return;
    }
    if (!consentAccepted) {
      setConsentError(t('eConsentRequiredError'));
      return;
    }

    setSubmitting(true);
    try {
      const user = await registerApplicant({
        fullName,
        fatherName,
        mobile,
        email: email.trim() || undefined,
        bloodGroup,
        presentAddress,
        permanentAddress,
        password,
        photoUrl: null,
        consentAccepted: true,
        consentLanguage: lang,
        isAdditionalId,
        linkedOwnerPhone: isAdditionalId ? (linkedOwnerPhone.trim() || mobile.trim()) : undefined,
        accountGroupTag: isAdditionalId ? (accountGroupTag.trim() || undefined) : undefined,
      });

      if (photoFile) {
        try {
          const url = await uploadFileToStorage(`avatars/${user.uid}/${safeFileName(photoFile.name)}`, photoFile);
          const { doc, updateDoc } = await import('firebase/firestore');
          const { db } = await import('../config/firebase');
          if (db) {
            await updateDoc(doc(db, 'users', user.uid), { photoUrl: url });
            await updateDoc(doc(db, 'public_members', user.uid), { photoUrl: url });
          }
        } catch {
          // Non-fatal if Storage rules aren't deployed yet
        }
      }

      showToast(t('applicationSubmitted'), 'success');
      navigate('home');
    } catch (err) {
      setError(formatFriendlyError(err, lang, 'Registration failed.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-slate-50 dark:bg-slate-950 p-5 pb-10 space-y-5">
      <div className="flex items-center justify-between">
        <button
          onClick={() => navigate('login')}
          className="min-h-[42px] px-3 rounded-xl flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300"
        >
          <ArrowLeft className="w-4 h-4" />
          {t('back')}
        </button>
        <h1 className="text-base font-bold text-slate-900 dark:text-slate-100">
          {t('applyMembership')}
        </h1>
        <div className="w-16" />
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 animate-fade-up">
        {/* Photo Upload */}
        <div className="flex flex-col items-center">
          <label className="cursor-pointer group">
            <div className="w-24 h-24 rounded-3xl overflow-hidden bg-white dark:bg-slate-900 border-2 border-dashed border-emerald-600/50 flex flex-col items-center justify-center gap-1 text-emerald-700 dark:text-emerald-400">
              {photoPreview ? (
                <img src={photoPreview} alt="Preview" className="w-full h-full object-cover" />
              ) : (
                <>
                  <Camera className="w-6 h-6" />
                  <span className="text-[10px] font-semibold px-1 text-center">{t('uploadPhoto')}</span>
                </>
              )}
            </div>
            <input type="file" accept="image/*" onChange={handlePhotoChange} className="hidden" />
          </label>
        </div>

        <div className="space-y-3">
          <input
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder={t('fullName')}
            className="w-full min-h-[46px] px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
          />
          <input
            required
            value={fatherName}
            onChange={(e) => setFatherName(e.target.value)}
            placeholder={t('fatherName')}
            className="w-full min-h-[46px] px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
          />
          <input
            required
            type="tel"
            value={mobile}
            onChange={(e) => setMobile(e.target.value)}
            placeholder={t('mobileNumber')}
            className="w-full min-h-[46px] px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
          />
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t('emailOptional')}
            className="w-full min-h-[46px] px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
          />

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t('bloodGroup')}
            </label>
            <div className="grid grid-cols-4 gap-2">
              {BLOOD_GROUPS.map((bg) => (
                <button
                  key={bg}
                  type="button"
                  onClick={() => setBloodGroup(bg)}
                  className={`min-h-[42px] rounded-xl text-xs font-bold border transition-colors ${
                    bloodGroup === bg
                      ? 'bg-emerald-800 text-white border-emerald-800'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  {bg}
                </button>
              ))}
            </div>
          </div>

          <input
            required
            value={presentAddress}
            onChange={(e) => setPresentAddress(e.target.value)}
            placeholder={t('presentAddress')}
            className="w-full min-h-[46px] px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
          />
          <input
            required
            value={permanentAddress}
            onChange={(e) => setPermanentAddress(e.target.value)}
            placeholder={t('permanentAddress')}
            className="w-full min-h-[46px] px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
          />
          <input
            required
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t('passwordLabel')}
            className="w-full min-h-[46px] px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
          />
          <input
            required
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder={t('confirmPasswordLabel')}
            className="w-full min-h-[46px] px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
          />
        </div>

        {/* Rule 7: Optional Multi-ID Membership */}
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
          <label className="flex items-start gap-2.5 cursor-pointer text-xs font-semibold text-slate-800 dark:text-slate-200">
            <input
              type="checkbox"
              checked={isAdditionalId}
              onChange={(e) => setIsAdditionalId(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-emerald-700 rounded shrink-0"
            />
            <span>
              {lang === 'bn'
                ? 'এটি আমার অতিরিক্ত (২য় / ৩য়) সদস্য আইডি'
                : 'Register as an additional Member ID (Rule 7)'}
            </span>
          </label>
          {isAdditionalId && (
            <div className="space-y-2 pt-1">
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {lang === 'bn'
                  ? 'আলাদা নাম/লেবেল ব্যবহার করুন। মাসিক কিস্তি, জরিমানা ও ঋণের নিয়ম প্রতিটি আইডিতে আলাদাভাবে প্রযোজ্য হবে।'
                  : 'Use a distinct display name/label. All fee, late fine, loan & 30-day cancellation rules apply independently to each ID.'}
              </p>
              <input
                value={accountGroupTag}
                onChange={(e) => setAccountGroupTag(e.target.value)}
                placeholder={lang === 'bn' ? 'আইডি লেবেল (যেমন: family-2 / id2)' : 'ID label / group tag (e.g., family-2)'}
                className="w-full min-h-[42px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
              />
              <input
                value={linkedOwnerPhone}
                onChange={(e) => setLinkedOwnerPhone(e.target.value)}
                placeholder={lang === 'bn' ? 'মূল মালিকের মোবাইল (ঐচ্ছিক)' : 'Primary owner phone (optional)'}
                className="w-full min-h-[42px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
              />
            </div>
          )}
        </div>

        <EConsentCard
          accepted={consentAccepted}
          onChange={(checked) => {
            setConsentAccepted(checked);
            if (checked) setConsentError('');
          }}
          error={consentError}
          onOpenRules={() => navigate('rules')}
        />

        {error && (
          <p className="text-xs font-medium text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/50 p-3 rounded-xl">
            {error}
          </p>
        )}

        <button
          type="submit"
          aria-disabled={!consentAccepted || submitting}
          disabled={submitting}
          onClick={(e) => {
            if (!consentAccepted) {
              e.preventDefault();
              setConsentError(t('eConsentRequiredError'));
            }
          }}
          className={`w-full min-h-[48px] rounded-2xl text-white text-sm font-semibold shadow-sm transition-all ${
            consentAccepted && !submitting
              ? 'bg-emerald-800 hover:bg-emerald-900 active:scale-[0.98]'
              : 'bg-emerald-800/45 cursor-not-allowed'
          }`}
        >
          {submitting ? t('loading') : t('submitApplication')}
        </button>

        <p className="text-center text-xs text-slate-600 dark:text-slate-400">
          {t('haveAccount')}{' '}
          <button
            type="button"
            onClick={() => navigate('login')}
            className="font-semibold text-emerald-800 dark:text-emerald-400 hover:underline"
          >
            {t('login')}
          </button>
        </p>
      </form>
    </div>
  );
}

export function BootstrapAdminPage({ navigate }: { navigate: (r: AppRoute) => void }) {
  const { firebaseUser, bootstrapInitialized, refreshProfile, refreshSettings } = useAuth();
  const { lang, t } = useLanguage();
  const { showToast } = useToast();

  const [fullName, setFullName] = useState(firebaseUser?.displayName || '');
  const [mobile, setMobile] = useState(firebaseUser?.phoneNumber || '');
  const [bloodGroup, setBloodGroup] = useState<BloodGroup>('O+');
  const [orgName, setOrgName] = useState("Brotherhood'S");
  const [orgNameBn, setOrgNameBn] = useState("Brotherhood'S");
  const [estYear, setEstYear] = useState('');
  const [monthlyFee, setMonthlyFee] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!firebaseUser) {
    return (
      <div className="p-6 text-center space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-400">{t('signInRequiredBody')}</p>
        <button
          onClick={() => navigate('login')}
          className="min-h-[44px] px-5 rounded-xl bg-emerald-800 text-white text-sm font-semibold"
        >
          {t('login')}
        </button>
      </div>
    );
  }

  if (bootstrapInitialized === true) {
    return (
      <div className="p-6 text-center space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-400">{t('bootstrapAlreadyDone')}</p>
        <button
          onClick={() => navigate('home')}
          className="min-h-[44px] px-5 rounded-xl bg-emerald-800 text-white text-sm font-semibold"
        >
          {t('back')}
        </button>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await bootstrapSuperAdmin({
        uid: firebaseUser.uid,
        email: firebaseUser.email || '',
        fullName,
        mobile,
        bloodGroup,
        orgName,
        orgNameBn,
        estYear,
        monthlyFee: Number(monthlyFee) || 0,
      });
      await Promise.all([refreshProfile(), refreshSettings()]);
      showToast(t('bootstrapSuccess'), 'success');
      navigate('admin');
    } catch (err) {
      showToast(formatFriendlyError(err, lang, 'Bootstrap failed.'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="p-5 pb-10 space-y-5">
      <div className="rounded-3xl bg-emerald-royal-gradient p-5 text-white space-y-2">
        <div className="w-11 h-11 rounded-2xl bg-amber-400/20 flex items-center justify-center">
          <Shield className="w-5 h-5 text-amber-300" />
        </div>
        <h1 className="text-lg font-bold">{t('bootstrapTitle')}</h1>
        <p className="text-xs text-emerald-100 leading-relaxed">{t('bootstrapSubtitle')}</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <input
          required
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          placeholder={t('fullName')}
          className="w-full min-h-[46px] px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm"
        />
        <input
          required
          value={mobile}
          onChange={(e) => setMobile(e.target.value)}
          placeholder={t('mobileNumber')}
          className="w-full min-h-[46px] px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm"
        />
        <select
          value={bloodGroup}
          onChange={(e) => setBloodGroup(e.target.value as BloodGroup)}
          className="w-full min-h-[46px] px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm"
        >
          {BLOOD_GROUPS.map((bg) => (
            <option key={bg} value={bg}>{bg}</option>
          ))}
        </select>
        <input
          required
          value={orgName}
          onChange={(e) => setOrgName(e.target.value)}
          placeholder="Organization Name (English)"
          className="w-full min-h-[46px] px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm"
        />
        <input
          value={orgNameBn}
          onChange={(e) => setOrgNameBn(e.target.value)}
          placeholder="Organization Name (Bangla)"
          className="w-full min-h-[46px] px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm"
        />
        <input
          value={estYear}
          onChange={(e) => setEstYear(e.target.value)}
          placeholder="Established Year (e.g. 2024)"
          className="w-full min-h-[46px] px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm"
        />
        <div className="space-y-1">
          <input
            type="number"
            min="0"
            value={monthlyFee}
            onChange={(e) => setMonthlyFee(e.target.value)}
            placeholder={
              lang === 'bn'
                ? 'ডিফল্ট মাসিক চাঁদা (ঐচ্ছিক, সাধারণত ০ রাখুন)'
                : 'Default Reference Rate (optional, usually leave 0)'
            }
            className="w-full min-h-[46px] px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm"
          />
          <p className="text-[11px] text-slate-500 dark:text-slate-400 px-1">
            {lang === 'bn'
              ? 'কোনো মাস স্বয়ংক্রিয়ভাবে বকেয়া হবে না। মিটিংয়ের পর অ্যাডমিন প্যানেল → কিস্তি সময়সূচি থেকে মাস নির্ধারণ করুন।'
              : 'No month is auto-charged. Publish specific billing months later from Admin → Fee Rules.'}
          </p>
        </div>
        <button
          type="submit"
          disabled={submitting}
          className="w-full min-h-[48px] rounded-2xl bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold"
        >
          {submitting ? t('loading') : t('claimSuperAdmin')}
        </button>
      </form>
    </div>
  );
}
