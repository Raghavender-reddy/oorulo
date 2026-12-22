import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  computeCapabilitiesFromContext,
  type OoruLoRoleCode,
  type UserCapabilities,
} from '@/features/auth';
import { SupportPage } from '@/pages/SupportPage/ui/SupportPage';
import { ProfilePage } from '@/pages/ProfilePage/ui/ProfilePage';
import { AdminWorkspacePage } from '@/pages/workspaces/AdminWorkspacePage';
import { DeliveryWorkspacePage } from '@/pages/workspaces/DeliveryWorkspacePage';
import { FinanceWorkspacePage } from '@/pages/workspaces/FinanceWorkspacePage';
import { InventoryWorkspacePage } from '@/pages/workspaces/InventoryWorkspacePage';
import { SupportDeskPage } from '@/pages/workspaces/SupportDeskPage';
import { WarehouseWorkspacePage } from '@/pages/workspaces/WarehouseWorkspacePage';

const { rpcCalls, tableOps, mockState } = vi.hoisted(() => ({
  rpcCalls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  tableOps: [] as Array<{ table: string; op: string; payload?: unknown }>,
  mockState: {
    tables: {} as Record<string, unknown[]>,
  },
}));

function makeQueryBuilder(table: string) {
  let lastOp = 'select';
  let singleMode = false;

  const builder: Record<string, unknown> = {
    select: () => builder,
    insert: (payload: unknown) => {
      lastOp = 'insert';
      tableOps.push({ table, op: 'insert', payload });
      return builder;
    },
    update: (payload: unknown) => {
      lastOp = 'update';
      tableOps.push({ table, op: 'update', payload });
      return builder;
    },
    upsert: (payload: unknown) => {
      lastOp = 'upsert';
      tableOps.push({ table, op: 'upsert', payload });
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
    then: (resolve: (val: { data: unknown; error: null }) => void) => {
      if (lastOp === 'insert' && singleMode) {
        if (table === 'support_tickets') {
          resolve({ data: { id: 'tkt-1', ticket_number: 'TKT-1001' }, error: null });
          return;
        }
        resolve({ data: { id: `${table}-new-1` }, error: null });
        return;
      }
      if (lastOp === 'select' && singleMode) {
        if (table === 'orders' || table === 'warehouses') {
          const rows = mockState.tables[table] ?? [];
          resolve({ data: rows[0] ?? null, error: null });
          return;
        }
        resolve({ data: null, error: null });
        return;
      }
      const rows = mockState.tables[table] ?? [];
      resolve({ data: singleMode ? (rows[0] ?? null) : rows, error: null });
    },
  };

  return builder;
}

vi.mock('@/shared/lib/supabase', () => ({
  isSupabaseConfigured: () => true,
  getSupabaseClient: () => ({
    from: (table: string) => makeQueryBuilder(table),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      rpcCalls.push({ fn, args });
      return { data: { valid: true, discount_paise: 5000 }, error: null };
    },
    functions: {
      invoke: async () => ({ data: { found: false }, error: null }),
    },
  }),
}));

let mockCapabilities: UserCapabilities = computeCapabilitiesFromContext({
  profileRole: 'BUYER',
  adminTownIds: [],
  ownedShopCount: 0,
  roleCodes: ['CUSTOMER'],
});

vi.mock('@/features/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/auth')>();
  return {
    ...actual,
    useAuth: () => ({
      user: { id: 'user-role-1', email: 'role.tester@manaoori.in' },
      session: null,
      profile: {
        id: 'user-role-1',
        full_name: 'Role Tester',
        phone: '9876543210',
        role: 'BUYER',
        preferred_town_id: 't-1',
      },
      capabilities: mockCapabilities,
      activeWorkspace: 'buyer',
      visibleNavPages: { orders: true, saved: true, map: true, seller: false, admin: false },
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
    activeTown: { id: 't-1', name: 'Anand', slug: 'anand' },
    launchedTowns: [{ id: 't-1', name: 'Anand', slug: 'anand' }],
    userCoords: null,
    setSwitcherOpen: vi.fn(),
  }),
}));

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

function loginAs(roles: OoruLoRoleCode[], profileRole = 'BUYER') {
  mockCapabilities = computeCapabilitiesFromContext({
    profileRole,
    adminTownIds: [],
    ownedShopCount: 0,
    roleCodes: roles,
  });
}

beforeEach(() => {
  rpcCalls.length = 0;
  tableOps.length = 0;
  mockState.tables = {
    warehouses: [
      {
        id: 'wh-1',
        town_id: 't-1',
        code: 'OORULO-ANAND-HUB',
        name: 'Anand Hub',
        is_operational: true,
      },
    ],
    inventory: [
      {
        id: 'inv-1',
        variant_id: 'var-1',
        physical_qty: 20,
        reserved_qty: 2,
        damaged_qty: 0,
        expired_qty: 0,
        available_qty: 18,
        min_stock_threshold: 5,
        variant: {
          id: 'var-1',
          sku: 'MILK-500',
          variant_name: '500ml',
          package_size: '500 ml',
          selling_price_paise: 2700,
          product: { name: 'Nandini Milk' },
        },
      },
    ],
    services: [
      {
        id: 'svc-1',
        slug: 'grocery',
        name: 'Grocery & Staples',
        description: 'Daily staples',
        is_enabled_globally: true,
        supports_consolidated_delivery: true,
      },
    ],
    roles: [{ id: 'role-inv', code: 'INVENTORY_MANAGER', name: 'Inventory Manager' }],
    profiles: [{ id: 'usr-2', full_name: 'Kiran Patel', phone: '9825033303', role: 'BUYER' }],
    orders: [
      {
        id: 'ord-12345678',
        total_paise: 32000,
        payment_method: 'COD',
        status: 'DELIVERED',
        payment_status: 'PAID',
      },
    ],
    order_pick_tasks: [
      {
        id: 'pick-1',
        order_id: 'ord-12345678',
        status: 'PENDING',
        notes: null,
        created_at: new Date().toISOString(),
      },
    ],
    product_variants: [
      { id: 'var-1', sku: 'MILK-500', package_size: '500 ml', product: { name: 'Nandini Milk' } },
    ],
    delivery_runs: [
      {
        id: 'run-1',
        run_number: 'RUN-001',
        run_mode: 'CONSOLIDATED',
        status: 'ASSIGNED',
        stops: [
          {
            id: 'stop-1',
            stop_sequence: 1,
            stop_type: 'PICKUP',
            label: 'Central Hub',
            address: 'Main Road',
            status: 'PENDING',
          },
        ],
      },
    ],
    delivery_partners: [{ id: 'dp-1', vehicle_type: 'BIKE', is_available: true }],
    order_fulfillments: [
      { id: 'ful-1', service_slug: 'grocery', delivery_mode: 'CONSOLIDATED', fulfillment_status: 'PACKED' },
      { id: 'ful-2', service_slug: 'vegetables_fruits', delivery_mode: 'CONSOLIDATED', fulfillment_status: 'PACKED' },
    ],
    user_roles: [
      {
        id: 'ur-1',
        user_id: 'usr-2',
        is_active: true,
        role: { code: 'INVENTORY_MANAGER', name: 'Inventory Manager' },
      },
    ],
    support_tickets: [
      {
        id: 'tkt-1',
        ticket_number: 'TKT-001',
        order_id: 'ord-12345678',
        category: 'ORDER_ISSUE',
        subject: 'Missing tomato bag',
        status: 'OPEN',
        priority: 'HIGH',
        created_at: new Date().toISOString(),
      },
    ],
    support_messages: [],
    payments: [
      {
        id: 'pay-1',
        order_id: 'ord-12345678',
        method: 'COD',
        amount_paise: 32000,
        status: 'COD_COLLECTED',
        created_at: new Date().toISOString(),
      },
    ],
    refunds: [
      {
        id: 'ref-1',
        order_id: 'ord-12345678',
        amount_paise: 5000,
        reason: 'Damaged item',
        status: 'REQUESTED',
        created_at: new Date().toISOString(),
      },
    ],
    financial_journals: [
      {
        id: 'jrn-1',
        journal_number: 'JRN-1001',
        description: 'COD Clearing Entry',
        reference_type: 'ORDER_SETTLEMENT',
        posted_at: new Date().toISOString(),
      },
    ],
  };
});

afterEach(() => {
  cleanup();
});

describe('Each Mana Oori Role — Logged-In Functional Execution', () => {
  it('INVENTORY_MANAGER creates a product with barcode & initial stock and adjusts existing stock', async () => {
    loginAs(['INVENTORY_MANAGER']);
    renderWithQuery(<InventoryWorkspacePage />);

    // 1. Verify stock KPIs render and adjust stock (+10 Inward)
    expect(await screen.findByText(/Nandini Milk \(500 ml\)/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /\+10 Inward/i }));

    await waitFor(() => {
      expect(rpcCalls).toContainEqual(
        expect.objectContaining({
          fn: 'adjust_stock_atomic',
          args: expect.objectContaining({
            p_variant_id: 'var-1',
            p_movement_type: 'INWARD',
            p_qty_delta: 10,
          }),
        }),
      );
    });

    // 2. Switch to Add Product and submit new product + barcode + initial stock
    fireEvent.click(screen.getByRole('button', { name: /Add Product/i }));
    fireEvent.change(screen.getByPlaceholderText(/Barcode/i), { target: { value: '8901234567890' } });
    fireEvent.change(screen.getByPlaceholderText(/SKU/i), { target: { value: 'ATTA-5KG' } });
    fireEvent.change(screen.getByPlaceholderText(/Product Name/i), { target: { value: 'Aashirvaad Atta' } });
    fireEvent.change(screen.getByPlaceholderText(/Package Size/i), { target: { value: '5 kg' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Product & Stock Inward/i }));

    await waitFor(() => {
      expect(tableOps).toContainEqual(expect.objectContaining({ table: 'products', op: 'insert' }));
      expect(tableOps).toContainEqual(expect.objectContaining({ table: 'product_variants', op: 'insert' }));
      expect(tableOps).toContainEqual(expect.objectContaining({ table: 'product_barcodes', op: 'insert' }));
      expect(rpcCalls).toContainEqual(
        expect.objectContaining({
          fn: 'adjust_stock_atomic',
          args: expect.objectContaining({ p_movement_type: 'INWARD', p_qty_delta: 20 }),
        }),
      );
    });
  });

  it('ADMIN toggles services, creates categories/brands/coupons, assigns roles, and updates radius', async () => {
    loginAs(['ADMIN']);
    renderWithQuery(<AdminWorkspacePage />);

    fireEvent.click(screen.getByRole('button', { name: /Services/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Enabled' }));
    await waitFor(() => {
      expect(tableOps).toContainEqual(expect.objectContaining({ table: 'services', op: 'update' }));
      expect(rpcCalls).toContainEqual(expect.objectContaining({ fn: 'log_audit_event' }));
    });

    fireEvent.click(screen.getByRole('button', { name: /Catalog/i }));
    fireEvent.change(screen.getByPlaceholderText(/New category name/i), { target: { value: 'Vegetables' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Add' })[0]!);
    await waitFor(() => {
      expect(tableOps).toContainEqual(expect.objectContaining({ table: 'categories', op: 'insert' }));
    });

    fireEvent.click(screen.getByRole('button', { name: /Users & Roles/i }));
    await screen.findByRole('option', { name: /Kiran Patel/i });
    await screen.findByRole('option', { name: /INVENTORY_MANAGER/i });
    const selects = screen.getAllByRole('combobox');
    fireEvent.change(selects[0]!, { target: { value: 'usr-2' } });
    fireEvent.change(selects[1]!, { target: { value: 'role-inv' } });
    fireEvent.click(screen.getByRole('button', { name: /Assign Role/i }));
    await waitFor(() => {
      expect(tableOps).toContainEqual(expect.objectContaining({ table: 'user_roles', op: 'insert' }));
    });
  });

  it('WAREHOUSE_MANAGER starts picking and confirms goods receiving', async () => {
    loginAs(['WAREHOUSE_MANAGER']);
    renderWithQuery(<WarehouseWorkspacePage />);

    fireEvent.click(await screen.findByRole('button', { name: /Start Picking/i }));
    await waitFor(() => {
      expect(tableOps).toContainEqual(expect.objectContaining({ table: 'order_pick_tasks', op: 'update' }));
    });

    fireEvent.click(screen.getByRole('button', { name: /Goods Receiving/i }));
    await screen.findByRole('option', { name: /Nandini Milk/i });
    const variantSelect = screen.getByRole('combobox');
    fireEvent.change(variantSelect, { target: { value: 'var-1' } });
    fireEvent.click(screen.getByRole('button', { name: /Confirm Goods Receipt/i }));
    await waitFor(() => {
      expect(rpcCalls).toContainEqual(
        expect.objectContaining({
          fn: 'adjust_stock_atomic',
          args: expect.objectContaining({ p_variant_id: 'var-1', p_movement_type: 'INWARD' }),
        }),
      );
    });
  });

  it('DELIVERY_PARTNER accepts runs & completes stops, and DELIVERY_SUPERVISOR dispatches consolidated runs', async () => {
    loginAs(['DELIVERY_PARTNER']);
    const { unmount } = renderWithQuery(<DeliveryWorkspacePage />);
    fireEvent.click(await screen.findByRole('button', { name: /Accept Run/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    await waitFor(() => {
      expect(tableOps).toContainEqual(expect.objectContaining({ table: 'delivery_runs', op: 'update' }));
      expect(tableOps).toContainEqual(expect.objectContaining({ table: 'delivery_stops', op: 'update' }));
    });
    unmount();

    loginAs(['DELIVERY_SUPERVISOR']);
    renderWithQuery(<DeliveryWorkspacePage />);
    fireEvent.click(screen.getByRole('button', { name: /Dispatch & Consolidate/i }));
    await screen.findByRole('option', { name: /Partner #dp-1/i });
    const deliverySelects = screen.getAllByRole('combobox');
    fireEvent.change(deliverySelects[0]!, { target: { value: 'dp-1' } });
    fireEvent.change(deliverySelects[1]!, { target: { value: 'CONSOLIDATED' } });
    const checkboxes = await screen.findAllByRole('checkbox');
    fireEvent.click(checkboxes[0]!);
    fireEvent.click(screen.getByRole('button', { name: /Assign Delivery Run/i }));

    await waitFor(() => {
      expect(rpcCalls).toContainEqual(
        expect.objectContaining({
          fn: 'assign_delivery_run_atomic',
          args: expect.objectContaining({
            p_partner_id: 'dp-1',
            p_fulfillment_ids: ['ful-1'],
            p_run_mode: 'CONSOLIDATED',
          }),
        }),
      );
    });
  });

  it('CUSTOMER_SUPPORT replies to a ticket and CUSTOMER can open a ticket', async () => {
    loginAs(['CUSTOMER_SUPPORT']);
    const { unmount } = renderWithQuery(<SupportDeskPage />);
    fireEvent.click(await screen.findByText(/Missing tomato bag/i));
    fireEvent.change(screen.getByPlaceholderText(/Reply as Mana Oori Support/i), {
      target: { value: 'Replacement dispatched' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send/i }));
    await waitFor(() => {
      expect(tableOps).toContainEqual(
        expect.objectContaining({
          table: 'support_messages',
          op: 'insert',
          payload: expect.objectContaining({ is_staff: true, body: 'Replacement dispatched' }),
        }),
      );
    });
    unmount();

    loginAs(['CUSTOMER']);
    renderWithQuery(<SupportPage />);
    fireEvent.change(screen.getByPlaceholderText(/Short summary/i), { target: { value: 'Late delivery' } });
    fireEvent.change(screen.getByPlaceholderText(/Describe what happened/i), { target: { value: 'Order delayed 10m' } });
    fireEvent.click(screen.getByRole('button', { name: /Submit Ticket/i }));
    await waitFor(() => {
      expect(tableOps).toContainEqual(expect.objectContaining({ table: 'support_tickets', op: 'insert' }));
    });
  });

  it('FINANCE_MANAGER approves refunds and posts balanced double-entry journals', async () => {
    loginAs(['FINANCE_MANAGER']);
    renderWithQuery(<FinanceWorkspacePage />);

    fireEvent.click(screen.getByRole('button', { name: /Refunds/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    await waitFor(() => {
      expect(rpcCalls).toContainEqual(
        expect.objectContaining({
          fn: 'approve_refund_atomic',
          args: { p_refund_id: 'ref-1', p_decision: 'APPROVED' },
        }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /Journals/i }));
    fireEvent.change(screen.getByPlaceholderText(/Journal description/i), {
      target: { value: 'Daily COD Settlement' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Post Balanced Journal/i }));
    await waitFor(() => {
      expect(rpcCalls).toContainEqual(
        expect.objectContaining({
          fn: 'post_financial_journal_atomic',
          args: expect.objectContaining({
            p_description: 'Daily COD Settlement',
            p_entries: [
              { account_code: '1010', debit_paise: 10000, credit_paise: 0 },
              { account_code: '4010', debit_paise: 0, credit_paise: 10000 },
            ],
          }),
        }),
      );
    });

    fireEvent.click(await screen.findByRole('button', { name: /Create Reversal/i }));
    await waitFor(() => {
      expect(rpcCalls).toContainEqual(
        expect.objectContaining({
          fn: 'post_financial_journal_atomic',
          args: expect.objectContaining({ p_reversal_of_id: 'jrn-1' }),
        }),
      );
    });
  });

  it('enforces granular permissions: CATALOG_MANAGER creates catalog without INVENTORY_ADJUST; ADMIN revokes roles; SUPER_ADMIN configures radius', async () => {
    loginAs(['CATALOG_MANAGER']);
    const { unmount } = renderWithQuery(<InventoryWorkspacePage />);
    expect(await screen.findByText(/Nandini Milk/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /\+10 Inward/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add Product/i })).toBeInTheDocument();
    unmount();

    loginAs(['ADMIN']);
    const { unmount: unmountAdmin } = renderWithQuery(<AdminWorkspacePage />);
    fireEvent.click(screen.getByRole('button', { name: /Users & Roles/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke' }));
    await waitFor(() => {
      expect(tableOps).toContainEqual(expect.objectContaining({ table: 'user_roles', op: 'update' }));
    });
    fireEvent.click(screen.getByRole('button', { name: /Platform Config/i }));
    expect(screen.getByRole('button', { name: /Save Radius/i })).toBeDisabled();
    unmountAdmin();

    loginAs(['SUPER_ADMIN']);
    renderWithQuery(<AdminWorkspacePage />);
    fireEvent.click(screen.getByRole('button', { name: /Platform Config/i }));
    expect(screen.getByRole('button', { name: /Save Radius/i })).not.toBeDisabled();
  });

  it('completes Workflow E (Support escalate + refund initiate) and CUSTOMER Profile edit', async () => {
    loginAs(['CUSTOMER_SUPPORT']);
    const { unmount } = renderWithQuery(<SupportDeskPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Escalate/i }));
    fireEvent.click(screen.getByRole('button', { name: /Initiate Refund/i }));
    fireEvent.change(screen.getByPlaceholderText('Rs'), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: /^Submit$/i }));
    await waitFor(() => {
      expect(tableOps).toContainEqual(expect.objectContaining({ table: 'refunds', op: 'insert' }));
    });
    unmount();

    loginAs(['CUSTOMER']);
    renderWithQuery(<ProfilePage />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByPlaceholderText('Full Name'), { target: { value: 'Updated Customer' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Profile/i }));
    await waitFor(() => {
      expect(tableOps).toContainEqual(
        expect.objectContaining({
          table: 'profiles',
          op: 'update',
          payload: expect.objectContaining({ full_name: 'Updated Customer' }),
        }),
      );
    });
  });
});
