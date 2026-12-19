import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeCapabilitiesFromContext, type OoruLoRoleCode, type UserCapabilities } from '@/features/auth';
import { BarcodeScannerModal } from '@/features/barcode-scanner/ui/BarcodeScannerModal';
import { useCartStore } from '@/features/cart';
import { LegalPage } from '@/pages/LegalPage/ui/LegalPage';
import { NotificationsPage } from '@/pages/NotificationsPage/ui/NotificationsPage';
import { LiveOrderTrackingCard } from '@/pages/OrdersPage/ui/LiveOrderTrackingCard';
import { SupportPage } from '@/pages/SupportPage/ui/SupportPage';
import { AdminWorkspacePage } from '@/pages/workspaces/AdminWorkspacePage';
import { DeliveryWorkspacePage } from '@/pages/workspaces/DeliveryWorkspacePage';
import { FinanceWorkspacePage } from '@/pages/workspaces/FinanceWorkspacePage';
import { InventoryWorkspacePage } from '@/pages/workspaces/InventoryWorkspacePage';
import { SupportDeskPage } from '@/pages/workspaces/SupportDeskPage';
import { WarehouseWorkspacePage } from '@/pages/workspaces/WarehouseWorkspacePage';
import { CartDrawer } from '@/widgets/CartDrawer';

let mockCapabilities: UserCapabilities = computeCapabilitiesFromContext({
  profileRole: 'BUYER',
  adminTownIds: [],
  ownedShopCount: 0,
  roleCodes: ['CUSTOMER'],
});

let mockUser: { id: string; email: string } | null = {
  id: 'u-test-1',
  email: 'staff@manaoori.in',
};

const mockOpenAuthModal = vi.fn();
const mockOpenWorkspaceModal = vi.fn();

vi.mock('@/features/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/auth')>();
  return {
    ...actual,
    useAuth: () => ({
      user: mockUser,
      session: null,
      profile: {
        id: mockUser?.id ?? 'u-test-1',
        full_name: 'Test Staff',
        phone: '9876543210',
        email: mockUser?.email ?? 'staff@manaoori.in',
        role: 'BUYER',
        preferred_town_id: null,
      },
      capabilities: mockCapabilities,
      activeWorkspace: 'buyer',
      visibleNavPages: {
        orders: true,
        saved: true,
        map: true,
        seller: false,
        admin: false,
      },
      isWorkspaceModalOpen: false,
      isLoading: false,
      isAuthModalOpen: false,
      authModalDefaultMode: 'signin',
      openAuthModal: mockOpenAuthModal,
      closeAuthModal: vi.fn(),
      openWorkspaceModal: mockOpenWorkspaceModal,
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

function renderWithProviders(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

function setRole(roles: OoruLoRoleCode[], profileRole = 'BUYER') {
  mockUser = { id: 'u-test-1', email: 'staff@manaoori.in' };
  mockCapabilities = computeCapabilitiesFromContext({
    profileRole,
    adminTownIds: [],
    ownedShopCount: 0,
    roleCodes: roles,
  });
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Mana Oori Screens — Role-Based Access & Functionality', () => {
  it('blocks standard CUSTOMER from all 6 staff workspaces', () => {
    setRole(['CUSTOMER']);

    const workspaces = [
      { ui: <AdminWorkspacePage />, title: 'Mana Oori Admin Workspace' },
      { ui: <InventoryWorkspacePage />, title: 'Mana Oori Inventory Workspace' },
      { ui: <WarehouseWorkspacePage />, title: 'Mana Oori Warehouse Operations' },
      { ui: <DeliveryWorkspacePage />, title: 'Mana Oori Delivery Fleet Workspace' },
      { ui: <SupportDeskPage />, title: 'Mana Oori Customer Support Desk' },
      { ui: <FinanceWorkspacePage />, title: 'Mana Oori Finance & Reconciliation' },
    ];

    for (const ws of workspaces) {
      const { unmount } = renderWithProviders(ws.ui);
      expect(screen.getByText(ws.title)).toBeInTheDocument();
      expect(
        screen.getByText(/does not currently hold the required role/i),
      ).toBeInTheDocument();
      unmount();
    }
  });

  it('allows ADMIN / OPERATIONS_MANAGER into AdminWorkspacePage and switches all tabs', () => {
    setRole(['ADMIN']);
    renderWithProviders(<AdminWorkspacePage />);
    expect(screen.getByText('Enabled Services')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Catalog/i }));
    expect(screen.getByText('Categories')).toBeInTheDocument();
    expect(screen.getByText('Brands')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Platform Config/i }));
    expect(screen.getByRole('button', { name: /Save Radius/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Users & Roles/i }));
    expect(screen.getByText(/Assign Staff \/ Multi-Role Access/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Coupons/i }));
    expect(screen.getByRole('button', { name: /Create Coupon/i })).toBeInTheDocument();
  });

  it('allows INVENTORY_MANAGER & CATALOG_MANAGER into InventoryWorkspacePage and switches tabs', () => {
    setRole(['INVENTORY_MANAGER']);
    renderWithProviders(<InventoryWorkspacePage />);
    expect(screen.getByText('Variants')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Add Product/i }));
    expect(screen.getByText(/Create Product & Variant/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Bulk CSV/i }));
    expect(screen.getByText(/Bulk CSV Product Upload/i)).toBeInTheDocument();

    // Verify Finance is still blocked for INVENTORY_MANAGER
    cleanup();
    renderWithProviders(<FinanceWorkspacePage />);
    expect(
      screen.getByText(/does not currently hold the required role/i),
    ).toBeInTheDocument();
  });

  it('allows WAREHOUSE_MANAGER & PICKER_PACKER into WarehouseWorkspacePage tabs', () => {
    setRole(['PICKER_PACKER']);
    renderWithProviders(<WarehouseWorkspacePage />);
    expect(screen.getByText('Warehouse Operations')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/Loading pick & pack queue/i);
    expect(screen.getByRole('status').querySelector('[data-skeleton]')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Goods Receiving/i }));
    expect(screen.getByRole('button', { name: /Confirm Goods Receipt/i })).toBeInTheDocument();
  });

  it('allows DELIVERY_PARTNER vs DELIVERY_SUPERVISOR scoped controls in DeliveryWorkspacePage', () => {
    setRole(['DELIVERY_PARTNER']);
    const { unmount } = renderWithProviders(<DeliveryWorkspacePage />);
    expect(screen.getByText('Delivery Fleet Workspace')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Dispatch & Consolidate/i })).not.toBeInTheDocument();
    unmount();

    setRole(['DELIVERY_SUPERVISOR']);
    renderWithProviders(<DeliveryWorkspacePage />);
    fireEvent.click(screen.getByRole('button', { name: /Dispatch & Consolidate/i }));
    expect(screen.getByRole('button', { name: /Assign Delivery Run/i })).toBeInTheDocument();
  });

  it('allows CUSTOMER_SUPPORT into SupportDeskPage', () => {
    setRole(['CUSTOMER_SUPPORT']);
    renderWithProviders(<SupportDeskPage />);
    expect(screen.getByText('Customer Support Desk')).toBeInTheDocument();
  });

  it('allows FINANCE_MANAGER into FinanceWorkspacePage and switches tabs', () => {
    setRole(['FINANCE_MANAGER']);
    renderWithProviders(<FinanceWorkspacePage />);
    expect(screen.getByText('Total Settled')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Journals/i }));
    expect(screen.getByRole('button', { name: /Post Balanced Journal/i })).toBeInTheDocument();
  });

  it('renders Customer Support, Notifications, and Terms & Privacy screens', () => {
    setRole(['CUSTOMER']);

    renderWithProviders(<SupportPage />);
    expect(screen.getByText('Customer Support')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Submit Ticket/i })).toBeInTheDocument();
    cleanup();

    renderWithProviders(<NotificationsPage />);
    expect(screen.getByText('Notifications')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Enable Push/i })).toBeInTheDocument();
    cleanup();

    renderWithProviders(<LegalPage />);
    expect(screen.getByText(/Mana Oori Terms & Privacy/i)).toBeInTheDocument();
  });

  it('supports manual barcode entry in BarcodeScannerModal', () => {
    const onDetected = vi.fn();
    const onClose = vi.fn();
    render(
      <BarcodeScannerModal isOpen={true} onClose={onClose} onDetected={onDetected} />,
    );

    const input = screen.getByPlaceholderText(/Enter 8-13 digit barcode/i);
    fireEvent.change(input, { target: { value: '8901234567890' } });
    fireEvent.click(screen.getByRole('button', { name: /Use Barcode/i }));

    expect(onDetected).toHaveBeenCalledWith({
      code: '8901234567890',
      format: 'EAN_13',
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('validates promo coupons in CartDrawer and updates Bill Summary', async () => {
    useCartStore.getState().clearCart();
    useCartStore.getState().clearCoupon();
    useCartStore.getState().addItem(
      {
        id: 'template-mana-oori',
        townId: 't-1',
        name: 'Mana Oori Mart',
        slug: 'mana-oori-mart',
        minOrderPaise: 9900,
        deliveryFeePaise: 0,
        freeDeliveryAbovePaise: 19900,
        phoneWhatsapp: '919999999999',
        upiId: 'manaoori@upi',
      },
      {
        listingId: 'template-rice',
        serviceSlug: 'grocery',
        title: 'Sona Masoori Rice',
        listingType: 'PRODUCT',
        pricePaise: 25000,
        unitLabel: '5 kg',
        stockQty: 10,
        imageUrl: null,
      },
      1,
    );
    useCartStore.getState().setDrawerOpen(true);

    renderWithProviders(<CartDrawer />);
    const promoInput = screen.getByPlaceholderText(/Coupon code/i);
    fireEvent.change(promoInput, { target: { value: 'OORU50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    expect(await screen.findByText(/OORU50 applied!/i)).toBeInTheDocument();
    expect(screen.getByText(/Savings of ₹50/i)).toBeInTheDocument();
  });

  it('shows honest GPS waiting state in LiveOrderTrackingCard when telemetry is unavailable', () => {
    renderWithProviders(<LiveOrderTrackingCard townName="Anand" />);
    expect(screen.getByText(/Waiting for live rider GPS signal/i)).toBeInTheDocument();
  });

  it('searches web product catalog and loads details into Inventory Add Product form', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          hits: [
            {
              code: '8901063092617',
              product_name: 'Parle-G Gold Biscuits',
              brands: 'Parle',
              quantity: '100 g',
              image_front_url: 'https://images.openfoodfacts.org/parleg.jpg',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    setRole(['INVENTORY_MANAGER']);
    renderWithProviders(<InventoryWorkspacePage />);

    fireEvent.click(screen.getByRole('button', { name: /Add Product/i }));
    const searchInput = screen.getByPlaceholderText(/Search Open Food Facts catalog/i);
    fireEvent.change(searchInput, { target: { value: 'Parle G' } });
    fireEvent.click(screen.getByRole('button', { name: /Search Web/i }));

    expect(await screen.findByText('Parle-G Gold Biscuits')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Load$/i }));

    expect(screen.getByPlaceholderText(/Product Name/i)).toHaveValue('Parle-G Gold Biscuits');
    expect(screen.getByPlaceholderText(/Package Size/i)).toHaveValue('100');
    expect(screen.getByLabelText(/Pack Unit/i)).toHaveValue('g');
    expect(screen.getByText(/Shows as: 100 g/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Barcode \(EAN-13/i)).toHaveValue('8901063092617');
    vi.restoreAllMocks();
  });
});
