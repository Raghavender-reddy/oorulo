const SPINNER_SIZES = {
  sm: 'h-4 w-4 border-2',
  md: 'h-[34px] w-[34px] border-4',
  lg: 'h-11 w-11 border-4',
} as const;

export type SpinnerSize = keyof typeof SPINNER_SIZES;

export interface SpinnerProps {
  readonly size?: SpinnerSize;
  readonly label?: string;
  readonly className?: string;
}

/**
 * Mana Oori loading ring (matches the R_Splash prototype).
 * The accessible label defaults to "Loading" and animation respects reduced motion.
 */
export function Spinner({
  size = 'md',
  label = 'Loading',
  className = '',
}: SpinnerProps) {
  return (
    <span
      role="img"
      aria-label={label}
      className={`inline-block shrink-0 animate-spin rounded-full border-[#D5EAE8] border-t-[#006D6F] motion-reduce:animate-none ${SPINNER_SIZES[size]} ${className}`}
    />
  );
}

export interface PageLoaderProps {
  readonly label?: string;
  readonly className?: string;
}

/**
 * Full-section loading state with the shared Mana Oori spinner.
 */
export function PageLoader({
  label = 'Loading…',
  className = '',
}: PageLoaderProps) {
  return (
    <div
      role="status"
      className={`flex min-h-[240px] w-full flex-col items-center justify-center gap-3 p-6 text-center ${className}`}
    >
      <Spinner />
      <p className="text-xs font-semibold text-muted">{label}</p>
    </div>
  );
}

export interface SectionLoaderProps {
  readonly label?: string;
  readonly className?: string;
}

/**
 * Compact loader used inside a card or list section while its data loads.
 */
export function SectionLoader({
  label = 'Loading…',
  className = '',
}: SectionLoaderProps) {
  return (
    <div
      role="status"
      className={`flex min-h-[140px] w-full flex-col items-center justify-center gap-2.5 rounded-2xl border border-line bg-white p-5 text-center ${className}`}
    >
      <Spinner />
      <p className="text-xs font-semibold text-muted">{label}</p>
    </div>
  );
}
