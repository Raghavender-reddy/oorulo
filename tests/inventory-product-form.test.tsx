import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeCapabilitiesFromContext } from '@/features/auth';
import { InventoryWorkspacePage } from '@/pages/workspaces/InventoryWorkspacePage';

const { rpcCalls, tableOps, mockCategories } = vi.hoisted(() => ({
  rpcCalls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  tableOps: [] as Array<{ table: string; op: string; payload?: unknown }>,
  mockCategories: [
    { id: 'cat-1', name: 'Veg & Fruits', slug: 'veg-fruits', is_active: true },
    { id: 'cat-2', name: 'Rice & Dal', slug: 'rice-dal', is_active: true },
    { id: 'cat-3', name: 'Oil & Masala', slug: 'oil-masala', is_active: true },
    { id: 'cat-4', name: 'Dairy & Eggs', slug: 'dairy-eggs', is_active: true },
    { id: 'cat-5', name: 'Snacks', slug: 'snacks', is_active: true },
    { id: 'cat-6', name: 'Drinks', slug: 'drinks', is_active: true },
    { id: 'cat-7', name: 'Sweets', slug: 'sweets', is_active: true },
    { id: 'cat-8', name: 'Ice cream', slug: 'ice-cream', is_active: true },
  ],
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
    eq: () => builder,
    in: () => builder,
    is: () => builder,
    not: () => builder,
    gt: () => builder,
    lte: () => builder,
    order: () => builder,
    limit: () => builder,
    single: () => {
      singleMode = true;
      return builder;
    },
    then: (resolve: (val: { data: unknown; error: null }) => void) => {
      if (lastOp === 'insert' && singleMode) {
        resolve({ data: { id: `${table}-new-1` }, error: null });
        return;
      }
      const rows = table === 'categories' ? mockCategories : [];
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
      return { data: null, error: null };
    },
  }),
}));

const inventoryCapabilities = computeCapabilitiesFromContext({
  profileRole: 'BUYER',
  adminTownIds: [],
  ownedShopCount: 0,
  roleCodes: ['INVENTORY_MANAGER'],
});

vi.mock('@/features/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/auth')>();
  return {
    ...actual,
    useAuth: () => ({
      user: { id: 'inv-user-1', email: 'inv@manaoori.in' },
      session: null,
      profile: {
        id: 'inv-user-1',
        full_name: 'Inventory Tester',
        phone: '9876543210',
        role: 'BUYER',
        preferred_town_id: 't-1',
      },
      capabilities: inventoryCapabilities,
      activeWorkspace: 'inventory',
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
    activeTown: { id: 't-1', name: 'Makthal', slug: 'makthal' },
    launchedTowns: [{ id: 't-1', name: 'Makthal', slug: 'makthal' }],
    userCoords: null,
    setSwitcherOpen: vi.fn(),
  }),
}));

function renderInventoryPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <InventoryWorkspacePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  rpcCalls.length = 0;
  tableOps.length = 0;
});

afterEach(() => {
  cleanup();
});

describe('InventoryWorkspacePage — Create Product & Variant', () => {
  it('lists only the active admin-managed DB categories and submits category_id + name', async () => {
    renderInventoryPage();
    fireEvent.click(screen.getByRole('button', { name: /Add Product/i }));

    const categorySelect = screen.getByLabelText(/Product Category/i);
    await waitFor(() => {
      expect(within(categorySelect).getAllByRole('option')).toHaveLength(8);
    });

    const optionLabels = within(categorySelect)
      .getAllByRole('option')
      .map((opt) => opt.textContent);
    expect(optionLabels).toEqual(mockCategories.map((c) => c.name));
    expect(optionLabels).not.toContain('Grocery Essentials');
    expect(optionLabels).not.toContain('Pooja Samagri');

    fireEvent.change(screen.getByLabelText(/Product Name/i), {
      target: { value: 'Sona Masoori Rice' },
    });
    fireEvent.change(categorySelect, { target: { value: 'cat-2' } });
    fireEvent.change(screen.getByLabelText(/Item Code \(SKU\)/i), {
      target: { value: 'RICE-5KG' },
    });
    fireEvent.change(screen.getByLabelText(/Pack Size/i), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText(/Pack Unit/i), { target: { value: 'kg' } });
    expect(screen.getByText(/Shows as: 5 kg/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Save Product & Stock Inward/i }));

    await waitFor(() => {
      expect(tableOps).toContainEqual(
        expect.objectContaining({
          table: 'products',
          op: 'insert',
          payload: expect.objectContaining({
            name: 'Sona Masoori Rice',
            category_id: 'cat-2',
          }),
        }),
      );
      expect(tableOps).toContainEqual(
        expect.objectContaining({
          table: 'product_variants',
          op: 'insert',
          payload: expect.objectContaining({
            package_size: '5 kg',
            unit_of_measure: 'kg',
          }),
        }),
      );
      expect(rpcCalls).toContainEqual(
        expect.objectContaining({
          fn: 'sync_variant_to_storefront_listing',
          args: expect.objectContaining({
            p_category: 'Rice & Dal',
          }),
        }),
      );
    });
  });

  it('shows readable labels, explicit units (g, kg, ml, L), and blocks Selling Price > MRP', () => {
    renderInventoryPage();
    fireEvent.click(screen.getByRole('button', { name: /Add Product/i }));

    expect(screen.getByLabelText(/Variant Label/i)).toBeInTheDocument();
    const unitSelect = screen.getByLabelText(/Pack Unit/i);
    expect(within(unitSelect).getByRole('option', { name: /g \(Grams\)/i })).toBeInTheDocument();
    expect(within(unitSelect).getByRole('option', { name: /kg \(Kilograms\)/i })).toBeInTheDocument();
    expect(within(unitSelect).getByRole('option', { name: /ml \(Milliliters\)/i })).toBeInTheDocument();
    expect(within(unitSelect).getByRole('option', { name: /L \(Liters\)/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/MRP \(₹\)/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Selling Price \(₹\)/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Opening Stock Qty/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Batch Number/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Expiry Date/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/MRP \(₹\)/i), { target: { value: '80' } });
    fireEvent.change(screen.getByLabelText(/Selling Price \(₹\)/i), { target: { value: '100' } });

    expect(screen.getByText(/Selling Price cannot be higher than MRP/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Save Product & Stock Inward/i })).toBeDisabled();
  });

  it('auto-generates SKU from product name, pack size, unit, and variant label', () => {
    renderInventoryPage();
    fireEvent.click(screen.getByRole('button', { name: /Add Product/i }));

    const skuInput = screen.getByLabelText(/Item Code \(SKU\)/i);
    fireEvent.change(screen.getByLabelText(/Product Name/i), {
      target: { value: 'Nandini Fresh Milk' },
    });
    expect(skuInput).toHaveValue('NANDINI-FRESH-500G');

    fireEvent.change(screen.getByLabelText(/Pack Unit/i), { target: { value: 'ml' } });
    expect(skuInput).toHaveValue('NANDINI-FRESH-500ML');

    fireEvent.change(screen.getByLabelText(/Variant Label/i), { target: { value: 'Toned' } });
    expect(skuInput).toHaveValue('NANDINI-FRESH-TONED-500ML');

    // Manual edits stay preserved when pack size changes
    fireEvent.change(skuInput, { target: { value: 'CUSTOM-MILK-1' } });
    fireEvent.change(screen.getByLabelText(/Pack Size/i), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText(/Pack Unit/i), { target: { value: 'L' } });
    expect(skuInput).toHaveValue('CUSTOM-MILK-1');
  });
});
