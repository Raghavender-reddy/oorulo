import {
  ArrowLeft,
  ArrowRight,
  BellOff,
  BellRing,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  DoorOpen,
  ExternalLink,
  Hand,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  Phone,
  QrCode,
  ShieldCheck,
  Trash2,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { BuyerAddress, Order, PaymentMethod } from '@/entities/order';
import { useAuth } from '@/features/auth';
import { computeCartTotals, useCartStore } from '@/features/cart';
import { useTownContext } from '@/features/town-discovery';
import {
  analyticsTracker,
  notificationProvider,
  orderRepository,
  paymentGateway,
} from '@/shared/config/container';
import { formatPaiseToInr } from '@/shared/lib/format';
import {
  DEFAULT_PLATFORM_CONFIG,
  fetchPlatformConfig,
  isWithinServiceHoursIst,
  type PlatformConfig,
} from '@/shared/lib/platformConfig';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';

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
  { id: 'gpay', label: 'Google Pay', dot: 'bg-blue-600' },
  { id: 'phonepe', label: 'PhonePe', dot: 'bg-purple-600' },
  { id: 'paytm', label: 'Paytm', dot: 'bg-sky-500' },
] as const;

export interface CheckoutModalProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
}

export function CheckoutModal({ isOpen, onClose }: CheckoutModalProps) {
  const navigate = useNavigate();
  const { user, profile, capabilities, openAuthModal } = useAuth();
  const { userCoords, activeTown } = useTownContext();
  const { shop, items, couponDiscountPaise: storeCouponDiscountPaise, clearCart, setDrawerOpen } = useCartStore();
  const [platformConfig, setPlatformConfig] = useState<PlatformConfig>(DEFAULT_PLATFORM_CONFIG);
  const totals = computeCartTotals(items, shop, platformConfig);

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('UPI_INTENT');
  const [selectedUpiApp, setSelectedUpiApp] = useState<'gpay' | 'phonepe' | 'paytm'>('gpay');
  const [deliveryMode, setDeliveryMode] = useState<'express' | 'schedule'>('express');
  const [instruction, setInstruction] = useState<string>('leave-at-door');
  const [editingAddress, setEditingAddress] = useState(false);
  const [deliveryAddress, setDeliveryAddress] = useState(
    `Flat 302, ${activeTown?.name ?? 'Green Park Colony'}`,
  );
  const [addressTouched, setAddressTouched] = useState(false);
  const [buyerPhone, setBuyerPhone] = useState(profile?.phone ?? '9876543210');
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [savedAddresses, setSavedAddresses] = useState<BuyerAddress[]>([]);
  const [saveAddressChecked, setSaveAddressChecked] = useState(false);
  const [addressLabel] = useState('Home');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => crypto.randomUUID());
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
        // Preserve defaults if offline
      }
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
    if (!phoneTouched && profile?.phone) {
      setBuyerPhone(profile.phone);
    }
  }, [profile?.phone, phoneTouched]);

  useEffect(() => {
    if (!isOpen || !user?.id) {
      return;
    }

    let active = true;
    void orderRepository.listSavedAddresses(user.id).then((res) => {
      if (!active || !res.ok) {
        return;
      }
      setSavedAddresses(res.value);
      const primary = res.value[0];
      if (primary && !addressTouched) {
        setDeliveryAddress(primary.address_line);
        if (!phoneTouched && primary.phone) {
          setBuyerPhone(primary.phone);
        }
      }
    });

    return () => {
      active = false;
    };
  }, [isOpen, user?.id, addressTouched, phoneTouched]);

  useEffect(() => {
    setIdempotencyKey(crypto.randomUUID());
  }, [shop?.id, items.length]);

  if (!isOpen) {
    return null;
  }

  const resetAndClose = () => {
    setErrorMsg(null);
    setPlacedOrder(null);
    setCopiedUpi(false);
    setFlaggedPaid(false);
    setSaveAddressChecked(false);
    setIdempotencyKey(crypto.randomUUID());
    onClose();
  };

  const handleSelectSavedAddress = (addr: BuyerAddress) => {
    setAddressTouched(true);
    setDeliveryAddress(addr.address_line);
    if (addr.phone) {
      setPhoneTouched(true);
      setBuyerPhone(addr.phone);
    }
    setEditingAddress(false);
  };

  const handleDeleteSavedAddress = async (addressId: string) => {
    const res = await orderRepository.deleteAddress(addressId);
    if (res.ok) {
      setSavedAddresses((prev) => prev.filter((a) => a.id !== addressId));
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
        `OoruLo accepts orders daily between ${platformConfig.serviceStartIst} and ${platformConfig.serviceEndIst} IST.`,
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
      const demoOrder: Order = {
        id: `demo-${Date.now()}`,
        order_number: `OL${Math.floor(100000000 + Math.random() * 899999999)}`,
        town_id: shop.townId,
        shop_id: shop.id,
        buyer_id: user?.id ?? 'guest',
        status: 'PENDING',
        payment_method: paymentMethod,
        payment_status: 'UNPAID',
        subtotal_paise: totals.subtotalPaise,
        delivery_fee_paise: totals.deliveryFeePaise,
        commission_paise: 0,
        total_paise: grandTotalPaise,
        items: items.map((item) => ({
          listing_id: item.listingId,
          listing_type: item.listingType,
          title_snapshot: item.title,
          unit_price_paise: item.pricePaise,
          qty: item.qty,
          line_total_paise: item.pricePaise * item.qty,
        })),
        delivery_address: deliveryAddress || `Flat 302, ${activeTown?.name ?? 'Makthal'}`,
        buyer_phone: buyerPhone || '9876543210',
        service_slot: deliveryMode === 'schedule' ? serviceSlot : undefined,
        notes: instruction,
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
      setPlacedOrder(demoOrder);
      clearCart();
      setDrawerOpen(false);
      return;
    }

    setErrorMsg(null);
    setSubmitting(true);

    const resolvedPhone = buyerPhone || profile?.phone || '';
    const v2Payload = {
      p_town_id: shop.townId,
      p_primary_shop_id: shop.id,
      p_payment_method: paymentMethod,
      p_delivery_address: deliveryAddress,
      p_delivery_lat: userCoords?.lat ?? activeTown?.center_lat ?? 16.4937,
      p_delivery_lng: userCoords?.lng ?? activeTown?.center_lng ?? 77.5236,
      p_buyer_phone: resolvedPhone,
      p_items: items.map((item) => ({
        listing_id: item.listingId,
        qty: item.qty,
        variant_id: item.variantId ?? null,
        service_slug: item.serviceSlug ?? 'grocery',
        shop_id: item.shopId ?? shop.id,
      })),
      p_notes: instruction || null,
    };

    const { data: v2Data, error: v2Error } = await getSupabaseClient().rpc(
      'create_order_atomic_v2',
      v2Payload,
    );

    if (!v2Error && v2Data) {
      const created = v2Data as { id: string; order_number: string; total_paise: number; delivery_fee_paise: number; subtotal_paise: number };
      setSubmitting(false);
      if (saveAddressChecked && user?.id) {
        void orderRepository.saveAddress(user.id, {
          label: addressLabel,
          addressLine: deliveryAddress,
          phone: resolvedPhone,
          isDefault: savedAddresses.length === 0,
        });
      }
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
      void analyticsTracker.track('order_placed', {
        userId: user!.id,
        townId: shop.townId,
        entityId: created.id,
        metadata: { total_paise: created.total_paise, payment_method: paymentMethod },
      });
      return;
    }

    // Fallback to v1 RPC if migration 009 has not been executed yet
    if (v2Error && v2Error.code !== 'PGRST202') {
      setSubmitting(false);
      setErrorMsg(v2Error.message);
      return;
    }

    const res = await orderRepository.createOrderAtomic({
      townId: shop.townId,
      shopId: shop.id,
      items: items.map((item) => ({ listing_id: item.listingId, qty: item.qty })),
      paymentMethod,
      deliveryAddress,
      buyerPhone: resolvedPhone,
      deliveryLat: userCoords?.lat,
      deliveryLng: userCoords?.lng,
      serviceSlot: totals.hasServiceItem || deliveryMode === 'schedule' ? serviceSlot : undefined,
      notes: instruction || undefined,
      idempotencyKey,
    });

    setSubmitting(false);

    if (!res.ok) {
      setErrorMsg(res.error.message);
      return;
    }

    if (saveAddressChecked && user?.id) {
      void orderRepository.saveAddress(user.id, {
        label: addressLabel,
        addressLine: deliveryAddress,
        phone: resolvedPhone,
        isDefault: savedAddresses.length === 0,
      });
    }

    setPlacedOrder(res.value);
    clearCart();
    setDrawerOpen(false);
    void analyticsTracker.track('order_placed', {
      userId: user!.id,
      townId: shop.townId,
      entityId: res.value.id,
      metadata: { total_paise: res.value.total_paise, payment_method: paymentMethod },
    });
  };

  if (placedOrder) {
    const shopWhatsapp = placedOrder.shop?.phone_whatsapp ?? shop?.phoneWhatsapp ?? '';
    const shopName = placedOrder.shop?.name ?? shop?.name ?? 'OoruLo Store';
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
        className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-0 sm:items-center sm:p-4"
      >
        <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={resetAndClose}
              aria-label="Close order confirmation"
              className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <div className="text-center">
            <div className="relative mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-[#e6f6ec]">
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#144d29] text-white shadow-md">
                <CheckCircle2 className="h-9 w-9" aria-hidden="true" />
              </span>
            </div>

            <h2 className="mt-5 text-xl font-extrabold text-[#144d29]">
              Your Order has been accepted
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
              Order <span className="font-bold text-slate-900">#{placedOrder.order_number}</span>{' '}
              from {shopName} is confirmed for 15-min express delivery.
            </p>
          </div>

          <div className="mt-5 space-y-3.5">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900">{shopName}</span>
                <span className="font-extrabold text-[#16a34a]">
                  {formatPaiseToInr(placedOrder.total_paise)} ({placedOrder.payment_method})
                </span>
              </div>
              {placedOrder.service_slot ? (
                <p className="mt-1 font-medium text-slate-800">
                  Slot: {placedOrder.service_slot}
                </p>
              ) : null}
            </div>

            {placedOrder.payment_method !== 'COD' && upiLinks && upiId ? (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 text-center">
                <p className="text-xs font-bold text-slate-900">
                  Pay {formatPaiseToInr(placedOrder.total_paise)} directly to {shopName}
                </p>
                <div className="mt-3 inline-block rounded-xl bg-white p-3 shadow-xs">
                  <QRCodeSVG value={upiLinks.qrPayload} size={148} />
                </div>
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  <a
                    href={upiLinks.genericUpiLink}
                    className="inline-flex items-center gap-1 rounded-xl bg-[#144d29] px-3 py-2 text-xs font-semibold text-white"
                  >
                    Open UPI App
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopyUpi()}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    {copiedUpi ? 'Copied!' : upiId}
                  </button>
                </div>
                <button
                  type="button"
                  disabled={flaggedPaid}
                  onClick={() => void handleFlagPaid()}
                  className="mt-3 w-full rounded-xl border border-[#144d29] bg-white py-2 text-xs font-semibold text-[#144d29] disabled:opacity-60"
                >
                  {flaggedPaid
                    ? 'Submitted — awaiting payment verification'
                    : 'I initiated payment in my UPI app'}
                </button>
                <p className="mt-1.5 text-[10px] text-slate-500">
                  Opening a UPI app initiates payment; confirmation is finalized upon verification.
                </p>
              </div>
            ) : null}

            {user ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-center">
                <button
                  type="button"
                  onClick={async () => {
                    const res = await notificationProvider.registerDeviceToken(user.id);
                    setPushPromptMsg(
                      res.ok ? 'Order delivery alerts enabled.' : res.error.message,
                    );
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#144d29] hover:underline"
                >
                  <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
                  Enable Live Order &amp; Delivery Alerts
                </button>
                {pushPromptMsg ? (
                  <p className="mt-1 text-[11px] text-slate-600">{pushPromptMsg}</p>
                ) : null}
              </div>
            ) : null}

            <button
              type="button"
              onClick={() => {
                resetAndClose();
                navigate('/orders');
              }}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#144d29] py-3.5 text-sm font-bold text-white shadow-xs hover:bg-[#0f3d20]"
            >
              Track Order Live
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>

            <div className="grid grid-cols-2 gap-2">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white py-2.5 text-xs font-bold text-slate-800"
              >
                <MessageCircle className="h-3.5 w-3.5 text-[#16a34a]" aria-hidden="true" />
                WhatsApp Slip
              </a>
              <Link
                to="/orders"
                onClick={resetAndClose}
                className="flex items-center justify-center rounded-xl border border-slate-200 bg-white py-2.5 text-xs font-bold text-slate-800"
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
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/55 p-0 sm:items-center sm:p-4"
    >
      <div className="flex max-h-[94dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-[#f5faf7] shadow-2xl sm:rounded-3xl">
        {/* Template C Top Header */}
        <header className="flex items-center justify-between border-b border-slate-100 bg-white px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={resetAndClose}
              aria-label="Back from checkout"
              className="flex h-8 w-8 items-center justify-center rounded-full text-slate-700 hover:bg-slate-100"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <div>
              <h2 className="text-base font-extrabold text-slate-900">Checkout</h2>
              <p className="text-[11px] font-medium text-slate-500">
                {totals.itemCount} {totals.itemCount === 1 ? 'Item' : 'Items'} • 15 MINS Delivery
              </p>
            </div>
          </div>

          <span className="rounded-full bg-[#e6f6ec] px-3 py-1 text-xs font-extrabold text-[#144d29]">
            {formatPaiseToInr(grandTotalPaise)}
          </span>
        </header>

        <form
          id="oorulo-checkout-form"
          onSubmit={(e) => void handleCheckout(e)}
          className="flex-1 space-y-3.5 overflow-y-auto p-4"
        >
          {/* Address Card */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#16a34a]" aria-hidden="true" />
                <div>
                  <p className="text-xs font-extrabold text-slate-900">
                    Home • {deliveryAddress}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {activeTown?.name ?? 'Green Park Colony'},{' '}
                    {activeTown?.state ?? 'Telangana'} • Near Main Road
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingAddress((v) => !v)}
                className="shrink-0 text-[11px] font-extrabold tracking-wide text-[#16a34a] hover:underline"
              >
                {editingAddress ? 'DONE' : 'CHANGE'}
              </button>
            </div>

            {editingAddress ? (
              <div className="mt-3 space-y-2 border-t border-slate-100 pt-2.5">
                {savedAddresses.length > 0 ? (
                  <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
                    {savedAddresses.map((addr) => (
                      <div
                        key={addr.id}
                        className="flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px]"
                      >
                        <button type="button" onClick={() => handleSelectSavedAddress(addr)}>
                          <span className="font-bold">{addr.label}: </span>
                          <span className="text-slate-600">{addr.address_line}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteSavedAddress(addr.id)}
                          aria-label={`Delete ${addr.label}`}
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}

                <input
                  type="text"
                  required
                  value={deliveryAddress}
                  onChange={(e) => {
                    setAddressTouched(true);
                    setDeliveryAddress(e.target.value);
                  }}
                  placeholder="House/Flat, Street, Landmark"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium focus:border-[#144d29] focus:outline-none"
                />
                <input
                  type="tel"
                  required
                  value={buyerPhone}
                  onChange={(e) => {
                    setPhoneTouched(true);
                    setBuyerPhone(e.target.value);
                  }}
                  placeholder="10-digit mobile number"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium focus:border-[#144d29] focus:outline-none"
                />
              </div>
            ) : null}

            <div className="mt-2.5 flex items-center gap-1.5 border-t border-slate-100 pt-2 text-[11px] text-slate-600">
              <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              Rider can reach in <span className="font-bold text-slate-900">15 mins</span>
            </div>
          </div>

          {/* Express vs Schedule Later Cards */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setDeliveryMode('express')}
              className={`relative rounded-2xl border p-3 text-left transition ${
                deliveryMode === 'express'
                  ? 'border-[#16a34a] bg-white shadow-2xs'
                  : 'border-slate-200 bg-white/80'
              }`}
            >
              {deliveryMode === 'express' ? (
                <span className="absolute top-2.5 right-2.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#16a34a] text-white">
                  <Check className="h-3 w-3" aria-hidden="true" />
                </span>
              ) : null}
              <p className="flex items-center gap-1 text-xs font-extrabold text-slate-900">
                <Zap className="h-3.5 w-3.5 fill-amber-400 text-amber-500" aria-hidden="true" />
                Express Delivery
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-slate-500">In 15 MINS</p>
              <p className="mt-1 text-[10px] font-bold text-[#16a34a]">
                FREE Delivery • Savings of ₹19
              </p>
            </button>

            <button
              type="button"
              onClick={() => setDeliveryMode('schedule')}
              className={`rounded-2xl border p-3 text-left transition ${
                deliveryMode === 'schedule'
                  ? 'border-[#16a34a] bg-white shadow-2xs'
                  : 'border-slate-200 bg-white/80'
              }`}
            >
              <p className="flex items-center gap-1 text-xs font-extrabold text-slate-900">
                <CalendarClock className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                Schedule Later
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-slate-500">Choose time slot</p>
            </button>
          </div>

          {deliveryMode === 'schedule' ? (
            <select
              aria-label="Choose time slot"
              value={serviceSlot}
              onChange={(e) => setServiceSlot(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-[#144d29] focus:outline-none"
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
            <p className="mb-2 text-xs font-extrabold text-slate-900">Delivery Instructions</p>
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
                        ? 'border-[#16a34a] bg-[#e6f6ec] text-[#144d29]'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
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
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
            <h3 className="text-xs font-extrabold text-slate-900">Select Payment Method</h3>

            <div className="mt-2.5 overflow-hidden rounded-xl border border-slate-200">
              <div className="flex items-center gap-1.5 border-b border-slate-100 bg-slate-50 px-3 py-2 text-[11px] font-bold text-slate-800">
                <Zap className="h-3.5 w-3.5 fill-amber-400 text-amber-500" aria-hidden="true" />
                Instant UPI • One-Tap Pay
              </div>

              <div className="divide-y divide-slate-100">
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
                      className="flex w-full items-center justify-between px-3 py-2.5 text-left hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <span className="flex items-center gap-2.5 text-xs font-bold text-slate-900">
                        <span className={`h-3 w-3 rounded-full ${app.dot}`} />
                        {app.label} {!upiEnabled ? '(Disabled)' : ''}
                      </span>
                      <span
                        className={`flex h-4 w-4 items-center justify-center rounded-full border ${
                          selected
                            ? 'border-[#16a34a] bg-[#16a34a] text-white'
                            : 'border-slate-300 bg-white'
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
                  className="flex w-full items-center justify-between px-3 py-2.5 text-left hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <span className="flex items-center gap-2.5 text-xs font-bold text-slate-900">
                    <QrCode className="h-4 w-4 text-slate-600" aria-hidden="true" />
                    Pay with any UPI App {!upiEnabled ? '(Disabled)' : ''}
                  </span>
                  <span
                    className={`flex h-4 w-4 items-center justify-center rounded-full border ${
                      paymentMethod === 'UPI_QR'
                        ? 'border-[#16a34a] bg-[#16a34a] text-white'
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    {paymentMethod === 'UPI_QR' ? (
                      <Check className="h-3 w-3" aria-hidden="true" />
                    ) : null}
                  </span>
                </button>
              </div>
            </div>

            <p className="mt-3 text-[11px] font-bold text-slate-600">Other Payment Methods</p>
            <div className="mt-1.5 grid grid-cols-1 gap-2">
              <button
                type="button"
                disabled={!codEnabled}
                onClick={() => setPaymentMethod('COD')}
                className={`flex items-center gap-2 rounded-xl border p-2.5 text-left disabled:cursor-not-allowed disabled:opacity-50 ${
                  paymentMethod === 'COD'
                    ? 'border-[#16a34a] bg-[#e6f6ec]'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Wallet className="h-4 w-4 shrink-0 text-slate-700" aria-hidden="true" />
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    Cash on Delivery {!codEnabled ? '(Currently Disabled)' : ''}
                  </p>
                  <p className="text-[10px] text-slate-500">
                    {codEnabled
                      ? 'Pay via cash or UPI at your doorstep'
                      : 'Cash on Delivery has been temporarily disabled by Admin'}
                  </p>
                </div>
              </button>
            </div>
          </div>

          {/* Bill Breakdown */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 text-xs text-slate-600 shadow-2xs">
            <div className="space-y-1.5">
              <div className="flex justify-between">
                <span>Item Subtotal</span>
                <span className="font-semibold text-slate-900">
                  {formatPaiseToInr(totals.subtotalPaise)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Delivery Fee (Flat)</span>
                <span className="font-bold text-[#16a34a]">
                  {formatPaiseToInr(totals.deliveryFeePaise)}
                </span>
              </div>
              {couponDiscountPaise > 0 ? (
                <div className="flex justify-between">
                  <span>Coupon Discount</span>
                  <span className="font-bold text-[#16a34a]">
                    -{formatPaiseToInr(couponDiscountPaise)}
                  </span>
                </div>
              ) : null}
              <div className="flex justify-between border-t border-dashed border-slate-200 pt-2 text-sm font-extrabold text-slate-900">
                <span>Grand Total</span>
                <span>{formatPaiseToInr(grandTotalPaise)}</span>
              </div>
            </div>
          </div>

          {!user && !hasTemplateItems ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-center text-xs text-amber-900">
              Sign in with your mobile or email to place live orders.{' '}
              <button
                type="button"
                onClick={() => openAuthModal('signin')}
                className="font-extrabold text-[#144d29] underline"
              >
                Sign In
              </button>
            </div>
          ) : null}

          {errorMsg ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              {errorMsg}
            </div>
          ) : null}
        </form>

        {/* Sticky Bottom Pay Bar */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-white px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <div>
            <p className="text-[11px] font-medium text-slate-500">To Pay</p>
            <p className="text-lg font-extrabold leading-tight text-slate-900">
              {formatPaiseToInr(grandTotalPaise)}
            </p>
            <p className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[#16a34a]">
              View detailed bill <ChevronDown className="h-3 w-3" aria-hidden="true" />
            </p>
          </div>

          <button
            type="submit"
            form="oorulo-checkout-form"
            disabled={isSubmitting || !totals.minOrderMet}
            className="flex flex-col items-center justify-center rounded-2xl bg-[#144d29] px-5 py-2.5 text-white shadow-md transition hover:bg-[#0f3d20] disabled:opacity-50"
          >
            <span className="inline-flex items-center gap-1.5 text-sm font-extrabold">
              {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
              {paymentMethod === 'COD'
                ? `Place Order ${formatPaiseToInr(grandTotalPaise)}`
                : `Pay ${formatPaiseToInr(grandTotalPaise)} via UPI`}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="inline-flex items-center gap-1 text-[9px] font-bold tracking-wide text-emerald-100">
              <Lock className="h-2.5 w-2.5" aria-hidden="true" />
              100% SECURE PAYMENTS • <ShieldCheck className="h-2.5 w-2.5" aria-hidden="true" />
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
