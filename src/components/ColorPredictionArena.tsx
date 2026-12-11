import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Diamond,
  History,
  Lock,
  Sparkles,
  Volume2,
  VolumeX,
  Wallet,
  XCircle,
} from 'lucide-react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  computeBetPayout,
  formatCurrency,
  formatDateTimeWithSeconds,
  formatTimestamp,
  getPreviousRoundInfos,
  getRoundClockInfo,
  ROOM_CONFIGS,
  roundCurrency,
} from '../lib/gameEngine';
import {
  ensureRoundSettled,
  fetchAllRoundsForRoom,
  placeColorBet,
  settlePendingBet,
} from '../lib/firestoreService';
import type {
  BetRecord,
  GameRound,
  RoomType,
  SelectionType,
  SiteSettings,
  UserProfile,
  WinningColor,
} from '../types';

interface ColorPredictionArenaProps {
  user: UserProfile;
  siteSettings: SiteSettings;
  userBets: BetRecord[];
  onGoToWallet: () => void;
}

const STAKE_PRESETS = [10, 50, 100, 500, 1000];
const NUMBERS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

function playTone(freq: number, duration: number, enabled: boolean) {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(0.04, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration);
  } catch {
    // Ignore audio context blocks
  }
}

function getNumberVisualStyle(num: number): {
  bg: string;
  label: string;
} {
  if (num === 0) {
    return {
      bg: 'bg-gradient-to-br from-rose-600 via-rose-600 to-violet-600 text-white border-rose-500/50',
      label: 'Red + Violet',
    };
  }
  if (num === 5) {
    return {
      bg: 'bg-gradient-to-br from-emerald-600 via-emerald-600 to-violet-600 text-white border-emerald-500/50',
      label: 'Green + Violet',
    };
  }
  if ([1, 3, 7, 9].includes(num)) {
    return {
      bg: 'bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border-emerald-500/40',
      label: 'Green',
    };
  }
  return {
    bg: 'bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border-rose-500/40',
    label: 'Red',
  };
}

function renderColorDotPair(color: WinningColor) {
  if (color === 'green') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
        <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
        Green
      </span>
    );
  }
  if (color === 'red') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-400">
        <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
        Red
      </span>
    );
  }
  if (color === 'green-violet') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-300">
        <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
        <span className="w-2.5 h-2.5 rounded-full bg-violet-500" />
        Green · Violet
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-300">
      <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
      <span className="w-2.5 h-2.5 rounded-full bg-violet-500" />
      Red · Violet
    </span>
  );
}

export const ColorPredictionArena: React.FC<ColorPredictionArenaProps> = ({
  user,
  siteSettings,
  userBets,
  onGoToWallet,
}) => {
  const [roomType, setRoomType] = useState<RoomType>('1m');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [selectionType, setSelectionType] = useState<SelectionType>('color');
  const [selectionValue, setSelectionValue] = useState<string>('green');
  const [stakeAmount, setStakeAmount] = useState<number>(Math.max(10, siteSettings.minBet));
  const [multiplier, setMultiplier] = useState<number>(1);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(false);
  const [placingBet, setPlacingBet] = useState<boolean>(false);
  const [settlingId, setSettlingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [recentRounds, setRecentRounds] = useState<GameRound[]>([]);
  const [loadingRounds, setLoadingRounds] = useState<boolean>(true);
  const [historyTab, setHistoryTab] = useState<'rounds' | 'bets'>('rounds');

  const lastRoundIdRef = useRef<string>('');
  const settlingInFlightRef = useRef<Set<string>>(new Set());

  const roundInfo = useMemo(() => getRoundClockInfo(roomType, nowMs), [roomType, nowMs]);
  const totalWager = roundCurrency(stakeAmount * multiplier);

  // Sync live countdown timer
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 250);
    return () => window.clearInterval(timer);
  }, []);

  // Load recent rounds for active room & backfill any missing past periods
  const loadRoomHistory = async (targetRoom: RoomType) => {
    setLoadingRounds(true);
    try {
      const prevInfos = getPreviousRoundInfos(targetRoom, 10);
      const existing = await fetchAllRoundsForRoom(targetRoom, 12);
      const existingMap = new Map(existing.map((r) => [r.roundId, r]));

      // Ensure at least the 8 most recent closed periods exist in Firestore
      const missingTop = prevInfos.slice(0, 8).filter((info) => !existingMap.has(info.roundId));
      if (missingTop.length > 0) {
        await Promise.all(missingTop.map((info) => ensureRoundSettled(info)));
        const refreshed = await fetchAllRoundsForRoom(targetRoom, 12);
        setRecentRounds(refreshed);
      } else {
        setRecentRounds(existing);
      }
    } catch (err) {
      console.error('Failed to load room history:', err);
    } finally {
      setLoadingRounds(false);
    }
  };

  useEffect(() => {
    loadRoomHistory(roomType);
  }, [roomType]);

  // Real-time Firestore listener on the latest settled rounds for instant updates
  const watchedRoundIdsKey = useMemo(
    () =>
      recentRounds
        .slice(0, 6)
        .map((r) => r.roundId)
        .join(','),
    [recentRounds]
  );

  useEffect(() => {
    if (!watchedRoundIdsKey) return;
    const ids = watchedRoundIdsKey.split(',').filter(Boolean);
    const unsubs = ids.map((rId) =>
      onSnapshot(
        doc(db, 'rounds', rId),
        (snap) => {
          if (!snap.exists()) return;
          const updated = snap.data() as GameRound;
          if (updated.roomType !== roomType) return;
          setRecentRounds((prev) => {
            const map = new Map(prev.map((item) => [item.roundId, item]));
            map.set(updated.roundId, updated);
            return Array.from(map.values()).sort((a, b) => b.endTimeMs - a.endTimeMs);
          });
        },
        () => {
          // Ignore transient listener errors
        }
      )
    );
    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [watchedRoundIdsKey, roomType]);

  // Detect round transition & auto-settle closed round + user's pending bets in real time
  useEffect(() => {
    const prevId = lastRoundIdRef.current;
    if (prevId && prevId !== roundInfo.roundId) {
      const prevInfos = getPreviousRoundInfos(roomType, 2);
      const justEnded = prevInfos.find((r) => r.roundId === prevId) || prevInfos[0];
      if (justEnded && !settlingInFlightRef.current.has(justEnded.roundId)) {
        settlingInFlightRef.current.add(justEnded.roundId);
        (async () => {
          try {
            const settled = await ensureRoundSettled(justEnded);
            if (settled) {
              setRecentRounds((prev) => {
                const map = new Map(prev.map((item) => [item.roundId, item]));
                map.set(settled.roundId, settled);
                return Array.from(map.values())
                  .sort((a, b) => b.endTimeMs - a.endTimeMs)
                  .slice(0, 12);
              });
              playTone(660, 0.16, soundEnabled);
              const pendingForRound = userBets.filter(
                (b) => b.roundId === settled.roundId && b.status === 'pending'
              );
              let netWon = 0;
              for (const bet of pendingForRound) {
                const outcome = await settlePendingBet(user, bet, settled);
                if (outcome === 'won') {
                  netWon += computeBetPayout(
                    bet.selectionType,
                    bet.selectionValue,
                    bet.amount,
                    settled.winningNumber
                  );
                }
              }
              if (pendingForRound.length > 0) {
                setFeedback({
                  type: netWon > 0 ? 'success' : 'error',
                  message:
                    netWon > 0
                      ? `Round ${settled.periodNumber} drew #${settled.winningNumber} (${settled.winningColor.toUpperCase()}). You won ${formatCurrency(netWon)}.`
                      : `Round ${settled.periodNumber} drew #${settled.winningNumber} (${settled.winningColor.toUpperCase()}). Better luck next round.`,
                });
              }
              await loadRoomHistory(roomType);
            }
          } finally {
            settlingInFlightRef.current.delete(justEnded.roundId);
          }
        })();
      }
    }
    lastRoundIdRef.current = roundInfo.roundId;
  }, [roundInfo.roundId, roomType, soundEnabled, user, userBets]);

  // Also auto-settle any older pending bets whose rounds have already ended
  useEffect(() => {
    const now = Date.now();
    const expiredPending = userBets.filter((b) => b.status === 'pending');
    if (expiredPending.length === 0) return;

    const timer = window.setTimeout(async () => {
      for (const bet of expiredPending.slice(0, 3)) {
        if (settlingInFlightRef.current.has(bet.id)) continue;
        // Parse slot index from roundId `r_{room}_{slot}`
        const parts = bet.roundId.split('_');
        const slot = Number(parts[2]);
        const rType = (parts[1] as RoomType) || bet.roomType;
        if (!Number.isFinite(slot) || !ROOM_CONFIGS[rType]) continue;
        const endMs = (slot + 1) * ROOM_CONFIGS[rType].durationSec * 1000;
        if (now >= endMs + 500) {
          settlingInFlightRef.current.add(bet.id);
          try {
            const settled = await ensureRoundSettled({
              roundId: bet.roundId,
              periodNumber: bet.periodNumber,
              roomType: rType,
              startTimeMs: slot * ROOM_CONFIGS[rType].durationSec * 1000,
              endTimeMs: endMs,
              remainingSec: 0,
              isLocked: true,
              progressPct: 100,
            });
            if (settled) {
              await settlePendingBet(user, bet, settled);
            }
          } catch (err) {
            console.error('Auto-settlement retry error:', err);
          } finally {
            settlingInFlightRef.current.delete(bet.id);
          }
        }
      }
    }, 1500);

    return () => window.clearTimeout(timer);
  }, [userBets, user]);

  const handlePlaceBet = async () => {
    setFeedback(null);
    if (user.status === 'suspended') {
      setFeedback({ type: 'error', message: 'Your account is suspended. Contact support.' });
      return;
    }
    if (siteSettings.maintenanceMode) {
      setFeedback({ type: 'error', message: 'Platform is in maintenance mode. Predictions are paused.' });
      return;
    }
    if (roundInfo.isLocked) {
      setFeedback({ type: 'error', message: 'Current period is locked for draw. Wait for the next round.' });
      return;
    }
    if (!Number.isFinite(totalWager) || totalWager < siteSettings.minBet || totalWager > siteSettings.maxBet) {
      setFeedback({
        type: 'error',
        message: `Wager must be between ${formatCurrency(siteSettings.minBet)} and ${formatCurrency(siteSettings.maxBet)}.`,
      });
      return;
    }
    if (totalWager > user.walletBalance) {
      setFeedback({ type: 'error', message: 'Insufficient wallet balance. Request a deposit to continue.' });
      return;
    }

    setPlacingBet(true);
    try {
      await placeColorBet({
        user,
        roundInfo,
        selectionType,
        selectionValue,
        amount: totalWager,
        commissionRate: siteSettings.referralCommissionRate,
      });
      playTone(520, 0.1, soundEnabled);
      setFeedback({
        type: 'success',
        message: `Prediction locked: ${formatCurrency(totalWager)} on ${selectionValue.toUpperCase()} (${roundInfo.periodNumber}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to place prediction.',
      });
    } finally {
      setPlacingBet(false);
    }
  };

  const handleManualSettleBet = async (bet: BetRecord) => {
    setSettlingId(bet.id);
    try {
      const parts = bet.roundId.split('_');
      const slot = Number(parts[2]);
      const rType = (parts[1] as RoomType) || bet.roomType;
      const endMs = (slot + 1) * ROOM_CONFIGS[rType].durationSec * 1000;
      if (Date.now() < endMs) {
        setFeedback({ type: 'error', message: 'This round has not finished counting down yet.' });
        return;
      }
      const round = await ensureRoundSettled({
        roundId: bet.roundId,
        periodNumber: bet.periodNumber,
        roomType: rType,
        startTimeMs: slot * ROOM_CONFIGS[rType].durationSec * 1000,
        endTimeMs: endMs,
        remainingSec: 0,
        isLocked: true,
        progressPct: 100,
      });
      if (round) {
        await settlePendingBet(user, bet, round);
        await loadRoomHistory(roomType);
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Could not settle prediction.',
      });
    } finally {
      setSettlingId(null);
    }
  };

  const potentialPayout = useMemo(() => {
    if (selectionType === 'number') return roundCurrency(totalWager * 9);
    if (selectionValue === 'violet') return roundCurrency(totalWager * 4.5);
    return roundCurrency(totalWager * 2);
  }, [selectionType, selectionValue, totalWager]);

  const mins = String(Math.floor(roundInfo.remainingSec / 60)).padStart(2, '0');
  const secs = String(roundInfo.remainingSec % 60).padStart(2, '0');

  const settledBets = userBets.filter((b) => b.status !== 'pending');
  const wonCount = settledBets.filter((b) => b.status === 'won').length;
  const winRate = settledBets.length > 0 ? Math.round((wonCount / settledBets.length) * 100) : 0;
  const currentRoundBets = userBets.filter((b) => b.roundId === roundInfo.roundId);

  return (
    <div className="space-y-6">
      {/* Site Announcement or Maintenance Alert */}
      {(siteSettings.maintenanceMode || siteSettings.announcement) && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs sm:text-sm flex items-center justify-between gap-4 ${
            siteSettings.maintenanceMode
              ? 'bg-amber-950/50 border-amber-800/70 text-amber-200'
              : 'bg-[#111827] border-slate-800 text-slate-300'
          }`}
        >
          <span className="truncate">
            {siteSettings.maintenanceMode
              ? 'Maintenance mode is active. Betting is temporarily paused by administrator.'
              : siteSettings.announcement}
          </span>
          <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
            Min Bet {formatCurrency(siteSettings.minBet)}
          </span>
        </div>
      )}

      {/* 4-Column Player KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#111827] border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Wallet Balance</span>
            <button
              type="button"
              onClick={onGoToWallet}
              className="text-emerald-400 hover:text-emerald-300 font-medium whitespace-nowrap"
            >
              Manage
            </button>
          </div>
          <div className="text-2xl font-bold font-mono text-white">
            {formatCurrency(user.walletBalance)}
          </div>
        </div>

        <div className="bg-[#111827] border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-2">
          <div className="text-xs text-slate-400">Total Wagered</div>
          <div className="text-2xl font-bold font-mono text-slate-100">
            {formatCurrency(user.totalWagered)}
          </div>
        </div>

        <div className="bg-[#111827] border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-2">
          <div className="text-xs text-slate-400">Total Winnings</div>
          <div className="text-2xl font-bold font-mono text-emerald-400">
            {formatCurrency(user.totalWon)}
          </div>
        </div>

        <div className="bg-[#111827] border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-2">
          <div className="text-xs text-slate-400">Win Rate · Settled</div>
          <div className="text-2xl font-bold font-mono text-white">
            {winRate}% <span className="text-sm font-normal text-slate-400">({settledBets.length})</span>
          </div>
        </div>
      </section>

      {/* Main Arena Workspace: Left Prediction Board / Right Slip & History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7 Cols: Room Switcher, Countdown, Color & Number Selectors */}
        <section className="lg:col-span-7 bg-gradient-to-b from-[#161F33] to-[#0F1624] border border-slate-700/70 rounded-3xl p-5 sm:p-7 space-y-6 shadow-[0_22px_50px_-14px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.08)]">
          {/* Room Selector Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex flex-wrap items-center gap-1 p-1.5 rounded-full bg-[#080C15] border border-slate-800 shadow-[inset_0_2px_6px_rgba(0,0,0,0.85)]">
              {(['30s', '1m', '3m', '5m'] as RoomType[]).map((rt) => {
                const cfg = ROOM_CONFIGS[rt];
                const active = roomType === rt;
                return (
                  <button
                    key={rt}
                    type="button"
                    onClick={() => setRoomType(rt)}
                    className={`min-h-[40px] px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-all ${
                      active
                        ? 'bg-gradient-to-b from-emerald-500 to-emerald-600 text-white shadow-[0_4px_12px_rgba(16,185,129,0.35),inset_0_1px_0_rgba(255,255,255,0.3)]'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {cfg.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setSoundEnabled((prev) => !prev)}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-1.5 rounded-full bg-gradient-to-b from-slate-800 to-slate-900 border border-slate-700 border-b-2 text-xs font-medium text-slate-200 hover:text-white shadow-[0_4px_10px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.1)] active:translate-y-0.5 transition-all"
              aria-label="Toggle Sound"
            >
              {soundEnabled ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4" />}
              <span>{soundEnabled ? 'Sound On' : 'Muted'}</span>
            </button>
          </div>

          {/* Live Period & 3D Circular Countdown Timer */}
          <div className="p-5 sm:p-6 rounded-3xl bg-gradient-to-b from-[#121A2C] to-[#0A0F1A] border border-slate-700/60 space-y-5 shadow-[inset_0_2px_10px_rgba(0,0,0,0.75),0_12px_30px_-10px_rgba(0,0,0,0.7),0_1px_0_rgba(255,255,255,0.06)]">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-6">
              <div className="space-y-2 text-center sm:text-left">
                <div className="text-xs text-slate-400">
                  Active Period · {ROOM_CONFIGS[roomType].subtitle}
                </div>
                <div className="text-xl sm:text-2xl font-bold font-mono text-white tracking-tight">
                  {roundInfo.periodNumber}
                </div>
                <div className="inline-flex items-center gap-2 text-xs font-medium pt-0.5">
                  {roundInfo.isLocked ? (
                    <span className="text-[#FB634D] inline-flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5" />
                      Locked · Drawing Soon
                    </span>
                  ) : (
                    <span className="text-emerald-400 inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                      <Clock className="w-3.5 h-3.5" />
                      Open for Predictions
                    </span>
                  )}
                </div>
              </div>

              {/* 3D Sculpted Circular Ring Gauge */}
              {(() => {
                const radius = 50;
                const circumference = 2 * Math.PI * radius;
                const remainingRatio = Math.min(
                  1,
                  Math.max(0, roundInfo.remainingSec / ROOM_CONFIGS[roomType].durationSec)
                );
                const dashOffset = circumference * (1 - remainingRatio);
                return (
                  <div
                    className="relative w-36 h-36 sm:w-40 sm:h-40 rounded-full bg-gradient-to-b from-[#070B14] to-[#131C30] p-2 shadow-[inset_0_5px_14px_rgba(0,0,0,0.95),0_14px_28px_-8px_rgba(0,0,0,0.8),0_1px_0_rgba(255,255,255,0.08)] flex items-center justify-center shrink-0"
                    aria-label={`Countdown ${mins}:${secs}`}
                  >
                    <svg
                      viewBox="0 0 120 120"
                      className="w-full h-full -rotate-90 drop-shadow-[0_4px_10px_rgba(0,0,0,0.55)]"
                    >
                      <defs>
                        <linearGradient id="roundDialOpen" x1="0%" y1="0%" x2="100%" y2="100%">
                          <stop offset="0%" stopColor="#34D399" />
                          <stop offset="100%" stopColor="#10B981" />
                        </linearGradient>
                        <linearGradient id="roundDialLocked" x1="0%" y1="0%" x2="100%" y2="100%">
                          <stop offset="0%" stopColor="#FF7A63" />
                          <stop offset="100%" stopColor="#F43F5E" />
                        </linearGradient>
                      </defs>
                      <circle
                        cx="60"
                        cy="60"
                        r={radius}
                        fill="none"
                        stroke="#0D1424"
                        strokeWidth="14"
                      />
                      <circle
                        cx="60"
                        cy="60"
                        r={radius}
                        fill="none"
                        stroke={roundInfo.isLocked ? 'url(#roundDialLocked)' : 'url(#roundDialOpen)'}
                        strokeWidth="14"
                        strokeLinecap="round"
                        strokeDasharray={circumference}
                        strokeDashoffset={dashOffset}
                        className="transition-[stroke-dashoffset] duration-300 ease-out"
                      />
                    </svg>

                    {/* Raised Floating 3D Center Hub */}
                    <div className="absolute w-[84px] h-[84px] sm:w-[92px] sm:h-[92px] rounded-full bg-gradient-to-b from-[#1E2942] to-[#101727] border border-slate-600/40 shadow-[0_10px_22px_rgba(0,0,0,0.85),inset_0_1px_1px_rgba(255,255,255,0.18)] flex flex-col items-center justify-center">
                      <span
                        className={`text-xl sm:text-2xl font-bold font-mono tracking-tight ${
                          roundInfo.isLocked ? 'text-[#FF7A63]' : 'text-white'
                        }`}
                      >
                        {mins}:{secs}
                      </span>
                      <span className="text-[10px] font-medium text-slate-400 mt-0.5">
                        {roundInfo.remainingSec}s left
                      </span>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Real-Time Latest Result Strip */}
            <div className="pt-4 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                <span className="font-semibold text-slate-200">Latest Real-Time Result</span>
                {recentRounds[0] && (
                  <span className="font-mono text-[11px] text-slate-400">
                    ({recentRounds[0].periodNumber})
                  </span>
                )}
              </div>

              {recentRounds[0] ? (
                <div className="flex flex-wrap items-center gap-3">
                  <span
                    className={`inline-flex items-center justify-center w-7 h-7 rounded-lg border font-mono text-xs font-bold ${
                      getNumberVisualStyle(recentRounds[0].winningNumber).bg
                    }`}
                  >
                    {recentRounds[0].winningNumber}
                  </span>
                  {renderColorDotPair(recentRounds[0].winningColor)}
                  <span className="text-[11px] font-mono tabular-nums text-slate-300">
                    {formatDateTimeWithSeconds(recentRounds[0].endTimeMs)}
                  </span>
                </div>
              ) : (
                <span className="text-xs text-slate-500">
                  {loadingRounds ? 'Loading live result...' : 'Result appears when countdown completes'}
                </span>
              )}
            </div>
          </div>

          {/* Color Prediction Buttons */}
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Select Color Outcome</span>
              <span>Green/Red: 2.0x (1.5x on 0/5) · Violet: 4.5x</span>
            </div>
            <div className="grid grid-cols-3 gap-3.5">
              <button
                type="button"
                onClick={() => {
                  setSelectionType('color');
                  setSelectionValue('green');
                }}
                className={`min-h-[62px] px-3 py-3 rounded-2xl border border-b-4 font-semibold text-sm flex flex-col items-center justify-center gap-1 active:translate-y-[2px] active:border-b-2 transition-all ${
                  selectionType === 'color' && selectionValue === 'green'
                    ? 'bg-gradient-to-b from-emerald-500 to-emerald-600 border-emerald-400 border-b-emerald-800 text-white shadow-[0_10px_24px_-6px_rgba(16,185,129,0.6),inset_0_1px_0_rgba(255,255,255,0.3)]'
                    : 'bg-gradient-to-b from-emerald-950/70 to-emerald-950 border-emerald-700/60 border-b-emerald-950 text-emerald-300 hover:from-emerald-900/60 shadow-[0_6px_14px_-4px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.08)]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Diamond className="w-4 h-4" />
                  Green
                </span>
                <span className="text-[11px] font-mono opacity-85">1,3,7,9 · 2x</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectionType('color');
                  setSelectionValue('violet');
                }}
                className={`min-h-[62px] px-3 py-3 rounded-2xl border border-b-4 font-semibold text-sm flex flex-col items-center justify-center gap-1 active:translate-y-[2px] active:border-b-2 transition-all ${
                  selectionType === 'color' && selectionValue === 'violet'
                    ? 'bg-gradient-to-b from-violet-500 to-violet-600 border-violet-400 border-b-violet-800 text-white shadow-[0_10px_24px_-6px_rgba(139,92,246,0.6),inset_0_1px_0_rgba(255,255,255,0.3)]'
                    : 'bg-gradient-to-b from-violet-950/70 to-violet-950 border-violet-700/60 border-b-violet-950 text-violet-300 hover:from-violet-900/60 shadow-[0_6px_14px_-4px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.08)]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" />
                  Violet
                </span>
                <span className="text-[11px] font-mono opacity-85">0,5 · 4.5x</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectionType('color');
                  setSelectionValue('red');
                }}
                className={`min-h-[62px] px-3 py-3 rounded-2xl border border-b-4 font-semibold text-sm flex flex-col items-center justify-center gap-1 active:translate-y-[2px] active:border-b-2 transition-all ${
                  selectionType === 'color' && selectionValue === 'red'
                    ? 'bg-gradient-to-b from-rose-500 to-rose-600 border-rose-400 border-b-rose-800 text-white shadow-[0_10px_24px_-6px_rgba(244,63,94,0.6),inset_0_1px_0_rgba(255,255,255,0.3)]'
                    : 'bg-gradient-to-b from-rose-950/70 to-rose-950 border-rose-700/60 border-b-rose-950 text-rose-300 hover:from-rose-900/60 shadow-[0_6px_14px_-4px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.08)]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-full bg-current" />
                  Red
                </span>
                <span className="text-[11px] font-mono opacity-85">2,4,6,8 · 2x</span>
              </button>
            </div>
          </div>

          {/* Exact Number Prediction Grid (0-9) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Or Predict Exact Number (0–9)</span>
              <span className="font-mono">9.0x Payout</span>
            </div>
            <div className="grid grid-cols-5 gap-3">
              {NUMBERS.map((num) => {
                const selected = selectionType === 'number' && selectionValue === String(num);
                const visual = getNumberVisualStyle(num);
                return (
                  <button
                    key={num}
                    type="button"
                    onClick={() => {
                      setSelectionType('number');
                      setSelectionValue(String(num));
                    }}
                    className={`min-h-[54px] rounded-2xl border border-b-4 font-mono text-lg font-bold flex flex-col items-center justify-center shadow-[0_8px_16px_-6px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.2)] active:translate-y-[2px] active:border-b-2 transition-all ${
                      visual.bg
                    } ${selected ? 'ring-2 ring-white scale-[1.03]' : ''}`}
                    title={`Number ${num} (${visual.label})`}
                  >
                    <span>{num}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Right 5 Cols: Prediction Slip & Active Bets */}
        <aside className="lg:col-span-5 bg-[#111827] border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-4">
            <div>
              <h2 className="text-base font-semibold text-white font-display">Prediction Slip</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Selected:{' '}
                <span className="font-mono font-semibold text-white uppercase">
                  {selectionType === 'number' ? `Number #${selectionValue}` : selectionValue}
                </span>
              </p>
            </div>
            <div className="text-right">
              <div className="text-xs text-slate-400">Est. Payout</div>
              <div className="text-base font-bold font-mono text-emerald-400">
                {formatCurrency(potentialPayout)}
              </div>
            </div>
          </div>

          {/* Stake Presets */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-300">Base Stake</label>
            <div className="grid grid-cols-5 gap-2">
              {STAKE_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setStakeAmount(preset)}
                  className={`min-h-[40px] rounded-lg border text-xs font-mono font-medium transition-colors ${
                    stakeAmount === preset
                      ? 'bg-emerald-600 border-emerald-500 text-white'
                      : 'bg-[#0B0F19] border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  ₹{preset}
                </button>
              ))}
            </div>
          </div>

          {/* Custom Amount & Multiplier */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Amount (₹)</label>
              <input
                type="number"
                min={siteSettings.minBet}
                max={siteSettings.maxBet}
                step="1"
                value={stakeAmount}
                onChange={(e) => setStakeAmount(Math.max(0, Number(e.target.value)))}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm font-mono text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Multiplier</label>
              <div className="grid grid-cols-3 gap-1.5">
                {[1, 2, 5].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMultiplier(m)}
                    className={`min-h-[42px] rounded-xl border text-xs font-mono font-semibold transition-colors ${
                      multiplier === m
                        ? 'bg-slate-200 text-slate-900 border-white'
                        : 'bg-[#0B0F19] text-slate-300 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    x{m}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
            <span>Total Wager</span>
            <span className="text-base font-bold font-mono text-white">{formatCurrency(totalWager)}</span>
          </div>

          {feedback && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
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

          <button
            type="button"
            onClick={handlePlaceBet}
            disabled={placingBet || roundInfo.isLocked || siteSettings.maintenanceMode}
            className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-semibold text-sm transition-colors"
          >
            {roundInfo.isLocked
              ? 'Round Locked — Drawing Soon'
              : placingBet
              ? 'Submitting Prediction...'
              : `Confirm Prediction (${formatCurrency(totalWager)})`}
          </button>

          {user.walletBalance < siteSettings.minBet && (
            <button
              type="button"
              onClick={onGoToWallet}
              className="w-full min-h-[42px] px-4 py-2 rounded-xl border border-slate-700 hover:border-slate-600 text-slate-300 text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors"
            >
              <Wallet className="w-4 h-4" />
              Low Balance · Deposit Funds
            </button>
          )}

          {/* Active Round Predictions */}
          {currentRoundBets.length > 0 && (
            <div className="pt-3 border-t border-slate-800 space-y-2">
              <div className="text-xs font-medium text-slate-400">
                Active Predictions This Round ({currentRoundBets.length})
              </div>
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {currentRoundBets.map((bet) => (
                  <div
                    key={bet.id}
                    className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800/80 text-xs"
                  >
                    <span className="font-medium text-slate-200 uppercase">
                      {bet.selectionType === 'number' ? `#${bet.selectionValue}` : bet.selectionValue}
                    </span>
                    <span className="font-mono text-slate-300">{formatCurrency(bet.amount)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* Game History & Win/Loss History Section */}
      <section className="bg-[#111827] border border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div className="inline-flex items-center p-1 rounded-xl bg-[#0B0F19] border border-slate-800">
            <button
              type="button"
              onClick={() => setHistoryTab('rounds')}
              className={`min-h-[38px] px-4 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors ${
                historyTab === 'rounds' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Round Results ({ROOM_CONFIGS[roomType].label})
            </button>
            <button
              type="button"
              onClick={() => setHistoryTab('bets')}
              className={`min-h-[38px] px-4 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors ${
                historyTab === 'bets' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              My Win/Loss History ({userBets.length})
            </button>
          </div>

          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              Real-Time Sync
            </span>
            <button
              type="button"
              onClick={() => loadRoomHistory(roomType)}
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition-colors"
            >
              <History className="w-3.5 h-3.5" />
              Refresh Results
            </button>
          </div>
        </div>

        {historyTab === 'rounds' ? (
          <div className="overflow-x-auto">
            {loadingRounds ? (
              <div className="p-8 text-center text-sm text-slate-400">Loading round records...</div>
            ) : recentRounds.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                No settled rounds recorded for this room yet. Results appear as soon as the current countdown finishes.
              </div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="bg-[#0B0F19]/60 text-xs text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="px-5 py-3 font-medium">Period</th>
                    <th className="px-5 py-3 font-medium">Date & Time (Min · Sec)</th>
                    <th className="px-5 py-3 font-medium">Number</th>
                    <th className="px-5 py-3 font-medium">Outcome Color</th>
                    <th className="px-5 py-3 font-medium text-right">Settlement</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {recentRounds.map((round, idx) => (
                    <tr
                      key={round.roundId}
                      className={`hover:bg-slate-800/30 transition-colors ${
                        idx === 0 ? 'bg-emerald-950/20' : ''
                      }`}
                    >
                      <td className="px-5 py-3 font-mono text-xs sm:text-sm text-slate-200 whitespace-nowrap">
                        <span>{round.periodNumber}</span>
                        {idx === 0 && (
                          <span className="ml-2 text-[10px] font-semibold uppercase tracking-wide text-emerald-400">
                            Latest
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3 font-mono tabular-nums text-xs text-slate-300 whitespace-nowrap">
                        {formatDateTimeWithSeconds(round.endTimeMs)}
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={`inline-flex items-center justify-center w-7 h-7 rounded-lg border font-mono text-xs font-bold ${
                            getNumberVisualStyle(round.winningNumber).bg
                          }`}
                        >
                          {round.winningNumber}
                        </span>
                      </td>
                      <td className="px-5 py-3">{renderColorDotPair(round.winningColor)}</td>
                      <td className="px-5 py-3 text-right text-xs text-slate-400 capitalize whitespace-nowrap">
                        {round.settledBy === 'admin' ? 'Admin Verified' : 'Auto Draw'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            {userBets.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                You have not placed any predictions yet. Pick a color or number above to start playing.
              </div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="bg-[#0B0F19]/60 text-xs text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="px-5 py-3 font-medium">Period · Room</th>
                    <th className="px-5 py-3 font-medium">Prediction</th>
                    <th className="px-5 py-3 font-medium text-right">Wager</th>
                    <th className="px-5 py-3 font-medium">Result</th>
                    <th className="px-5 py-3 font-medium text-right">Payout</th>
                    <th className="px-5 py-3 font-medium text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {userBets.map((bet) => (
                    <tr key={bet.id} className="hover:bg-slate-800/30 transition-colors">
                      <td className="px-5 py-3">
                        <div className="font-mono text-xs text-slate-200">{bet.periodNumber}</div>
                        <div className="text-[11px] text-slate-500 uppercase">{bet.roomType} room</div>
                      </td>
                      <td className="px-5 py-3 text-xs font-medium text-slate-200 uppercase">
                        {bet.selectionType === 'number' ? `Number #${bet.selectionValue}` : bet.selectionValue}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-xs text-slate-300">
                        {formatCurrency(bet.amount)}
                      </td>
                      <td className="px-5 py-3">
                        {bet.status === 'won' ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Won (#{bet.winningNumber})
                          </span>
                        ) : bet.status === 'lost' ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-400">
                            <XCircle className="w-3.5 h-3.5" />
                            Lost (#{bet.winningNumber})
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleManualSettleBet(bet)}
                            disabled={settlingId === bet.id}
                            className="inline-flex items-center gap-1 text-xs font-medium text-amber-400 hover:text-amber-300"
                          >
                            <Clock className="w-3.5 h-3.5" />
                            {settlingId === bet.id ? 'Settling...' : 'Pending · Check'}
                          </button>
                        )}
                      </td>
                      <td
                        className={`px-5 py-3 text-right font-mono text-xs font-semibold ${
                          bet.status === 'won' ? 'text-emerald-400' : 'text-slate-400'
                        }`}
                      >
                        {bet.status === 'won' ? `+${formatCurrency(bet.payout)}` : formatCurrency(0)}
                      </td>
                      <td className="px-5 py-3 text-right text-xs text-slate-500 whitespace-nowrap">
                        {formatTimestamp(bet.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
