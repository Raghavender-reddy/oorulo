import { Compass, MapPin, MapPinPlus } from 'lucide-react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { PwaInstallBanner } from '@/features/pwa-install';
import { WaitlistModal, useTownContext } from '@/features/town-discovery';
import { HomePage } from '@/pages/HomePage';
import { TownHomePage } from '@/pages/TownHomePage';
import { SafeAreaShell } from '@/shared/ui/SafeAreaShell';
import { Navbar } from '@/widgets/Navbar';

function BottomNavBar() {
  const location = useLocation();
  const navigate = useNavigate();
  const { activeTown, setSwitcherOpen, setWaitlistOpen } = useTownContext();

  const isHome = location.pathname === '/';
  const isTownFeed = location.pathname.startsWith('/t/');

  return (
    <nav
      aria-label="Primary navigation"
      className="mx-auto grid h-14 max-w-4xl grid-cols-3 items-center px-2"
    >
      <button
        type="button"
        onClick={() => navigate('/')}
        className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
          isHome ? 'text-emerald-600' : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        <Compass className="h-5 w-5" aria-hidden="true" />
        Discover
      </button>

      <button
        type="button"
        onClick={() => {
          if (activeTown && !isTownFeed) {
            navigate(`/t/${activeTown.slug}`);
          } else {
            setSwitcherOpen(true);
          }
        }}
        className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
          isTownFeed ? 'text-emerald-600' : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        <MapPin className="h-5 w-5" aria-hidden="true" />
        {activeTown ? activeTown.name : 'Towns'}
      </button>

      <button
        type="button"
        onClick={() => setWaitlistOpen(true)}
        className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-slate-600 hover:text-slate-900"
      >
        <MapPinPlus className="h-5 w-5" aria-hidden="true" />
        Request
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
        bottomBar={<BottomNavBar />}
      >
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/t/:townSlug" element={<TownHomePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </SafeAreaShell>
      <WaitlistModal />
    </>
  );
}
