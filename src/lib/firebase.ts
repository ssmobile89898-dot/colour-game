import { deleteApp, getApp, getApps, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  linkWithCredential,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

export function mapAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled yet in Firebase Console (Authentication → Sign-in method → Email/Password → Enable).';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Double-check your credentials and try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email address already exists.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/unauthorized-domain': {
      const host =
        typeof window !== 'undefined' && window.location?.hostname
          ? window.location.hostname
          : 'this domain';
      return `Google Sign-In is blocked because "${host}" is not in Firebase Authorized Domains. Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains, or sign in with Email & Password below.`;
    }
    case 'auth/popup-blocked':
      return 'The Google sign-in popup was blocked by your browser. Please allow popups for this site or use Email & Password below.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in was cancelled. Try again or sign in with Email & Password below.';
    case 'auth/requires-recent-login':
      return 'For security, please sign out and sign back in before changing your password.';
    default:
      return err instanceof Error ? err.message : 'Authentication failed.';
  }
}

export async function signInWithGoogle() {
  try {
    return await signInWithPopup(auth, googleAuthProvider);
  } catch (err) {
    throw new Error(mapAuthError(err));
  }
}

export async function signInWithEmail(email: string, password: string) {
  try {
    return await signInWithEmailAndPassword(auth, email.trim(), password);
  } catch (err) {
    throw new Error(mapAuthError(err));
  }
}

export async function registerWithEmail(params: {
  email: string;
  password: string;
  displayName: string;
}) {
  try {
    const cred = await createUserWithEmailAndPassword(auth, params.email.trim(), params.password);
    if (params.displayName.trim()) {
      await updateProfile(cred.user, { displayName: params.displayName.trim().slice(0, 80) });
    }
    await sendEmailVerification(cred.user);
    return cred;
  } catch (err) {
    throw new Error(mapAuthError(err));
  }
}

export async function sendVerificationEmail(): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('No signed-in user found.');
  }
  try {
    await sendEmailVerification(auth.currentUser);
  } catch (err) {
    throw new Error(mapAuthError(err));
  }
}

export async function reloadAuthUser() {
  if (!auth.currentUser) return null;
  await auth.currentUser.reload();
  return auth.currentUser;
}

export async function resetUserPassword(email: string): Promise<void> {
  try {
    await sendPasswordResetEmail(auth, email.trim());
  } catch (err) {
    throw new Error(mapAuthError(err));
  }
}

export async function changeUserPassword(newPassword: string): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('You must be signed in to update your password.');
  }
  try {
    await updatePassword(auth.currentUser, newPassword);
  } catch (err) {
    throw new Error(mapAuthError(err));
  }
}

export function hasPasswordProvider(): boolean {
  return Boolean(auth.currentUser?.providerData.some((p) => p.providerId === 'password'));
}

export async function verifyCurrentUserPassword(password: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('You must be signed in to verify your password.');
  }
  try {
    const credential = EmailAuthProvider.credential(user.email, password);
    await reauthenticateWithCredential(user, credential);
  } catch (err) {
    throw new Error(mapAuthError(err));
  }
}

export async function linkCurrentUserPassword(password: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('You must be signed in to set a password.');
  }
  try {
    if (hasPasswordProvider()) {
      await updatePassword(user, password);
      return;
    }
    const credential = EmailAuthProvider.credential(user.email, password);
    await linkWithCredential(user, credential);
  } catch (err) {
    throw new Error(mapAuthError(err));
  }
}

export async function createAuthUserAsAdmin(params: {
  email: string;
  password: string;
  displayName: string;
}): Promise<{ uid: string; email: string }> {
  const appName = `AdminUserCreator_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const secondaryApp = initializeApp(firebaseConfig, appName);
  const secondaryAuth = getAuth(secondaryApp);
  try {
    const cred = await createUserWithEmailAndPassword(
      secondaryAuth,
      params.email.trim(),
      params.password
    );
    if (params.displayName.trim()) {
      await updateProfile(cred.user, { displayName: params.displayName.trim().slice(0, 80) });
    }
    try {
      await sendEmailVerification(cred.user);
    } catch {
      // Verification email dispatch failure should not abort account creation
    }
    return {
      uid: cred.user.uid,
      email: cred.user.email || params.email.trim(),
    };
  } catch (err) {
    throw new Error(mapAuthError(err));
  } finally {
    try {
      await signOut(secondaryAuth);
    } catch {
      // ignore cleanup signOut errors
    }
    try {
      await deleteApp(secondaryApp);
    } catch {
      // ignore cleanup deleteApp errors
    }
  }
}

export const logOut = () => signOut(auth);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Firestore client is offline. Check Firebase configuration.');
      return false;
    }
    // Permission denied means server responded (connection is healthy)
    return true;
  }
}
