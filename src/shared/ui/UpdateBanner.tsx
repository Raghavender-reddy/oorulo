import { applyUpdate, dismissUpdate, useUpdateAvailable } from '@/shared/lib/keepAppUpdated';

/** Shown when a newer version of the app is ready. The person decides when to update. */
export function UpdateBanner() {
  const available = useUpdateAvailable();
  if (!available) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-[90] mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-line bg-white p-3 shadow-xl md:right-6 md:bottom-6 md:left-auto"
    >
      <div className="min-w-0 flex-1">
        <p className="m-0 text-sm font-extrabold text-ink">New version available</p>
        <p className="m-0 text-[11px] text-muted">Update to get the latest fixes. It takes a second.</p>
      </div>
      <button
        type="button"
        onClick={dismissUpdate}
        className="shrink-0 rounded-full px-3 py-2 text-xs font-bold text-muted"
      >
        Later
      </button>
      <button
        type="button"
        onClick={() => void applyUpdate()}
        className="shrink-0 rounded-full bg-brand px-4 py-2 text-xs font-bold text-white"
      >
        Update
      </button>
    </div>
  );
}
