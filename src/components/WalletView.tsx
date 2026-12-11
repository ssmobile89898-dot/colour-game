import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  XCircle,
} from 'lucide-react';
import { formatCurrency, formatTimestamp } from '../lib/gameEngine';
import { submitWalletRequest } from '../lib/firestoreService';
import type { SiteSettings, TransactionRecord, UserProfile, WalletRequest } from '../types';

interface WalletViewProps {
  user: UserProfile;
  siteSettings: SiteSettings;
  walletRequests: WalletRequest[];
  transactions: TransactionRecord[];
}

const DEPOSIT_PRESETS = [100, 250, 500, 1000, 2500];
const PAYMENT_METHODS = ['Google Pay', 'UPI / Instant Transfer', 'USDT (TRC-20)', 'Bank Wire', 'Card Reference'];

export const WalletView: React.FC<WalletViewProps> = ({
  user,
  siteSettings,
  walletRequests,
  transactions,
}) => {
  const [requestMode, setRequestMode] = useState<'deposit' | 'withdrawal'>('deposit');
  const [amount, setAmount] = useState<number>(250);
  const [method, setMethod] = useState<string>(PAYMENT_METHODS[0]);
  const [showGpayQr, setShowGpayQr] = useState<boolean>(true);
  const [accountDetails, setAccountDetails] = useState<string>(user.payoutHandle || '');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [txFilter, setTxFilter] = useState<string>('all');

  const handleModeSwitch = (mode: 'deposit' | 'withdrawal') => {
    setRequestMode(mode);
    setFeedback(null);
    if (mode === 'withdrawal' && user.payoutHandle && !accountDetails) {
      setAccountDetails(user.payoutHandle);
    }
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (user.status === 'suspended') {
      setFeedback({ type: 'error', message: 'Your account is suspended. Contact an administrator.' });
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setFeedback({ type: 'error', message: 'Enter a valid amount.' });
      return;
    }
    if (requestMode === 'deposit' && amount < siteSettings.minDeposit) {
      setFeedback({
        type: 'error',
        message: `Minimum deposit is ${formatCurrency(siteSettings.minDeposit)}.`,
      });
      return;
    }
    if (requestMode === 'withdrawal') {
      if (amount < siteSettings.minWithdrawal) {
        setFeedback({
          type: 'error',
          message: `Minimum withdrawal is ${formatCurrency(siteSettings.minWithdrawal)}.`,
        });
        return;
      }
      if (amount > user.walletBalance) {
        setFeedback({ type: 'error', message: 'Withdrawal amount exceeds your available wallet balance.' });
        return;
      }
    }
    if (accountDetails.trim().length < 2) {
      setFeedback({
        type: 'error',
        message:
          requestMode === 'deposit'
            ? 'Enter your payment reference or transaction ID.'
            : 'Enter your destination UPI ID, bank account, or wallet address.',
      });
      return;
    }

    setSubmitting(true);
    try {
      await submitWalletRequest({
        user,
        type: requestMode,
        amount,
        method,
        accountDetails,
      });
      setFeedback({
        type: 'success',
        message:
          requestMode === 'deposit'
            ? `Deposit request of ${formatCurrency(amount)} submitted for admin verification.`
            : `Withdrawal request of ${formatCurrency(amount)} submitted. Funds are reserved pending approval.`,
      });
      setAccountDetails(requestMode === 'withdrawal' ? user.payoutHandle || '' : '');
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to submit wallet request.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const filteredTx = transactions.filter((tx) => {
    if (txFilter === 'all') return true;
    return tx.type === txFilter;
  });

  return (
    <div className="space-y-6">
      {/* Wallet Summary KPIs */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#111827] border border-slate-800 rounded-2xl p-5 space-y-1.5">
          <div className="text-xs text-slate-400">Available Balance</div>
          <div className="text-2xl font-bold font-mono text-emerald-400">
            {formatCurrency(user.walletBalance)}
          </div>
        </div>
        <div className="bg-[#111827] border border-slate-800 rounded-2xl p-5 space-y-1.5">
          <div className="text-xs text-slate-400">Total Deposited</div>
          <div className="text-2xl font-bold font-mono text-white">
            {formatCurrency(user.totalDeposited)}
          </div>
        </div>
        <div className="bg-[#111827] border border-slate-800 rounded-2xl p-5 space-y-1.5">
          <div className="text-xs text-slate-400">Total Withdrawn</div>
          <div className="text-2xl font-bold font-mono text-white">
            {formatCurrency(user.totalWithdrawn)}
          </div>
        </div>
        <div className="bg-[#111827] border border-slate-800 rounded-2xl p-5 space-y-1.5">
          <div className="text-xs text-slate-400">Referral Earnings</div>
          <div className="text-2xl font-bold font-mono text-violet-400">
            {formatCurrency(user.totalCommission)}
          </div>
        </div>
      </section>

      {/* Deposit / Withdrawal Form + Pending Requests */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-5 bg-[#111827] border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="grid grid-cols-2 p-1 rounded-xl bg-[#0B0F19] border border-slate-800">
            <button
              type="button"
              onClick={() => handleModeSwitch('deposit')}
              className={`min-h-[42px] rounded-lg text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors ${
                requestMode === 'deposit' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <ArrowDownLeft className="w-4 h-4" />
              Deposit
            </button>
            <button
              type="button"
              onClick={() => handleModeSwitch('withdrawal')}
              className={`min-h-[42px] rounded-lg text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors ${
                requestMode === 'withdrawal' ? 'bg-slate-200 text-slate-900' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <ArrowUpRight className="w-4 h-4" />
              Withdraw
            </button>
          </div>

          <form onSubmit={handleSubmitRequest} className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Quick Amount</span>
                <span>
                  Min:{' '}
                  {formatCurrency(
                    requestMode === 'deposit' ? siteSettings.minDeposit : siteSettings.minWithdrawal
                  )}
                </span>
              </div>
              <div className="grid grid-cols-5 gap-2">
                {DEPOSIT_PRESETS.map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setAmount(val)}
                    className={`min-h-[40px] rounded-lg border text-xs font-mono font-medium transition-colors ${
                      amount === val
                        ? 'bg-emerald-600 border-emerald-500 text-white'
                        : 'bg-[#0B0F19] border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    ₹{val}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                {requestMode === 'deposit' ? 'Deposit Amount (₹)' : 'Withdrawal Amount (₹)'}
              </label>
              <input
                type="number"
                min={1}
                step="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm font-mono text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Payment Method</label>
              <button
                type="button"
                onClick={() => {
                  if (method === 'Google Pay') {
                    setShowGpayQr((prev) => !prev);
                  } else {
                    setMethod('Google Pay');
                    setShowGpayQr(true);
                  }
                }}
                className={`w-full mb-2.5 p-2.5 rounded-xl border flex items-center justify-between gap-3 text-left transition-colors ${
                  method === 'Google Pay'
                    ? 'bg-emerald-950/30 border-emerald-500 ring-1 ring-emerald-500/40'
                    : 'bg-[#0B0F19] border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 rounded-lg bg-white p-1 shrink-0 flex items-center justify-center overflow-hidden shadow-sm">
                    <img
                      src="/assets/aistudio/6728d8f618ff531833c69bd830569376_b3499ed0.jpg"
                      alt="Google Pay"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white">Google Pay</div>
                    <div className="text-xs text-slate-400 truncate">
                      {requestMode === 'deposit'
                        ? 'Instant UPI / GPay QR scan & UTR verification'
                        : 'Fast payout to your Google Pay UPI ID'}
                    </div>
                  </div>
                </div>
                <span
                  className={`text-[11px] font-medium px-2.5 py-1 rounded-lg shrink-0 ${
                    method === 'Google Pay'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {method === 'Google Pay'
                    ? requestMode === 'deposit'
                      ? showGpayQr
                        ? 'Selected · Hide QR'
                        : 'Selected · Show QR'
                      : 'Selected'
                    : 'Select'}
                </span>
              </button>

              {method === 'Google Pay' && requestMode === 'deposit' && showGpayQr && (
                <div className="mb-2.5 p-4 rounded-xl bg-[#0B0F19] border border-slate-800 flex flex-col items-center text-center gap-3">
                  <div className="w-48 h-48 rounded-xl bg-white p-2 flex items-center justify-center overflow-hidden shadow-md">
                    <img
                      src="/assets/gpay_qr.jpg"
                      alt="Scan to pay with any UPI app via Google Pay"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-white">
                      Scan & Pay {formatCurrency(Number.isFinite(amount) && amount > 0 ? amount : 0)} with Google Pay
                    </div>
                    <p className="text-[11px] text-slate-400">
                      After paying via any UPI app, enter your 12-digit UTR / reference number below.
                    </p>
                  </div>
                </div>
              )}

              <select
                value={method}
                onChange={(e) => {
                  setMethod(e.target.value);
                  if (e.target.value === 'Google Pay') {
                    setShowGpayQr(true);
                  }
                }}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm text-white"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                {requestMode === 'deposit'
                  ? method === 'Google Pay'
                    ? 'Google Pay UPI Ref / UTR Number'
                    : 'Transaction Reference / UTR / Hash'
                  : method === 'Google Pay'
                  ? 'Google Pay UPI ID / Mobile Number'
                  : 'Destination Account / UPI / Wallet Address'}
              </label>
              <input
                type="text"
                required
                maxLength={160}
                value={accountDetails}
                onChange={(e) => setAccountDetails(e.target.value)}
                placeholder={
                  requestMode === 'deposit'
                    ? method === 'Google Pay'
                      ? 'e.g. GPay UTR 419283746512'
                      : 'e.g. TXN-99402819'
                    : method === 'Google Pay'
                    ? 'e.g. player@okicici or +91 98XXXXXX10'
                    : 'e.g. player@upi or TRC20 address'
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm text-white"
              />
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
              type="submit"
              disabled={submitting}
              className="w-full min-h-[46px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-semibold transition-colors"
            >
              {submitting
                ? 'Submitting...'
                : requestMode === 'deposit'
                ? 'Submit Deposit Request'
                : 'Submit Withdrawal Request'}
            </button>
          </form>
        </section>

        {/* Deposit & Withdrawal Status History */}
        <section className="lg:col-span-7 bg-[#111827] border border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
            <h2 className="text-base font-semibold text-white font-display">
              Deposit & Withdrawal Requests
            </h2>
            <span className="text-xs text-slate-400">{walletRequests.length} total</span>
          </div>

          <div className="overflow-x-auto">
            {walletRequests.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                No deposit or withdrawal requests submitted yet.
              </div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="bg-[#0B0F19]/60 text-xs text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="px-5 py-3 font-medium">Type · Method</th>
                    <th className="px-5 py-3 font-medium">Reference / Destination</th>
                    <th className="px-5 py-3 font-medium text-right">Amount</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 font-medium text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {walletRequests.map((req) => (
                    <tr key={req.id} className="hover:bg-slate-800/30 transition-colors">
                      <td className="px-5 py-3">
                        <div className="text-xs font-semibold text-white capitalize">{req.type}</div>
                        <div className="text-[11px] text-slate-400">{req.method}</div>
                      </td>
                      <td className="px-5 py-3">
                        <div className="text-xs text-slate-200 font-mono truncate max-w-[180px]">
                          {req.accountDetails}
                        </div>
                        {req.adminNote && (
                          <div className="text-[11px] text-slate-400 mt-0.5">Note: {req.adminNote}</div>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-xs font-semibold text-white">
                        {formatCurrency(req.amount)}
                      </td>
                      <td className="px-5 py-3">
                        {req.status === 'approved' ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Approved
                          </span>
                        ) : req.status === 'rejected' ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-400">
                            <XCircle className="w-3.5 h-3.5" />
                            Rejected
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-400">
                            <Clock className="w-3.5 h-3.5" />
                            Pending
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right text-xs text-slate-500 whitespace-nowrap">
                        {formatTimestamp(req.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </div>

      {/* Transaction History Ledger */}
      <section className="bg-[#111827] border border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-base font-semibold text-white font-display">Transaction History</h2>
          <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-[#0B0F19] border border-slate-800">
            {[
              { id: 'all', label: 'All' },
              { id: 'bet', label: 'Bets' },
              { id: 'win', label: 'Wins' },
              { id: 'deposit', label: 'Deposits' },
              { id: 'withdrawal', label: 'Withdrawals' },
              { id: 'commission', label: 'Commissions' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTxFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  txFilter === tab.id ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          {filteredTx.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-400">
              No transactions match this filter.
            </div>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="bg-[#0B0F19]/60 text-xs text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-5 py-3 font-medium">Type</th>
                  <th className="px-5 py-3 font-medium">Description</th>
                  <th className="px-5 py-3 font-medium text-right">Amount</th>
                  <th className="px-5 py-3 font-medium text-right">Balance After</th>
                  <th className="px-5 py-3 font-medium text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredTx.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-800/30 transition-colors">
                    <td className="px-5 py-3 text-xs font-medium text-slate-300 capitalize">
                      {tx.type.replace('_', ' ')}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-300">{tx.description}</td>
                    <td
                      className={`px-5 py-3 text-right font-mono text-xs font-semibold ${
                        tx.amount >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {tx.amount >= 0 ? `+${formatCurrency(tx.amount)}` : formatCurrency(tx.amount)}
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-xs text-slate-200">
                      {formatCurrency(tx.balanceAfter)}
                    </td>
                    <td className="px-5 py-3 text-right text-xs text-slate-500 whitespace-nowrap">
                      {formatTimestamp(tx.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
};
