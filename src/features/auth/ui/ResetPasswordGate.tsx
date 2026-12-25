import { useEffect, useState, type FormEvent } from 'react';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';

/**
 * The "forgot password" email opens the app with a recovery session. Without this screen the
 * person lands signed in but can never set the new password.
 */
export function ResetPasswordGate() {
  const [active, setActive] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    if (typeof window !== 'undefined' && window.location.hash.includes('type=recovery')) {
      setActive(true);
    }
    const { data } = getSupabaseClient().auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') setActive(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  if (!active) return null;

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    if (password.length < 6) {
      setError('Use at least 6 characters.');
      return;
    }
    setBusy(true);
    const { error: updateError } = await getSupabaseClient().auth.updateUser({ password });
    setBusy(false);
    if (updateError) {
      setError(updateError.message);
      return;
    }
    setDone(true);
    window.history.replaceState(null, '', window.location.pathname);
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/50 sm:items-center">
      <form
        onSubmit={(e) => void submit(e)}
        className="w-full max-w-sm rounded-t-3xl bg-white p-5 shadow-xl sm:rounded-3xl"
      >
        <h2 className="m-0 text-lg font-extrabold text-ink">Set a new password</h2>
        {done ? (
          <>
            <p className="m-0 mt-2 text-sm text-muted">Your password is updated. You are signed in.</p>
            <button
              type="button"
              onClick={() => setActive(false)}
              className="mt-4 w-full rounded-full bg-brand px-4 py-3 text-sm font-bold text-white"
            >
              Continue
            </button>
          </>
        ) : (
          <>
            <p className="m-0 mt-1 text-sm text-muted">Choose a password you will remember.</p>
            <input
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="New password (min 6)"
              className="mt-3 w-full rounded-xl border border-line px-3 py-3 text-sm"
            />
            {error ? <p className="m-0 mt-2 text-xs font-bold text-error">{error}</p> : null}
            <button
              type="submit"
              disabled={busy}
              className="mt-4 w-full rounded-full bg-brand px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
            >
              {busy ? 'Saving' : 'Save password'}
            </button>
            <button
              type="button"
              onClick={() => setActive(false)}
              className="mt-2 w-full rounded-full px-4 py-2 text-xs font-bold text-muted"
            >
              Not now
            </button>
          </>
        )}
      </form>
    </div>
  );
}
