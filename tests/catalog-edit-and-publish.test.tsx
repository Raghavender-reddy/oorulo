import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeCapabilitiesFromContext } from '@/features/auth';
import { AdminWorkspacePage } from '@/pages/workspaces/AdminWorkspacePage';
import { InventoryWorkspacePage } from '@/pages/workspaces/InventoryWorkspacePage';
import { goLiveCatalogProduct } from '@/shared/lib/catalogForm';

const { rpcCalls, tableOps, mockTables, mockClient, rpcBehavior } = vi.hoisted(() => {
  const rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const tableOps: Array<{ table: string; op: string; payload?: unknown }> = [];
  const mockTables: Record<string, unknown[]> = {};
  const rpcBehavior: { failPublishUnauthorized: boolean } = { failPublishUnauthorized: false };

  function makeQb(table: string) {
    let singleMode = false;
    const builder: Record<string, unknown> = {
      select: () => builder,
      insert: (payload: unknown) => {
        tableOps.push({ table, op: 'insert', payload });
        return builder;
      },
      update: (payload: unknown) => {
        tableOps.push({ table, op: 'update', payload });
        return builder;
      },
      upsert: (payload: unknown) => {
        tableOps.push({ table, op: 'upsert', payload });
        return builder;
      },
      delete: () => {
        tableOps.push({ table, op: 'delete' });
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
      maybeSingle: () => {
        singleMode = true;
        return builder;
      },
      then: (resolve: (val: { data: unknown; error: null }) => void) => {
        const rows = mockTables[table] ?? [];
        resolve({ data: singleMode ? (rows[0] ?? null) : rows, error: null });
      },
    };
    return builder;
  }

  const mockClient = {
    from: (table: string) => makeQb(table),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      rpcCalls.push({ fn, args });
      if (fn === 'publish_product' && rpcBehavior.failPublishUnauthorized) {
        return { data: null, error: { message: 'Unauthorized catalog publish' } };
      }
      if (fn === 'get_to_buy_list' || fn === 'category_product_counts') {
        return { data: [], error: null };
      }
      if (fn === 'sync_variant_to_storefront_listing') {
        return { data: 'list-1', error: null };
      }
      return { data: null, error: null };
    },
    functions: {
      invoke: async () => ({ data: null, error: null }),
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

  return { rpcCalls, tableOps, mockTables, mockClient, rpcBehavior };
});

vi.mock('@/shared/lib/supabase', () => ({
  isSupabaseConfigured: () => true,
  getSupabaseClient: () => mockClient,
}));

const superCapabilities = computeCapabilitiesFromContext({
  profileRole: 'BUYER',
  adminTownIds: [],
  ownedShopCount: 0,
  roleCodes: ['SUPER_ADMIN', 'INVENTORY_MANAGER', 'ADMIN'],
});

vi.mock('@/features/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/auth')>();
  return {
    ...actual,
    useAuth: () => ({
      user: { id: 'staff-1', email: 'staff@manaoori.in' },
      session: null,
      profile: {
        id: 'staff-1',
        full_name: 'Staff Admin',
        phone: '9876543210',
        role: 'BUYER',
        preferred_town_id: 'town-makthal',
      },
      capabilities: superCapabilities,
      activeWorkspace: 'admin',
      visibleNavPages: { orders: true, saved: true, map: true, seller: true, admin: true },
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
    activeTown: { id: 'town-makthal', name: 'Makthal', slug: 'makthal' },
    launchedTowns: [{ id: 'town-makthal', name: 'Makthal', slug: 'makthal' }],
    userCoords: null,
    setSwitcherOpen: vi.fn(),
  }),
}));

function renderWrapped(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  rpcCalls.length = 0;
  tableOps.length = 0;
  rpcBehavior.failPublishUnauthorized = false;
  mockTables.shops = [];
  mockTables.categories = [
    { id: 'cat-dairy', name: 'Dairy & Eggs', slug: 'dairy-eggs', is_active: true, sort_order: 1 },
    { id: 'cat-rice', name: 'Rice & Dal', slug: 'rice-dal', is_active: true, sort_order: 2 },
  ];
  mockTables.brands = [{ id: 'br-1', name: 'Nandini', slug: 'nandini', is_active: true }];
  mockTables.product_images = [];
  mockTables.inventory = [
    {
      id: 'inv-1',
      variant_id: 'var-1',
      physical_qty: 20,
      reserved_qty: 0,
      damaged_qty: 0,
      expired_qty: 0,
      available_qty: 20,
      min_stock_threshold: 5,
      target_stock_level: 30,
      variant: {
        id: 'var-1',
        sku: 'NANDINI-MILK-500ML',
        variant_name: 'Standard',
        package_size: '500 ml',
        unit_of_measure: 'ml',
        mrp_paise: 3200,
        selling_price_paise: 2800,
        tax_bps: 500,
        is_active: false,
        barcodes: [{ id: 'bc-1', barcode: '8901234567890', barcode_format: 'EAN_13' }],
        product: {
          id: 'prod-1',
          name: 'Nandini Milk',
          description: 'Fresh farm milk',
          category_id: 'cat-dairy',
          brand_id: 'br-1',
          is_active: false,
          legacy_listing_id: 'list-1',
          images: [],
        },
      },
    },
  ];
  mockTables.products = [
    {
      id: 'prod-1',
      name: 'Nandini Milk',
      slug: 'nandini-milk',
      description: 'Fresh farm milk',
      category_id: 'cat-dairy',
      brand_id: 'br-1',
      is_active: false,
      legacy_listing_id: 'list-1',
      category: { id: 'cat-dairy', name: 'Dairy & Eggs' },
      brand: { id: 'br-1', name: 'Nandini' },
      images: [],
      variants: [
        {
          id: 'var-1',
          sku: 'NANDINI-MILK-500ML',
          variant_name: 'Standard',
          package_size: '500 ml',
          unit_of_measure: 'ml',
          mrp_paise: 3200,
          selling_price_paise: 2800,
          tax_bps: 500,
          is_active: false,
          barcodes: [{ id: 'bc-1', barcode: '8901234567890', barcode_format: 'EAN_13' }],
          inventory: [{ id: 'inv-1', available_qty: 20 }],
        },
      ],
    },
  ];
  mockTables.listings = [
    {
      id: 'list-1',
      title: 'Nandini Milk',
      description: 'Fresh farm milk',
      category: 'Dairy & Eggs',
      price_paise: 2800,
      mrp_paise: 3200,
      unit_label: '500 ml',
      stock_qty: 20,
      image_url: null,
      is_available: true,
      shop: { name: 'OoruLo Makthal Hub' },
    },
  ];
});

afterEach(() => {
  cleanup();
});

describe('goLiveCatalogProduct & full edit UI', () => {
  it('activates variant, seeds fallback product_images row when optional photo was omitted, falls back from unauthorized publish RPC, and syncs listing', async () => {
    rpcBehavior.failPublishUnauthorized = true;

    const result = await goLiveCatalogProduct({
      client: mockClient as never,
      productId: 'prod-1',
      variantId: 'var-1',
      name: 'Nandini Milk',
      categoryId: 'cat-dairy',
      categoryName: 'Dairy & Eggs',
      sellingPricePaise: 2800,
      mrpPaise: 0,
      packageSize: '500 ml',
      unitOfMeasure: 'ml',
      legacyListingId: 'list-1',
      imageUrl: null,
      townId: 'town-makthal',
      availableQty: 20,
    });

    expect(result).toEqual({
      ok: true,
      available: true,
      message: 'Product is now Live on catalog & storefront.',
    });

    expect(tableOps).toContainEqual(
      expect.objectContaining({
        table: 'product_variants',
        op: 'update',
        payload: expect.objectContaining({ is_active: true, mrp_paise: 2800 }),
      }),
    );
    expect(tableOps).toContainEqual(
      expect.objectContaining({
        table: 'product_images',
        op: 'insert',
        payload: expect.objectContaining({ product_id: 'prod-1', is_primary: true }),
      }),
    );
    expect(tableOps).toContainEqual(
      expect.objectContaining({
        table: 'products',
        op: 'update',
        payload: { is_active: true },
      }),
    );
    expect(rpcCalls).toContainEqual(
      expect.objectContaining({
        fn: 'sync_variant_to_storefront_listing',
        args: expect.objectContaining({ p_product_id: 'prod-1', p_variant_id: 'var-1' }),
      }),
    );
  });

  it('routes listings onto the operating town hub shop during goLiveCatalogProduct', async () => {
    mockTables.shops = [{ id: 'hub-makthal-1' }];

    const result = await goLiveCatalogProduct({
      client: mockClient as never,
      productId: 'prod-1',
      variantId: 'var-1',
      name: 'Parle - G',
      categoryId: 'cat-snacks',
      categoryName: 'Snacks',
      sellingPricePaise: 1000,
      mrpPaise: 1000,
      packageSize: '100 g',
      unitOfMeasure: 'g',
      legacyListingId: 'list-1',
      imageUrl: null,
      townId: 'town-makthal',
      availableQty: 20,
    });

    expect(result.ok).toBe(true);
    expect(tableOps).toContainEqual(
      expect.objectContaining({
        table: 'listings',
        op: 'update',
        payload: expect.objectContaining({
          shop_id: 'hub-makthal-1',
          town_id: 'town-makthal',
          title: 'Parle - G',
          category: 'Snacks',
          is_available: true,
        }),
      }),
    );
  });

  it('opens all product, variant, photo, barcode, GST, and stock threshold fields when clicking Edit in Inventory', async () => {
    renderWrapped(<InventoryWorkspacePage />);
    expect(await screen.findByText(/Nandini Milk \(500 ml\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Edit$/i }));

    expect(screen.getByText(/Edit Product & Variant Details/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Active & Live on Storefront/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Product Name/i)).toHaveValue('Nandini Milk');
    expect(screen.getByLabelText(/Description/i)).toHaveValue('Fresh farm milk');
    expect(screen.getByLabelText(/Brand/i)).toHaveValue('br-1');
    expect(screen.getByLabelText(/Variant Label/i)).toHaveValue('Standard');
    expect(screen.getByLabelText(/Item Code \(SKU\)/i)).toHaveValue('NANDINI-MILK-500ML');
    expect(screen.getByLabelText(/Barcode & Format/i)).toHaveValue('8901234567890');
    expect(screen.getByLabelText(/MRP \(₹\)/i)).toHaveValue(32);
    expect(screen.getByLabelText(/Selling Price \(₹\)/i)).toHaveValue(28);
    expect(screen.getByLabelText(/GST Tax \(%\)/i)).toHaveValue(5);
    expect(screen.getByLabelText(/Low-Stock Alert Qty/i)).toHaveValue(5);
    expect(screen.getByLabelText(/Target Stock Level/i)).toHaveValue(30);

    fireEvent.change(screen.getByLabelText(/Description/i), {
      target: { value: 'Pasteurized toned milk' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));

    await waitFor(() => {
      expect(tableOps).toContainEqual(
        expect.objectContaining({
          table: 'products',
          op: 'update',
          payload: expect.objectContaining({
            name: 'Nandini Milk',
            description: 'Pasteurized toned milk',
            category_id: 'cat-dairy',
          }),
        }),
      );
    });
  });

  it('publishes an inactive inventory item when Publish / Go Live is clicked', async () => {
    renderWrapped(<InventoryWorkspacePage />);
    expect(await screen.findByText(/Nandini Milk \(500 ml\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Publish \/ Go Live/i }));

    await waitFor(() => {
      expect(rpcCalls).toContainEqual(
        expect.objectContaining({
          fn: 'publish_product',
          args: { p_product_id: 'prod-1' },
        }),
      );
      expect(
        screen.getByText(/Product is now Live on catalog & storefront\./i),
      ).toBeInTheDocument();
    });
  });

  it('renders full product fields and listing fields in Admin Catalog Edit, and enables disabled products cleanly', async () => {
    renderWrapped(<AdminWorkspacePage />);
    fireEvent.click(screen.getByRole('button', { name: /^Catalog$/i }));
    expect(await screen.findByText(/All Products & Items \(1\)/i)).toBeInTheDocument();

    // Index: Category (1), Brand (1), Product (1), Listing (1)
    const disabledBtns = screen.getAllByRole('button', { name: /^Disabled$/i });
    fireEvent.click(disabledBtns[0]!);

    await waitFor(() => {
      expect(rpcCalls).toContainEqual(
        expect.objectContaining({
          fn: 'publish_product',
          args: { p_product_id: 'prod-1' },
        }),
      );
    });

    const editBtns = screen.getAllByRole('button', { name: /^Edit$/i });
    // Second to last Edit belongs to the Product row; last belongs to Storefront Item row
    fireEvent.click(editBtns[editBtns.length - 2]!);
    expect(screen.getByText(/Edit Product & Variant Details/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Description/i)).toHaveValue('Fresh farm milk');
    expect(screen.getByLabelText(/Item Code \(SKU\)/i)).toHaveValue('NANDINI-MILK-500ML');
    expect(screen.getByLabelText(/Product image URL/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
    fireEvent.click(editBtns[editBtns.length - 1]!);
    expect(screen.getByText(/Edit Storefront Item/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Available on Storefront/i)).toBeInTheDocument();
  });

  it('flags active products missing from the operating hub and syncs them when Sync to Storefront is clicked', async () => {
    mockTables.shops = [
      {
        id: 'hub-makthal-1',
        town_id: 'town-makthal',
        name: 'OoruLo Makthal',
        is_open: true,
        is_hub: true,
        deleted_at: null,
      },
    ];
    mockTables.products = [
      {
        id: 'prod-parle',
        name: 'Parle - G',
        slug: 'parle-g',
        description: 'Original glucose biscuits',
        category_id: 'cat-rice',
        brand_id: null,
        is_active: true,
        legacy_listing_id: 'list-parle',
        category: { id: 'cat-rice', name: 'Rice & Dal' },
        brand: null,
        images: [],
        variants: [
          {
            id: 'var-parle',
            sku: 'PARLE-G-100G',
            variant_name: 'Standard',
            package_size: '100 g',
            unit_of_measure: 'g',
            mrp_paise: 1000,
            selling_price_paise: 1000,
            tax_bps: 500,
            is_active: true,
            barcodes: [],
            inventory: [{ id: 'inv-parle', available_qty: 20 }],
          },
        ],
      },
    ];
    mockTables.listings = [
      {
        id: 'list-parle',
        shop_id: 'shop-retail-other',
        town_id: 'town-makthal',
        listing_type: 'PRODUCT',
        title: 'Parle - G',
        description: 'Original glucose biscuits',
        category: 'Rice & Dal',
        price_paise: 1000,
        mrp_paise: 1000,
        unit_label: '100 g',
        stock_qty: 20,
        image_url: null,
        is_available: true,
        shop: { id: 'shop-retail-other', name: 'Partner Kirana', is_hub: false },
      },
    ];

    renderWrapped(<AdminWorkspacePage />);
    fireEvent.click(screen.getByRole('button', { name: /^Catalog$/i }));

    const wrongShopBadges = await screen.findAllByText(/Wrong shop \(Partner Kirana\)/i);
    expect(wrongShopBadges.length).toBeGreaterThanOrEqual(1);
    const syncBtn = screen.getByRole('button', { name: /Sync to Storefront/i });
    expect(syncBtn).toHaveClass('bg-gold', 'text-ink');
    fireEvent.click(syncBtn);

    await waitFor(() => {
      expect(rpcCalls).toContainEqual(
        expect.objectContaining({
          fn: 'sync_variant_to_storefront_listing',
          args: expect.objectContaining({
            p_product_id: 'prod-parle',
            p_variant_id: 'var-parle',
          }),
        }),
      );
    });
  });

  it('alerts in error red (role="alert") when go-live validation fails in Admin Catalog', async () => {
    mockTables.products = [
      {
        id: 'prod-bad',
        name: 'Broken Biscuit',
        slug: 'broken-biscuit',
        description: null,
        category_id: null,
        brand_id: null,
        is_active: false,
        legacy_listing_id: null,
        category: null,
        brand: null,
        images: [],
        variants: [
          {
            id: 'var-bad',
            sku: 'BROKEN-100G',
            variant_name: 'Standard',
            package_size: '100 g',
            unit_of_measure: 'g',
            mrp_paise: 1000,
            selling_price_paise: 0,
            tax_bps: 0,
            is_active: false,
            barcodes: [],
            inventory: [],
          },
        ],
      },
    ];
    mockTables.listings = [];

    renderWrapped(<AdminWorkspacePage />);
    fireEvent.click(screen.getByRole('button', { name: /^Catalog$/i }));
    await screen.findByText(/Broken Biscuit/i);

    const disabledBtn = screen.getAllByRole('button', { name: /^Disabled$/i }).at(-1)!;
    expect(disabledBtn).toHaveClass('bg-warn-bg', 'text-warn-ink');
    fireEvent.click(disabledBtn);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveClass('bg-error-bg', 'text-error');
    expect(alert).toHaveTextContent(/Product cannot go live/i);
  });
});
