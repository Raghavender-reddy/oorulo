import { Clock, MapPin, Plus, Trash2 } from 'lucide-react';
import type { BuyerAddress } from '@/entities/order';
import { LocationPickerMap } from '@/features/geo-map/ui/LocationPickerMap';

export type AddressMode = 'summary' | 'list' | 'form';

export type AddressLabel = 'Home' | 'Work' | 'Other';

export type AddressFieldErrors = Partial<
  Record<'house' | 'street' | 'name' | 'phone' | 'pin', string>
>;

export interface AddressFormValues {
  readonly label: AddressLabel;
  readonly house: string;
  readonly street: string;
  readonly landmark: string;
  readonly name: string;
  readonly phone: string;
}

export type PinStatus = 'idle' | 'checking' | 'ok' | 'far' | 'error';

export interface CheckoutAddressSectionProps {
  readonly mode: AddressMode;
  readonly onModeChange: (mode: AddressMode) => void;
  readonly saved: readonly BuyerAddress[];
  readonly selected: BuyerAddress | null;
  readonly onSelect: (address: BuyerAddress) => void;
  readonly onDelete: (addressId: string) => void;
  readonly form: AddressFormValues;
  readonly onFormChange: (next: AddressFormValues) => void;
  readonly forSomeoneElse: boolean;
  readonly onForSomeoneElseChange: (value: boolean) => void;
  readonly errors: AddressFieldErrors;
  readonly pin: { readonly lat: number; readonly lng: number } | null;
  readonly pinCenter: { readonly lat: number; readonly lng: number };
  readonly pinStatus: PinStatus;
  readonly onPinChange: (pin: { lat: number; lng: number }) => void;
  readonly hubName?: string | null;
  /** An older saved address has no map point yet: ask for it before the order. */
  readonly needsPin: boolean;
  readonly upgradePin: { readonly lat: number; readonly lng: number } | null;
  readonly onUpgradePinChange: (pin: { lat: number; lng: number }) => void;
}

const inputClass =
  'w-full rounded-xl border border-line px-3 py-2 text-xs font-medium focus:border-[var(--color-brand)] focus:outline-none';
const errorInputClass =
  'w-full rounded-xl border border-error px-3 py-2 text-xs font-medium focus:border-error focus:outline-none';

function FieldError({ message }: { readonly message?: string }) {
  return message ? (
    <p role="alert" className="m-0 mt-1 text-[11px] font-bold text-error">
      {message}
    </p>
  ) : null;
}

function describe(address: BuyerAddress): string {
  return [address.address_line, address.landmark].filter(Boolean).join(', ');
}

/**
 * The only place the customer types an address. Saved addresses are picked, never retyped;
 * a new one is added once, saved, and becomes the default. Ordering for someone else is
 * a new address with the receiver's name, phone and a pin on the map.
 */
export function CheckoutAddressSection(props: CheckoutAddressSectionProps) {
  const {
    mode,
    onModeChange,
    saved,
    selected,
    onSelect,
    onDelete,
    form,
    onFormChange,
    forSomeoneElse,
    onForSomeoneElseChange,
    errors,
    pin,
    pinCenter,
    pinStatus,
    onPinChange,
    hubName,
    needsPin,
    upgradePin,
    onUpgradePinChange,
  } = props;

  const patch = (partial: Partial<AddressFormValues>) => onFormChange({ ...form, ...partial });
  const place = hubName?.trim() || 'the town';

  return (
    <div className="rounded-2xl border border-line bg-white p-3.5 shadow-2xs">
      {mode === 'summary' && selected ? (
        <>
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-cta)]" aria-hidden="true" />
              <div>
                <p className="m-0 text-xs font-extrabold text-ink">
                  {selected.label}
                  {selected.receiver_name ? ` • ${selected.receiver_name}` : ''}
                </p>
                <p className="mt-0.5 mb-0 text-[11px] text-muted">{describe(selected)}</p>
                <p className="mt-0.5 mb-0 text-[11px] text-muted">{selected.phone}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onModeChange('list')}
              className="shrink-0 text-[11px] font-extrabold tracking-wide text-[var(--color-cta)] hover:underline"
            >
              CHANGE
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              onForSomeoneElseChange(true);
              onModeChange('form');
            }}
            className="mt-2.5 border-t border-line pt-2 text-left text-[12px] font-bold text-[var(--color-brand)]"
          >
            Ordering for someone else? Add their address
          </button>
          {needsPin ? (
            <div className="mt-2.5 space-y-2 border-t border-line pt-2">
              <p className="m-0 text-[11px] font-bold text-ink">
                Place the pin on this address once, so the rider finds the door
              </p>
              <LocationPickerMap
                lat={upgradePin?.lat ?? pinCenter.lat}
                lng={upgradePin?.lng ?? pinCenter.lng}
                onChange={(next) => onUpgradePinChange({ lat: next.lat, lng: next.lng })}
              />
              <FieldError message={errors.pin} />
            </div>
          ) : null}
        </>
      ) : null}

      {mode === 'list' ? (
        <div className="space-y-2">
          <p className="m-0 text-xs font-extrabold text-ink">Choose delivery address</p>
          {saved.map((addr) => (
            <div
              key={addr.id}
              className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 ${
                selected?.id === addr.id ? 'border-[var(--color-cta)] bg-tint' : 'border-line bg-white'
              }`}
            >
              <button type="button" onClick={() => onSelect(addr)} className="min-w-0 flex-1 text-left">
                <span className="block text-[12px] font-extrabold text-ink">
                  {addr.label}
                  {addr.is_default ? ' • Default' : ''}
                </span>
                <span className="block text-[11px] text-muted">{describe(addr)}</span>
              </button>
              <button
                type="button"
                onClick={() => onDelete(addr.id)}
                aria-label={`Delete ${addr.label}`}
                className="mt-0.5 text-muted hover:text-error"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => {
              onForSomeoneElseChange(false);
              onModeChange('form');
            }}
            className="inline-flex items-center gap-1.5 text-[12px] font-extrabold text-[var(--color-brand)]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add new address
          </button>
        </div>
      ) : null}

      {mode === 'form' ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="m-0 text-xs font-extrabold text-ink">
              {forSomeoneElse ? 'Receiver’s address' : 'Add delivery address'}
            </p>
            {saved.length > 0 ? (
              <button
                type="button"
                onClick={() => onModeChange(selected ? 'summary' : 'list')}
                className="text-[11px] font-extrabold tracking-wide text-[var(--color-cta)] hover:underline"
              >
                CANCEL
              </button>
            ) : null}
          </div>

          <label className="flex items-center gap-2 text-[12px] font-bold text-ink">
            <input
              type="checkbox"
              checked={forSomeoneElse}
              onChange={(e) => onForSomeoneElseChange(e.target.checked)}
            />
            I am ordering for someone else
          </label>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <input
                type="text"
                value={form.house}
                onChange={(e) => patch({ house: e.target.value })}
                placeholder="House / flat no"
                aria-label="House or flat number"
                aria-invalid={Boolean(errors.house)}
                className={errors.house ? errorInputClass : inputClass}
              />
              <FieldError message={errors.house} />
            </div>
            <div>
              <input
                type="text"
                value={form.street}
                onChange={(e) => patch({ street: e.target.value })}
                placeholder="Street / colony"
                aria-label="Street or colony"
                aria-invalid={Boolean(errors.street)}
                className={errors.street ? errorInputClass : inputClass}
              />
              <FieldError message={errors.street} />
            </div>
          </div>
          <input
            type="text"
            value={form.landmark}
            onChange={(e) => patch({ landmark: e.target.value })}
            placeholder="Landmark (optional)"
            aria-label="Landmark"
            className={inputClass}
          />
          <div className="grid grid-cols-2 gap-2">
            <div>
              <input
                type="text"
                value={form.name}
                onChange={(e) => patch({ name: e.target.value })}
                placeholder={forSomeoneElse ? 'Receiver name' : 'Your name'}
                aria-label={forSomeoneElse ? 'Receiver name' : 'Your name'}
                aria-invalid={Boolean(errors.name)}
                className={errors.name ? errorInputClass : inputClass}
              />
              <FieldError message={errors.name} />
            </div>
            <div>
              <input
                type="tel"
                inputMode="numeric"
                value={form.phone}
                onChange={(e) => patch({ phone: e.target.value.replace(/\D/g, '') })}
                placeholder={forSomeoneElse ? 'Receiver mobile' : 'Mobile number'}
                aria-label={forSomeoneElse ? 'Receiver mobile number' : 'Mobile number'}
                aria-invalid={Boolean(errors.phone)}
                className={errors.phone ? errorInputClass : inputClass}
              />
              <FieldError message={errors.phone} />
            </div>
          </div>

          {!forSomeoneElse ? (
            <div className="flex items-center gap-2" role="group" aria-label="Save address as">
              <span className="text-[11px] font-bold text-muted">Save as</span>
              {(['Home', 'Work', 'Other'] as const).map((label) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => patch({ label })}
                  className={`rounded-full border px-3 py-1 text-[11px] font-extrabold ${
                    form.label === label
                      ? 'border-[var(--color-cta)] bg-tint text-[var(--color-brand)]'
                      : 'border-line bg-white text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}

          <div className="space-y-2">
            <p className="m-0 text-[11px] font-bold text-ink">
              {forSomeoneElse
                ? `Pin the house on the map (${place})`
                : 'Move the pin to your door'}
            </p>
            <LocationPickerMap
              lat={pin?.lat ?? pinCenter.lat}
              lng={pin?.lng ?? pinCenter.lng}
              onChange={(next) => onPinChange({ lat: next.lat, lng: next.lng })}
            />
            <FieldError message={errors.pin} />
            {pinStatus === 'checking' ? (
              <p className="m-0 text-[11px] font-bold text-muted">Checking this place…</p>
            ) : null}
            {pinStatus === 'ok' ? (
              <p className="m-0 text-[11px] font-bold text-[var(--color-brand)]">We deliver here.</p>
            ) : null}
            {pinStatus === 'far' ? (
              <p role="alert" className="m-0 text-[11px] font-bold text-error">
                This place is outside our delivery area. Move the pin closer to {place}.
              </p>
            ) : null}
            {pinStatus === 'error' ? (
              <p role="alert" className="m-0 text-[11px] font-bold text-error">
                Could not check this place. Try again.
              </p>
            ) : null}
            {forSomeoneElse ? (
              <p className="m-0 text-[11px] text-muted">
                The rider will call the receiver. The receiver pays cash or UPI at the door.
              </p>
            ) : (
              <p className="m-0 text-[11px] text-muted">We save this address and use it next time.</p>
            )}
          </div>
        </div>
      ) : null}

      <div className="mt-2.5 flex items-center gap-1.5 border-t border-line pt-2 text-[11px] text-muted">
        <Clock className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
        Rider can reach in <span className="font-bold text-ink">15 mins</span>
      </div>
    </div>
  );
}
