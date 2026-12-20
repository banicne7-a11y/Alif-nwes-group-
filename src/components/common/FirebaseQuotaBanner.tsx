import React, { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';

const QUOTA_BACKOFF_KEY = 'alif_fb_quota_backoff_until';

function isQuotaBackoffActive(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = Number(window.localStorage.getItem(QUOTA_BACKOFF_KEY) || 0);
    return Number.isFinite(raw) && Date.now() < raw;
  } catch {
    return false;
  }
}

export const FirebaseQuotaBanner: React.FC = () => {
  const [isExhausted, setIsExhausted] = useState<boolean>(() => isQuotaBackoffActive());
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleExceeded = () => {
      setIsExhausted(true);
      setDismissed(false);
    };

    const handleCleared = () => {
      setIsExhausted(false);
      setDismissed(false);
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key === QUOTA_BACKOFF_KEY) {
        const active = isQuotaBackoffActive();
        setIsExhausted(active);
        if (active) setDismissed(false);
      }
    };

    window.addEventListener('app:firebase-quota-exceeded', handleExceeded);
    window.addEventListener('app:firebase-quota-cleared', handleCleared);
    window.addEventListener('storage', handleStorage);

    // Sync state on mount in case an event fired before React mounted
    if (isQuotaBackoffActive()) {
      setIsExhausted(true);
    }

    return () => {
      window.removeEventListener('app:firebase-quota-exceeded', handleExceeded);
      window.removeEventListener('app:firebase-quota-cleared', handleCleared);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  // Automatically clear when backoff window expires
  useEffect(() => {
    if (!isExhausted || typeof window === 'undefined') return;
    let timer: number | undefined;
    try {
      const until = Number(window.localStorage.getItem(QUOTA_BACKOFF_KEY) || 0);
      const remaining = until - Date.now();
      if (remaining > 0) {
        timer = window.setTimeout(() => {
          if (!isQuotaBackoffActive()) {
            setIsExhausted(false);
          }
        }, Math.min(remaining + 250, 2147483647));
      }
    } catch {
      // Ignore storage errors
    }
    return () => {
      if (timer) window.clearTimeout(timer);
    };
  }, [isExhausted]);

  if (!isExhausted || dismissed) return null;

  return (
    <div
      role="alert"
      aria-live="polite"
      className="w-full bg-red-600 text-white border-b border-red-700 px-4 py-2.5 shadow-sm z-50 relative"
    >
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0 text-xs sm:text-sm font-medium leading-snug">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-200" aria-hidden="true" />
          <p className="truncate sm:whitespace-normal">
            <strong className="font-bold">ফায়ারবেস লিমিট শেষ হয়ে গেছে</strong> — আজকের ফ্রি দৈনিক কোটা পূর্ণ হওয়ায় ক্যাশ থেকে তথ্য দেখানো হচ্ছে (প্রতিদিন দুপুর ২টার পর লিমিট রিসেট হয়)।
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="নোটিশ বন্ধ করুন"
          className="p-1 rounded-md hover:bg-red-700/80 transition-colors shrink-0 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
