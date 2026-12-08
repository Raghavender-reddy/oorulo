import { Check, ShieldCheck, ShoppingBag, Store, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  useAuth,
  type VisibleNavPages,
  type WorkspaceMode,
} from '../model/AuthProvider';

/**
 * Prompts logged-in users who hold multiple roles (e.g. Customer + Town Admin / Seller)
 * to pick their starting view and toggle which role tabs appear in their bottom bar.
 */
export function WorkspaceSwitcherModal() {
  const navigate = useNavigate();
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

    if (chosenMode === 'admin') {
      navigate('/town-admin');
    } else if (chosenMode === 'seller') {
      navigate('/seller');
    } else {
      navigate('/');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Choose workspace and visible pages"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/55 p-0 sm:items-center sm:p-4"
    >
      <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
          <div>
            <span className="inline-block rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
              Multi-Role Account
            </span>
            <h2 className="mt-1 text-lg font-extrabold text-slate-900">
              Welcome, {profile?.full_name?.split(' ')[0] ?? 'there'}
            </h2>
            <p className="text-xs text-slate-500">
              Select which screen you want to open and which tabs stay visible.
            </p>
          </div>
          <button
            type="button"
            onClick={closeWorkspaceModal}
            aria-label="Close workspace selector"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Workspace Options */}
        <div className="mt-4 space-y-2.5">
          <button
            type="button"
            onClick={() => setSelectedMode('buyer')}
            className={`flex w-full items-center gap-3 rounded-2xl border p-3.5 text-left transition ${
              selectedMode === 'buyer'
                ? 'border-emerald-600 bg-emerald-50/70'
                : 'border-slate-200 bg-white hover:border-emerald-300'
            }`}
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-600 text-white">
              <ShoppingBag className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-extrabold text-slate-900">Customer Shopping View</p>
              <p className="text-[11px] text-slate-500">
                Browse daily essentials, collections, stores &amp; track orders
              </p>
            </div>
            {selectedMode === 'buyer' ? (
              <Check className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
            ) : null}
          </button>

          {capabilities.isAdmin ? (
            <button
              type="button"
              onClick={() => setSelectedMode('admin')}
              className={`flex w-full items-center gap-3 rounded-2xl border p-3.5 text-left transition ${
                selectedMode === 'admin'
                  ? 'border-emerald-600 bg-emerald-50/70'
                  : 'border-slate-200 bg-white hover:border-emerald-300'
              }`}
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-slate-900 text-white">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-extrabold text-slate-900">Town Admin Console</p>
                <p className="text-[11px] text-slate-500">
                  Approve shops, view town GMV analytics &amp; manage launches
                </p>
              </div>
              {selectedMode === 'admin' ? (
                <Check className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
              ) : null}
            </button>
          ) : null}

          {capabilities.isSeller ? (
            <button
              type="button"
              onClick={() => setSelectedMode('seller')}
              className={`flex w-full items-center gap-3 rounded-2xl border p-3.5 text-left transition ${
                selectedMode === 'seller'
                  ? 'border-emerald-600 bg-emerald-50/70'
                  : 'border-slate-200 bg-white hover:border-emerald-300'
              }`}
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-500 text-white">
                <Store className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-extrabold text-slate-900">Seller Storefront Studio</p>
                <p className="text-[11px] text-slate-500">
                  Manage live orders, edit prices/stock &amp; store settings
                </p>
              </div>
              {selectedMode === 'seller' ? (
                <Check className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
              ) : null}
            </button>
          ) : null}
        </div>

        {/* Custom Visible Pages Toggles */}
        <div className="mt-4 rounded-2xl border border-slate-100 bg-slate-50 p-3.5">
          <p className="text-xs font-bold text-slate-800">Pages visible in navigation</p>
          <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs">
            <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-white px-2.5 py-2 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={pages.saved}
                onChange={(e) => setPages((p) => ({ ...p, saved: e.target.checked }))}
                className="h-3.5 w-3.5 rounded text-emerald-600"
              />
              Saved / Orders
            </label>
            <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-white px-2.5 py-2 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={pages.map}
                onChange={(e) => setPages((p) => ({ ...p, map: e.target.checked }))}
                className="h-3.5 w-3.5 rounded text-emerald-600"
              />
              Town Map
            </label>
            {capabilities.isAdmin ? (
              <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-white px-2.5 py-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={pages.admin}
                  onChange={(e) => setPages((p) => ({ ...p, admin: e.target.checked }))}
                  className="h-3.5 w-3.5 rounded text-emerald-600"
                />
                Town Admin Tab
              </label>
            ) : null}
            {capabilities.isSeller ? (
              <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-white px-2.5 py-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={pages.seller}
                  onChange={(e) => setPages((p) => ({ ...p, seller: e.target.checked }))}
                  className="h-3.5 w-3.5 rounded text-emerald-600"
                />
                Seller Studio Tab
              </label>
            ) : null}
          </div>
        </div>

        <button
          type="button"
          onClick={() => handleConfirm()}
          className="mt-4 w-full rounded-full bg-emerald-600 py-3 text-sm font-extrabold text-white shadow-xs transition hover:bg-emerald-700"
        >
          Continue to{' '}
          {selectedMode === 'admin'
            ? 'Town Admin'
            : selectedMode === 'seller'
              ? 'Seller Studio'
              : 'Shopping Home'}
        </button>
      </div>
    </div>
  );
}
