import { Check, ChevronDown, LocateFixed, MapPin, PlusCircle, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { Town } from '@/entities/town';
import { useAuth } from '@/features/auth';
import { formatMetersToKm, formatPaiseToInr } from '@/shared/lib/format';
import { useOperatingStorefronts } from '@/shared/lib/storefronts';
import { useTownContext } from '../model/TownProvider';

export function TownSwitcher() {
  const navigate = useNavigate();
  const { user, updatePreferredTown } = useAuth();
  const {
    launchedTowns,
    activeTown,
    geoStatus,
    isSwitcherOpen,
    setSwitcherOpen,
    setWaitlistOpen,
    selectTown,
    resolveFromGps,
  } = useTownContext();
  const { storefronts } = useOperatingStorefronts();

  const handleSelectTown = (town: Town) => {
    selectTown(town);
    if (user) {
      void updatePreferredTown(town.id);
    }
    setSwitcherOpen(false);
    navigate(`/t/${town.slug}`);
  };

  const handleDetectGps = async () => {
    const resolved = await resolveFromGps();
    if (resolved?.matched && resolved.town) {
      if (user) {
        void updatePreferredTown(resolved.town.id);
      }
      setSwitcherOpen(false);
      navigate(`/t/${resolved.town.slug}`);
    } else if (resolved && !resolved.matched) {
      setSwitcherOpen(false);
      setWaitlistOpen(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setSwitcherOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={isSwitcherOpen}
        className="inline-flex max-w-[190px] items-center gap-1.5 rounded-full border border-line bg-tint px-3 py-1.5 text-sm font-semibold text-ink transition hover:border-brand/40 hover:bg-tint/60 active:scale-[0.98]"
      >
        <MapPin className="h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
        <span className="truncate">{activeTown ? activeTown.name : 'Select Town'}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
      </button>

      {isSwitcherOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Switch town"
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 p-0 sm:items-center sm:p-4"
        >
          <div className="w-full max-w-md rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <div>
                <h2 className="text-base font-bold text-ink">Choose Your Town</h2>
                <p className="text-xs text-muted">
                  Discover neighbourhood shops and services nearby
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSwitcherOpen(false)}
                aria-label="Close town switcher"
                className="rounded-lg p-1.5 text-muted transition hover:bg-tint hover:text-ink"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleDetectGps()}
              disabled={geoStatus === 'locating'}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-line bg-tint px-4 py-3 text-sm font-semibold text-brand transition hover:bg-tint disabled:opacity-60"
            >
              <LocateFixed className="h-4 w-4" aria-hidden="true" />
              {geoStatus === 'locating' ? 'Detecting GPS location...' : 'Use My Current Location'}
            </button>

            <div className="mt-4 max-h-72 space-y-2 overflow-y-auto pr-0.5">
              {launchedTowns.length === 0 && storefronts.length === 0 ? (
                <p className="rounded-xl border border-line bg-tint p-4 text-center text-sm text-muted">
                  No launched towns loaded yet.
                </p>
              ) : (
                (storefronts.length > 0
                  ? storefronts
                  : launchedTowns.map((t) => ({
                      id: t.id,
                      name: t.name,
                      slug: t.slug,
                      state: t.state,
                      isLaunched: t.is_launched,
                      isOperating: true,
                      hubId: null,
                      hubName: null,
                      hubOpen: null,
                      town: t,
                    }))
                )
                  .filter((sf) => sf.isLaunched && sf.isOperating)
                  .map((sf) => {
                  const town = sf.town ?? launchedTowns.find((t) => t.id === sf.id) ?? null;
                  const isActive = activeTown?.id === sf.id;
                  const disabled = !sf.isOperating || !town;
                  return (
                    <button
                      key={sf.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        if (!disabled && town) handleSelectTown(town);
                      }}
                      className={`flex w-full items-center justify-between rounded-xl border p-3.5 text-left transition ${
                        disabled
                          ? 'cursor-not-allowed border-line bg-bg opacity-55'
                          : isActive
                            ? 'border-brand bg-tint/70'
                            : 'border-line bg-white hover:border-line hover:bg-tint'
                      }`}
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-ink">{sf.name}</span>
                          <span className="rounded-full bg-tint px-2 py-0.5 text-[11px] font-medium text-muted">
                            {sf.state}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              sf.isOperating
                                ? 'bg-tint text-brand'
                                : 'bg-disabled text-muted'
                            }`}
                          >
                            {sf.isOperating ? 'Operating' : 'Not operating'}
                          </span>
                        </div>
                        {town ? (
                          <p className="mt-1 text-xs text-muted">
                            {formatMetersToKm(town.default_search_radius_meters)} radius •{' '}
                            {town.default_delivery_fee_paise === 0
                              ? 'Free delivery'
                              : `${formatPaiseToInr(town.default_delivery_fee_paise)} delivery`}
                          </p>
                        ) : null}
                      </div>
                      {isActive && !disabled ? (
                        <Check className="h-5 w-5 shrink-0 text-brand" aria-hidden="true" />
                      ) : null}
                    </button>
                  );
                })
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setSwitcherOpen(false);
                setWaitlistOpen(true);
              }}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-semibold text-ink transition hover:bg-tint"
            >
              <PlusCircle className="h-4 w-4 text-brand" aria-hidden="true" />
              My town isn&apos;t listed — Request Launch
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
