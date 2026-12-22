import type { User } from '@supabase/supabase-js';
import { useState } from 'react';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { BTN_ACTION_GOLD } from '@/shared/ui/buttonStyles';

const PHONE_LOGIN_SUFFIX = '@staff.manaoori.app';

/**
 * Shows how this account signs in and lets a phone account also connect Google.
 * The person is already signed in (so we know the account is theirs) and proves the Google
 * account through Google itself, so no SMS is needed to link the two.
 */
export function SignInMethodsCard({ user }: { readonly user: User | null }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!user) {
    return null;
  }

  const email = user.email ?? '';
  const isPhoneLogin = email.endsWith(PHONE_LOGIN_SUFFIX);
  const phoneDigits = isPhoneLogin ? email.slice(0, email.length - PHONE_LOGIN_SUFFIX.length) : '';
  const hasGoogle = (user.identities ?? []).some((identity) => identity.provider === 'google');

  const connectGoogle = async () => {
    setBusy(true);
    setError(null);
    try {
      const { error: linkError } = await getSupabaseClient().auth.linkIdentity({
        provider: 'google',
        options: { redirectTo: window.location.href },
      });
      if (linkError) {
        setError(
          /manual linking/i.test(linkError.message)
            ? 'Connecting Google is not switched on yet. Please ask the admin.'
            : /already/i.test(linkError.message)
              ? 'That Google account already has its own Mana Oori account.'
              : linkError.message,
        );
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-2 rounded-3xl border border-line bg-white p-4 shadow-2xs">
      <h2 className="m-0 text-sm font-extrabold text-ink">How you sign in</h2>
      <p className="m-0 text-[12px] text-ink">
        {isPhoneLogin ? `Phone number ${phoneDigits}` : `Email ${email}`}
      </p>
      {hasGoogle ? (
        <p className="m-0 text-[12px] font-bold text-success">Google is connected to this account.</p>
      ) : (
        <div className="flex items-center justify-between gap-2">
          <p className="m-0 text-[11px] text-muted">
            Connect Google so you can sign in either way with the same orders and addresses.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void connectGoogle()}
            className={`inline-flex shrink-0 items-center rounded-full px-3 py-1.5 text-xs font-bold disabled:opacity-60 ${BTN_ACTION_GOLD}`}
          >
            Connect Google
          </button>
        </div>
      )}
      {error ? (
        <p role="alert" className="m-0 rounded-xl border border-error/40 bg-error-bg px-3 py-2 text-[12px] font-bold text-error">
          {error}
        </p>
      ) : null}
    </section>
  );
}
