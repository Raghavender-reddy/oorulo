import { ArrowLeft, ChevronDown, Minus, Plus, Search, ShoppingBag } from 'lucide-react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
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
import { resolveProductImageUrl } from '@/shared/lib/productImages';

export function CustomerScreen({ children }: { readonly children: ReactNode }) {
  return (
    <div className="-mx-4 -mt-5 min-h-[calc(100dvh-5rem)] bg-bg pb-28 text-ink sm:mx-0 sm:mt-0 sm:rounded-3xl sm:border sm:border-line">
      <div className="mx-auto w-full max-w-[430px]">{children}</div>
    </div>
  );
}

export interface StoreHeaderProps {
  readonly town: Town;
  readonly onLocationClick?: () => void;
  readonly onSearch: () => void;
  readonly searchPlaceholder?: string;
  readonly hoursLabel?: string;
}

export function StoreHeader({
  town,
  onLocationClick,
  onSearch,
  searchPlaceholder = 'Search “rice”, “milk”, “biryani”',
  hoursLabel = '7am–7pm',
}: StoreHeaderProps) {
  return (
    <header className="rounded-b-[26px] bg-brand px-4 pt-3.5 pb-4 text-white">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[21px] leading-7 font-extrabold tracking-tight">Mana Oori</p>
          <button
            type="button"
            onClick={onLocationClick}
            className="mt-0.5 inline-flex max-w-full items-center gap-1 text-left text-xs font-semibold text-white/90"
          >
            <span className="truncate">Home, {town.name}</span>
            <ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
          </button>
        </div>
        <span className="shrink-0 rounded-full bg-gold px-3 py-2 text-xs font-extrabold text-ink">
          {hoursLabel}
        </span>
      </div>

      <button
        type="button"
        onClick={onSearch}
        className="mt-3 flex h-12 w-full items-center gap-2 rounded-[14px] bg-white px-4 text-left text-sm font-medium text-muted"
      >
        <Search className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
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
  const navigate = useNavigate();
  return (
    <header className="flex items-center gap-3 border-b border-line bg-white px-4 py-3">
      <button
        type="button"
        onClick={onBack ?? (() => navigate(-1))}
        aria-label="Back"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-tint text-brand"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      </button>
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-[17px] leading-6 font-extrabold text-ink">{title}</h1>
        {subtitle ? <p className="truncate text-[11px] text-muted">{subtitle}</p> : null}
      </div>
      {right}
    </header>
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
  };
}

export function AddControl({
  item,
  onConflict,
  compact = false,
}: {
  readonly item: NearbyListing;
  readonly onConflict?: (existingShopName: string) => void;
  readonly compact?: boolean;
}) {
  const items = useCartStore((state) => state.items);
  const cartShop = useCartStore((state) => state.shop);
  const addItem = useCartStore((state) => state.addItem);
  const updateQty = useCartStore((state) => state.updateQty);

  const shop = toCartShop(item);
  const current = cartShop?.id === shop.id ? items.find((row) => row.listingId === item.id) : undefined;
  const outOfStock = item.listing_type === 'PRODUCT' && item.stock_qty <= 0;
  const atLimit = current ? current.qty >= item.stock_qty : false;

  if (current) {
    return (
      <div className="inline-flex h-9 items-center overflow-hidden rounded-[10px] bg-brand text-white">
        <button
          type="button"
          onClick={() => updateQty(item.id, current.qty - 1)}
          aria-label={`Decrease ${item.title}`}
          className="flex h-9 w-8 items-center justify-center"
        >
          <Minus className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <span className="min-w-6 text-center text-xs font-extrabold tabular-nums">{current.qty}</span>
        <button
          type="button"
          disabled={atLimit}
          onClick={() => {
            const res = addItem(shop, toCartItem(item), 1);
            if (res.status === 'shop_conflict' && onConflict) onConflict(res.existingShopName);
          }}
          aria-label={`Increase ${item.title}`}
          className="flex h-9 w-8 items-center justify-center disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      disabled={outOfStock}
      onClick={() => {
        const res = addItem(shop, toCartItem(item), 1);
        if (res.status === 'shop_conflict' && onConflict) onConflict(res.existingShopName);
      }}
      className={`inline-flex items-center justify-center rounded-[10px] border border-brand/30 bg-white font-extrabold text-brand disabled:border-line disabled:bg-disabled disabled:text-muted ${
        compact ? 'h-8 px-2.5 text-[11px]' : 'h-9 px-3 text-xs'
      }`}
    >
      {outOfStock ? 'OUT' : 'ADD'}
    </button>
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
  return (
    <article className="flex items-center gap-3 border-b border-line py-3 last:border-b-0">
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
      >
        <img
          src={resolveProductImageUrl(item.title, item.category, item.image_url)}
          alt=""
          loading="lazy"
          className="h-16 w-16 shrink-0 rounded-xl border border-line bg-white object-cover"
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
            ) : null}
          </div>
        </div>
      </button>
      <AddControl item={item} onConflict={onConflict} compact />
    </article>
  );
}

export function CartSummaryBar() {
  const shop = useCartStore((state) => state.shop);
  const items = useCartStore((state) => state.items);
  const navigate = useNavigate();
  const totals = computeCartTotals(items, shop);

  if (!shop || items.length === 0) {
    return null;
  }

  return (
    <div className="sticky bottom-2 z-30 px-4 pt-3">
      <button
        type="button"
        onClick={() => navigate('/cart')}
        className="flex h-12 w-full items-center justify-between rounded-2xl bg-brand px-4 text-white shadow-lg"
      >
        <span className="flex items-center gap-2 text-[12px] font-extrabold">
          <ShoppingBag className="h-4 w-4" aria-hidden="true" />
          {totals.itemCount} {totals.itemCount === 1 ? 'item' : 'items'} ·{' '}
          {formatPaiseToInr(totals.subtotalPaise)}
        </span>
        <span className="rounded-xl bg-gold px-3 py-2 text-[12px] font-extrabold text-ink">
          View cart →
        </span>
      </button>
    </div>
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
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`flex h-[52px] w-full items-center justify-center rounded-2xl bg-brand px-5 text-sm font-extrabold text-white disabled:cursor-not-allowed disabled:bg-disabled disabled:text-muted ${className}`}
    >
      {children}
    </button>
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
    <button
      type="button"
      onClick={onClick}
      className={`flex h-[52px] w-full items-center justify-center rounded-2xl border border-line bg-white px-5 text-sm font-extrabold text-ink ${className}`}
    >
      {children}
    </button>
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
    <div className="rounded-2xl border border-line bg-white p-6 text-center">
      <ShoppingBag className="mx-auto h-10 w-10 text-brand/40" aria-hidden="true" />
      <h2 className="mt-3 text-base font-extrabold text-ink">{title}</h2>
      <p className="mt-1 text-xs text-muted">{body}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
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
