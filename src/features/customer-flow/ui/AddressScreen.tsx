import {
  Clock,
  Loader2,
  MapPin,
  Navigation,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Town } from '@/entities/town';
import { useAuth } from '@/features/auth';
import {
  isValidAddress,
  isValidPhone,
  normalizePhone,
} from '@/features/checkout/model/checkoutRules';
import { CheckoutModal } from '@/features/checkout';
import { orderRepository } from '@/shared/config/container';
import { getFreshDeviceFix } from '@/shared/lib/deviceLocation';
import { isSupabaseConfigured, getSupabaseClient } from '@/shared/lib/supabase';
import {
  CustomerScreen,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
} from './kit';

/**
 * Address screen (template 12): capture / confirm the delivery drop point,
 * then hand off to the payment checkout modal.
 */
export function AddressScreen({ town }: { readonly town: Town }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [locating, setLocating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [addressLine, setAddressLine] = useState('');
  const [landmark, setLandmark] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');

  const saveAddress = async () => {
    setErrorMsg(null);
    if (!isValidAddress(addressLine)) {
      setErrorMsg('Please enter a full address (house, street, landmark).');
      return;
    }
    if (!isValidPhone(phone)) {
      setErrorMsg('Enter a valid 10-digit mobile number.');
      return;
    }

    setSubmitting(true);
    try {
      if (user && isSupabaseConfigured()) {
        const res = await orderRepository.saveAddress(user.id, {
          label: 'Home',
          addressLine,
          landmark: landmark || undefined,
          phone: normalizePhone(phone),
          isDefault: true,
        });
        if (!res.ok) {
          setErrorMsg(res.error.message);
          setSubmitting(false);
          return;
        }
      }
    } finally {
      setSubmitting(false);
    }

    setCheckoutOpen(true);
  };

  const useMyLocation = async () => {
    setLocating(true);
    setErrorMsg(null);
    try {
      const result = await getFreshDeviceFix();
      if (!result.ok) {
        setErrorMsg(result.message);
        setLocating(false);
        return;
      }
      const { lat, lng } = result.value;
      const client = getSupabaseClient();
      const { data: nearest } = await client.rpc('resolve_nearest_town', {
        p_lat: lat,
        p_lng: lng,
      });
      setLocating(false);
      const townSlug = (nearest as { slug?: string } | null)?.slug;
      if (townSlug) {
        navigate(`/t/${townSlug}`, { replace: true });
      }
    } catch {
      setErrorMsg('Could not determine your location. Type your address instead.');
      setLocating(false);
    }
  };

  return (
    <CustomerScreen>
      <ScreenHeader
        title="Delivery address"
        onBack={() => navigate(`/t/${town.slug}/cart`)}
      />

      <div className="space-y-4 px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MapPin className="h-5 w-5 shrink-0 text-brand" aria-hidden="true" />
            <span className="text-[13px] font-extrabold text-ink">You</span>
          </div>
          <button
            type="button"
            disabled={locating}
            onClick={useMyLocation}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-extrabold ${
              locating
                ? 'border-line bg-white text-muted'
                : 'border-brand bg-tint text-brand'
            }`}
          >
            {locating ? (
              <Navigation className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <MapPin className="h-4 w-4" aria-hidden="true" />
            )}
            Use my location
          </button>
        </div>

        {errorMsg ? (
          <div className="rounded-xl border border-error/25 bg-error-bg px-3 py-2 text-[11px] font-bold text-error">
            {errorMsg}
          </div>
        ) : null}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void saveAddress();
          }}
          className="space-y-3 rounded-2xl border border-line bg-white p-4"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-[10px] font-extrabold tracking-wide text-muted uppercase">
                House / flat no
              </p>
              <input
                type="text"
                value={addressLine}
                onChange={(e) => setAddressLine(e.target.value)}
                placeholder="House / flat no"
                className="w-full rounded-xl border border-line px-3 py-2 text-xs font-medium text-ink focus:border-brand focus:outline-none"
              />
            </div>
            <div>
              <p className="text-[10px] font-extrabold tracking-wide text-muted uppercase">
                Street / colony
              </p>
              <input
                type="text"
                value={landmark}
                onChange={(e) => setLandmark(e.target.value)}
                placeholder="Street / colony"
                className="w-full rounded-xl border border-line px-3 py-2 text-xs font-medium text-ink focus:border-brand focus:outline-none"
              />
            </div>
          </div>

          <div>
            <p className="text-[10px] font-extrabold tracking-wide text-muted uppercase">
              Landmark
            </p>
            <input
              type="text"
              value={landmark}
              onChange={(e) => setLandmark(e.target.value)}
              placeholder="Nearby landmark (optional)"
              className="w-full rounded-xl border border-line px-3 py-2 text-xs font-medium text-ink focus:border-brand focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-[10px] font-extrabold tracking-wide text-muted uppercase">
                Name
              </p>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Name"
                className="w-full rounded-xl border border-line px-3 py-2 text-xs font-medium text-ink focus:border-brand focus:outline-none"
              />
            </div>
            <div>
              <p className="text-[10px] font-extrabold tracking-wide text-muted uppercase">
                Phone
              </p>
              <input
                type="tel"
                inputMode="numeric"
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
                placeholder="10-digit mobile number"
                className="w-full rounded-xl border border-line px-3 py-2 text-xs font-medium text-ink focus:border-brand focus:outline-none"
              />
            </div>
          </div>
        </form>

        <div className="mt-2 flex items-center gap-2 text-[11px] text-muted">
          <Clock className="h-4 w-4" aria-hidden="true" />
          <span>Rider can reach in 15 mins</span>
        </div>

        <div className="space-y-2">
          <PrimaryButton disabled={submitting} onClick={() => void saveAddress()}>
            {submitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              'Save and continue'
            )}
          </PrimaryButton>
          <SecondaryButton onClick={() => navigate(`/t/${town.slug}`)}>
            Back to store
          </SecondaryButton>
        </div>
      </div>

      <CheckoutModal
        isOpen={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        initialAddress={{ addressLine, phone }}
        onOrderPlaced={() => {
          setCheckoutOpen(false);
          navigate(`/orders`, { replace: true });
        }}
      />
    </CustomerScreen>
  );
}
