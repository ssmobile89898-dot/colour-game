import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AtSign,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Plus,
  Search,
  Settings,
  Sliders,
  UserPlus,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  computeBetPayout,
  formatCurrency,
  formatTimestamp,
  getExpectedWinningColor,
  getRoundClockInfo,
  ROOM_CONFIGS,
  roundCurrency,
} from '../lib/gameEngine';
import {
  adminCreateUserAccount,
  adminProcessWalletRequest,
  adminSetRoundResult,
  adminUpdateUserAccount,
  ensureInitialAdminWalletSeed,
  saveSiteSettings,
} from '../lib/firestoreService';
import type {
  BetRecord,
  GameRound,
  RoomType,
  SiteSettings,
  UserProfile,
  WalletRequest,
} from '../types';

interface AdminDashboardProps {
  currentUser: UserProfile;
  siteSettings: SiteSettings;
  onLockAdmin?: () => void;
}

type AdminSubTab = 'rounds' | 'users' | 'wallet' | 'settings';

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  currentUser,
  siteSettings,
  onLockAdmin,
}) => {
  const [subTab, setSubTab] = useState<AdminSubTab>('rounds');
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [allRequests, setAllRequests] = useState<WalletRequest[]>([]);
  const [allBets, setAllBets] = useState<BetRecord[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Game & Result Management state
  const [roomType, setRoomType] = useState<RoomType>('1m');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [selectedWinNumber, setSelectedWinNumber] = useState<number>(5);
  const [activeRoundDoc, setActiveRoundDoc] = useState<GameRound | null>(null);
  const [savingRound, setSavingRound] = useState(false);

  // User balance adjustment & add user inline state
  const [adjustingUser, setAdjustingUser] = useState<UserProfile | null>(null);
  const [adjustDelta, setAdjustDelta] = useState<string>('100');
  const [adjustReason, setAdjustReason] = useState<string>('Admin manual adjustment');
  const [savingUserAction, setSavingUserAction] = useState<string | null>(null);
  const [showAddUserForm, setShowAddUserForm] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewUserPassword, setShowNewUserPassword] = useState(false);
  const [newInitialBalance, setNewInitialBalance] = useState<string>(() =>
    String(Math.min(25, Math.max(10, siteSettings.welcomeBonus || 25)))
  );
  const [creatingUser, setCreatingUser] = useState(false);

  // Admin Wallet quick top-up state
  const [adminTopUpAmount, setAdminTopUpAmount] = useState<string>('50000');
  const [addingAdminFunds, setAddingAdminFunds] = useState(false);
  const adminSeedRanRef = useRef(false);

  // Wallet request note state
  const [adminNotes, setAdminNotes] = useState<Record<string, string>>({});
  const [processingReqId, setProcessingReqId] = useState<string | null>(null);

  // Site settings form state
  const [settingsForm, setSettingsForm] = useState<SiteSettings>(() => ({
    ...siteSettings,
    welcomeBonus: Math.min(25, Math.max(0, siteSettings.welcomeBonus)),
  }));
  const [savingSettings, setSavingSettings] = useState(false);

  useEffect(() => {
    setSettingsForm({
      ...siteSettings,
      welcomeBonus: Math.min(25, Math.max(0, siteSettings.welcomeBonus)),
    });
  }, [siteSettings]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (adminSeedRanRef.current) return;
    adminSeedRanRef.current = true;
    ensureInitialAdminWalletSeed(currentUser, 50000)
      .then((credited) => {
        if (credited) {
          setFeedback({
            type: 'success',
            message: `${formatCurrency(50000)} credited to your Admin Wallet.`,
          });
        }
      })
      .catch(() => {
        // Non-fatal if already credited or concurrent
      });
  }, [currentUser.uid]);

  // Live admin listeners
  useEffect(() => {
    const unsubUsers = onSnapshot(
      collection(db, 'users'),
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as UserProfile);
        rows.sort((a, b) => b.walletBalance - a.walletBalance);
        setAllUsers(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'users')
    );

    const unsubReqs = onSnapshot(
      collection(db, 'walletRequests'),
      (snap) => {
        const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WalletRequest, 'id'>) }));
        rows.sort((a, b) => {
          if (a.status === 'pending' && b.status !== 'pending') return -1;
          if (a.status !== 'pending' && b.status === 'pending') return 1;
          return 0;
        });
        setAllRequests(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'walletRequests')
    );

    const unsubBets = onSnapshot(
      collection(db, 'bets'),
      (snap) => {
        const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BetRecord, 'id'>) }));
        setAllBets(rows.slice(0, 150));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'bets')
    );

    return () => {
      unsubUsers();
      unsubReqs();
      unsubBets();
    };
  }, []);

  const roundInfo = useMemo(() => getRoundClockInfo(roomType, nowMs), [roomType, nowMs]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const snap = await getDoc(doc(db, 'rounds', roundInfo.roundId));
        if (!cancelled) {
          setActiveRoundDoc(snap.exists() ? (snap.data() as GameRound) : null);
        }
      } catch {
        if (!cancelled) setActiveRoundDoc(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [roundInfo.roundId]);

  const activeRoundBets = useMemo(
    () => allBets.filter((b) => b.roundId === roundInfo.roundId),
    [allBets, roundInfo.roundId]
  );

  // Compute exposure per number 0-9 for the current round
  const exposureByNumber = useMemo(() => {
    const totalStake = activeRoundBets.reduce((sum, b) => sum + b.amount, 0);
    return Array.from({ length: 10 }, (_, num) => {
      const totalPayout = activeRoundBets.reduce(
        (sum, b) => sum + computeBetPayout(b.selectionType, b.selectionValue, b.amount, num),
        0
      );
      return {
        num,
        color: getExpectedWinningColor(num),
        totalPayout: roundCurrency(totalPayout),
        netHouse: roundCurrency(totalStake - totalPayout),
      };
    });
  }, [activeRoundBets]);

  const colorVolumes = useMemo(() => {
    const sums = { green: 0, violet: 0, red: 0, numbers: 0 };
    for (const b of activeRoundBets) {
      if (b.selectionType === 'color') {
        if (b.selectionValue === 'green') sums.green += b.amount;
        else if (b.selectionValue === 'violet') sums.violet += b.amount;
        else if (b.selectionValue === 'red') sums.red += b.amount;
      } else {
        sums.numbers += b.amount;
      }
    }
    return sums;
  }, [activeRoundBets]);

  const handleSaveRoundResult = async (immediateSettle: boolean) => {
    setFeedback(null);
    setSavingRound(true);
    try {
      await adminSetRoundResult(roundInfo, selectedWinNumber, immediateSettle);
      const refreshed = await getDoc(doc(db, 'rounds', roundInfo.roundId));
      setActiveRoundDoc(refreshed.exists() ? (refreshed.data() as GameRound) : null);
      setFeedback({
        type: 'success',
        message: immediateSettle
          ? `Round ${roundInfo.periodNumber} immediately settled to #${selectedWinNumber} (${getExpectedWinningColor(selectedWinNumber)}).`
          : `Round ${roundInfo.periodNumber} scheduled to draw #${selectedWinNumber} when the countdown finishes.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to save round outcome.',
      });
    } finally {
      setSavingRound(false);
    }
  };

  const handleToggleUserStatus = async (u: UserProfile) => {
    setSavingUserAction(u.uid);
    setFeedback(null);
    try {
      const nextStatus = u.status === 'active' ? 'suspended' : 'active';
      await adminUpdateUserAccount(u, { status: nextStatus });
      setFeedback({
        type: 'success',
        message: `${u.displayName} is now ${nextStatus}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to update user status.',
      });
    } finally {
      setSavingUserAction(null);
    }
  };

  const handleApplyBalanceAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustingUser) return;
    const delta = Number(adjustDelta);
    if (!Number.isFinite(delta) || delta === 0) {
      setFeedback({ type: 'error', message: 'Enter a non-zero numeric adjustment.' });
      return;
    }
    setSavingUserAction(adjustingUser.uid);
    setFeedback(null);
    try {
      await adminUpdateUserAccount(adjustingUser, {
        balanceDelta: delta,
        adjustmentReason: adjustReason,
      });
      setFeedback({
        type: 'success',
        message: `Adjusted ${adjustingUser.displayName} wallet by ${formatCurrency(delta)}.`,
      });
      setAdjustingUser(null);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to adjust balance.',
      });
    } finally {
      setSavingUserAction(null);
    }
  };

  const handleAddAdminWallet = async (amountToAdd: number) => {
    const cleanAmount = roundCurrency(amountToAdd);
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
      setFeedback({ type: 'error', message: 'Enter a valid ₹ amount greater than 0.' });
      return;
    }
    setAddingAdminFunds(true);
    setFeedback(null);
    try {
      await adminUpdateUserAccount(currentUser, {
        balanceDelta: cleanAmount,
        adjustmentReason: `Admin wallet top-up (+${formatCurrency(cleanAmount)})`,
      });
      setFeedback({
        type: 'success',
        message: `Added ${formatCurrency(cleanAmount)} to your Admin Wallet.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to add funds to Admin Wallet.',
      });
    } finally {
      setAddingAdminFunds(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (newPassword.length < 6) {
      setFeedback({ type: 'error', message: 'Password must be at least 6 characters long.' });
      return;
    }
    const parsedBalance = Math.max(0, Number(newInitialBalance) || 0);
    setCreatingUser(true);
    try {
      const created = await adminCreateUserAccount({
        username: newUsername,
        displayName: newDisplayName || newUsername,
        email: newEmail,
        password: newPassword,
        initialBalance: parsedBalance,
      });
      setFeedback({
        type: 'success',
        message: `Created account @${created.username} (${created.email}) with ${formatCurrency(created.walletBalance)} balance. A verification link was sent to their inbox.`,
      });
      setNewUsername('');
      setNewDisplayName('');
      setNewEmail('');
      setNewPassword('');
      setNewInitialBalance(String(Math.min(25, Math.max(10, siteSettings.welcomeBonus || 25))));
      setShowAddUserForm(false);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to create user account.',
      });
    } finally {
      setCreatingUser(false);
    }
  };

  const handleWalletDecision = async (req: WalletRequest, decision: 'approved' | 'rejected') => {
    setProcessingReqId(req.id);
    setFeedback(null);
    try {
      await adminProcessWalletRequest(req, decision, adminNotes[req.id] || '');
      setFeedback({
        type: 'success',
        message: `${req.type === 'deposit' ? 'Deposit' : 'Withdrawal'} for ${req.userDisplayName} (${formatCurrency(req.amount)}) marked ${decision}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to process wallet request.',
      });
    } finally {
      setProcessingReqId(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setFeedback(null);
    try {
      await saveSiteSettings(
        {
          siteName: settingsForm.siteName.trim() || 'Colour Games',
          tagline: settingsForm.tagline.trim(),
          minBet: Math.max(1, Number(settingsForm.minBet)),
          maxBet: Math.max(Number(settingsForm.minBet), Number(settingsForm.maxBet)),
          minDeposit: Math.max(1, Number(settingsForm.minDeposit)),
          minWithdrawal: Math.max(1, Number(settingsForm.minWithdrawal)),
          welcomeBonus: Math.min(25, Math.max(0, Number(settingsForm.welcomeBonus))),
          referralCommissionRate: Math.min(0.1, Math.max(0, Number(settingsForm.referralCommissionRate))),
          maintenanceMode: Boolean(settingsForm.maintenanceMode),
          announcement: settingsForm.announcement.trim(),
          updatedBy: currentUser.uid,
        },
        currentUser.uid
      );
      setFeedback({ type: 'success', message: 'Site settings saved and applied across all clients.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to save site settings.',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return allUsers;
    return allUsers.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        (u.username || '').toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.referralCode.toLowerCase().includes(q)
    );
  }, [allUsers, userSearch]);

  const totalLiquidity = allUsers.reduce((sum, u) => sum + u.walletBalance, 0);
  const pendingReqs = allRequests.filter((r) => r.status === 'pending');
  const totalBetVolume = allBets.reduce((sum, b) => sum + b.amount, 0);

  const mins = String(Math.floor(roundInfo.remainingSec / 60)).padStart(2, '0');
  const secs = String(roundInfo.remainingSec % 60).padStart(2, '0');

  return (
    <div className="space-y-6">
      {/* Admin KPI Strip with Admin Wallet */}
      <section className="grid grid-cols-2 lg:grid-cols-6 gap-4">
        <div className="col-span-2 bg-[#111827] border border-emerald-800/60 rounded-2xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs text-emerald-400 font-medium flex items-center gap-1.5">
                <Wallet className="w-3.5 h-3.5" />
                <span>Admin Wallet</span>
              </div>
              <div className="text-2xl font-bold font-mono text-white mt-1 tabular-nums">
                {formatCurrency(currentUser.walletBalance)}
              </div>
            </div>
            <button
              type="button"
              disabled={addingAdminFunds}
              onClick={() => handleAddAdminWallet(50000)}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-xs font-semibold text-white inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>₹50,000</span>
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAddAdminWallet(Number(adminTopUpAmount));
            }}
            className="flex items-center gap-2"
          >
            <input
              type="number"
              min={1}
              step="1"
              required
              value={adminTopUpAmount}
              onChange={(e) => setAdminTopUpAmount(e.target.value)}
              placeholder="Amount in ₹"
              className="flex-1 min-w-0 px-3 py-1.5 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-xs font-mono text-white"
            />
            <button
              type="submit"
              disabled={addingAdminFunds}
              className="min-h-[34px] px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors"
            >
              {addingAdminFunds ? 'Adding...' : 'Add ₹'}
            </button>
          </form>
        </div>

        <div className="bg-[#111827] border border-slate-800 rounded-2xl p-5 space-y-1">
          <div className="text-xs text-slate-400">Registered Users</div>
          <div className="text-2xl font-bold font-mono text-white tabular-nums">{allUsers.length}</div>
        </div>
        <div className="bg-[#111827] border border-slate-800 rounded-2xl p-5 space-y-1">
          <div className="text-xs text-slate-400">Platform Liquidity</div>
          <div className="text-2xl font-bold font-mono text-emerald-400 tabular-nums">
            {formatCurrency(totalLiquidity)}
          </div>
        </div>
        <div className="bg-[#111827] border border-slate-800 rounded-2xl p-5 space-y-1">
          <div className="text-xs text-slate-400">Pending Queue</div>
          <div className="text-2xl font-bold font-mono text-amber-400 tabular-nums">{pendingReqs.length}</div>
        </div>
        <div className="bg-[#111827] border border-slate-800 rounded-2xl p-5 space-y-1">
          <div className="text-xs text-slate-400">Tracked Volume</div>
          <div className="text-2xl font-bold font-mono text-white tabular-nums">
            {formatCurrency(totalBetVolume)}
          </div>
        </div>
      </section>

      {/* Admin Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 p-1.5 rounded-2xl bg-[#111827] border border-slate-800 w-fit">
          {[
            { id: 'rounds', label: 'Rounds & Results', icon: <Sliders className="w-4 h-4" /> },
            { id: 'users', label: `Users (${allUsers.length})`, icon: <Users className="w-4 h-4" /> },
            {
              id: 'wallet',
              label: `Wallet Queue (${pendingReqs.length})`,
              icon: <Wallet className="w-4 h-4" />,
            },
            { id: 'settings', label: 'Site Settings', icon: <Settings className="w-4 h-4" /> },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSubTab(tab.id as AdminSubTab);
                setFeedback(null);
              }}
              className={`min-h-[40px] px-4 py-2 rounded-xl text-xs sm:text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap transition-colors ${
                subTab === tab.id ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {onLockAdmin && (
          <button
            type="button"
            onClick={onLockAdmin}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#111827] border border-slate-800 hover:border-slate-700 text-xs font-medium text-slate-300 hover:text-white inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Lock Admin</span>
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs sm:text-sm flex items-start gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-950/50 border-emerald-800/70 text-emerald-200'
              : 'bg-rose-950/50 border-rose-800/70 text-rose-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* SUB-TAB 1: Game & Result Management */}
      {subTab === 'rounds' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-7 bg-[#111827] border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="inline-flex items-center p-1 rounded-xl bg-[#0B0F19] border border-slate-800">
                {(['30s', '1m', '3m', '5m'] as RoomType[]).map((rt) => (
                  <button
                    key={rt}
                    type="button"
                    onClick={() => setRoomType(rt)}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      roomType === rt ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {ROOM_CONFIGS[rt].label}
                  </button>
                ))}
              </div>
              <div className="text-right">
                <div className="text-xs text-slate-400 font-mono">{roundInfo.periodNumber}</div>
                <div className="text-xl font-bold font-mono text-white">
                  {mins}:{secs}
                </div>
              </div>
            </div>

            {/* Live Round Bet Exposure */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl bg-[#0B0F19] border border-slate-800">
                <div className="text-[11px] text-emerald-400">Green Pool</div>
                <div className="text-base font-bold font-mono text-white mt-0.5">
                  {formatCurrency(colorVolumes.green)}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#0B0F19] border border-slate-800">
                <div className="text-[11px] text-violet-400">Violet Pool</div>
                <div className="text-base font-bold font-mono text-white mt-0.5">
                  {formatCurrency(colorVolumes.violet)}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#0B0F19] border border-slate-800">
                <div className="text-[11px] text-rose-400">Red Pool</div>
                <div className="text-base font-bold font-mono text-white mt-0.5">
                  {formatCurrency(colorVolumes.red)}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#0B0F19] border border-slate-800">
                <div className="text-[11px] text-slate-400">Exact Number Pool</div>
                <div className="text-base font-bold font-mono text-white mt-0.5">
                  {formatCurrency(colorVolumes.numbers)}
                </div>
              </div>
            </div>

            {/* Outcome Exposure Table 0-9 */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-300">
                Select Winning Number (0–9) · Payout Liability Preview
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                {exposureByNumber.map((item) => {
                  const selected = selectedWinNumber === item.num;
                  return (
                    <button
                      key={item.num}
                      type="button"
                      onClick={() => setSelectedWinNumber(item.num)}
                      className={`p-3 rounded-xl border text-left transition-all ${
                        selected
                          ? 'bg-emerald-950/60 border-emerald-500 ring-1 ring-emerald-500'
                          : 'bg-[#0B0F19] border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-lg font-bold font-mono text-white">#{item.num}</span>
                        <span className="text-[10px] text-slate-400 capitalize">{item.color}</span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 mt-1">
                        Payout: {formatCurrency(item.totalPayout)}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {activeRoundDoc && (
              <div className="p-3 rounded-xl bg-[#0B0F19] border border-slate-800 text-xs text-slate-300 flex items-center justify-between">
                <span>
                  Current Override/Result: <strong className="font-mono text-white">#{activeRoundDoc.winningNumber}</strong> ({activeRoundDoc.winningColor})
                </span>
                <span className="capitalize text-emerald-400">
                  {activeRoundDoc.status} · {activeRoundDoc.settledBy}
                </span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                disabled={savingRound}
                onClick={() => handleSaveRoundResult(false)}
                className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold transition-colors"
              >
                {savingRound ? 'Saving...' : `Schedule #${selectedWinNumber} for Draw End`}
              </button>
              <button
                type="button"
                disabled={savingRound}
                onClick={() => handleSaveRoundResult(true)}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-white text-xs sm:text-sm font-medium transition-colors"
              >
                Settle Immediately
              </button>
            </div>
          </section>

          {/* Active Round Bets Feed */}
          <section className="lg:col-span-5 bg-[#111827] border border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <h2 className="text-base font-semibold text-white font-display">
                Current Round Wagers
              </h2>
              <span className="text-xs text-slate-400">{activeRoundBets.length} bets</span>
            </div>
            <div className="divide-y divide-slate-800/70 max-h-[460px] overflow-y-auto">
              {activeRoundBets.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-400">
                  No wagers placed in this active period yet.
                </div>
              ) : (
                activeRoundBets.map((bet) => (
                  <div key={bet.id} className="px-5 py-3 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-medium text-white">{bet.userDisplayName}</div>
                      <div className="text-slate-400 uppercase mt-0.5">
                        {bet.selectionType === 'number' ? `Number #${bet.selectionValue}` : bet.selectionValue}
                      </div>
                    </div>
                    <div className="text-right font-mono font-semibold text-emerald-400">
                      {formatCurrency(bet.amount)}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* SUB-TAB 2: User Management */}
      {subTab === 'users' && (
        <div className="space-y-4">
          {adjustingUser && (
            <form
              onSubmit={handleApplyBalanceAdjust}
              className="bg-[#111827] border border-emerald-700/60 rounded-2xl p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">
                  Adjust Wallet Balance — {adjustingUser.displayName} ({formatCurrency(adjustingUser.walletBalance)})
                </h3>
                <button
                  type="button"
                  onClick={() => setAdjustingUser(null)}
                  className="text-xs text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="number"
                  step="0.01"
                  required
                  value={adjustDelta}
                  onChange={(e) => setAdjustDelta(e.target.value)}
                  placeholder="Amount (+100 or -50)"
                  className="px-3.5 py-2 rounded-xl bg-[#0B0F19] border border-slate-800 text-sm font-mono text-white"
                />
                <input
                  type="text"
                  required
                  maxLength={140}
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  placeholder="Audit note"
                  className="px-3.5 py-2 rounded-xl bg-[#0B0F19] border border-slate-800 text-sm text-white sm:col-span-2"
                />
              </div>
              <button
                type="submit"
                disabled={savingUserAction === adjustingUser.uid}
                className="min-h-[40px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white"
              >
                Apply Adjustment
              </button>
            </form>
          )}

          {showAddUserForm && (
            <form
              onSubmit={handleCreateUser}
              className="bg-[#111827] border border-emerald-700/60 rounded-2xl p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-4 border-b border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-semibold text-white font-display">
                    Add User with Username & Password
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Creates a Firebase Auth login and Firestore wallet profile without signing you out.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddUserForm(false)}
                  className="text-xs text-slate-400 hover:text-white"
                >
                  Close
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Username</label>
                  <div className="relative">
                    <AtSign className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      maxLength={32}
                      value={newUsername}
                      onChange={(e) =>
                        setNewUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))
                      }
                      placeholder="player_01"
                      className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm font-mono text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Display Name
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={newDisplayName}
                    onChange={(e) => setNewDisplayName(e.target.value)}
                    placeholder="Player Name"
                    className="w-full px-3.5 py-2 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Email Address
                  </label>
                  <input
                    type="email"
                    required
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="player@example.com"
                    className="w-full px-3.5 py-2 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Password</label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showNewUserPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Min 6 characters"
                      className="w-full pl-9 pr-9 py-2 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewUserPassword((p) => !p)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                      aria-label={showNewUserPassword ? 'Hide password' : 'Show password'}
                    >
                      {showNewUserPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Initial Balance (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    value={newInitialBalance}
                    onChange={(e) => setNewInitialBalance(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm font-mono text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Role</label>
                  <div className="px-3.5 py-2 rounded-xl bg-[#0B0F19] border border-slate-800 text-sm text-slate-400">
                    Player (Owner-locked Admin)
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3 pt-1">
                <button
                  type="submit"
                  disabled={creatingUser}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-xs sm:text-sm font-semibold text-white inline-flex items-center gap-2 transition-colors"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{creatingUser ? 'Creating User...' : 'Create User Account'}</span>
                </button>
              </div>
            </form>
          )}

          <section className="bg-[#111827] border border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4">
              <h2 className="text-base font-semibold text-white font-display">User Accounts</h2>
              <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
                <div className="relative flex-1 sm:w-64">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search @username, name, email..."
                    className="w-full pl-9 pr-3.5 py-2 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-xs text-white"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddUserForm((prev) => !prev)}
                  className="min-h-[38px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{showAddUserForm ? 'Hide Form' : 'Add User'}</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#0B0F19]/60 text-xs text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="px-5 py-3 font-medium">User</th>
                    <th className="px-5 py-3 font-medium text-right">Balance</th>
                    <th className="px-5 py-3 font-medium text-right">Wagered / Won</th>
                    <th className="px-5 py-3 font-medium">Status · Role</th>
                    <th className="px-5 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {filteredUsers.map((u) => (
                    <tr key={u.uid} className="hover:bg-slate-800/30 transition-colors">
                      <td className="px-5 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-white">{u.displayName}</span>
                          {u.username && (
                            <span className="text-[11px] font-mono text-emerald-400">
                              @{u.username}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400">{u.email}</div>
                        <div className="text-[11px] font-mono text-slate-500">Ref: {u.referralCode}</div>
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-xs font-semibold text-emerald-400">
                        {formatCurrency(u.walletBalance)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-xs text-slate-300">
                        <div>{formatCurrency(u.totalWagered)}</div>
                        <div className="text-slate-500">{formatCurrency(u.totalWon)}</div>
                      </td>
                      <td className="px-5 py-3 text-xs">
                        <span className={u.status === 'active' ? 'text-emerald-400' : 'text-rose-400'}>
                          {u.status === 'active' ? 'Active' : 'Suspended'}
                        </span>
                        <span className="text-slate-500 mx-1.5">·</span>
                        <span className="text-slate-300 capitalize">{u.role}</span>
                      </td>
                      <td className="px-5 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setAdjustingUser(u)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-white transition-colors"
                          >
                            Adjust ₹
                          </button>
                          <button
                            type="button"
                            disabled={savingUserAction === u.uid}
                            onClick={() => handleToggleUserStatus(u)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 transition-colors"
                          >
                            {u.status === 'active' ? 'Suspend' : 'Activate'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* SUB-TAB 3: Wallet & Transaction Management */}
      {subTab === 'wallet' && (
        <section className="bg-[#111827] border border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
            <h2 className="text-base font-semibold text-white font-display">
              Deposit & Withdrawal Queue
            </h2>
            <span className="text-xs text-slate-400">{allRequests.length} total requests</span>
          </div>

          <div className="overflow-x-auto">
            {allRequests.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                No wallet requests submitted yet.
              </div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="bg-[#0B0F19]/60 text-xs text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="px-5 py-3 font-medium">Player</th>
                    <th className="px-5 py-3 font-medium">Type · Method</th>
                    <th className="px-5 py-3 font-medium">Reference / Address</th>
                    <th className="px-5 py-3 font-medium text-right">Amount</th>
                    <th className="px-5 py-3 font-medium">Status / Decision</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {allRequests.map((req) => (
                    <tr key={req.id} className="hover:bg-slate-800/30 transition-colors">
                      <td className="px-5 py-3">
                        <div className="text-xs font-semibold text-white">{req.userDisplayName}</div>
                        <div className="text-[11px] text-slate-400">{req.userEmail}</div>
                        <div className="text-[11px] text-slate-500">{formatTimestamp(req.createdAt)}</div>
                      </td>
                      <td className="px-5 py-3">
                        <div className="text-xs font-semibold text-white capitalize">{req.type}</div>
                        <div className="text-[11px] text-slate-400">{req.method}</div>
                      </td>
                      <td className="px-5 py-3">
                        <div className="text-xs font-mono text-slate-200 max-w-[200px] truncate">
                          {req.accountDetails}
                        </div>
                        {req.status === 'pending' && (
                          <input
                            type="text"
                            maxLength={120}
                            value={adminNotes[req.id] || ''}
                            onChange={(e) =>
                              setAdminNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                            }
                            placeholder="Optional admin note..."
                            className="mt-1.5 w-full px-2.5 py-1 rounded-lg bg-[#0B0F19] border border-slate-800 text-[11px] text-white"
                          />
                        )}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-xs font-semibold text-white">
                        {formatCurrency(req.amount)}
                      </td>
                      <td className="px-5 py-3">
                        {req.status === 'pending' ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={processingReqId === req.id}
                              onClick={() => handleWalletDecision(req, 'approved')}
                              className="min-h-[34px] px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white transition-colors"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={processingReqId === req.id}
                              onClick={() => handleWalletDecision(req, 'rejected')}
                              className="min-h-[34px] px-3 py-1 rounded-lg bg-rose-900/70 hover:bg-rose-800 text-xs font-medium text-rose-100 transition-colors"
                            >
                              Reject
                            </button>
                          </div>
                        ) : req.status === 'approved' ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Approved
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-400">
                            <XCircle className="w-3.5 h-3.5" />
                            Rejected
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}

      {/* SUB-TAB 4: Site Settings */}
      {subTab === 'settings' && (
        <section className="max-w-3xl bg-[#111827] border border-slate-800 rounded-2xl p-6 space-y-5">
          <div className="border-b border-slate-800 pb-4">
            <h2 className="text-base font-semibold text-white font-display">Platform & Game Settings</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Customize site branding, betting limits, welcome bonus, referral commission rate, and maintenance status.
            </p>
          </div>

          <form onSubmit={handleSaveSettings} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Site Name</label>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={settingsForm.siteName}
                  onChange={(e) => setSettingsForm({ ...settingsForm, siteName: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Tagline</label>
                <input
                  type="text"
                  maxLength={140}
                  value={settingsForm.tagline}
                  onChange={(e) => setSettingsForm({ ...settingsForm, tagline: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 text-sm text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Min Bet (₹)</label>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  value={settingsForm.minBet}
                  onChange={(e) => setSettingsForm({ ...settingsForm, minBet: Number(e.target.value) })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 text-sm font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Max Bet (₹)</label>
                <input
                  type="number"
                  min={1}
                  max={1000000}
                  value={settingsForm.maxBet}
                  onChange={(e) => setSettingsForm({ ...settingsForm, maxBet: Number(e.target.value) })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 text-sm font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Min Deposit (₹)</label>
                <input
                  type="number"
                  min={1}
                  value={settingsForm.minDeposit}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, minDeposit: Number(e.target.value) })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 text-sm font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Min Withdraw (₹)</label>
                <input
                  type="number"
                  min={1}
                  value={settingsForm.minWithdrawal}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, minWithdrawal: Number(e.target.value) })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 text-sm font-mono text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Welcome Bonus Cap (₹0 – ₹25; auto-awards ₹10–₹25)
                </label>
                <input
                  type="number"
                  min={0}
                  max={25}
                  value={settingsForm.welcomeBonus}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, welcomeBonus: Number(e.target.value) })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 text-sm font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Referral Commission Rate (0 – 10%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={10}
                  step="0.5"
                  value={roundCurrency(settingsForm.referralCommissionRate * 100)}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      referralCommissionRate: Math.min(10, Math.max(0, Number(e.target.value))) / 100,
                    })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 text-sm font-mono text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Live Announcement Banner
              </label>
              <input
                type="text"
                maxLength={240}
                value={settingsForm.announcement}
                onChange={(e) => setSettingsForm({ ...settingsForm, announcement: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 text-sm text-white"
              />
            </div>

            <label className="flex items-center gap-3 p-3.5 rounded-xl bg-[#0B0F19] border border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={settingsForm.maintenanceMode}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, maintenanceMode: e.target.checked })
                }
                className="w-4 h-4 accent-emerald-500"
              />
              <div>
                <div className="text-sm font-medium text-white">Enable Maintenance Mode</div>
                <div className="text-xs text-slate-400">
                  Temporarily pauses new wagers across all rooms while keeping admin controls active.
                </div>
              </div>
            </label>

            <button
              type="submit"
              disabled={savingSettings}
              className="min-h-[44px] px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-semibold transition-colors"
            >
              {savingSettings ? 'Saving Settings...' : 'Save Site Settings'}
            </button>
          </form>
        </section>
      )}
    </div>
  );
};
