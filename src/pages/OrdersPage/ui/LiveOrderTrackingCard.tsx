import {
  ArrowLeft,
  Bike,
  Check,
  HelpCircle,
  Lock,
  MapPin,
  MessageSquare,
  Phone,
  Share2,
  Star,
  Zap,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { Order, OrderStatus } from '@/entities/order';
import { formatPaiseToInr } from '@/shared/lib/format';
import { OoruLoLogo } from '@/shared/ui/OoruLoBrand';

export interface LiveOrderTrackingCardProps {
  readonly order?: Order | null;
  readonly townName: string;
  readonly onOpenChat?: () => void;
}

const STEPS: ReadonlyArray<{ readonly key: string; readonly label: string }> = [
  { key: 'placed', label: 'Order Placed' },
  { key: 'packed', label: 'Packed' },
  { key: 'way', label: 'On the Way' },
  { key: 'delivered', label: 'Delivered' },
];

function getStepIndex(status?: OrderStatus): number {
  switch (status) {
    case 'PENDING':
      return 0;
    case 'CONFIRMED':
    case 'PREPARING':
      return 1;
    case 'OUT_FOR_DELIVERY':
      return 2;
    case 'DELIVERED':
      return 3;
    default:
      return 2;
  }
}

export function LiveOrderTrackingCard({
  order,
  townName,
  onOpenChat,
}: LiveOrderTrackingCardProps) {
  const navigate = useNavigate();
  const orderNumber = order?.order_number ?? 'OL123456789';
  const shopName = order?.shop?.name ?? 'Sri Lakshmi Stores';
  const activeStep = getStepIndex(order?.status);
  const totalFormatted = formatPaiseToInr(order?.total_paise ?? 22800);

  const previewThumbs = [
    '/images/grocery/item-apple.webp',
    '/images/grocery/item-banana.webp',
    '/images/grocery/item-tomato.webp',
    '/images/grocery/item-milk.webp',
  ];

  return (
    <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
      {/* Map Canvas with Floating Header */}
      <div className="relative h-64 w-full overflow-hidden bg-[#eef3ef]">
        {/* Crisp Street Grid SVG Route */}
        <svg
          viewBox="0 0 400 240"
          className="h-full w-full"
          aria-label="Live delivery route map"
        >
          <rect width="400" height="240" fill="#eef3ef" />
          <g stroke="#dce4de" strokeWidth="4" fill="none">
            <path d="M0 45 L400 65" />
            <path d="M0 110 L400 95" />
            <path d="M0 175 L400 190" />
            <path d="M65 0 L85 240" />
            <path d="M165 0 L145 240" />
            <path d="M265 0 L285 240" />
            <path d="M350 0 L330 240" />
          </g>
          {/* Green Delivery Route */}
          <path
            d="M 110 95 L 185 75 L 295 108 L 280 142 L 175 170 L 135 120 Z"
            fill="none"
            stroke="#16a34a"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="110" cy="95" r="7" fill="#144d29" />
          <circle cx="295" cy="108" r="7" fill="#144d29" />
          <circle cx="175" cy="170" r="8" fill="#16a34a" stroke="#ffffff" strokeWidth="3" />
        </svg>

        {/* Floating Top Pill Header */}
        <div className="absolute top-3 right-3 left-3 rounded-2xl border border-slate-200 bg-white/95 px-3 py-2 shadow-sm backdrop-blur-xs">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => navigate('/home')}
              aria-label="Back to store"
              className="flex h-7 w-7 items-center justify-center rounded-full text-slate-700 hover:bg-slate-100"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <div className="scale-75">
              <OoruLoLogo variant="dark" compact />
            </div>
            <button
              type="button"
              onClick={onOpenChat}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
            >
              Help
            </button>
          </div>
          <p className="mt-0.5 text-center text-[11px] font-medium text-slate-500">
            Order #{orderNumber} • {townName}
          </p>
        </div>

        {/* Store & Home Map Labels */}
        <span className="absolute top-20 left-5 rounded-lg bg-white px-2.5 py-1 text-[10px] font-extrabold text-slate-900 shadow-sm">
          {shopName}
        </span>
        <span className="absolute top-28 right-4 rounded-lg bg-white px-2.5 py-1 text-[10px] font-extrabold text-slate-900 shadow-sm">
          Home (Flat 302)
        </span>
        <span className="pointer-events-none absolute top-[52%] left-1/2 -translate-x-1/2 text-[10px] font-extrabold tracking-widest text-slate-500/80 uppercase">
          {townName}
        </span>

        {/* Floating Rider Distance Card */}
        <div className="absolute right-4 bottom-3 left-4 flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-white px-3 py-2 shadow-md">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#e6f6ec] text-[#144d29]">
            <Bike className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-xs font-extrabold text-slate-900">
              Delivery Partner Ramesh is
            </p>
            <p className="text-[11px] font-medium text-slate-500">
              1.4 km away • Moving fast
            </p>
          </div>
        </div>
      </div>

      {/* Bottom Sheet */}
      <div className="space-y-3 p-4">
        {/* Green ETA Banner */}
        <div className="flex items-start justify-between gap-2 rounded-2xl bg-[#144d29] px-4 py-3 text-white">
          <div>
            <p className="text-sm font-extrabold">Arriving in 12 mins • On Time</p>
            <p className="mt-0.5 text-[11px] text-emerald-100">
              Rider is en route • {townName}
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-bold text-amber-300">
            <Zap className="h-3.5 w-3.5 fill-amber-300" aria-hidden="true" />
            Fastest Delivery
          </span>
        </div>

        {/* 4-Step Progress Bar */}
        <div className="grid grid-cols-4 gap-1 py-1 text-center">
          {STEPS.map((step, idx) => {
            const completed = idx < activeStep;
            const current = idx === activeStep;
            return (
              <div key={step.key} className="relative flex flex-col items-center">
                <span
                  className={`flex h-7 w-7 items-center justify-center rounded-full border-2 ${
                    completed || current
                      ? 'border-[#16a34a] bg-[#16a34a] text-white'
                      : 'border-slate-200 bg-slate-100 text-slate-400'
                  }`}
                >
                  {current ? (
                    <Bike className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </span>
                <span
                  className={`mt-1 text-[10px] ${
                    current
                      ? 'font-extrabold text-slate-900'
                      : completed
                        ? 'font-semibold text-slate-700'
                        : 'font-medium text-slate-400'
                  }`}
                >
                  {step.label}
                </span>
              </div>
            );
          })}
        </div>

        {/* Delivery PIN */}
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-extrabold text-slate-900">
          <Lock className="h-4 w-4 text-[#144d29]" aria-hidden="true" />
          Give Delivery PIN to Rider: <span className="tracking-wider">7314</span>
        </div>

        {/* Rider Info Card */}
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#e6f6ec] text-sm font-extrabold text-[#144d29]">
              RK
            </div>
            <div>
              <p className="text-xs font-extrabold text-slate-900">Ramesh Kumar</p>
              <p className="flex items-center gap-1 text-[11px] font-medium text-slate-600">
                <span>4.9</span>
                <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                <span>(1,420 orders)</span>
              </p>
              <p className="text-[10px] text-slate-500">
                TS 09 EX 4821 • <span className="font-bold text-[#16a34a]">Verified Safety</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="tel:+919876543210"
              aria-label="Call rider"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-[#144d29] hover:bg-emerald-50"
            >
              <Phone className="h-4 w-4" aria-hidden="true" />
            </a>
            <button
              type="button"
              onClick={onOpenChat}
              aria-label="Message rider or store"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-[#144d29] hover:bg-emerald-50"
            >
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Items in Delivery */}
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3">
          <div>
            <p className="text-xs font-extrabold text-slate-900">
              Items in this delivery ({order?.items?.length || 4} items)
            </p>
            <p className="text-[11px] text-slate-500">
              View Full Bill • {totalFormatted} paid via{' '}
              {order?.payment_method === 'COD' ? 'COD' : 'UPI'}
            </p>
          </div>

          <div className="flex items-center gap-1">
            {previewThumbs.map((src) => (
              <img
                key={src}
                src={src}
                alt="Order item"
                className="h-8 w-8 rounded-lg border border-slate-100 bg-white object-contain p-0.5"
              />
            ))}
          </div>
        </div>

        {/* Share & Help Buttons */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => void navigator.clipboard?.writeText(window.location.href)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white py-2.5 text-xs font-extrabold text-slate-800 hover:bg-slate-50"
          >
            <MapPin className="h-3.5 w-3.5 text-[#144d29]" aria-hidden="true" />
            Share Live Location
          </button>
          <button
            type="button"
            onClick={onOpenChat}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white py-2.5 text-xs font-extrabold text-slate-800 hover:bg-slate-50"
          >
            <HelpCircle className="h-3.5 w-3.5 text-[#144d29]" aria-hidden="true" />
            Need Help with Order?
          </button>
        </div>

        <button
          type="button"
          onClick={() => void navigator.clipboard?.writeText(`Order #${orderNumber}`)}
          className="hidden"
          aria-hidden="true"
        >
          <Share2 className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}
