const SKELETON_BLOCK = 'flex-none rounded-[14px] bg-[#E3EFEE]';

/**
 * R_HomeLoad — Mana Oori home loading screen.
 * Shows the prototype page skeleton while the customer's home data loads.
 */
export function HomeLoadScreen() {
  return (
    <div className="relative mx-auto flex min-h-dvh w-full max-w-[560px] flex-col overflow-hidden bg-bg font-medium text-ink md:max-w-7xl md:px-6 lg:px-8">
      <div
        role="status"
        aria-live="polite"
        aria-label="Loading home"
        className="flex flex-1 flex-col gap-3.5 p-4 md:gap-6 md:px-0 md:py-6"
      >
        <div
          aria-hidden="true"
          data-skeleton="true"
          className={`${SKELETON_BLOCK} h-12 w-full md:h-16`}
        />
        <div
          aria-hidden="true"
          data-skeleton="true"
          className={`${SKELETON_BLOCK} h-40 w-full md:h-48`}
        />
        <div
          aria-hidden="true"
          data-skeleton="true"
          className={`${SKELETON_BLOCK} h-[70px] w-full md:h-32`}
        />
        <div
          aria-hidden="true"
          data-skeleton="true"
          className={`${SKELETON_BLOCK} h-5 w-1/2 md:w-1/4`}
        />
        <div className="grid grid-cols-4 gap-2 md:grid-cols-8 md:gap-3.5">
          {Array.from({ length: 8 }, (_, index) => (
            <div
              key={index}
              aria-hidden="true"
              data-skeleton="true"
              className={`${SKELETON_BLOCK} h-20 w-full`}
            />
          ))}
        </div>
        <div
          aria-hidden="true"
          data-skeleton="true"
          className={`${SKELETON_BLOCK} h-[180px] w-full`}
        />
      </div>
    </div>
  );
}
