import { ChevronRight } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Button } from './manaOoriKit';

/**
 * Account / checkout primary CTA built on the shared Mana Oori button.
 */
export function KitPrimaryButton({
  children,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <Button {...props} variant="primary" className={className}>
      {children}
    </Button>
  );
}

/**
 * Account / checkout secondary CTA built on the shared Mana Oori button.
 */
export function KitSecondaryButton({
  children,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <Button {...props} variant="secondary" className={className}>
      {children}
    </Button>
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
        onClick ? 'transition hover:bg-tint' : ''
      }`}
    >
      <div className="flex min-w-0 items-center gap-3">
        {icon ? <span className="shrink-0 text-brand">{icon}</span> : null}
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-ink">{label}</p>
          {subtitle ? <p className="truncate text-xs text-muted">{subtitle}</p> : null}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 text-xs font-bold text-ink">
        {rightValue}
        <ChevronRight className="h-4 w-4 text-muted" aria-hidden="true" />
      </div>
    </Tag>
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
    bgClass: 'bg-tint',
    borderClass: 'border-brand/50',
    imageUrl: '/images/grocery/fresh-vegetables.webp',
  },
  {
    category: 'Groceries',
    label: 'Cooking Oil & Ghee',
    bgClass: 'bg-gold/15',
    borderClass: 'border-gold/60',
    imageUrl: '/images/grocery/cooking-oil.webp',
  },
  {
    category: 'Fruits',
    label: 'Orchard Fresh Fruits',
    bgClass: 'bg-warn-bg',
    borderClass: 'border-warn-ink/30',
    imageUrl: '/images/grocery/fresh-fruits.webp',
  },
  {
    category: 'Dairy & Bakery',
    label: 'Bakery & Snacks',
    bgClass: 'bg-food-bg',
    borderClass: 'border-food/40',
    imageUrl: '/images/grocery/bakery-snacks.webp',
  },
  {
    category: 'Dairy & Bakery',
    label: 'Dairy & Fresh Milk',
    bgClass: 'bg-gold/20',
    borderClass: 'border-gold/60',
    imageUrl: '/images/grocery/milk-fresh.webp',
  },
  {
    category: 'Pharmacy',
    label: 'Health & Pharmacy',
    bgClass: 'bg-tint',
    borderClass: 'border-brand/40',
    imageUrl: '/images/grocery/pharmacy-ors.webp',
  },
];
