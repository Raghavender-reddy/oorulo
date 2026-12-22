import {
  ClipboardList,
  Home,
  Layers,
  LogIn,
  LogOut,
  ShieldCheck,
  ShoppingBag,
  Store,
  Truck,
  User,
  UtensilsCrossed,
} from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { computeCartTotals, useCartStore } from '@/features/cart';
import { NotificationBell } from '@/features/notifications';
import { useTownContext } from '@/features/town-discovery';
import { ManaOoriLogo } from '@/shared/ui/ManaOoriBrand';

export interface NavbarProps {
  /** When true, shows the Cart tab linking to `/cart` instead of only the drawer icon. */
  readonly discoveryMode?: boolean;
}

export function Navbar({ discoveryMode = false }: NavbarProps = {}) {
  const location = useLocation();
  const navigate = useNavigate();
  const { activeTown } = useTownContext();
  const {
    user,
    profile,
    capabilities,
    visibleNavPages,
    activeWorkspace,
    openAuthModal,
    openWorkspaceModal,
    signOut,
  } = useAuth();
  const { shop, items, setDrawerOpen } = useCartStore();
  const totals = computeCartTotals(items, shop);

  const discoverPath = activeTown ? `/t/${activeTown.slug}` : '/home';
  const viewParam = new URLSearchParams(location.search).get('view');
  const onTownRoute =
    location.pathname === '/' ||
    location.pathname === '/home' ||
    (location.pathname.startsWith('/t/') && !location.pathname.includes('/shop/'));

  const isFood =
    location.pathname.startsWith('/restaurant/') || (onTownRoute && viewParam === 'food');
  const isOrders = location.pathname === '/orders' || location.pathname.startsWith('/orders/');
  const isCart = location.pathname === '/cart';
  const isProfile =
    location.pathname === '/profile' || location.pathname.includes('/addresses');
  const isHome =
    onTownRoute &&
    !isFood &&
    !location.pathname.includes('/addresses') &&
    !location.pathname.includes('/address');
  const isSeller =
    location.pathname.startsWith('/seller') || location.pathname.startsWith('/restaurant');
  const isAdmin = location.pathname.startsWith('/town-admin');

  const showAdminTab =
    capabilities.isAdmin && (visibleNavPages.admin || activeWorkspace === 'admin');
  const showSellerTab = capabilities.isSeller;
  const showDeliveryTab =
    capabilities.authorizedWorkspaces.includes('delivery') &&
    (!capabilities.isAdmin || activeWorkspace === 'delivery');

  const navItems: Array<{
    readonly key: string;
    readonly label: string;
    readonly icon: typeof Home;
    readonly active: boolean;
    readonly to: string;
    readonly badge?: number;
  }> = [
    { key: 'home', label: 'Home', icon: Home, active: isHome, to: discoverPath },
    { key: 'food', label: 'Food', icon: UtensilsCrossed, active: isFood, to: `${discoverPath}?view=food` },
    { key: 'orders', label: 'Orders', icon: ClipboardList, active: isOrders, to: '/orders' },
    {
      key: 'cart',
      label: 'Cart',
      icon: ShoppingBag,
      active: isCart,
      badge: totals.itemCount > 0 ? totals.itemCount : undefined,
      to: '/cart',
    },
    { key: 'profile', label: 'Profile', icon: User, active: isProfile, to: '/profile' },
    ...(showSellerTab
      ? [{ key: 'seller', label: 'Restaurant', icon: Store, active: isSeller, to: '/restaurant' }]
      : []),
    ...(showDeliveryTab
      ? [
          {
            key: 'delivery',
            label: 'Deliveries',
            icon: Truck,
            active: location.pathname.startsWith('/delivery'),
            to: '/delivery',
          },
        ]
      : []),
    ...(showAdminTab
      ? [{ key: 'admin', label: 'Admin', icon: ShieldCheck, active: isAdmin, to: '/town-admin' }]
      : []),
  ];

  return (
    <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-2 px-4 sm:px-6 md:h-16 md:max-w-6xl md:gap-4 lg:max-w-7xl lg:px-8">
      <div className="flex shrink-0 items-center gap-2">
        <Link to="/" className="transition hover:opacity-85">
          <ManaOoriLogo compact showTagline={false} />
        </Link>
      </div>

      {/* Desktop primary navigation (replaces mobile BottomNavBar on md+) */}
      <nav aria-label="Desktop navigation" className="hidden items-center gap-1 md:flex">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => navigate(item.to)}
              aria-current={item.active ? 'page' : undefined}
              className={`relative inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-extrabold transition ${
                item.active
                  ? 'bg-tint text-brand'
                  : 'text-muted hover:bg-bg hover:text-ink'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
              {item.badge ? (
                <span className="ml-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-cta px-1.5 text-[10px] font-bold text-white">
                  {item.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      <div className="flex shrink-0 items-center gap-1.5 md:gap-2">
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

        {!discoveryMode ? (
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
        ) : null}

        {user ? (
          <div className="flex items-center gap-1">
            <Link
              to="/profile"
              className="hidden items-center gap-1 rounded-full bg-tint px-3 py-1.5 text-xs font-bold text-brand transition hover:bg-brand/15 md:inline-flex"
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
            className="inline-flex items-center gap-1 rounded-full bg-cta px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95 md:px-4 md:py-2"
          >
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            Sign In
          </button>
        )}
      </div>
    </div>
  );
}
