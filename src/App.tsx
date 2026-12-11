import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { collection, doc, limit, onSnapshot, query, where } from 'firebase/firestore';
import { AdminDashboard } from './components/AdminDashboard';
import { AdminLoginGate } from './components/AdminLoginGate';
import { AuthGate, OnboardingCard, VerifyEmailGate } from './components/AuthGate';
import { ColorPredictionArena } from './components/ColorPredictionArena';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ProfileView } from './components/ProfileView';
import { OfflineIndicator } from './components/PWAInstallButton';
import { ReferralsView } from './components/ReferralsView';
import { TopNav, type AppTab } from './components/TopNav';
import { WalletView } from './components/WalletView';
import {
  auth,
  db,
  handleFirestoreError,
  logOut,
  OperationType,
  registerWithEmail,
  reloadAuthUser,
  resetUserPassword,
  sendVerificationEmail,
  signInWithEmail,
  signInWithGoogle,
  testConnection,
} from './lib/firebase';
import {
  checkIsAdminUser,
  ensureUserProfile,
  fetchSiteSettings,
} from './lib/firestoreService';
import { BOOTSTRAP_ADMIN_EMAIL, DEFAULT_SITE_SETTINGS, normalizeSiteSettings } from './lib/gameEngine';
import type {
  BetRecord,
  CommissionRecord,
  SiteSettings,
  TransactionRecord,
  UserProfile,
  WalletRequest,
} from './types';

const PENDING_REG_KEY_PREFIX = 'chromapulse_pending_reg_';

interface PendingRegistrationMeta {
  username?: string;
  displayName?: string;
  referralCode?: string;
}

function readPendingRegistrationMeta(uid: string): PendingRegistrationMeta | undefined {
  try {
    const raw = sessionStorage.getItem(`${PENDING_REG_KEY_PREFIX}${uid}`);
    if (!raw) return undefined;
    return JSON.parse(raw) as PendingRegistrationMeta;
  } catch {
    return undefined;
  }
}

function writePendingRegistrationMeta(uid: string, meta: PendingRegistrationMeta): void {
  try {
    sessionStorage.setItem(`${PENDING_REG_KEY_PREFIX}${uid}`, JSON.stringify(meta));
  } catch {
    // ignore storage errors
  }
}

function clearPendingRegistrationMeta(uid: string): void {
  try {
    sessionStorage.removeItem(`${PENDING_REG_KEY_PREFIX}${uid}`);
  } catch {
    // ignore storage errors
  }
}

function AppShell() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [isEmailVerified, setIsEmailVerified] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [siteSettings, setSiteSettings] = useState<SiteSettings>(DEFAULT_SITE_SETTINGS);
  const [activeTab, setActiveTab] = useState<AppTab>('arena');
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);

  const [checkingVerification, setCheckingVerification] = useState(false);
  const [verifyMessage, setVerifyMessage] = useState<string | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const [userBets, setUserBets] = useState<BetRecord[]>([]);
  const [walletRequests, setWalletRequests] = useState<WalletRequest[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [commissions, setCommissions] = useState<CommissionRecord[]>([]);
  const [pendingAdminCount, setPendingAdminCount] = useState(0);

  // Capture optional ?ref=CODE query param for onboarding
  const [urlReferralCode] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const params = new URLSearchParams(window.location.search);
    return (params.get('ref') || '').trim().toUpperCase().slice(0, 24);
  });

  const bootstrapVerifiedUser = useCallback(async (u: FirebaseUser) => {
    setLoadingProfile(true);
    setAuthError(null);
    try {
      const [settings, adminStatus] = await Promise.all([
        fetchSiteSettings(),
        checkIsAdminUser(u),
      ]);
      setSiteSettings(settings);
      setIsAdmin(adminStatus);
      const pendingMeta = readPendingRegistrationMeta(u.uid);
      const profile = await ensureUserProfile(u, settings.welcomeBonus, pendingMeta);
      clearPendingRegistrationMeta(u.uid);
      setUserProfile(profile);
    } catch (err) {
      console.error('Bootstrap error:', err);
      setAuthError(err instanceof Error ? err.message : 'Unable to initialize your profile.');
    } finally {
      setLoadingProfile(false);
    }
  }, []);

  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, async (u) => {
      setFirebaseUser(u);
      setIsEmailVerified(Boolean(u?.emailVerified));
      setAuthReady(true);

      if (!u) {
        setUserProfile(null);
        setIsAdmin(false);
        setAdminToken(null);
        setUserBets([]);
        setWalletRequests([]);
        setTransactions([]);
        setCommissions([]);
        setPendingAdminCount(0);
        setVerifyMessage(null);
        setVerifyError(null);
        return;
      }

      if (!u.emailVerified) {
        setUserProfile(null);
        setIsAdmin(false);
        setAdminToken(null);
        setLoadingProfile(false);
        return;
      }

      await bootstrapVerifiedUser(u);
    });
    return unsub;
  }, [bootstrapVerifiedUser]);

  // Real-time listeners gated on authReady && firebaseUser && isEmailVerified
  useEffect(() => {
    if (!authReady || !firebaseUser || !isEmailVerified) return;
    const uid = firebaseUser.uid;

    const unsubUser = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as UserProfile;
          setUserProfile(data);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`)
    );

    const ownerAdmin =
      (firebaseUser.email || '').toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase() &&
      Boolean(firebaseUser.emailVerified);
    setIsAdmin(ownerAdmin);
    if (!ownerAdmin && activeTab === 'admin') {
      setActiveTab('arena');
    }

    const unsubSettings = onSnapshot(
      doc(db, 'siteSettings', 'global'),
      (snap) => {
        if (snap.exists()) {
          setSiteSettings(normalizeSiteSettings(snap.data() as SiteSettings));
        }
      },
      () => {
        // Fallback silently to default settings if not created yet
      }
    );

    const unsubBets = onSnapshot(
      query(collection(db, 'bets'), where('userId', '==', uid), limit(60)),
      (snap) => {
        const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BetRecord, 'id'>) }));
        rows.sort((a, b) => {
          const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
          const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
          return tb - ta;
        });
        setUserBets(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'bets')
    );

    const unsubReqs = onSnapshot(
      query(collection(db, 'walletRequests'), where('userId', '==', uid), limit(50)),
      (snap) => {
        const rows = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<WalletRequest, 'id'>),
        }));
        rows.sort((a, b) => {
          const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
          const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
          return tb - ta;
        });
        setWalletRequests(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'walletRequests')
    );

    const unsubTx = onSnapshot(
      query(collection(db, 'transactions'), where('userId', '==', uid), limit(60)),
      (snap) => {
        const rows = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<TransactionRecord, 'id'>),
        }));
        rows.sort((a, b) => {
          const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
          const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
          return tb - ta;
        });
        setTransactions(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'transactions')
    );

    const unsubComm = onSnapshot(
      query(collection(db, 'commissions'), where('referrerUid', '==', uid), limit(60)),
      (snap) => {
        const rows = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<CommissionRecord, 'id'>),
        }));
        rows.sort((a, b) => {
          const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
          const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
          return tb - ta;
        });
        setCommissions(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'commissions')
    );

    return () => {
      unsubUser();
      unsubSettings();
      unsubBets();
      unsubReqs();
      unsubTx();
      unsubComm();
    };
  }, [authReady, firebaseUser, isEmailVerified]);

  // Listen to pending wallet requests count for admin badge
  useEffect(() => {
    if (!authReady || !firebaseUser || !isEmailVerified || !isAdmin) {
      setPendingAdminCount(0);
      return;
    }
    const unsub = onSnapshot(
      query(collection(db, 'walletRequests'), where('status', '==', 'pending'), limit(50)),
      (snap) => setPendingAdminCount(snap.size),
      () => setPendingAdminCount(0)
    );
    return unsub;
  }, [authReady, firebaseUser, isEmailVerified, isAdmin]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setIsSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in was cancelled or failed.');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleEmailSignIn = async (email: string, password: string) => {
    setAuthError(null);
    setIsSigningIn(true);
    try {
      await signInWithEmail(email, password);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Email sign-in failed.');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleEmailRegister = async (params: {
    username: string;
    displayName: string;
    email: string;
    password: string;
    referralCode: string;
  }) => {
    setAuthError(null);
    setIsSigningIn(true);
    try {
      const cred = await registerWithEmail({
        email: params.email,
        password: params.password,
        displayName: params.displayName,
      });
      writePendingRegistrationMeta(cred.user.uid, {
        username: params.username,
        displayName: params.displayName,
        referralCode: params.referralCode,
      });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Account registration failed.');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleCheckVerified = async () => {
    setCheckingVerification(true);
    setVerifyError(null);
    setVerifyMessage(null);
    try {
      const refreshed = await reloadAuthUser();
      if (refreshed?.emailVerified) {
        await refreshed.getIdToken(true);
        setIsEmailVerified(true);
        await bootstrapVerifiedUser(refreshed);
      } else {
        setVerifyError('Email is not verified yet. Please click the link sent to your inbox.');
      }
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Unable to check verification status.');
    } finally {
      setCheckingVerification(false);
    }
  };

  const handleResendVerification = async () => {
    setCheckingVerification(true);
    setVerifyError(null);
    setVerifyMessage(null);
    try {
      await sendVerificationEmail();
      setVerifyMessage('A fresh verification link was sent to your inbox.');
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Unable to resend verification email.');
    } finally {
      setCheckingVerification(false);
    }
  };

  if (!authReady || (firebaseUser && isEmailVerified && loadingProfile && !userProfile)) {
    return (
      <div className="min-h-screen bg-[#0B0F19] text-slate-300 flex items-center justify-center p-6">
        <div className="text-sm font-medium">Loading {siteSettings.siteName}...</div>
      </div>
    );
  }

  if (firebaseUser && !isEmailVerified) {
    return (
      <VerifyEmailGate
        siteName={siteSettings.siteName}
        email={firebaseUser.email || ''}
        onCheckVerified={handleCheckVerified}
        onResend={handleResendVerification}
        onSignOut={() => logOut()}
        checking={checkingVerification}
        message={verifyMessage}
        error={verifyError}
      />
    );
  }

  if (!firebaseUser || !userProfile) {
    return (
      <AuthGate
        siteSettings={siteSettings}
        onGoogleSignIn={handleGoogleSignIn}
        onEmailSignIn={handleEmailSignIn}
        onEmailRegister={handleEmailRegister}
        onResetPassword={resetUserPassword}
        initialReferralCode={urlReferralCode}
        isSigningIn={isSigningIn}
        authError={authError}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#0B0F19] text-slate-100 pb-24 md:pb-12">
      <TopNav
        siteName={siteSettings.siteName}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        walletBalance={userProfile.walletBalance}
        isAdmin={isAdmin}
        onSignOut={() => logOut()}
        pendingAdminCount={pendingAdminCount}
      />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {!userProfile.profileCompleted ? (
          <OnboardingCard
            user={userProfile}
            initialReferralCode={urlReferralCode}
            onCompleted={() => setActiveTab('arena')}
          />
        ) : (
          <>
            {activeTab === 'arena' && (
              <ColorPredictionArena
                user={userProfile}
                siteSettings={siteSettings}
                userBets={userBets}
                onGoToWallet={() => setActiveTab('wallet')}
              />
            )}
            {activeTab === 'wallet' && (
              <WalletView
                user={userProfile}
                siteSettings={siteSettings}
                walletRequests={walletRequests}
                transactions={transactions}
              />
            )}
            {activeTab === 'referrals' && (
              <ReferralsView
                user={userProfile}
                siteSettings={siteSettings}
                commissions={commissions}
              />
            )}
            {activeTab === 'profile' && <ProfileView user={userProfile} isAdmin={isAdmin} />}
            {activeTab === 'admin' && isAdmin && (
              adminToken ? (
                <AdminDashboard
                  currentUser={userProfile}
                  siteSettings={siteSettings}
                  onLockAdmin={async () => {
                    const tok = adminToken;
                    setAdminToken(null);
                    if (tok) {
                      try {
                        await fetch('/api/admin-lock/logout', {
                          method: 'POST',
                          headers: { Authorization: `Bearer ${tok}` },
                        });
                      } catch {
                        // ignore logout network errors
                      }
                    }
                  }}
                />
              ) : (
                <AdminLoginGate onUnlocked={(token) => setAdminToken(token)} />
              )
            )}
          </>
        )}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
      <OfflineIndicator />
    </ErrorBoundary>
  );
}
