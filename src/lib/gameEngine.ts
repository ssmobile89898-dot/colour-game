import type { RoomType, SelectionType, SiteSettings, WinningColor } from '../types';

export const BOOTSTRAP_ADMIN_EMAIL = 'ssmobile89898@gmail.com';

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  siteName: 'Colour Games',
  tagline: 'Precision Multi-Round Color Prediction & Liquidity Arena',
  minBet: 10,
  maxBet: 10000,
  minDeposit: 50,
  minWithdrawal: 100,
  welcomeBonus: 25,
  referralCommissionRate: 0.03,
  maintenanceMode: false,
  announcement: 'Welcome to Colour Games. Rounds settle automatically every 30 seconds and 1, 3, and 5 minutes.',
  updatedBy: 'system',
};

export function normalizeSiteSettings(raw?: Partial<SiteSettings>): SiteSettings {
  const merged = { ...DEFAULT_SITE_SETTINGS, ...raw };
  return {
    ...merged,
    siteName:
      !merged.siteName || merged.siteName === 'ChromaPulse'
        ? 'Colour Games'
        : merged.siteName,
    announcement: merged.announcement
      ? merged.announcement.replace(/ChromaPulse/gi, 'Colour Games')
      : DEFAULT_SITE_SETTINGS.announcement,
  };
}

export interface RoomConfig {
  id: RoomType;
  label: string;
  subtitle: string;
  durationSec: number;
  lockWindowSec: number;
}

export const ROOM_CONFIGS: Record<RoomType, RoomConfig> = {
  '30s': {
    id: '30s',
    label: '30 Sec Blitz',
    subtitle: 'Turbo 30s Cycle',
    durationSec: 30,
    lockWindowSec: 5,
  },
  '1m': {
    id: '1m',
    label: '1 Min Parity',
    subtitle: 'Rapid 60s Cycle',
    durationSec: 60,
    lockWindowSec: 8,
  },
  '3m': {
    id: '3m',
    label: '3 Min Sapre',
    subtitle: 'Balanced 180s Cycle',
    durationSec: 180,
    lockWindowSec: 15,
  },
  '5m': {
    id: '5m',
    label: '5 Min Bcone',
    subtitle: 'High-Stake 300s Cycle',
    durationSec: 300,
    lockWindowSec: 25,
  },
};

export interface RoundClockInfo {
  roundId: string;
  periodNumber: string;
  roomType: RoomType;
  startTimeMs: number;
  endTimeMs: number;
  remainingSec: number;
  isLocked: boolean;
  progressPct: number;
}

export function getRoundClockInfo(roomType: RoomType, nowMs: number = Date.now()): RoundClockInfo {
  const cfg = ROOM_CONFIGS[roomType];
  const durationMs = cfg.durationSec * 1000;
  const slotIndex = Math.floor(nowMs / durationMs);
  const startTimeMs = slotIndex * durationMs;
  const endTimeMs = startTimeMs + durationMs;
  const remainingSec = Math.max(0, Math.ceil((endTimeMs - nowMs) / 1000));
  const isLocked = remainingSec <= cfg.lockWindowSec;
  const progressPct = Math.min(100, Math.max(0, ((nowMs - startTimeMs) / durationMs) * 100));

  const d = new Date(startTimeMs);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const dayStartMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const indexInDay = Math.floor((startTimeMs - dayStartMs) / durationMs) + 1;
  const indexStr = String(indexInDay).padStart(4, '0');
  const periodNumber = `${yyyy}${mm}${dd}-${roomType.toUpperCase()}-${indexStr}`;
  const roundId = `r_${roomType}_${slotIndex}`;

  return {
    roundId,
    periodNumber,
    roomType,
    startTimeMs,
    endTimeMs,
    remainingSec,
    isLocked,
    progressPct,
  };
}

export function getPreviousRoundInfos(roomType: RoomType, count: number = 12, nowMs: number = Date.now()): RoundClockInfo[] {
  const cfg = ROOM_CONFIGS[roomType];
  const durationMs = cfg.durationSec * 1000;
  const currentSlot = Math.floor(nowMs / durationMs);
  const results: RoundClockInfo[] = [];
  for (let i = 1; i <= count; i++) {
    const slotMs = (currentSlot - i) * durationMs + 1000;
    results.push(getRoundClockInfo(roomType, slotMs));
  }
  return results;
}

export function getExpectedWinningColor(num: number): WinningColor {
  if (num === 0) return 'red-violet';
  if (num === 5) return 'green-violet';
  if (num === 1 || num === 3 || num === 7 || num === 9) return 'green';
  return 'red';
}

export function computeDeterministicNumber(roundId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < roundId.length; i++) {
    hash ^= roundId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash) % 10;
}

export function computeBetPayout(
  selectionType: SelectionType,
  selectionValue: string,
  amount: number,
  winningNumber: number
): number {
  const round2 = (n: number) => Math.round(n * 100) / 100;
  if (selectionType === 'number') {
    return selectionValue === String(winningNumber) ? round2(amount * 9) : 0;
  }
  if (selectionValue === 'green') {
    if (winningNumber === 5) return round2(amount * 1.5);
    if ([1, 3, 7, 9].includes(winningNumber)) return round2(amount * 2);
    return 0;
  }
  if (selectionValue === 'red') {
    if (winningNumber === 0) return round2(amount * 1.5);
    if ([2, 4, 6, 8].includes(winningNumber)) return round2(amount * 2);
    return 0;
  }
  if (selectionValue === 'violet') {
    if (winningNumber === 0 || winningNumber === 5) return round2(amount * 4.5);
    return 0;
  }
  return 0;
}

export function roundCurrency(val: number): number {
  return Math.round(val * 100) / 100;
}

export function formatCurrency(val: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val);
}

export function generateReferralCode(uid: string): string {
  const clean = uid.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const suffix = clean.slice(0, 6).padEnd(6, 'X');
  return `CP${suffix}`;
}

export function formatDateTimeWithSeconds(value: unknown): string {
  if (value === null || value === undefined) return '—';
  try {
    let date: Date | null = null;
    if (value instanceof Date) {
      date = value;
    } else if (
      typeof value === 'object' &&
      value !== null &&
      'toDate' in value &&
      typeof (value as { toDate: () => Date }).toDate === 'function'
    ) {
      date = (value as { toDate: () => Date }).toDate();
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      date = new Date(value);
    }
    if (!date || Number.isNaN(date.getTime())) return '—';
    return date.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
  } catch {
    return '—';
  }
}

export function formatTimestamp(ts: unknown): string {
  if (!ts) return 'Just now';
  return formatDateTimeWithSeconds(ts);
}
