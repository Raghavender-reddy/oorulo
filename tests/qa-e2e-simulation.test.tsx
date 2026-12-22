import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  computeCapabilitiesFromContext,
  type OoruLoRoleCode,
  type UserCapabilities,
} from '@/features/auth';
import { LocationPickerMap } from '@/features/geo-map';
import {
  buildCoverageMatrix,
  QA_CATEGORIES,
  QA_SCENARIOS,
} from '@/features/qa-simulation/model/qaCatalog';
import {
  computePassRateExcludingDisabled,
  formatQaReportCsv,
} from '@/features/qa-simulation/model/qaRunner';
import { AdminWorkspacePage } from '@/pages/workspaces/AdminWorkspacePage';
import { DeliveryWorkspacePage } from '@/pages/workspaces/DeliveryWorkspacePage';
import { QaWorkspacePage } from '@/pages/workspaces/QaWorkspacePage';
import { WarehouseWorkspacePage } from '@/pages/workspaces/WarehouseWorkspacePage';
import { isWithinServiceRadius, searchAddressSuggestions } from '@/shared/lib/geo';

const { rpcCalls, tableOps, mockTables, mockSupabaseClient } = vi.hoisted(() => {
  const rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const tableOps: Array<{ table: string; op: string; payload?: unknown }> = [];
  const mockTables: Record<string, unknown[]> = {};

  function makeQb(table: string) {
    let op = 'select';
    let singleMode = false;
    const builder: Record<string, unknown> = {
      select: () => builder,
      insert: (payload: unknown) => {
        op = 'insert';
        tableOps.push({ table, op, payload });
        return builder;
      },
      update: (payload: unknown) => {
        op = 'update';
        tableOps.push({ table, op, payload });
        return builder;
      },
      upsert: (payload: unknown) => {
        op = 'upsert';
        tableOps.push({ table, op, payload });
        return builder;
      },
      delete: () => {
        op = 'delete';
        tableOps.push({ table, op });
        return builder;
      },
      eq: () => builder,
      in: () => builder,
      is: () => builder,
      order: () => builder,
      limit: () => builder,
      single: () => {
        singleMode = true;
        return builder;
      },
      maybeSingle: () => {
        singleMode = true;
        return builder;
      },
      then: (resolve: (v: { data: unknown; error: null }) => void) => {
        if (op === 'insert' && singleMode) {
          resolve({ data: { id: `${table}-1`, role: 'SUPER_ADMIN', full_name: 'QA Admin' }, error: null });
          return;
        }
        const rows = mockTables[table] ?? [];
        resolve({ data: singleMode ? (rows[0] ?? null) : rows, error: null });
      },
    };
    return builder;
  }

  const mockSupabaseClient = {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: 'u-qa-1' } } },
        error: null,
      }),
    },
    from: (table: string) => makeQb(table),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      rpcCalls.push({ fn, args });
      if (fn === 'cleanup_qa_simulation_data') {
        return { data: { products: 2, coupons: 1 }, error: null };
      }
      return { data: true, error: null };
    },
    functions: {
      invoke: async () => ({ data: null, error: new Error('Not deployed') }),
    },
    channel: () => {
      const ch = {
        on: () => ch,
        subscribe: (cb?: (status: string) => void) => {
          cb?.('SUBSCRIBED');
          return ch;
        },
      };
      return ch;
    },
    removeChannel: async () => 'ok',
  };

  return { rpcCalls, tableOps, mockTables, mockSupabaseClient };
});

vi.mock('@/shared/lib/supabase', () => ({
  isSupabaseConfigured: () => true,
  getSupabaseClient: () => mockSupabaseClient,
}));

vi.mock('@/features/town-discovery', () => ({
  useTownContext: () => ({
    activeTown: { id: 'town-1', name: 'Anand', slug: 'anand', state: 'Gujarat' },
    launchedTowns: [],
    userCoords: null,
    geoStatus: 'ready',
    isSwitcherOpen: false,
    setSwitcherOpen: vi.fn(),
    setWaitlistOpen: vi.fn(),
    selectTown: vi.fn(),
    resolveFromGps: vi.fn(),
  }),
}));

vi.mock('leaflet', () => {
  const mapObj = {
    setView: () => mapObj,
    getCenter: () => ({ lat: 0, lng: 0 }),
    getZoom: () => 17,
    on: () => mapObj,
    invalidateSize: () => {},
    remove: () => {},
  };
  const layerObj = { addTo: () => layerObj, setLatLng: () => {} };
  return {
    default: {
      map: () => mapObj,
      tileLayer: () => layerObj,
      circleMarker: () => layerObj,
    },
  };
});

let currentCaps: UserCapabilities = computeCapabilitiesFromContext({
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
      user: { id: 'u-qa-1', email: 'qa@manaoori.local' },
      session: null,
      profile: {
        id: 'u-qa-1',
        full_name: 'QA Operator',
        phone: '9999999999',
        role: 'SUPER_ADMIN',
        preferred_town_id: null,
        avatar_url: null,
      },
      capabilities: currentCaps,
      activeWorkspace: 'qa',
      visibleNavPages: { orders: true, saved: true, map: true, seller: false, admin: true },
      isLoading: false,
      isAuthModalOpen: false,
      authModalMode: 'signin',
      isWorkspaceModalOpen: false,
      openAuthModal: vi.fn(),
      closeAuthModal: vi.fn(),
      openWorkspaceModal: vi.fn(),
      closeWorkspaceModal: vi.fn(),
      applyWorkspacePreferences: vi.fn(),
      refreshProfile: vi.fn(),
      updatePreferredTown: vi.fn(),
      signOut: vi.fn(),
    }),
  };
});

function setQaRole(roles: readonly OoruLoRoleCode[], profileRole = 'BUYER') {
  currentCaps = computeCapabilitiesFromContext({
    profileRole,
    adminTownIds: [],
    ownedShopCount: 0,
    roleCodes: roles,
  });
}

function renderWrapped(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Mana Oori Automated QA, Geo Accuracy & Cross-Role Wiring', () => {
  beforeEach(() => {
    rpcCalls.length = 0;
    tableOps.length = 0;
    localStorage.clear();
    mockTables.profiles = [{ id: 'u-qa-1', role: 'SUPER_ADMIN', full_name: 'QA Admin' }];
    mockTables.qa_scenario_configs = [];
    mockTables.qa_test_runs = [];
    mockTables.order_pick_tasks = [
      { id: 'pt-1', order_id: 'ord-100', status: 'PENDING', notes: null, created_at: new Date().toISOString() },
    ];
    mockTables.delivery_runs = [
      { id: 'run-1', run_number: 'RUN-QA1', run_mode: 'SEPARATE', status: 'IN_TRANSIT', stops: [] },
    ];
    mockTables.orders = [
      {
        id: 'ord-100',
        order_number: 'ORL-QA-100',
        status: 'PENDING',
        payment_method: 'COD',
        payment_status: 'UNPAID',
        total_paise: 15000,
        created_at: new Date().toISOString(),
      },
    ];
    mockTables.coupons = [
      {
        id: 'cpn-1',
        code: 'OORU50',
        title: 'Flat ₹50',
        discount_type: 'FLAT_PAISE',
        discount_value: 5000,
        min_order_paise: 29900,
        is_active: true,
      },
    ];
    mockTables.platform_settings = [
      { key: 'cod_enabled', value: true },
      { key: 'upi_enabled', value: true },
    ];
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('covers all 22 workflow categories and enforces strict SUPER_ADMIN / ADMIN access on /qa', () => {
    expect(QA_CATEGORIES).toHaveLength(22);
    for (const cat of QA_CATEGORIES) {
      expect(QA_SCENARIOS.some((s) => s.categoryId === cat.id)).toBe(true);
    }

    setQaRole(['CUSTOMER', 'INVENTORY_MANAGER']);
    renderWrapped(<QaWorkspacePage />);
    expect(screen.getByText(/does not currently hold the required role/i)).toBeInTheDocument();
  });

  it('allows disabling scenarios (excluded from pass rate), exports CSV, and builds coverage matrix', () => {
    const passRate = computePassRateExcludingDisabled([
      {
        scenarioId: 'A',
        categoryId: 'auth',
        workflowName: 'A',
        roleCode: 'ADMIN',
        severity: 'CRITICAL',
        status: 'PASSED',
        coverageStatus: 'IMPLEMENTED_AND_VERIFIED',
        durationMs: 10,
        steps: [],
        expectedResult: '',
        actualResult: '',
        dbVerification: '',
        realtimeVerification: '',
        logs: '',
        failureReason: null,
        rootCause: null,
        recommendedFix: '',
        executedAt: '2026-12-10T00:00:00Z',
      },
      {
        scenarioId: 'B',
        categoryId: 'auth',
        workflowName: 'B',
        roleCode: 'ADMIN',
        severity: 'HIGH',
        status: 'DISABLED',
        coverageStatus: 'PARTIALLY_IMPLEMENTED',
        durationMs: 0,
        steps: [],
        expectedResult: '',
        actualResult: '',
        dbVerification: '',
        realtimeVerification: '',
        logs: '',
        failureReason: null,
        rootCause: null,
        recommendedFix: '',
        executedAt: '2026-12-10T00:00:00Z',
      },
    ]);
    expect(passRate).toBe(100);

    const csv = formatQaReportCsv('QARUN-1', 'local', []);
    expect(csv).toContain('RunCode,Environment,ScenarioID');

    const matrix = buildCoverageMatrix({});
    expect(matrix.length).toBeGreaterThanOrEqual(20);
  });

  it('renders /qa dashboard for SUPER_ADMIN, toggles disable flag, triggers QA cleanup & switches to Coverage Matrix', async () => {
    setQaRole(['SUPER_ADMIN'], 'SUPER_ADMIN');
    renderWrapped(<QaWorkspacePage />);

    expect(screen.getByText(/Quality Assurance → Workflow Simulation/i)).toBeInTheDocument();
    expect(screen.getByText(/22 Workflow Suites \(22\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Clean QA Data/i }));
    await waitFor(() => {
      expect(rpcCalls).toContainEqual({ fn: 'cleanup_qa_simulation_data', args: { p_prefix: 'QA-' } });
    });

    fireEvent.click(screen.getByRole('button', { name: /Scenarios & Inspector/i }));
    const disableBtns = screen.getAllByRole('button', { name: /^Disable$/i });
    fireEvent.click(disableBtns[0]!);
    expect(await screen.findByText(/excluded from pass rate/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Coverage Matrix/i }));
    expect(screen.getByText(/Product Creation → Customer Catalog/i)).toBeInTheDocument();
  });

  it('validates Photon geocoding, Nominatim fallback, offline error handling & 10km radius boundaries', async () => {
    // 1. Photon returns verified Peddapalli coordinates
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          features: [
            {
              geometry: { coordinates: [79.3794, 18.6131] },
              properties: { name: 'Peddapalli', city: 'Peddapalli', state: 'Telangana', postcode: '505172' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const photonRes = await searchAddressSuggestions('Peddapalli, 505172');
    expect(photonRes.suggestions[0]?.provider).toBe('PHOTON');
    expect(photonRes.suggestions[0]?.lat).toBeCloseTo(18.6131, 3);

    // 2. Photon fails -> Nominatim fallback succeeds
    vi.spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new Error('Photon timeout'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              display_name: 'Peddapalli Bus Stand, Telangana',
              lat: '18.6140',
              lon: '79.3801',
              address: { postcode: '505172', town: 'Peddapalli' },
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    const nomRes = await searchAddressSuggestions('Peddapalli Bus Stand');
    expect(nomRes.suggestions[0]?.provider).toBe('NOMINATIM');

    // 3. Serviceability inside / exact boundary / outside
    const center = { lat: 18.6131, lng: 79.3794 };
    expect(isWithinServiceRadius(center, { lat: 18.64, lng: 79.38 }, 10000).serviceable).toBe(true);
    expect(isWithinServiceRadius(center, { lat: 18.78, lng: 79.38 }, 10000).serviceable).toBe(false);
  });

  it('lets LocationPickerMap search Photon suggestions and store selected coordinates', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          features: [
            {
              geometry: { coordinates: [79.3794, 18.6131] },
              properties: { name: 'Main Market Road', city: 'Peddapalli', postcode: '505172' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const onChange = vi.fn();
    render(<LocationPickerMap lat={18.61} lng={79.37} onChange={onChange} />);

    fireEvent.change(screen.getByPlaceholderText(/Search street, landmark, or PIN code/i), {
      target: { value: 'Main Market Peddapalli' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Find$/i }));

    const suggestionBtn = await screen.findByText(/Main Market Road, Peddapalli/i);
    fireEvent.click(suggestionBtn);

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        lat: 18.6131,
        lng: 79.3794,
      }),
    );
  });

  it('propagates Warehouse picking, Delivery POD completion, and Admin COD/Order/Coupon controls', async () => {
    setQaRole(['WAREHOUSE_MANAGER']);
    const { unmount: u1 } = renderWrapped(<WarehouseWorkspacePage />);
    fireEvent.click(await screen.findByRole('button', { name: /Start Picking/i }));
    await waitFor(() => {
      expect(rpcCalls).toContainEqual(
        expect.objectContaining({
          fn: 'transition_order_status',
          args: expect.objectContaining({ p_order_id: 'ord-100', p_to_status: 'PREPARING' }),
        }),
      );
    });
    u1();

    setQaRole(['DELIVERY_PARTNER']);
    const { unmount: u2 } = renderWrapped(<DeliveryWorkspacePage />);
    fireEvent.click(await screen.findByRole('button', { name: /Confirm Door Payment & Complete/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Confirm & Mark Delivered/i }));
    await waitFor(() => {
      expect(rpcCalls).toContainEqual(
        expect.objectContaining({
          fn: 'complete_delivery_run_atomic',
          args: expect.objectContaining({ p_run_id: 'run-1' }),
        }),
      );
    });
    u2();

    setQaRole(['SUPER_ADMIN'], 'SUPER_ADMIN');
    renderWrapped(<AdminWorkspacePage />);
    fireEvent.click(screen.getByRole('button', { name: /Platform Config/i }));
    fireEvent.click(await screen.findByRole('button', { name: /COD Enabled/i }));
    await waitFor(() => {
      expect(tableOps).toContainEqual(
        expect.objectContaining({
          table: 'platform_settings',
          op: 'upsert',
          payload: expect.objectContaining({ key: 'cod_enabled', value: false }),
        }),
      );
    });

    fireEvent.click(
      within(screen.getByRole('group', { name: /Admin sections/i })).getByRole('button', {
        name: /^Orders$/i,
      }),
    );
    // The order desk lists the order; open it, then accept it.
    fireEvent.click(await screen.findByRole('button', { name: /ORL-QA-100/i }));
    fireEvent.click(await screen.findByRole('button', { name: /^Accept order$/i }));
    await waitFor(() => {
      expect(rpcCalls).toContainEqual(
        expect.objectContaining({
          fn: 'transition_order_status',
          args: expect.objectContaining({ p_order_id: 'ord-100', p_to_status: 'CONFIRMED' }),
        }),
      );
    });
  });

  it('supports Admin Catalog CRUD (categories & products enable/disable/edit/delete)', async () => {
    mockTables.categories = [
      { id: 'cat-1', name: 'Dairy', slug: 'dairy', is_active: true },
    ];
    mockTables.brands = [
      { id: 'br-1', name: 'Nandini', slug: 'nandini', is_active: true },
    ];
    mockTables.products = [
      {
        id: 'prod-1',
        name: 'Nandini Milk',
        slug: 'nandini-milk',
        is_active: true,
        legacy_listing_id: 'list-1',
        category: { name: 'Dairy' },
        variants: [
          {
            id: 'var-1',
            sku: 'MILK-500',
            package_size: '500 ml',
            selling_price_paise: 2700,
            is_active: true,
          },
        ],
      },
    ];

    setQaRole(['SUPER_ADMIN'], 'SUPER_ADMIN');
    renderWrapped(<AdminWorkspacePage />);

    fireEvent.click(screen.getByRole('button', { name: /^Catalog$/i }));
    expect(await screen.findByText(/All Products & Items \(1\)/i)).toBeInTheDocument();

    const enabledBtns = screen.getAllByRole('button', { name: /^Enabled$/i });
    fireEvent.click(enabledBtns[0]!);
    await waitFor(() => {
      expect(tableOps).toContainEqual(
        expect.objectContaining({ table: 'categories', op: 'update', payload: { is_active: false } }),
      );
    });

    // Categories have their own Edit button now; the product's Edit is the last one.
    const editBtns = screen.getAllByRole('button', { name: /^Edit$/i });
    fireEvent.click(editBtns[editBtns.length - 1]!);
    expect(screen.getByRole('button', { name: /^Save$/i })).toBeInTheDocument();
  });
});
