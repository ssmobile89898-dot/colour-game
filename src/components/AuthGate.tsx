import React, { useState } from 'react';
import {
  ArrowRight,
  AtSign,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  Trophy,
  UserPlus,
} from 'lucide-react';
import { formatCurrency } from '../lib/gameEngine';
import {
  isValidUsernameFormat,
  normalizeUsername,
  updateProfileSettings,
} from '../lib/firestoreService';
import type { SiteSettings, UserProfile } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthGateProps {
  siteSettings: SiteSettings;
  onGoogleSignIn: () => Promise<void>;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onEmailRegister: (params: {
    username: string;
    displayName: string;
    email: string;
    password: string;
    referralCode: string;
  }) => Promise<void>;
  onResetPassword: (email: string) => Promise<void>;
  initialReferralCode?: string;
  isSigningIn: boolean;
  authError: string | null;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  siteSettings,
  onGoogleSignIn,
  onEmailSignIn,
  onEmailRegister,
  onResetPassword,
  initialReferralCode = '',
  isSigningIn,
  authError,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [referralCode, setReferralCode] = useState(initialReferralCode);
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const displayedError = localError || authError;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setNotice(null);

    if (mode === 'login') {
      if (!email.trim() || !password) {
        setLocalError('Enter your registered email address and password.');
        return;
      }
      await onEmailSignIn(email.trim(), password);
      return;
    }

    const cleanUsername = normalizeUsername(username);
    if (!isValidUsernameFormat(cleanUsername)) {
      setLocalError(
        'Username must be 3–32 characters using lowercase letters, numbers, or underscores.'
      );
      return;
    }
    if (password.length < 6) {
      setLocalError('Password must be at least 6 characters long.');
      return;
    }

    await onEmailRegister({
      username: cleanUsername,
      displayName: displayName.trim() || cleanUsername,
      email: email.trim(),
      password,
      referralCode: referralCode.trim().toUpperCase(),
    });
  };

  const handleForgotPassword = async () => {
    setLocalError(null);
    setNotice(null);
    if (!email.trim()) {
      setLocalError('Enter your email address above first so we can send a password reset link.');
      return;
    }
    try {
      await onResetPassword(email.trim());
      setNotice(`Password reset link sent to ${email.trim()}. Check your inbox.`);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to send password reset email.');
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0F19] text-slate-100 flex flex-col justify-between">
      <header className="border-b border-slate-800/80 px-6 py-4">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-8">
          <span className="text-xl font-bold tracking-tight text-white font-display whitespace-nowrap shrink-0">
            {siteSettings.siteName}
          </span>
          <span className="hidden sm:inline text-sm text-slate-400 whitespace-nowrap">
            Multi-Round Color Prediction & Wallet Platform
          </span>
          <button
            type="button"
            onClick={onGoogleSignIn}
            disabled={isSigningIn}
            className="px-4 py-2 rounded-lg bg-slate-900 border border-slate-700 hover:border-emerald-500 disabled:opacity-60 text-white text-sm font-medium whitespace-nowrap shrink-0 transition-colors"
          >
            {isSigningIn ? 'Connecting...' : 'Google Sign In'}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
        {/* Left: Arena Value Proposition + Visual Preview */}
        <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
          <div className="space-y-3">
            <p className="text-xs font-medium text-emerald-400 tracking-wide">
              30 Sec · 1 Min · 3 Min · 5 Min Synchronized Rounds
            </p>
            <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-white font-display [text-wrap:balance]">
              Predict Colors & Numbers in Real Time
            </h1>
            <p className="text-base text-slate-400 leading-relaxed max-w-xl">
              {siteSettings.tagline}. Join synchronized parity rooms, track live win/loss records, manage INR deposits and withdrawals, and earn {Math.round(siteSettings.referralCommissionRate * 100)}% referral commissions.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 py-4 border-y border-slate-800/80">
            <div>
              <div className="text-xs text-slate-400">Emerald / Red</div>
              <div className="text-xl font-bold font-mono text-white mt-0.5">2.0x</div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Violet</div>
              <div className="text-xl font-bold font-mono text-violet-400 mt-0.5">4.5x</div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Exact Number</div>
              <div className="text-xl font-bold font-mono text-emerald-400 mt-0.5">9.0x</div>
            </div>
          </div>

          <div className="relative rounded-2xl overflow-hidden border border-slate-800 bg-[#111827] h-48 sm:h-56">
            <img
              src="/src/assets/images/arena_hero_prism_1796886373649.jpg"
              alt="Colour Games Geometric Prism Arena"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0B0F19] via-[#0B0F19]/40 to-transparent" />
            <div className="absolute bottom-0 left-0 right-0 p-5 flex items-end justify-between gap-4">
              <div>
                <div className="text-xs font-medium text-emerald-400">Multi-Room Parity Engine</div>
                <div className="text-base font-semibold text-white font-display">
                  Synchronized 30s, 60s, 180s & 300s Cycles
                </div>
              </div>
              <PWAInstallButton />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs text-slate-400">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Verified Authentication</span>
            </div>
            <div className="flex items-center gap-2">
              <Trophy className="w-4 h-4 text-violet-400 shrink-0" />
              <span>Instant Auto-Settlement</span>
            </div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0" />
              <span>Protected Wallet Ledger</span>
            </div>
          </div>
        </div>

        {/* Right: Username, Email & Password / Google Auth Card */}
        <div className="lg:col-span-6 bg-[#111827] border border-slate-800 rounded-2xl p-6 sm:p-8 space-y-5">
          <div className="flex items-center justify-between gap-4 border-b border-slate-800 pb-4">
            <div>
              <h2 className="text-xl font-bold text-white font-display">
                {mode === 'login' ? 'Player Sign In' : 'Create Player Account'}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {siteSettings.welcomeBonus > 0
                  ? 'New accounts receive ₹10 to ₹25 welcome balance'
                  : 'Create your account to enter the arena'}
              </p>
            </div>
            <div className="inline-flex p-1 rounded-xl bg-[#0B0F19] border border-slate-800 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setLocalError(null);
                  setNotice(null);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  mode === 'login' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setLocalError(null);
                  setNotice(null);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  mode === 'register'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Register
              </button>
            </div>
          </div>

          {displayedError && (
            <div className="p-3.5 rounded-xl bg-rose-950/50 border border-rose-800/70 text-xs sm:text-sm text-rose-200">
              {displayedError}
            </div>
          )}

          {notice && (
            <div className="p-3.5 rounded-xl bg-emerald-950/50 border border-emerald-800/70 text-xs sm:text-sm text-emerald-200">
              {notice}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Username
                  </label>
                  <div className="relative">
                    <AtSign className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      maxLength={32}
                      value={username}
                      onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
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
                    placeholder="Alex Morgan"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm text-white"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="player@example.com"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm text-white"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-medium text-slate-300">Password</label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    className="text-xs text-emerald-400 hover:text-emerald-300 transition-colors"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'register' ? 'Minimum 6 characters' : 'Enter your password'}
                  className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm text-white"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {mode === 'register' && (
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Referral Code (Optional)
                </label>
                <input
                  type="text"
                  maxLength={24}
                  value={referralCode}
                  onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                  placeholder="CPXXXXXX"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm font-mono text-white uppercase"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={isSigningIn}
              className="w-full inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-semibold text-sm transition-colors"
            >
              {mode === 'login' ? (
                <>
                  <span>{isSigningIn ? 'Signing In...' : 'Sign In with Email & Password'}</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              ) : (
                <>
                  <UserPlus className="w-4 h-4" />
                  <span>{isSigningIn ? 'Creating Account...' : 'Create Account'}</span>
                </>
              )}
            </button>
          </form>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-slate-800" />
            <span className="mx-3 text-xs text-slate-500">or</span>
            <div className="flex-grow border-t border-slate-800" />
          </div>

          <button
            type="button"
            onClick={onGoogleSignIn}
            disabled={isSigningIn}
            className="w-full inline-flex items-center justify-center gap-2.5 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-700 hover:border-slate-500 disabled:opacity-60 text-slate-100 font-medium text-sm transition-colors"
          >
            <span>Continue with Google</span>
            <ArrowRight className="w-4 h-4 text-slate-400" />
          </button>
        </div>
      </main>

      <footer className="border-t border-slate-800/80 px-6 py-4 text-xs text-slate-500">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <span>{siteSettings.siteName} · Color Prediction Platform</span>
          <span>Secured with Verified Authentication & Ledger Protection</span>
        </div>
      </footer>
    </div>
  );
};

interface VerifyEmailGateProps {
  siteName: string;
  email: string;
  onCheckVerified: () => Promise<void>;
  onResend: () => Promise<void>;
  onSignOut: () => Promise<void>;
  checking: boolean;
  message: string | null;
  error: string | null;
}

export const VerifyEmailGate: React.FC<VerifyEmailGateProps> = ({
  siteName,
  email,
  onCheckVerified,
  onResend,
  onSignOut,
  checking,
  message,
  error,
}) => {
  return (
    <div className="min-h-screen bg-[#0B0F19] text-slate-100 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-[#111827] border border-slate-800 rounded-2xl p-6 sm:p-8 space-y-5">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-emerald-400">
            <Mail className="w-4 h-4" />
            <span>{siteName} · Email Verification Required</span>
          </div>
          <h1 className="text-2xl font-bold text-white font-display">Verify Your Email Address</h1>
          <p className="text-sm text-slate-400 leading-relaxed">
            We sent a verification link to <strong className="text-white">{email}</strong>. Open the link in your inbox, then click Continue below to unlock your wallet and arena access.
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-800 text-xs text-rose-200">
            {error}
          </div>
        )}
        {message && (
          <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-800 text-xs text-emerald-200">
            {message}
          </div>
        )}

        <div className="space-y-3">
          <button
            type="button"
            disabled={checking}
            onClick={onCheckVerified}
            className="w-full min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
            <span>{checking ? 'Checking...' : "I've Verified — Continue"}</span>
          </button>

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={checking}
              onClick={onResend}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors"
            >
              Resend Email
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0B0F19] border border-slate-700 hover:border-slate-500 text-slate-300 text-xs font-medium transition-colors"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface OnboardingModalProps {
  user: UserProfile;
  initialReferralCode?: string;
  onCompleted: () => void;
}

export const OnboardingCard: React.FC<OnboardingModalProps> = ({
  user,
  initialReferralCode = '',
  onCompleted,
}) => {
  const [username, setUsername] = useState(user.username || '');
  const [displayName, setDisplayName] = useState(user.displayName);
  const [phone, setPhone] = useState(user.phone);
  const [payoutHandle, setPayoutHandle] = useState(user.payoutHandle);
  const [referralCodeInput, setReferralCodeInput] = useState(
    user.referredByCode || initialReferralCode
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await updateProfileSettings(user, {
        displayName,
        username: username.trim() ? username : undefined,
        phone,
        payoutHandle,
        referralCodeInput: user.referredByUid ? '' : referralCodeInput,
        markCompleted: true,
      });
      if (res.usernameError) {
        setError(res.usernameError);
        setSaving(false);
        return;
      }
      if (res.referralError) {
        setError(res.referralError);
        setSaving(false);
        return;
      }
      onCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save registration details.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto my-8 bg-[#111827] border border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
      <div className="space-y-2">
        <div className="inline-flex items-center gap-2 text-xs font-medium text-emerald-400">
          <CheckCircle2 className="w-4 h-4" />
          <span>Account Created · {formatCurrency(user.walletBalance)} Welcome Balance Ready</span>
        </div>
        <h2 className="text-2xl font-bold text-white font-display">Complete Player Registration</h2>
        <p className="text-sm text-slate-400">
          Confirm your unique username, player name, optional payout handle for withdrawals, and referral invite code.
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-800 text-sm text-rose-200">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Username (Unique Handle)
            </label>
            <div className="relative">
              <AtSign className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                maxLength={32}
                value={username}
                onChange={(e) =>
                  setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))
                }
                className="w-full pl-9 pr-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm font-mono text-white"
                placeholder="player_01"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Display Name</label>
            <input
              type="text"
              required
              maxLength={80}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm text-white"
              placeholder="Your player name"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Phone Number (Optional)
            </label>
            <input
              type="tel"
              maxLength={32}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm text-white"
              placeholder="+91 98765 43210"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Referral Code (Optional)
            </label>
            <input
              type="text"
              maxLength={24}
              disabled={Boolean(user.referredByCode)}
              value={referralCodeInput}
              onChange={(e) => setReferralCodeInput(e.target.value.toUpperCase())}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm font-mono text-white uppercase disabled:opacity-60"
              placeholder="CPXXXXXX"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Default Withdrawal Handle (UPI / Wallet / Bank ID)
          </label>
          <input
            type="text"
            maxLength={120}
            value={payoutHandle}
            onChange={(e) => setPayoutHandle(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm text-white"
            placeholder="e.g. player@upi or TRC20 address"
          />
        </div>

        <div className="pt-2 flex flex-col sm:flex-row gap-3">
          <button
            type="submit"
            disabled={saving}
            className="flex-1 min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-semibold transition-colors"
          >
            {saving ? 'Saving Profile...' : 'Enter Prediction Arena'}
          </button>
        </div>
      </form>
    </div>
  );
};
