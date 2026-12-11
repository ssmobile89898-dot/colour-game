import React, { useState } from 'react';
import { Check, CheckCircle2, Copy, Share2, Wallet } from 'lucide-react';
import { formatCurrency, formatTimestamp } from '../lib/gameEngine';
import { claimReferralCommission } from '../lib/firestoreService';
import type { CommissionRecord, SiteSettings, UserProfile } from '../types';

interface ReferralsViewProps {
  user: UserProfile;
  siteSettings: SiteSettings;
  commissions: CommissionRecord[];
}

export const ReferralsView: React.FC<ReferralsViewProps> = ({
  user,
  siteSettings,
  commissions,
}) => {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const inviteUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?ref=${user.referralCode}`
      : `/?ref=${user.referralCode}`;

  const unclaimed = commissions.filter((c) => c.status === 'unclaimed');
  const unclaimedTotal = unclaimed.reduce((acc, c) => acc + c.commissionAmount, 0);

  const handleCopy = async (text: string, type: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'code') {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 2000);
      } else {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2000);
      }
    } catch {
      // ignore clipboard errors
    }
  };

  const handleClaim = async (comm: CommissionRecord) => {
    setClaimingId(comm.id);
    setFeedback(null);
    try {
      await claimReferralCommission(user, comm);
      setFeedback(`Claimed ${formatCurrency(comm.commissionAmount)} into your wallet.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to claim commission.');
    } finally {
      setClaimingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Split Hero Card with Generated Network Art */}
      <section className="grid grid-cols-1 lg:grid-cols-12 bg-[#111827] border border-slate-800 rounded-2xl overflow-hidden items-stretch">
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between space-y-6">
          <div className="space-y-2">
            <p className="text-xs font-medium text-violet-400">
              {(siteSettings.referralCommissionRate * 100).toFixed(1)}% Lifetime Wager Commission
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-white font-display [text-wrap:balance]">
              Invite Players & Earn Automatic Commissions
            </h1>
            <p className="text-sm text-slate-400 leading-relaxed max-w-xl">
              Share your personal referral code or invite link. Whenever a referred player places a color or number prediction, you earn {(siteSettings.referralCommissionRate * 100).toFixed(1)}% directly in claimable commissions.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-4 rounded-xl bg-[#0B0F19] border border-slate-800 flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] text-slate-400">Your Referral Code</div>
                <div className="text-lg font-bold font-mono text-white tracking-wider">
                  {user.referralCode}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(user.referralCode, 'code')}
                className="min-h-[40px] px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedCode ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div className="p-4 rounded-xl bg-[#0B0F19] border border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] text-slate-400">Direct Invite Link</div>
                <div className="text-xs font-mono text-slate-300 truncate">{inviteUrl}</div>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(inviteUrl, 'link')}
                className="min-h-[40px] px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white inline-flex items-center gap-1.5 shrink-0 transition-colors"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
                {copiedLink ? 'Copied' : 'Share'}
              </button>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 relative min-h-[220px] bg-[#0B0F19]">
          <img
            src="/src/assets/images/referral_network_art_1796886372790.jpg"
            alt="Referral Network Node Constellation"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#111827] via-transparent to-transparent lg:bg-gradient-to-r lg:from-[#111827] lg:via-transparent" />
        </div>
      </section>

      {/* Commission Metrics */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-[#111827] border border-slate-800 rounded-2xl p-5 space-y-1">
          <div className="text-xs text-slate-400">Total Claimed Commission</div>
          <div className="text-2xl font-bold font-mono text-emerald-400">
            {formatCurrency(user.totalCommission)}
          </div>
        </div>
        <div className="bg-[#111827] border border-slate-800 rounded-2xl p-5 space-y-1">
          <div className="text-xs text-slate-400">Unclaimed Available</div>
          <div className="text-2xl font-bold font-mono text-amber-400">
            {formatCurrency(unclaimedTotal)}
          </div>
        </div>
        <div className="bg-[#111827] border border-slate-800 rounded-2xl p-5 space-y-1">
          <div className="text-xs text-slate-400">Commission Events</div>
          <div className="text-2xl font-bold font-mono text-white">{commissions.length}</div>
        </div>
      </section>

      {feedback && (
        <div className="p-3.5 rounded-xl bg-emerald-950/50 border border-emerald-800/70 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Commission History & Claim Table */}
      <section className="bg-[#111827] border border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <h2 className="text-base font-semibold text-white font-display">Commission Ledger</h2>
          <span className="text-xs text-slate-400">{unclaimed.length} ready to claim</span>
        </div>

        <div className="overflow-x-auto">
          {commissions.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-400">
              No referral commissions accrued yet. Share your code <span className="font-mono text-white">{user.referralCode}</span> with friends to start earning.
            </div>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="bg-[#0B0F19]/60 text-xs text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-5 py-3 font-medium">Referred Player</th>
                  <th className="px-5 py-3 font-medium text-right">Wager</th>
                  <th className="px-5 py-3 font-medium text-right">Rate</th>
                  <th className="px-5 py-3 font-medium text-right">Commission</th>
                  <th className="px-5 py-3 font-medium">Date</th>
                  <th className="px-5 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {commissions.map((comm) => (
                  <tr key={comm.id} className="hover:bg-slate-800/30 transition-colors">
                    <td className="px-5 py-3 text-xs font-medium text-white">{comm.referredName}</td>
                    <td className="px-5 py-3 text-right font-mono text-xs text-slate-300">
                      {formatCurrency(comm.betAmount)}
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-xs text-slate-400">
                      {(comm.rate * 100).toFixed(1)}%
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-xs font-semibold text-emerald-400">
                      +{formatCurrency(comm.commissionAmount)}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-500 whitespace-nowrap">
                      {formatTimestamp(comm.createdAt)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      {comm.status === 'unclaimed' ? (
                        <button
                          type="button"
                          onClick={() => handleClaim(comm)}
                          disabled={claimingId === comm.id}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors"
                        >
                          <Wallet className="w-3.5 h-3.5" />
                          {claimingId === comm.id ? 'Claiming...' : 'Claim'}
                        </button>
                      ) : (
                        <span className="text-xs text-slate-500">Claimed</span>
                      )}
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
