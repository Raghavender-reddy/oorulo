export interface LocOkScreenProps {
  readonly townName?: string | null;
  /** Delivery radius reported by the server; defaults to the 5 km pilot value. */
  readonly radiusKm?: number | null;
  readonly onStartShopping: () => void;
}

/**
 * R_LocOk — Mana Oori inside-delivery-area screen.
 * Shows the illustrative hub map with the GPS-verified delivery-area confirmation.
 */
export function LocOkScreen({ townName, radiusKm, onStartShopping }: LocOkScreenProps) {
  const radiusLabel = `${Number.isInteger(radiusKm ?? 5) ? (radiusKm ?? 5) : (radiusKm ?? 5).toFixed(1)} km`;
  const mapLabel = `Illustrative map of ${townName?.trim() || 'your town'}`;

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col overflow-hidden bg-bg font-medium text-ink md:my-[max(2rem,calc(50dvh-270px))] md:grid md:min-h-[540px] md:max-w-4xl md:grid-cols-[1.25fr_1fr] md:rounded-[28px] md:border md:border-line md:bg-white md:shadow-xl">
      <div className="min-h-0 flex-1 md:h-full">
        <svg
          width="100%"
          height="100%"
          viewBox="0 0 390 520"
          preserveAspectRatio="xMidYMid slice"
          role="img"
          aria-label={mapLabel}
          className="block h-full w-full"
        >
          <rect width="390" height="520" fill="#EEF1E8" />
          <rect x="20" y="30" width="90" height="60" rx="10" fill="#E2E6DA" />
          <rect x="150" y="20" width="70" height="90" rx="10" fill="#E2E6DA" />
          <rect x="270" y="50" width="100" height="70" rx="10" fill="#E2E6DA" />
          <rect x="30" y="150" width="70" height="80" rx="10" fill="#E2E6DA" />
          <rect x="260" y="190" width="90" height="90" rx="10" fill="#E2E6DA" />
          <rect x="40" y="300" width="110" height="70" rx="10" fill="#E2E6DA" />
          <rect x="230" y="340" width="120" height="80" rx="10" fill="#E2E6DA" />
          <rect x="30" y="420" width="90" height="90" rx="10" fill="#E2E6DA" />
          <rect x="180" y="450" width="90" height="70" rx="10" fill="#E2E6DA" />
          <ellipse cx="330" cy="140" rx="46" ry="30" fill="#BFE0F5" />
          <path
            d="M0 125H390M0 280H390M0 400H390M130 0V520M245 0V520"
            stroke="#fff"
            strokeWidth="14"
            fill="none"
          />
          <path d="M0 500L390 240" stroke="#FFE39A" strokeWidth="12" />
          <circle
            cx="195"
            cy="260"
            r="148.2"
            fill="#0A7F6E"
            fillOpacity=".12"
            stroke="#0A7F6E"
            strokeWidth="3"
            strokeDasharray="9 7"
          />
          <g>
            <path
              d="M195 260c-9-12-15-18-15-27a15 15 0 0 1 30 0c0 9-6 15-15 27z"
              fill="#006D6F"
            />
            <circle cx="195" cy="233" r="6" fill="#fff" />
            <rect x="165" y="265" width="60" height="19" rx="9" fill="#06282B" />
            <text
              x="195"
              y="279"
              textAnchor="middle"
              fontSize="11"
              fontWeight="700"
              fill="#fff"
            >
              Hub
            </text>
          </g>
          <circle cx="245" cy="320" r="10" fill="#1E6FD9" stroke="#fff" strokeWidth="4" />
        </svg>
      </div>

      <div className="flex flex-none flex-col gap-2 bg-white px-4 pt-2.5 pb-3.5 shadow-[0_-6px_18px_rgba(6,40,43,0.07)] md:justify-center md:gap-4 md:p-10 md:shadow-none">
        <h1 className="mt-1.5 mb-0 text-[21px] leading-[normal] font-extrabold">
          You are in our delivery area
        </h1>
        <div className="text-[13px] leading-[normal] text-muted">
          Checked with GPS. We deliver within {radiusLabel} of our hub.
        </div>
        <button
          type="button"
          onClick={onStartShopping}
          className="flex h-[54px] w-full flex-none items-center justify-center rounded-[18px] bg-brand text-[15px] leading-[normal] font-extrabold text-white"
        >
          Start shopping
        </button>
      </div>
    </div>
  );
}
