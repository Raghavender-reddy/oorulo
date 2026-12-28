import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { isNativeApp, NATIVE_AUTH_REDIRECT } from '@/shared/lib/nativeApp';
import { useState, type FormEvent } from 'react';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { useAuth } from '../model/AuthProvider';
import { staffLoginId } from './StaffSignInSheet';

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

/** Phone or email plus password, for signing in or creating a customer account. */
export function CustomerAuthForm({ initialMode = 'signin' }: { readonly initialMode?: 'signin' | 'signup' }) {
  const { signInWithPassword, signUpWithPassword } = useAuth();
  const [mode, setMode] = useState<'signin' | 'signup'>(initialMode);
  const [name, setName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isEmail = identifier.includes('@');

  const handleForgotPassword = async () => {
    setError(null);
    setNotice(null);
    const trimmed = identifier.trim();
    if (!trimmed || !trimmed.includes('@')) {
      setError('Enter your email address above first to reset your password.');
      return;
    }
    setBusy(true);
    try {
      const { error: resetErr } = await getSupabaseClient().auth.resetPasswordForEmail(trimmed, {
        redirectTo: isNativeApp() ? NATIVE_AUTH_REDIRECT : `${window.location.origin}/login`,
      });
      if (resetErr) {
        setError(describeProblem(resetErr.message));
        return;
      }
      setNotice(`Password reset link sent to ${trimmed}. Check your inbox.`);
    } finally {
      setBusy(false);
    }
  };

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
    <div className="space-y-3">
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
          onChange={(e) => {
            setIdentifier(e.target.value);
            setError(null);
            setNotice(null);
          }}
          placeholder="Phone number or email"
          autoComplete="username"
          inputMode="email"
          className={inputClass}
        />
        <div className="relative">
          <input
            type={showPassword ? 'text' : 'password'}
            required
            minLength={6}
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setError(null);
              setNotice(null);
            }}
            placeholder={mode === 'signup' ? 'Create a password (min 6)' : 'Password'}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            className={`${inputClass} pr-11`}
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1 text-muted hover:text-ink"
          >
            {showPassword ? (
              <EyeOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Eye className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
        {mode === 'signin' ? (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void handleForgotPassword()}
              className="text-xs font-bold text-brand hover:underline"
            >
              Forgot password?
            </button>
          </div>
        ) : null}
        <button
          type="submit"
          disabled={busy}
          className="flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-brand text-sm font-extrabold text-white disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          {mode === 'signin' ? 'Sign in' : 'Create account'}
        </button>
      </form>

      <button
        type="button"
        onClick={() => {
          setMode(mode === 'signin' ? 'signup' : 'signin');
          setError(null);
          setNotice(null);
        }}
        className="flex min-h-11 w-full items-center justify-center text-[13px] font-extrabold text-brand"
      >
        {mode === 'signin' ? 'New here? Create an account' : 'Already have an account? Sign in'}
      </button>
    </div>
  );
}
