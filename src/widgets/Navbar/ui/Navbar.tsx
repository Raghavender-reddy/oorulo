import { Layers, LogIn, LogOut, ShoppingBag, User } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { computeCartTotals, useCartStore } from '@/features/cart';
import { NotificationBell } from '@/features/notifications';
import { TownSwitcher } from '@/features/town-discovery';
import { ManaOoriLogo } from '@/shared/ui/ManaOoriBrand';

export function Navbar() {
  const { user, profile, capabilities, openAuthModal, openWorkspaceModal, signOut } = useAuth();
  const { shop, items, setDrawerOpen } = useCartStore();
  const totals = computeCartTotals(items, shop);

  return (
    <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-2 px-4 sm:px-6">
      <div className="flex items-center gap-2">
        <Link to="/" className="transition hover:opacity-85">
          <ManaOoriLogo compact showTagline={false} />
        </Link>

        <TownSwitcher />
      </div>

      <div className="flex items-center gap-1.5">
        {capabilities.hasMultipleRoles ? (
          <button
            type="button"
            onClick={openWorkspaceModal}
            className="inline-flex items-center gap-1 rounded-full border border-brand/25 bg-tint px-2.5 py-1.5 text-xs font-bold text-brand hover:bg-brand/10"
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
          className="relative inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:border-brand/50"
        >
          <ShoppingBag className="h-4 w-4 text-brand" aria-hidden="true" />
          {totals.itemCount > 0 ? (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-cta px-1 text-[10px] font-bold text-white">
              {totals.itemCount}
            </span>
          ) : null}
        </button>

        {user ? (
          <div className="flex items-center gap-1">
            <Link
              to="/profile"
              className="hidden items-center gap-1 rounded-full bg-tint px-2.5 py-1 text-xs font-semibold text-brand md:inline-flex"
            >
              <User className="h-3.5 w-3.5 text-brand" />
              {profile?.full_name ?? 'Account'}
            </Link>
            <button
              type="button"
              onClick={() => void signOut()}
              aria-label="Sign out"
              className="rounded-full border border-line p-2 text-muted hover:bg-tint hover:text-ink"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => openAuthModal('signin')}
            className="inline-flex items-center gap-1 rounded-full bg-cta px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95"
          >
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            Sign In
          </button>
        )}
      </div>
    </div>
  );
}
