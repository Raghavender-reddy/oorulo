/**
 * R_LocFind — Mana Oori finding-location screen.
 * Shown while the device GPS fix and delivery-area lookup are in progress.
 */
export function LocFindScreen() {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col overflow-hidden bg-bg font-medium text-ink md:my-[max(2rem,calc(50dvh-220px))] md:min-h-[440px] md:max-w-lg md:rounded-[28px] md:border md:border-line md:shadow-xl">
      <div
        role="status"
        aria-live="polite"
        className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center"
      >
        <span
          role="img"
          aria-label="Loading"
          className="inline-block h-16 w-16 shrink-0 animate-spin rounded-full border-4 border-[#D5EAE8] border-t-[#006D6F] motion-reduce:animate-none"
        />
        <h1 className="m-0 text-[20px] leading-[normal] font-bold">
          Finding your location…
        </h1>
        <span className="text-[13px] leading-[normal] text-muted">
          This takes a few seconds.
        </span>
      </div>
    </div>
  );
}
