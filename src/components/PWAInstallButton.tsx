import React, { useState } from 'react';
import { Download, Smartphone, WifiOff } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  showAlwaysInSettings?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  showAlwaysInSettings = false,
}) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    if (!showAlwaysInSettings) return null;
    return (
      <div className="text-xs font-medium text-emerald-400">
        Installed as Standalone App
      </div>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold whitespace-nowrap shrink-0 transition-colors"
      >
        <Download className="w-4 h-4" />
        Install Android App
      </button>
    );
  }

  if (isIOS || isAndroid || showAlwaysInSettings) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-sm font-medium whitespace-nowrap shrink-0 transition-colors"
        >
          <Smartphone className="w-4 h-4 text-emerald-400" />
          {isIOS ? 'Install on iPhone / iPad' : 'Install on Android'}
        </button>

        {showGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-2xl bg-[#111827] border border-slate-800 p-6 space-y-4">
              <h3 className="text-lg font-semibold text-white font-display">
                {isIOS ? 'Install on iOS Safari' : 'Install on Android Chrome'}
              </h3>
              {isIOS ? (
                <ol className="text-sm text-slate-300 space-y-2 list-decimal list-inside leading-relaxed">
                  <li>Tap the <strong>Share</strong> button in the Safari toolbar.</li>
                  <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                  <li>Tap <strong>Add</strong> to launch Colour Games fullscreen.</li>
                </ol>
              ) : (
                <ol className="text-sm text-slate-300 space-y-2 list-decimal list-inside leading-relaxed">
                  <li>Open this page in <strong>Google Chrome</strong> on Android.</li>
                  <li>Tap the <strong>⋮</strong> menu in the top-right corner.</li>
                  <li>Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
                </ol>
              )}
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-full min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 md:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-950/95 border border-amber-700 px-3.5 py-2 text-xs font-medium text-amber-200 shadow-lg">
      <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
      <span>Offline Mode — Cached data active</span>
    </div>
  );
};
