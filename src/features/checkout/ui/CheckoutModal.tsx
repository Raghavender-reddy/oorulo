import {
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  MapPin,
  MessageCircle,
  QrCode,
  Smartphone,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { BuyerAddress, Order, PaymentMethod } from '@/entities/order';
import { useAuth } from '@/features/auth';
import { computeCartTotals, useCartStore } from '@/features/cart';
import { useTownContext } from '@/features/town-discovery';
import { analyticsTracker, orderRepository, paymentGateway } from '@/shared/config/container';
import { formatPaiseToInr } from '@/shared/lib/format';

const SERVICE_SLOTS = [
  'Today, 9:00 AM – 12:00 PM',
  'Today, 12:00 PM – 4:00 PM',
  'Today, 4:00 PM – 8:00 PM',
  'Tomorrow, 9:00 AM – 12:00 PM',
];

export interface CheckoutModalProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
}

export function CheckoutModal({ isOpen, onClose }: CheckoutModalProps) {
  const { user, profile, openAuthModal } = useAuth();
  const { userCoords } = useTownContext();
  const { shop, items, clearCart, setDrawerOpen } = useCartStore();
  const totals = computeCartTotals(items, shop);

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('COD');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [addressTouched, setAddressTouched] = useState(false);
  const [buyerPhone, setBuyerPhone] = useState(profile?.phone ?? '');
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [savedAddresses, setSavedAddresses] = useState<BuyerAddress[]>([]);
  const [saveAddressChecked, setSaveAddressChecked] = useState(false);
  const [addressLabel, setAddressLabel] = useState('Home');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => crypto.randomUUID());
  const [serviceSlot, setServiceSlot] = useState(SERVICE_SLOTS[0] ?? 'Today, 9:00 AM – 12:00 PM');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [placedOrder, setPlacedOrder] = useState<Order | null>(null);
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [flaggedPaid, setFlaggedPaid] = useState(false);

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
      if (primary && !addressTouched && !deliveryAddress) {
        setDeliveryAddress(primary.address_line);
        if (!phoneTouched && primary.phone) {
          setBuyerPhone(primary.phone);
        }
      }
    });

    return () => {
      active = false;
    };
  }, [isOpen, user?.id, addressTouched, deliveryAddress, phoneTouched]);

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
  };

  const handleDeleteSavedAddress = async (addressId: string) => {
    const res = await orderRepository.deleteAddress(addressId);
    if (res.ok) {
      setSavedAddresses((prev) => prev.filter((a) => a.id !== addressId));
    }
  };

  if (!user) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
      >
        <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-xl">
          <h2 className="text-base font-bold text-slate-900">Sign in to place your order</h2>
          <p className="mt-1.5 text-xs text-slate-600">
            Register or sign in so the shop can confirm your order and send live updates.
          </p>
          <div className="mt-5 flex gap-2">
            <button
              type="button"
              onClick={resetAndClose}
              className="flex-1 rounded-xl border border-slate-300 py-2.5 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                resetAndClose();
                openAuthModal('signin');
              }}
              className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-xs font-semibold text-white"
            >
              Sign In
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleCheckout = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!shop || items.length === 0) {
      return;
    }

    setErrorMsg(null);
    setSubmitting(true);

    const resolvedPhone = buyerPhone || profile?.phone || '';

    const res = await orderRepository.createOrderAtomic({
      townId: shop.townId,
      shopId: shop.id,
      items: items.map((item) => ({ listing_id: item.listingId, qty: item.qty })),
      paymentMethod,
      deliveryAddress,
      buyerPhone: resolvedPhone,
      deliveryLat: userCoords?.lat,
      deliveryLng: userCoords?.lng,
      serviceSlot: totals.hasServiceItem ? serviceSlot : undefined,
      notes: notes || undefined,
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
      userId: user.id,
      townId: shop.townId,
      entityId: res.value.id,
      metadata: { total_paise: res.value.total_paise, payment_method: paymentMethod },
    });
  };

  if (placedOrder) {
    const shopWhatsapp = placedOrder.shop?.phone_whatsapp ?? shop?.phoneWhatsapp ?? '';
    const shopName = placedOrder.shop?.name ?? shop?.name ?? 'Shop';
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

          {/* Celebration Order Accepted Hero matching UI Kit */}
          <div className="text-center">
            <div className="relative mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-[#53B175]/12">
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#53B175] text-white shadow-md">
                <CheckCircle2 className="h-9 w-9" aria-hidden="true" />
              </span>
              <span className="absolute top-1 left-2 h-2.5 w-2.5 rounded-full bg-amber-400" />
              <span className="absolute right-1 bottom-2 h-2 w-2 rounded-full bg-rose-400" />
              <span className="absolute top-3 right-2 h-2 w-2 rounded-full bg-sky-400" />
            </div>

            <h2 className="mt-5 text-xl font-extrabold text-[#181725]">
              Your Order has been accepted
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[#7C7C7C]">
              Order <span className="font-bold text-[#181725]">{placedOrder.order_number}</span>{' '}
              from {shopName} has been placed and is on its way to being processed.
            </p>
          </div>

          <div className="mt-5 space-y-3.5">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#181725]">{shopName}</span>
                <span className="font-extrabold text-[#53B175]">
                  {formatPaiseToInr(placedOrder.total_paise)} ({placedOrder.payment_method})
                </span>
              </div>
              {placedOrder.service_slot ? (
                <p className="mt-1 font-medium text-slate-800">
                  Service Slot: {placedOrder.service_slot}
                </p>
              ) : null}
            </div>

            {placedOrder.payment_method !== 'COD' && upiLinks && upiId ? (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 text-center">
                <p className="text-xs font-bold text-[#181725]">
                  Pay {formatPaiseToInr(placedOrder.total_paise)} directly to {shopName}
                </p>
                <div className="mt-3 inline-block rounded-xl bg-white p-3 shadow-xs">
                  <QRCodeSVG value={upiLinks.qrPayload} size={148} />
                </div>

                <div className="mt-3 flex items-center justify-center gap-2">
                  <code className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800">
                    {upiId}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyUpi()}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white"
                  >
                    {copiedUpi ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedUpi ? 'Copied' : 'Copy UPI ID'}
                  </button>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2">
                  <a
                    href={upiLinks.gpayLink}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50"
                  >
                    GPay <ExternalLink className="h-3 w-3" />
                  </a>
                  <a
                    href={upiLinks.phonepeLink}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50"
                  >
                    PhonePe <ExternalLink className="h-3 w-3" />
                  </a>
                </div>

                {!upiLinks.isIos ? (
                  <a
                    href={upiLinks.genericUpiLink}
                    className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#53B175] py-2.5 text-xs font-semibold text-white hover:bg-[#429a63]"
                  >
                    <Smartphone className="h-3.5 w-3.5" />
                    Open Any UPI App
                  </a>
                ) : null}

                <button
                  type="button"
                  disabled={flaggedPaid}
                  onClick={() => void handleFlagPaid()}
                  className="mt-2 w-full rounded-xl border border-[#53B175] bg-white py-2 text-xs font-semibold text-[#53B175] disabled:opacity-60"
                >
                  {flaggedPaid ? 'Payment Marked for Seller Verification ✓' : "I've Paid via UPI"}
                </button>
              </div>
            ) : null}

            <Link
              to="/orders"
              onClick={resetAndClose}
              className="flex w-full items-center justify-center rounded-2xl bg-[#53B175] py-3.5 text-sm font-bold text-white shadow-xs transition hover:bg-[#429a63]"
            >
              Track Order
            </Link>

            <a
              href={whatsappUrl}
              target="_blank"
              rel="noreferrer"
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-3 text-xs font-bold text-[#181725] hover:bg-slate-50"
            >
              <MessageCircle className="h-4 w-4 text-[#53B175]" aria-hidden="true" />
              Send Order Slip on WhatsApp
            </a>

            <button
              type="button"
              onClick={resetAndClose}
              className="w-full py-2 text-center text-xs font-bold text-[#181725] hover:underline"
            >
              Back to home
            </button>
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
      <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">Checkout • {shop.name}</h2>
            <p className="text-xs text-slate-500">
              {totals.itemCount} item{totals.itemCount === 1 ? '' : 's'} • Total{' '}
              {formatPaiseToInr(totals.totalPaise)}
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Close checkout"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={(e) => void handleCheckout(e)} className="mt-4 space-y-3.5">
          {savedAddresses.length > 0 ? (
            <div>
              <span className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-slate-700">
                <MapPin className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                Saved Addresses
              </span>
              <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
                {savedAddresses.map((addr) => {
                  const selected = deliveryAddress.trim() === addr.address_line.trim();
                  return (
                    <div
                      key={addr.id}
                      className={`flex shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs ${
                        selected
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                          : 'border-slate-200 bg-slate-50 text-slate-700'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectSavedAddress(addr)}
                        className="text-left"
                      >
                        <span className="font-bold">{addr.label}</span>
                        <span className="ml-1.5 max-w-[140px] truncate text-[11px] text-slate-500">
                          {addr.address_line}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteSavedAddress(addr.id)}
                        aria-label={`Delete ${addr.label} address`}
                        className="rounded p-0.5 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
          {totals.hasServiceItem ? (
            <div>
              <label
                htmlFor="checkout-slot"
                className="flex items-center gap-1.5 text-xs font-semibold text-slate-700"
              >
                <CalendarClock className="h-3.5 w-3.5 text-emerald-600" />
                Preferred Service Visit Slot *
              </label>
              <select
                id="checkout-slot"
                value={serviceSlot}
                onChange={(e) => setServiceSlot(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
              >
                {SERVICE_SLOTS.map((slot) => (
                  <option key={slot} value={slot}>
                    {slot}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div>
            <label htmlFor="checkout-address" className="block text-xs font-semibold text-slate-700">
              {totals.hasServiceItem ? 'Service Address & Landmark *' : 'Delivery Address *'}
            </label>
            <textarea
              id="checkout-address"
              required
              rows={2}
              value={deliveryAddress}
              onChange={(e) => {
                setAddressTouched(true);
                setDeliveryAddress(e.target.value);
              }}
              placeholder="House no., street, colony, landmark"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            />
            {user ? (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={saveAddressChecked}
                    onChange={(e) => setSaveAddressChecked(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  Save address for faster checkout
                </label>
                {saveAddressChecked ? (
                  <select
                    aria-label="Address label"
                    value={addressLabel}
                    onChange={(e) => setAddressLabel(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                  >
                    <option value="Home">Home</option>
                    <option value="Work">Work</option>
                    <option value="Other">Other</option>
                  </select>
                ) : null}
              </div>
            ) : null}
          </div>

          <div>
            <label htmlFor="checkout-phone" className="block text-xs font-semibold text-slate-700">
              Contact Phone *
            </label>
            <input
              id="checkout-phone"
              type="tel"
              required
              value={buyerPhone}
              onChange={(e) => {
                setPhoneTouched(true);
                setBuyerPhone(e.target.value);
              }}
              placeholder="98XXXXXXXX"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
            />
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700">Payment Method</span>
            <div className="mt-1.5 grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setPaymentMethod('COD')}
                className={`flex flex-col items-center gap-1 rounded-xl border p-2.5 text-xs font-semibold ${
                  paymentMethod === 'COD'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 text-slate-700'
                }`}
              >
                <Wallet className="h-4 w-4" />
                Cash / COD
              </button>
              <button
                type="button"
                disabled={!shop.upiId}
                onClick={() => setPaymentMethod('UPI_INTENT')}
                className={`flex flex-col items-center gap-1 rounded-xl border p-2.5 text-xs font-semibold disabled:opacity-40 ${
                  paymentMethod === 'UPI_INTENT'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 text-slate-700'
                }`}
              >
                <Smartphone className="h-4 w-4" />
                UPI App
              </button>
              <button
                type="button"
                disabled={!shop.upiId}
                onClick={() => setPaymentMethod('UPI_QR')}
                className={`flex flex-col items-center gap-1 rounded-xl border p-2.5 text-xs font-semibold disabled:opacity-40 ${
                  paymentMethod === 'UPI_QR'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 text-slate-700'
                }`}
              >
                <QrCode className="h-4 w-4" />
                UPI QR
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="checkout-notes" className="block text-xs font-semibold text-slate-700">
              Notes (Optional)
            </label>
            <input
              id="checkout-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Call on arrival / issue description"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            />
          </div>

          {errorMsg ? (
            <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4 text-center">
              <p className="text-sm font-extrabold text-[#181725]">Oops! Order Failed</p>
              <p className="mt-1 text-xs text-rose-700">{errorMsg}</p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => setErrorMsg(null)}
                  className="flex-1 rounded-xl bg-[#53B175] py-2 text-xs font-bold text-white"
                >
                  Please Try Again
                </button>
                <button
                  type="button"
                  onClick={resetAndClose}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700"
                >
                  Back to home
                </button>
              </div>
            </div>
          ) : null}

          <button
            type="submit"
            disabled={isSubmitting || !totals.minOrderMet}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#53B175] py-3.5 text-sm font-bold text-white shadow-xs transition hover:bg-[#429a63] disabled:opacity-60"
          >
            {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {totals.hasServiceItem
              ? `Confirm Booking • ${formatPaiseToInr(totals.totalPaise)}`
              : `Place Order • ${formatPaiseToInr(totals.totalPaise)}`}
          </button>
        </form>
      </div>
    </div>
  );
}
