import { Layers, LogIn, LogOut, ShoppingBag, Store, User } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { computeCartTotals, useCartStore } from '@/features/cart';
import { NotificationBell } from '@/features/notifications';
import { TownSwitcher } from '@/features/town-discovery';

export function Navbar() {
  const { user, profile, capabilities, openAuthModal, openWorkspaceModal, signOut } = useAuth();
  const { shop, items, setDrawerOpen } = useCartStore();
  const totals = computeCartTotals(items, shop);

  return (
    <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-2 px-4 sm:px-6">
      <div className="flex items-center gap-2">
        <Link
          to="/"
          className="flex items-center gap-2 text-slate-900 transition hover:opacity-85"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white shadow-xs">
            <Store className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="hidden text-base font-extrabold tracking-tight text-slate-900 sm:inline">
            Oorulo
          </span>
        </Link>

        <TownSwitcher />
      </div>

      <div className="flex items-center gap-1.5">
        {capabilities.hasMultipleRoles ? (
          <button
            type="button"
            onClick={openWorkspaceModal}
            className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Switch View</span>
          </button>
        ) : null}

        <NotificationBell />

        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="Open shopping basket"
          className="relative inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:border-emerald-400"
        >
          <ShoppingBag className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          {totals.itemCount > 0 ? (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-600 px-1 text-[10px] font-bold text-white">
              {totals.itemCount}
            </span>
          ) : null}
        </button>

        {user ? (
          <div className="flex items-center gap-1">
            <Link
              to="/profile"
              className="hidden items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 md:inline-flex"
            >
              <User className="h-3.5 w-3.5 text-emerald-600" />
              {profile?.full_name ?? 'Account'}
            </Link>
            <button
              type="button"
              onClick={() => void signOut()}
              aria-label="Sign out"
              className="rounded-full border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => openAuthModal('signin')}
            className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            Sign In
          </button>
        )}
      </div>
    </div>
  );
}
