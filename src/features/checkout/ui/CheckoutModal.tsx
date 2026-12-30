import {
  ArrowLeft,
  ArrowRight,
  BellOff,
  BellRing,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  DoorOpen,
  Hand,
  Loader2,
  Lock,
  MessageCircle,
  Phone,
  ShieldCheck,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { BuyerAddress, Order, PaymentMethod } from '@/entities/order';
import { useAuth } from '@/features/auth';
import { computeBill, itemsOfKind, useCartStore } from '@/features/cart';
import { useLiveOffers } from '@/features/offers';
import {
  isValidAddress,
  isValidDropPoint,
  isValidPhone,
  normalizePhone,
} from '@/features/checkout/model/checkoutRules';
import { useTownContext } from '@/features/town-discovery';
import {
  analyticsTracker,
  notificationProvider,
  orderRepository,
  paymentGateway,
} from '@/shared/config/container';
import { NetworkError, ok } from '@/shared/lib/result';
import { formatPaiseToInr } from '@/shared/lib/format';
import {
  DEFAULT_PLATFORM_CONFIG,
  fetchPlatformConfig,
  isWithinServiceHoursIst,
  type PlatformConfig,
} from '@/shared/lib/platformConfig';
import { getFreshDeviceFix } from '@/shared/lib/deviceLocation';
import { isSupabaseConfigured } from '@/shared/lib/supabase';

function availableServiceSlots(now: Date = new Date()): string[] {
  const istParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const rawHour = Number(istParts.find((p) => p.type === 'hour')?.value ?? '0');
  const hour = Number.isFinite(rawHour) ? rawHour % 24 : 0;
  const slots: string[] = [];
  if (hour < 11) slots.push('Today, 9:00 AM – 12:00 PM');
  if (hour < 15) slots.push('Today, 12:00 PM – 4:00 PM');
  if (hour < 19) slots.push('Today, 4:00 PM – 8:00 PM');
  slots.push('Tomorrow, 9:00 AM – 12:00 PM');
  slots.push('Tomorrow, 12:00 PM – 4:00 PM');
  return slots;
}

const DELIVERY_INSTRUCTIONS = [
  { id: 'leave-at-door', label: 'Leave at door', icon: DoorOpen },
  { id: 'dont-ring-bell', label: "Don't ring bell", icon: BellOff },
  { id: 'call-on-arrival', label: 'Call on arrival', icon: Phone },
  { id: 'hand-to-security', label: 'Hand to security', icon: Hand },
] as const;

export interface CheckoutModalProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly onOrderPlaced?: (order: Order) => void;
}

export function CheckoutModal({
  isOpen,
  onClose,
  onOrderPlaced,
}: CheckoutModalProps) {
  const navigate = useNavigate();
  const { user, profile, capabilities, openAuthModal } = useAuth();
  const { activeTown } = useTownContext();
  const {
    shop: storeShop,
    items: allItems,
    checkoutKind,
    couponCode: storeCouponCode,
    couponDiscountPaise: storeCouponDiscountPaise,
    clearKind,
    setDrawerOpen,
  } = useCartStore();
  // One order at a time: only the cart being checked out (grocery, or one restaurant's food).
  const items = itemsOfKind(allItems, checkoutKind);
  const shop = storeShop
    ? checkoutKind === 'food' && items[0]
      ? { ...storeShop, id: items[0].shopId ?? storeShop.id, name: items[0].shopName ?? storeShop.name }
      : storeShop
    : null;
  const clearCart = () => clearKind(checkoutKind);
  const [platformConfig, setPlatformConfig] = useState<PlatformConfig>(DEFAULT_PLATFORM_CONFIG);
  const liveOffers = useLiveOffers(shop?.townId);
  const serviceSlots = useMemo(() => availableServiceSlots(), [isOpen]);
  const totals = computeBill({
    items,
    shop,
    platformConfig,
    couponDiscountPaise: storeCouponDiscountPaise,
    liveOffers,
  });

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('UPI_INTENT');
  const [deliveryMode, setDeliveryMode] = useState<'express' | 'schedule'>('express');
  const [instruction, setInstruction] = useState<string>('leave-at-door');
  // Addresses live on their own screen; checkout only picks one of the saved ones.
  const [savedAddresses, setSavedAddresses] = useState<BuyerAddress[]>([]);
  const [addressesLoaded, setAddressesLoaded] = useState(false);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [serviceSlot, setServiceSlot] = useState(serviceSlots[0] ?? 'Tomorrow, 9:00 AM – 12:00 PM');
  const [showDetailedBill, setShowDetailedBill] = useState(false);
  const [isSubmitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // Why the last attempt did not place an order: the server refused it, the shop is closed,
  // or the network dropped and we could not tell whether the order exists.
  const [placeIssue, setPlaceIssue] = useState<'refused' | 'closed' | 'unsure' | null>(null);
  // One key per checkout attempt: a double tap or a retry after a network drop can never
  // create a second order, because the server returns the order that already has this key.
  const idempotencyKey = useRef<string | null>(null);
  const [placedOrder, setPlacedOrder] = useState<Order | null>(null);
  const [pushPromptMsg, setPushPromptMsg] = useState<string | null>(null);
  const [codEnabled, setCodEnabled] = useState(true);
  const [upiEnabled, setUpiEnabled] = useState(true);

  useEffect(() => {
    if (!isOpen || !isSupabaseConfigured()) {
      return;
    }
    let active = true;
    void (async () => {
      const cfg = await fetchPlatformConfig();
      if (!active) return;
      setPlatformConfig(cfg);
      setCodEnabled(cfg.codEnabled);
      setUpiEnabled(cfg.upiEnabled);
    })();
    return () => {
      active = false;
    };
  }, [isOpen]);

  useEffect(() => {
    if (paymentMethod === 'COD' && !codEnabled && upiEnabled) {
      setPaymentMethod('UPI_INTENT');
    } else if (paymentMethod !== 'COD' && !upiEnabled && codEnabled) {
      setPaymentMethod('COD');
    }
  }, [codEnabled, upiEnabled, paymentMethod]);

  useEffect(() => {
    if (!isOpen || !user?.id) {
      return;
    }

    let active = true;
    void orderRepository.listSavedAddresses(user.id).then((res) => {
      if (!active) {
        return;
      }
      setAddressesLoaded(true);
      if (!res.ok) {
        return;
      }
      setSavedAddresses(res.value);
      // The list is sorted default first, so the first row is the default address.
      setSelectedAddressId((current) => current ?? res.value[0]?.id ?? null);
    });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, user?.id]);

  const selectedAddress = useMemo(
    () => savedAddresses.find((addr) => addr.id === selectedAddressId) ?? null,
    [savedAddresses, selectedAddressId],
  );
  if (!isOpen) {
    return null;
  }

  const resetAndClose = () => {
    setErrorMsg(null);
    setPlacedOrder(null);
    onClose();
  };

  const couponDiscountPaise = totals.couponDiscountPaise;
  const offerDiscountPaise = totals.offerDiscountPaise;
  const grandTotalPaise = totals.totalPaise;
  const codOverLimit =
    paymentMethod === 'COD' &&
    platformConfig.codMaxPaise > 0 &&
    grandTotalPaise > platformConfig.codMaxPaise;
  const noPaymentMethodEnabled = !codEnabled && !upiEnabled;
  const storeClosed =
    !isWithinServiceHoursIst(platformConfig) && !capabilities.roles.includes('SUPER_ADMIN');
  const hasTemplateItems =
    Boolean(shop?.id.startsWith('template-')) ||
    items.some((item) => item.listingId.startsWith('template-'));

  const handleCheckout = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!shop || items.length === 0) {
      return;
    }

    if (!isWithinServiceHoursIst(platformConfig) && !capabilities.roles.includes('SUPER_ADMIN')) {
      setErrorMsg(
        `Oorulo accepts orders daily between ${platformConfig.serviceStartIst} and ${platformConfig.serviceEndIst} IST.`,
      );
      return;
    }

    if (!totals.minOrderMet) {
      setErrorMsg(
        `Minimum order value is ${formatPaiseToInr(platformConfig.minOrderPaise)}. Add ${formatPaiseToInr(platformConfig.minOrderPaise - totals.subtotalPaise)} more.`,
      );
      return;
    }

    if (paymentMethod === 'COD' && !codEnabled) {
      setErrorMsg('Cash on Delivery is currently disabled. Select UPI to complete this order.');
      return;
    }
    if (paymentMethod === 'COD' && grandTotalPaise > platformConfig.codMaxPaise) {
      setErrorMsg(
        `Cash on Delivery is capped at ${formatPaiseToInr(platformConfig.codMaxPaise)}. Select UPI for larger orders.`,
      );
      return;
    }
    if (paymentMethod !== 'COD' && !upiEnabled) {
      setErrorMsg('UPI payments are currently disabled. Select Cash on Delivery.');
      return;
    }

    if (!user && !hasTemplateItems) {
      openAuthModal('signin');
      return;
    }

    if (hasTemplateItems) {
      setErrorMsg(
        'This catalogue is a preview. Browse the live Oorulo store to place an order.',
      );
      return;
    }

    setErrorMsg(null);

    // The delivery place is the saved address the customer picked. Delivery area is checked
    // on that address pin (5 km rule on the server), not on the phone's GPS.
    if (!selectedAddress) {
      setErrorMsg('Add a delivery address first.');
      return;
    }
    const forOther = Boolean(selectedAddress.receiver_name);
    const addressLine = selectedAddress.address_line;
    const landmark = selectedAddress.landmark ?? '';
    const contactName = selectedAddress.receiver_name ?? '';
    const contactPhone = normalizePhone(selectedAddress.phone);
    if (!isValidAddress(addressLine) || !isValidPhone(contactPhone)) {
      setErrorMsg('This address is incomplete. Open My addresses and add it again.');
      return;
    }
    if (!isValidDropPoint(selectedAddress.lat, selectedAddress.lng)) {
      setErrorMsg('This address has no map pin. Add it again in My addresses and pin the place.');
      return;
    }
    const drop = { lat: selectedAddress.lat as number, lng: selectedAddress.lng as number };
    // The order phone is the customer's own number; the receiver's number is sent separately.
    const resolvedPhone = forOther
      ? normalizePhone(profile?.phone ?? '') || contactPhone
      : contactPhone;
    const deliveryAddress = landmark ? `${addressLine}, ${landmark}` : addressLine;

    setSubmitting(true);
    try {
      // Request a real fresh GPS fix when ordering for yourself (never spoof accuracy).
      let deviceLat: number | null = null;
      let deviceLng: number | null = null;
      let deviceAccuracyM: number | null = null;
      if (!forOther) {
        const fix = await getFreshDeviceFix();
        if (fix.ok) {
          deviceLat = fix.value.lat;
          deviceLng = fix.value.lng;
          deviceAccuracyM = fix.value.accuracyM;
        } else {
          setErrorMsg(
            `${fix.message} Enable location permission, or add a receiver name & phone in My addresses to order for someone else.`,
          );
          return;
        }
      }

      const payloadSig = JSON.stringify({
        townId: shop.townId,
        addr: selectedAddress.id,
        pm: paymentMethod,
        coupon: storeCouponCode ?? '',
        items: items.map((i) => [i.listingId, i.qty]),
      });
      const storedKey = (() => {
        try {
          const raw = sessionStorage.getItem('oorulo-pending-order-key');
          if (raw) {
            const parsed = JSON.parse(raw) as { key?: string; sig?: string };
            if (parsed.key && parsed.sig === payloadSig) return parsed.key;
          }
        } catch {
          // ignore storage errors
        }
        return null;
      })();
      const requestKey = storedKey ?? (idempotencyKey.current ??= crypto.randomUUID());
      idempotencyKey.current = requestKey;
      try {
        sessionStorage.setItem(
          'oorulo-pending-order-key',
          JSON.stringify({ key: requestKey, sig: payloadSig }),
        );
      } catch {
        // ignore storage errors
      }

      setPlaceIssue(null);
      let res = await orderRepository.createOrderV3({
        townId: shop.townId,
        items: items.map((item) => ({
          listing_id: item.listingId,
          qty: item.qty,
          variant_id: item.variantId ?? null,
          service_slug: item.serviceSlug ?? 'grocery',
          shop_id: item.shopId ?? shop.id,
        })),
        paymentMethod,
        deliveryAddress,
        buyerPhone: resolvedPhone,
        deviceLat,
        deviceLng,
        deviceAccuracyM,
        receiverName: forOther ? contactName : undefined,
        receiverPhone: forOther ? contactPhone : undefined,
        dropLat: drop.lat,
        dropLng: drop.lng,
        addressId: selectedAddress.id,
        serviceSlot: deliveryMode === 'schedule' ? serviceSlot : undefined,
        notes: instruction || undefined,
        couponCode: storeCouponCode || undefined,
        idempotencyKey: requestKey,
      });

      if (!res.ok && res.error instanceof NetworkError) {
        // The reply never arrived. The order may still exist: look it up by its key.
        const found = await orderRepository.findOrderByIdempotencyKey(requestKey);
        if (found.ok && found.value) {
          res = ok(found.value);
        } else {
          setPlaceIssue('unsure');
          setErrorMsg(
            found.ok
              ? 'We could not confirm your order because the connection dropped. It is safe to try again: you will not be charged twice or get two orders.'
              : 'The connection dropped and we could not check your order. Open Orders to see if it went through, or try again. A retry never creates a second order.',
          );
          return;
        }
      }

      if (!res.ok) {
        // Keep the cart intact so the buyer can fix the issue and retry with a new key.
        idempotencyKey.current = null;
        const closedByHours =
          /operates daily|operating hours|opens at|closed/i.test(res.error.message) ||
          res.error.sqlState === 'P0017';
        setPlaceIssue(closedByHours ? 'closed' : 'refused');
        setErrorMsg(res.error.message);
        return;
      }
      idempotencyKey.current = null;

      const created = res.value;
      const orderObj: Order = {
        id: created.id,
        order_number: created.order_number,
        town_id: shop.townId,
        shop_id: shop.id,
        buyer_id: user!.id,
        status: 'PENDING',
        payment_method: paymentMethod,
        payment_status: 'UNPAID',
        subtotal_paise: created.subtotal_paise,
        delivery_fee_paise: created.delivery_fee_paise,
        commission_paise: 0,
        total_paise: created.total_paise,
        items: items.map((item) => ({
          listing_id: item.listingId,
          listing_type: item.listingType,
          title_snapshot: item.title,
          unit_price_paise: item.pricePaise,
          qty: item.qty,
          line_total_paise: item.pricePaise * item.qty,
        })),
        delivery_address: deliveryAddress,
        buyer_phone: resolvedPhone,
        service_slot: deliveryMode === 'schedule' ? serviceSlot : undefined,
        notes: instruction || undefined,
        created_at: new Date().toISOString(),
        shop: {
          id: shop.id,
          name: shop.name,
          slug: shop.slug,
          phone_whatsapp: shop.phoneWhatsapp,
          upi_id: shop.upiId,
          address_line: activeTown?.name ?? 'Main Bazaar Road',
        },
      };
      setPlacedOrder(orderObj);
      clearCart();
      setDrawerOpen(false);
      onOrderPlaced?.(orderObj);
      void analyticsTracker.track('order_placed', {
        userId: user!.id,
        townId: shop.townId,
        entityId: created.id,
        metadata: { total_paise: created.total_paise, payment_method: paymentMethod },
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (placedOrder) {
    const shopWhatsapp = placedOrder.shop?.phone_whatsapp ?? shop?.phoneWhatsapp ?? '';
    const shopName = placedOrder.shop?.name ?? shop?.name ?? 'Oorulo Store';
    const whatsappUrl = paymentGateway.buildWhatsAppOrderSlipUrl(
      placedOrder,
      shopWhatsapp,
      shopName,
    );

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Order accepted"
        className="fixed inset-0 z-50 flex items-end justify-center bg-ink/55 p-0 sm:items-center sm:p-4"
      >
        <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={resetAndClose}
              aria-label="Close order confirmation"
              className="rounded-full p-1.5 text-muted hover:bg-tint"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <div className="text-center">
            <div className="relative mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-[var(--color-tint)]">
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--color-brand)] text-white shadow-md">
                <CheckCircle2 className="h-9 w-9" aria-hidden="true" />
              </span>
            </div>

            <h2 className="mt-5 text-xl font-extrabold text-[var(--color-brand)]">
              Your Order has been accepted
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-muted">
              Order <span className="font-bold text-ink">#{placedOrder.order_number}</span>{' '}
              from {shopName} is confirmed for 15-min express delivery.
            </p>
          </div>

          <div className="mt-5 space-y-3.5">
            <div className="rounded-2xl border border-line bg-bg p-3.5 text-xs text-ink">
              <div className="flex items-center justify-between">
                <span className="font-bold text-ink">{shopName}</span>
                <span className="font-extrabold text-[var(--color-cta)]">
                  {formatPaiseToInr(placedOrder.total_paise)} ({placedOrder.payment_method === 'COD' ? 'Cash' : 'UPI'} at door)
                </span>
              </div>
              {placedOrder.service_slot ? (
                <p className="mt-1 font-medium text-ink">
                  Slot: {placedOrder.service_slot}
                </p>
              ) : null}
            </div>

            <div className="rounded-2xl border border-brand/20 bg-tint/50 p-4 text-center">
              <p className="m-0 text-xs font-bold text-ink">
                Pay {formatPaiseToInr(placedOrder.total_paise)}{' '}
                {placedOrder.payment_method === 'COD'
                  ? 'in cash or UPI to the rider at the door'
                  : 'by UPI to the rider at the door'}
              </p>
              <p className="mt-1.5 mb-0 text-[11px] text-muted">
                {placedOrder.payment_method === 'COD'
                  ? 'Keep the amount ready.'
                  : 'The rider confirms your payment when the order arrives.'}
              </p>
            </div>

            {user ? (
              <div className="rounded-2xl border border-line bg-bg p-3 text-center">
                <button
                  type="button"
                  onClick={async () => {
                    const res = await notificationProvider.registerDeviceToken(user.id);
                    setPushPromptMsg(
                      res.ok ? 'Order delivery alerts enabled.' : res.error.message,
                    );
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--color-brand)] hover:underline"
                >
                  <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
                  Enable Live Order &amp; Delivery Alerts
                </button>
                {pushPromptMsg ? (
                  <p className="mt-1 text-[11px] text-muted">{pushPromptMsg}</p>
                ) : null}
              </div>
            ) : null}

            <button
              type="button"
              onClick={() => {
                resetAndClose();
                navigate('/orders');
              }}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--color-brand)] py-3.5 text-sm font-bold text-white shadow-xs hover:bg-[var(--color-cta)]"
            >
              Track Order Live
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>

            <div className="grid grid-cols-2 gap-2">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1.5 rounded-xl border border-line bg-white py-2.5 text-xs font-bold text-ink"
              >
                <MessageCircle className="h-3.5 w-3.5 text-[var(--color-cta)]" aria-hidden="true" />
                WhatsApp Slip
              </a>
              <Link
                to="/orders"
                onClick={resetAndClose}
                className="flex items-center justify-center rounded-xl border border-line bg-white py-2.5 text-xs font-bold text-ink"
              >
                All Orders
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!shop || items.length === 0) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Checkout"
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/55 p-0 sm:items-center sm:p-4"
    >
      <div className="flex max-h-[94dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-bg shadow-2xl sm:rounded-3xl md:max-w-xl">
        {/* Template C Top Header */}
        <header className="flex items-center justify-between border-b border-line bg-white px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={resetAndClose}
              aria-label="Back from checkout"
              className="flex h-8 w-8 items-center justify-center rounded-full text-ink hover:bg-tint"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <div>
              <h2 className="text-base font-extrabold text-ink">Delivery &amp; payment</h2>
              <p className="text-[11px] font-medium text-muted">
                {totals.itemCount} {totals.itemCount === 1 ? 'Item' : 'Items'} • 100% hub delivery
              </p>
            </div>
          </div>

          <span className="rounded-full bg-[var(--color-tint)] px-3 py-1 text-xs font-extrabold text-[var(--color-brand)]">
            {formatPaiseToInr(grandTotalPaise)}
          </span>
        </header>

        <form
          id="mana-oori-checkout-form"
          onSubmit={(e) => void handleCheckout(e)}
          className="flex-1 space-y-3.5 overflow-y-auto p-4"
        >
          {/* Address: pick one of the saved addresses; adding and editing is a separate screen */}
          <section aria-label="Delivery address" className="space-y-2 rounded-2xl border border-line bg-white p-3.5 shadow-2xs">
            <div className="flex items-center justify-between">
              <p className="m-0 text-xs font-extrabold text-ink">Deliver to</p>
              <Link
                to={`/t/${activeTown?.slug ?? 'makthal'}/addresses?next=checkout`}
                onClick={() => {
                  setDrawerOpen(false);
                  onClose();
                }}
                className="text-[11px] font-extrabold tracking-wide text-[var(--color-cta)] hover:underline"
              >
                {savedAddresses.length === 0 ? 'ADD ADDRESS' : 'MANAGE'}
              </Link>
            </div>
            {!addressesLoaded && user ? (
              <p className="m-0 text-[11px] text-muted">Loading your addresses…</p>
            ) : null}
            {addressesLoaded && savedAddresses.length === 0 ? (
              <p className="m-0 text-[12px] font-bold text-muted">
                No delivery address yet. Tap ADD ADDRESS to add one.
              </p>
            ) : null}
            {savedAddresses.map((addr) => (
              <label
                key={addr.id}
                className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 ${
                  selectedAddressId === addr.id ? 'border-[var(--color-cta)] bg-tint/50' : 'border-line'
                }`}
              >
                <input
                  type="radio"
                  name="delivery-address"
                  checked={selectedAddressId === addr.id}
                  onChange={() => setSelectedAddressId(addr.id)}
                  className="mt-1"
                />
                <span className="min-w-0 text-[11px] text-muted">
                  <span className="block text-xs font-extrabold text-ink">
                    {addr.label}
                    {addr.receiver_name ? ` • ${addr.receiver_name}` : ''}
                  </span>
                  {[addr.address_line, addr.landmark].filter(Boolean).join(', ')}
                  <span className="block">{addr.phone}</span>
                </span>
              </label>
            ))}
          </section>

          {/* Express vs Schedule Later Cards */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setDeliveryMode('express')}
              className={`relative rounded-2xl border p-3 text-left transition ${
                deliveryMode === 'express'
                  ? 'border-[var(--color-cta)] bg-white shadow-2xs'
                  : 'border-line bg-white/80'
              }`}
            >
              {deliveryMode === 'express' ? (
                <span className="absolute top-2.5 right-2.5 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--color-cta)] text-white">
                  <Check className="h-3 w-3" aria-hidden="true" />
                </span>
              ) : null}
              <p className="flex items-center gap-1 text-xs font-extrabold text-ink">
                <Zap className="h-3.5 w-3.5 fill-gold text-gold" aria-hidden="true" />
                Express Delivery
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-muted">In 15 MINS</p>
              <p className="mt-1 text-[10px] font-bold text-[var(--color-cta)]">
                {totals.deliveryFeePaise === 0
                  ? 'FREE delivery'
                  : `Delivery ${formatPaiseToInr(totals.deliveryFeePaise)}`}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setDeliveryMode('schedule')}
              className={`rounded-2xl border p-3 text-left transition ${
                deliveryMode === 'schedule'
                  ? 'border-[var(--color-cta)] bg-white shadow-2xs'
                  : 'border-line bg-white/80'
              }`}
            >
              <p className="flex items-center gap-1 text-xs font-extrabold text-ink">
                <CalendarClock className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                Schedule Later
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-muted">Choose time slot</p>
            </button>
          </div>

          {deliveryMode === 'schedule' ? (
            <select
              aria-label="Choose time slot"
              value={serviceSlot}
              onChange={(e) => setServiceSlot(e.target.value)}
              className="w-full rounded-xl border border-line bg-white px-3 py-2 text-xs font-semibold text-ink focus:border-[var(--color-brand)] focus:outline-none"
            >
              {serviceSlots.map((slot) => (
                <option key={slot} value={slot}>
                  {slot}
                </option>
              ))}
            </select>
          ) : null}

          {/* Delivery Instructions */}
          <div>
            <p className="mb-2 text-xs font-extrabold text-ink">Delivery Instructions</p>
            <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
              {DELIVERY_INSTRUCTIONS.map((item) => {
                const Icon = item.icon;
                const active = instruction === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setInstruction(item.id)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-bold transition ${
                      active
                        ? 'border-[var(--color-cta)] bg-[var(--color-tint)] text-[var(--color-brand)]'
                        : 'border-line bg-white text-ink hover:bg-bg'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Payment: at the door only (no gateway) */}
          <div className="rounded-2xl border border-line bg-white p-3.5 shadow-2xs">
            <h3 className="text-xs font-extrabold text-ink">Pay at the door</h3>
            <div className="mt-2.5 grid grid-cols-1 gap-2" role="radiogroup" aria-label="Payment method">
              {(
                [
                  {
                    method: 'COD',
                    enabled: codEnabled,
                    title: 'Cash on delivery',
                    note: 'Pay cash to the rider when the order arrives',
                    off: 'Cash on delivery is switched off right now',
                  },
                  {
                    method: 'UPI_INTENT',
                    enabled: upiEnabled,
                    title: 'UPI at the door',
                    note: 'Pay by UPI to the rider; the rider confirms your payment',
                    off: 'UPI at the door is switched off right now',
                  },
                ] as const
              ).map((option) => {
                const selected = paymentMethod === option.method;
                return (
                  <button
                    key={option.method}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={!option.enabled}
                    onClick={() => setPaymentMethod(option.method)}
                    className={`flex items-center gap-2 rounded-xl border p-2.5 text-left disabled:cursor-not-allowed disabled:opacity-50 ${
                      selected ? 'border-[var(--color-cta)] bg-[var(--color-tint)]' : 'border-line hover:bg-bg'
                    }`}
                  >
                    <Wallet className="h-4 w-4 shrink-0 text-ink" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-ink">{option.title}</p>
                      <p className="text-[10px] text-muted">{option.enabled ? option.note : option.off}</p>
                    </div>
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                        selected
                          ? 'border-[var(--color-cta)] bg-[var(--color-cta)] text-white'
                          : 'border-line bg-white'
                      }`}
                    >
                      {selected ? <Check className="h-3 w-3" aria-hidden="true" /> : null}
                    </span>
                  </button>
                );
              })}
            </div>
            {paymentMethod === 'COD' && grandTotalPaise > platformConfig.codMaxPaise ? (
              <p role="alert" className="mt-2 mb-0 text-[11px] font-bold text-error">
                Cash on delivery is limited to {formatPaiseToInr(platformConfig.codMaxPaise)}. Choose UPI at the door.
              </p>
            ) : null}
          </div>

          {/* Bill Breakdown */}
          <div className="rounded-2xl border border-line bg-white p-3.5 text-xs text-muted shadow-2xs">
            <div className="space-y-1.5">
              <div className="flex justify-between">
                <span>Item Subtotal</span>
                <span className="font-semibold text-ink">
                  {formatPaiseToInr(totals.subtotalPaise)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Delivery Fee (Flat)</span>
                <span className="font-bold text-[var(--color-cta)]">
                  {formatPaiseToInr(totals.deliveryFeePaise)}
                </span>
              </div>
              {offerDiscountPaise > 0 ? (
                <div className="flex justify-between">
                  <span>Offer</span>
                  <span className="font-bold text-[var(--color-cta)]">
                    -{formatPaiseToInr(offerDiscountPaise)}
                  </span>
                </div>
              ) : null}
              {couponDiscountPaise > 0 ? (
                <div className="flex justify-between">
                  <span>Coupon Discount</span>
                  <span className="font-bold text-[var(--color-cta)]">
                    -{formatPaiseToInr(couponDiscountPaise)}
                  </span>
                </div>
              ) : null}
              <div className="flex justify-between border-t border-dashed border-line pt-2 text-sm font-extrabold text-ink">
                <span>Grand Total</span>
                <span>{formatPaiseToInr(grandTotalPaise)}</span>
              </div>
            </div>
          </div>

          {!user && !hasTemplateItems ? (
            <div className="rounded-xl border border-gold bg-gold/30 p-3 text-center text-xs text-ink">
              Sign in with your mobile or email to place live orders.{' '}
              <button
                type="button"
                onClick={() => openAuthModal('signin')}
                className="font-extrabold text-[var(--color-brand)] underline"
              >
                Sign In
              </button>
            </div>
          ) : null}

          {errorMsg ? (
            <div role="alert" className="space-y-2 rounded-xl border border-error/25 bg-error-bg p-3 text-xs text-error">
              {placeIssue ? (
                <p className="m-0 text-[13px] font-extrabold">
                  {placeIssue === 'closed'
                    ? 'The store is closed'
                    : placeIssue === 'unsure'
                      ? 'We are not sure your order went through'
                      : 'We could not place your order'}
                </p>
              ) : null}
              <p className="m-0">
                {errorMsg}
                {placeIssue === 'closed' ? ` Orders open at ${platformConfig.serviceStartIst} IST.` : ''}
              </p>
              {placeIssue === 'refused' ? (
                <button
                  type="button"
                  onClick={() => {
                    resetAndClose();
                    navigate('/cart');
                  }}
                  className="font-extrabold text-brand underline"
                >
                  Back to cart
                </button>
              ) : null}
              {placeIssue === 'closed' ? (
                <button type="button" onClick={resetAndClose} className="font-extrabold text-brand underline">
                  Keep browsing
                </button>
              ) : null}
              {placeIssue === 'unsure' ? (
                <Link to="/orders" onClick={resetAndClose} className="font-extrabold text-brand underline">
                  Check my orders
                </Link>
              ) : null}
            </div>
          ) : null}
        </form>

        {/* Sticky Bottom Pay Bar */}
        {showDetailedBill ? (
          <div className="space-y-1.5 border-t border-line bg-tint/40 px-4 py-2.5 text-xs">
            <div className="flex justify-between text-muted">
              <span>Items subtotal</span>
              <span className="font-bold text-ink">{formatPaiseToInr(totals.subtotalPaise)}</span>
            </div>
            <div className="flex justify-between text-muted">
              <span>Delivery fee</span>
              <span className="font-bold text-ink">
                {totals.deliveryFeePaise === 0 ? 'FREE' : formatPaiseToInr(totals.deliveryFeePaise)}
              </span>
            </div>
            {totals.appliedDiscountPaise > 0 ? (
              <div className="flex justify-between text-brand">
                <span>
                  {totals.stackedDiscounts ? 'Offer + Coupon' : 'Discount applied'}
                </span>
                <span className="font-bold">-{formatPaiseToInr(totals.appliedDiscountPaise)}</span>
              </div>
            ) : null}
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-3 border-t border-line bg-white px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <div>
            <p className="text-[11px] font-medium text-muted">To Pay</p>
            <p className="text-lg font-extrabold leading-tight text-ink">
              {formatPaiseToInr(grandTotalPaise)}
            </p>
            <button
              type="button"
              onClick={() => setShowDetailedBill((v) => !v)}
              className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[var(--color-cta)]"
            >
              {showDetailedBill ? 'Hide detailed bill' : 'View detailed bill'}{' '}
              <ChevronDown
                className={`h-3 w-3 transition-transform ${showDetailedBill ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>
          </div>

          <button
            type="submit"
            form="mana-oori-checkout-form"
            disabled={
              isSubmitting ||
              !totals.minOrderMet ||
              !selectedAddress ||
              !user ||
              storeClosed ||
              codOverLimit ||
              noPaymentMethodEnabled
            }
            className="flex flex-col items-center justify-center rounded-2xl bg-[var(--color-brand)] px-5 py-2.5 text-white shadow-md transition hover:bg-[var(--color-cta)] disabled:opacity-50"
          >
            <span className="inline-flex items-center gap-1.5 text-sm font-extrabold">
              {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
              {`Place Order ${formatPaiseToInr(grandTotalPaise)}`}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="inline-flex items-center gap-1 text-[9px] font-bold tracking-wide text-white/80">
              <Lock className="h-2.5 w-2.5" aria-hidden="true" />
              PAY AT THE DOOR • <ShieldCheck className="h-2.5 w-2.5" aria-hidden="true" />
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
