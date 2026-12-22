import { Loader2, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { useAuth } from '../model/AuthProvider';
import { staffLoginId } from './StaffSignInSheet';

interface CustomerSignInSheetProps {
  readonly initialMode?: 'signin' | 'signup';
  readonly onClose: () => void;
}

const inputClass =
  'w-full rounded-xl border border-line bg-white px-3.5 py-3 text-sm text-ink focus:border-brand focus:outline-none';

function describeProblem(message: string): string {
  if (message.includes('USER_EXISTS')) {
    return 'This number already has an account. Please sign in instead.';
  }
  if (message.includes('Invalid login credentials')) {
    return 'Wrong phone, email or password. Please try again.';
  }
  if (message.includes('already registered')) {
    return 'This email already has an account. Please sign in instead.';
  }
  return message;
}

/**
 * Customer sign in and sign up with a phone number or an email, plus a password.
 * Phone accounts work without any SMS service.
 */
export function CustomerSignInSheet({ initialMode = 'signin', onClose }: CustomerSignInSheetProps) {
  const { signInWithPassword, signUpWithPassword } = useAuth();
  const [mode, setMode] = useState<'signin' | 'signup'>(initialMode);
  const [name, setName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isEmail = identifier.includes('@');

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const id = identifier.trim();
    if (!isEmail && id.replace(/\D/g, '').length < 10) {
      setError('Enter a 10 digit phone number or an email address.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'signin') {
        const err = await signInWithPassword(staffLoginId(id), password);
        if (err) setError(describeProblem(err));
        return;
      }

      if (isEmail) {
        const res = await signUpWithPassword({
          email: id,
          password,
          fullName: name.trim() || 'Mana Oori Member',
          phone: '',
          accountType: 'BUYER',
        });
        if (res.error) {
          setError(describeProblem(res.error));
        } else if (res.needsConfirmation) {
          setNotice(`We sent a confirmation link to ${id}. Open it, then sign in.`);
          setMode('signin');
        }
        return;
      }

      const { error: rpcError } = await getSupabaseClient().rpc('signup_phone_customer', {
        p_phone: id,
        p_name: name.trim(),
        p_password: password,
      });
      if (rpcError) {
        setError(describeProblem(rpcError.message));
        return;
      }
      const err = await signInWithPassword(staffLoginId(id), password);
      if (err) setError(describeProblem(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="absolute inset-0 z-20 flex flex-col justify-end bg-[rgba(10,25,17,0.55)]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Sign in or create account"
        className="flex max-h-[92dvh] flex-col gap-3 overflow-y-auto rounded-t-[28px] bg-white px-4 py-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <b className="text-[17px] leading-[normal] font-bold">
              {mode === 'signin' ? 'Welcome back' : 'Create your account'}
            </b>
            <p className="mt-0.5 text-[12px] text-muted">
              Use your phone number or email. Sign in the same way each time to see your orders.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-tint text-brand"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-bg p-1 text-xs font-extrabold">
          {(['signin', 'signup'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m);
                setError(null);
              }}
              className={`rounded-xl py-2 ${mode === m ? 'bg-ink text-white' : 'text-muted'}`}
            >
              {m === 'signin' ? 'Sign in' : 'Create account'}
            </button>
          ))}
        </div>

        {error ? (
          <p role="alert" className="m-0 rounded-[14px] bg-error-bg px-3.5 py-3 text-[13px] leading-[18px] font-bold text-error">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p role="status" className="m-0 rounded-[14px] bg-success-bg px-3.5 py-3 text-[13px] leading-[18px] font-bold text-success">
            {notice}
          </p>
        ) : null}

        <form onSubmit={(e) => void submit(e)} className="space-y-2.5">
          {mode === 'signup' ? (
            <input
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
              autoComplete="name"
              className={inputClass}
            />
          ) : null}
          <input
            type="text"
            required
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="Phone number or email"
            autoComplete="username"
            inputMode="email"
            className={inputClass}
          />
          <input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={mode === 'signup' ? 'Create a password (min 6)' : 'Password'}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            className={inputClass}
          />
          <button
            type="submit"
            disabled={busy}
            className="flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-brand text-sm font-extrabold text-white disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
            {mode === 'signin' ? 'Sign in' : 'Create account'}
          </button>
        </form>
      </div>
    </div>
  );
}
