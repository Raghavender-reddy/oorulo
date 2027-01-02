export interface LocOutScreenProps {
  readonly townName?: string | null;
  /** Delivery radius reported by the server; defaults to the 5 km pilot value. */
  readonly radiusKm?: number | null;
  /** Result of the latest check, so a retry visibly does something. */
  readonly checkedNote?: string | null;
  readonly onCheckAgain: () => void;
  readonly onNotify: () => void;
  /** Order for someone in the town: choose their place on the map instead of GPS. */
  readonly onPickPlace?: () => void;
  /** Let the customer look around; the area is checked again when they order. */
  readonly onBrowse?: () => void;
}

/**
 * R_LocOut — Mana Oori outside-delivery-area screen.
 * Shows the illustrative delivery illustration with retry and arrival-notice actions.
 */
export function LocOutScreen({
  townName,
  radiusKm,
  checkedNote,
  onCheckAgain,
  onNotify,
  onPickPlace,
  onBrowse,
}: LocOutScreenProps) {
  const radiusLabel = `${Number.isInteger(radiusKm ?? 5) ? (radiusKm ?? 5) : (radiusKm ?? 5).toFixed(1)} km`;
  const hubName = townName?.trim() || 'town';

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col overflow-hidden bg-bg font-medium text-ink md:my-[max(2rem,calc(50dvh-280px))] md:min-h-[560px] md:max-w-lg md:rounded-[28px] md:border md:border-line md:shadow-xl">
      <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
        <svg
          width="240"
          height="160"
          viewBox="0 0 240 160"
          aria-hidden="true"
        >
          <ellipse cx="120" cy="152" rx="96" ry="6" fill="#14261D" opacity=".13" />
          <svg x="10" y="66" width="94" height="94" viewBox="0 0 64 64">
            <path
              d="M32 56C8 46 8 20 32 8c24 12 24 38 0 48z"
              fill="#38A169"
            />
            <path
              d="M32 14v46M32 30l-10-8M32 40l11-9"
              stroke="#C6F6D5"
              strokeWidth="2.5"
              fill="none"
            />
          </svg>
          <svg x="136" y="66" width="94" height="94" viewBox="0 0 64 64">
            <circle cx="32" cy="36" r="21" fill="#E53E3E" />
            <circle cx="24" cy="30" r="5" fill="#FC8181" />
            <path
              d="M32 17l-10-5 7 9-9 3 12 1 12-1-9-3 7-9z"
              fill="#2F855A"
            />
          </svg>
          <svg x="63" y="47" width="114" height="114" viewBox="0 0 64 64">
            <path
              d="M18 16h28l6 36q1 6-6 6H18q-7 0-6-6z"
              fill="#D9A25F"
            />
            <path d="M22 8h20l-3 8H25z" fill="#B7793A" />
            <ellipse cx="32" cy="38" rx="12" ry="10" fill="#FFF7E6" />
            <path
              d="M27 36l3 3M34 34l3 4M31 42l4 1"
              stroke="#B7793A"
              strokeWidth="2"
            />
          </svg>
        </svg>

        <h1 className="m-0 text-[24px] leading-[normal] font-extrabold">
          We are not in your area yet
        </h1>
        <p className="m-0 text-[14px] leading-[normal] text-muted">
          We deliver only within {radiusLabel} of the {hubName} hub.
        </p>
        {checkedNote ? (
          <p role="status" className="m-0 text-[13px] leading-[normal] font-bold text-brand">
            {checkedNote}
          </p>
        ) : null}
      </div>

      <div className="flex flex-none flex-col gap-2 bg-white px-4 pt-2.5 pb-3.5 shadow-[0_-6px_18px_rgba(6,40,43,0.07)]">
        {onPickPlace ? (
          <button
            type="button"
            onClick={onPickPlace}
            className="flex h-[54px] w-full flex-none items-center justify-center rounded-[18px] bg-brand text-[15px] leading-[normal] font-extrabold text-white"
          >
            Deliver to a place in {hubName}
          </button>
        ) : null}
        <button
          type="button"
          onClick={onCheckAgain}
          className={
            onPickPlace
              ? 'flex h-10 w-full items-center justify-center text-[13px] leading-[normal] font-extrabold text-brand'
              : 'flex h-[54px] w-full flex-none items-center justify-center rounded-[18px] bg-brand text-[15px] leading-[normal] font-extrabold text-white'
          }
        >
          Check my location again
        </button>
        <button
          type="button"
          onClick={onNotify}
          className="flex h-10 w-full items-center justify-center text-[13px] leading-[normal] font-extrabold text-brand"
        >
          Tell me when you arrive
        </button>
        {onBrowse ? (
          <button
            type="button"
            onClick={onBrowse}
            className="flex h-10 w-full items-center justify-center text-[13px] font-extrabold text-brand"
          >
            Just browse the store
          </button>
        ) : null}
      </div>
    </div>
  );
}
