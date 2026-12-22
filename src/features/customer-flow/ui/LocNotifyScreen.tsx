export interface LocNotifyScreenProps {
  readonly onDone: () => void;
}

/**
 * R_LocNotify — Mana Oori area request saved screen.
 * Confirms that the customer will be notified when delivery reaches their area.
 */
export function LocNotifyScreen({ onDone }: LocNotifyScreenProps) {
  return (
    <div className="relative mx-auto flex min-h-dvh w-full max-w-[390px] flex-col overflow-hidden bg-bg font-medium text-ink md:my-[max(2rem,calc(50dvh-250px))] md:min-h-[500px] md:max-w-lg md:rounded-[28px] md:border md:border-line md:shadow-xl">
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3.5 p-7 text-center">
        <span
          aria-hidden="true"
          className="flex h-[104px] w-[104px] items-center justify-center rounded-full bg-brand text-[48px] font-extrabold text-white"
        >
          ✓
        </span>
        <h1 className="m-0 text-[22px] leading-[28px] font-extrabold">Saved</h1>
        <p className="m-0 text-[14px] leading-[20px] text-muted">
          We will tell you when delivery reaches your area.
        </p>
      </div>

      <div className="flex flex-none flex-col gap-2 border-t border-line bg-white px-4 pt-2.5 pb-3.5">
        <button
          type="button"
          onClick={onDone}
          className="flex h-[52px] w-full flex-none items-center justify-center rounded-2xl border-2 border-brand bg-brand text-[15px] font-extrabold text-white"
        >
          Done
        </button>
      </div>
    </div>
  );
}
