import { Check, ChevronDown, LocateFixed, MapPin, PlusCircle, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { Town } from '@/entities/town';
import { useAuth } from '@/features/auth';
import { formatMetersToKm, formatPaiseToInr } from '@/shared/lib/format';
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
        className="inline-flex max-w-[190px] items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-semibold text-slate-900 transition hover:border-emerald-300 hover:bg-emerald-50/60 active:scale-[0.98]"
      >
        <MapPin className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
        <span className="truncate">{activeTown ? activeTown.name : 'Select Town'}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
      </button>

      {isSwitcherOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Switch town"
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
        >
          <div className="w-full max-w-md rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">Choose Your Town</h2>
                <p className="text-xs text-slate-500">
                  Discover neighbourhood shops and services nearby
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSwitcherOpen(false)}
                aria-label="Close town switcher"
                className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleDetectGps()}
              disabled={geoStatus === 'locating'}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-60"
            >
              <LocateFixed className="h-4 w-4" aria-hidden="true" />
              {geoStatus === 'locating' ? 'Detecting GPS location...' : 'Use My Current Location'}
            </button>

            <div className="mt-4 max-h-72 space-y-2 overflow-y-auto pr-0.5">
              {launchedTowns.length === 0 ? (
                <p className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-sm text-slate-600">
                  No launched towns loaded yet.
                </p>
              ) : (
                launchedTowns.map((town) => {
                  const isActive = activeTown?.id === town.id;
                  return (
                    <button
                      key={town.id}
                      type="button"
                      onClick={() => handleSelectTown(town)}
                      className={`flex w-full items-center justify-between rounded-xl border p-3.5 text-left transition ${
                        isActive
                          ? 'border-emerald-600 bg-emerald-50/70'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900">{town.name}</span>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                            {town.state}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-600">
                          {formatMetersToKm(town.default_search_radius_meters)} radius •{' '}
                          {town.default_delivery_fee_paise === 0
                            ? 'Free delivery'
                            : `${formatPaiseToInr(town.default_delivery_fee_paise)} delivery`}
                        </p>
                      </div>
                      {isActive ? (
                        <Check className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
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
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-50"
            >
              <PlusCircle className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              My town isn&apos;t listed — Request Launch
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
