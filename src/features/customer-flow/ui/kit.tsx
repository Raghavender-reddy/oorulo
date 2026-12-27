import { ArrowRight, ChevronDown, Clock, MapPin, Package, Plus, Search, ShoppingBag, UserRound } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import type { NearbyListing } from '@/entities/listing';
import type { Town } from '@/entities/town';
import {
  computeCartTotals,
  ShopConflictModal,
  useCartStore,
  type CartItem,
  type CartShopMeta,
  type ShopConflictPrompt,
} from '@/features/cart';
import { formatPaiseToInr } from '@/shared/lib/format';
import { useSafeBack } from '@/shared/lib/useSafeBack';
import { DEFAULT_PLATFORM_CONFIG, formatServiceHoursRange } from '@/shared/lib/platformConfig';
import { FALLBACK_PRODUCT_IMAGE, resolveProductImageUrl } from '@/shared/lib/productImages';
import { NotificationBell } from '@/features/notifications';
import { OoruloWordmark } from '@/shared/ui/OoruloWordmark';
import { useServiceHours } from '../model/useServiceHours';
import {
  Button,
  Header,
  StateScreen,
  Stepper,
} from '@/shared/ui/manaOoriKit';

export function CustomerScreen({ children }: { readonly children: ReactNode }) {
  return (
    <div className="-mx-4 -mt-5 min-h-[calc(100dvh-5rem)] bg-bg pb-28 text-ink sm:mx-0 sm:mt-0 sm:rounded-3xl sm:border sm:border-line md:min-h-0 md:rounded-none md:border-0 md:bg-transparent md:pb-8">
      <div className="mx-auto w-full max-w-[560px] md:max-w-none">{children}</div>
    </div>
  );
}

export interface StoreHeaderProps {
  readonly town: Town;
  readonly onLocationClick?: () => void;
  readonly onSearch: () => void;
  readonly searchPlaceholder?: string;
  readonly hoursLabel?: string;
  /** Shown instead of "Home, <town>" when the customer picked a place on the map. */
  readonly placeLabel?: string | null;
}

/** Guests see Sign in; signed-in people (customers, riders, restaurants, admins) open their account. */
function AccountButton() {
  const { user, openAuthModal } = useAuth();
  const navigate = useNavigate();
  return (
    <button
      type="button"
      onClick={() => (user ? navigate('/profile') : openAuthModal('signin'))}
      aria-label={user ? 'My account' : 'Sign in'}
      className="flex h-9 shrink-0 items-center gap-1 rounded-full bg-brand px-3 text-xs font-extrabold text-white"
    >
      <UserRound className="h-4 w-4" aria-hidden="true" />
      {user ? null : 'Sign in'}
    </button>
  );
}

export function StoreHeader({
  town,
  onLocationClick,
  onSearch,
  searchPlaceholder = 'Search “rice”, “milk”, “biryani”',
  hoursLabel = formatServiceHoursRange(
    DEFAULT_PLATFORM_CONFIG.serviceStartIst,
    DEFAULT_PLATFORM_CONFIG.serviceEndIst,
  ),
  placeLabel = null,
}: StoreHeaderProps) {
  const { user } = useAuth();
  return (
    <header className="bg-gradient-to-b from-[#EFE6FD] via-[#F5F0FE] to-bg px-4 pt-4 pb-3 md:rounded-[26px] md:px-7 md:py-6">
      <div className="flex items-start justify-between gap-3">
        <h1 className="shrink-0">
          <OoruloWordmark />
        </h1>
        <span className="flex shrink-0 items-center gap-2">
          <span className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#D9C9F7] bg-[#EEE5FD] px-3 text-[12px] font-extrabold text-brand">
            <Clock className="h-4 w-4" aria-hidden="true" />
            {hoursLabel}
          </span>
          <span className="md:hidden">{user ? <NotificationBell /> : <AccountButton />}</span>
        </span>
      </div>

      <button
        type="button"
        onClick={onLocationClick}
        className="mt-3 flex max-w-full items-start gap-2 text-left"
      >
        <MapPin className="mt-0.5 h-6 w-6 shrink-0 text-brand" strokeWidth={2.4} aria-hidden="true" />
        <span className="min-w-0">
          <span className="flex items-center gap-1 text-[15px] leading-5 font-bold text-ink">
            Mana Oori
            <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
          </span>
          <span className="block truncate text-[12px] text-muted">
            {placeLabel ? `Delivering to ${placeLabel}` : `Delivering in ${town.name}`}
          </span>
        </span>
      </button>

      <button
        type="button"
        onClick={onSearch}
        className="mt-3 flex h-12 w-full items-center gap-3 rounded-full border border-line bg-white px-4 text-left text-[14px] font-medium text-muted shadow-[0_4px_16px_rgba(75,31,168,0.08)] transition hover:border-brand/40 md:max-w-2xl"
      >
        <Search className="h-5 w-5 shrink-0 text-brand" aria-hidden="true" />
        <span className="truncate">{searchPlaceholder}</span>
      </button>
    </header>
  );
}

export function ScreenHeader({
  title,
  subtitle,
  right,
  onBack,
}: {
  readonly title: string;
  readonly subtitle?: string;
  readonly right?: ReactNode;
  readonly onBack?: () => void;
}) {
  const goBack = useSafeBack('/home');
  return (
    <Header
      kind="screen"
      title={title}
      subtitle={subtitle}
      onBack={onBack ?? goBack}
      rightAction={right}
    />
  );
}

export function SectionTitle({
  children,
  action,
}: {
  readonly children: ReactNode;
  readonly action?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-[15px] font-extrabold tracking-tight text-ink">{children}</h2>
      {action}
    </div>
  );
}

export function Money({ paise, className = '' }: { readonly paise: number; readonly className?: string }) {
  return <span className={className}>{formatPaiseToInr(paise)}</span>;
}

export function toCartShop(item: NearbyListing): CartShopMeta {
  return {
    id: item.shop_id,
    townId: item.town_id,
    name: item.shop_name,
    slug: item.shop_slug,
    minOrderPaise: item.shop_min_order_paise,
    deliveryFeePaise: item.shop_delivery_fee_paise,
    freeDeliveryAbovePaise: 0,
    phoneWhatsapp: item.shop_phone_whatsapp,
    upiId: item.shop_upi_id,
  };
}

export function toCartItem(item: NearbyListing): Omit<CartItem, 'qty'> {
  return {
    listingId: item.id,
    title: item.title,
    listingType: item.listing_type,
    pricePaise: item.price_paise,
    unitLabel: item.unit_label,
    stockQty: item.stock_qty,
    imageUrl: resolveProductImageUrl(item.title, item.category, item.image_url),
    // A dish from a partner restaurant is its own delivery leg, tagged with that restaurant.
    ...(item.shop_is_hub === false
      ? { serviceSlug: 'food', shopId: item.shop_id, shopName: item.shop_name }
      : {}),
  };
}

export function AddControl({
  item,
  onConflict,
  compact = false,
  variant = 'default',
  disabled = false,
  disabledLabel,
  tone = 'brand',
}: {
  readonly item: NearbyListing;
  readonly onConflict?: (existingShopName: string) => void;
  readonly compact?: boolean;
  readonly variant?: 'default' | 'home';
  /** For example a closed restaurant; the button shows `disabledLabel`. */
  readonly disabled?: boolean;
  readonly disabledLabel?: string;
  /** Food dishes use the food purple; grocery never does. */
  readonly tone?: 'brand' | 'food';
}) {
  const items = useCartStore((state) => state.items);
  const cartShop = useCartStore((state) => state.shop);
  const addItem = useCartStore((state) => state.addItem);
  const updateQty = useCartStore((state) => state.updateQty);

  const shop = toCartShop(item);
  const current = cartShop ? items.find((row) => row.listingId === item.id) : undefined;
  const closed = !useServiceHours().open || disabled;
  const outOfStock = item.listing_type === 'PRODUCT' && item.stock_qty <= 0;
  const atLimit = current ? current.qty >= item.stock_qty : false;

  if (current) {
    return (
      <Stepper
        size="sm"
        className={variant === 'home' ? 'rounded-full' : undefined}
        value={current.qty}
        onDecrement={() => updateQty(item.id, current.qty - 1)}
        onIncrement={() => {
          const res = addItem(shop, toCartItem(item), 1);
          if (res.status === 'shop_conflict' && onConflict) onConflict(res.existingShopName);
        }}
        disableIncrement={atLimit}
        decreaseLabel={`Decrease ${item.title}`}
        increaseLabel={`Increase ${item.title}`}
      />
    );
  }

  return (
    <button
      type="button"
      disabled={outOfStock || closed}
      aria-label={variant === 'home' ? `Add ${item.title}` : undefined}
      title={closed ? 'The store is closed now' : undefined}
      onClick={() => {
        const res = addItem(shop, toCartItem(item), 1);
        if (res.status === 'shop_conflict' && onConflict) onConflict(res.existingShopName);
      }}
      className={
        variant === 'home'
          ? 'inline-flex h-7 min-w-[58px] items-center justify-center gap-0.5 rounded-full bg-brand px-2.5 text-center text-[11.5px] leading-tight font-extrabold text-white disabled:bg-disabled disabled:px-2 disabled:text-[11px] disabled:text-muted'
          : `inline-flex items-center justify-center rounded-xl border bg-white font-extrabold disabled:border-line disabled:bg-disabled disabled:text-muted ${
              tone === 'food' ? 'border-food text-food' : 'border-brand text-brand'
            } ${
              compact ? 'h-8 px-2.5 text-[11px]' : 'h-9 px-3 text-xs'
            }`
      }
    >
      {outOfStock || closed ? null : variant === 'home' ? (
        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
      ) : null}
      {outOfStock ? 'Out of stock' : closed ? (disabledLabel ?? 'CLOSED') : 'ADD'}
    </button>
  );
}

/** Product photo; items without their own photo get a neutral placeholder, never a wrong picture. */
export function ProductPhoto({
  item,
  className = '',
}: {
  readonly item: NearbyListing;
  readonly className?: string;
}) {
  const src = resolveProductImageUrl(item.title, item.category, item.image_url);
  if (src === FALLBACK_PRODUCT_IMAGE) {
    return (
      <span className={`flex items-center justify-center bg-tint text-brand/50 ${className}`}>
        <Package className="h-1/3 w-1/3" aria-hidden="true" />
      </span>
    );
  }
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      className={`object-contain p-1.5 mix-blend-multiply ${className}`}
    />
  );
}

export function ProductRow({
  item,
  onOpen,
  onConflict,
}: {
  readonly item: NearbyListing;
  readonly onOpen?: () => void;
  readonly onConflict?: (existingShopName: string) => void;
}) {
  const outOfStock = item.listing_type === 'PRODUCT' && item.stock_qty <= 0;
  const lowStock = item.listing_type === 'PRODUCT' && item.stock_qty > 0 && item.stock_qty <= 5;
  return (
    <article className="flex items-center gap-3 border-b border-line py-3 last:border-b-0 md:rounded-2xl md:border md:border-line md:bg-white md:p-3.5 md:last:border-b md:transition md:hover:shadow-sm">
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
      >
        <ProductPhoto
          item={item}
          className="h-16 w-16 shrink-0 rounded-xl border border-line bg-white"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-extrabold text-ink">{item.title}</p>
          <p className="text-[11px] text-muted">{item.unit_label}</p>
          <div className="mt-1 flex flex-wrap items-baseline gap-1.5">
            <span className="text-sm font-extrabold text-ink">{formatPaiseToInr(item.price_paise)}</span>
            {item.mrp_paise && item.mrp_paise > item.price_paise ? (
              <span className="text-[11px] text-muted line-through">
                {formatPaiseToInr(item.mrp_paise)}
              </span>
            ) : null}
            {outOfStock ? (
              <span className="rounded bg-error-bg px-1.5 py-0.5 text-[9px] font-extrabold text-error">
                OUT OF STOCK
              </span>
            ) : lowStock ? (
              <span className="rounded bg-warn-bg px-1.5 py-0.5 text-[9px] font-extrabold text-warn-ink">
                ONLY {item.stock_qty} LEFT
              </span>
            ) : null}
          </div>
        </div>
      </button>
      <AddControl item={item} onConflict={onConflict} compact />
    </article>
  );
}

/** Product card for the two-column grid beside the category rail. */
export function ProductTile({
  item,
  onOpen,
  onConflict,
}: {
  readonly item: NearbyListing;
  readonly onOpen?: () => void;
  readonly onConflict?: (existingShopName: string) => void;
}) {
  const outOfStock = item.listing_type === 'PRODUCT' && item.stock_qty <= 0;
  const lowStock = item.listing_type === 'PRODUCT' && item.stock_qty > 0 && item.stock_qty <= 5;
  const mrp = item.mrp_paise ?? 0;
  const hasDiscount = mrp > item.price_paise;
  const off = hasDiscount ? Math.round(((mrp - item.price_paise) / mrp) * 100) : 0;
  return (
    <article className="flex min-w-0 flex-col">
      <button type="button" onClick={onOpen} className="relative block text-left">
        <ProductPhoto
          item={item}
          className={`aspect-[5/4] w-full rounded-2xl border border-line bg-white ${
            outOfStock ? 'opacity-50' : ''
          }`}
        />
        {off > 0 ? (
          <span className="absolute top-1.5 left-1.5 rounded-md bg-brand px-1.5 py-0.5 text-[9px] font-extrabold text-white">
            {off}% OFF
          </span>
        ) : null}
      </button>
      <div className="relative -mt-4 flex justify-end pr-1.5">
        <AddControl item={item} onConflict={onConflict} compact />
      </div>
      <button type="button" onClick={onOpen} className="mt-1 min-w-0 text-left">
        <p className="m-0 flex flex-wrap items-baseline gap-1.5">
          <span className="text-[13px] font-extrabold text-ink">{formatPaiseToInr(item.price_paise)}</span>
          {hasDiscount ? (
            <span className="text-[11px] text-muted line-through">{formatPaiseToInr(mrp)}</span>
          ) : null}
        </p>
        <p className="m-0 mt-0.5 line-clamp-2 text-[12px] leading-4 font-bold text-ink">{item.title}</p>
        <p className="m-0 text-[11px] text-muted">{item.unit_label}</p>
        {outOfStock ? (
          <span className="mt-1 inline-block rounded bg-error-bg px-1.5 py-0.5 text-[9px] font-extrabold text-error">
            OUT OF STOCK
          </span>
        ) : lowStock ? (
          <span className="mt-1 inline-block rounded bg-warn-bg px-1.5 py-0.5 text-[9px] font-extrabold text-warn-ink">
            ONLY {item.stock_qty} LEFT
          </span>
        ) : null}
      </button>
    </article>
  );
}

export function CartSummaryBar() {
  const shop = useCartStore((state) => state.shop);
  const items = useCartStore((state) => state.items);
  const totals = computeCartTotals(items, shop);

  if (!shop || items.length === 0) {
    return null;
  }

  return (
    <>
      {/* Keeps the last rows of the page visible above the fixed bar. */}
      <div aria-hidden="true" className="h-20 md:hidden" />
      <div className="fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 mx-auto w-full max-w-[560px] px-3 pb-2 md:inset-x-auto md:right-6 md:bottom-6 md:mx-0 md:w-auto md:min-w-[300px] md:max-w-sm md:px-0 md:pb-0">
        <Link
          to="/cart"
          className="flex h-12 w-full items-center justify-between gap-4 rounded-full bg-cta px-5 text-[14px] font-extrabold text-white shadow-[0_8px_24px_rgba(75,31,168,0.35)] transition hover:opacity-95 md:px-6"
        >
          <span className="flex items-center gap-3">
            <ShoppingBag className="h-5 w-5" aria-hidden="true" />
            {totals.itemCount} {totals.itemCount === 1 ? 'item' : 'items'} added
          </span>
          <span className="flex items-center gap-1.5">
            View cart
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </span>
        </Link>
      </div>
    </>
  );
}

export function PrimaryButton({
  children,
  onClick,
  disabled = false,
  type = 'button',
  className = '',
}: {
  readonly children: ReactNode;
  readonly onClick?: () => void;
  readonly disabled?: boolean;
  readonly type?: 'button' | 'submit';
  readonly className?: string;
}) {
  return (
    <Button
      type={type}
      variant="primary"
      fullWidth
      disabled={disabled}
      onClick={onClick}
      className={className}
    >
      {children}
    </Button>
  );
}

export function SecondaryButton({
  children,
  onClick,
  className = '',
}: {
  readonly children: ReactNode;
  readonly onClick?: () => void;
  readonly className?: string;
}) {
  return (
    <Button type="button" variant="secondary" fullWidth onClick={onClick} className={className}>
      {children}
    </Button>
  );
}

export function InfoStrip({ children }: { readonly children: ReactNode }) {
  return (
    <div className="rounded-[14px] bg-gold px-3 py-2.5 text-center text-[12px] font-extrabold text-ink">
      {children}
    </div>
  );
}

export function EmptyState({
  title,
  body,
  action,
}: {
  readonly title: string;
  readonly body: string;
  readonly action?: ReactNode;
}) {
  return (
    <StateScreen
      badge={<ShoppingBag className="h-7 w-7" aria-hidden="true" />}
      title={title}
      message={body}
      primaryAction={action}
    />
  );
}

export function buildConflictPrompt(
  item: NearbyListing,
  existingShopName: string,
): ShopConflictPrompt {
  return {
    existingShopName,
    pendingShop: toCartShop(item),
    pendingItem: toCartItem(item),
  };
}

export function CartConflictGate({
  prompt,
  onClose,
}: {
  readonly prompt: ShopConflictPrompt | null;
  readonly onClose: () => void;
}) {
  const replaceCartWithItem = useCartStore((state) => state.replaceCartWithItem);
  return (
    <ShopConflictModal
      prompt={prompt}
      onCancel={onClose}
      onReplace={(next) => {
        replaceCartWithItem(next.pendingShop, next.pendingItem);
        onClose();
      }}
    />
  );
}
