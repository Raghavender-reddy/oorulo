import {
  Bell,
  Check,
  HelpCircle,
  LayoutGrid,
  LogIn,
  LogOut,
  MapPin,
  Package,
  ShieldCheck,
  Store,
  User,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth, type WorkspaceMode } from '@/features/auth';
import { useTownContext } from '@/features/town-discovery';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { KitListRow, KitPrimaryButton, KitSecondaryButton } from '@/shared/ui/uiKit';

export function ProfilePage() {
  const navigate = useNavigate();
  const {
    user,
    profile,
    capabilities,
    activeWorkspace,
    visibleNavPages,
    openAuthModal,
    openWorkspaceModal,
    applyWorkspacePreferences,
    refreshProfile,
    signOut,
  } = useAuth();
  const { activeTown, setSwitcherOpen } = useTownContext();
  const [editingProfile, setEditingProfile] = useState(false);
  const [editName, setEditName] = useState(profile?.full_name ?? '');
  const [editPhone, setEditPhone] = useState(profile?.phone ?? '');
  const [profileMsg, setProfileMsg] = useState<string | null>(null);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !editName.trim()) return;
    const { error } = await getSupabaseClient()
      .from('profiles')
      .update({
        full_name: editName.trim(),
        phone: editPhone.trim() || null,
      })
      .eq('id', user.id);
    if (error) {
      setProfileMsg(error.message);
      return;
    }
    await refreshProfile();
    setEditingProfile(false);
    setProfileMsg('Profile updated.');
  };

  const handleQuickSwitch = (mode: WorkspaceMode) => {
    const nextPages = {
      ...visibleNavPages,
      seller: visibleNavPages.seller || mode === 'seller',
      admin: visibleNavPages.admin || mode === 'admin',
    };
    applyWorkspacePreferences(mode, nextPages);
    const routes: Record<WorkspaceMode, string> = {
      buyer: '/',
      admin: '/admin',
      inventory: '/inventory',
      warehouse: '/warehouse',
      delivery: '/delivery',
      support: '/support-desk',
      finance: '/finance',
      seller: '/seller',
    };
    navigate(routes[mode] ?? '/');
  };

  return (
    <div className="space-y-4 pb-8">
      {/* Header / Identity */}
      {!user ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-2xs">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#53B175]/15 text-[#53B175]">
            <User className="h-7 w-7" aria-hidden="true" />
          </span>
          <h1 className="mt-3 text-lg font-extrabold text-[#181725]">Sign in to OoruLo</h1>
          <p className="mt-1 text-xs text-[#7C7C7C]">
            Save delivery addresses, track orders live, or switch to Seller &amp; Admin views.
          </p>
          <KitPrimaryButton
            type="button"
            onClick={() => openAuthModal('signin')}
            className="mt-4 w-full sm:w-auto sm:px-8"
          >
            <LogIn className="h-4 w-4" aria-hidden="true" />
            Sign In / Register
          </KitPrimaryButton>
        </div>
      ) : (
        <>
          <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
            <div className="flex items-center gap-3.5">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#53B175] text-lg font-extrabold text-white">
                {(profile?.full_name ?? user.email ?? 'U').slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <h1 className="truncate text-base font-extrabold text-[#181725]">
                  {profile?.full_name ?? 'OoruLo Member'}
                </h1>
                <p className="truncate text-xs text-[#7C7C7C]">
                  {user.email} {profile?.phone ? `• ${profile.phone}` : ''}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {capabilities.roles.map((r) => (
                    <span
                      key={r}
                      className="rounded-full bg-[#53B175]/12 px-2 py-0.5 text-[10px] font-bold text-[#3f915d]"
                    >
                      {r}
                    </span>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditName(profile?.full_name ?? '');
                  setEditPhone(profile?.phone ?? '');
                  setEditingProfile((v) => !v);
                }}
                className="shrink-0 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                {editingProfile ? 'Cancel' : 'Edit'}
              </button>
            </div>

            {profileMsg ? (
              <p className="rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
                {profileMsg}
              </p>
            ) : null}

            {editingProfile ? (
              <form onSubmit={(e) => void handleSaveProfile(e)} className="grid grid-cols-1 gap-2 border-t border-slate-100 pt-3 sm:grid-cols-3">
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="Full Name"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
                <input
                  type="tel"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  placeholder="Phone Number"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-[#53B175] px-4 py-2 text-xs font-bold text-white hover:bg-[#429a63]"
                >
                  Save Profile
                </button>
              </form>
            ) : null}
          </div>

          {/* Multi-role workspace & visible page chooser */}
          {capabilities.hasMultipleRoles ? (
            <section className="rounded-3xl border border-emerald-200 bg-[#53B175]/8 p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-extrabold text-[#181725]">
                    View &amp; Page Selector
                  </h2>
                  <p className="text-[11px] text-[#7C7C7C]">
                    Choose active workspace or customize visible navigation tabs.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openWorkspaceModal}
                  className="shrink-0 rounded-full bg-[#53B175] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#429a63]"
                >
                  Customize
                </button>
              </div>

              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => handleQuickSwitch('buyer')}
                  className={`flex items-center justify-between rounded-2xl border p-3 text-left text-xs font-bold transition ${
                    activeWorkspace === 'buyer'
                      ? 'border-[#53B175] bg-white text-[#3f915d] shadow-xs'
                      : 'border-slate-200 bg-white/75 text-slate-700 hover:bg-white'
                  }`}
                >
                  <span>Customer Shop</span>
                  {activeWorkspace === 'buyer' ? (
                    <Check className="h-4 w-4 text-[#53B175]" aria-hidden="true" />
                  ) : null}
                </button>

                {capabilities.isAdmin ? (
                  <button
                    type="button"
                    onClick={() => handleQuickSwitch('admin')}
                    className={`flex items-center justify-between rounded-2xl border p-3 text-left text-xs font-bold transition ${
                      activeWorkspace === 'admin'
                        ? 'border-[#53B175] bg-white text-[#3f915d] shadow-xs'
                        : 'border-slate-200 bg-white/75 text-slate-700 hover:bg-white'
                    }`}
                  >
                    <span>Town Admin</span>
                    {activeWorkspace === 'admin' ? (
                      <Check className="h-4 w-4 text-[#53B175]" aria-hidden="true" />
                    ) : null}
                  </button>
                ) : null}

                {capabilities.isSeller ? (
                  <button
                    type="button"
                    onClick={() => handleQuickSwitch('seller')}
                    className={`flex items-center justify-between rounded-2xl border p-3 text-left text-xs font-bold transition ${
                      activeWorkspace === 'seller'
                        ? 'border-[#53B175] bg-white text-[#3f915d] shadow-xs'
                        : 'border-slate-200 bg-white/75 text-slate-700 hover:bg-white'
                    }`}
                  >
                    <span>Seller Studio</span>
                    {activeWorkspace === 'seller' ? (
                      <Check className="h-4 w-4 text-[#53B175]" aria-hidden="true" />
                    ) : null}
                  </button>
                ) : null}
                {capabilities.canAccessInventory ? (
                  <button
                    type="button"
                    onClick={() => handleQuickSwitch('inventory')}
                    className={`flex items-center justify-between rounded-2xl border px-3 py-2 text-xs font-bold ${
                      activeWorkspace === 'inventory'
                        ? 'border-[#53B175] bg-white text-[#3f915d] shadow-xs'
                        : 'border-slate-200 bg-white/75 text-slate-700 hover:bg-white'
                    }`}
                  >
                    <span>Inventory</span>
                    {activeWorkspace === 'inventory' ? (
                      <Check className="h-4 w-4 text-[#53B175]" aria-hidden="true" />
                    ) : null}
                  </button>
                ) : null}
                {capabilities.canAccessWarehouse ? (
                  <button
                    type="button"
                    onClick={() => handleQuickSwitch('warehouse')}
                    className={`flex items-center justify-between rounded-2xl border px-3 py-2 text-xs font-bold ${
                      activeWorkspace === 'warehouse'
                        ? 'border-[#53B175] bg-white text-[#3f915d] shadow-xs'
                        : 'border-slate-200 bg-white/75 text-slate-700 hover:bg-white'
                    }`}
                  >
                    <span>Warehouse</span>
                    {activeWorkspace === 'warehouse' ? (
                      <Check className="h-4 w-4 text-[#53B175]" aria-hidden="true" />
                    ) : null}
                  </button>
                ) : null}
                {capabilities.canAccessDelivery ? (
                  <button
                    type="button"
                    onClick={() => handleQuickSwitch('delivery')}
                    className={`flex items-center justify-between rounded-2xl border px-3 py-2 text-xs font-bold ${
                      activeWorkspace === 'delivery'
                        ? 'border-[#53B175] bg-white text-[#3f915d] shadow-xs'
                        : 'border-slate-200 bg-white/75 text-slate-700 hover:bg-white'
                    }`}
                  >
                    <span>Delivery Fleet</span>
                    {activeWorkspace === 'delivery' ? (
                      <Check className="h-4 w-4 text-[#53B175]" aria-hidden="true" />
                    ) : null}
                  </button>
                ) : null}
                {capabilities.canAccessSupport ? (
                  <button
                    type="button"
                    onClick={() => handleQuickSwitch('support')}
                    className={`flex items-center justify-between rounded-2xl border px-3 py-2 text-xs font-bold ${
                      activeWorkspace === 'support'
                        ? 'border-[#53B175] bg-white text-[#3f915d] shadow-xs'
                        : 'border-slate-200 bg-white/75 text-slate-700 hover:bg-white'
                    }`}
                  >
                    <span>Support Desk</span>
                    {activeWorkspace === 'support' ? (
                      <Check className="h-4 w-4 text-[#53B175]" aria-hidden="true" />
                    ) : null}
                  </button>
                ) : null}
                {capabilities.canAccessFinance ? (
                  <button
                    type="button"
                    onClick={() => handleQuickSwitch('finance')}
                    className={`flex items-center justify-between rounded-2xl border px-3 py-2 text-xs font-bold ${
                      activeWorkspace === 'finance'
                        ? 'border-[#53B175] bg-white text-[#3f915d] shadow-xs'
                        : 'border-slate-200 bg-white/75 text-slate-700 hover:bg-white'
                    }`}
                  >
                    <span>Finance</span>
                    {activeWorkspace === 'finance' ? (
                      <Check className="h-4 w-4 text-[#53B175]" aria-hidden="true" />
                    ) : null}
                  </button>
                ) : null}
              </div>
            </section>
          ) : null}
        </>
      )}

      {/* Nectar UI Kit Divided Account Menu Rows */}
      <div className="divide-y divide-slate-100 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xs">
        <KitListRow
          icon={<Package className="h-5 w-5" aria-hidden="true" />}
          label="Orders"
          subtitle="Live order status, tracking & live chat"
          onClick={() => navigate('/orders')}
        />
        <KitListRow
          icon={<MapPin className="h-5 w-5" aria-hidden="true" />}
          label="Delivery Location"
          rightValue={
            <span className="rounded-full bg-[#53B175]/12 px-2.5 py-0.5 text-[11px] font-bold text-[#3f915d]">
              {activeTown ? activeTown.name : 'Select'}
            </span>
          }
          onClick={() => setSwitcherOpen(true)}
        />
        <KitListRow
          icon={<Store className="h-5 w-5" aria-hidden="true" />}
          label="Seller Studio"
          subtitle={capabilities.isSeller ? 'Orders, prices & settings' : 'Register your store'}
          onClick={() => navigate('/seller')}
        />
        {capabilities.isAdmin ? (
          <KitListRow
            icon={<ShieldCheck className="h-5 w-5" aria-hidden="true" />}
            label="Admin Workspace"
            subtitle="Roles, services, catalog, coupons & audit logs"
            onClick={() => navigate('/admin')}
          />
        ) : null}
        <KitListRow
          icon={<Bell className="h-5 w-5" aria-hidden="true" />}
          label="Notifications"
          subtitle="Order updates, offers & push alerts"
          onClick={() => navigate('/notifications')}
        />
        <KitListRow
          icon={<HelpCircle className="h-5 w-5" aria-hidden="true" />}
          label="Customer Support"
          subtitle="Raise a ticket or chat with support"
          onClick={() => navigate('/support')}
        />
        <KitListRow
          icon={<Bell className="h-5 w-5" aria-hidden="true" />}
          label="Saved Items"
          subtitle="Favourites & instant basket"
          onClick={() => navigate('/saved')}
        />
        <KitListRow
          icon={<LayoutGrid className="h-5 w-5 text-[#53B175]" aria-hidden="true" />}
          label="OoruLo UI Kit Gallery"
          subtitle="Browse all 18 mobile screens"
          rightValue={
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
              18 Screens
            </span>
          }
          onClick={() => navigate('/ui-kit')}
        />
        <KitListRow
          icon={<HelpCircle className="h-5 w-5" aria-hidden="true" />}
          label="Terms & Privacy"
          subtitle="Platform policies & data protection"
          onClick={() => navigate('/legal')}
        />
        <KitListRow
          icon={<HelpCircle className="h-5 w-5" aria-hidden="true" />}
          label="About OoruLo"
          subtitle="mee oori app • Your Ooru's Superfast Grocery Store"
          onClick={() => navigate('/welcome')}
        />
      </div>

      {user ? (
        <KitSecondaryButton
          type="button"
          onClick={() => void signOut()}
          className="w-full text-[#53B175]"
        >
          <LogOut className="h-4 w-4 text-[#53B175]" aria-hidden="true" />
          Log Out
        </KitSecondaryButton>
      ) : null}
    </div>
  );
}
