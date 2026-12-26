import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Town } from '@/entities/town';
import { HomeLoadScreen } from '@/features/customer-flow/ui/HomeLoadScreen';
import { HomeScreen } from '@/features/customer-flow/ui/HomeScreen';
import { HomePage } from '@/pages/HomePage/ui/HomePage';
import { TownHomePage } from '@/pages/TownHomePage/ui/TownHomePage';

const authState = vi.hoisted(() => ({
  profile: null as { preferred_town_id?: string | null } | null,
  isLoading: false,
}));

const townState = vi.hoisted(() => ({
  launchedTowns: [] as Array<{ id: string; name: string; slug: string }>,
  isLoadingTowns: false,
  townsError: null as string | null,
  activeTown: null as { id: string; name: string; slug: string } | null,
  distanceKm: null as number | null,
  userCoords: null as { lat: number; lng: number } | null,
  geoStatus: 'idle',
  geoErrorMessage: null as string | null,
  isSwitcherOpen: false,
  isWaitlistOpen: false,
  supabaseConfigured: true,
  setSwitcherOpen: vi.fn(),
  setWaitlistOpen: vi.fn(),
  selectTown: vi.fn(),
  resolveFromGps: vi.fn(),
  refetchTowns: vi.fn(),
}));

const townRepository = vi.hoisted(() => ({
  getTownBySlug: vi.fn(),
}));

const storefrontState = vi.hoisted(() => ({
  current: {
    hub: null as null | { is_open: boolean },
    listings: [] as unknown[],
    grocery: [] as unknown[],
    food: [] as unknown[],
    savings: [] as unknown[],
    isLoading: false,
    error: null as string | null,
    deliveryFeePaise: 2000,
    minOrderPaise: 20000,
    opensAtLabel: '7am',
    closesAtLabel: '7pm',
    hoursLabel: '7am–7pm',
  },
}));

vi.mock('@/features/auth', () => ({
  useAuth: () => authState,
}));

vi.mock('@/features/town-discovery', () => ({
  useTownContext: () => townState,
}));

vi.mock('@/shared/config/container', () => ({
  townRepository,
}));

vi.mock('@/features/customer-flow/model/useStorefront', () => ({
  useStorefront: () => storefrontState.current,
}));

const makthal = { id: 'town-1', name: 'Makthal', slug: 'makthal' } as Town;

function expectEnglishOnly() {
  const text = document.body.textContent ?? '';
  expect(text).not.toMatch(/[\u0C00-\u0C7F]/);
  expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
  expect(text).not.toMatch(/oorulo/i);
}

beforeEach(() => {
  authState.profile = null;
  authState.isLoading = false;
  townState.launchedTowns = [];
  townState.isLoadingTowns = false;
  townState.townsError = null;
  townState.activeTown = null;
  townState.distanceKm = null;
  townState.userCoords = null;
  townState.geoStatus = 'idle';
  townState.geoErrorMessage = null;
  townState.supabaseConfigured = true;
  townState.setSwitcherOpen.mockReset();
  townState.setWaitlistOpen.mockReset();
  townState.selectTown.mockReset();
  townState.resolveFromGps.mockReset();
  townState.refetchTowns.mockReset();
  townRepository.getTownBySlug.mockReset();
  storefrontState.current = {
    hub: null,
    listings: [],
    grocery: [],
    food: [],
    savings: [],
    isLoading: false,
    error: null,
    deliveryFeePaise: 2000,
    minOrderPaise: 20000,
    opensAtLabel: '7am',
    closesAtLabel: '7pm',
    hoursLabel: '7am–7pm',
  };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('R_HomeLoad — Mana Oori home loading screen', () => {
  it('renders the exact prototype skeleton layout without visible copy or actions', () => {
    const { container } = render(<HomeLoadScreen />);

    const root = container.firstElementChild;
    expect(root).toHaveClass(
      'relative',
      'mx-auto',
      'flex',
      'min-h-dvh',
      'w-full',
      'max-w-[560px]',
      'flex-col',
      'overflow-hidden',
      'bg-bg',
      'font-medium',
      'text-ink',
    );

    const region = screen.getByRole('status', { name: 'Loading home' });
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toHaveClass('flex', 'flex-1', 'flex-col', 'gap-3.5', 'p-4');

    const children = Array.from(region.children) as HTMLElement[];
    expect(children).toHaveLength(6);

    const [topBar, hero, strip, label, , bottomCard] = children;
    const grid = children[4] as HTMLElement;
    expect(topBar).toHaveClass(
      'flex-none',
      'w-full',
      'h-12',
      'rounded-[14px]',
      'bg-[#E3EFEE]',
    );
    expect(hero).toHaveClass(
      'flex-none',
      'w-full',
      'h-40',
      'rounded-[14px]',
      'bg-[#E3EFEE]',
    );
    expect(strip).toHaveClass(
      'flex-none',
      'w-full',
      'h-[70px]',
      'rounded-[14px]',
      'bg-[#E3EFEE]',
    );
    expect(label).toHaveClass(
      'flex-none',
      'w-1/2',
      'h-5',
      'rounded-[14px]',
      'bg-[#E3EFEE]',
    );
    expect(grid).toHaveClass('grid', 'grid-cols-4', 'gap-2');
    expect(Array.from(grid.children)).toHaveLength(8);
    for (const tile of Array.from(grid.children)) {
      expect(tile).toHaveClass(
        'flex-none',
        'w-full',
        'h-20',
        'rounded-[14px]',
        'bg-[#E3EFEE]',
      );
      expect(tile).toHaveAttribute('aria-hidden', 'true');
    }
    expect(bottomCard).toHaveClass(
      'flex-none',
      'w-full',
      'h-[180px]',
      'rounded-[14px]',
      'bg-[#E3EFEE]',
    );

    expect(container.querySelectorAll('[data-skeleton="true"]')).toHaveLength(13);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(container.innerHTML).not.toContain('R_Home.dc.html');
    expectEnglishOnly();
  });

  it('replaces the home screen while the storefront is loading', () => {
    storefrontState.current = {
      ...storefrontState.current,
      isLoading: true,
    };

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <HomeScreen town={makthal} />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByRole('status', { name: 'Loading home' })).toBeInTheDocument();
    expect(screen.queryByText('Mana Oori')).not.toBeInTheDocument();

    storefrontState.current = {
      ...storefrontState.current,
      isLoading: false,
    };

    rerender(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <HomeScreen town={makthal} />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(
      screen.queryByRole('status', { name: 'Loading home' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Mana Oori')).toBeInTheDocument();
  });

  it('shows R_HomeLoad from the store-home route while auth or towns load', () => {
    authState.isLoading = true;
    const { rerender } = render(<HomePage forceStoreHome />);
    expect(screen.getByRole('status', { name: 'Loading home' })).toBeInTheDocument();

    authState.isLoading = false;
    townState.isLoadingTowns = true;
    rerender(<HomePage forceStoreHome />);
    expect(screen.getByRole('status', { name: 'Loading home' })).toBeInTheDocument();
  });

  it('shows R_HomeLoad while a town route resolves its town', async () => {
    townRepository.getTownBySlug.mockImplementation(
      () => new Promise<never>(() => undefined),
    );
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/t/makthal']}>
          <Routes>
            <Route path="/t/:townSlug" element={<TownHomePage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByRole('status', { name: 'Loading home' })).toBeInTheDocument();
    await waitFor(() => {
      expect(townRepository.getTownBySlug).toHaveBeenCalledWith('makthal');
    });
  });
});
