import type { ReactNode } from 'react';

/* 1. Button (52px height, 16px radius) */
export interface ButtonProps {
  readonly children: ReactNode;
  readonly variant?: 'primary' | 'gold' | 'outline' | 'disabled' | 'text';
  readonly type?: 'button' | 'submit' | 'reset';
  readonly disabled?: boolean;
  readonly fullWidth?: boolean;
  readonly onClick?: () => void;
  readonly className?: string;
}

export function Button({
  children,
  variant = 'primary',
  type = 'button',
  disabled = false,
  fullWidth = false,
  onClick,
  className = '',
}: ButtonProps) {
  const effectiveVariant = disabled ? 'disabled' : variant;
  const styles: Record<NonNullable<ButtonProps['variant']>, string> = {
    primary: 'bg-brand text-white hover:opacity-95',
    gold: 'bg-gold text-ink hover:opacity-95',
    outline: 'border border-line bg-white text-ink hover:bg-tint',
    disabled: 'bg-disabled text-muted cursor-not-allowed',
    text: 'bg-transparent text-brand hover:bg-tint',
  };

  return (
    <button
      type={type}
      disabled={disabled || effectiveVariant === 'disabled'}
      onClick={onClick}
      className={`inline-flex h-[52px] min-w-[44px] items-center justify-center gap-2 rounded-2xl px-5 text-sm font-bold transition motion-reduce:transition-none ${
        fullWidth ? 'w-full' : ''
      } ${styles[effectiveVariant]} ${className}`}
    >
      {children}
    </button>
  );
}

/* 2. Card and Line (20px radius) */
export function Card({
  children,
  className = '',
}: {
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <div className={`rounded-[20px] border border-line bg-white p-4 shadow-xs ${className}`}>
      {children}
    </div>
  );
}

export function Line({
  label,
  value,
  strong = false,
}: {
  readonly label: string;
  readonly value: ReactNode;
  readonly strong?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5 text-sm">
      <span className={strong ? 'font-extrabold text-ink' : 'text-muted'}>{label}</span>
      <span className={strong ? 'font-extrabold text-ink' : 'font-bold text-ink'}>{value}</span>
    </div>
  );
}

/* 3. Note (info, warn, error; error uses role="alert") */
export function Note({
  tone = 'info',
  children,
  className = '',
}: {
  readonly tone?: 'info' | 'warn' | 'error';
  readonly children: ReactNode;
  readonly className?: string;
}) {
  const tones = {
    info: 'bg-tint text-brand border-line',
    warn: 'bg-warn-bg text-warn-ink border-warn-bg',
    error: 'bg-error-bg text-error border-error-bg',
  };

  return (
    <div
      role={tone === 'error' ? 'alert' : undefined}
      className={`rounded-2xl border px-3.5 py-2.5 text-xs font-semibold ${tones[tone]} ${className}`}
    >
      {children}
    </div>
  );
}

/* 4. Tag and Chip */
export function Tag({
  children,
  tone = 'teal',
}: {
  readonly children: ReactNode;
  readonly tone?: 'teal' | 'gold' | 'food' | 'warn' | 'error';
}) {
  const tones = {
    teal: 'bg-tint text-brand',
    gold: 'bg-gold text-ink',
    food: 'bg-food-bg text-food',
    warn: 'bg-warn-bg text-warn-ink',
    error: 'bg-error-bg text-error',
  };

  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${tones[tone]}`}>
      {children}
    </span>
  );
}

export function Chip({
  label,
  selected = false,
  onClick,
}: {
  readonly label: string;
  readonly selected?: boolean;
  readonly onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex min-h-[44px] items-center rounded-full border px-4 text-xs font-bold transition motion-reduce:transition-none ${
        selected
          ? 'border-brand bg-brand text-white'
          : 'border-line bg-white text-ink hover:bg-tint'
      }`}
    >
      {label}
    </button>
  );
}

/* 5. Stepper and Toggle */
export function Stepper({
  value,
  onDecrement,
  onIncrement,
  disableIncrement = false,
}: {
  readonly value: number;
  readonly onDecrement: () => void;
  readonly onIncrement: () => void;
  readonly disableIncrement?: boolean;
}) {
  return (
    <div className="inline-flex h-11 items-center rounded-2xl bg-cta text-white">
      <button
        type="button"
        onClick={onDecrement}
        aria-label="Decrease quantity"
        className="flex h-11 w-11 items-center justify-center text-base font-extrabold"
      >
        -
      </button>
      <span className="min-w-6 text-center text-xs font-extrabold">{value}</span>
      <button
        type="button"
        disabled={disableIncrement}
        onClick={onIncrement}
        aria-label="Increase quantity"
        className="flex h-11 w-11 items-center justify-center text-base font-extrabold disabled:opacity-50"
      >
        +
      </button>
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
}: {
  readonly checked: boolean;
  readonly onChange: (next: boolean) => void;
  readonly label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`inline-flex min-h-[44px] items-center gap-2 rounded-full border px-3.5 text-xs font-bold ${
        checked ? 'border-brand bg-brand text-white' : 'border-line bg-white text-muted'
      }`}
    >
      <span>{checked ? 'On' : 'Off'}</span>
    </button>
  );
}

/* 6. Field */
export function Field({
  label,
  error,
  children,
}: {
  readonly label: string;
  readonly error?: string | null;
  readonly children: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <label className="block text-xs font-bold text-ink">{label}</label>
      {children}
      {error ? (
        <p role="alert" className="text-xs font-semibold text-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/* 7. Sheet (28px top radius) */
export function Sheet({
  open,
  onClose,
  title,
  children,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title?: string;
  readonly children: ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-[28px] bg-white p-5 shadow-xl sm:rounded-[28px]"
        onClick={(e) => e.stopPropagation()}
      >
        {title ? <h2 className="mb-3 text-base font-extrabold text-ink">{title}</h2> : null}
        {children}
      </div>
    </div>
  );
}

/* 8. StateScreen */
export function StateScreen({
  badge,
  title,
  message,
  primaryAction,
  secondaryAction,
}: {
  readonly badge: ReactNode;
  readonly title: string;
  readonly message: string;
  readonly primaryAction?: ReactNode;
  readonly secondaryAction?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[20px] border border-line bg-white px-6 py-10 text-center">
      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-tint text-brand">
        {badge}
      </div>
      <h2 className="text-lg font-extrabold text-ink">{title}</h2>
      <p className="mt-1.5 max-w-xs text-xs font-medium text-muted">{message}</p>
      {(primaryAction || secondaryAction) ? (
        <div className="mt-5 flex w-full max-w-xs flex-col gap-2">
          {primaryAction}
          {secondaryAction}
        </div>
      ) : null}
    </div>
  );
}

/* 9. PillNav & CartStrip */
export interface PillNavItem {
  readonly key: string;
  readonly label: string;
  readonly icon: ReactNode;
  readonly active: boolean;
  readonly badge?: string | number;
  readonly onClick: () => void;
}

export function PillNav({ items }: { readonly items: readonly PillNavItem[] }) {
  return (
    <nav className="grid h-16 grid-cols-4 items-center border-t border-line bg-white px-2 pb-[env(safe-area-inset-bottom)]">
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          onClick={item.onClick}
          className={`relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-bold ${
            item.active ? 'text-brand' : 'text-muted'
          }`}
        >
          <span
            className={`flex h-7 w-12 items-center justify-center rounded-full ${
              item.active ? 'bg-tint text-brand' : ''
            }`}
          >
            {item.icon}
          </span>
          <span>{item.label}</span>
        </button>
      ))}
    </nav>
  );
}

export function CartStrip({
  itemCount,
  totalLabel,
  onClick,
}: {
  readonly itemCount: number;
  readonly totalLabel: string;
  readonly onClick: () => void;
}) {
  if (itemCount <= 0) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-[52px] w-full items-center justify-between rounded-2xl bg-cta px-4 text-sm font-extrabold text-white shadow-md"
    >
      <span>
        {itemCount} {itemCount === 1 ? 'item' : 'items'} • {totalLabel}
      </span>
      <span>View Cart</span>
    </button>
  );
}

/* 10. MapBox */
export function MapBox({
  children,
  className = '',
}: {
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <div className={`overflow-hidden rounded-[20px] border border-line bg-tint ${className}`}>
      {children}
    </div>
  );
}

/* 11. Header (customer teal, admin ink, staff ink with gold status badge) */
export function Header({
  kind = 'customer',
  title,
  subtitle,
  statusBadge,
  rightAction,
}: {
  readonly kind?: 'customer' | 'admin' | 'staff';
  readonly title: string;
  readonly subtitle?: string;
  readonly statusBadge?: string;
  readonly rightAction?: ReactNode;
}) {
  const bgClass = kind === 'customer' ? 'bg-brand text-white' : 'bg-ink text-white';
  return (
    <header className={`flex items-center justify-between gap-3 px-4 py-3.5 ${bgClass}`}>
      <div className="min-w-0">
        {kind === 'staff' && statusBadge ? (
          <span className="mb-1 inline-block rounded-full bg-gold px-2.5 py-0.5 text-[10px] font-extrabold text-ink">
            {statusBadge}
          </span>
        ) : null}
        <h1 className="truncate text-base font-extrabold">{title}</h1>
        {subtitle ? <p className="truncate text-xs opacity-85">{subtitle}</p> : null}
      </div>
      {rightAction}
    </header>
  );
}

/* 12. ProductArt */
export function ProductArt({
  imageUrl,
  alt,
  className = 'h-20 w-20',
}: {
  readonly imageUrl?: string | null;
  readonly alt: string;
  readonly className?: string;
}) {
  if (imageUrl) {
    return (
      <img
        src={imageUrl}
        alt={alt}
        className={`rounded-2xl border border-line bg-tint object-cover ${className}`}
      />
    );
  }
  return (
    <div
      aria-label={alt}
      className={`flex items-center justify-center rounded-2xl border border-line bg-tint text-xs font-extrabold text-brand ${className}`}
    >
      {alt.slice(0, 2).toUpperCase()}
    </div>
  );
}
