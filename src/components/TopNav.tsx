import React from 'react';
import { Home, Lock, LogOut, ShieldCheck, UserCircle, Users, Wallet } from 'lucide-react';
import { formatCurrency } from '../lib/gameEngine';

export type AppTab = 'arena' | 'wallet' | 'referrals' | 'profile' | 'admin';

interface TopNavProps {
  siteName: string;
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  walletBalance: number;
  isAdmin: boolean;
  onSignOut: () => void;
  pendingAdminCount: number;
}

export const TopNav: React.FC<TopNavProps> = ({
  siteName,
  activeTab,
  onSelectTab,
  walletBalance,
  isAdmin,
  onSignOut,
  pendingAdminCount,
}) => {
  const navItems: { id: AppTab; label: string; icon: React.ReactNode }[] = [
    { id: 'arena', label: 'Home', icon: <Home className="w-5 h-5" /> },
    { id: 'wallet', label: 'Wallet', icon: <Wallet className="w-5 h-5" /> },
    { id: 'referrals', label: 'Referrals', icon: <Users className="w-5 h-5" /> },
    { id: 'profile', label: 'Profile', icon: <UserCircle className="w-5 h-5" /> },
  ];

  if (isAdmin) {
    navItems.push({
      id: 'admin',
      label: pendingAdminCount > 0 ? `IFN (${pendingAdminCount})` : 'IFN',
      icon: <ShieldCheck className="w-5 h-5" />,
    });
  }

  return (
    <>
      {/* Desktop & Mobile Top Header — Strict 3-Zone Contract */}
      <header className="sticky top-0 z-30 bg-[#0B0F19]/90 backdrop-blur-md border-b border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => onSelectTab('arena')}
            className="text-lg sm:text-xl font-bold tracking-tight text-white font-display whitespace-nowrap shrink-0 hover:text-emerald-400 transition-colors"
          >
            {siteName}
          </button>

          {/* Zone 2: Clean Typography Nav Links (Desktop) */}
          <nav className="hidden md:flex items-center gap-6" aria-label="Primary Navigation">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              const isAdminNav = item.id === 'admin';
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`py-1.5 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 inline-flex items-center gap-1.5 transition-colors ${
                    active
                      ? 'text-white border-emerald-500'
                      : isAdminNav
                      ? 'text-emerald-400/90 border-transparent hover:text-emerald-300'
                      : 'text-slate-400 border-transparent hover:text-slate-200'
                  }`}
                >
                  {isAdminNav && <ShieldCheck className="w-4 h-4 shrink-0" />}
                  <span>{item.label}</span>
                  {isAdminNav && <Lock className="w-3 h-3 text-emerald-400/80 shrink-0" aria-label="Owner Locked" />}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Primary Balance + Sign Out Action */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onSelectTab('wallet')}
              className="px-3.5 py-2 rounded-lg bg-slate-900 border border-slate-800 hover:border-slate-700 text-xs sm:text-sm font-mono font-semibold text-emerald-400 whitespace-nowrap shrink-0 transition-colors"
              title="Open Wallet"
            >
              {formatCurrency(walletBalance)}
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-300 hover:text-white text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
              title="Sign Out"
              aria-label="Sign Out"
            >
              <LogOut className="w-4 h-4 sm:mr-1.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Bottom Tab Bar — <=15% Mobile Viewport Cap */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0B0F19]/95 backdrop-blur-md border-t border-slate-800"
        aria-label="Mobile Navigation"
      >
        <div
          className={`grid h-16 items-center ${
            isAdmin ? 'grid-cols-5' : 'grid-cols-4'
          }`}
        >
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex flex-col items-center justify-center min-h-[44px] py-1 transition-colors ${
                  active ? 'text-emerald-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {item.icon}
                <span className="text-[11px] font-medium tracking-tight mt-0.5 whitespace-nowrap truncate max-w-[72px]">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
};
