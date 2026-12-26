export interface LocDeniedScreenProps {
  readonly onOpenSettings: () => void;
  readonly onTryAgain: () => void;
  readonly onPickPlace?: () => void;
  readonly onBrowse?: () => void;
}

/**
 * R_LocDenied — Mana Oori location permission denied screen.
 * Explains that delivery-area checks need location permission and offers next steps.
 */
export function LocDeniedScreen({
  onOpenSettings,
  onTryAgain,
  onPickPlace,
  onBrowse,
}: LocDeniedScreenProps) {
  return (
    <div className="relative mx-auto flex min-h-dvh w-full max-w-[560px] flex-col overflow-hidden bg-bg font-medium text-ink md:my-[max(2rem,calc(50dvh-270px))] md:min-h-[540px] md:max-w-lg md:rounded-[28px] md:border md:border-line md:shadow-xl">
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3.5 p-7 text-center">
        <span
          aria-hidden="true"
          className="flex h-[104px] w-[104px] items-center justify-center rounded-full bg-error text-[48px] font-extrabold text-white"
        >
          !
        </span>
        <h1 className="m-0 text-[22px] leading-[28px] font-extrabold">
          Location permission is off
        </h1>
        <p className="m-0 text-[14px] leading-[20px] text-muted">
          We cannot check the delivery area without it. Turn it on in phone
          Settings.
        </p>
      </div>

      <div className="flex flex-none flex-col gap-2 border-t border-line bg-white px-4 pt-2.5 pb-3.5">
        <button
          type="button"
          onClick={onOpenSettings}
          className="flex h-[52px] w-full flex-none items-center justify-center rounded-2xl border-2 border-brand bg-brand text-[15px] font-extrabold text-white"
        >
          Open settings
        </button>
        <button
          type="button"
          onClick={onTryAgain}
          className="flex h-[52px] w-full flex-none items-center justify-center rounded-2xl border-2 border-transparent bg-transparent text-[15px] font-extrabold text-brand"
        >
          Try again
        </button>
        {onPickPlace ? (
          <button
            type="button"
            onClick={onPickPlace}
            className="flex h-10 w-full items-center justify-center text-[13px] font-extrabold text-brand"
          >
            Pick a place on the map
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
