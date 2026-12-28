import { Eye, EyeOff, Loader2, X } from 'lucide-react';
import { isNativeApp, NATIVE_AUTH_REDIRECT } from '@/shared/lib/nativeApp';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';
import { useAuth } from '../model/AuthProvider';

/** A 10 digit phone number maps to the login email the admin tool created for that person. */
export function staffLoginId(value: string): string {
  const trimmed = value.trim();
  if (trimmed.includes('@')) return trimmed;
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 10 ? `${digits.slice(-10)}@staff.manaoori.app` : trimmed;
}

interface StaffSignInSheetProps {
  readonly initialMode: 'signin' | 'signup';
  readonly onClose: () => void;
}

/**
 * Secondary sheet for staff/admin email sign-in and existing mobile/email
 * sign-in methods that are not part of the Google-first R_SignIn screen.
 */
export function StaffSignInSheet({ initialMode, onClose }: StaffSignInSheetProps) {
  const { signInWithPassword, signUpWithPassword } = useAuth();
  const [mode, setMode] = useState<'signin' | 'signup'>(initialMode);
  const [method, setMethod] = useState<'email' | 'mobile'>('email');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [accountType, setAccountType] = useState<'BUYER' | 'SELLER'>('BUYER');

  const [phoneDigits, setPhoneDigits] = useState('');
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [otpSent, setOtpSent] = useState(false);
  const [countdown, setCountdown] = useState(0);

  const [isSubmitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleForgotPassword = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes('@')) {
      setErrorMsg('Enter your email address above first to reset your password.');
      return;
    }
    if (!isSupabaseConfigured()) {
      setStatusMsg(`Password reset link sent to ${trimmed}.`);
      return;
    }
    setSubmitting(true);
    const { error } = await getSupabaseClient().auth.resetPasswordForEmail(trimmed, {
      redirectTo: isNativeApp() ? NATIVE_AUTH_REDIRECT : `${window.location.origin}/login`,
    });
    setSubmitting(false);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setStatusMsg(`Password reset link sent to ${trimmed}. Check your inbox.`);
  };

  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (countdown <= 0) {
      return;
    }
    const timer = setTimeout(() => setCountdown((value) => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [countdown]);

  const handleEmailAuth = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    setSubmitting(true);

    if (mode === 'signin') {
      const err = await signInWithPassword(staffLoginId(email), password);
      setSubmitting(false);
      if (err) {
        setErrorMsg(err);
      }
      return;
    }

    const res = await signUpWithPassword({
      email,
      password,
      fullName: fullName || 'Mana Oori Member',
      phone,
      accountType,
    });
    setSubmitting(false);
    if (res.error) {
      setErrorMsg(res.error);
      return;
    }
    if (res.needsConfirmation) {
      setStatusMsg(`Confirmation email sent to ${email}. Verify and sign in.`);
    }
  };

  const handleOtpChange = (index: number, raw: string) => {
    const clean = raw.replace(/\D/g, '').slice(-1);
    const next = [...otpDigits];
    next[index] = clean;
    setOtpDigits(next);
    if (clean && index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleSendMobileOtp = async () => {
    if (phoneDigits.replace(/\D/g, '').length < 10) {
      setErrorMsg('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (!isSupabaseConfigured()) {
      setErrorMsg('Supabase is not configured. Use Google or email sign in.');
      return;
    }
    setErrorMsg(null);
    setStatusMsg(null);
    setSubmitting(true);

    const formatted = `+91${phoneDigits.replace(/\D/g, '').slice(-10)}`;
    const { error } = await getSupabaseClient().auth.signInWithOtp({ phone: formatted });
    setSubmitting(false);

    if (error) {
      setErrorMsg(
        `${error.message}. If SMS OTP is not enabled yet in Supabase, use email sign in.`,
      );
      return;
    }
    setOtpSent(true);
    setCountdown(30);
    setStatusMsg(`6-digit OTP sent to ${formatted}`);
  };

  const handleVerifyMobileOtp = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!otpSent) {
      await handleSendMobileOtp();
      return;
    }
    const token = otpDigits.join('');
    if (token.length !== 6) {
      setErrorMsg('Enter the complete 6-digit OTP code.');
      return;
    }

    setErrorMsg(null);
    setSubmitting(true);
    const formatted = `+91${phoneDigits.replace(/\D/g, '').slice(-10)}`;
    const { error } = await getSupabaseClient().auth.verifyOtp({
      phone: formatted,
      token,
      type: 'sms',
    });
    setSubmitting(false);
    if (error) {
      setErrorMsg(error.message);
    }
  };

  return (
    <div className="absolute inset-0 z-20 flex flex-col justify-end bg-[rgba(10,25,17,0.55)] md:fixed md:items-center md:justify-center md:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Staff or admin sign in"
        className="flex max-h-[90dvh] flex-col gap-3 overflow-y-auto rounded-t-[28px] bg-white px-4 py-5 md:w-full md:max-w-md md:rounded-[28px] md:p-6 md:shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <b className="text-[17px] leading-[normal] font-bold">Staff or admin sign in</b>
            <p className="mt-0.5 text-[12px] text-muted">
              Use your email and password or mobile OTP.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close staff sign in"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-tint text-brand"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {errorMsg ? (
          <p
            role="alert"
            className="rounded-[14px] bg-error-bg px-3.5 py-3 text-[13px] leading-[18px] font-bold text-error"
          >
            {errorMsg}
          </p>
        ) : null}
        {statusMsg ? (
          <p
            role="status"
            className="rounded-[14px] bg-warn-bg px-3.5 py-3 text-[13px] leading-[18px] font-bold text-warn-ink"
          >
            {statusMsg}
          </p>
        ) : null}

        {method === 'email' ? (
          <>
            <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-bg p-1 text-xs font-extrabold">
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setErrorMsg(null);
                }}
                className={`rounded-xl py-2 ${
                  mode === 'signin' ? 'bg-ink text-white' : 'text-muted'
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setErrorMsg(null);
                }}
                className={`rounded-xl py-2 ${
                  mode === 'signup' ? 'bg-ink text-white' : 'text-muted'
                }`}
              >
                Create account
              </button>
            </div>

            <form onSubmit={(e) => void handleEmailAuth(e)} className="space-y-2.5">
              {mode === 'signup' ? (
                <>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Full name"
                    className="w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
                  />
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Phone number"
                    className="w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
                  />
                  <div className="grid grid-cols-2 gap-2 text-xs font-extrabold">
                    <button
                      type="button"
                      onClick={() => setAccountType('BUYER')}
                      className={`rounded-xl border py-2 ${
                        accountType === 'BUYER'
                          ? 'border-brand bg-tint text-brand'
                          : 'border-line bg-white text-muted'
                      }`}
                    >
                      Customer
                    </button>
                    <button
                      type="button"
                      onClick={() => setAccountType('SELLER')}
                      className={`rounded-xl border py-2 ${
                        accountType === 'SELLER'
                          ? 'border-brand bg-tint text-brand'
                          : 'border-line bg-white text-muted'
                      }`}
                    >
                      Staff / Store
                    </button>
                  </div>
                </>
              ) : null}

              <input
                type={mode === 'signin' ? 'text' : 'email'}
                required
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setErrorMsg(null);
                  setStatusMsg(null);
                }}
                placeholder="Email address"
                className="w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
              />
              {mode === 'signin' ? (
                <p className="m-0 text-[11px] text-muted">
                  Riders and restaurant partners: type your 10 digit phone number here and the password the admin gave you.
                </p>
              ) : null}
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setErrorMsg(null);
                    setStatusMsg(null);
                  }}
                  placeholder="Password"
                  className="w-full rounded-xl border border-line bg-white px-3.5 py-2.5 pr-10 text-sm text-ink focus:border-brand focus:outline-none"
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
                disabled={isSubmitting}
                className="flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-brand text-sm font-extrabold text-white disabled:opacity-60"
              >
                {isSubmitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : null}
                {mode === 'signin' ? 'Sign in' : 'Create account'}
              </button>
            </form>
          </>
        ) : (
          <form onSubmit={(e) => void handleVerifyMobileOtp(e)} className="space-y-3">
            <div className="flex items-center gap-2 rounded-xl border border-line bg-white px-3 py-2.5">
              <span className="border-r border-line pr-2 text-xs font-extrabold text-ink">
                +91
              </span>
              <input
                type="tel"
                inputMode="numeric"
                maxLength={12}
                value={phoneDigits}
                onChange={(e) => setPhoneDigits(e.target.value.replace(/[^\d\s]/g, ''))}
                placeholder="Mobile number"
                className="w-full bg-transparent text-sm font-bold text-ink focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-6 gap-2">
              {otpDigits.map((digit, idx) => (
                <input
                  key={idx}
                  ref={(el) => {
                    otpRefs.current[idx] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  maxLength={1}
                  aria-label={`OTP digit ${idx + 1}`}
                  value={digit}
                  onChange={(e) => handleOtpChange(idx, e.target.value)}
                  className="h-11 rounded-xl border border-line bg-white text-center text-base font-extrabold text-ink focus:border-brand focus:outline-none"
                />
              ))}
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-muted">Didn&apos;t receive code?</span>
              <button
                type="button"
                disabled={isSubmitting || countdown > 0}
                onClick={() => void handleSendMobileOtp()}
                className="font-extrabold text-brand disabled:opacity-60"
              >
                {countdown > 0
                  ? `Resend in 00:${String(countdown).padStart(2, '0')}`
                  : 'Send / resend OTP'}
              </button>
            </div>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-brand text-sm font-extrabold text-white disabled:opacity-60"
            >
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : null}
              {otpSent ? 'Verify and continue' : 'Send OTP and verify'}
            </button>
          </form>
        )}

        <button
          type="button"
          onClick={() => {
            setMethod((value) => (value === 'email' ? 'mobile' : 'email'));
            setErrorMsg(null);
            setStatusMsg(null);
          }}
          className="flex min-h-11 w-full items-center justify-center text-[12.5px] font-extrabold text-brand"
        >
          {method === 'email' ? 'Use mobile OTP instead' : 'Use email and password instead'}
        </button>
      </div>
    </div>
  );
}
