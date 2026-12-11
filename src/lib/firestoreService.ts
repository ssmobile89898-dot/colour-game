import type { User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  createAuthUserAsAdmin,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/^@+/, '');
}

export function isValidUsernameFormat(username: string): boolean {
  return /^[a-z0-9_]{3,32}$/.test(username);
}

export async function isUsernameAvailable(username: string, currentUid?: string): Promise<boolean> {
  const clean = normalizeUsername(username);
  if (!isValidUsernameFormat(clean)) return false;
  try {
    const snap = await getDoc(doc(db, 'usernames', clean));
    if (!snap.exists()) return true;
    const data = snap.data() as { ownerUid?: string };
    return Boolean(currentUid && data.ownerUid === currentUid);
  } catch {
    return false;
  }
}
import {
  BOOTSTRAP_ADMIN_EMAIL,
  computeBetPayout,
  computeDeterministicNumber,
  DEFAULT_SITE_SETTINGS,
  generateReferralCode,
  getExpectedWinningColor,
  normalizeSiteSettings,
  roundCurrency,
  type RoundClockInfo,
} from './gameEngine';
import type {
  BetRecord,
  CommissionRecord,
  GameRound,
  RoomType,
  SelectionType,
  SiteSettings,
  TransactionRecord,
  UserProfile,
  WalletRequest,
} from '../types';

export async function fetchSiteSettings(): Promise<SiteSettings> {
  const path = 'siteSettings/global';
  try {
    const snap = await getDoc(doc(db, 'siteSettings', 'global'));
    if (snap.exists()) {
      return normalizeSiteSettings(snap.data() as SiteSettings);
    }
    return DEFAULT_SITE_SETTINGS;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveSiteSettings(settings: Omit<SiteSettings, 'updatedAt'>, adminUid: string): Promise<void> {
  const path = 'siteSettings/global';
  try {
    await setDoc(doc(db, 'siteSettings', 'global'), {
      ...settings,
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function checkIsAdminUser(firebaseUser: FirebaseUser): Promise<boolean> {
  return (
    (firebaseUser.email || '').toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase() &&
    Boolean(firebaseUser.emailVerified)
  );
}

export async function ensureUserProfile(
  firebaseUser: FirebaseUser,
  welcomeBonusAmount: number,
  pendingMeta?: { username?: string; displayName?: string; referralCode?: string }
): Promise<UserProfile> {
  const userPath = `users/${firebaseUser.uid}`;
  try {
    const userRef = doc(db, 'users', firebaseUser.uid);
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }

    const referralCode = generateReferralCode(firebaseUser.uid);
    const displayName = (
      pendingMeta?.displayName?.trim() ||
      firebaseUser.displayName ||
      firebaseUser.email?.split('@')[0] ||
      'Player'
    ).slice(0, 80);
    const maxCap = Math.min(25, Math.max(10, Math.floor(welcomeBonusAmount)));
    const bonus =
      welcomeBonusAmount <= 0
        ? 0
        : Math.floor(Math.random() * (maxCap - 10 + 1)) + 10;

    // Reserve username if provided and valid & available
    let reservedUsername = '';
    if (pendingMeta?.username) {
      const candidate = normalizeUsername(pendingMeta.username);
      if (isValidUsernameFormat(candidate)) {
        const existingUname = await getDoc(doc(db, 'usernames', candidate));
        if (!existingUname.exists()) {
          reservedUsername = candidate;
        }
      }
    }

    // Apply optional referral code from sign-up form if valid
    let referredByUid = '';
    let referredByCode = '';
    const cleanRef = pendingMeta?.referralCode?.trim().toUpperCase() || '';
    if (cleanRef && cleanRef !== referralCode && /^[A-Z0-9]{4,24}$/.test(cleanRef)) {
      const refSnap = await getDoc(doc(db, 'referralCodes', cleanRef));
      if (refSnap.exists()) {
        const refData = refSnap.data() as { ownerUid?: string };
        if (refData.ownerUid && refData.ownerUid !== firebaseUser.uid) {
          referredByUid = refData.ownerUid;
          referredByCode = cleanRef;
        }
      }
    }

    const newUser: UserProfile = {
      uid: firebaseUser.uid,
      username: reservedUsername,
      email: firebaseUser.email || '',
      displayName,
      phone: '',
      payoutHandle: '',
      role: 'user',
      status: 'active',
      walletBalance: bonus,
      totalDeposited: 0,
      totalWithdrawn: 0,
      totalWagered: 0,
      totalWon: 0,
      totalCommission: 0,
      referralCode,
      referredByUid,
      referredByCode,
      profileCompleted: false,
      lastCreditId: '',
    };

    const batch = writeBatch(db);
    batch.set(userRef, {
      ...newUser,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (reservedUsername) {
      batch.set(doc(db, 'usernames', reservedUsername), {
        username: reservedUsername,
        ownerUid: firebaseUser.uid,
        createdAt: serverTimestamp(),
      });
    }

    const refCodeDoc = doc(db, 'referralCodes', referralCode);
    batch.set(refCodeDoc, {
      code: referralCode,
      ownerUid: firebaseUser.uid,
      displayName,
      createdAt: serverTimestamp(),
    });

    if (bonus > 0) {
      const txRef = doc(collection(db, 'transactions'));
      batch.set(txRef, {
        userId: firebaseUser.uid,
        type: 'welcome_bonus',
        amount: bonus,
        balanceAfter: bonus,
        description: 'Welcome registration bonus credited',
        referenceId: firebaseUser.uid,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return newUser;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function updateProfileSettings(
  user: UserProfile,
  updates: {
    displayName: string;
    username?: string;
    phone: string;
    payoutHandle: string;
    referralCodeInput?: string;
    markCompleted?: boolean;
  }
): Promise<{ appliedReferral: boolean; referralError?: string; usernameError?: string }> {
  const path = `users/${user.uid}`;
  let referredByUid = user.referredByUid;
  let referredByCode = user.referredByCode;
  let appliedReferral = false;

  const cleanCode = updates.referralCodeInput?.trim().toUpperCase() || '';
  if (cleanCode && !user.referredByUid) {
    if (cleanCode === user.referralCode) {
      return { appliedReferral: false, referralError: 'You cannot use your own referral code.' };
    }
    try {
      const codeSnap = await getDoc(doc(db, 'referralCodes', cleanCode));
      if (!codeSnap.exists()) {
        return { appliedReferral: false, referralError: 'Referral code not found. Leave blank or verify the code.' };
      }
      const data = codeSnap.data() as { ownerUid: string };
      if (data.ownerUid === user.uid) {
        return { appliedReferral: false, referralError: 'You cannot refer yourself.' };
      }
      referredByUid = data.ownerUid;
      referredByCode = cleanCode;
      appliedReferral = true;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `referralCodes/${cleanCode}`);
    }
  }

  const currentUsername = user.username || '';
  const hasUsernameUpdate = updates.username !== undefined;
  const nextUsername = hasUsernameUpdate ? normalizeUsername(updates.username || '') : currentUsername;

  if (hasUsernameUpdate && nextUsername !== '') {
    if (!isValidUsernameFormat(nextUsername)) {
      return {
        appliedReferral: false,
        usernameError: 'Username must be 3–32 characters using lowercase letters, numbers, or underscores.',
      };
    }
    if (nextUsername !== currentUsername) {
      try {
        const unameSnap = await getDoc(doc(db, 'usernames', nextUsername));
        if (unameSnap.exists() && (unameSnap.data() as { ownerUid?: string }).ownerUid !== user.uid) {
          return {
            appliedReferral: false,
            usernameError: `Username "@${nextUsername}" is already taken.`,
          };
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, `usernames/${nextUsername}`);
      }
    }
  }

  try {
    const batch = writeBatch(db);
    const updatePayload: Record<string, unknown> = {
      displayName: updates.displayName.trim().slice(0, 80) || user.displayName,
      phone: updates.phone.trim().slice(0, 32),
      payoutHandle: updates.payoutHandle.trim().slice(0, 120),
      profileCompleted: updates.markCompleted ?? user.profileCompleted,
      referredByUid,
      referredByCode,
      updatedAt: serverTimestamp(),
    };

    if (hasUsernameUpdate && nextUsername !== currentUsername) {
      updatePayload.username = nextUsername;
      if (currentUsername) {
        batch.delete(doc(db, 'usernames', currentUsername));
      }
      if (nextUsername) {
        batch.set(doc(db, 'usernames', nextUsername), {
          username: nextUsername,
          ownerUid: user.uid,
          createdAt: serverTimestamp(),
        });
      }
    }

    batch.update(doc(db, 'users', user.uid), updatePayload);
    await batch.commit();
    return { appliedReferral };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function placeColorBet(params: {
  user: UserProfile;
  roundInfo: RoundClockInfo;
  selectionType: SelectionType;
  selectionValue: string;
  amount: number;
  commissionRate: number;
}): Promise<string> {
  const { user, roundInfo, selectionType, selectionValue, amount, commissionRate } = params;
  const cleanAmount = roundCurrency(amount);
  const newBalance = roundCurrency(user.walletBalance - cleanAmount);
  const newWagered = roundCurrency(user.totalWagered + cleanAmount);

  if (newBalance < 0) {
    throw new Error('Insufficient wallet balance.');
  }

  const path = 'bets';
  try {
    const batch = writeBatch(db);
    const betRef = doc(collection(db, 'bets'));
    const userRef = doc(db, 'users', user.uid);
    const txRef = doc(collection(db, 'transactions'));

    batch.set(betRef, {
      userId: user.uid,
      userDisplayName: user.displayName,
      roundId: roundInfo.roundId,
      roomType: roundInfo.roomType,
      periodNumber: roundInfo.periodNumber,
      selectionType,
      selectionValue,
      amount: cleanAmount,
      status: 'pending',
      payout: 0,
      winningNumber: -1,
      createdAt: serverTimestamp(),
      settledAt: serverTimestamp(),
    });

    batch.update(userRef, {
      walletBalance: newBalance,
      totalWagered: newWagered,
      updatedAt: serverTimestamp(),
    });

    batch.set(txRef, {
      userId: user.uid,
      type: 'bet',
      amount: -cleanAmount,
      balanceAfter: newBalance,
      description: `Prediction (${roundInfo.roomType.toUpperCase()} · ${roundInfo.periodNumber}) on ${selectionValue.toUpperCase()}`,
      referenceId: betRef.id,
      createdAt: serverTimestamp(),
    });

    if (user.referredByUid && commissionRate > 0) {
      const commAmt = roundCurrency(cleanAmount * Math.min(0.1, commissionRate));
      if (commAmt > 0) {
        const commRef = doc(collection(db, 'commissions'));
        batch.set(commRef, {
          referrerUid: user.referredByUid,
          referredUid: user.uid,
          referredName: user.displayName,
          betId: betRef.id,
          betAmount: cleanAmount,
          rate: Math.min(0.1, commissionRate),
          commissionAmount: commAmt,
          status: 'unclaimed',
          createdAt: serverTimestamp(),
          claimedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
    return betRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function ensureRoundSettled(roundInfo: RoundClockInfo): Promise<GameRound | null> {
  if (Date.now() < roundInfo.endTimeMs) {
    return null;
  }
  const path = `rounds/${roundInfo.roundId}`;
  try {
    const ref = doc(db, 'rounds', roundInfo.roundId);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        const data = snap.data() as GameRound;
        if (data.status === 'scheduled') {
          await updateDoc(ref, {
            status: 'settled',
            updatedAt: serverTimestamp(),
          });
          return { ...data, status: 'settled' };
        }
        return data;
      }
    } catch {
      // Non-admin read on a non-existent round doc rejects because resource == null;
      // fall through to deterministic settlement creation via setDoc.
    }

    const winningNumber = computeDeterministicNumber(roundInfo.roundId);
    const winningColor = getExpectedWinningColor(winningNumber);
    const newRound: GameRound = {
      roundId: roundInfo.roundId,
      roomType: roundInfo.roomType,
      periodNumber: roundInfo.periodNumber,
      status: 'settled',
      winningNumber,
      winningColor,
      settledBy: 'auto',
      endTimeMs: roundInfo.endTimeMs,
    };

    await setDoc(ref, {
      ...newRound,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return newRound;
  } catch (error) {
    // Handle concurrent creation races safely by re-reading
    try {
      const retry = await getDoc(doc(db, 'rounds', roundInfo.roundId));
      if (retry.exists()) return retry.data() as GameRound;
    } catch {
      // fall through
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function settlePendingBet(user: UserProfile, bet: BetRecord, round: GameRound): Promise<'won' | 'lost'> {
  if (bet.status !== 'pending' || round.status !== 'settled') {
    return bet.status === 'won' ? 'won' : 'lost';
  }
  const payout = computeBetPayout(bet.selectionType, bet.selectionValue, bet.amount, round.winningNumber);
  const newStatus: 'won' | 'lost' = payout > 0 ? 'won' : 'lost';
  const path = `bets/${bet.id}`;

  try {
    const batch = writeBatch(db);
    const betRef = doc(db, 'bets', bet.id);

    batch.update(betRef, {
      status: newStatus,
      payout,
      winningNumber: round.winningNumber,
      settledAt: serverTimestamp(),
    });

    if (payout > 0) {
      const newBalance = roundCurrency(user.walletBalance + payout);
      const newTotalWon = roundCurrency(user.totalWon + payout);
      const userRef = doc(db, 'users', user.uid);
      const txRef = doc(collection(db, 'transactions'));

      batch.update(userRef, {
        walletBalance: newBalance,
        totalWon: newTotalWon,
        lastCreditId: bet.id,
        updatedAt: serverTimestamp(),
      });

      batch.set(txRef, {
        userId: user.uid,
        type: 'win',
        amount: payout,
        balanceAfter: newBalance,
        description: `Win payout (${bet.roomType.toUpperCase()} · ${bet.periodNumber}) #${round.winningNumber}`,
        referenceId: bet.id,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return newStatus;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function submitWalletRequest(params: {
  user: UserProfile;
  type: 'deposit' | 'withdrawal';
  amount: number;
  method: string;
  accountDetails: string;
}): Promise<string> {
  const { user, type, amount, method, accountDetails } = params;
  const cleanAmount = roundCurrency(amount);
  const path = 'walletRequests';

  if (type === 'withdrawal' && cleanAmount > user.walletBalance) {
    throw new Error('Insufficient wallet balance for withdrawal.');
  }

  try {
    const batch = writeBatch(db);
    const reqRef = doc(collection(db, 'walletRequests'));

    batch.set(reqRef, {
      userId: user.uid,
      userEmail: user.email,
      userDisplayName: user.displayName,
      type,
      amount: cleanAmount,
      method: method.trim().slice(0, 40),
      accountDetails: accountDetails.trim().slice(0, 160),
      status: 'pending',
      adminNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (type === 'withdrawal') {
      const newBalance = roundCurrency(user.walletBalance - cleanAmount);
      const userRef = doc(db, 'users', user.uid);
      const txRef = doc(collection(db, 'transactions'));

      batch.update(userRef, {
        walletBalance: newBalance,
        lastCreditId: reqRef.id,
        updatedAt: serverTimestamp(),
      });

      batch.set(txRef, {
        userId: user.uid,
        type: 'withdrawal',
        amount: -cleanAmount,
        balanceAfter: newBalance,
        description: `Withdrawal request via ${method} (Pending approval)`,
        referenceId: reqRef.id,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return reqRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function claimReferralCommission(user: UserProfile, comm: CommissionRecord): Promise<void> {
  const path = `commissions/${comm.id}`;
  try {
    const batch = writeBatch(db);
    const commRef = doc(db, 'commissions', comm.id);
    const userRef = doc(db, 'users', user.uid);
    const txRef = doc(collection(db, 'transactions'));

    const newBalance = roundCurrency(user.walletBalance + comm.commissionAmount);
    const newCommTotal = roundCurrency(user.totalCommission + comm.commissionAmount);

    batch.update(commRef, {
      status: 'claimed',
      claimedAt: serverTimestamp(),
    });

    batch.update(userRef, {
      walletBalance: newBalance,
      totalCommission: newCommTotal,
      lastCreditId: comm.id,
      updatedAt: serverTimestamp(),
    });

    batch.set(txRef, {
      userId: user.uid,
      type: 'commission',
      amount: comm.commissionAmount,
      balanceAfter: newBalance,
      description: `Referral commission from ${comm.referredName}`,
      referenceId: comm.id,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// --- Admin Operations ---

export async function adminSetRoundResult(
  roundInfo: RoundClockInfo,
  winningNumber: number,
  immediateSettle: boolean
): Promise<void> {
  const path = `rounds/${roundInfo.roundId}`;
  try {
    const ref = doc(db, 'rounds', roundInfo.roundId);
    const snap = await getDoc(ref);
    const winningColor = getExpectedWinningColor(winningNumber);
    const status = immediateSettle || Date.now() >= roundInfo.endTimeMs ? 'settled' : 'scheduled';

    if (snap.exists()) {
      await updateDoc(ref, {
        winningNumber,
        winningColor,
        settledBy: 'admin',
        status,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        roundId: roundInfo.roundId,
        roomType: roundInfo.roomType,
        periodNumber: roundInfo.periodNumber,
        status,
        winningNumber,
        winningColor,
        settledBy: 'admin',
        endTimeMs: roundInfo.endTimeMs,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function adminProcessWalletRequest(
  request: WalletRequest,
  decision: 'approved' | 'rejected',
  adminNote: string
): Promise<void> {
  const path = `walletRequests/${request.id}`;
  try {
    const userRef = doc(db, 'users', request.userId);
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) {
      throw new Error('User record not found.');
    }
    const targetUser = userSnap.data() as UserProfile;

    const batch = writeBatch(db);
    const reqRef = doc(db, 'walletRequests', request.id);

    batch.update(reqRef, {
      status: decision,
      adminNote: adminNote.trim().slice(0, 200),
      updatedAt: serverTimestamp(),
    });

    if (request.type === 'deposit' && decision === 'approved') {
      const newBalance = roundCurrency(targetUser.walletBalance + request.amount);
      const newDeposited = roundCurrency(targetUser.totalDeposited + request.amount);
      const txRef = doc(collection(db, 'transactions'));

      batch.update(userRef, {
        walletBalance: newBalance,
        totalDeposited: newDeposited,
        updatedAt: serverTimestamp(),
      });

      batch.set(txRef, {
        userId: request.userId,
        type: 'deposit',
        amount: request.amount,
        balanceAfter: newBalance,
        description: `Deposit approved (${request.method})`,
        referenceId: request.id,
        createdAt: serverTimestamp(),
      });
    } else if (request.type === 'withdrawal' && decision === 'approved') {
      const newWithdrawn = roundCurrency(targetUser.totalWithdrawn + request.amount);
      batch.update(userRef, {
        totalWithdrawn: newWithdrawn,
        updatedAt: serverTimestamp(),
      });
    } else if (request.type === 'withdrawal' && decision === 'rejected') {
      const refundedBalance = roundCurrency(targetUser.walletBalance + request.amount);
      const txRef = doc(collection(db, 'transactions'));

      batch.update(userRef, {
        walletBalance: refundedBalance,
        updatedAt: serverTimestamp(),
      });

      batch.set(txRef, {
        userId: request.userId,
        type: 'withdrawal_refund',
        amount: request.amount,
        balanceAfter: refundedBalance,
        description: `Withdrawal rejected & refunded (${adminNote || 'Admin review'})`,
        referenceId: request.id,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminUpdateUserAccount(
  targetUser: UserProfile,
  updates: {
    status?: 'active' | 'suspended';
    balanceDelta?: number;
    adjustmentReason?: string;
  }
): Promise<void> {
  const path = `users/${targetUser.uid}`;
  try {
    const batch = writeBatch(db);
    const userRef = doc(db, 'users', targetUser.uid);

    const delta = updates.balanceDelta ? roundCurrency(updates.balanceDelta) : 0;
    const newBalance = Math.max(0, roundCurrency(targetUser.walletBalance + delta));

    batch.update(userRef, {
      status: updates.status ?? targetUser.status,
      walletBalance: newBalance,
      updatedAt: serverTimestamp(),
    });

    if (delta !== 0) {
      const txRef = doc(collection(db, 'transactions'));
      batch.set(txRef, {
        userId: targetUser.uid,
        type: 'admin_adjustment',
        amount: delta,
        balanceAfter: newBalance,
        description: updates.adjustmentReason?.trim() || 'Admin balance adjustment',
        referenceId: targetUser.uid,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function ensureInitialAdminWalletSeed(
  adminUser: UserProfile,
  seedAmount: number = 50000
): Promise<boolean> {
  const seedId = `admin_seed_50000_${adminUser.uid}`;
  const path = `transactions/${seedId}`;
  try {
    const seedRef = doc(db, 'transactions', seedId);
    const seedSnap = await getDoc(seedRef);
    if (seedSnap.exists()) {
      return false;
    }

    const userRef = doc(db, 'users', adminUser.uid);
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) {
      return false;
    }
    const freshUser = userSnap.data() as UserProfile;
    const cleanSeed = roundCurrency(seedAmount);
    const newBalance = roundCurrency(freshUser.walletBalance + cleanSeed);

    const batch = writeBatch(db);
    batch.update(userRef, {
      walletBalance: newBalance,
      updatedAt: serverTimestamp(),
    });
    batch.set(seedRef, {
      userId: adminUser.uid,
      type: 'admin_adjustment',
      amount: cleanSeed,
      balanceAfter: newBalance,
      description: 'Admin wallet ₹50,000 credit',
      referenceId: adminUser.uid,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function adminCreateUserAccount(params: {
  username: string;
  displayName: string;
  email: string;
  password: string;
  initialBalance: number;
}): Promise<UserProfile> {
  const cleanUsername = normalizeUsername(params.username);
  if (!isValidUsernameFormat(cleanUsername)) {
    throw new Error('Username must be 3–32 characters (lowercase letters, numbers, underscores).');
  }
  const cleanEmail = params.email.trim();
  const cleanDisplayName = (params.displayName.trim() || cleanUsername).slice(0, 80);
  const cleanBalance = Math.max(0, roundCurrency(params.initialBalance || 0));

  // Verify username availability before creating Firebase Auth user
  const unameSnap = await getDoc(doc(db, 'usernames', cleanUsername));
  if (unameSnap.exists()) {
    throw new Error(`Username "@${cleanUsername}" is already taken.`);
  }

  const createdAuth = await createAuthUserAsAdmin({
    email: cleanEmail,
    password: params.password,
    displayName: cleanDisplayName,
  });

  const referralCode = generateReferralCode(createdAuth.uid);
  const assignedRole: 'user' | 'admin' =
    createdAuth.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase() ? 'admin' : 'user';

  const newUser: UserProfile = {
    uid: createdAuth.uid,
    username: cleanUsername,
    email: createdAuth.email,
    displayName: cleanDisplayName,
    phone: '',
    payoutHandle: '',
    role: assignedRole,
    status: 'active',
    walletBalance: cleanBalance,
    totalDeposited: 0,
    totalWithdrawn: 0,
    totalWagered: 0,
    totalWon: 0,
    totalCommission: 0,
    referralCode,
    referredByUid: '',
    referredByCode: '',
    profileCompleted: true,
    lastCreditId: '',
  };

  const path = `users/${createdAuth.uid}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', createdAuth.uid), {
      ...newUser,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'usernames', cleanUsername), {
      username: cleanUsername,
      ownerUid: createdAuth.uid,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'referralCodes', referralCode), {
      code: referralCode,
      ownerUid: createdAuth.uid,
      displayName: cleanDisplayName,
      createdAt: serverTimestamp(),
    });
    if (cleanBalance > 0) {
      const txRef = doc(collection(db, 'transactions'));
      batch.set(txRef, {
        userId: createdAuth.uid,
        type: 'admin_adjustment',
        amount: cleanBalance,
        balanceAfter: cleanBalance,
        description: 'Initial balance credited by administrator',
        referenceId: createdAuth.uid,
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return newUser;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchAllRoundsForRoom(roomType: RoomType, maxCount: number = 15): Promise<GameRound[]> {
  const path = 'rounds';
  try {
    const { getPreviousRoundInfos } = await import('./gameEngine');
    const prevInfos = getPreviousRoundInfos(roomType, maxCount);
    const docs = await Promise.all(
      prevInfos.map(async (info) => {
        try {
          const snap = await getDoc(doc(db, 'rounds', info.roundId));
          if (snap.exists()) {
            return snap.data() as GameRound;
          }
          return null;
        } catch {
          return null;
        }
      })
    );
    return docs.filter((d): d is GameRound => d !== null).sort((a, b) => b.endTimeMs - a.endTimeMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
