import { MapPinPlus, Store } from 'lucide-react';
import { Link } from 'react-router-dom';
import { TownSwitcher, useTownContext } from '@/features/town-discovery';

export function Navbar() {
  const { setWaitlistOpen } = useTownContext();

  return (
    <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-3 px-4 sm:px-6">
      <Link
        to="/"
        className="flex items-center gap-2 text-slate-900 transition hover:opacity-85"
      >
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white shadow-xs">
          <Store className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="text-base font-extrabold tracking-tight text-slate-900">
          TownMarket
        </span>
      </Link>

      <div className="flex items-center gap-2">
        <TownSwitcher />
        <button
          type="button"
          onClick={() => setWaitlistOpen(true)}
          className="hidden items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-emerald-300 hover:text-emerald-700 sm:inline-flex"
        >
          <MapPinPlus className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
          Request Town
        </button>
      </div>
    </div>
  );
}
