import {
  ArrowLeft,
  ArrowRight,
  BellOff,
  BellRing,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  DoorOpen,
  ExternalLink,
  Hand,
  Loader2,
  Lock,
  MessageCircle,
  Phone,
  QrCode,
  ShieldCheck,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { BuyerAddress, Order, PaymentMethod } from '@/entities/order';
import { useAuth } from '@/features/auth';
import { computeCartTotals, useCartStore } from '@/features/cart';
import {
  isAcceptableAccuracy,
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
  townRepository,
} from '@/shared/config/container';
import { getFreshDeviceFix } from '@/shared/lib/deviceLocation';
import { formatPaiseToInr } from '@/shared/lib/format';
import {
  DEFAULT_PLATFORM_CONFIG,
  fetchPlatformConfig,
  isWithinServiceHoursIst,
  type PlatformConfig,
} from '@/shared/lib/platformConfig';
import { isSupabaseConfigured } from '@/shared/lib/supabase';
import {
  CheckoutAddressSection,
  type AddressFieldErrors,
  type AddressFormValues,
  type AddressMode,
  type PinStatus,
} from './CheckoutAddressSection';

const SERVICE_SLOTS = [
  'Today, 9:00 AM – 12:00 PM',
  'Today, 12:00 PM – 4:00 PM',
  'Today, 4:00 PM – 8:00 PM',
  'Tomorrow, 9:00 AM – 12:00 PM',
];

const DELIVERY_INSTRUCTIONS = [
  { id: 'leave-at-door', label: 'Leave at door', icon: DoorOpen },
  { id: 'dont-ring-bell', label: "Don't ring bell", icon: BellOff },
  { id: 'call-on-arrival', label: 'Call on arrival', icon: Phone },
  { id: 'hand-to-security', label: 'Hand to security', icon: Hand },
] as const;

const UPI_APPS = [
  { id: 'gpay', label: 'Google Pay', dot: 'bg-brand' },
  { id: 'phonepe', label: 'PhonePe', dot: 'bg-food' },
  { id: 'paytm', label: 'Paytm', dot: 'bg-brand' },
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
  const { activeTown, deliveryPin } = useTownContext();
  const { shop, items, couponDiscountPaise: storeCouponDiscountPaise, clearCart, setDrawerOpen } = useCartStore();
  const [platformConfig, setPlatformConfig] = useState<PlatformConfig>(DEFAULT_PLATFORM_CONFIG);
  const totals = computeCartTotals(items, shop, platformConfig);

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('UPI_INTENT');
  const [selectedUpiApp, setSelectedUpiApp] = useState<'gpay' | 'phonepe' | 'paytm'>('gpay');
  const [deliveryMode, setDeliveryMode] = useState<'express' | 'schedule'>('express');
  const [instruction, setInstruction] = useState<string>('leave-at-door');
  // Address: saved ones are picked, a new one is typed once at checkout and saved as default.
  const [savedAddresses, setSavedAddresses] = useState<BuyerAddress[]>([]);
  const [addressesLoaded, setAddressesLoaded] = useState(false);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [addressMode, setAddressMode] = useState<AddressMode>('form');
  // Ordering for someone else (for example parents in the town): the delivery place is
  // pinned on the map, so the customer's own GPS is not used.
  const [forSomeoneElse, setForSomeoneElse] = useState(deliveryPin !== null);
  const [form, setForm] = useState<AddressFormValues>({
    label: 'Home',
    house: '',
    street: '',
    landmark: '',
    name: profile?.full_name ?? '',
    phone: profile?.phone ?? '',
  });
  const [formPin, setFormPin] = useState<{ lat: number; lng: number } | null>(
    deliveryPin ? { lat: deliveryPin.lat, lng: deliveryPin.lng } : null,
  );
  const [pinStatus, setPinStatus] = useState<PinStatus>('idle');
  const [fieldErrors, setFieldErrors] = useState<AddressFieldErrors>({});
  // An older saved address (no map point yet) gets its pin here before the order.
  const [upgradePin, setUpgradePin] = useState<{ lat: number; lng: number } | null>(null);
  const [serviceSlot, setServiceSlot] = useState(SERVICE_SLOTS[0] ?? 'Today, 9:00 AM – 12:00 PM');
  const [isSubmitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [placedOrder, setPlacedOrder] = useState<Order | null>(null);
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [flaggedPaid, setFlaggedPaid] = useState(false);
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
    if (profile?.phone || profile?.full_name) {
      setForm((prev) => ({
        ...prev,
        name: prev.name || profile?.full_name || '',
        phone: prev.phone || profile?.phone || '',
      }));
    }
  }, [profile?.phone, profile?.full_name]);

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
      // Arriving from the map (deliveryPin) means a place for someone else: start a new address.
      const primary = res.value[0];
      if (primary && deliveryPin === null) {
        setSelectedAddressId(primary.id);
        setForSomeoneElse(Boolean(primary.receiver_name));
        setAddressMode('summary');
      } else {
        setAddressMode('form');
      }
    });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, user?.id]);

  // Check a pinned place for someone else against the delivery area (UX only; the server
  // repeats this check when the order is placed).
  useEffect(() => {
    if (!isOpen || addressMode !== 'form' || !formPin || !isSupabaseConfigured()) {
      setPinStatus('idle');
      return;
    }
    let active = true;
    setPinStatus('checking');
    void townRepository.checkEligibility(formPin.lat, formPin.lng, 0).then((res) => {
      if (!active) {
        return;
      }
      if (!res.ok) {
        setPinStatus('error');
        return;
      }
      const e = res.value;
      const inside = e.eligible || e.reason === 'outside_hours' || e.reason === 'paused';
      setPinStatus(inside ? 'ok' : e.reason === 'outside_area' ? 'far' : 'error');
    });
    return () => {
      active = false;
    };
  }, [isOpen, addressMode, formPin]);

  // For your own address the pin starts at your GPS point (when GPS is available).
  useEffect(() => {
    if (!isOpen || addressMode !== 'form' || forSomeoneElse || formPin) {
      return;
    }
    let active = true;
    void getFreshDeviceFix().then((fix) => {
      if (active && fix.ok) {
        setFormPin({ lat: fix.value.lat, lng: fix.value.lng });
      }
    });
    return () => {
      active = false;
    };
  }, [isOpen, addressMode, forSomeoneElse, formPin]);

  const selectedAddress = useMemo(
    () => savedAddresses.find((addr) => addr.id === selectedAddressId) ?? null,
    [savedAddresses, selectedAddressId],
  );
  const needsPin =
    addressMode !== 'form' &&
    selectedAddress !== null &&
    !isValidDropPoint(selectedAddress.lat, selectedAddress.lng);

  if (!isOpen) {
    return null;
  }

  const resetAndClose = () => {
    setErrorMsg(null);
    setPlacedOrder(null);
    setCopiedUpi(false);
    setFlaggedPaid(false);
    onClose();
  };

  const handleSelectSavedAddress = (addr: BuyerAddress) => {
    setSelectedAddressId(addr.id);
    setForSomeoneElse(Boolean(addr.receiver_name));
    setAddressMode('summary');
  };

  const handleDeleteSavedAddress = async (addressId: string) => {
    const res = await orderRepository.deleteAddress(addressId);
    if (res.ok) {
      const remaining = savedAddresses.filter((a) => a.id !== addressId);
      setSavedAddresses(remaining);
      if (selectedAddressId === addressId) {
        const next = remaining[0] ?? null;
        setSelectedAddressId(next ? next.id : null);
        setForSomeoneElse(Boolean(next?.receiver_name));
        setAddressMode(next ? 'list' : 'form');
      }
    }
  };

  const couponDiscountPaise = Math.min(storeCouponDiscountPaise, totals.subtotalPaise);
  const grandTotalPaise = Math.max(
    0,
    totals.totalPaise - couponDiscountPaise,
  );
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
        `Mana Oori accepts orders daily between ${platformConfig.serviceStartIst} and ${platformConfig.serviceEndIst} IST.`,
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
        'This catalogue is a preview. Browse the live Mana Oori store to place an order.',
      );
      return;
    }

    setErrorMsg(null);

    // Work out who the order is for and where it goes, from a saved address or the new form.
    const usingSaved = addressMode !== 'form' && selectedAddress !== null;
    const forOther = usingSaved ? Boolean(selectedAddress?.receiver_name) : forSomeoneElse;

    let addressLine = '';
    let landmark = '';
    let contactName = '';
    let contactPhone = '';
    if (usingSaved && selectedAddress) {
      addressLine = selectedAddress.address_line;
      landmark = selectedAddress.landmark ?? '';
      contactName = selectedAddress.receiver_name ?? '';
      contactPhone = normalizePhone(selectedAddress.phone);
    } else {
      addressLine = [form.house.trim(), form.street.trim()].filter(Boolean).join(', ');
      landmark = form.landmark.trim();
      contactName = form.name.trim();
      contactPhone = normalizePhone(form.phone);

      const errors: AddressFieldErrors = {};
      if (form.house.trim().length === 0) errors.house = 'Enter the house or flat number.';
      if (form.street.trim().length === 0) errors.street = 'Enter the street or colony.';
      if (contactName.length < 2) {
        errors.name = forOther ? 'Enter the receiver’s name.' : 'Enter your name.';
      }
      if (!isValidPhone(contactPhone)) {
        errors.phone = forOther
          ? 'Enter the receiver’s 10-digit number.'
          : 'Enter a valid 10-digit number.';
      }
      if (forOther && !formPin) errors.pin = 'Pin the receiver’s house on the map.';
      if (pinStatus === 'far') errors.pin = 'This place is outside our delivery area.';
      setFieldErrors(errors);
      if (Object.keys(errors).length > 0) {
        return;
      }
    }
    if (usingSaved && selectedAddress && needsPin && !upgradePin) {
      setFieldErrors({ pin: 'Place the pin on this address first.' });
      return;
    }
    setFieldErrors({});
    if (!isValidAddress(addressLine)) {
      setErrorMsg('Enter your full delivery address.');
      return;
    }
    if (!isValidPhone(contactPhone)) {
      setErrorMsg(
        forOther ? 'Enter the receiver’s 10-digit mobile number.' : 'Enter a valid 10-digit mobile number.',
      );
      return;
    }
    if (forOther && contactName.length < 2) {
      setErrorMsg('Enter the name of the person receiving the order.');
      return;
    }
    // The order phone is the customer's own number; the receiver's number is sent separately.
    const resolvedPhone = forOther
      ? normalizePhone(profile?.phone ?? '') || contactPhone
      : contactPhone;
    const deliveryAddress = landmark ? `${addressLine}, ${landmark}` : addressLine;

    setSubmitting(true);
    try {
      let fix: { lat: number; lng: number; accuracyM: number } | null = null;

      if (!forOther) {
        // SEC-05: ordering for yourself needs a fresh, high-accuracy fix; never reuse a
        // cached or default location for the eligibility check.
        const deviceFix = await getFreshDeviceFix();
        if (!deviceFix.ok) {
          setErrorMsg(
            `${deviceFix.message} Or choose “Ordering for someone else” and pin the delivery place on the map.`,
          );
          return;
        }
        if (!isAcceptableAccuracy(deviceFix.value.accuracyM)) {
          setErrorMsg(
            'Your GPS fix is too weak to confirm delivery. Move to an open area and retry.',
          );
          return;
        }
        fix = deviceFix.value;
      }

      const savedDrop =
        usingSaved && selectedAddress && isValidDropPoint(selectedAddress.lat, selectedAddress.lng)
          ? { lat: selectedAddress.lat as number, lng: selectedAddress.lng as number }
          : null;
      const fallbackDrop = usingSaved
        ? (upgradePin ?? (fix ? { lat: fix.lat, lng: fix.lng } : null))
        : (formPin ?? (fix ? { lat: fix.lat, lng: fix.lng } : null));
      const drop = savedDrop ?? fallbackDrop;
      if (!drop) {
        setErrorMsg(
          forOther ? 'Pin the receiver’s house on the map first.' : 'Could not confirm your location.',
        );
        return;
      }
      if (!usingSaved && pinStatus === 'far') {
        setErrorMsg('That place is outside our delivery area. Move the pin closer to the town.');
        return;
      }

      const res = await orderRepository.createOrderV3({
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
        deviceLat: fix ? fix.lat : null,
        deviceLng: fix ? fix.lng : null,
        deviceAccuracyM: fix ? fix.accuracyM : null,
        receiverName: forOther ? contactName : undefined,
        receiverPhone: forOther ? contactPhone : undefined,
        dropLat: drop.lat,
        dropLng: drop.lng,
        addressId: usingSaved ? selectedAddress?.id : undefined,
        serviceSlot: deliveryMode === 'schedule' ? serviceSlot : undefined,
        notes: instruction || undefined,
      });

      if (!res.ok) {
        // Keep the cart intact so the buyer can fix the issue and retry.
        setErrorMsg(res.error.message);
        return;
      }

      // A new address typed at checkout is saved once (no duplicates). The customer's own
      // address becomes the default; a receiver's address never does.
      if (usingSaved && selectedAddress && needsPin && upgradePin) {
        void orderRepository.updateAddressLocation(selectedAddress.id, upgradePin.lat, upgradePin.lng);
      }
      if (!usingSaved && user?.id) {
        const key = (v: string) => v.trim().toLowerCase().replace(/\s+/g, ' ');
        const duplicate = savedAddresses.some(
          (addr) =>
            key(addr.address_line) === key(addressLine) &&
            key(addr.landmark ?? '') === key(landmark) &&
            normalizePhone(addr.phone) === contactPhone,
        );
        if (!duplicate) {
          void orderRepository.saveAddress(user.id, {
            label: forOther ? `For ${contactName}`.slice(0, 40) : form.label,
            houseNo: form.house.trim(),
            addressLine,
            landmark: landmark || undefined,
            phone: contactPhone,
            isDefault: !forOther,
            lat: drop.lat,
            lng: drop.lng,
            townId: shop.townId,
            receiverName: forOther ? contactName : undefined,
            receiverPhone: forOther ? contactPhone : undefined,
          });
        }
      }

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
    const shopName = placedOrder.shop?.name ?? shop?.name ?? 'Mana Oori Store';
    const upiId = placedOrder.shop?.upi_id ?? shop?.upiId ?? null;
    const whatsappUrl = paymentGateway.buildWhatsAppOrderSlipUrl(
      placedOrder,
      shopWhatsapp,
      shopName,
    );

    const upiLinks = upiId
      ? paymentGateway.buildUpiLinks({
          upiId,
          payeeName: shopName,
          amountPaise: placedOrder.total_paise,
          orderNumber: placedOrder.order_number,
        })
      : null;

    const handleCopyUpi = async () => {
      if (!upiId) {
        return;
      }
      await navigator.clipboard.writeText(upiId);
      setCopiedUpi(true);
      setTimeout(() => setCopiedUpi(false), 2000);
    };

    const handleFlagPaid = async () => {
      if (placedOrder.id.startsWith('demo-')) {
        setFlaggedPaid(true);
        return;
      }
      const res = await orderRepository.markPaymentStatus(placedOrder.id, 'PENDING_VERIFICATION');
      if (res.ok) {
        setFlaggedPaid(true);
      }
    };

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
                  {formatPaiseToInr(placedOrder.total_paise)} ({placedOrder.payment_method})
                </span>
              </div>
              {placedOrder.service_slot ? (
                <p className="mt-1 font-medium text-ink">
                  Slot: {placedOrder.service_slot}
                </p>
              ) : null}
            </div>

            {placedOrder.payment_method !== 'COD' && upiLinks && upiId ? (
              <div className="rounded-2xl border border-brand/20 bg-tint/50 p-4 text-center">
                <p className="text-xs font-bold text-ink">
                  Pay {formatPaiseToInr(placedOrder.total_paise)} directly to {shopName}
                </p>
                <div className="mt-3 inline-block rounded-xl bg-white p-3 shadow-xs">
                  <QRCodeSVG value={upiLinks.qrPayload} size={148} />
                </div>
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  <a
                    href={upiLinks.genericUpiLink}
                    className="inline-flex items-center gap-1 rounded-xl bg-[var(--color-brand)] px-3 py-2 text-xs font-semibold text-white"
                  >
                    Open UPI App
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopyUpi()}
                    className="inline-flex items-center gap-1 rounded-xl border border-line bg-white px-3 py-2 text-xs font-semibold text-ink"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    {copiedUpi ? 'Copied!' : upiId}
                  </button>
                </div>
                <button
                  type="button"
                  disabled={flaggedPaid}
                  onClick={() => void handleFlagPaid()}
                  className="mt-3 w-full rounded-xl border border-[var(--color-brand)] bg-white py-2 text-xs font-semibold text-[var(--color-brand)] disabled:opacity-60"
                >
                  {flaggedPaid
                    ? 'Submitted — awaiting payment verification'
                    : 'I initiated payment in my UPI app'}
                </button>
                <p className="mt-1.5 text-[10px] text-muted">
                  Opening a UPI app initiates payment; confirmation is finalized upon verification.
                </p>
              </div>
            ) : null}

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
      <div className="flex max-h-[94dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-bg shadow-2xl sm:rounded-3xl">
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
          {/* Address: pick a saved one, or add it once here */}
          <CheckoutAddressSection
            mode={addressMode}
            onModeChange={setAddressMode}
            saved={savedAddresses}
            selected={selectedAddress}
            onSelect={handleSelectSavedAddress}
            onDelete={(id) => void handleDeleteSavedAddress(id)}
            form={form}
            onFormChange={setForm}
            forSomeoneElse={forSomeoneElse}
            onForSomeoneElseChange={(value) => {
              setForSomeoneElse(value);
              // A pin from the customer's own GPS must never become someone else's address.
              setFormPin(value && deliveryPin ? { lat: deliveryPin.lat, lng: deliveryPin.lng } : null);
              setFieldErrors({});
            }}
            errors={fieldErrors}
            needsPin={needsPin}
            upgradePin={upgradePin}
            onUpgradePinChange={setUpgradePin}
            pin={formPin}
            pinCenter={
              formPin ?? (activeTown ? { lat: activeTown.lat, lng: activeTown.lng } : { lat: 16.5, lng: 77.5 })
            }
            pinStatus={pinStatus}
            onPinChange={setFormPin}
            hubName={activeTown?.name}
          />
          {!addressesLoaded && user ? (
            <p className="m-0 text-[11px] text-muted">Loading your saved addresses…</p>
          ) : null}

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
              {SERVICE_SLOTS.map((slot) => (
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

          {/* Select Payment Method */}
          <div className="rounded-2xl border border-line bg-white p-3.5 shadow-2xs">
            <h3 className="text-xs font-extrabold text-ink">Select Payment Method</h3>

            <div className="mt-2.5 overflow-hidden rounded-xl border border-line">
              <div className="flex items-center gap-1.5 border-b border-line bg-bg px-3 py-2 text-[11px] font-bold text-ink">
                <Zap className="h-3.5 w-3.5 fill-gold text-gold" aria-hidden="true" />
                Instant UPI • One-Tap Pay
              </div>

              <div className="divide-y divide-line">
                {UPI_APPS.map((app) => {
                  const selected = paymentMethod === 'UPI_INTENT' && selectedUpiApp === app.id;
                  return (
                    <button
                      key={app.id}
                      type="button"
                      disabled={!upiEnabled}
                      onClick={() => {
                        setPaymentMethod('UPI_INTENT');
                        setSelectedUpiApp(app.id);
                      }}
                      className="flex w-full items-center justify-between px-3 py-2.5 text-left hover:bg-bg disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <span className="flex items-center gap-2.5 text-xs font-bold text-ink">
                        <span className={`h-3 w-3 rounded-full ${app.dot}`} />
                        {app.label} {!upiEnabled ? '(Disabled)' : ''}
                      </span>
                      <span
                        className={`flex h-4 w-4 items-center justify-center rounded-full border ${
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

                <button
                  type="button"
                  disabled={!upiEnabled}
                  onClick={() => setPaymentMethod('UPI_QR')}
                  className="flex w-full items-center justify-between px-3 py-2.5 text-left hover:bg-bg disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <span className="flex items-center gap-2.5 text-xs font-bold text-ink">
                    <QrCode className="h-4 w-4 text-muted" aria-hidden="true" />
                    Pay with any UPI App {!upiEnabled ? '(Disabled)' : ''}
                  </span>
                  <span
                    className={`flex h-4 w-4 items-center justify-center rounded-full border ${
                      paymentMethod === 'UPI_QR'
                        ? 'border-[var(--color-cta)] bg-[var(--color-cta)] text-white'
                        : 'border-line bg-white'
                    }`}
                  >
                    {paymentMethod === 'UPI_QR' ? (
                      <Check className="h-3 w-3" aria-hidden="true" />
                    ) : null}
                  </span>
                </button>
              </div>
            </div>

            <p className="mt-3 text-[11px] font-bold text-muted">Other Payment Methods</p>
            <div className="mt-1.5 grid grid-cols-1 gap-2">
              <button
                type="button"
                disabled={!codEnabled}
                onClick={() => setPaymentMethod('COD')}
                className={`flex items-center gap-2 rounded-xl border p-2.5 text-left disabled:cursor-not-allowed disabled:opacity-50 ${
                  paymentMethod === 'COD'
                    ? 'border-[var(--color-cta)] bg-[var(--color-tint)]'
                    : 'border-line hover:bg-bg'
                }`}
              >
                <Wallet className="h-4 w-4 shrink-0 text-ink" aria-hidden="true" />
                <div>
                  <p className="text-xs font-bold text-ink">
                    Cash on Delivery {!codEnabled ? '(Currently Disabled)' : ''}
                  </p>
                  <p className="text-[10px] text-muted">
                    {codEnabled
                      ? 'Pay via cash or UPI at your doorstep'
                      : 'Cash on Delivery has been temporarily disabled by Admin'}
                  </p>
                </div>
              </button>
            </div>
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
            <div className="rounded-xl border border-error/25 bg-error-bg p-3 text-xs text-error">
              {errorMsg}
            </div>
          ) : null}
        </form>

        {/* Sticky Bottom Pay Bar */}
        <div className="flex items-center justify-between gap-3 border-t border-line bg-white px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <div>
            <p className="text-[11px] font-medium text-muted">To Pay</p>
            <p className="text-lg font-extrabold leading-tight text-ink">
              {formatPaiseToInr(grandTotalPaise)}
            </p>
            <p className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[var(--color-cta)]">
              View detailed bill <ChevronDown className="h-3 w-3" aria-hidden="true" />
            </p>
          </div>

          <button
            type="submit"
            form="mana-oori-checkout-form"
            disabled={isSubmitting || !totals.minOrderMet || (addressMode === 'form' && pinStatus === 'far')}
            className="flex flex-col items-center justify-center rounded-2xl bg-[var(--color-brand)] px-5 py-2.5 text-white shadow-md transition hover:bg-[var(--color-cta)] disabled:opacity-50"
          >
            <span className="inline-flex items-center gap-1.5 text-sm font-extrabold">
              {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
              {paymentMethod === 'COD'
                ? `Place Order ${formatPaiseToInr(grandTotalPaise)}`
                : `Pay ${formatPaiseToInr(grandTotalPaise)} via UPI`}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="inline-flex items-center gap-1 text-[9px] font-bold tracking-wide text-white/80">
              <Lock className="h-2.5 w-2.5" aria-hidden="true" />
              100% SECURE PAYMENTS • <ShieldCheck className="h-2.5 w-2.5" aria-hidden="true" />
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
