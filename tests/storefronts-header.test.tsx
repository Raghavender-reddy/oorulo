import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Town } from '@/entities/town';
import { computeCapabilitiesFromContext } from '@/features/auth';
import { resolveStorefronts } from '@/shared/lib/storefronts';
import { WorkspaceHeader } from '@/shared/ui/WorkspaceHeader';

const makeTown = (id: string, name: string, slug: string, state: string, is_launched = true): Town => ({
  id,
  name,
  slug,
  state,
  lat: 16.5011,
  lng: 77.5133,
  service_radius_meters: 15000,
  default_search_radius_meters: 10000,
  default_delivery_fee_paise: 2000,
  free_delivery_above_paise: 29900,
  commission_bps: 0,
  enabled_categories: ['Groceries', 'Food'],
  is_launched,
});

const { mockTables, mockSelectTown } = vi.hoisted(() => ({
  mockTables: {
    towns: [
      { id: 'a1000000-0000-4000-8000-000000000002', name: 'Anand', slug: 'anand', state: 'Gujarat', is_launched: true },
      { id: 'a1000000-0000-4000-8000-000000000001', name: 'Dharwad', slug: 'dharwad', state: 'Karnataka', is_launched: true },
      { id: 'a1000000-0000-4000-8000-000000000004', name: 'Makthal', slug: 'makthal', state: 'Telangana', is_launched: true },
      { id: 'a1000000-0000-4000-8000-000000000003', name: 'Satara', slug: 'satara', state: 'Maharashtra', is_launched: false },
    ],
    shops: [
      {
        id: 'c1000000-0000-4000-8000-0000000000f4',
        town_id: 'a1000000-0000-4000-8000-000000000004',
        name: 'OoruLo Makthal',
        is_open: true,
      },
    ],
    platform_settings: [{ value: 'a1000000-0000-4000-8000-000000000004' }],
  } as Record<string, unknown[]>,
  mockSelectTown: vi.fn(),
}));

const launchedList: Town[] = [
  makeTown('a1000000-0000-4000-8000-000000000002', 'Anand', 'anand', 'Gujarat', true),
  makeTown('a1000000-0000-4000-8000-000000000001', 'Dharwad', 'dharwad', 'Karnataka', true),
  makeTown('a1000000-0000-4000-8000-000000000004', 'Makthal', 'makthal', 'Telangana', true),
];

function makeQueryBuilder(table: string) {
  const builder: Record<string, unknown> = {
    select: () => builder,
    eq: () => builder,
    is: () => builder,
    order: () => builder,
    limit: () => builder,
    then: (resolve: (val: { data: unknown; error: null }) => void) => {
      resolve({ data: mockTables[table] ?? [], error: null });
    },
  };
  return builder;
}

vi.mock('@/shared/lib/supabase', () => ({
  isSupabaseConfigured: () => true,
  getSupabaseClient: () => ({
    from: (table: string) => makeQueryBuilder(table),
  }),
}));

const adminCaps = computeCapabilitiesFromContext({
  profileRole: 'SUPER_ADMIN',
  adminTownIds: [],
  ownedShopCount: 0,
  roleCodes: ['SUPER_ADMIN'],
});

vi.mock('@/features/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/auth')>();
  return {
    ...actual,
    useAuth: () => ({
      user: { id: 'admin-1', email: 'admin@manaoori.in' },
      session: null,
      profile: {
        id: 'admin-1',
        full_name: 'Admin Tester',
        phone: '9876543210',
        role: 'SUPER_ADMIN',
        preferred_town_id: null,
      },
      capabilities: adminCaps,
      activeWorkspace: 'admin',
      visibleNavPages: { orders: true, saved: true, map: true, seller: false, admin: true },
      isWorkspaceModalOpen: false,
      isLoading: false,
      isAuthModalOpen: false,
      authModalDefaultMode: 'signin',
      openAuthModal: vi.fn(),
      closeAuthModal: vi.fn(),
      openWorkspaceModal: vi.fn(),
      closeWorkspaceModal: vi.fn(),
      applyWorkspacePreferences: vi.fn(),
      signInWithPassword: vi.fn(),
      signUpWithPassword: vi.fn(),
      signOut: vi.fn(),
      refreshProfile: vi.fn(),
      updatePreferredTown: vi.fn(),
    }),
  };
});

vi.mock('@/features/town-discovery', () => ({
  useTownContext: () => ({
    activeTown: launchedList[0] ?? null, // Stale Anand cached
    launchedTowns: launchedList,
    selectTown: mockSelectTown,
  }),
}));

beforeEach(() => {
  mockSelectTown.mockReset();
});

afterEach(() => {
  cleanup();
});

describe('Admin top-right Storefront selector', () => {
  it('resolveStorefronts puts operating Makthal first as default and marks non-operating towns disabled', () => {
    const res = resolveStorefronts({
      dbTowns: mockTables.towns as Array<{
        id: string;
        name: string;
        slug: string;
        state: string;
        is_launched: boolean;
      }>,
      hubShops: mockTables.shops as Array<{
        id: string;
        town_id: string;
        name: string;
        is_open: boolean;
      }>,
      launchedTowns: launchedList,
      activeTown: launchedList[0] ?? null,
      pilotTownId: 'a1000000-0000-4000-8000-000000000004',
    });

    expect(res.defaultStorefront?.name).toBe('Makthal');
    expect(res.currentStorefront?.name).toBe('Makthal');
    expect(res.storefronts.map((s) => [s.name, s.isOperating])).toEqual([
      ['Makthal', true],
      ['Anand', false],
      ['Dharwad', false],
      ['Satara', false],
    ]);
  });

  it('shows Makthal by default in WorkspaceHeader top right and disables non-operating storefronts', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <WorkspaceHeader
            title="Mana Oori Admin Workspace"
            subtitle="Manage services & catalog"
            badgeText="Admin"
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const storefrontBtn = await screen.findByRole('button', {
      name: /Active storefront: Makthal/i,
    });
    expect(storefrontBtn).toBeInTheDocument();

    await waitFor(() => {
      expect(mockSelectTown).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Makthal' }),
      );
    });

    fireEvent.click(storefrontBtn);
    const menu = screen.getByRole('menu', { name: /Storefront selector/i });
    const items = within(menu).getAllByRole('menuitem');
    expect(items).toHaveLength(4);

    expect(items[0]).toHaveTextContent(/Makthal/i);
    expect(items[0]).toHaveTextContent(/Operating/i);
    expect(items[0]).not.toBeDisabled();

    expect(items[1]).toHaveTextContent(/Anand/i);
    expect(items[1]).toHaveTextContent(/Not operating/i);
    expect(items[1]).toBeDisabled();

    expect(items[2]).toHaveTextContent(/Dharwad/i);
    expect(items[2]).toBeDisabled();

    expect(items[3]).toHaveTextContent(/Satara/i);
    expect(items[3]).toBeDisabled();
  });
});
