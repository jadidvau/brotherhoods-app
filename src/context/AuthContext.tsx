import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, isFirebaseConfigured } from '../config/firebase';
import { CONSENT_VERSION } from '../constants/consent';
import { DEFAULT_POLICY_SETTINGS, RULES_VERSION } from '../constants/policy';
import { resolvePolicy } from '../utils/policyUtils';
import type {
  BloodGroup,
  Language,
  OrganizationSettings,
  PaymentMethodsSettings,
  PolicySettings,
  ThemeMode,
  UserProfile,
} from '../types';
import { isAdminRole, isManagerRole, mobileToAuthEmail, normalizeMobile } from '../utils/format';
import { LANG_STORAGE_KEY, useLanguage } from './LanguageContext';
import { THEME_STORAGE_KEY, useTheme } from './ThemeContext';
import { logoutOneSignalUser } from '../services/oneSignalService';

interface RegisterPayload {
  fullName: string;
  fatherName: string;
  mobile: string;
  email?: string;
  bloodGroup: BloodGroup;
  presentAddress: string;
  permanentAddress: string;
  password: string;
  photoUrl?: string | null;
  consentAccepted: boolean;
  consentLanguage: Language;
  linkedOwnerPhone?: string;
  accountGroupTag?: string;
  isAdditionalId?: boolean;
}

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  isAdmin: boolean;
  isManager: boolean;
  isFinanceOfficer: boolean;
  isActiveMember: boolean;
  authReady: boolean;
  bootstrapInitialized: boolean | null;
  orgSettings: OrganizationSettings | null;
  paymentSettings: PaymentMethodsSettings | null;
  policySettings: PolicySettings;
  unreadNotifications: number;
  refreshSettings: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  loginWithIdentifier: (identifier: string, password: string) => Promise<void>;
  loginWithGoogle: () => Promise<'signed_in' | 'needs_consent'>;
  completeGoogleRegistration: (consentAccepted: boolean, consentLanguage: Language) => Promise<void>;
  registerApplicant: (payload: RegisterPayload) => Promise<User>;
  acknowledgeRules: () => Promise<void>;
  sendReset: (emailOrMobile: string) => Promise<void>;
  savePreferences: (prefs: { lang?: Language; theme?: ThemeMode }) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  firebaseUser: null,
  profile: null,
  isAdmin: false,
  isManager: false,
  isFinanceOfficer: false,
  isActiveMember: false,
  authReady: false,
  bootstrapInitialized: null,
  orgSettings: null,
  paymentSettings: null,
  policySettings: DEFAULT_POLICY_SETTINGS,
  unreadNotifications: 0,
  refreshSettings: async () => {},
  refreshProfile: async () => {},
  loginWithIdentifier: async () => {},
  loginWithGoogle: async () => 'signed_in',
  completeGoogleRegistration: async () => {},
  registerApplicant: async () => {
    throw new Error('Auth not ready');
  },
  acknowledgeRules: async () => {},
  sendReset: async () => {},
  savePreferences: async () => {},
  logout: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { setLang } = useLanguage();
  const { setTheme } = useTheme();

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isAdminDoc, setIsAdminDoc] = useState(false);
  const [authReady, setAuthReady] = useState(!isFirebaseConfigured);
  const [bootstrapInitialized, setBootstrapInitialized] = useState<boolean | null>(null);
  const [orgSettings, setOrgSettings] = useState<OrganizationSettings | null>(null);
  const [paymentSettings, setPaymentSettings] = useState<PaymentMethodsSettings | null>(null);
  const [policySettings, setPolicySettings] = useState<PolicySettings>(DEFAULT_POLICY_SETTINGS);
  const [unreadNotifications, setUnreadNotifications] = useState(0);

  const loadBootstrapAndOrg = useCallback(async () => {
    if (!db) return;
    try {
      const [bootSnap, orgSnap] = await Promise.all([
        getDoc(doc(db, 'app_config', 'bootstrap')),
        getDoc(doc(db, 'settings', 'organization')),
      ]);
      setBootstrapInitialized(bootSnap.exists() && bootSnap.data()?.initialized === true);
      setOrgSettings(orgSnap.exists() ? (orgSnap.data() as OrganizationSettings) : null);
    } catch {
      // Keep null safely on offline/initial boot
    }
  }, []);

  const loadPaymentSettings = useCallback(async () => {
    if (!db || !auth?.currentUser) return;
    try {
      const snap = await getDoc(doc(db, 'settings', 'payment_methods'));
      setPaymentSettings(snap.exists() ? (snap.data() as PaymentMethodsSettings) : null);
    } catch {
      setPaymentSettings(null);
    }
  }, []);

  const loadUserProfile = useCallback(
    async (user: User) => {
      if (!db) return;
      try {
        const [uSnap, aSnap] = await Promise.all([
          getDoc(doc(db, 'users', user.uid)),
          getDoc(doc(db, 'admins', user.uid)),
        ]);
        setIsAdminDoc(aSnap.exists());
        if (uSnap.exists()) {
          const data = uSnap.data() as UserProfile;
          setProfile(data);
          let hasLocalLang = false;
          let hasLocalTheme = false;
          try {
            hasLocalLang = localStorage.getItem(LANG_STORAGE_KEY) === 'en' || localStorage.getItem(LANG_STORAGE_KEY) === 'bn';
            hasLocalTheme = localStorage.getItem(THEME_STORAGE_KEY) === 'light' || localStorage.getItem(THEME_STORAGE_KEY) === 'dark';
          } catch {
            // ignore storage errors
          }
          if (!hasLocalLang && data.preferences?.lang) setLang(data.preferences.lang);
          if (!hasLocalTheme && data.preferences?.theme) setTheme(data.preferences.theme);
        } else {
          setProfile(null);
        }
      } catch {
        setProfile(null);
      }
    },
    [setLang, setTheme]
  );

  useEffect(() => {
    if (!isFirebaseConfigured || !auth || !db) {
      setAuthReady(true);
      return;
    }
    const firestore = db;
    let settled = false;
    const markReady = () => {
      if (!settled) {
        settled = true;
        setAuthReady(true);
      }
    };

    // Hard 5-second fallback so the loading screen can never hang indefinitely
    const bootTimeout = window.setTimeout(markReady, 5000);

    void loadBootstrapAndOrg();

    const unsubOrg = onSnapshot(
      doc(firestore, 'settings', 'organization'),
      (snap) => {
        setOrgSettings(snap.exists() ? (snap.data() as OrganizationSettings) : null);
      },
      () => {}
    );

    const unsubPolicy = onSnapshot(
      doc(firestore, 'settings', 'policy'),
      (snap) => {
        setPolicySettings(
          snap.exists() ? resolvePolicy(snap.data() as Partial<PolicySettings>) : DEFAULT_POLICY_SETTINGS
        );
      },
      () => setPolicySettings(DEFAULT_POLICY_SETTINGS)
    );

    const unsubAuth = onAuthStateChanged(
      auth,
      async (user) => {
        setFirebaseUser(user);
        if (user) {
          // Race profile/payment load against a 4.5s timeout so slow Firestore never locks the app
          await Promise.race([
            Promise.all([loadUserProfile(user), loadPaymentSettings()]),
            new Promise<void>((resolve) => window.setTimeout(resolve, 4500)),
          ]);
          // Fire-and-forget presence update (never blocks authReady)
          void setDoc(
            doc(firestore, 'presence', user.uid),
            { uid: user.uid, online: true, lastSeen: serverTimestamp() },
            { merge: true }
          ).catch(() => {});
        } else {
          setProfile(null);
          setIsAdminDoc(false);
          setPaymentSettings(null);
          setUnreadNotifications(0);
        }
        window.clearTimeout(bootTimeout);
        markReady();
      },
      () => {
        window.clearTimeout(bootTimeout);
        markReady();
      }
    );

    return () => {
      window.clearTimeout(bootTimeout);
      unsubOrg();
      unsubPolicy();
      unsubAuth();
    };
  }, [loadBootstrapAndOrg, loadPaymentSettings, loadUserProfile]);

  // Listen to unread personal notifications
  useEffect(() => {
    if (!db || !firebaseUser?.uid) {
      setUnreadNotifications(0);
      return;
    }
    const q = query(
      collection(db, 'notifications'),
      where('targetUid', '==', firebaseUser.uid),
      where('read', '==', false),
      limit(30)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setUnreadNotifications(snap.size);
      },
      () => {}
    );
    return () => unsub();
  }, [firebaseUser?.uid]);

  const isAdmin =
    isAdminDoc ||
    isAdminRole(profile?.role) ||
    Boolean(
      firebaseUser?.emailVerified &&
        firebaseUser?.email === 'shareyourthoughtssendmail@gmail.com'
    );

  const isManager = !isAdmin && isManagerRole(profile?.role) && profile?.status === 'active';
  const isFinanceOfficer = isAdmin || isManager;
  const isActiveMember = isAdmin || profile?.status === 'active';

  const loginWithIdentifier = async (identifier: string, password: string) => {
    if (!auth) throw new Error('Firebase Auth not configured.');
    const trimmed = identifier.trim();
    let email = trimmed;

    if (!trimmed.includes('@')) {
      if (trimmed.toUpperCase().startsWith('BH-') && db) {
        // Lookup public member ID is non-PII; users email lookup requires sign-in, so guide clearly
        const q = query(
          collection(db, 'public_members'),
          where('memberId', '==', trimmed.toUpperCase()),
          limit(1)
        );
        const snap = await getDocs(q);
        if (snap.empty) {
          throw new Error('Member ID not found. Please sign in with your Mobile Number or Email.');
        }
        throw new Error('Please sign in with your registered Mobile Number or Email address.');
      }
      email = mobileToAuthEmail(normalizeMobile(trimmed));
    }

    await signInWithEmailAndPassword(auth, email, password);
  };

  const loginWithGoogle = async (): Promise<'signed_in' | 'needs_consent'> => {
    if (!auth || !db) throw new Error('Firebase Auth not configured.');
    const provider = new GoogleAuthProvider();
    const cred = await signInWithPopup(auth, provider);
    const user = cred.user;
    const uSnap = await getDoc(doc(db, 'users', user.uid));
    if (!uSnap.exists()) {
      setFirebaseUser(user);
      setProfile(null);
      return 'needs_consent';
    }
    await loadUserProfile(user);
    return 'signed_in';
  };

  const completeGoogleRegistration = async (
    consentAccepted: boolean,
    consentLanguage: Language
  ): Promise<void> => {
    if (!auth?.currentUser || !db) throw new Error('Firebase Auth not configured.');
    if (!consentAccepted) {
      throw new Error('You must accept the Member e-Consent Declaration.');
    }
    const user = auth.currentUser;
    const fullName = (user.displayName || user.email?.split('@')[0] || 'Member').trim().slice(0, 120);
    const phone = (user.phoneNumber || 'Not provided').trim().slice(0, 32);

    await setDoc(doc(db, 'users', user.uid), {
      uid: user.uid,
      fullName,
      mobile: phone,
      email: user.email || '',
      bloodGroup: 'O+',
      photoUrl: user.photoURL || null,
      status: 'pending',
      role: 'applicant',
      designation: null,
      bloodDonation: { available: false, lastDonatedDate: null, sharePhonePublic: false },
      preferences: { lang: consentLanguage, theme: 'light' },
      consent: {
        accepted: true,
        version: CONSENT_VERSION,
        acceptedAt: serverTimestamp(),
        language: consentLanguage,
        fullName,
        phone,
      },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'public_members', user.uid), {
      uid: user.uid,
      fullName,
      photoUrl: user.photoURL || null,
      bloodGroup: 'O+',
      status: 'pending',
      role: 'applicant',
      bloodAvailable: false,
      updatedAt: serverTimestamp(),
    });
    await loadUserProfile(user);
  };

  const registerApplicant = async (payload: RegisterPayload): Promise<User> => {
    if (!auth || !db) throw new Error('Firebase not configured.');
    if (!payload.consentAccepted) {
      throw new Error('You must accept the Member e-Consent Declaration.');
    }
    const cleanMobile = normalizeMobile(payload.mobile);
    const cleanName = payload.fullName.trim().slice(0, 120);
    const cleanEmail = payload.email?.trim() || '';
    const cleanLinkedPhone = payload.linkedOwnerPhone?.trim().slice(0, 32) || null;
    const cleanGroupTag = payload.accountGroupTag?.trim().slice(0, 64) || null;

    // Support Multi-ID Membership (Rule 7): if registering an extra ID with same phone and no separate email,
    // generate a unique alias auth email so Firebase Auth allows the second membership account cleanly.
    let authEmail = cleanEmail ? cleanEmail : mobileToAuthEmail(cleanMobile);
    if (!cleanEmail && payload.isAdditionalId) {
      const slug = (cleanGroupTag || String(Date.now()).slice(-4))
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 12) || String(Date.now()).slice(-4);
      authEmail = `${cleanMobile}+${slug}@brotherhoods.app`;
    }

    const cred = await createUserWithEmailAndPassword(auth, authEmail, payload.password);
    const user = cred.user;

    await setDoc(doc(db, 'users', user.uid), {
      uid: user.uid,
      fullName: cleanName,
      fatherName: payload.fatherName.trim().slice(0, 120),
      mobile: cleanMobile,
      email: cleanEmail || (payload.isAdditionalId ? authEmail : ''),
      bloodGroup: payload.bloodGroup,
      presentAddress: payload.presentAddress.trim().slice(0, 400),
      permanentAddress: payload.permanentAddress.trim().slice(0, 400),
      photoUrl: payload.photoUrl || null,
      status: 'pending',
      role: 'applicant',
      designation: null,
      linkedOwnerPhone: cleanLinkedPhone,
      accountGroupTag: cleanGroupTag,
      rulesAcceptedVersion: RULES_VERSION,
      rulesAcceptedAt: serverTimestamp(),
      joinedAt: serverTimestamp(),
      bloodDonation: { available: false, lastDonatedDate: null, sharePhonePublic: false },
      preferences: { lang: payload.consentLanguage, theme: 'light' },
      consent: {
        accepted: true,
        version: CONSENT_VERSION,
        acceptedAt: serverTimestamp(),
        language: payload.consentLanguage,
        fullName: cleanName,
        phone: cleanMobile,
      },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'public_members', user.uid), {
      uid: user.uid,
      fullName: cleanName,
      photoUrl: payload.photoUrl || null,
      bloodGroup: payload.bloodGroup,
      status: 'pending',
      role: 'applicant',
      bloodAvailable: false,
      areaName: payload.presentAddress.trim().slice(0, 80),
      updatedAt: serverTimestamp(),
    });

    await loadUserProfile(user);
    return user;
  };

  const sendReset = async (emailOrMobile: string) => {
    if (!auth) throw new Error('Firebase Auth not configured.');
    const target = emailOrMobile.trim();
    if (!target.includes('@')) {
      throw new Error('Please enter your registered email address to receive a password reset link.');
    }
    await sendPasswordResetEmail(auth, target);
  };

  const logout = async () => {
    if (!auth) return;
    try {
      void logoutOneSignalUser();
    } catch {
      // ignore
    }
    if (db && firebaseUser?.uid) {
      try {
        await updateDoc(doc(db, 'presence', firebaseUser.uid), {
          online: false,
          lastSeen: serverTimestamp(),
        });
      } catch {
        // ignore
      }
    }
    await signOut(auth);
  };

  const savePreferences = useCallback(
    async (prefs: { lang?: Language; theme?: ThemeMode }) => {
      if (!db || !auth?.currentUser) return;
      const uid = auth.currentUser.uid;
      try {
        const nextPrefs = {
          lang: prefs.lang ?? (profile?.preferences?.lang || 'en'),
          theme: prefs.theme ?? (profile?.preferences?.theme || 'light'),
        };
        await updateDoc(doc(db, 'users', uid), {
          preferences: nextPrefs,
          updatedAt: serverTimestamp(),
        });
        setProfile((prev) => (prev ? { ...prev, preferences: nextPrefs } : prev));
      } catch {
        // non-fatal; localStorage already updated
      }
    },
    [profile?.preferences?.lang, profile?.preferences?.theme]
  );

  const acknowledgeRules = useCallback(async () => {
    if (!db || !auth?.currentUser) throw new Error('Please sign in first.');
    const uid = auth.currentUser.uid;
    await updateDoc(doc(db, 'users', uid), {
      rulesAcceptedVersion: RULES_VERSION,
      rulesAcceptedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    setProfile((prev) =>
      prev ? { ...prev, rulesAcceptedVersion: RULES_VERSION, rulesAcceptedAt: new Date().toISOString() } : prev
    );
  }, []);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        isAdmin,
        isManager,
        isFinanceOfficer,
        isActiveMember,
        authReady,
        bootstrapInitialized,
        orgSettings,
        paymentSettings,
        policySettings,
        unreadNotifications,
        refreshSettings: async () => {
          await Promise.all([loadBootstrapAndOrg(), loadPaymentSettings()]);
        },
        refreshProfile: async () => {
          if (auth?.currentUser) {
            await loadUserProfile(auth.currentUser);
          }
        },
        loginWithIdentifier,
        loginWithGoogle,
        completeGoogleRegistration,
        registerApplicant,
        acknowledgeRules,
        sendReset,
        savePreferences,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
