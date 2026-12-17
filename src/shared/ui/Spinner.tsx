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
