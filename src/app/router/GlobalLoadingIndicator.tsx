import { useIsFetching } from '@tanstack/react-query';
import { Spinner } from '@/shared/ui/Spinner';

export interface GlobalLoadingIndicatorProps {
  readonly extraLoading?: boolean;
}

/**
 * Shows a spinner pill whenever any page query is fetching for the first time
 * (or auth is still resolving) so every route has visible loading feedback.
 */
export function GlobalLoadingIndicator({
  extraLoading = false,
}: GlobalLoadingIndicatorProps) {
  const pendingCount = useIsFetching({
    predicate: (query) =>
      query.state.fetchStatus === 'fetching' && query.state.data === undefined,
  });

  if (!extraLoading && pendingCount === 0) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed top-[calc(env(safe-area-inset-top)+12px)] left-1/2 z-[80] inline-flex -translate-x-1/2 items-center gap-2 rounded-full border border-line bg-white/95 px-3.5 py-2 text-[11px] font-extrabold text-ink shadow-md backdrop-blur"
    >
      <Spinner size="sm" />
      <span>Loading…</span>
    </div>
  );
}
