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
import type {
  BloodGroup,
  OrganizationSettings,
  PaymentMethodsSettings,
  UserProfile,
} from '../types';
import { isAdminRole, mobileToAuthEmail, normalizeMobile } from '../utils/format';
import { useLanguage } from './LanguageContext';
import { useTheme } from './ThemeContext';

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
}

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  isAdmin: boolean;
  isActiveMember: boolean;
  authReady: boolean;
  bootstrapInitialized: boolean | null;
  orgSettings: OrganizationSettings | null;
  paymentSettings: PaymentMethodsSettings | null;
  unreadNotifications: number;
  refreshSettings: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  loginWithIdentifier: (identifier: string, password: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  registerApplicant: (payload: RegisterPayload) => Promise<User>;
  sendReset: (emailOrMobile: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  firebaseUser: null,
  profile: null,
  isAdmin: false,
  isActiveMember: false,
  authReady: false,
  bootstrapInitialized: null,
  orgSettings: null,
  paymentSettings: null,
  unreadNotifications: 0,
  refreshSettings: async () => {},
  refreshProfile: async () => {},
  loginWithIdentifier: async () => {},
  loginWithGoogle: async () => {},
  registerApplicant: async () => {
    throw new Error('Auth not ready');
  },
  sendReset: async () => {},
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
          if (data.preferences?.lang) setLang(data.preferences.lang);
          if (data.preferences?.theme) setTheme(data.preferences.theme);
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

    void loadBootstrapAndOrg();

    const unsubOrg = onSnapshot(
      doc(firestore, 'settings', 'organization'),
      (snap) => {
        setOrgSettings(snap.exists() ? (snap.data() as OrganizationSettings) : null);
      },
      () => {}
    );

    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        await Promise.all([loadUserProfile(user), loadPaymentSettings()]);
        try {
          await setDoc(
            doc(firestore, 'presence', user.uid),
            { uid: user.uid, online: true, lastSeen: serverTimestamp() },
            { merge: true }
          );
        } catch {
          // ignore non-fatal presence write
        }
      } else {
        setProfile(null);
        setIsAdminDoc(false);
        setPaymentSettings(null);
        setUnreadNotifications(0);
      }
      setAuthReady(true);
    });

    return () => {
      unsubOrg();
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

  const loginWithGoogle = async () => {
    if (!auth || !db) throw new Error('Firebase Auth not configured.');
    const provider = new GoogleAuthProvider();
    const cred = await signInWithPopup(auth, provider);
    const user = cred.user;
    const uSnap = await getDoc(doc(db, 'users', user.uid));
    if (!uSnap.exists()) {
      await setDoc(doc(db, 'users', user.uid), {
        uid: user.uid,
        fullName: user.displayName || user.email?.split('@')[0] || 'Member',
        mobile: user.phoneNumber || 'Not provided',
        email: user.email || '',
        bloodGroup: 'O+',
        photoUrl: user.photoURL || null,
        status: 'pending',
        role: 'applicant',
        designation: null,
        bloodDonation: { available: false, lastDonatedDate: null, sharePhonePublic: false },
        preferences: { lang: 'en', theme: 'light' },
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'public_members', user.uid), {
        uid: user.uid,
        fullName: user.displayName || user.email?.split('@')[0] || 'Member',
        photoUrl: user.photoURL || null,
        bloodGroup: 'O+',
        status: 'pending',
        role: 'applicant',
        bloodAvailable: false,
        updatedAt: serverTimestamp(),
      });
    }
    await loadUserProfile(user);
  };

  const registerApplicant = async (payload: RegisterPayload): Promise<User> => {
    if (!auth || !db) throw new Error('Firebase not configured.');
    const cleanMobile = normalizeMobile(payload.mobile);
    const authEmail = payload.email?.trim() ? payload.email.trim() : mobileToAuthEmail(cleanMobile);

    const cred = await createUserWithEmailAndPassword(auth, authEmail, payload.password);
    const user = cred.user;

    await setDoc(doc(db, 'users', user.uid), {
      uid: user.uid,
      fullName: payload.fullName.trim(),
      fatherName: payload.fatherName.trim(),
      mobile: cleanMobile,
      email: payload.email?.trim() || '',
      bloodGroup: payload.bloodGroup,
      presentAddress: payload.presentAddress.trim(),
      permanentAddress: payload.permanentAddress.trim(),
      photoUrl: payload.photoUrl || null,
      status: 'pending',
      role: 'applicant',
      designation: null,
      bloodDonation: { available: false, lastDonatedDate: null, sharePhonePublic: false },
      preferences: { lang: 'en', theme: 'light' },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'public_members', user.uid), {
      uid: user.uid,
      fullName: payload.fullName.trim(),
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

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        isAdmin,
        isActiveMember,
        authReady,
        bootstrapInitialized,
        orgSettings,
        paymentSettings,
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
        registerApplicant,
        sendReset,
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
