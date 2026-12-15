import { ArrowRight, CheckCircle2, Loader2, MessageCircle } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';
import { WELCOME_SEEN_KEY } from '@/pages/WelcomePage/ui/WelcomePage';

/**
 * Full-screen OoruLo authentication page matching Template 2:
 * Dark green OoruLo header + ₹50 OFF banner, overlapping white rounded sheet,
 * +91 mobile input, 6-digit OTP inputs, WhatsApp CTA, and working Email/Password fallback.
 */
export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, signInWithPassword, signInWithGoogle, signUpWithPassword } = useAuth();

  const initialTab = searchParams.get('tab') === 'email' ? 'email' : 'mobile';
  const [authTab, setAuthTab] = useState<'mobile' | 'email'>(initialTab);
  const [emailMode, setEmailMode] = useState<'signin' | 'signup'>('signin');

  // Mobile OTP state
  const [phoneDigits, setPhoneDigits] = useState('9876543210');
  const [otpDigits, setOtpDigits] = useState<string[]>(['4', '8', '2', '9', '1', '5']);
  const [otpSent, setOtpSent] = useState(false);
  const [countdown, setCountdown] = useState(24);

  // Email Auth state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [accountType, setAccountType] = useState<'BUYER' | 'SELLER'>('BUYER');

  const [isSubmitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (user) {
      try {
        sessionStorage.setItem(WELCOME_SEEN_KEY, '1');
      } catch {
        // ignore
      }
      navigate('/location', { replace: true });
    }
  }, [user, navigate]);

  useEffect(() => {
    if (countdown <= 0) {
      return;
    }
    const t = setTimeout(() => setCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [countdown]);

  const enterStoreAsGuest = () => {
    try {
      sessionStorage.setItem(WELCOME_SEEN_KEY, '1');
    } catch {
      // ignore
    }
    navigate('/location');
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
      setErrorMsg('Supabase is not configured. Use guest browse or configure env variables.');
      return;
    }
    setErrorMsg(null);
    setStatusMsg(null);
    setSubmitting(true);

    const formatted = `+91${phoneDigits.replace(/\D/g, '').slice(-10)}`;
    const client = getSupabaseClient();
    const { error } = await client.auth.signInWithOtp({ phone: formatted });
    setSubmitting(false);

    if (error) {
      setErrorMsg(
        `${error.message}. If SMS OTP is not enabled yet in Supabase, switch to Email Sign In below.`,
      );
      return;
    }
    setOtpSent(true);
    setCountdown(30);
    setStatusMsg(`6-digit OTP sent to ${formatted}`);
  };

  const handleVerifyMobileOtp = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const token = otpDigits.join('');
    if (!otpSent) {
      await handleSendMobileOtp();
      return;
    }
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
      return;
    }
    enterStoreAsGuest();
  };

  const handleEmailAuth = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    setSubmitting(true);

    if (emailMode === 'signin') {
      const err = await signInWithPassword(email, password);
      setSubmitting(false);
      if (err) {
        setErrorMsg(err);
        return;
      }
      enterStoreAsGuest();
      return;
    }

    const res = await signUpWithPassword({
      email,
      password,
      fullName: fullName || 'OoruLo Member',
      phone: phoneDigits,
      accountType,
    });
    setSubmitting(false);
    if (res.error) {
      setErrorMsg(res.error);
      return;
    }
    if (res.needsConfirmation) {
      setStatusMsg(`Confirmation email sent to ${email}. Verify and sign in.`);
      return;
    }
    enterStoreAsGuest();
  };


  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col bg-brand">
      <div className="px-6 pt-12 pb-10 text-white">
        <p className="text-[22px] leading-7 font-extrabold tracking-tight">Mana Oori</p>
        <h1 className="mt-9 text-[27px] leading-8 font-extrabold">
          Your town&apos;s groceries,
          <br />
          at your door.
        </h1>
        <p className="mt-2 text-sm text-white/75">Grocery and food, delivered home.</p>

        <div className="mt-6 flex flex-wrap gap-2 text-[11px] font-extrabold">
          <span className="rounded-full bg-white/12 px-3 py-1.5">₹20 delivery</span>
          <span className="rounded-full bg-white/12 px-3 py-1.5">Cash / UPI</span>
          <span className="rounded-full bg-gold px-3 py-1.5 text-ink">7am–7pm</span>
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-between rounded-t-[28px] bg-bg px-5 pt-6 pb-8">
        <div>
          {errorMsg ? (
            <p className="mb-3 rounded-xl border border-error/25 bg-error-bg px-3 py-2 text-xs font-bold text-error">
              {errorMsg}
            </p>
          ) : null}
          {statusMsg ? (
            <p className="mb-3 rounded-xl border border-brand/20 bg-tint px-3 py-2 text-xs font-bold text-brand">
              {statusMsg}
            </p>
          ) : null}

          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => {
              setErrorMsg(null);
              setStatusMsg(null);
              setSubmitting(true);
              void signInWithGoogle().then((err) => {
                setSubmitting(false);
                if (err) setErrorMsg(err);
              });
            }}
            className="flex h-[52px] w-full items-center justify-center gap-2.5 rounded-2xl border border-line bg-white text-sm font-extrabold text-ink disabled:opacity-60"
          >
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
              </svg>
            )}
            Continue with Google
          </button>

          <p className="mt-3 text-center text-[11px] leading-relaxed text-muted">
            We use your name and email only for orders.
          </p>

          <div className="my-5 flex items-center gap-3 text-[10px] font-extrabold tracking-wide text-muted uppercase">
            <span className="h-px flex-1 bg-line" />
            Or use your account
            <span className="h-px flex-1 bg-line" />
          </div>

          <button
            type="button"
            onClick={() => {
              setShowAdvanced((value) => !value);
              setAuthTab('email');
            }}
            className="flex h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-white text-xs font-extrabold text-ink"
          >
            Staff or admin? Sign in here
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          {showAdvanced ? (
            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-white p-1 text-xs font-extrabold">
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('mobile');
                    setErrorMsg(null);
                  }}
                  className={`rounded-xl py-2 ${
                    authTab === 'mobile' ? 'bg-brand text-white' : 'text-muted'
                  }`}
                >
                  Mobile OTP
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('email');
                    setErrorMsg(null);
                  }}
                  className={`rounded-xl py-2 ${
                    authTab === 'email' ? 'bg-brand text-white' : 'text-muted'
                  }`}
                >
                  Email &amp; Password
                </button>
              </div>

              {authTab === 'mobile' ? (
                <form onSubmit={(e) => void handleVerifyMobileOtp(e)} className="space-y-3">
                  <div className="flex items-center gap-2 rounded-xl border border-line bg-white px-3 py-2.5">
                    <span className="border-r border-line pr-2 text-xs font-extrabold text-ink">
                      +91
                    </span>
                    <input
                      id="oorulo-mobile"
                      type="tel"
                      inputMode="numeric"
                      maxLength={12}
                      value={phoneDigits}
                      onChange={(e) => setPhoneDigits(e.target.value.replace(/[^\d\s]/g, ''))}
                      placeholder="Mobile number"
                      className="w-full bg-transparent text-sm font-bold text-ink focus:outline-none"
                    />
                    {phoneDigits.replace(/\D/g, '').length >= 10 ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-cta" aria-hidden="true" />
                    ) : null}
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
                    {otpSent ? 'Verify & start shopping' : 'Send OTP & verify'}
                  </button>
                </form>
              ) : (
                <form onSubmit={(e) => void handleEmailAuth(e)} className="space-y-2.5">
                  {emailMode === 'signup' ? (
                    <>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Full name"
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
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Email address"
                    className="w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password"
                    className="w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
                  />

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-brand text-sm font-extrabold text-white disabled:opacity-60"
                  >
                    {isSubmitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : null}
                    {emailMode === 'signin' ? 'Sign in' : 'Create account'}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setEmailMode((m) => (m === 'signin' ? 'signup' : 'signin'))
                    }
                    className="w-full text-center text-xs font-extrabold text-brand"
                  >
                    {emailMode === 'signin'
                      ? 'New here? Register with email'
                      : 'Already have an account? Sign in'}
                  </button>
                </form>
              )}

              <button
                type="button"
                onClick={() => setAuthTab(authTab === 'mobile' ? 'email' : 'mobile')}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-line bg-white py-2.5 text-xs font-extrabold text-ink"
              >
                <MessageCircle className="h-4 w-4 text-cta" aria-hidden="true" />
                {authTab === 'mobile' ? 'Use email instead' : 'Use mobile OTP instead'}
              </button>
            </div>
          ) : null}
        </div>

        <div className="mt-6 space-y-2">
          <button
            type="button"
            onClick={enterStoreAsGuest}
            className="h-11 w-full rounded-xl text-center text-xs font-extrabold text-muted"
          >
            Continue to store without signing in →
          </button>
          <p className="text-center text-[10px] leading-relaxed text-muted">
            By continuing you agree to Mana Oori&apos;s{' '}
            <span className="font-extrabold text-brand">Terms of Service</span> &amp;{' '}
            <span className="font-extrabold text-brand">Privacy Policy</span>.
          </p>
        </div>
      </div>
    </div>
  );
}
