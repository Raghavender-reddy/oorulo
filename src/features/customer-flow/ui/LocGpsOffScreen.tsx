export interface LocGpsOffScreenProps {
  readonly onRetry: () => void;
  /** Order for someone in the town: choose their place on the map instead of GPS. */
  readonly onPickPlace?: () => void;
  readonly onBrowse?: () => void;
}

/**
 * R_GpsOff — Mana Oori GPS-off screen.
 * Tells the customer to switch on phone location and retry the delivery-area check.
 */
export function LocGpsOffScreen({ onRetry, onPickPlace, onBrowse }: LocGpsOffScreenProps) {
  return (
    <div className="relative mx-auto flex min-h-dvh w-full max-w-[560px] flex-col overflow-hidden bg-bg font-medium text-ink md:my-[max(2rem,calc(50dvh-270px))] md:min-h-[540px] md:max-w-lg md:rounded-[28px] md:border md:border-line md:shadow-xl">
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3.5 p-7 text-center">
        <span
          aria-hidden="true"
          className="flex h-[104px] w-[104px] items-center justify-center rounded-full bg-warn-bg text-[48px] font-extrabold text-ink"
        >
          ⌖
        </span>
        <h1 className="m-0 text-[22px] leading-[28px] font-extrabold">
          GPS is turned off
        </h1>
        <p className="m-0 text-[14px] leading-[20px] text-muted">
          Switch on location on your phone, then retry.
        </p>
      </div>

      <div className="flex flex-none flex-col gap-2 border-t border-line bg-white px-4 pt-2.5 pb-3.5">
        <button
          type="button"
          onClick={onRetry}
          className="flex h-[52px] w-full flex-none items-center justify-center rounded-2xl border-2 border-brand bg-brand text-[15px] font-extrabold text-white"
        >
          Retry
        </button>
        {onPickPlace ? (
          <button
            type="button"
            onClick={onPickPlace}
            className="flex h-10 w-full items-center justify-center text-[13px] font-extrabold text-brand"
          >
            Deliver to a place in the town
          </button>
        ) : null}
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
