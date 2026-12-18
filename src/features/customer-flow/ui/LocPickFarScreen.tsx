import { CustomerScreen, PrimaryButton, ScreenHeader, SecondaryButton } from './kit';

export interface LocPickFarScreenProps {
  readonly radiusKm?: number | null;
  readonly townName?: string | null;
  readonly onMovePin: () => void;
  readonly onBack: () => void;
}

/** R_LocPickFar: the chosen pin is outside the delivery radius. */
export function LocPickFarScreen({ radiusKm, townName, onMovePin, onBack }: LocPickFarScreenProps) {
  const km = radiusKm ?? 5;
  const radiusLabel = `${Number.isInteger(km) ? km : km.toFixed(1)} km`;
  const hub = townName?.trim() || 'town';

  return (
    <CustomerScreen>
      <ScreenHeader title="Too far from our hub" onBack={onBack} />
      <div className="space-y-4 px-4 py-6 text-center">
        <h1 className="m-0 text-[22px] font-extrabold text-ink">We cannot deliver to that spot</h1>
        <p className="m-0 text-[14px] text-muted">
          We deliver only within {radiusLabel} of the {hub} hub. Move the pin closer to the hub.
        </p>
        <div className="space-y-2 pt-2">
          <PrimaryButton onClick={onMovePin}>Move the pin</PrimaryButton>
          <SecondaryButton onClick={onBack}>Back</SecondaryButton>
        </div>
      </div>
    </CustomerScreen>
  );
}
