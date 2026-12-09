import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Check,
  CheckCircle2,
  ChevronRight,
  Heart,
  HelpCircle,
  Home,
  LayoutGrid,
  LogOut,
  MapPin,
  Minus,
  Package,
  Plus,
  Search,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Star,
  Store,
  User,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { OoruLoLogo } from '@/shared/ui/OoruLoBrand';
import {
  EXPLORE_CATEGORY_STYLES,
  KitPhoneFrame,
} from '@/shared/ui/uiKit';

type KitGroup = 'all' | 'onboarding' | 'discovery' | 'checkout' | 'account';

const GROUPS: ReadonlyArray<{ readonly id: KitGroup; readonly label: string }> = [
  { id: 'all', label: 'All Screens (18)' },
  { id: 'onboarding', label: 'Onboarding & Auth' },
  { id: 'discovery', label: 'Shop & Discovery' },
  { id: 'checkout', label: 'Cart & Checkout' },
  { id: 'account', label: 'Account & Roles' },
];

export function UiKitPage() {
  const navigate = useNavigate();
  const { openWorkspaceModal, capabilities } = useAuth();
  const [group, setGroup] = useState<KitGroup>('all');

  const show = (target: Exclude<KitGroup, 'all'>) => group === 'all' || group === target;

  return (
    <div className="space-y-6 pb-10">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-slate-200 bg-white p-5 shadow-2xs">
        <div>
          <span className="inline-block rounded-full bg-[#53B175]/15 px-3 py-1 text-[11px] font-extrabold text-[#3f915d]">
            OoruLo • mee oori app
          </span>
          <h1 className="mt-1.5 text-2xl font-extrabold text-[#181725]">
            OoruLo Mobile UI Kit
          </h1>
          <p className="mt-0.5 text-xs text-[#7C7C7C]">
            18 responsive mobile screens spanning onboarding, express delivery, checkout &amp; multi-role views.
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('/')}
          className="inline-flex items-center gap-1.5 rounded-2xl bg-[#53B175] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#429a63]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Live App
        </button>
      </div>

      {/* Section Filter Tabs */}
      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
        {GROUPS.map((g) => (
          <button
            key={g.id}
            type="button"
            onClick={() => setGroup(g.id)}
            className={`shrink-0 rounded-full px-4 py-2 text-xs font-bold transition ${
              group === g.id
                ? 'bg-[#53B175] text-white shadow-xs'
                : 'border border-slate-200 bg-white text-slate-700 hover:border-[#53B175]'
            }`}
          >
            {g.label}
          </button>
        ))}
      </div>

      {/* 18-Screen Grid */}
      <div className="grid gap-8 md:grid-cols-2 lg:grid-cols-3">
        {/* 01 Splash */}
        {show('onboarding') ? (
          <KitPhoneFrame title="Splash Screen" indexLabel="01">
            <div className="flex flex-1 flex-col items-center justify-center bg-[#144d29] px-6 text-white">
              <OoruLoLogo variant="light" />
            </div>
          </KitPhoneFrame>
        ) : null}

        {/* 02 OoruLo Welcome */}
        {show('onboarding') ? (
          <KitPhoneFrame
            title="OoruLo Welcome"
            indexLabel="02"
            onOpenLive={() => navigate('/welcome')}
          >
            <div className="flex flex-1 flex-col items-center justify-between bg-gradient-to-b from-[#f3faf5] to-white p-4 text-center">
              <div className="flex flex-col items-center">
                <span className="rounded-full bg-[#dff3e4] px-2.5 py-0.5 text-[9px] font-extrabold text-[#175933]">
                  ⏱ 15 MINS EXPRESS DELIVERY
                </span>
                <div className="mt-2 scale-90">
                  <OoruLoLogo variant="dark" compact />
                </div>
                <h4 className="mt-2 text-base font-extrabold leading-tight text-[#144d29]">
                  Your Ooru&apos;s Superfast Grocery Store
                </h4>
                <p className="mt-1 text-[10px] text-slate-500">
                  Fresh vegetables, dairy &amp; daily essentials in 15 mins.
                </p>
              </div>

              <img
                src="/images/grocery/welcome-basket.webp"
                alt="OoruLo grocery basket"
                className="h-28 w-36 object-contain mix-blend-multiply"
              />

              <div className="w-full space-y-2.5">
                <div className="grid grid-cols-3 gap-1.5 text-[8px] font-bold text-[#181725]">
                  <div className="rounded-xl border border-emerald-100 bg-white p-1.5">
                    100% Farm Fresh
                  </div>
                  <div className="rounded-xl border border-emerald-100 bg-white p-1.5">
                    Best Kirana Prices
                  </div>
                  <div className="rounded-xl border border-emerald-100 bg-white p-1.5">
                    No Hidden Fees
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/welcome')}
                  className="w-full rounded-xl bg-[#144d29] py-2.5 text-[11px] font-bold text-white"
                >
                  Get Started with Mobile &rarr;
                </button>
              </div>
            </div>
          </KitPhoneFrame>
        ) : null}

        {/* 03 Verify Mobile Number (Template 2) */}
        {show('onboarding') ? (
          <KitPhoneFrame
            title="Verify Mobile Number"
            indexLabel="03"
            onOpenLive={() => navigate('/login')}
          >
            <div className="flex flex-1 flex-col bg-white">
              <div className="bg-[#144d29] px-4 py-4 text-center text-white">
                <div className="mx-auto scale-75">
                  <OoruLoLogo variant="light" compact />
                </div>
                <div className="mt-1 inline-block rounded-full bg-white/15 px-2.5 py-0.5 text-[9px] font-bold">
                  Get ₹50 OFF on your first order
                </div>
              </div>

              <div className="-mt-2 flex flex-1 flex-col justify-between rounded-t-2xl bg-white p-4">
                <div>
                  <h4 className="text-center text-sm font-extrabold text-[#144d29]">
                    Verify Mobile Number
                  </h4>
                  <p className="text-center text-[10px] text-slate-500">
                    Enter your mobile number to sign in or register
                  </p>

                  <div className="mt-3 rounded-xl border border-slate-200 p-2 text-xs">
                    <span className="block text-[9px] font-bold text-slate-500">Mobile Number</span>
                    <div className="mt-1 flex items-center justify-between font-bold text-slate-900">
                      <span>+91 98765 43210</span>
                      <CheckCircle2 className="h-3.5 w-3.5 text-[#16a34a]" aria-hidden="true" />
                    </div>
                  </div>

                  <p className="mt-3 text-[10px] font-bold text-slate-700">
                    Enter 6-Digit OTP sent via SMS
                  </p>
                  <div className="mt-1.5 grid grid-cols-6 gap-1">
                    {['4', '8', '2', '9', '1', '5'].map((d) => (
                      <span
                        key={d}
                        className="flex h-8 items-center justify-center rounded-lg border border-slate-200 text-xs font-extrabold text-slate-900"
                      >
                        {d}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => navigate('/login')}
                    className="w-full rounded-xl bg-[#144d29] py-2.5 text-[11px] font-bold text-white"
                  >
                    Verify &amp; Start Shopping &rarr;
                  </button>
                  <div className="rounded-xl border border-slate-200 py-2 text-center text-[10px] font-bold text-slate-700">
                    Login with WhatsApp / Email
                  </div>
                </div>
              </div>
            </div>
          </KitPhoneFrame>
        ) : null}

        {/* 04 Phone & OTP */}
        {show('onboarding') ? (
          <KitPhoneFrame title="Mobile & 4-Digit Verification" indexLabel="04">
            <div className="flex flex-1 flex-col justify-between p-5">
              <div>
                <ArrowLeft className="h-4 w-4 text-slate-700" aria-hidden="true" />
                <h4 className="mt-4 text-base font-extrabold text-[#181725]">
                  Enter your 4-digit code
                </h4>
                <p className="mt-1 text-[11px] text-[#7C7C7C]">
                  WhatsApp / SMS verification code sent to +91 98480 11101
                </p>
                <div className="mt-5 flex gap-2">
                  {['4', '8', '2', '9'].map((d) => (
                    <span
                      key={d}
                      className="flex h-11 flex-1 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-base font-extrabold text-[#181725]"
                    >
                      {d}
                    </span>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#53B175]">Resend Code</span>
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#53B175] text-white shadow-xs">
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-slate-100 p-2 text-center text-xs font-bold text-slate-800">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '⌫'].map((k) => (
                    <span key={k} className="rounded-lg bg-white py-2 shadow-2xs">
                      {k}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </KitPhoneFrame>
        ) : null}

        {/* 05 Select Your Location */}
        {show('onboarding') ? (
          <KitPhoneFrame title="Select Your Location" indexLabel="05" onOpenLive={() => navigate('/t/makthal')}>
            <div className="flex flex-1 flex-col justify-between p-5">
              <div className="text-center">
                <div className="mx-auto mt-2 flex h-20 w-24 items-center justify-center rounded-2xl bg-emerald-50">
                  <MapPin className="h-10 w-10 text-[#53B175]" aria-hidden="true" />
                </div>
                <h4 className="mt-3 text-base font-extrabold text-[#181725]">
                  Select Your Location
                </h4>
                <p className="mt-1 text-[11px] text-[#7C7C7C]">
                  Switch on your location to stay in tune with local stores in your town
                </p>

                <div className="mt-5 space-y-3 text-left text-xs">
                  <div className="border-b border-slate-200 pb-2">
                    <span className="block text-[10px] text-[#7C7C7C]">Your Town</span>
                    <span className="font-bold text-[#181725]">Makthal, Telangana</span>
                  </div>
                  <div className="border-b border-slate-200 pb-2">
                    <span className="block text-[10px] text-[#7C7C7C]">Service Radius</span>
                    <span className="font-bold text-[#181725]">Within 10 km</span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => navigate('/t/makthal')}
                className="w-full rounded-2xl bg-[#53B175] py-3 text-xs font-bold text-white"
              >
                Submit
              </button>
            </div>
          </KitPhoneFrame>
        ) : null}

        {/* 06 Multi-Role Workspace Chooser */}
        {show('onboarding') ? (
          <KitPhoneFrame
            title="Multi-Role View Selector"
            indexLabel="06"
            onOpenLive={() =>
              capabilities.hasMultipleRoles ? openWorkspaceModal() : navigate('/profile')
            }
          >
            <div className="flex flex-1 flex-col justify-between p-4">
              <div>
                <span className="rounded-full bg-[#53B175]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#3f915d]">
                  Multi-Role Account
                </span>
                <h4 className="mt-1.5 text-base font-extrabold text-[#181725]">
                  Choose Visible Views
                </h4>
                <p className="text-[11px] text-[#7C7C7C]">
                  User + Admin can pick which pages to show
                </p>

                <div className="mt-3 space-y-2">
                  <div className="flex items-center gap-2.5 rounded-2xl border border-[#53B175] bg-emerald-50/70 p-2.5">
                    <ShoppingBag className="h-5 w-5 text-[#53B175]" aria-hidden="true" />
                    <div className="flex-1">
                      <p className="text-xs font-bold text-[#181725]">Customer Shopping</p>
                      <p className="text-[10px] text-[#7C7C7C]">Home, Explore &amp; Cart</p>
                    </div>
                    <Check className="h-4 w-4 text-[#53B175]" aria-hidden="true" />
                  </div>
                  <div className="flex items-center gap-2.5 rounded-2xl border border-slate-200 p-2.5">
                    <ShieldCheck className="h-5 w-5 text-slate-900" aria-hidden="true" />
                    <div className="flex-1">
                      <p className="text-xs font-bold text-[#181725]">Town Admin Console</p>
                      <p className="text-[10px] text-[#7C7C7C]">Moderate shops &amp; analytics</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 rounded-2xl border border-slate-200 p-2.5">
                    <Store className="h-5 w-5 text-amber-500" aria-hidden="true" />
                    <div className="flex-1">
                      <p className="text-xs font-bold text-[#181725]">Seller Studio</p>
                      <p className="text-[10px] text-[#7C7C7C]">Live orders &amp; stock</p>
                    </div>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => navigate('/profile')}
                className="w-full rounded-2xl bg-[#53B175] py-3 text-xs font-bold text-white"
              >
                Save Preferences
              </button>
            </div>
          </KitPhoneFrame>
        ) : null}

        {/* 07 Home Essentials */}
        {show('discovery') ? (
          <KitPhoneFrame title="Home Essentials" indexLabel="07" onOpenLive={() => navigate('/')}>
            <div className="flex flex-1 flex-col overflow-hidden">
              <div className="bg-gradient-to-br from-[#0a8743] to-[#0b7a3c] p-3 text-white">
                <div className="flex items-center gap-1.5">
                  <span className="rounded-full bg-white/15 px-2 py-1 text-[9px] font-bold">
                    📍 Makthal
                  </span>
                  <span className="flex-1 rounded-full bg-white px-2.5 py-1 text-[9px] text-slate-400">
                    Search...
                  </span>
                  <span className="rounded-full bg-white px-2 py-1 text-[9px] font-bold text-slate-900">
                    🛒 2
                  </span>
                </div>
                <p className="mt-2.5 text-sm font-extrabold leading-tight">
                  Find Your Daily Essentials
                </p>
                <p className="text-[9px] text-emerald-100">Fresh harvest from local stores</p>
              </div>

              <div className="flex-1 space-y-2.5 bg-white p-3">
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { l: 'Rice', img: '/images/grocery/rice-sona.webp', bg: 'bg-emerald-50' },
                    { l: 'Pulses', img: '/images/grocery/pulses-dal.webp', bg: 'bg-amber-50' },
                    { l: 'Veggies', img: '/images/grocery/fresh-vegetables.webp', bg: 'bg-rose-50' },
                    { l: 'Fruits', img: '/images/grocery/fresh-fruits.webp', bg: 'bg-sky-50' },
                  ].map((t) => (
                    <div key={t.l} className={`rounded-xl p-1 text-center ${t.bg}`}>
                      <img src={t.img} alt={t.l} className="h-9 w-full rounded-lg object-cover" />
                      <span className="text-[9px] font-bold text-[#181725]">{t.l}</span>
                    </div>
                  ))}
                </div>

                <div className="flex items-center gap-2 rounded-xl bg-emerald-50 p-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#53B175] text-[9px] font-extrabold text-white">
                    20%
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11px] font-extrabold text-[#181725]">
                      Morning Harvest Basket
                    </p>
                    <span className="inline-block rounded-full bg-slate-900 px-2 py-0.5 text-[8px] font-bold text-white">
                      ORDER NOW
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-[#181725]">Stores to help you save</span>
                  <span className="text-[10px] font-bold text-[#53B175]">Show all</span>
                </div>
                <div className="flex items-center gap-2 rounded-xl border border-slate-100 p-2">
                  <img
                    src="/images/grocery/rice-sona.webp"
                    alt="Store"
                    className="h-9 w-9 rounded-full object-cover"
                  />
                  <div>
                    <p className="text-[11px] font-bold text-[#181725]">Sri Venkateshwara Kirana</p>
                    <p className="text-[9px] text-slate-500">⚡ Delivery in 25 mins • 0.2 km</p>
                  </div>
                </div>
              </div>
              <MiniBottomNav active="home" />
            </div>
          </KitPhoneFrame>
        ) : null}

        {/* 08 Find Products (Explore) */}
        {show('discovery') ? (
          <KitPhoneFrame
            title="Find Products (Explore)"
            indexLabel="08"
            onOpenLive={() => navigate('/?view=collections')}
          >
            <div className="flex flex-1 flex-col justify-between p-3">
              <div>
                <h4 className="text-center text-sm font-extrabold text-[#181725]">Find Products</h4>
                <div className="mt-2 flex items-center gap-2 rounded-xl bg-[#F2F3F2] px-3 py-2 text-[11px] text-[#7C7C7C]">
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  Search Store
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {EXPLORE_CATEGORY_STYLES.slice(0, 4).map((c) => (
                    <div
                      key={c.label}
                      className={`flex flex-col items-center rounded-2xl border p-2 text-center ${c.bgClass} ${c.borderClass}`}
                    >
                      <img src={c.imageUrl} alt={c.label} className="h-14 w-16 rounded-xl object-cover" />
                      <span className="mt-1.5 text-[10px] font-extrabold text-[#181725]">
                        {c.label}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <MiniBottomNav active="shop" />
            </div>
          </KitPhoneFrame>
        ) : null}

        {/* 09 Category Product Grid */}
        {show('discovery') ? (
          <KitPhoneFrame
            title="Category Product Grid"
            indexLabel="09"
            onOpenLive={() => navigate('/?view=collections')}
          >
            <div className="flex flex-1 flex-col justify-between p-3">
              <div>
                <div className="flex items-center justify-between">
                  <ArrowLeft className="h-4 w-4 text-slate-700" aria-hidden="true" />
                  <span className="text-xs font-extrabold text-[#181725]">Groceries</span>
                  <SlidersHorizontal className="h-4 w-4 text-slate-700" aria-hidden="true" />
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  {[
                    { t: 'Sona Rice', u: '10 kg', p: '₹620', img: '/images/grocery/rice-sona.webp' },
                    { t: 'Groundnut Oil', u: '1 L', p: '₹235', img: '/images/grocery/cooking-oil.webp' },
                    { t: 'Toor Dal', u: '1 kg', p: '₹158', img: '/images/grocery/pulses-dal.webp' },
                    { t: 'Fresh Veggies', u: '2 kg', p: '₹140', img: '/images/grocery/fresh-vegetables.webp' },
                  ].map((item) => (
                    <div
                      key={item.t}
                      className="rounded-2xl border border-slate-200 bg-white p-2 shadow-2xs"
                    >
                      <img src={item.img} alt={item.t} className="h-16 w-full rounded-xl object-cover" />
                      <p className="mt-1.5 truncate text-[11px] font-bold text-[#181725]">{item.t}</p>
                      <p className="text-[9px] text-[#7C7C7C]">{item.u}</p>
                      <div className="mt-2 flex items-center justify-between">
                        <span className="text-xs font-extrabold text-[#181725]">{item.p}</span>
                        <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#53B175] text-white">
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <MiniBottomNav active="shop" />
            </div>
          </KitPhoneFrame>
        ) : null}

        {/* 10 Filters Sheet */}
        {show('discovery') ? (
          <KitPhoneFrame title="Filters Drawer" indexLabel="10">
            <div className="flex flex-1 flex-col justify-between bg-[#F2F3F2] p-4">
              <div>
                <div className="flex items-center justify-between">
                  <X className="h-4 w-4 text-slate-700" aria-hidden="true" />
                  <h4 className="text-sm font-extrabold text-[#181725]">Filters</h4>
                  <span className="w-4" />
                </div>

                <div className="mt-4 space-y-4">
                  <div>
                    <p className="text-xs font-extrabold text-[#181725]">Categories</p>
                    <div className="mt-2 space-y-2 text-xs">
                      {['Groceries', 'Vegetables & Fruits', 'Dairy & Bakery', 'Pharmacy'].map(
                        (c, i) => (
                          <div key={c} className="flex items-center gap-2">
                            <span
                              className={`flex h-4 w-4 items-center justify-center rounded ${
                                i === 0 ? 'bg-[#53B175] text-white' : 'border border-slate-400 bg-white'
                              }`}
                            >
                              {i === 0 ? <Check className="h-3 w-3" aria-hidden="true" /> : null}
                            </span>
                            <span className={i === 0 ? 'font-bold text-[#53B175]' : 'text-slate-700'}>
                              {c}
                            </span>
                          </div>
                        ),
                      )}
                    </div>
                  </div>

                  <div>
                    <p className="text-xs font-extrabold text-[#181725]">Radius &amp; Fulfillment</p>
                    <div className="mt-2 space-y-2 text-xs">
                      {['Within 5 km', 'Within 10 km', 'Express 25-min Delivery'].map((r, i) => (
                        <div key={r} className="flex items-center gap-2">
                          <span
                            className={`flex h-4 w-4 items-center justify-center rounded ${
                              i === 1 ? 'bg-[#53B175] text-white' : 'border border-slate-400 bg-white'
                            }`}
                          >
                            {i === 1 ? <Check className="h-3 w-3" aria-hidden="true" /> : null}
                          </span>
                          <span className={i === 1 ? 'font-bold text-[#53B175]' : 'text-slate-700'}>
                            {r}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => navigate('/?view=collections')}
                className="w-full rounded-2xl bg-[#53B175] py-3 text-xs font-bold text-white"
              >
                Apply Filter
              </button>
            </div>
          </KitPhoneFrame>
        ) : null}

        {/* 11 Product Details */}
        {show('discovery') ? (
          <KitPhoneFrame title="Product Details" indexLabel="11" onOpenLive={() => navigate('/')}>
            <div className="flex flex-1 flex-col justify-between p-4">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-extrabold text-[#181725]">Details</span>
                  <div className="flex gap-1.5">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100 text-rose-500">
                      <Heart className="h-3.5 w-3.5 fill-rose-500" aria-hidden="true" />
                    </span>
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100">
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  </div>
                </div>

                <div className="relative mt-2.5 rounded-2xl bg-slate-50 p-2">
                  <img
                    src="/images/grocery/fresh-fruits.webp"
                    alt="Apples"
                    className="h-28 w-full rounded-xl object-cover"
                  />
                  <span className="absolute top-3 right-3 rounded-full bg-emerald-50 px-2 py-0.5 text-[9px] font-bold text-[#53B175]">
                    12% Off
                  </span>
                </div>

                <div className="mt-3 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-extrabold text-[#181725]">Crisp Red Apples</p>
                    <p className="text-[10px] text-[#7C7C7C]">Sri Venkateshwara Kirana</p>
                  </div>
                  <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-extrabold text-[#53B175]">
                    ₹185
                  </span>
                </div>

                <div className="mt-3 flex items-center justify-between border-y border-slate-100 py-2 text-[10px]">
                  <span>Delivery: <b>25 min</b></span>
                  <span>Stock: <b>16 left</b></span>
                  <span className="flex items-center gap-0.5 text-amber-500">
                    <Star className="h-3 w-3 fill-amber-400" /> 4.9
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="flex-1 rounded-full bg-slate-100 py-2.5 text-center text-xs font-bold text-[#181725]">
                  Buy Now
                </span>
                <span className="flex items-center gap-1 rounded-full bg-[#53B175] px-4 py-2.5 text-xs font-bold text-white">
                  <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" /> ₹185
                </span>
              </div>
            </div>
          </KitPhoneFrame>
        ) : null}

        {/* 12 My Cart */}
        {show('checkout') ? (
          <KitPhoneFrame title="My Cart" indexLabel="12">
            <div className="flex flex-1 flex-col justify-between p-4">
              <div>
                <h4 className="border-b border-slate-100 pb-2 text-center text-sm font-extrabold text-[#181725]">
                  My Cart
                </h4>
                <div className="mt-2 divide-y divide-slate-100">
                  {[
                    { t: 'Sona Rice', u: '10 kg', p: '₹620', img: '/images/grocery/rice-sona.webp' },
                    { t: 'Groundnut Oil', u: '1 L', p: '₹235', img: '/images/grocery/cooking-oil.webp' },
                    { t: 'Fresh Veggies', u: '2 kg', p: '₹140', img: '/images/grocery/fresh-vegetables.webp' },
                  ].map((item) => (
                    <div key={item.t} className="flex items-center gap-2.5 py-2.5">
                      <img src={item.img} alt={item.t} className="h-11 w-11 rounded-xl object-cover" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-bold text-[#181725]">{item.t}</p>
                        <p className="text-[10px] text-[#7C7C7C]">{item.u}</p>
                        <div className="mt-1 flex items-center gap-1.5 text-[10px] font-bold">
                          <span className="rounded border border-slate-200 p-0.5">
                            <Minus className="h-2.5 w-2.5" aria-hidden="true" />
                          </span>
                          <span>1</span>
                          <span className="rounded border border-slate-200 p-0.5 text-[#53B175]">
                            <Plus className="h-2.5 w-2.5" aria-hidden="true" />
                          </span>
                        </div>
                      </div>
                      <span className="text-xs font-extrabold text-[#181725]">{item.p}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between rounded-2xl bg-[#53B175] px-4 py-3 text-xs font-bold text-white">
                  <span className="w-8" />
                  <span>Go to Checkout</span>
                  <span className="rounded bg-[#489E67] px-1.5 py-0.5 text-[10px]">₹995</span>
                </div>
                <MiniBottomNav active="shop" />
              </div>
            </div>
          </KitPhoneFrame>
        ) : null}

        {/* 13 Checkout Sheet */}
        {show('checkout') ? (
          <KitPhoneFrame title="Checkout Bottom Sheet" indexLabel="13">
            <div className="flex flex-1 flex-col justify-end bg-slate-900/35">
              <div className="rounded-t-3xl bg-white p-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                  <h4 className="text-sm font-extrabold text-[#181725]">Checkout</h4>
                  <X className="h-4 w-4 text-slate-600" aria-hidden="true" />
                </div>
                <div className="divide-y divide-slate-100 text-xs">
                  {[
                    ['Delivery', 'Home • Main Bazar'],
                    ['Payment', 'UPI QR / Intent'],
                    ['Service Slot', 'Today, 4–8 PM'],
                    ['Total Cost', '₹995'],
                  ].map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between py-3">
                      <span className="font-semibold text-[#7C7C7C]">{k}</span>
                      <span className="flex items-center gap-1 font-bold text-[#181725]">
                        {v} <ChevronRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      </span>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/orders')}
                  className="mt-3 w-full rounded-2xl bg-[#53B175] py-3 text-xs font-bold text-white"
                >
                  Place Order
                </button>
              </div>
            </div>
          </KitPhoneFrame>
        ) : null}

        {/* 14 Order Accepted */}
        {show('checkout') ? (
          <KitPhoneFrame title="Order Accepted" indexLabel="14" onOpenLive={() => navigate('/orders')}>
            <div className="flex flex-1 flex-col justify-between p-5 text-center">
              <div className="mt-8">
                <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-[#53B175]/15">
                  <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#53B175] text-white">
                    <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
                  </span>
                </div>
                <h4 className="mt-4 text-lg font-extrabold text-[#181725]">
                  Your Order has been accepted
                </h4>
                <p className="mt-1.5 text-[11px] text-[#7C7C7C]">
                  Your items have been placed and are on their way to being processed.
                </p>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => navigate('/orders')}
                  className="w-full rounded-2xl bg-[#53B175] py-3 text-xs font-bold text-white"
                >
                  Track Order
                </button>
                <p className="text-[11px] font-bold text-[#181725]">Back to home</p>
              </div>
            </div>
          </KitPhoneFrame>
        ) : null}

        {/* 15 Oops Order Failed */}
        {show('checkout') ? (
          <KitPhoneFrame title="Order Failed Modal" indexLabel="15">
            <div className="flex flex-1 items-center justify-center bg-slate-900/40 p-4">
              <div className="w-full rounded-3xl bg-white p-5 text-center shadow-xl">
                <div className="flex justify-start">
                  <X className="h-4 w-4 text-slate-600" aria-hidden="true" />
                </div>
                <img
                  src="/images/grocery/promo-veg-basket.webp"
                  alt="Grocery bag"
                  className="mx-auto mt-2 h-24 w-24 rounded-2xl object-cover"
                />
                <h4 className="mt-3 text-base font-extrabold text-[#181725]">Oops! Order Failed</h4>
                <p className="mt-1 text-[11px] text-[#7C7C7C]">
                  Something went wrong with stock or delivery distance.
                </p>
                <button
                  type="button"
                  onClick={() => navigate('/')}
                  className="mt-4 w-full rounded-2xl bg-[#53B175] py-2.5 text-xs font-bold text-white"
                >
                  Please Try Again
                </button>
                <p className="mt-2.5 text-[11px] font-bold text-[#181725]">Back to home</p>
              </div>
            </div>
          </KitPhoneFrame>
        ) : null}

        {/* 16 Favourites */}
        {show('account') ? (
          <KitPhoneFrame title="Favourites Screen" indexLabel="16" onOpenLive={() => navigate('/saved')}>
            <div className="flex flex-1 flex-col justify-between p-4">
              <div>
                <h4 className="border-b border-slate-100 pb-2 text-center text-sm font-extrabold text-[#181725]">
                  Favourite
                </h4>
                <div className="mt-2 divide-y divide-slate-100">
                  {[
                    { t: 'Sona Rice', u: '10 kg', p: '₹620', img: '/images/grocery/rice-sona.webp' },
                    { t: 'Malai Paneer', u: '250 g', p: '₹110', img: '/images/grocery/dairy-paneer.webp' },
                    { t: 'Fresh Milk', u: '1 L', p: '₹72', img: '/images/grocery/milk-fresh.webp' },
                  ].map((item) => (
                    <div key={item.t} className="flex items-center gap-2.5 py-2.5">
                      <img src={item.img} alt={item.t} className="h-10 w-10 rounded-xl object-cover" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-bold text-[#181725]">{item.t}</p>
                        <p className="text-[10px] text-[#7C7C7C]">{item.u}</p>
                      </div>
                      <span className="text-xs font-extrabold text-[#181725]">{item.p}</span>
                      <ChevronRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => navigate('/saved')}
                  className="w-full rounded-2xl bg-[#53B175] py-3 text-xs font-bold text-white"
                >
                  Add All To Cart
                </button>
                <MiniBottomNav active="saved" />
              </div>
            </div>
          </KitPhoneFrame>
        ) : null}

        {/* 17 Account / Profile */}
        {show('account') ? (
          <KitPhoneFrame title="Account & Profile" indexLabel="17" onOpenLive={() => navigate('/profile')}>
            <div className="flex flex-1 flex-col justify-between p-4">
              <div>
                <div className="flex items-center gap-3 border-b border-slate-100 pb-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#53B175] text-sm font-extrabold text-white">
                    R
                  </span>
                  <div>
                    <p className="text-xs font-extrabold text-[#181725]">Raghav Reddy</p>
                    <p className="text-[10px] text-[#7C7C7C]">raghav@oorulo.in</p>
                  </div>
                </div>
                <div className="divide-y divide-slate-100 text-xs">
                  {[
                    { l: 'Orders', icon: Package },
                    { l: 'Delivery Location', icon: MapPin },
                    { l: 'Saved Favourites', icon: Heart },
                    { l: 'Notifications', icon: Bell },
                    { l: 'Help & About', icon: HelpCircle },
                  ].map((row) => {
                    const Icon = row.icon;
                    return (
                      <div key={row.l} className="flex items-center justify-between py-2.5">
                        <span className="flex items-center gap-2 font-semibold text-[#181725]">
                          <Icon className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                          {row.l}
                        </span>
                        <ChevronRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-center gap-1.5 rounded-2xl bg-[#F2F3F2] py-2.5 text-xs font-bold text-[#53B175]">
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Log Out
                </div>
                <MiniBottomNav active="profile" />
              </div>
            </div>
          </KitPhoneFrame>
        ) : null}

        {/* 18 Seller & Town Admin */}
        {show('account') ? (
          <KitPhoneFrame title="Town Admin & Seller Studio" indexLabel="18" onOpenLive={() => navigate('/town-admin')}>
            <div className="flex flex-1 flex-col justify-between p-4">
              <div>
                <h4 className="text-sm font-extrabold text-[#181725]">Town Admin &amp; Seller</h4>
                <p className="text-[10px] text-[#7C7C7C]">Visible when authorized for user</p>

                <div className="mt-3 grid grid-cols-2 gap-2">
                  <div className="rounded-2xl bg-emerald-50 p-2.5">
                    <p className="text-[10px] font-semibold text-emerald-800">Town GMV</p>
                    <p className="text-sm font-extrabold text-[#181725]">₹48,250</p>
                  </div>
                  <div className="rounded-2xl bg-amber-50 p-2.5">
                    <p className="text-[10px] font-semibold text-amber-900">Active Shops</p>
                    <p className="text-sm font-extrabold text-[#181725]">12 Verified</p>
                  </div>
                </div>

                <div className="mt-3 space-y-2">
                  <div className="flex items-center justify-between rounded-xl border border-slate-200 p-2.5 text-[11px]">
                    <span className="font-bold text-[#181725]">Sri Venkateshwara Kirana</span>
                    <span className="rounded-full bg-[#53B175] px-2 py-0.5 text-[9px] font-bold text-white">
                      Verified
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-xl border border-slate-200 p-2.5 text-[11px]">
                    <span className="font-bold text-[#181725]">Edit Stock &amp; Prices</span>
                    <ChevronRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => navigate('/town-admin')}
                className="w-full rounded-2xl bg-slate-900 py-3 text-xs font-bold text-white"
              >
                Open Admin Console
              </button>
            </div>
          </KitPhoneFrame>
        ) : null}
      </div>
    </div>
  );
}

function MiniBottomNav({
  active,
}: {
  readonly active: 'home' | 'shop' | 'saved' | 'profile';
}) {
  return (
    <div className="grid grid-cols-5 border-t border-slate-100 bg-white py-1.5 text-[9px] font-semibold text-slate-500">
      <div className={`flex flex-col items-center ${active === 'home' ? 'text-[#53B175]' : ''}`}>
        <Home className="h-3.5 w-3.5" aria-hidden="true" />
        Home
      </div>
      <div className={`flex flex-col items-center ${active === 'shop' ? 'text-[#53B175]' : ''}`}>
        <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
        Shop
      </div>
      <div className="flex flex-col items-center">
        <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" />
        Cart
      </div>
      <div className={`flex flex-col items-center ${active === 'saved' ? 'text-[#53B175]' : ''}`}>
        <Heart className="h-3.5 w-3.5" aria-hidden="true" />
        Saved
      </div>
      <div className={`flex flex-col items-center ${active === 'profile' ? 'text-[#53B175]' : ''}`}>
        <User className="h-3.5 w-3.5" aria-hidden="true" />
        Account
      </div>
    </div>
  );
}
