import { ArrowRight, CheckCircle2, Gift, Loader2, Mail, MessageCircle } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { GROCERY_HERO_IMAGES } from '@/shared/lib/productImages';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';
import { OoruLoLogo } from '@/shared/ui/OoruLoBrand';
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

  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (user) {
      try {
        sessionStorage.setItem(WELCOME_SEEN_KEY, '1');
      } catch {
        // ignore
      }
      navigate('/home', { replace: true });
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
    navigate('/home');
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
    <div className="mx-auto flex min-h-dvh max-w-md flex-col bg-[#144d29]">
      {/* Dark Emerald Header matching Template 2 */}
      <div className="relative overflow-hidden px-5 pt-7 pb-10 text-center text-white">
        <div className="flex justify-center">
          <OoruLoLogo variant="light" />
        </div>

        <div className="mt-4 inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-white/12 px-4 py-2 backdrop-blur-xs">
          <Gift className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
          <div className="text-left leading-tight">
            <p className="text-xs font-extrabold text-white">Get ₹50 OFF on your first order</p>
            <p className="text-[10px] text-emerald-100">Instant discount applied</p>
          </div>
        </div>

        <img
          src={GROCERY_HERO_IMAGES.heroVeggies}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-14 w-full object-cover opacity-30"
        />
      </div>

      {/* Overlapping White Sheet */}
      <div className="relative z-10 -mt-4 flex flex-1 flex-col justify-between rounded-t-[28px] bg-white px-5 pt-6 pb-8 shadow-2xl">
        <div>
          <h1 className="text-center text-xl font-extrabold text-[#144d29]">
            {authTab === 'mobile'
              ? 'Verify Mobile Number'
              : emailMode === 'signin'
                ? 'Sign In to OoruLo'
                : 'Register on OoruLo'}
          </h1>
          <p className="mt-1 text-center text-xs text-slate-500">
            {authTab === 'mobile'
              ? 'Enter your mobile number to sign in or register'
              : 'Use your OoruLo email account (Customer, Seller, or Town Admin)'}
          </p>

          {/* Google OAuth for Customers (PRD R-AUTH-01) */}
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => {
              setErrorMsg(null);
              setSubmitting(true);
              void signInWithGoogle().then((err) => {
                setSubmitting(false);
                if (err) setErrorMsg(err);
              });
            }}
            className="mt-4 flex w-full items-center justify-center gap-2.5 rounded-2xl border border-slate-300 bg-white py-3 text-sm font-semibold text-slate-800 shadow-xs transition hover:bg-slate-50 disabled:opacity-60"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
              <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
              <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
              <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
            </svg>
            Continue with Google
          </button>

          {/* Subtle Mode Switcher */}
          <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-100 p-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => {
                setAuthTab('mobile');
                setErrorMsg(null);
              }}
              className={`rounded-xl py-2 transition ${
                authTab === 'mobile' ? 'bg-white text-[#144d29] shadow-xs' : 'text-slate-600'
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
              className={`rounded-xl py-2 transition ${
                authTab === 'email' ? 'bg-white text-[#144d29] shadow-xs' : 'text-slate-600'
              }`}
            >
              Email &amp; Password
            </button>
          </div>

          {authTab === 'mobile' ? (
            <form onSubmit={(e) => void handleVerifyMobileOtp(e)} className="mt-5 space-y-4">
              {/* Mobile Number Box */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
                <label htmlFor="oorulo-mobile" className="block text-xs font-bold text-[#181725]">
                  Mobile Number
                </label>
                <div className="mt-1.5 flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
                  <span className="flex items-center gap-1 border-r border-slate-200 pr-2 text-xs font-bold text-slate-800">
                    🇮🇳 +91
                  </span>
                  <input
                    id="oorulo-mobile"
                    type="tel"
                    inputMode="numeric"
                    maxLength={12}
                    value={phoneDigits}
                    onChange={(e) => setPhoneDigits(e.target.value.replace(/[^\d\s]/g, ''))}
                    placeholder="98765 43210"
                    className="w-full bg-transparent text-sm font-bold text-[#181725] focus:outline-none"
                  />
                  {phoneDigits.replace(/\D/g, '').length >= 10 ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#53B175]" aria-hidden="true" />
                  ) : null}
                </div>
              </div>

              {/* 6-Digit OTP Boxes */}
              <div>
                <p className="text-xs font-bold text-[#181725]">Enter 6-Digit OTP sent via SMS</p>
                <div className="mt-2 grid grid-cols-6 gap-2">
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
                      className={`h-11 rounded-xl border text-center text-base font-extrabold text-[#181725] focus:outline-none ${
                        idx === 1
                          ? 'border-2 border-[#53B175] bg-emerald-50/40'
                          : 'border-slate-200 bg-white focus:border-[#144d29]'
                      }`}
                    />
                  ))}
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px]">
                  <span className="text-slate-500">Didn&apos;t receive code?</span>
                  <button
                    type="button"
                    disabled={isSubmitting || countdown > 0}
                    onClick={() => void handleSendMobileOtp()}
                    className="font-bold text-[#53B175] disabled:opacity-75"
                  >
                    {countdown > 0
                      ? `Resend OTP in 00:${String(countdown).padStart(2, '0')}`
                      : 'Send / Resend OTP'}
                  </button>
                </div>
              </div>

              {errorMsg ? (
                <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {errorMsg}
                </p>
              ) : null}
              {statusMsg ? (
                <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                  {statusMsg}
                </p>
              ) : null}

              <p className="text-center text-[10px] leading-relaxed text-slate-500">
                By continuing, you agree to OoruLo&apos;s{' '}
                <span className="font-bold text-[#144d29]">Terms of Service</span> &amp;{' '}
                <span className="font-bold text-[#144d29]">Privacy Policy</span>
              </p>

              <button
                type="submit"
                disabled={isSubmitting}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#144d29] py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#0f3b1f] disabled:opacity-60"
              >
                {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                {otpSent ? 'Verify & Start Shopping' : 'Send OTP & Verify'}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </form>
          ) : (
            <form onSubmit={(e) => void handleEmailAuth(e)} className="mt-4 space-y-3">
              {emailMode === 'signup' ? (
                <>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Full Name"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#144d29] focus:outline-none"
                  />
                  <div className="grid grid-cols-2 gap-2 text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => setAccountType('BUYER')}
                      className={`rounded-xl border py-2 ${
                        accountType === 'BUYER'
                          ? 'border-[#144d29] bg-emerald-50 text-[#144d29]'
                          : 'border-slate-200 text-slate-600'
                      }`}
                    >
                      Customer
                    </button>
                    <button
                      type="button"
                      onClick={() => setAccountType('SELLER')}
                      className={`rounded-xl border py-2 ${
                        accountType === 'SELLER'
                          ? 'border-[#144d29] bg-emerald-50 text-[#144d29]'
                          : 'border-slate-200 text-slate-600'
                      }`}
                    >
                      Seller / Kirana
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
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#144d29] focus:outline-none"
              />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#144d29] focus:outline-none"
              />

              {errorMsg ? (
                <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {errorMsg}
                </p>
              ) : null}
              {statusMsg ? (
                <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                  {statusMsg}
                </p>
              ) : null}

              <button
                type="submit"
                disabled={isSubmitting}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#144d29] py-3.5 text-sm font-bold text-white shadow-sm hover:bg-[#0f3b1f] disabled:opacity-60"
              >
                {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                {emailMode === 'signin' ? 'Sign In & Start Shopping' : 'Create Account'}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() =>
                  setEmailMode((m) => (m === 'signin' ? 'signup' : 'signin'))
                }
                className="w-full text-center text-xs font-bold text-[#144d29]"
              >
                {emailMode === 'signin'
                  ? 'New to OoruLo? Register with email'
                  : 'Already have an account? Sign In'}
              </button>
            </form>
          )}

          {/* Secondary WhatsApp / Email / Guest actions matching Template 2 */}
          <div className="mt-3 space-y-2.5">
            <button
              type="button"
              onClick={() => setAuthTab('email')}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-3 text-xs font-bold text-[#181725] transition hover:bg-slate-50"
            >
              {authTab === 'mobile' ? (
                <>
                  <MessageCircle className="h-4 w-4 text-[#25D366]" aria-hidden="true" />
                  Login with WhatsApp / Email
                </>
              ) : (
                <>
                  <Mail className="h-4 w-4 text-[#144d29]" aria-hidden="true" />
                  Verify with Mobile OTP instead
                </>
              )}
            </button>

            <button
              type="button"
              onClick={enterStoreAsGuest}
              className="w-full py-1 text-center text-xs font-semibold text-slate-500 hover:text-[#144d29]"
            >
              Continue to Store without signing in &rarr;
            </button>
          </div>
        </div>

        <p className="mt-4 text-center text-[11px] text-slate-500">
          Need help?{' '}
          <button
            type="button"
            onClick={enterStoreAsGuest}
            className="font-bold text-[#144d29]"
          >
            Contact support
          </button>
        </p>
      </div>
    </div>
  );
}
