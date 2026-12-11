import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AtSign,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Shield,
} from 'lucide-react';
import { changeUserPassword, resetUserPassword } from '../lib/firebase';
import { formatTimestamp } from '../lib/gameEngine';
import { updateProfileSettings } from '../lib/firestoreService';
import type { UserProfile } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface ProfileViewProps {
  user: UserProfile;
  isAdmin: boolean;
}

export const ProfileView: React.FC<ProfileViewProps> = ({ user, isAdmin }) => {
  const [username, setUsername] = useState(user.username || '');
  const [displayName, setDisplayName] = useState(user.displayName);
  const [phone, setPhone] = useState(user.phone);
  const [payoutHandle, setPayoutHandle] = useState(user.payoutHandle);
  const [referralCodeInput, setReferralCodeInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  // Password management state
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    setUsername(user.username || '');
    setDisplayName(user.displayName);
    setPhone(user.phone);
    setPayoutHandle(user.payoutHandle);
  }, [user.username, user.displayName, user.phone, user.payoutHandle]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSaving(true);
    try {
      const res = await updateProfileSettings(user, {
        displayName,
        username,
        phone,
        payoutHandle,
        referralCodeInput: user.referredByUid ? '' : referralCodeInput,
        markCompleted: true,
      });
      if (res.usernameError) {
        setFeedback({ type: 'error', message: res.usernameError });
      } else if (res.referralError) {
        setFeedback({ type: 'error', message: res.referralError });
      } else {
        setFeedback({
          type: 'success',
          message: res.appliedReferral
            ? 'Profile updated and referral code linked.'
            : 'Profile details updated.',
        });
        setReferralCodeInput('');
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to save profile.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordFeedback(null);
    if (newPassword.length < 6) {
      setPasswordFeedback({
        type: 'error',
        message: 'New password must be at least 6 characters long.',
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordFeedback({ type: 'error', message: 'Passwords do not match.' });
      return;
    }
    setSavingPassword(true);
    try {
      await changeUserPassword(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      setPasswordFeedback({
        type: 'success',
        message: 'Password updated successfully.',
      });
    } catch (err) {
      setPasswordFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to update password.',
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSendResetEmail = async () => {
    setPasswordFeedback(null);
    setSavingPassword(true);
    try {
      await resetUserPassword(user.email);
      setPasswordFeedback({
        type: 'success',
        message: `Password reset email sent to ${user.email}.`,
      });
    } catch (err) {
      setPasswordFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to send password reset email.',
      });
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {/* Profile Identity Header */}
      <section className="bg-[#111827] border border-slate-800 rounded-2xl p-6 flex flex-col sm:flex-row items-start sm:items-center gap-5">
        <div className="w-20 h-20 rounded-2xl overflow-hidden border border-slate-700 bg-[#0B0F19] shrink-0">
          <img
            src="/src/assets/images/player_emblem_avatar_1796886383883.jpg"
            alt={user.displayName}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
        <div className="space-y-1 flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-white font-display truncate">
              {user.displayName}
            </h1>
            {user.username && (
              <span className="text-xs font-mono text-emerald-400">@{user.username}</span>
            )}
            {isAdmin && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400">
                <Shield className="w-3.5 h-3.5" />
                Administrator
              </span>
            )}
          </div>
          <div className="text-sm text-slate-400 truncate">{user.email}</div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 pt-1">
            <span>Status: {user.status === 'active' ? 'Active' : 'Suspended'}</span>
            <span aria-hidden="true">·</span>
            <span>Referral Code: {user.referralCode}</span>
            <span aria-hidden="true">·</span>
            <span>Joined {formatTimestamp(user.createdAt)}</span>
          </div>
        </div>
      </section>

      {/* Editable Profile Form */}
      <section className="bg-[#111827] border border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="border-b border-slate-800 pb-4">
          <h2 className="text-base font-semibold text-white font-display">
            Account & Payout Preferences
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Keep your unique username, contact details, and default withdrawal handle up to date.
          </p>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Username</label>
              <div className="relative">
                <AtSign className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  maxLength={32}
                  value={username}
                  onChange={(e) =>
                    setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))
                  }
                  placeholder="player_01"
                  className="w-full pl-9 pr-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm font-mono text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Display Name
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Phone Number
              </label>
              <input
                type="tel"
                maxLength={32}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Referred By Code
              </label>
              {user.referredByCode ? (
                <div className="px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 text-sm font-mono text-slate-300">
                  {user.referredByCode} (Locked)
                </div>
              ) : (
                <input
                  type="text"
                  maxLength={24}
                  value={referralCodeInput}
                  onChange={(e) => setReferralCodeInput(e.target.value.toUpperCase())}
                  placeholder="Optional invite code (can be linked once)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm font-mono text-white uppercase"
                />
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Default Withdrawal Payout Handle (UPI / Wallet / Bank)
            </label>
            <input
              type="text"
              maxLength={120}
              value={payoutHandle}
              onChange={(e) => setPayoutHandle(e.target.value)}
              placeholder="e.g. player@upi or TRC20 address"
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
            disabled={saving}
            className="min-h-[44px] px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-semibold transition-colors"
          >
            {saving ? 'Saving Changes...' : 'Save Profile Changes'}
          </button>
        </form>
      </section>

      {/* Password & Security */}
      <section className="bg-[#111827] border border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="border-b border-slate-800 pb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white font-display">
              Password & Sign-In Security
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Set or update your password, or request a password reset link by email.
            </p>
          </div>
          <button
            type="button"
            disabled={savingPassword}
            onClick={handleSendResetEmail}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0B0F19] border border-slate-700 hover:border-slate-500 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 transition-colors"
          >
            <KeyRound className="w-3.5 h-3.5 text-emerald-400" />
            <span>Send Reset Email</span>
          </button>
        </div>

        <form onSubmit={handleUpdatePassword} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                New Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showNewPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full pl-9 pr-9 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm text-white"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((p) => !p)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                >
                  {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Confirm New Password
              </label>
              <input
                type={showNewPassword ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm text-white"
              />
            </div>
          </div>

          {passwordFeedback && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                passwordFeedback.type === 'success'
                  ? 'bg-emerald-950/50 border-emerald-800/70 text-emerald-200'
                  : 'bg-rose-950/50 border-rose-800/70 text-rose-200'
              }`}
            >
              {passwordFeedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              )}
              <span>{passwordFeedback.message}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={savingPassword}
            className="min-h-[42px] px-5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold transition-colors"
          >
            {savingPassword ? 'Updating Password...' : 'Update Password'}
          </button>
        </form>
      </section>

      {/* Mobile App Installation (Android / iOS PWA) */}
      <section className="bg-[#111827] border border-slate-800 rounded-2xl p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-white font-display">
            Mobile App (Android & iOS)
          </h2>
          <p className="text-xs text-slate-400">
            Install Colour Games directly onto your Android home screen for full-screen standalone access.
          </p>
        </div>
        <PWAInstallButton showAlwaysInSettings />
      </section>
    </div>
  );
};
