import {
  Home,
  LayoutGrid,
  Search,
  ShieldCheck,
  ShoppingBag,
  Store,
  User,
} from 'lucide-react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AuthModal, WorkspaceSwitcherModal, useAuth } from '@/features/auth';
import { computeCartTotals, useCartStore } from '@/features/cart';
import { PwaInstallBanner } from '@/features/pwa-install';
import { WaitlistModal, useTownContext } from '@/features/town-discovery';
import { HomePage } from '@/pages/HomePage';
import { LegalPage } from '@/pages/LegalPage/ui/LegalPage';
import { LoginPage } from '@/pages/LoginPage';
import { NotificationsPage } from '@/pages/NotificationsPage/ui/NotificationsPage';
import { OrdersPage } from '@/pages/OrdersPage';
import { ProfilePage } from '@/pages/ProfilePage';
import { RestaurantMenuPage } from '@/pages/RestaurantMenuPage';
import { SavedPage } from '@/pages/SavedPage';
import { SellerDashboardPage } from '@/pages/SellerDashboardPage';
import { ShopDetailPage } from '@/pages/ShopDetailPage';
import { SupportPage } from '@/pages/SupportPage/ui/SupportPage';
import { TownAdminPage } from '@/pages/TownAdminPage';
import { TownHomePage } from '@/pages/TownHomePage';
import { UiKitPage } from '@/pages/UiKitPage';
import { WELCOME_SEEN_KEY, WelcomePage } from '@/pages/WelcomePage';
import { AdminWorkspacePage } from '@/pages/workspaces/AdminWorkspacePage';
import { DeliveryWorkspacePage } from '@/pages/workspaces/DeliveryWorkspacePage';
import { FinanceWorkspacePage } from '@/pages/workspaces/FinanceWorkspacePage';
import { InventoryWorkspacePage } from '@/pages/workspaces/InventoryWorkspacePage';
import { QaWorkspacePage } from '@/pages/workspaces/QaWorkspacePage';
import { SupportDeskPage } from '@/pages/workspaces/SupportDeskPage';
import { WarehouseWorkspacePage } from '@/pages/workspaces/WarehouseWorkspacePage';
import { formatPaiseToInr } from '@/shared/lib/format';
import { SafeAreaShell } from '@/shared/ui/SafeAreaShell';
import { CartDrawer, StickyBasketBar } from '@/widgets/CartDrawer';
import { Navbar } from '@/widgets/Navbar';

interface NavTabItem {
  readonly key: string;
  readonly label: string;
  readonly active: boolean;
  readonly onClick: () => void;
  readonly icon: typeof Home;
  readonly pillText?: string;
}

function BottomNavBar() {
  const location = useLocation();
  const navigate = useNavigate();
  const { activeTown } = useTownContext();
  const { capabilities, visibleNavPages, activeWorkspace } = useAuth();
  const cartItems = useCartStore((state) => state.items);
  const cartShop = useCartStore((state) => state.shop);
  const setDrawerOpen = useCartStore((state) => state.setDrawerOpen);
  const totals = computeCartTotals(cartItems, cartShop);

  const discoverPath = activeTown ? `/t/${activeTown.slug}` : '/home';
  const searchParams = new URLSearchParams(location.search);
  const viewParam = searchParams.get('view');

  const onTownRoute =
    location.pathname === '/' ||
    location.pathname === '/home' ||
    (location.pathname.startsWith('/t/') && !location.pathname.includes('/shop/'));

  const isCollections = onTownRoute && viewParam === 'collections';
  const isSearchView = onTownRoute && viewParam === 'search';
  const isHome = onTownRoute && !isCollections && !isSearchView;
  const isSeller = location.pathname.startsWith('/seller');
  const isAdmin = location.pathname.startsWith('/town-admin');
  const isProfile = location.pathname.startsWith('/profile') || location.pathname.startsWith('/orders');

  const tabs: NavTabItem[] = [
    {
      key: 'home',
      label: 'Home',
      active: isHome,
      onClick: () => navigate(discoverPath),
      icon: Home,
    },
    {
      key: 'categories',
      label: 'Categories',
      active: isCollections,
      onClick: () => navigate(`${discoverPath}?view=collections`),
      icon: LayoutGrid,
    },
    {
      key: 'search',
      label: 'Search',
      active: isSearchView,
      onClick: () => navigate(`${discoverPath}?view=search`),
      icon: Search,
    },
    {
      key: 'cart',
      label: 'Cart',
      active: false,
      onClick: () => setDrawerOpen(true),
      icon: ShoppingBag,
      pillText:
        totals.itemCount > 0
          ? `${totals.itemCount} ${totals.itemCount === 1 ? 'item' : 'items'} • ${formatPaiseToInr(totals.subtotalPaise)}`
          : undefined,
    },
  ];

  const showAdminTab =
    capabilities.isAdmin && (visibleNavPages.admin || activeWorkspace === 'admin');
  const showSellerTab =
    capabilities.isSeller && (visibleNavPages.seller || activeWorkspace === 'seller');

  if (showSellerTab) {
    tabs.push({
      key: 'seller',
      label: 'Seller',
      active: isSeller,
      onClick: () => navigate('/seller'),
      icon: Store,
    });
  }

  if (showAdminTab) {
    tabs.push({
      key: 'admin',
      label: 'Admin',
      active: isAdmin,
      onClick: () => navigate('/town-admin'),
      icon: ShieldCheck,
    });
  }

  tabs.push({
    key: 'account',
    label: 'Account',
    active: isProfile,
    onClick: () => navigate('/profile'),
    icon: User,
  });

  return (
    <nav
      aria-label="Primary navigation"
      className="mx-auto grid h-16 max-w-4xl grid-flow-col auto-cols-fr items-center bg-white px-2"
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        return (
          <button
            key={tab.key}
            type="button"
            onClick={tab.onClick}
            className={`relative flex h-full flex-col items-center justify-center gap-1 text-[11px] leading-none font-semibold transition-colors ${
              tab.active
                ? 'text-[var(--oorulo-primary)]'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            {tab.pillText ? (
              <span className="absolute -top-2 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#ef4444] px-2 py-0.5 text-[9px] font-bold text-white shadow-xs">
                {tab.pillText}
              </span>
            ) : null}
            <span
              className={`flex h-7 w-11 items-center justify-center rounded-full transition-colors ${
                tab.active
                  ? 'bg-[var(--oorulo-mint)] text-[var(--oorulo-primary)]'
                  : 'bg-transparent'
              }`}
            >
              <Icon
                className="h-5 w-5"
                strokeWidth={tab.active ? 2 : 1.75}
                aria-hidden="true"
              />
            </span>
            <span className="truncate text-center">{tab.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

export function AppRouter() {
  const location = useLocation();
  const { user, capabilities, isLoading: isAuthLoading } = useAuth();
  const isSuperAdmin = capabilities.roles.includes('SUPER_ADMIN');

  let welcomeEntered = false;
  try {
    welcomeEntered = sessionStorage.getItem(WELCOME_SEEN_KEY) === '1';
  } catch {
    welcomeEntered = false;
  }

  const isOnboardingRoute =
    location.pathname.startsWith('/welcome') ||
    location.pathname.startsWith('/login') ||
    (location.pathname === '/' && !isAuthLoading && !user && !welcomeEntered);

  const isStoreDiscoveryRoute =
    !isOnboardingRoute &&
    (location.pathname === '/' ||
      location.pathname === '/home' ||
      location.pathname.startsWith('/orders') ||
      location.pathname.startsWith('/restaurant/') ||
      (location.pathname.startsWith('/t/') && !location.pathname.includes('/shop/')));

  return (
    <>
      {isOnboardingRoute ? (
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/welcome" element={<WelcomePage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      ) : (
        <SafeAreaShell
          header={isStoreDiscoveryRoute ? undefined : <Navbar />}
          topBanner={<PwaInstallBanner />}
          bottomBar={
            <>
              {isStoreDiscoveryRoute ? null : <StickyBasketBar />}
              <BottomNavBar />
            </>
          }
        >
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/home" element={<HomePage forceStoreHome />} />
            <Route path="/t/:townSlug" element={<TownHomePage />} />
            <Route path="/t/:townSlug/shop/:shopSlug" element={<ShopDetailPage />} />
            <Route path="/restaurant/:restaurantSlug" element={<RestaurantMenuPage />} />
            <Route path="/saved" element={<SavedPage />} />
            <Route path="/orders" element={<OrdersPage />} />
            <Route path="/seller" element={<SellerDashboardPage />} />
            <Route path="/town-admin" element={<TownAdminPage />} />
            <Route path="/admin" element={<AdminWorkspacePage />} />
            <Route
              path="/qa"
              element={isSuperAdmin ? <QaWorkspacePage /> : <Navigate to="/" replace />}
            />
            <Route path="/inventory" element={<InventoryWorkspacePage />} />
            <Route path="/warehouse" element={<WarehouseWorkspacePage />} />
            <Route path="/delivery" element={<DeliveryWorkspacePage />} />
            <Route path="/support-desk" element={<SupportDeskPage />} />
            <Route path="/finance" element={<FinanceWorkspacePage />} />
            <Route path="/support" element={<SupportPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/legal" element={<LegalPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/welcome" element={<WelcomePage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/ui-kit"
              element={import.meta.env.DEV || isSuperAdmin ? <UiKitPage /> : <Navigate to="/" replace />}
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </SafeAreaShell>
      )}
      <AuthModal />
      <WorkspaceSwitcherModal />
      <WaitlistModal />
      <CartDrawer />
    </>
  );
}
