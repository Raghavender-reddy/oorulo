import {
  Check,
  ChevronRight,
  LogIn,
  LogOut,
  MapPin,
  Package,
  ShieldCheck,
  Store,
  User,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth, type WorkspaceMode } from '@/features/auth';
import { useTownContext } from '@/features/town-discovery';

export function ProfilePage() {
  const navigate = useNavigate();
  const {
    user,
    profile,
    capabilities,
    activeWorkspace,
    visibleNavPages,
    openAuthModal,
    openWorkspaceModal,
    applyWorkspacePreferences,
    signOut,
  } = useAuth();
  const { activeTown, setSwitcherOpen } = useTownContext();

  const handleQuickSwitch = (mode: WorkspaceMode) => {
    const nextPages = {
      ...visibleNavPages,
      seller: visibleNavPages.seller || mode === 'seller',
      admin: visibleNavPages.admin || mode === 'admin',
    };
    applyWorkspacePreferences(mode, nextPages);
    if (mode === 'admin') {
      navigate('/town-admin');
    } else if (mode === 'seller') {
      navigate('/seller');
    } else {
      navigate('/');
    }
  };

  return (
    <div className="space-y-4 pb-8">
      <h1 className="text-xl font-extrabold text-slate-900">Profile &amp; Preferences</h1>

      {!user ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-xs">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <User className="h-7 w-7" aria-hidden="true" />
          </span>
          <h2 className="mt-3 text-base font-extrabold text-slate-900">Sign in to Oorulo</h2>
          <p className="mt-1 text-xs text-slate-500">
            Save delivery addresses, track orders live, or access Seller &amp; Town Admin tools.
          </p>
          <div className="mt-4 flex flex-col justify-center gap-2.5 sm:flex-row">
            <button
              type="button"
              onClick={() => openAuthModal('signin')}
              className="inline-flex items-center justify-center gap-1.5 rounded-full bg-emerald-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-emerald-700"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              Sign In / Register
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* User Identity Card */}
          <div className="flex items-center gap-3.5 rounded-3xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-lg font-extrabold text-white">
              {(profile?.full_name ?? user.email ?? 'U').slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-base font-extrabold text-slate-900">
                {profile?.full_name ?? 'Oorulo Member'}
              </h2>
              <p className="truncate text-xs text-slate-500">{user.email}</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                  Customer
                </span>
                {capabilities.isAdmin ? (
                  <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-white">
                    Town Admin
                  </span>
                ) : null}
                {capabilities.isSeller ? (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                    Seller Partner
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          {/* Role / Page Selection for Multi-Role Users */}
          {capabilities.hasMultipleRoles ? (
            <section className="rounded-3xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">
                    View &amp; Page Selector
                  </h3>
                  <p className="text-[11px] text-slate-600">
                    Switch workspace or customize which pages appear in navigation.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openWorkspaceModal}
                  className="shrink-0 rounded-full bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  Customize
                </button>
              </div>

              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => handleQuickSwitch('buyer')}
                  className={`flex items-center justify-between rounded-2xl border p-3 text-left text-xs font-bold transition ${
                    activeWorkspace === 'buyer'
                      ? 'border-emerald-600 bg-white text-emerald-800 shadow-xs'
                      : 'border-slate-200 bg-white/70 text-slate-700 hover:bg-white'
                  }`}
                >
                  <span>Customer Shop</span>
                  {activeWorkspace === 'buyer' ? (
                    <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                  ) : null}
                </button>

                {capabilities.isAdmin ? (
                  <button
                    type="button"
                    onClick={() => handleQuickSwitch('admin')}
                    className={`flex items-center justify-between rounded-2xl border p-3 text-left text-xs font-bold transition ${
                      activeWorkspace === 'admin'
                        ? 'border-emerald-600 bg-white text-emerald-800 shadow-xs'
                        : 'border-slate-200 bg-white/70 text-slate-700 hover:bg-white'
                    }`}
                  >
                    <span>Town Admin</span>
                    {activeWorkspace === 'admin' ? (
                      <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                    ) : null}
                  </button>
                ) : null}

                {capabilities.isSeller ? (
                  <button
                    type="button"
                    onClick={() => handleQuickSwitch('seller')}
                    className={`flex items-center justify-between rounded-2xl border p-3 text-left text-xs font-bold transition ${
                      activeWorkspace === 'seller'
                        ? 'border-emerald-600 bg-white text-emerald-800 shadow-xs'
                        : 'border-slate-200 bg-white/70 text-slate-700 hover:bg-white'
                    }`}
                  >
                    <span>Seller Studio</span>
                    {activeWorkspace === 'seller' ? (
                      <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                    ) : null}
                  </button>
                ) : null}
              </div>
            </section>
          ) : null}
        </>
      )}

      {/* Town & Quick Links */}
      <div className="divide-y divide-slate-100 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xs">
        <button
          type="button"
          onClick={() => setSwitcherOpen(true)}
          className="flex w-full items-center justify-between p-4 text-left hover:bg-slate-50"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <MapPin className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-xs font-bold text-slate-900">Preferred Town</p>
              <p className="text-[11px] text-slate-500">
                {activeTown ? `${activeTown.name}, ${activeTown.state}` : 'Select your town'}
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
        </button>

        <Link
          to="/orders"
          className="flex items-center justify-between p-4 hover:bg-slate-50"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
              <Package className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-xs font-bold text-slate-900">My Orders &amp; Reorder</p>
              <p className="text-[11px] text-slate-500">Live status tracking &amp; store chat</p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
        </Link>

        <Link
          to="/seller"
          className="flex items-center justify-between p-4 hover:bg-slate-50"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
              <Store className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-xs font-bold text-slate-900">Seller Storefront Studio</p>
              <p className="text-[11px] text-slate-500">
                {capabilities.isSeller ? 'Manage your store & catalogue' : 'Register your local shop'}
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
        </Link>

        {capabilities.isAdmin ? (
          <Link
            to="/town-admin"
            className="flex items-center justify-between p-4 hover:bg-slate-50"
          >
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-white">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <p className="text-xs font-bold text-slate-900">Town Admin Console</p>
                <p className="text-[11px] text-slate-500">Verify stores &amp; monitor analytics</p>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
          </Link>
        ) : null}
      </div>

      {user ? (
        <button
          type="button"
          onClick={() => void signOut()}
          className="flex w-full items-center justify-center gap-2 rounded-full border border-red-200 bg-white py-3 text-xs font-bold text-red-600 hover:bg-red-50"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          Sign Out
        </button>
      ) : null}
    </div>
  );
}
