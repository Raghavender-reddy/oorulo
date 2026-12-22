export interface LocAskScreenProps {
  readonly onAllow: () => void;
  readonly onDeny: () => void;
}

/**
 * R_LocAsk — Mana Oori location permission prompt.
 * Shows the illustrative delivery-area map with the bottom permission sheet.
 */
export function LocAskScreen({ onAllow, onDeny }: LocAskScreenProps) {
  return (
    <div className="relative mx-auto flex min-h-dvh w-full max-w-[390px] flex-col overflow-hidden bg-bg font-medium text-ink md:max-w-none">
      <svg
        width="100%"
        height="844"
        viewBox="0 0 390 844"
        preserveAspectRatio="xMidYMid slice"
        role="img"
        aria-label="Illustrative map"
        className="absolute inset-0 block h-full w-full"
      >
        <rect width="390" height="844" fill="#EDF1EA" />
        <path
          d="M0 253.2H390M0 607.68H390M110 0V844M270 0V844"
          stroke="#fff"
          strokeWidth="16"
          fill="none"
        />
        <circle
          cx="195"
          cy="422"
          r="354.48"
          fill="#006D6F"
          fillOpacity=".12"
          stroke="#006D6F"
          strokeWidth="3"
          strokeDasharray="8 6"
        />
        <path
          d="M195 432c-9-12-15-18-15-27a15 15 0 0 1 30 0c0 9-6 15-15 27z"
          fill="#006D6F"
        />
        <circle cx="195" cy="405" r="6" fill="#fff" />
        <rect x="163" y="436" width="64" height="19" rx="9" fill="#06282B" />
        <text
          x="195"
          y="450"
          textAnchor="middle"
          fontSize="11"
          fontWeight="700"
          fill="#fff"
        >
          You
        </text>
      </svg>

      <div className="absolute inset-0 flex flex-col justify-end bg-[rgba(10,25,17,0.55)] md:items-center md:justify-center md:p-6">
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Allow location?"
          className="flex flex-col gap-3 rounded-t-[28px] bg-white px-4 py-5 md:w-full md:max-w-md md:rounded-[28px] md:p-7 md:shadow-2xl"
        >
          <h1 className="m-0 text-[19px] leading-[normal] font-bold">
            Allow location?
          </h1>
          <span className="text-[13px] leading-[normal] text-muted">
            We check if we deliver to you (within 5 km of our hub).
          </span>
          <button
            type="button"
            onClick={onAllow}
            className="flex h-[52px] w-full flex-none items-center justify-center rounded-2xl border-2 border-brand bg-brand text-[15px] leading-[normal] font-extrabold text-white"
          >
            Allow while using app
          </button>
          <button
            type="button"
            onClick={onDeny}
            className="flex h-[52px] w-full flex-none items-center justify-center rounded-2xl border-2 border-transparent bg-transparent text-[15px] leading-[normal] font-extrabold text-brand"
          >
            Don’t allow
          </button>
        </div>
      </div>
    </div>
  );
}
