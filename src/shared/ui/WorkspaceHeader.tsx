import {
  ArrowLeftRight,
  BarChart3,
  Check,
  ChevronDown,
  ClipboardList,
  MoreHorizontal,
  Package,
  ShieldAlert,
  Store,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { useOperatingStorefronts } from '@/shared/lib/storefronts';

export interface WorkspaceHeaderProps {
  readonly title: string;
  readonly subtitle: string;
  readonly badgeText: string;
}

export function WorkspaceHeader({ title, subtitle, badgeText }: WorkspaceHeaderProps) {
  const { openWorkspaceModal, capabilities } = useAuth();
  const { storefronts, currentStorefront, selectStorefront } = useOperatingStorefronts();
  const [storefrontMenuOpen, setStorefrontMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (!storefrontMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setStorefrontMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setStorefrontMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [storefrontMenuOpen]);

  const navItems = [
    { key: 'today', label: 'Today', path: '/admin', icon: BarChart3, allowed: capabilities.isAdmin },
    {
      key: 'orders',
      label: 'Orders',
      path: '/warehouse',
      icon: ClipboardList,
      allowed: capabilities.canAccessWarehouse,
    },
    {
      key: 'stock',
      label: 'Stock',
      path: '/inventory',
      icon: Package,
      allowed: capabilities.canAccessInventory,
    },
    {
      key: 'more',
      label: 'More',
      path: '/finance',
      icon: MoreHorizontal,
      allowed: capabilities.canAccessFinance,
    },
  ].filter((item) => item.allowed);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] bg-ink p-4 text-white shadow-xs">
        <div className="min-w-0">
          <span className="inline-block rounded-full bg-gold px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-ink">
            {badgeText}
          </span>
          <h1 className="mt-1.5 truncate text-lg font-extrabold text-white">{title}</h1>
          <p className="text-xs text-white/75">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {storefronts.length > 0 && capabilities.isAdmin ? (
            <div ref={menuRef} className="relative">
              <button
                type="button"
                aria-label={`Active storefront: ${currentStorefront?.name ?? 'Makthal'}`}
                aria-haspopup="menu"
                aria-expanded={storefrontMenuOpen}
                onClick={() => setStorefrontMenuOpen((open) => !open)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl border border-white/15 bg-white/10 px-3.5 py-2 text-xs font-bold text-white hover:bg-white/20"
              >
                <Store className="h-3.5 w-3.5 text-gold" aria-hidden="true" />
                <span className="text-white/75">Storefront:</span>
                <span>{currentStorefront?.name ?? 'Makthal'}</span>
                <span
                  className={`h-2 w-2 rounded-full ${
                    currentStorefront?.isOperating ? 'bg-cta ring-2 ring-white/50' : 'bg-white/40'
                  }`}
                  aria-hidden="true"
                />
                <ChevronDown className="h-3.5 w-3.5 text-white/70" aria-hidden="true" />
              </button>

              {storefrontMenuOpen ? (
                <div
                  role="menu"
                  aria-label="Storefront selector"
                  className="absolute right-0 top-full z-30 mt-1.5 w-64 rounded-2xl border border-line bg-white p-1.5 text-ink shadow-xl"
                >
                  <p className="px-2.5 py-1.5 text-[10px] font-extrabold uppercase tracking-wide text-muted">
                    Storefronts (Operating default)
                  </p>
                  <div className="space-y-1">
                    {storefronts.map((sf) => {
                      const selected = sf.id === currentStorefront?.id;
                      return (
                        <button
                          key={sf.id}
                          type="button"
                          role="menuitem"
                          disabled={!sf.isOperating}
                          onClick={() => {
                            if (!sf.isOperating) return;
                            selectStorefront(sf);
                            setStorefrontMenuOpen(false);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition ${
                            !sf.isOperating
                              ? 'cursor-not-allowed bg-bg text-muted opacity-55'
                              : selected
                                ? 'bg-tint font-bold text-ink'
                                : 'hover:bg-tint/60'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="truncate font-bold text-ink">{sf.name}</p>
                            <p className="truncate text-[10px] text-muted">
                              {sf.hubName ? `${sf.hubName} · ` : ''}
                              {sf.state}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                sf.isOperating
                                  ? 'bg-tint text-brand'
                                  : 'bg-disabled text-muted'
                              }`}
                            >
                              {sf.isOperating ? 'Operating' : 'Not operating'}
                            </span>
                            {selected ? (
                              <Check className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                            ) : null}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {capabilities.hasMultipleRoles ? (
            <button
              type="button"
              onClick={openWorkspaceModal}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-2xl bg-white/10 px-3.5 py-2 text-xs font-bold text-white hover:bg-white/20"
            >
              <ArrowLeftRight className="h-3.5 w-3.5 text-gold" aria-hidden="true" />
              Switch Workspace
            </button>
          ) : null}
        </div>
      </div>

      {/* Unified Mobile Admin Nav: Today, Orders, Stock, More (L8) */}
      {navItems.length > 0 ? (
      <nav
        aria-label="Admin workspace navigation"
        className="flex gap-1.5 rounded-2xl border border-line bg-white p-1.5 shadow-2xs"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active =
            item.key === 'more'
              ? location.pathname.startsWith('/finance') ||
                location.pathname.startsWith('/support-desk')
              : location.pathname.startsWith(item.path);
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => navigate(item.path)}
              className={`flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold transition ${
                active ? 'bg-ink text-white' : 'text-muted hover:bg-tint hover:text-ink'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
      ) : null}
    </div>
  );
}

export function WorkspaceUnauthorized({ workspaceName }: { readonly workspaceName: string }) {
  const { user, isLoading, openAuthModal } = useAuth();

  if (isLoading) {
    return (
      <div className="rounded-[20px] border border-line bg-white p-8 text-center shadow-xs">
        <p className="text-sm font-bold text-muted">Checking workspace access…</p>
      </div>
    );
  }

  return (
    <div className="rounded-[20px] border border-line bg-white p-8 text-center shadow-xs">
      <ShieldAlert className="mx-auto h-10 w-10 text-warn-ink" />
      <h1 className="mt-3 text-lg font-extrabold text-ink">{workspaceName}</h1>
      <p className="mt-1 text-xs text-muted">
        {user
          ? 'Your account does not currently hold the required role for this workspace. All privileged actions are enforced by PostgreSQL RLS.'
          : 'Sign in with an authorized Mana Oori staff account to access this workspace.'}
      </p>
      {!user ? (
        <button
          type="button"
          onClick={() => openAuthModal('signin')}
          className="mt-4 h-[52px] rounded-2xl bg-brand px-6 text-sm font-bold text-white"
        >
          Sign In
        </button>
      ) : null}
    </div>
  );
}
