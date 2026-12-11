import React, { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

interface AdminLoginGateProps {
  onUnlocked: (token: string) => void;
}

type AdminLockMode = 'loading' | 'setup' | 'claimed' | 'env';

export const AdminLoginGate: React.FC<AdminLoginGateProps> = ({ onUnlocked }) => {
  const [mode, setMode] = useState<AdminLockMode>('loading');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/admin-lock/status');
        if (!res.ok) {
          throw new Error('Unable to check Admin lock status.');
        }
        const data = (await res.json()) as { mode?: AdminLockMode };
        if (!cancelled) {
          setMode(data.mode || 'env');
        }
      } catch (err) {
        if (!cancelled) {
          setMode('env');
          setError(
            err instanceof Error ? err.message : 'Unable to reach Admin verification service.'
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanUsername = username.trim();
    if (!cleanUsername) {
      setError('Please enter your username.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = mode === 'setup' ? '/api/admin-lock/claim' : '/api/admin-lock/verify';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: cleanUsername, password }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        token?: string;
        error?: string;
      };

      if (!res.ok || !data.token) {
        if (res.status === 409 && mode === 'setup') {
          setMode('claimed');
        }
        setError(data.error || 'Invalid username or password.');
        setSubmitting(false);
        return;
      }

      onUnlocked(data.token);
    } catch {
      setError('Network error while verifying admin credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="py-8 sm:py-14 flex items-center justify-center px-4">
      <div className="w-full max-w-[380px] bg-white border border-slate-300 rounded-xl p-8 sm:p-10 shadow-xl text-slate-900">
        <h1 className="text-3xl font-bold text-[#2E2E2E] text-center tracking-tight">
          Login
        </h1>

        {mode === 'setup' && (
          <p className="mt-2.5 text-xs text-center text-slate-500 leading-relaxed">
            First-time Admin setup: enter your chosen Username and Password to claim and unlock Admin access.
          </p>
        )}

        {error && (
          <div className="mt-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-5">
          <div>
            <label
              htmlFor="admin-login-username"
              className="block text-sm font-normal text-[#4A4A4A] mb-1.5"
            >
              Username
            </label>
            <input
              id="admin-login-username"
              type="text"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full h-11 px-3.5 rounded-md bg-white border border-[#9E9E9E] focus:border-[#E5B82E] focus:outline-none text-sm text-slate-900"
            />
          </div>

          <div>
            <label
              htmlFor="admin-login-password"
              className="block text-sm font-normal text-[#4A4A4A] mb-1.5"
            >
              Password
            </label>
            <div className="relative">
              <input
                id="admin-login-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full h-11 pl-3.5 pr-10 rounded-md bg-white border border-[#9E9E9E] focus:border-[#E5B82E] focus:outline-none text-sm text-slate-900"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || mode === 'loading'}
            className="w-full min-h-[46px] rounded-full bg-[#F6C844] hover:bg-[#eab92e] disabled:opacity-60 text-[#1F1F1F] font-medium text-base transition-colors shadow-xs"
          >
            {submitting ? 'Checking...' : 'Submit'}
          </button>
        </form>
      </div>
    </div>
  );
};
