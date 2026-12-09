export interface OoruLoLogoProps {
  readonly variant?: 'dark' | 'light';
  readonly compact?: boolean;
  readonly showTagline?: boolean;
}

/**
 * Brand logo mark for OoruLo ("mee oori app"):
 * green grocery cart topped with a home roof & map pin inside the basket.
 */
export function OoruLoLogo({
  variant = 'dark',
  compact = false,
  showTagline = true,
}: OoruLoLogoProps) {
  const titleColor = variant === 'light' ? 'text-white' : 'text-[#144d29]';
  const taglineColor = variant === 'light' ? 'text-emerald-100' : 'text-[#3f7a54]';
  const iconFill = variant === 'light' ? '#ffffff' : '#139c4f';
  const pinFill = variant === 'light' ? '#139c4f' : '#ffffff';

  return (
    <div className="inline-flex items-center gap-2">
      <svg
        viewBox="0 0 48 44"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={compact ? 'h-8 w-8 shrink-0' : 'h-10 w-11 shrink-0'}
      >
        {/* Speed motion lines */}
        <path
          d="M2 16H9M4 22H11M6 28H12"
          stroke={iconFill}
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        {/* Handle & cart body */}
        <path
          d="M11 11H15.5L19.5 30H38.5L43 17H17.5"
          stroke={iconFill}
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* House roof over basket */}
        <path
          d="M20 14L30.5 5.5L41 14"
          stroke={iconFill}
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Location pin inside basket */}
        <path
          d="M30.5 11.5C28 11.5 26 13.4 26 15.8C26 19.1 30.5 24 30.5 24C30.5 24 35 19.1 35 15.8C35 13.4 33 11.5 30.5 11.5Z"
          fill={iconFill}
        />
        <circle cx="30.5" cy="15.8" r="1.9" fill={pinFill} />
        {/* Wheels */}
        <circle cx="22.5" cy="36.5" r="3" fill={iconFill} />
        <circle cx="36" cy="36.5" r="3" fill={iconFill} />
      </svg>

      <div className="leading-none">
        <span
          className={`block font-extrabold tracking-tight ${titleColor} ${
            compact ? 'text-base' : 'text-2xl'
          }`}
        >
          OoruLo
        </span>
        {showTagline ? (
          <span
            className={`mt-0.5 block font-semibold ${taglineColor} ${
              compact ? 'text-[9px]' : 'text-[11px]'
            }`}
          >
            mee oori app
          </span>
        ) : null}
      </div>
    </div>
  );
}
