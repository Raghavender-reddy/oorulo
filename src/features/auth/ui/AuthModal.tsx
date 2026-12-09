import { CheckCircle2, Loader2, LogIn, UserPlus, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { OoruLoLogo } from '@/shared/ui/OoruLoBrand';
import { useAuth } from '../model/AuthProvider';

export function AuthModal() {
  const {
    isAuthModalOpen,
    authModalDefaultMode,
    closeAuthModal,
    signInWithPassword,
    signUpWithPassword,
  } = useAuth();

  const [mode, setMode] = useState<'signin' | 'signup'>(authModalDefaultMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [accountType, setAccountType] = useState<'BUYER' | 'SELLER'>('BUYER');
  const [isSubmitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmationSent, setConfirmationSent] = useState(false);

  useEffect(() => {
    setMode(authModalDefaultMode);
    setErrorMsg(null);
    setConfirmationSent(false);
  }, [authModalDefaultMode, isAuthModalOpen]);

  if (!isAuthModalOpen) {
    return null;
  }

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);

    if (mode === 'signin') {
      const err = await signInWithPassword(email, password);
      setSubmitting(false);
      if (err) {
        setErrorMsg(err);
      }
      return;
    }

    if (fullName.trim().length < 2) {
      setSubmitting(false);
      setErrorMsg('Please enter your full name.');
      return;
    }

    const res = await signUpWithPassword({
      email,
      password,
      fullName,
      phone,
      accountType,
    });
    setSubmitting(false);

    if (res.error) {
      setErrorMsg(res.error);
      return;
    }
    if (res.needsConfirmation) {
      setConfirmationSent(true);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Account sign in or registration"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/55 p-0 sm:items-center sm:p-4"
    >
      <div className="w-full max-w-md rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <OoruLoLogo compact />
            <h2 className="mt-1 text-sm font-bold text-slate-800">
              {mode === 'signin' ? 'Sign in to OoruLo' : 'Create Your OoruLo Account'}
            </h2>
          </div>
          <button
            type="button"
            onClick={closeAuthModal}
            aria-label="Close authentication modal"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => {
              setMode('signin');
              setErrorMsg(null);
            }}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
              mode === 'signin' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setErrorMsg(null);
            }}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
              mode === 'signup' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
            Register
          </button>
        </div>

        {confirmationSent ? (
          <div className="py-6 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" aria-hidden="true" />
            <h3 className="mt-3 text-base font-bold text-slate-900">Check your email</h3>
            <p className="mt-1.5 text-xs text-slate-600">
              We sent a verification link to <span className="font-semibold">{email}</span>.
              Confirm your email and sign in to place orders or manage your shop.
            </p>
            <button
              type="button"
              onClick={closeAuthModal}
              className="mt-5 w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3">
            {mode === 'signup' ? (
              <>
                <div>
                  <label htmlFor="auth-name" className="block text-xs font-semibold text-slate-700">
                    Full Name *
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Anitha Reddy"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="auth-phone" className="block text-xs font-semibold text-slate-700">
                    WhatsApp / Phone Number *
                  </label>
                  <input
                    id="auth-phone"
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="98XXXXXXXX"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
                  />
                </div>

                <div>
                  <span className="block text-xs font-semibold text-slate-700">Register as</span>
                  <div className="mt-1 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setAccountType('BUYER')}
                      className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                        accountType === 'BUYER'
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                          : 'border-slate-200 text-slate-700'
                      }`}
                    >
                      Customer
                    </button>
                    <button
                      type="button"
                      onClick={() => setAccountType('SELLER')}
                      className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                        accountType === 'SELLER'
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                          : 'border-slate-200 text-slate-700'
                      }`}
                    >
                      Shop / Service Owner
                    </button>
                  </div>
                </div>
              </>
            ) : null}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-700">
                Email Address *
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-700">
                Password *
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>

            {errorMsg ? (
              <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                {errorMsg}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={isSubmitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
            >
              {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
              {mode === 'signin' ? 'Sign In' : 'Create Account'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
