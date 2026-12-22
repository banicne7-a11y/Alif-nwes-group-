import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { AlertTriangle, Database, X } from 'lucide-react';
import { auth } from '../../services/firebase';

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

type SupabaseStatus = 'checking' | 'connected' | 'disconnected' | 'error';

export const FirebaseQuotaBanner: React.FC = () => {
  const [isFirebaseExhausted, setIsFirebaseExhausted] = useState<boolean>(() =>
    isQuotaBackoffActive()
  );
  const [supabaseStatus, setSupabaseStatus] = useState<SupabaseStatus>('checking');
  const [supabaseError, setSupabaseError] = useState<string>('');
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);
  const [dismissed, setDismissed] = useState(false);

  const checkSupabaseStatus = useCallback(async () => {
    if (typeof window === 'undefined') return;
    const user = auth.currentUser;
    if (!user) {
      setSupabaseStatus('disconnected');
      setPendingSyncCount(0);
      return;
    }

    try {
      const token = await user.getIdToken();
      if (!token) {
        setSupabaseStatus('disconnected');
        return;
      }
      const res = await fetch('/api/supabase-sync?action=status', {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
        cache: 'no-store',
      });
      if (!res.ok) {
        setSupabaseStatus('disconnected');
        return;
      }
      const json: any = await res.json().catch(() => null);
      if (json?.configured && json?.ok && json?.dbReachable !== false) {
        setSupabaseStatus('connected');
        setSupabaseError('');
        setPendingSyncCount(Math.max(0, Number(json.pendingCount) || 0));
      } else if (json?.configured && json?.ok === false) {
        setSupabaseStatus('error');
        setSupabaseError(String(json.error || 'Supabase query failed'));
        setPendingSyncCount(0);
      } else {
        setSupabaseStatus('disconnected');
        setSupabaseError('');
        setPendingSyncCount(0);
      }
    } catch {
      setSupabaseStatus('disconnected');
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleExceeded = () => {
      setIsFirebaseExhausted(true);
      setDismissed(false);
      void checkSupabaseStatus();
    };

    const handleCleared = () => {
      setIsFirebaseExhausted(false);
      setDismissed(false);
      void checkSupabaseStatus();
    };

    const handleSupabaseUpdated = () => {
      void checkSupabaseStatus();
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key === QUOTA_BACKOFF_KEY) {
        const active = isQuotaBackoffActive();
        setIsFirebaseExhausted(active);
        setDismissed(false);
        void checkSupabaseStatus();
      }
    };

    window.addEventListener('app:firebase-quota-exceeded', handleExceeded);
    window.addEventListener('app:firebase-quota-cleared', handleCleared);
    window.addEventListener('app:supabase-sync-updated', handleSupabaseUpdated);
    window.addEventListener('storage', handleStorage);

    const unsubscribeAuth = onAuthStateChanged(auth, () => {
      void checkSupabaseStatus();
    });

    if (isQuotaBackoffActive()) {
      setIsFirebaseExhausted(true);
    }

    return () => {
      window.removeEventListener('app:firebase-quota-exceeded', handleExceeded);
      window.removeEventListener('app:firebase-quota-cleared', handleCleared);
      window.removeEventListener('app:supabase-sync-updated', handleSupabaseUpdated);
      window.removeEventListener('storage', handleStorage);
      unsubscribeAuth();
    };
  }, [checkSupabaseStatus]);

  // Automatically re-enable Firebase indicator when backoff window expires
  useEffect(() => {
    if (!isFirebaseExhausted || typeof window === 'undefined') return;
    let timer: number | undefined;
    try {
      const until = Number(window.localStorage.getItem(QUOTA_BACKOFF_KEY) || 0);
      const remaining = until - Date.now();
      if (remaining > 0) {
        timer = window.setTimeout(() => {
          if (!isQuotaBackoffActive()) {
            setIsFirebaseExhausted(false);
            setDismissed(false);
          }
        }, Math.min(remaining + 250, 2147483647));
      }
    } catch {
      // Ignore storage errors
    }
    return () => {
      if (timer) window.clearTimeout(timer);
    };
  }, [isFirebaseExhausted]);

  if (dismissed) return null;

  const firebaseActive = !isFirebaseExhausted;
  const supabaseActive = supabaseStatus === 'connected';
  const supabaseHasError = supabaseStatus === 'error';
  const isCheckingSupabase = supabaseStatus === 'checking';

  const showBoth = firebaseActive && supabaseActive;
  const showSupabaseOnly = !firebaseActive && supabaseActive;
  const showFirebaseOnly = firebaseActive && !supabaseActive;

  let containerClass = 'bg-red-600 text-white border-red-700';
  let closeHoverClass = 'hover:bg-red-700/80';
  let activeLabel = '';
  let message = '';
  let isWarning = false;

  if (showBoth) {
    containerClass = 'bg-emerald-600 text-white border-emerald-700';
    closeHoverClass = 'hover:bg-emerald-700/80';
    activeLabel = 'Firebase + Supabase';
    message = 'দুটো ডাটাবেজই চালু আছে — নতুন কাজ অটোমেটিক দুটোতেই সেভ হচ্ছে।';
  } else if (showSupabaseOnly) {
    containerClass = 'bg-amber-500 text-slate-950 border-amber-600';
    closeHoverClass = 'hover:bg-amber-600/30';
    activeLabel = 'Supabase';
    message =
      'ফায়ারবেস ফ্রি লিমিট শেষ — এখন Supabase দিয়ে চলছে (দুপুর ২টার পর ফায়ারবেস ফিরলে অটোমেটিক সিঙ্ক হবে)।';
  } else if (showFirebaseOnly) {
    containerClass = supabaseHasError
      ? 'bg-sky-700 text-white border-sky-800'
      : 'bg-sky-600 text-white border-sky-700';
    closeHoverClass = 'hover:bg-sky-800/80';
    activeLabel = 'Firebase';
    message = isCheckingSupabase
      ? 'ফায়ারবেস চালু আছে — Supabase স্ট্যাটাস যাচাই হচ্ছে...'
      : supabaseHasError
      ? `ফায়ারবেস চালু আছে, কিন্তু Supabase-এ সমস্যা (${supabaseError})।`
      : 'ফায়ারবেস চালু আছে।';
  } else {
    isWarning = true;
    activeLabel = 'ক্যাশ মোড';
    message = isCheckingSupabase
      ? 'ফায়ারবেস লিমিট শেষ — Supabase কানেকশন যাচাই হচ্ছে...'
      : supabaseHasError
      ? `ফায়ারবেস লিমিট শেষ এবং Supabase-এ সমস্যা (${supabaseError})।`
      : 'আজকের ফ্রি দৈনিক কোটা পূর্ণ হওয়ায় ক্যাশ থেকে তথ্য দেখানো হচ্ছে (প্রতিদিন দুপুর ২টার পর লিমিট রিসেট হয়)।';
  }

  return (
    <div
      role={isWarning ? 'alert' : 'status'}
      aria-live="polite"
      className={`w-full border-b px-4 py-2 shadow-sm z-50 relative transition-colors ${containerClass}`}
    >
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
        <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1 min-w-0 text-xs sm:text-sm font-medium leading-snug">
          {isWarning ? (
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-200" aria-hidden="true" />
          ) : (
            <Database className="w-4 h-4 shrink-0 opacity-95" aria-hidden="true" />
          )}

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="font-bold">সক্রিয় ডাটাবেজ:</span>
            {showBoth ? (
              <>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-white/20 text-white">
                  Firebase
                </span>
                <span className="font-bold">+</span>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-white/20 text-white">
                  Supabase
                </span>
              </>
            ) : (
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold ${
                  showSupabaseOnly
                    ? 'bg-slate-950/15 text-slate-950'
                    : 'bg-white/20 text-white'
                }`}
              >
                {activeLabel}
              </span>
            )}
          </div>

          <p className="min-w-0">
            — {message}
            {supabaseActive && pendingSyncCount > 0 && (
              <span className="ml-1.5 font-bold">
                (সিঙ্ক বাকি: {pendingSyncCount}টি)
              </span>
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="নোটিশ বন্ধ করুন"
          className={`p-1 rounded-md transition-colors shrink-0 cursor-pointer ${closeHoverClass}`}
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
