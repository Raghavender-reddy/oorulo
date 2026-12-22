import { MapPin } from 'lucide-react';
import { useState } from 'react';
import { LocationPickerMap } from '@/features/geo-map/ui/LocationPickerMap';
import { CustomerScreen, PrimaryButton, ScreenHeader } from './kit';

export interface LocPickScreenProps {
  readonly townName?: string | null;
  /** Where the map opens: the town hub. */
  readonly center: { readonly lat: number; readonly lng: number };
  readonly checking?: boolean;
  readonly errorMessage?: string | null;
  readonly onBack: () => void;
  readonly onConfirm: (place: {
    readonly lat: number;
    readonly lng: number;
    readonly label: string | null;
  }) => void;
}

/**
 * R_LocPick: choose a place in the town on the map, without using GPS.
 * Used when the customer is elsewhere and orders for someone in the town.
 */
export function LocPickScreen({
  townName,
  center,
  checking = false,
  errorMessage = null,
  onBack,
  onConfirm,
}: LocPickScreenProps) {
  const name = townName?.trim() || 'town';
  const [pin, setPin] = useState({ lat: center.lat, lng: center.lng });
  const [label, setLabel] = useState<string | null>(null);

  return (
    <CustomerScreen>
      <div className="md:mx-auto md:max-w-5xl md:px-6 md:py-6">
        <ScreenHeader
          title={`Deliver to a place in ${name}`}
          subtitle="Move the pin to the house"
          onBack={onBack}
        />
        <div className="space-y-3 px-4 py-3 md:px-0 md:py-6">
        <div className="space-y-3 md:grid md:grid-cols-[minmax(0,1.4fr)_minmax(280px,0.9fr)] md:items-start md:gap-6 md:space-y-0">
          <LocationPickerMap
            lat={pin.lat}
            lng={pin.lng}
            onChange={(next) => {
              setPin({ lat: next.lat, lng: next.lng });
              setLabel(next.suggestedAddress ?? null);
            }}
          />

          <div className="space-y-3 md:rounded-2xl md:border md:border-line md:bg-white md:p-5 md:shadow-sm">
            <div className="flex items-start gap-2 rounded-2xl border border-line bg-white p-3 md:bg-bg">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
              <p className="m-0 text-[13px] font-semibold text-ink">
                {label ?? 'Pin placed on the map'}
              </p>
            </div>

            {errorMessage ? (
              <div
                role="alert"
                className="rounded-xl border border-error/25 bg-error-bg px-3 py-2 text-[12px] font-bold text-error"
              >
                {errorMessage}
              </div>
            ) : null}

            <PrimaryButton
              disabled={checking}
              onClick={() => onConfirm({ lat: pin.lat, lng: pin.lng, label })}
            >
              {checking ? 'Checking…' : 'Confirm this place'}
            </PrimaryButton>
          </div>
        </div>
      </div>
      </div>
    </CustomerScreen>
  );
}
