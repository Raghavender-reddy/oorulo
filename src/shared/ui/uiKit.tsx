import { ChevronRight } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

/**
 * Primary CTA pill/card button matching the Nectar-inspired Grocery UI Kit (#53B175).
 */
export function KitPrimaryButton({
  children,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-2 rounded-2xl bg-[#53B175] px-5 py-3.5 text-sm font-bold text-white shadow-xs transition hover:bg-[#429a63] active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 ${className}`}
    >
      {children}
    </button>
  );
}

/**
 * Clean secondary surface button (#F2F3F2) for Log Out, secondary actions & Cancel.
 */
export function KitSecondaryButton({
  children,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-2 rounded-2xl bg-[#F2F3F2] px-5 py-3.5 text-sm font-bold text-[#181725] transition hover:bg-slate-200 active:scale-[0.99] disabled:opacity-50 ${className}`}
    >
      {children}
    </button>
  );
}

export interface KitListRowProps {
  readonly icon?: ReactNode;
  readonly label: string;
  readonly subtitle?: string;
  readonly rightValue?: ReactNode;
  readonly onClick?: () => void;
}

/**
 * Clean divided list row used across Account, Checkout summary rows, and Product specs.
 */
export function KitListRow({
  icon,
  label,
  subtitle,
  rightValue,
  onClick,
}: KitListRowProps) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left ${
        onClick ? 'transition hover:bg-slate-50' : ''
      }`}
    >
      <div className="flex min-w-0 items-center gap-3">
        {icon ? <span className="shrink-0 text-slate-700">{icon}</span> : null}
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-[#181725]">{label}</p>
          {subtitle ? <p className="truncate text-xs text-[#7C7C7C]">{subtitle}</p> : null}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 text-xs font-bold text-[#181725]">
        {rightValue}
        <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
      </div>
    </Tag>
  );
}

export interface KitPhoneFrameProps {
  readonly title: string;
  readonly indexLabel: string;
  readonly children: ReactNode;
  readonly onOpenLive?: () => void;
}

/**
 * Mobile phone frame wrapper for the interactive UI Kit gallery (`/ui-kit`).
 */
export function KitPhoneFrame({
  title,
  indexLabel,
  children,
  onOpenLive,
}: KitPhoneFrameProps) {
  return (
    <div className="flex flex-col">
      <div className="mb-2 flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-800">
            {indexLabel}
          </span>
          <h3 className="text-xs font-extrabold text-slate-800">{title}</h3>
        </div>
        {onOpenLive ? (
          <button
            type="button"
            onClick={onOpenLive}
            className="text-[11px] font-bold text-[#53B175] hover:underline"
          >
            Open Live &rarr;
          </button>
        ) : null}
      </div>

      <div className="relative flex h-[500px] flex-col overflow-hidden rounded-[32px] border-[5px] border-slate-900 bg-white shadow-lg">
        {/* Status Bar */}
        <div className="flex h-6 shrink-0 items-center justify-between px-5 text-[10px] font-bold text-slate-900">
          <span>9:41</span>
          <div className="flex items-center gap-1">
            <span className="h-1.5 w-3 rounded-xs bg-slate-900" />
            <span className="h-2 w-3.5 rounded-xs border border-slate-900 bg-slate-900" />
          </div>
        </div>
        <div className="flex flex-1 flex-col overflow-hidden">{children}</div>
      </div>
    </div>
  );
}

export const EXPLORE_CATEGORY_STYLES: ReadonlyArray<{
  readonly category: string;
  readonly label: string;
  readonly bgClass: string;
  readonly borderClass: string;
  readonly imageUrl: string;
}> = [
  {
    category: 'Vegetables',
    label: 'Fresh Fruits & Vegetable',
    bgClass: 'bg-[#53B175]/10',
    borderClass: 'border-[#53B175]/50',
    imageUrl: '/images/grocery/fresh-vegetables.webp',
  },
  {
    category: 'Groceries',
    label: 'Cooking Oil & Ghee',
    bgClass: 'bg-[#F8A44C]/10',
    borderClass: 'border-[#F8A44C]/50',
    imageUrl: '/images/grocery/cooking-oil.webp',
  },
  {
    category: 'Fruits',
    label: 'Orchard Fresh Fruits',
    bgClass: 'bg-[#F7A593]/15',
    borderClass: 'border-[#F7A593]/60',
    imageUrl: '/images/grocery/fresh-fruits.webp',
  },
  {
    category: 'Dairy & Bakery',
    label: 'Bakery & Snacks',
    bgClass: 'bg-[#D3B0E0]/20',
    borderClass: 'border-[#D3B0E0]/60',
    imageUrl: '/images/grocery/bakery-snacks.webp',
  },
  {
    category: 'Dairy & Bakery',
    label: 'Dairy & Fresh Milk',
    bgClass: 'bg-[#FDE598]/25',
    borderClass: 'border-[#FDE598]',
    imageUrl: '/images/grocery/milk-fresh.webp',
  },
  {
    category: 'Pharmacy',
    label: 'Health & Pharmacy',
    bgClass: 'bg-[#B7DFF5]/25',
    borderClass: 'border-[#B7DFF5]',
    imageUrl: '/images/grocery/pharmacy-ors.webp',
  },
];
