import { Suspense, lazy, type ReactElement } from 'react';
import {
  ClipboardList,
  Home,
  ShieldCheck,
  ShoppingBag,
  Store,
  Truck,
  User,
  UtensilsCrossed,
} from 'lucide-react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AuthModal, WorkspaceSwitcherModal, useAuth } from '@/features/auth';
import { computeCartTotals, useCartStore } from '@/features/cart';
import { CartPage } from '@/features/customer-flow/ui/CartPage';
import { AddressBookPage } from '@/features/customer-flow/ui/AddressBookPage';
import { AddressPage } from '@/features/customer-flow/ui/AddressPage';
import { LocationCheckPage } from '@/features/customer-flow/ui/LocationCheckPage';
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
import { ShopDetailPage } from '@/pages/ShopDetailPage';
import { SupportPage } from '@/pages/SupportPage/ui/SupportPage';
import { TownAdminPage } from '@/pages/TownAdminPage';
import { TownHomePage } from '@/pages/TownHomePage';
const LazyUiKitPage = lazy(() =>
  import('@/pages/UiKitPage').then((m) => ({
    default: m.UiKitPage,
  })),
);
import { WelcomePage } from '@/pages/WelcomePage';
import { RestaurantOwnerPage } from '@/pages/RestaurantOwnerPage';
import { AdminWorkspacePage } from '@/pages/workspaces/AdminWorkspacePage';
import { DeliveryWorkspacePage } from '@/pages/workspaces/DeliveryWorkspacePage';
import { FinanceWorkspacePage } from '@/pages/workspaces/FinanceWorkspacePage';
import { InventoryWorkspacePage } from '@/pages/workspaces/InventoryWorkspacePage';
const LazyQaWorkspacePage = import.meta.env.DEV
  ? lazy(() =>
      import('@/pages/workspaces/QaWorkspacePage').then((m) => ({
        default: m.QaWorkspacePage,
      })),
    )
  : null;
import { SupportDeskPage } from '@/pages/workspaces/SupportDeskPage';
import { WarehouseWorkspacePage } from '@/pages/workspaces/WarehouseWorkspacePage';
import { SafeAreaShell } from '@/shared/ui/SafeAreaShell';
import { Toaster } from '@/shared/ui/Toaster';
import { BottomNav, type BottomNavItem } from '@/shared/ui/manaOoriKit';
import { CartDrawer, StickyBasketBar } from '@/widgets/CartDrawer';
import { Navbar } from '@/widgets/Navbar';

function BottomNavBar() {
  const location = useLocation();
  const navigate = useNavigate();
  const { activeTown } = useTownContext();
  const { capabilities, visibleNavPages, activeWorkspace } = useAuth();
  const cartItems = useCartStore((state) => state.items);
  const cartShop = useCartStore((state) => state.shop);
  const totals = computeCartTotals(cartItems, cartShop);

  const discoverPath = activeTown ? `/t/${activeTown.slug}` : '/home';
  const searchParams = new URLSearchParams(location.search);
  const viewParam = searchParams.get('view');

  const onTownRoute =
    location.pathname === '/' ||
    location.pathname === '/home' ||
    (location.pathname.startsWith('/t/') && !location.pathname.includes('/shop/'));

  const isFood =
    location.pathname.startsWith('/restaurant/') ||
    (onTownRoute && viewParam === 'food');
  const isOrders = location.pathname === '/orders' || location.pathname.startsWith('/orders/');
  const isCart = location.pathname === '/cart';
  const isProfile =
    location.pathname === '/profile' || location.pathname.includes('/addresses');
  const isHome =
    onTownRoute &&
    !isFood &&
    !location.pathname.includes('/addresses') &&
    !location.pathname.includes('/address');
  const isSeller = location.pathname.startsWith('/seller') || location.pathname.startsWith('/restaurant');
  const isAdmin =
    location.pathname.startsWith('/admin') || location.pathname.startsWith('/town-admin');

  const tabs: BottomNavItem[] = [
    {
      key: 'home',
      label: 'Home',
      icon: <Home className="h-5 w-5" aria-hidden="true" />,
      active: isHome,
      onClick: () => navigate(discoverPath),
    },
    {
      key: 'food',
      label: 'Food',
      icon: <UtensilsCrossed className="h-5 w-5" aria-hidden="true" />,
      active: isFood,
      onClick: () => navigate(`${discoverPath}?view=food`),
    },
    {
      key: 'orders',
      label: 'Orders',
      icon: <ClipboardList className="h-5 w-5" aria-hidden="true" />,
      active: isOrders,
      onClick: () => navigate('/orders'),
    },
    {
      key: 'cart',
      label: 'Cart',
      icon: <ShoppingBag className="h-5 w-5" aria-hidden="true" />,
      active: isCart,
      badge:
        totals.itemCount > 0
          ? `${totals.itemCount} ${totals.itemCount === 1 ? 'item' : 'items'}`
          : undefined,
      onClick: () => navigate('/cart'),
    },
    {
      key: 'profile',
      label: 'Profile',
      icon: <User className="h-5 w-5" aria-hidden="true" />,
      active: isProfile,
      onClick: () => navigate('/profile'),
    },
  ];

  const showAdminTab =
    capabilities.isAdmin && (visibleNavPages.admin || activeWorkspace === 'admin');
  // A restaurant owner always sees their tab; a rider always sees Deliveries.
  const showSellerTab = capabilities.isSeller;
  const showDeliveryTab =
    capabilities.authorizedWorkspaces.includes('delivery') && (!capabilities.isAdmin || activeWorkspace === 'delivery');

  if (showSellerTab) {
    tabs.push({
      key: 'seller',
      label: 'My shop',
      icon: <Store className="h-5 w-5" aria-hidden="true" />,
      active: isSeller,
      onClick: () => navigate('/restaurant'),
    });
  }

  if (showDeliveryTab) {
    tabs.push({
      key: 'delivery',
      label: 'Deliveries',
      icon: <Truck className="h-5 w-5" aria-hidden="true" />,
      active: location.pathname.startsWith('/delivery'),
      onClick: () => navigate('/delivery'),
    });
  }

  if (showAdminTab) {
    tabs.push({
      key: 'admin',
      label: 'Admin',
      icon: <ShieldCheck className="h-5 w-5" aria-hidden="true" />,
      active: isAdmin,
      onClick: () => navigate('/admin'),
    });
  }

  return <BottomNav items={tabs} layout="icons" ariaLabel="Primary navigation" />;
}

/** Signed-in users without access never see a staff page. Guests still get the sign-in prompt. */
function staffOnly(
  allowed: boolean,
  signedIn: boolean,
  loading: boolean,
  page: ReactElement,
): ReactElement {
  if (loading) {
    return <p className="p-8 text-center text-sm font-bold text-muted">Loading workspace…</p>;
  }
  return signedIn && !allowed ? <Navigate to="/home" replace /> : page;
}

export function AppRouter() {
  const location = useLocation();
  const { capabilities, user, isLoading } = useAuth();
  const isSuperAdmin = capabilities.roles.includes('SUPER_ADMIN');

  const isStaffRoute =
    location.pathname.startsWith('/admin') ||
    location.pathname.startsWith('/town-admin') ||
    location.pathname.startsWith('/warehouse') ||
    location.pathname.startsWith('/inventory') ||
    location.pathname.startsWith('/finance') ||
    location.pathname.startsWith('/support-desk') ||
    location.pathname.startsWith('/delivery') ||
    location.pathname === '/restaurant' ||
    location.pathname.startsWith('/qa');

  const isOnboardingRoute =
    location.pathname === '/' ||
    location.pathname.startsWith('/welcome') ||
    location.pathname.startsWith('/login') ||
    location.pathname.startsWith('/location');

  const isStoreDiscoveryRoute =
    !isOnboardingRoute &&
    (location.pathname === '/home' ||
      location.pathname === '/cart' ||
      location.pathname.endsWith('/address') ||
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
          <Route path="/location" element={<LocationCheckPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      ) : (
        <SafeAreaShell
          header={isStoreDiscoveryRoute ? undefined : <Navbar />}
          desktopHeader={isStoreDiscoveryRoute ? <Navbar discoveryMode /> : undefined}
          topBanner={<PwaInstallBanner />}
          bottomBar={
            <>
              {isStoreDiscoveryRoute || isStaffRoute ? null : <StickyBasketBar />}
              <BottomNavBar />
            </>
          }
        >
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/home" element={<HomePage forceStoreHome />} />
            <Route path="/t/:townSlug" element={<TownHomePage />} />
            <Route path="/t/:townSlug/shop/:shopSlug" element={<ShopDetailPage />} />
            <Route path="/cart" element={<CartPage />} />
            <Route path="/t/:townSlug/address" element={<AddressPage />} />
            <Route path="/t/:townSlug/addresses" element={<AddressBookPage />} />
            <Route path="/restaurant/:restaurantSlug" element={<RestaurantMenuPage />} />
            <Route path="/saved" element={<SavedPage />} />
            <Route path="/orders" element={<OrdersPage />} />
            <Route path="/seller" element={<Navigate to="/restaurant" replace />} />
            <Route path="/restaurant" element={staffOnly(capabilities.isSeller, Boolean(user), isLoading, <RestaurantOwnerPage />)} />
            <Route
              path="/town-admin"
              element={
                staffOnly(capabilities.isAdmin, Boolean(user), isLoading, <TownAdminPage />)
              }
            />
            <Route path="/admin" element={staffOnly(capabilities.isAdmin, Boolean(user), isLoading, <AdminWorkspacePage />)} />
            <Route
              path="/qa"
              element={
                LazyQaWorkspacePage && isSuperAdmin ? (
                  <Suspense
                    fallback={
                      <p className="p-8 text-center text-sm font-bold text-muted">
                        Loading workspace…
                      </p>
                    }
                  >
                    <LazyQaWorkspacePage />
                  </Suspense>
                ) : (
                  <Navigate to="/" replace />
                )
              }
            />
            <Route path="/inventory" element={staffOnly(capabilities.canAccessInventory, Boolean(user), isLoading, <InventoryWorkspacePage />)} />
            <Route path="/warehouse" element={staffOnly(capabilities.canAccessWarehouse, Boolean(user), isLoading, <WarehouseWorkspacePage />)} />
            <Route path="/delivery" element={staffOnly(capabilities.canAccessDelivery, Boolean(user), isLoading, <DeliveryWorkspacePage />)} />
            <Route path="/support-desk" element={staffOnly(capabilities.canAccessSupport, Boolean(user), isLoading, <SupportDeskPage />)} />
            <Route path="/finance" element={staffOnly(capabilities.canAccessFinance, Boolean(user), isLoading, <FinanceWorkspacePage />)} />
            <Route path="/support" element={<SupportPage />} />
            <Route path="/help" element={<SupportPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/legal" element={<LegalPage />} />
            <Route path="/privacy" element={<LegalPage />} />
            <Route path="/terms" element={<LegalPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/welcome" element={<WelcomePage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/location" element={<LocationCheckPage />} />
            <Route
              path="/ui-kit"
              element={
                import.meta.env.DEV || isSuperAdmin ? (
                  <Suspense
                    fallback={
                      <p className="p-8 text-center text-sm font-bold text-muted">
                        Loading workspace…
                      </p>
                    }
                  >
                    <LazyUiKitPage />
                  </Suspense>
                ) : (
                  <Navigate to="/" replace />
                )
              }
            />
            <Route
              path="*"
              element={
                <div className="mx-auto max-w-md space-y-4 px-4 py-16 text-center">
                  <h1 className="text-2xl font-extrabold text-ink">Page not found</h1>
                  <p className="text-sm text-muted">
                    The page you are looking for does not exist or may have moved.
                  </p>
                  <button
                    type="button"
                    onClick={() => window.location.assign('/')}
                    className="inline-flex h-11 items-center justify-center rounded-xl bg-brand px-5 text-xs font-extrabold text-white"
                  >
                    Go to Home
                  </button>
                </div>
              }
            />
          </Routes>
        </SafeAreaShell>
      )}
      <AuthModal />
      <WorkspaceSwitcherModal />
      <WaitlistModal />
      <CartDrawer />
      <Toaster />
    </>
  );
}
