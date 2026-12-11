export type RoomType = '30s' | '1m' | '3m' | '5m';
export type ColorSelection = 'green' | 'violet' | 'red';
export type WinningColor = 'green' | 'red' | 'green-violet' | 'red-violet';
export type SelectionType = 'color' | 'number';

export interface UserProfile {
  uid: string;
  username?: string;
  email: string;
  displayName: string;
  phone: string;
  payoutHandle: string;
  role: 'user' | 'admin';
  status: 'active' | 'suspended';
  walletBalance: number;
  totalDeposited: number;
  totalWithdrawn: number;
  totalWagered: number;
  totalWon: number;
  totalCommission: number;
  referralCode: string;
  referredByUid: string;
  referredByCode: string;
  profileCompleted: boolean;
  lastCreditId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SiteSettings {
  siteName: string;
  tagline: string;
  minBet: number;
  maxBet: number;
  minDeposit: number;
  minWithdrawal: number;
  welcomeBonus: number;
  referralCommissionRate: number;
  maintenanceMode: boolean;
  announcement: string;
  updatedAt?: unknown;
  updatedBy: string;
}

export interface GameRound {
  roundId: string;
  roomType: RoomType;
  periodNumber: string;
  status: 'scheduled' | 'settled';
  winningNumber: number;
  winningColor: WinningColor;
  settledBy: 'auto' | 'admin';
  endTimeMs: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BetRecord {
  id: string;
  userId: string;
  userDisplayName: string;
  roundId: string;
  roomType: RoomType;
  periodNumber: string;
  selectionType: SelectionType;
  selectionValue: string;
  amount: number;
  status: 'pending' | 'won' | 'lost';
  payout: number;
  winningNumber: number;
  createdAt?: unknown;
  settledAt?: unknown;
}

export interface WalletRequest {
  id: string;
  userId: string;
  userEmail: string;
  userDisplayName: string;
  type: 'deposit' | 'withdrawal';
  amount: number;
  method: string;
  accountDetails: string;
  status: 'pending' | 'approved' | 'rejected';
  adminNote: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TransactionRecord {
  id: string;
  userId: string;
  type:
    | 'welcome_bonus'
    | 'deposit'
    | 'withdrawal'
    | 'withdrawal_refund'
    | 'bet'
    | 'win'
    | 'commission'
    | 'admin_adjustment';
  amount: number;
  balanceAfter: number;
  description: string;
  referenceId: string;
  createdAt?: unknown;
}

export interface CommissionRecord {
  id: string;
  referrerUid: string;
  referredUid: string;
  referredName: string;
  betId: string;
  betAmount: number;
  rate: number;
  commissionAmount: number;
  status: 'unclaimed' | 'claimed';
  createdAt?: unknown;
  claimedAt?: unknown;
}
