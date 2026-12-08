import { Compass, Package, ShieldCheck, ShoppingBag, Store } from 'lucide-react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AuthModal } from '@/features/auth';
import { PwaInstallBanner } from '@/features/pwa-install';
import { WaitlistModal, useTownContext } from '@/features/town-discovery';
import { HomePage } from '@/pages/HomePage';
import { OrdersPage } from '@/pages/OrdersPage';
import { SellerDashboardPage } from '@/pages/SellerDashboardPage';
import { ShopDetailPage } from '@/pages/ShopDetailPage';
import { TownAdminPage } from '@/pages/TownAdminPage';
import { TownHomePage } from '@/pages/TownHomePage';
import { SafeAreaShell } from '@/shared/ui/SafeAreaShell';
import { CartDrawer, StickyBasketBar } from '@/widgets/CartDrawer';
import { Navbar } from '@/widgets/Navbar';

function BottomNavBar() {
  const location = useLocation();
  const navigate = useNavigate();
  const { activeTown } = useTownContext();

  const discoverPath = activeTown ? `/t/${activeTown.slug}` : '/';
  const searchParams = new URLSearchParams(location.search);
  const isCollections =
    (location.pathname === '/' || location.pathname.startsWith('/t/')) &&
    searchParams.get('view') === 'collections';
  const isDiscover =
    (location.pathname === '/' || location.pathname.startsWith('/t/')) && !isCollections;
  const isOrders = location.pathname.startsWith('/orders');
  const isSeller = location.pathname.startsWith('/seller');
  const isAdmin = location.pathname.startsWith('/town-admin');

  return (
    <nav
      aria-label="Primary navigation"
      className="mx-auto grid h-14 max-w-4xl grid-cols-5 items-center px-2"
    >
      <button
        type="button"
        onClick={() => navigate(discoverPath)}
        className={`relative flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
          isDiscover ? 'text-emerald-600' : 'text-slate-500 hover:text-slate-900'
        }`}
      >
        {isDiscover ? <span className="absolute top-0 h-0.5 w-8 rounded-full bg-emerald-600" /> : null}
        <Compass className="h-5 w-5" aria-hidden="true" />
        Explore
      </button>

      <button
        type="button"
        onClick={() => navigate(`${discoverPath}?view=collections`)}
        className={`relative flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
          isCollections ? 'text-emerald-600' : 'text-slate-500 hover:text-slate-900'
        }`}
      >
        {isCollections ? (
          <span className="absolute top-0 h-0.5 w-8 rounded-full bg-emerald-600" />
        ) : null}
        <ShoppingBag className="h-5 w-5" aria-hidden="true" />
        Collections
      </button>

      <button
        type="button"
        onClick={() => navigate('/orders')}
        className={`relative flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
          isOrders ? 'text-emerald-600' : 'text-slate-500 hover:text-slate-900'
        }`}
      >
        {isOrders ? <span className="absolute top-0 h-0.5 w-8 rounded-full bg-emerald-600" /> : null}
        <Package className="h-5 w-5" aria-hidden="true" />
        Orders
      </button>

      <button
        type="button"
        onClick={() => navigate('/seller')}
        className={`relative flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
          isSeller ? 'text-emerald-600' : 'text-slate-500 hover:text-slate-900'
        }`}
      >
        {isSeller ? <span className="absolute top-0 h-0.5 w-8 rounded-full bg-emerald-600" /> : null}
        <Store className="h-5 w-5" aria-hidden="true" />
        Seller
      </button>

      <button
        type="button"
        onClick={() => navigate('/town-admin')}
        className={`relative flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
          isAdmin ? 'text-emerald-600' : 'text-slate-500 hover:text-slate-900'
        }`}
      >
        {isAdmin ? <span className="absolute top-0 h-0.5 w-8 rounded-full bg-emerald-600" /> : null}
        <ShieldCheck className="h-5 w-5" aria-hidden="true" />
        Admin
      </button>
    </nav>
  );
}

export function AppRouter() {
  return (
    <>
      <SafeAreaShell
        header={<Navbar />}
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
          <Route path="/orders" element={<OrdersPage />} />
          <Route path="/seller" element={<SellerDashboardPage />} />
          <Route path="/town-admin" element={<TownAdminPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </SafeAreaShell>
      <AuthModal />
      <WaitlistModal />
      <CartDrawer />
    </>
  );
}
