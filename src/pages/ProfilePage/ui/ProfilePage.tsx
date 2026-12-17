import {
  Bell,
  Check,
  HelpCircle,
  LayoutGrid,
  LogIn,
  LogOut,
  MapPin,
  Package,
  Plus,
  ShieldCheck,
  Store,
  Trash2,
  User,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth, WORKSPACE_ROUTES, type WorkspaceMode } from '@/features/auth';
import { useTownContext } from '@/features/town-discovery';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { LoadingRegion, Skeleton } from '@/shared/ui/Skeleton';
import { KitListRow, KitPrimaryButton, KitSecondaryButton } from '@/shared/ui/uiKit';

interface SavedAddress {
  readonly id: string;
  readonly label: string;
  readonly address_line: string;
  readonly landmark: string | null;
  readonly phone: string;
  readonly lat: number | null;
  readonly lng: number | null;
  readonly is_default: boolean;
  readonly is_deliverable?: boolean;
}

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

  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [addressesLoading, setAddressesLoading] = useState(false);
  const [addressMsg, setAddressMsg] = useState<string | null>(null);
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [addrLabel, setAddrLabel] = useState('Home');
  const [addrLine, setAddrLine] = useState('');
  const [addrLandmark, setAddrLandmark] = useState('');
  const [addrPhone, setAddrPhone] = useState('');
  const [addrDefault, setAddrDefault] = useState(false);
  const [loyaltyPoints, setLoyaltyPoints] = useState<number | null>(null);

  useEffect(() => {
    if (!user) {
      setLoyaltyPoints(null);
      return;
    }
    let active = true;
    void (async () => {
      const { data } = await getSupabaseClient()
        .from('loyalty_accounts')
        .select('points')
        .eq('user_id', user.id)
        .maybeSingle();
      if (active) {
        setLoyaltyPoints(typeof data?.points === 'number' ? data.points : 0);
      }
    })();
    return () => {
      active = false;
    };
  }, [user]);

  const loadAddresses = useCallback(async () => {
    if (!user) {
      setAddresses([]);
      setAddressesLoading(false);
      return;
    }
    setAddressesLoading(true);
    const { data, error } = await getSupabaseClient()
      .from('buyer_addresses')
      .select('id, label, address_line, landmark, phone, lat, lng, is_default, is_deliverable')
      .eq('user_id', user.id)
      .order('is_default', { ascending: false })
      .order('created_at', { ascending: false });
    setAddressesLoading(false);
    if (error) {
      setAddressMsg(error.message);
      return;
    }
    setAddresses((data ?? []) as SavedAddress[]);
  }, [user]);

  useEffect(() => {
    void loadAddresses();
  }, [loadAddresses]);

  const handleSaveAddress = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || addrLine.trim().length < 8 || addrPhone.trim().length < 8) {
      setAddressMsg('Enter a full address and a 10-digit phone number.');
      return;
    }
    const { error } = await getSupabaseClient().rpc('save_buyer_address', {
      p_id: null,
      p_label: addrLabel.trim() || 'Home',
      p_address_line: addrLine.trim(),
      p_landmark: addrLandmark.trim() || null,
      p_phone: addrPhone.trim(),
      p_lat: null,
      p_lng: null,
      p_is_default: addrDefault,
      p_town_id: activeTown?.id ?? null,
    });
    if (error) {
      setAddressMsg(error.message);
      return;
    }
    setAddrLine('');
    setAddrLandmark('');
    setAddrDefault(false);
    setShowAddressForm(false);
    setAddressMsg('Address saved.');
    void loadAddresses();
  };

  const handleDeleteAddress = async (id: string) => {
    const { error } = await getSupabaseClient().rpc('delete_buyer_address', { p_id: id });
    if (error) {
      setAddressMsg(error.message);
      return;
    }
    setAddressMsg('Address removed.');
    void loadAddresses();
  };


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
    navigate(WORKSPACE_ROUTES[mode] ?? '/');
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

          <section className="rounded-3xl border border-emerald-200 bg-[#53B175]/8 p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-[#181725]">OoruLo Rewards</h2>
                <p className="text-[11px] text-[#7C7C7C]">
                  1 point per ₹100 delivered • 1 point = ₹1 off your next order
                </p>
              </div>
              <span className="rounded-full bg-white px-3 py-1 text-sm font-extrabold text-[#3f915d]">
                {loyaltyPoints ?? 0} pts
              </span>
            </div>
            <p className="mt-2 text-[10px] text-slate-600">
              Points are credited automatically when an order is delivered, and can be redeemed at
              checkout.
            </p>
          </section>

          <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-[#181725]">Saved Address Book</h2>
                <p className="text-[11px] text-[#7C7C7C]">
                  Keep up to 5 addresses for faster checkout.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddressForm((v) => !v)}
                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#53B175] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#429a63]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add
              </button>
            </div>

            {addressMsg ? (
              <p className="rounded-xl bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-700">
                {addressMsg}
              </p>
            ) : null}

            {showAddressForm ? (
              <form onSubmit={(e) => void handleSaveAddress(e)} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  value={addrLabel}
                  onChange={(e) => setAddrLabel(e.target.value)}
                  placeholder="Label (Home / Shop)"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
                <input
                  type="tel"
                  value={addrPhone}
                  onChange={(e) => setAddrPhone(e.target.value)}
                  placeholder="Phone number"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
                <input
                  value={addrLine}
                  onChange={(e) => setAddrLine(e.target.value)}
                  placeholder="House / street / area (min 8 chars)"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-xs sm:col-span-2"
                />
                <input
                  value={addrLandmark}
                  onChange={(e) => setAddrLandmark(e.target.value)}
                  placeholder="Landmark (optional)"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-xs sm:col-span-2"
                />
                <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={addrDefault}
                    onChange={(e) => setAddrDefault(e.target.checked)}
                  />
                  Make this my default address
                </label>
                <button
                  type="submit"
                  className="rounded-xl bg-[#53B175] px-4 py-2 text-xs font-bold text-white hover:bg-[#429a63]"
                >
                  Save Address
                </button>
              </form>
            ) : null}

            <div className="space-y-2">
              {addressesLoading ? (
                <LoadingRegion label="Loading saved addresses…" className="space-y-2">
                  {Array.from({ length: 2 }, (_, index) => (
                    <div
                      key={index}
                      className="rounded-2xl border border-slate-100 bg-slate-50 p-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-2">
                          <Skeleton className="h-3 w-1/3 rounded-full" />
                          <Skeleton className="h-2.5 w-4/5 rounded-full" />
                          <Skeleton className="h-2.5 w-1/2 rounded-full" />
                        </div>
                        <Skeleton className="h-7 w-16 shrink-0 rounded-lg" />
                      </div>
                    </div>
                  ))}
                </LoadingRegion>
              ) : addresses.length === 0 ? (
                <p className="rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
                  No saved addresses yet. Add one to check out in a single tap.
                </p>
              ) : (
                addresses.map((addr) => (
                  <div
                    key={addr.id}
                    className="flex items-start justify-between gap-2 rounded-2xl border border-slate-100 bg-slate-50 p-3"
                  >
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                        {addr.label}
                        {addr.is_default ? (
                          <span className="rounded-full bg-[#53B175]/15 px-1.5 py-0.5 text-[9px] font-bold text-[#3f915d]">
                            DEFAULT
                          </span>
                        ) : null}
                        {addr.lat !== null && addr.lng !== null ? (
                          <span className="text-[9px] font-semibold text-slate-500">📍 pinned</span>
                        ) : null}
                        {addr.is_deliverable === false ? (
                          <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                            OUT OF AREA
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-600">
                        {addr.address_line}
                        {addr.landmark ? `, ${addr.landmark}` : ''}
                      </p>
                      <p className="text-[10px] text-slate-500">{addr.phone}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteAddress(addr.id)}
                      aria-label={`Delete ${addr.label} address`}
                      className="shrink-0 rounded-lg border border-red-200 bg-red-50 p-1.5 text-red-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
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
