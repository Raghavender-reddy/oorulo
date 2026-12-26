/** The Oorulo logo: purple wordmark with the pink smile underneath. */
export function OoruloWordmark({
  className = '',
  size = 'md',
}: {
  readonly className?: string;
  readonly size?: 'sm' | 'md' | 'lg';
}) {
  const text = size === 'lg' ? 'text-[44px]' : size === 'sm' ? 'text-[22px]' : 'text-[28px]';
  const smile = size === 'lg' ? 'h-4 w-[120px]' : size === 'sm' ? 'h-2.5 w-[60px]' : 'h-2.5 w-[76px]';
  return (
    <span
      role="img"
      aria-label="Oorulo"
      className={`inline-flex flex-col items-start leading-none ${className}`}
    >
      <span aria-hidden="true" className={`${text} font-extrabold tracking-[-0.03em] text-[#43087F]`}>
        Oorulo
      </span>
      <svg aria-hidden="true" viewBox="0 0 100 20" className={`-mt-0.5 ml-[14%] ${smile}`}>
        <path d="M6 4C30 22 70 22 94 3" fill="none" stroke="#E8325F" strokeWidth="6" strokeLinecap="round" />
      </svg>
    </span>
  );
}
