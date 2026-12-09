import {
  Heart,
  Home,
  LayoutGrid,
  MapPin,
  Package,
  ShieldCheck,
  Store,
  User,
} from 'lucide-react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AuthModal, WorkspaceSwitcherModal, useAuth } from '@/features/auth';
import { PwaInstallBanner } from '@/features/pwa-install';
import { WaitlistModal, useTownContext } from '@/features/town-discovery';
import { HomePage } from '@/pages/HomePage';
import { OrdersPage } from '@/pages/OrdersPage';
import { ProfilePage } from '@/pages/ProfilePage';
import { SavedPage } from '@/pages/SavedPage';
import { SellerDashboardPage } from '@/pages/SellerDashboardPage';
import { ShopDetailPage } from '@/pages/ShopDetailPage';
import { TownAdminPage } from '@/pages/TownAdminPage';
import { TownHomePage } from '@/pages/TownHomePage';
import { UiKitPage } from '@/pages/UiKitPage';
import { WelcomePage } from '@/pages/WelcomePage';
import { SafeAreaShell } from '@/shared/ui/SafeAreaShell';
import { CartDrawer, StickyBasketBar } from '@/widgets/CartDrawer';
import { Navbar } from '@/widgets/Navbar';

interface NavTabItem {
  readonly key: string;
  readonly label: string;
  readonly active: boolean;
  readonly onClick: () => void;
  readonly icon: typeof Home;
}

function BottomNavBar() {
  const location = useLocation();
  const navigate = useNavigate();
  const { activeTown } = useTownContext();
  const { capabilities, visibleNavPages, activeWorkspace } = useAuth();

  const discoverPath = activeTown ? `/t/${activeTown.slug}` : '/';
  const searchParams = new URLSearchParams(location.search);
  const viewParam = searchParams.get('view');

  const onTownRoute =
    location.pathname === '/' ||
    (location.pathname.startsWith('/t/') && !location.pathname.includes('/shop/'));

  const isCollections = onTownRoute && viewParam === 'collections';
  const isMap = onTownRoute && viewParam === 'map';
  const isHome = onTownRoute && !isCollections && !isMap;
  const isSaved = location.pathname.startsWith('/saved');
  const isOrders = location.pathname.startsWith('/orders');
  const isSeller = location.pathname.startsWith('/seller');
  const isAdmin = location.pathname.startsWith('/town-admin');
  const isProfile = location.pathname.startsWith('/profile');

  const tabs: NavTabItem[] = [
    {
      key: 'home',
      label: 'Home',
      active: isHome,
      onClick: () => navigate(discoverPath),
      icon: Home,
    },
    {
      key: 'shop',
      label: 'Shop',
      active: isCollections,
      onClick: () => navigate(`${discoverPath}?view=collections`),
      icon: LayoutGrid,
    },
  ];

  const showAdminTab =
    capabilities.isAdmin && (visibleNavPages.admin || activeWorkspace === 'admin');
  const showSellerTab =
    capabilities.isSeller && (visibleNavPages.seller || activeWorkspace === 'seller');

  if (visibleNavPages.saved && !showAdminTab && !showSellerTab) {
    tabs.push({
      key: 'saved',
      label: 'Saved',
      active: isSaved || isOrders,
      onClick: () => navigate('/saved'),
      icon: Heart,
    });
  } else if (showAdminTab || showSellerTab) {
    tabs.push({
      key: 'orders',
      label: 'Orders',
      active: isOrders || isSaved,
      onClick: () => navigate('/orders'),
      icon: Package,
    });
  }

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

  if (visibleNavPages.map && !showAdminTab && !showSellerTab) {
    tabs.push({
      key: 'map',
      label: 'Map',
      active: isMap,
      onClick: () => navigate(`${discoverPath}?view=map`),
      icon: MapPin,
    });
  }

  tabs.push({
    key: 'profile',
    label: 'Profile',
    active: isProfile,
    onClick: () => navigate('/profile'),
    icon: User,
  });

  return (
    <nav
      aria-label="Primary navigation"
      className="mx-auto grid h-14 max-w-4xl grid-flow-col auto-cols-fr items-center px-1"
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        return (
          <button
            key={tab.key}
            type="button"
            onClick={tab.onClick}
            className={`relative flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
              tab.active ? 'text-emerald-600' : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            {tab.active ? (
              <span className="absolute top-0 h-0.5 w-8 rounded-full bg-emerald-600" />
            ) : null}
            <Icon className="h-5 w-5" aria-hidden="true" />
            <span className="truncate">{tab.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

export function AppRouter() {
  const location = useLocation();
  const isCollections = new URLSearchParams(location.search).get('view') === 'collections';
  const isGroceryHeroRoute =
    !isCollections &&
    (location.pathname === '/' ||
      (location.pathname.startsWith('/t/') && !location.pathname.includes('/shop/')));

  return (
    <>
      <SafeAreaShell
        header={isGroceryHeroRoute ? undefined : <Navbar />}
        topBanner={<PwaInstallBanner />}
        bottomBar={
          <>
            <StickyBasketBar />
            <BottomNavBar />
          </>
        }
      >
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/t/:townSlug" element={<TownHomePage />} />
          <Route path="/t/:townSlug/shop/:shopSlug" element={<ShopDetailPage />} />
          <Route path="/saved" element={<SavedPage />} />
          <Route path="/orders" element={<OrdersPage />} />
          <Route path="/seller" element={<SellerDashboardPage />} />
          <Route path="/town-admin" element={<TownAdminPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/welcome" element={<WelcomePage />} />
          <Route path="/ui-kit" element={<UiKitPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </SafeAreaShell>
      <AuthModal />
      <WorkspaceSwitcherModal />
      <WaitlistModal />
      <CartDrawer />
    </>
  );
}
