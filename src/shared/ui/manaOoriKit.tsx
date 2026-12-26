import { ArrowLeft, Minus, Plus, X } from 'lucide-react';
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
} from 'react';

function cx(...parts: ReadonlyArray<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/* 1. Button (main, secondary, disabled; 52px height, 16px radius) */
export type ButtonVariant = 'primary' | 'secondary' | 'gold' | 'disabled' | 'text' | 'danger';

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  readonly children: ReactNode;
  readonly variant?: ButtonVariant;
  readonly fullWidth?: boolean;
}

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'border-cta bg-cta text-white hover:opacity-95',
  secondary: 'border-brand bg-white text-brand hover:bg-tint',
  gold: 'border-gold bg-gold text-ink hover:opacity-95',
  disabled: 'border-disabled bg-disabled text-muted cursor-not-allowed',
  text: 'border-transparent bg-transparent text-brand hover:bg-tint',
  danger: 'border-error bg-error text-white hover:opacity-95',
};

export function Button({
  children,
  variant = 'primary',
  type = 'button',
  disabled = false,
  fullWidth = false,
  className = '',
  ...props
}: ButtonProps) {
  const effectiveVariant = disabled ? 'disabled' : variant;
  return (
    <button
      {...props}
      type={type}
      disabled={disabled || effectiveVariant === 'disabled'}
      className={cx(
        'inline-flex h-[52px] min-w-[44px] items-center justify-center gap-2 rounded-2xl border-2 px-5 text-[15px] font-extrabold transition active:scale-[0.99] motion-reduce:transition-none',
        fullWidth && 'w-full',
        BUTTON_VARIANTS[effectiveVariant],
        className,
      )}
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
    <div className={cx('rounded-[20px] border border-line bg-white p-4 shadow-xs', className)}>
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

/* 3. Banner (info, warning, error; error uses role="alert") */
export type BannerTone = 'info' | 'warning' | 'error';

const BANNER_TONES: Record<BannerTone, string> = {
  info: 'bg-tint text-brand',
  warning: 'bg-warn-bg text-warn-ink',
  error: 'bg-error-bg text-error',
};

export interface BannerProps {
  readonly tone?: BannerTone;
  readonly children: ReactNode;
  readonly className?: string;
}

export function Banner({ tone = 'info', children, className = '' }: BannerProps) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cx(
        'rounded-[14px] px-3.5 py-3 text-[13px] leading-[18px] font-bold',
        BANNER_TONES[tone],
        className,
      )}
    >
      {children}
    </div>
  );
}

export const Note = Banner;

/* 4. Status tag and Chip */
export type TagTone = 'teal' | 'gold' | 'food' | 'warn' | 'error' | 'muted';

const TAG_TONES: Record<TagTone, string> = {
  teal: 'bg-tint text-brand',
  gold: 'bg-gold text-ink',
  food: 'bg-food-bg text-food',
  warn: 'bg-warn-bg text-warn-ink',
  error: 'bg-error-bg text-error',
  muted: 'bg-bg text-muted',
};

export function Tag({
  children,
  tone = 'teal',
  className = '',
}: {
  readonly children: ReactNode;
  readonly tone?: TagTone;
  readonly className?: string;
}) {
  return (
    <span
      className={cx(
        'inline-flex items-center rounded-full px-2.5 py-1 text-[11.5px] leading-none font-extrabold whitespace-nowrap',
        TAG_TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export interface ChipProps {
  readonly label: string;
  readonly selected?: boolean;
  readonly disabled?: boolean;
  readonly onClick?: () => void;
  readonly className?: string;
}

export function Chip({
  label,
  selected = false,
  disabled = false,
  onClick,
  className = '',
}: ChipProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={selected}
      onClick={onClick}
      className={cx(
        'inline-flex min-h-[44px] items-center rounded-full border px-4 text-xs font-extrabold transition motion-reduce:transition-none disabled:cursor-not-allowed disabled:border-line disabled:bg-disabled disabled:text-muted',
        selected
          ? 'border-brand bg-brand text-white'
          : 'border-line bg-white text-muted hover:bg-tint hover:text-ink',
        className,
      )}
    >
      {label}
    </button>
  );
}

/* 5. Stepper (quantity) and Toggle */
export interface StepperProps {
  readonly value: number;
  readonly onDecrement: () => void;
  readonly onIncrement: () => void;
  readonly disableIncrement?: boolean;
  readonly disableDecrement?: boolean;
  readonly size?: 'sm' | 'md';
  readonly decreaseLabel?: string;
  readonly increaseLabel?: string;
  readonly className?: string;
}

export function Stepper({
  value,
  onDecrement,
  onIncrement,
  disableIncrement = false,
  disableDecrement = false,
  size = 'md',
  decreaseLabel = 'Decrease quantity',
  increaseLabel = 'Increase quantity',
  className = '',
}: StepperProps) {
  const buttonClass = size === 'sm' ? 'h-8 w-8' : 'h-11 w-11';
  const iconClass = size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4';
  return (
    <div
      className={cx(
        'inline-flex items-center overflow-hidden rounded-xl bg-cta text-white',
        size === 'sm' ? 'h-8' : 'h-11',
        className,
      )}
    >
      <button
        type="button"
        onClick={onDecrement}
        disabled={disableDecrement}
        aria-label={decreaseLabel}
        className={cx('flex items-center justify-center disabled:opacity-40', buttonClass)}
      >
        <Minus className={iconClass} aria-hidden="true" />
      </button>
      <span
        className={cx(
          'text-center font-extrabold tabular-nums',
          size === 'sm' ? 'min-w-6 text-xs' : 'min-w-7 text-sm',
        )}
      >
        {value}
      </span>
      <button
        type="button"
        disabled={disableIncrement}
        onClick={onIncrement}
        aria-label={increaseLabel}
        className={cx('flex items-center justify-center disabled:opacity-40', buttonClass)}
      >
        <Plus className={iconClass} aria-hidden="true" />
      </button>
    </div>
  );
}

export interface ToggleProps {
  readonly checked: boolean;
  readonly onChange: (next: boolean) => void;
  readonly label: string;
  readonly disabled?: boolean;
  readonly className?: string;
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled = false,
  className = '',
}: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        'flex min-h-[48px] w-full items-center justify-between gap-3 rounded-2xl bg-transparent text-left text-[13.5px] font-extrabold text-ink transition disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
    >
      <span>{label}</span>
      <span
        aria-hidden="true"
        className={cx(
          'min-w-14 rounded-full px-2.5 py-[7px] text-center text-xs leading-none font-extrabold',
          checked ? 'bg-brand text-white' : 'bg-disabled text-muted',
        )}
      >
        {checked ? 'On' : 'Off'}
      </span>
    </button>
  );
}

/* 6. Text field with normal and error states */
export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'className'> {
  readonly id: string;
  readonly label: string;
  readonly error?: string | null;
  readonly hint?: string;
  readonly className?: string;
  readonly inputClassName?: string;
}

export function TextField({
  id,
  label,
  error,
  hint,
  className = '',
  inputClassName = '',
  ...props
}: TextFieldProps) {
  const messageId = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className={cx('space-y-1.5', className)}>
      <label
        htmlFor={id}
        className={cx('block text-xs font-extrabold', error ? 'text-error' : 'text-ink')}
      >
        {label}
      </label>
      <input
        {...props}
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={messageId}
        className={cx(
          'h-[46px] w-full rounded-xl border-[1.5px] bg-white px-3 text-sm font-medium text-ink outline-none placeholder:text-muted/70 focus:border-brand',
          error ? 'border-error' : 'border-line focus:border-brand',
          inputClassName,
        )}
      />
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-bold text-error">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs font-medium text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export interface FieldProps {
  readonly label: string;
  readonly error?: string | null;
  readonly children: ReactNode;
  readonly className?: string;
}

export function Field({ label, error, children, className = '' }: FieldProps) {
  return (
    <div className={cx('space-y-1.5', className)}>
      <span className={cx('block text-xs font-extrabold', error ? 'text-error' : 'text-ink')}>
        {label}
      </span>
      {children}
      {error ? (
        <p role="alert" className="text-xs font-bold text-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/* 7. Bottom sheet (28px top radius) */
export interface SheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title?: string;
  readonly children: ReactNode;
  readonly className?: string;
}

export function Sheet({ open, onClose, title, children, className = '' }: SheetProps) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title ?? 'Bottom sheet'}
        className={cx(
          'w-full max-w-md rounded-t-[28px] bg-white p-5 shadow-xl sm:rounded-[28px]',
          className,
        )}
        onClick={(event) => event.stopPropagation()}
      >
        {title ? (
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-base font-extrabold text-ink">{title}</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close sheet"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-tint text-brand"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}
        {children}
      </div>
    </div>
  );
}

/* 8. Header (customer brand bar, admin/staff workspace bar, screen bar) */
export interface HeaderProps {
  readonly kind?: 'customer' | 'admin' | 'staff' | 'screen';
  readonly title: string;
  readonly subtitle?: ReactNode;
  readonly statusBadge?: string;
  readonly onBack?: () => void;
  readonly rightAction?: ReactNode;
  readonly children?: ReactNode;
}

export function Header({
  kind = 'customer',
  title,
  subtitle,
  statusBadge,
  onBack,
  rightAction,
  children,
}: HeaderProps) {
  if (kind === 'screen') {
    return (
      <header className="flex items-center gap-3 border-b border-line bg-white px-4 py-3 md:rounded-2xl md:border md:px-5 md:py-3.5 md:shadow-2xs">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-tint text-brand transition hover:bg-brand/15"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : null}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[17px] leading-6 font-extrabold text-ink md:text-xl">{title}</h1>
          {subtitle ? (
            <p className="truncate text-[11px] font-medium text-muted md:text-xs">{subtitle}</p>
          ) : null}
        </div>
        {rightAction}
      </header>
    );
  }

  if (kind === 'customer') {
    return (
      <header className="rounded-b-[26px] bg-gradient-to-b from-[#EFE6FD] via-[#F5F0FE] to-bg px-4 py-3.5 text-ink md:rounded-[26px] md:px-7 md:py-6">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="truncate text-[21px] leading-7 font-extrabold tracking-tight text-brand md:text-2xl">
              {title}
            </h1>
            {subtitle ? (
              <div className="mt-0.5 text-xs font-semibold text-muted md:text-sm">{subtitle}</div>
            ) : null}
          </div>
          {rightAction}
        </div>
        {children}
      </header>
    );
  }

  return (
    <header className="flex items-center justify-between gap-3 bg-ink px-4 py-3.5 text-white">
      <div className="min-w-0">
        {kind === 'staff' && statusBadge ? (
          <span className="mb-1 inline-block rounded-full bg-gold px-2.5 py-0.5 text-[10px] font-extrabold text-ink">
            {statusBadge}
          </span>
        ) : null}
        <h1 className="truncate text-base font-extrabold">{title}</h1>
        {subtitle ? (
          <p className="truncate text-xs font-medium text-white/80">{subtitle}</p>
        ) : null}
      </div>
      {rightAction}
    </header>
  );
}

/* 9. Bottom navigation (pill style matches prototype; icons variant for app shell) */
export interface BottomNavItem {
  readonly key: string;
  readonly label: string;
  readonly icon?: ReactNode;
  readonly active: boolean;
  readonly badge?: string | number;
  readonly onClick: () => void;
}

export type PillNavItem = BottomNavItem;

export interface BottomNavProps {
  readonly items: ReadonlyArray<BottomNavItem>;
  readonly ariaLabel?: string;
  readonly layout?: 'pill' | 'icons';
  readonly className?: string;
}

export function BottomNav({
  items,
  ariaLabel = 'Primary navigation',
  layout = 'pill',
  className = '',
}: BottomNavProps) {
  if (layout === 'icons') {
    return (
      <nav
        aria-label={ariaLabel}
        className={cx(
          'mx-auto grid h-[68px] max-w-4xl grid-flow-col auto-cols-fr items-center rounded-t-[24px] border-t border-line bg-white px-2 shadow-[0_-8px_24px_rgba(75,31,168,0.08)] md:max-w-6xl lg:max-w-7xl',
          className,
        )}
      >
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={item.onClick}
            aria-current={item.active ? 'page' : undefined}
            className={cx(
              'relative flex h-full flex-col items-center justify-center gap-1 text-[12px] leading-none font-bold transition-colors',
              item.active ? 'text-brand' : 'text-ink/80 hover:text-ink',
            )}
          >
            <span className="relative flex h-7 w-11 items-center justify-center">
              {item.icon}
              {item.badge ? (
                <span className="absolute -top-1 right-0 z-10 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#E5484D] px-1 text-[10px] leading-none font-bold text-white shadow-xs">
                  {item.badge}
                </span>
              ) : null}
            </span>
            <span className="truncate text-center">{item.label}</span>
            {item.active ? (
              <span
                aria-hidden="true"
                className="absolute bottom-1.5 h-[3px] w-12 rounded-full bg-brand"
              />
            ) : null}
          </button>
        ))}
      </nav>
    );
  }

  return (
    <nav
      aria-label={ariaLabel}
      className={cx(
        'flex gap-1 border-t border-line bg-white px-2.5 pt-1.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]',
        className,
      )}
    >
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          onClick={item.onClick}
          aria-current={item.active ? 'page' : undefined}
          className={cx(
            'relative flex h-[46px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[14px] px-2 text-[12.5px] font-extrabold transition-colors',
            item.active ? 'bg-tint text-brand' : 'text-muted hover:bg-bg hover:text-ink',
          )}
        >
          {item.badge ? (
            <span className="absolute -top-2 left-1/2 z-10 -translate-x-1/2 rounded-full bg-cta px-2 py-0.5 text-[9px] font-bold whitespace-nowrap text-white shadow-xs">
              {item.badge}
            </span>
          ) : null}
          {item.icon ? (
            <span className="flex h-6 w-6 shrink-0 items-center justify-center">{item.icon}</span>
          ) : null}
          <span className="truncate">{item.label}</span>
        </button>
      ))}
    </nav>
  );
}

export function PillNav({ items }: { readonly items: ReadonlyArray<PillNavItem> }) {
  return <BottomNav layout="icons" items={items} />;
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

/* 10. State screen */
export interface StateScreenProps {
  readonly badge: ReactNode;
  readonly title: string;
  readonly message: string;
  readonly primaryAction?: ReactNode;
  readonly secondaryAction?: ReactNode;
}

export function StateScreen({
  badge,
  title,
  message,
  primaryAction,
  secondaryAction,
}: StateScreenProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[20px] border border-line bg-white px-6 py-10 text-center">
      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-tint text-brand">
        {badge}
      </div>
      <h2 className="text-lg font-extrabold text-ink">{title}</h2>
      <p className="mt-1.5 max-w-xs text-xs font-medium text-muted">{message}</p>
      {primaryAction || secondaryAction ? (
        <div className="mt-5 flex w-full max-w-xs flex-col gap-2">
          {primaryAction}
          {secondaryAction}
        </div>
      ) : null}
    </div>
  );
}

/* 11. MapBox and ProductArt */
export function MapBox({
  children,
  className = '',
}: {
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <div className={cx('overflow-hidden rounded-[20px] border border-line bg-tint', className)}>
      {children}
    </div>
  );
}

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
        className={cx('rounded-2xl border border-line bg-tint object-cover', className)}
      />
    );
  }
  return (
    <div
      aria-label={alt}
      className={cx(
        'flex items-center justify-center rounded-2xl border border-line bg-tint text-xs font-extrabold text-brand',
        className,
      )}
    >
      {alt.slice(0, 2).toUpperCase()}
    </div>
  );
}
