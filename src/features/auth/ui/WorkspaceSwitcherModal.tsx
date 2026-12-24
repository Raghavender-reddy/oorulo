import {
  Boxes,
  Check,
  FlaskConical,
  Headphones,
  Landmark,
  PackageCheck,
  ShieldCheck,
  ShoppingBag,
  Store,
  Truck,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  useAuth,
  type VisibleNavPages,
  type WorkspaceMode,
} from '../model/AuthProvider';

export const WORKSPACE_ROUTES: Record<WorkspaceMode, string> = {
  buyer: '/',
  admin: '/admin',
  qa: '/qa',
  inventory: '/inventory',
  warehouse: '/warehouse',
  delivery: '/delivery',
  support: '/support-desk',
  finance: '/finance',
  seller: '/restaurant',
};

const WORKSPACE_CARDS: ReadonlyArray<{
  readonly mode: WorkspaceMode;
  readonly label: string;
  readonly subtitle: string;
  readonly icon: typeof ShoppingBag;
  readonly colorClass: string;
}> = [
  {
    mode: 'buyer',
    label: 'Customer Shopping View',
    subtitle: 'Browse groceries, fresh produce, food & track live deliveries',
    icon: ShoppingBag,
    colorClass: 'bg-cta text-white',
  },
  {
    mode: 'admin',
    label: 'Admin Workspace',
    subtitle: 'Users, RBAC roles, services, catalog, coupons & audit logs',
    icon: ShieldCheck,
    colorClass: 'bg-ink text-white',
  },
  {
    mode: 'qa',
    label: 'Quality Assurance & Workflow Simulation',
    subtitle: '22-suite cross-role E2E QA runner, DB/RLS checks & coverage reports',
    icon: FlaskConical,
    colorClass: 'bg-cta text-white',
  },
  {
    mode: 'inventory',
    label: 'Inventory Workspace',
    subtitle: 'Stock inward, barcode scan, batches, expiry & bulk CSV import',
    icon: Boxes,
    colorClass: 'bg-brand text-white',
  },
  {
    mode: 'warehouse',
    label: 'Warehouse Operations',
    subtitle: 'Goods receiving, picking, barcode verification, packing & handover',
    icon: PackageCheck,
    colorClass: 'bg-brand text-white',
  },
  {
    mode: 'delivery',
    label: 'Delivery Fleet Workspace',
    subtitle: 'Separate & consolidated runs, multi-stop routes & live GPS',
    icon: Truck,
    colorClass: 'bg-brand text-white',
  },
  {
    mode: 'support',
    label: 'Customer Support Desk',
    subtitle: 'Tickets, order escalations & real-time customer replies',
    icon: Headphones,
    colorClass: 'bg-food text-white',
  },
  {
    mode: 'finance',
    label: 'Finance & Reconciliation',
    subtitle: 'Payments, COD records, refunds & balanced double-entry journals',
    icon: Landmark,
    colorClass: 'bg-warn-ink text-white',
  },
  {
    mode: 'seller',
    label: 'Partner Kitchen / Store Studio',
    subtitle: 'Manage orders, prices, stock & store settings',
    icon: Store,
    colorClass: 'bg-gold text-white',
  },
];

/**
 * Prompts logged-in users who hold multiple roles (e.g. Customer + Town Admin / Seller)
 * to pick their starting view and toggle which role tabs appear in their bottom bar.
 */
export function WorkspaceSwitcherModal() {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    user,
    profile,
    capabilities,
    activeWorkspace,
    visibleNavPages,
    isWorkspaceModalOpen,
    closeWorkspaceModal,
    applyWorkspacePreferences,
  } = useAuth();

  const [selectedMode, setSelectedMode] = useState<WorkspaceMode>(activeWorkspace);
  const [pages, setPages] = useState<VisibleNavPages>(visibleNavPages);

  useEffect(() => {
    setSelectedMode(activeWorkspace);
    setPages(visibleNavPages);
  }, [activeWorkspace, visibleNavPages, isWorkspaceModalOpen]);

  if (!isWorkspaceModalOpen || !user || !capabilities.hasMultipleRoles) {
    return null;
  }

  const handleConfirm = (modeOverride?: WorkspaceMode) => {
    const chosenMode = modeOverride ?? selectedMode;
    const adjustedPages: VisibleNavPages = {
      ...pages,
      seller: pages.seller || chosenMode === 'seller',
      admin: pages.admin || chosenMode === 'admin',
    };
    applyWorkspacePreferences(chosenMode, adjustedPages);
    const targetRoute = WORKSPACE_ROUTES[chosenMode] ?? '/';
    if (chosenMode !== activeWorkspace || modeOverride !== undefined || location.pathname !== targetRoute) {
      if (chosenMode === 'admin' && location.pathname === '/town-admin') {
        navigate('/admin');
      } else if (chosenMode !== 'buyer' && location.pathname !== targetRoute) {
        navigate(targetRoute);
      } else if (modeOverride !== undefined || chosenMode !== activeWorkspace) {
        navigate(targetRoute);
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Choose workspace and visible pages"
      className="fixed inset-0 z-[60] flex items-end justify-center bg-ink/50 p-0 sm:items-center sm:p-4"
    >
      <div className="flex max-h-[86dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <span className="inline-block rounded-full bg-tint px-2.5 py-0.5 text-[10px] font-bold text-brand">
              Multi-Role Account
            </span>
            <h2 className="mt-1 text-lg font-extrabold text-ink">
              Welcome, {profile?.full_name?.split(' ')[0] ?? 'there'}
            </h2>
            <p className="text-xs text-muted">
              Select which screen you want to open and which tabs stay visible.
            </p>
          </div>
          <button
            type="button"
            onClick={closeWorkspaceModal}
            aria-label="Close workspace selector"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-tint text-muted hover:bg-tint"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Workspace Options + Pages */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
        <div className="space-y-2">
          {WORKSPACE_CARDS.filter((card) =>
            capabilities.authorizedWorkspaces.includes(card.mode),
          ).map((card) => {
            const Icon = card.icon;
            const isSelected = selectedMode === card.mode;
            return (
              <button
                key={card.mode}
                type="button"
                onClick={() => setSelectedMode(card.mode)}
                className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition ${
                  isSelected
                    ? 'border-brand bg-tint/70'
                    : 'border-line bg-white hover:border-brand/40'
                }`}
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${card.colorClass}`}
                >
                  <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-extrabold text-ink">{card.label}</p>
                  <p className="text-[11px] text-muted">{card.subtitle}</p>
                </div>
                {isSelected ? (
                  <Check className="h-4.5 w-4.5 shrink-0 text-brand" aria-hidden="true" />
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Custom Visible Pages Toggles */}
        <div className="mt-4 rounded-2xl border border-line bg-tint p-3.5">
          <p className="text-xs font-bold text-ink">Pages visible in navigation</p>
          <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs">
            <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-white px-2.5 py-2 font-medium text-ink">
              <input
                type="checkbox"
                checked={pages.saved}
                onChange={(e) => setPages((p) => ({ ...p, saved: e.target.checked }))}
                className="h-3.5 w-3.5 rounded text-brand"
              />
              Saved / Orders
            </label>
            <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-white px-2.5 py-2 font-medium text-ink">
              <input
                type="checkbox"
                checked={pages.map}
                onChange={(e) => setPages((p) => ({ ...p, map: e.target.checked }))}
                className="h-3.5 w-3.5 rounded text-brand"
              />
              Town Map
            </label>
            {capabilities.isAdmin ? (
              <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-white px-2.5 py-2 font-medium text-ink">
                <input
                  type="checkbox"
                  checked={pages.admin}
                  onChange={(e) => setPages((p) => ({ ...p, admin: e.target.checked }))}
                  className="h-3.5 w-3.5 rounded text-brand"
                />
                Town Admin Tab
              </label>
            ) : null}
            {capabilities.isSeller ? (
              <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-white px-2.5 py-2 font-medium text-ink">
                <input
                  type="checkbox"
                  checked={pages.seller}
                  onChange={(e) => setPages((p) => ({ ...p, seller: e.target.checked }))}
                  className="h-3.5 w-3.5 rounded text-brand"
                />
                Seller Studio Tab
              </label>
            ) : null}
          </div>
        </div>
        </div>

        <div className="border-t border-line bg-white px-5 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={() => handleConfirm()}
            className="w-full rounded-full bg-cta py-3 text-sm font-extrabold text-white shadow-xs transition hover:bg-cta"
          >
            Continue to{' '}
            {WORKSPACE_CARDS.find((c) => c.mode === selectedMode)?.label ?? 'Shopping Home'}
          </button>
        </div>
      </div>
    </div>
  );
}
