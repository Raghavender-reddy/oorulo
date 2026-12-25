import {
  Bell,
  Check,
  Heart,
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
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { SignInMethodsCard, useAuth, WORKSPACE_ROUTES, type WorkspaceMode } from '@/features/auth';
import { useTownContext } from '@/features/town-discovery';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { FeedbackBanner } from '@/shared/ui/FeedbackBanner';
import { BTN_ACTION_GOLD, BTN_SUBMIT } from '@/shared/ui/buttonStyles';
import { PushAlertsCard } from './PushAlertsCard';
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
  const { activeTown } = useTownContext();
  const [editingProfile, setEditingProfile] = useState(false);
  const [language, setLanguage] = useState<'en' | 'te' | 'hi'>(() => {
    try {
      const saved = localStorage.getItem('oorulo_lang');
      return saved === 'te' || saved === 'hi' ? saved : 'en';
    } catch {
      return 'en';
    }
  });
  const [editName, setEditName] = useState(profile?.full_name ?? '');
  const [editPhone, setEditPhone] = useState(profile?.phone ?? '');
  const [profileMsg, setProfileMsg] = useState<string | null>(null);

  const [loyaltyPoints, setLoyaltyPoints] = useState<number | null>(null);
  const [pointsPer100, setPointsPer100] = useState<number | null>(null);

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
      const { data: rule } = await getSupabaseClient()
        .from('platform_settings')
        .select('value')
        .eq('key', 'loyalty_points_per_100_rupees')
        .maybeSingle();
      if (active) {
        const rate = Number(rule?.value);
        setPointsPer100(Number.isFinite(rate) && rate > 0 ? rate : null);
        setLoyaltyPoints(typeof data?.points === 'number' ? data.points : 0);
      }
    })();
    return () => {
      active = false;
    };
  }, [user]);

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
    <div className="space-y-4 pb-8 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] md:items-start md:gap-6 md:space-y-0">
      {/* Header / Identity */}
      <div className="space-y-4">
      {!user ? (
        <div className="rounded-3xl border border-line bg-white p-6 text-center shadow-2xs">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-cta/15 text-cta">
            <User className="h-7 w-7" aria-hidden="true" />
          </span>
          <h1 className="mt-3 text-lg font-extrabold text-ink">Sign in to Mana Oori</h1>
          <p className="mt-1 text-xs text-muted">
            Save delivery addresses, track orders live, and reorder your favourites.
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
          <div className="rounded-3xl border border-line bg-white p-4 shadow-2xs space-y-3">
            <div className="flex items-center gap-3.5">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-cta text-lg font-extrabold text-white">
                {(profile?.full_name ?? user.email ?? 'U').slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <h1 className="truncate text-base font-extrabold text-ink">
                  {profile?.full_name ?? 'Mana Oori Member'}
                </h1>
                <p className="truncate text-xs text-muted">
                  {user.email} {profile?.phone ? `• ${profile.phone}` : ''}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {capabilities.roles.map((r) => (
                    <span
                      key={r}
                      className="rounded-full bg-cta/12 px-2 py-0.5 text-[10px] font-bold text-brand"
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
                className="shrink-0 rounded-xl border border-line px-3 py-1.5 text-xs font-bold text-ink hover:bg-tint"
              >
                {editingProfile ? 'Cancel' : 'Edit'}
              </button>
            </div>

            <FeedbackBanner message={profileMsg} onDismiss={() => setProfileMsg(null)} />

            {editingProfile ? (
              <form onSubmit={(e) => void handleSaveProfile(e)} className="grid grid-cols-1 gap-2 border-t border-line pt-3 sm:grid-cols-3">
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="Full Name"
                  className="rounded-xl border border-line px-3 py-2 text-xs"
                />
                <input
                  type="tel"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  placeholder="Phone Number"
                  className="rounded-xl border border-line px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  className={`rounded-xl px-4 py-2 text-xs font-bold transition ${BTN_SUBMIT}`}
                >
                  Save Profile
                </button>
              </form>
            ) : null}
          </div>

          {/* Multi-role workspace & visible page chooser */}
          {capabilities.hasMultipleRoles ? (
            <section className="rounded-3xl border border-line bg-cta/8 p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-extrabold text-ink">
                    View &amp; Page Selector
                  </h2>
                  <p className="text-[11px] text-muted">
                    Choose active workspace or customize visible navigation tabs.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openWorkspaceModal}
                  className="shrink-0 rounded-full bg-cta px-3 py-1.5 text-xs font-bold text-white hover:bg-brand"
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
                      ? 'border-cta bg-white text-brand shadow-xs'
                      : 'border-line bg-white/75 text-ink hover:bg-white'
                  }`}
                >
                  <span>Customer Shop</span>
                  {activeWorkspace === 'buyer' ? (
                    <Check className="h-4 w-4 text-cta" aria-hidden="true" />
                  ) : null}
                </button>

                {capabilities.isAdmin ? (
                  <button
                    type="button"
                    onClick={() => handleQuickSwitch('admin')}
                    className={`flex items-center justify-between rounded-2xl border p-3 text-left text-xs font-bold transition ${
                      activeWorkspace === 'admin'
                        ? 'border-cta bg-white text-brand shadow-xs'
                        : 'border-line bg-white/75 text-ink hover:bg-white'
                    }`}
                  >
                    <span>Town Admin</span>
                    {activeWorkspace === 'admin' ? (
                      <Check className="h-4 w-4 text-cta" aria-hidden="true" />
                    ) : null}
                  </button>
                ) : null}

                {capabilities.isSeller ? (
                  <button
                    type="button"
                    onClick={() => handleQuickSwitch('seller')}
                    className={`flex items-center justify-between rounded-2xl border p-3 text-left text-xs font-bold transition ${
                      activeWorkspace === 'seller'
                        ? 'border-cta bg-white text-brand shadow-xs'
                        : 'border-line bg-white/75 text-ink hover:bg-white'
                    }`}
                  >
                    <span>Seller Studio</span>
                    {activeWorkspace === 'seller' ? (
                      <Check className="h-4 w-4 text-cta" aria-hidden="true" />
                    ) : null}
                  </button>
                ) : null}
                {capabilities.canAccessInventory ? (
                  <button
                    type="button"
                    onClick={() => handleQuickSwitch('inventory')}
                    className={`flex items-center justify-between rounded-2xl border px-3 py-2 text-xs font-bold ${
                      activeWorkspace === 'inventory'
                        ? 'border-cta bg-white text-brand shadow-xs'
                        : 'border-line bg-white/75 text-ink hover:bg-white'
                    }`}
                  >
                    <span>Inventory</span>
                    {activeWorkspace === 'inventory' ? (
                      <Check className="h-4 w-4 text-cta" aria-hidden="true" />
                    ) : null}
                  </button>
                ) : null}
                {capabilities.canAccessWarehouse ? (
                  <button
                    type="button"
                    onClick={() => handleQuickSwitch('warehouse')}
                    className={`flex items-center justify-between rounded-2xl border px-3 py-2 text-xs font-bold ${
                      activeWorkspace === 'warehouse'
                        ? 'border-cta bg-white text-brand shadow-xs'
                        : 'border-line bg-white/75 text-ink hover:bg-white'
                    }`}
                  >
                    <span>Warehouse</span>
                    {activeWorkspace === 'warehouse' ? (
                      <Check className="h-4 w-4 text-cta" aria-hidden="true" />
                    ) : null}
                  </button>
                ) : null}
                {capabilities.canAccessDelivery ? (
                  <button
                    type="button"
                    onClick={() => handleQuickSwitch('delivery')}
                    className={`flex items-center justify-between rounded-2xl border px-3 py-2 text-xs font-bold ${
                      activeWorkspace === 'delivery'
                        ? 'border-cta bg-white text-brand shadow-xs'
                        : 'border-line bg-white/75 text-ink hover:bg-white'
                    }`}
                  >
                    <span>Delivery Fleet</span>
                    {activeWorkspace === 'delivery' ? (
                      <Check className="h-4 w-4 text-cta" aria-hidden="true" />
                    ) : null}
                  </button>
                ) : null}
                {capabilities.canAccessSupport ? (
                  <button
                    type="button"
                    onClick={() => handleQuickSwitch('support')}
                    className={`flex items-center justify-between rounded-2xl border px-3 py-2 text-xs font-bold ${
                      activeWorkspace === 'support'
                        ? 'border-cta bg-white text-brand shadow-xs'
                        : 'border-line bg-white/75 text-ink hover:bg-white'
                    }`}
                  >
                    <span>Support Desk</span>
                    {activeWorkspace === 'support' ? (
                      <Check className="h-4 w-4 text-cta" aria-hidden="true" />
                    ) : null}
                  </button>
                ) : null}
                {capabilities.canAccessFinance ? (
                  <button
                    type="button"
                    onClick={() => handleQuickSwitch('finance')}
                    className={`flex items-center justify-between rounded-2xl border px-3 py-2 text-xs font-bold ${
                      activeWorkspace === 'finance'
                        ? 'border-cta bg-white text-brand shadow-xs'
                        : 'border-line bg-white/75 text-ink hover:bg-white'
                    }`}
                  >
                    <span>Finance</span>
                    {activeWorkspace === 'finance' ? (
                      <Check className="h-4 w-4 text-cta" aria-hidden="true" />
                    ) : null}
                  </button>
                ) : null}
              </div>
            </section>
          ) : null}

          <section className="rounded-3xl border border-line bg-cta/8 p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-ink">Mana Oori Rewards</h2>
                <p className="text-[11px] text-muted">
                  {pointsPer100
                    ? `${pointsPer100} point${pointsPer100 === 1 ? '' : 's'} per ₹100 delivered • 1 point = ₹1 off your next order`
                    : 'Earn points on every delivered order and use them at checkout.'}
                </p>
              </div>
              <span className="rounded-full bg-white px-3 py-1 text-sm font-extrabold text-brand">
                {loyaltyPoints ?? 0} pts
              </span>
            </div>
            <p className="mt-2 text-[10px] text-muted">
              Points are credited automatically when an order is delivered, and can be redeemed at
              checkout.
            </p>
          </section>

          <section className="flex items-center justify-between gap-2 rounded-3xl border border-line bg-white p-4 shadow-2xs">
            <div>
              <h2 className="text-sm font-extrabold text-ink">My addresses</h2>
              <p className="text-[11px] text-muted">Add, change default or remove delivery addresses.</p>
            </div>
            <button
              type="button"
              onClick={() => navigate(`/t/${activeTown?.slug ?? 'makthal'}/addresses`)}
              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold transition ${BTN_ACTION_GOLD}`}
            >
              Manage
            </button>
          </section>

          <PushAlertsCard />

          <SignInMethodsCard user={user} />
        </>
      )}
      </div>

      {/* Account menu rows */}
      <div className="space-y-4">
      <div className="divide-y divide-line overflow-hidden rounded-3xl border border-line bg-white shadow-2xs">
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
            <span className="rounded-full bg-cta/12 px-2.5 py-0.5 text-[11px] font-bold text-brand">
              {activeTown ? activeTown.name : 'Select'}
            </span>
          }
          onClick={() =>
            navigate(activeTown ? `/t/${activeTown.slug}/addresses` : '/location')
          }
        />
        <div className="flex items-center justify-between border-b border-line bg-white px-4 py-3">
          <div>
            <p className="text-xs font-extrabold text-ink">App Language</p>
            <p className="text-[11px] text-muted">Choose your preferred display language</p>
          </div>
          <select
            aria-label="App Language"
            value={language}
            onChange={(e) => {
              const next = e.target.value as 'en' | 'te' | 'hi';
              setLanguage(next);
              try {
                localStorage.setItem('oorulo_lang', next);
              } catch {
                // ignore storage errors
              }
              setProfileMsg(
                next === 'te'
                  ? 'Language preference saved (Telugu).'
                  : next === 'hi'
                    ? 'Language preference saved (Hindi).'
                    : 'Language preference saved (English).',
              );
            }}
            className="rounded-xl border border-line bg-tint px-2.5 py-1.5 text-xs font-bold text-ink"
          >
            <option value="en">English</option>
            <option value="te">Telugu</option>
            <option value="hi">Hindi</option>
          </select>
        </div>
        <KitListRow
          icon={<Store className="h-5 w-5" aria-hidden="true" />}
          label="My restaurant"
          subtitle={capabilities.isSeller ? 'Orders, menu & settings' : 'Register your restaurant'}
          onClick={() => navigate('/restaurant')}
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
          icon={<Heart className="h-5 w-5" aria-hidden="true" />}
          label="Saved Items"
          subtitle="Favourites & instant basket"
          onClick={() => navigate('/saved')}
        />
        {import.meta.env.DEV ? (
        <KitListRow
          icon={<LayoutGrid className="h-5 w-5 text-cta" aria-hidden="true" />}
          label="UI Kit Gallery"
          subtitle="Live shared components & states"
          rightValue={
            <span className="rounded-full bg-tint px-2 py-0.5 text-[10px] font-bold text-ink">
              Live
            </span>
          }
          onClick={() => navigate('/ui-kit')}
        />
        ) : null}
        <KitListRow
          icon={<HelpCircle className="h-5 w-5" aria-hidden="true" />}
          label="Terms & Privacy"
          subtitle="Platform policies & data protection"
          onClick={() => navigate('/legal')}
        />
        <KitListRow
          icon={<HelpCircle className="h-5 w-5" aria-hidden="true" />}
          label="About Mana Oori"
          subtitle="Local groceries & restaurant food"
          onClick={() => navigate('/welcome')}
        />
      </div>

      {user ? (
        <KitSecondaryButton
          type="button"
          onClick={() => void signOut()}
          className="w-full text-cta"
        >
          <LogOut className="h-4 w-4 text-cta" aria-hidden="true" />
          Log Out
        </KitSecondaryButton>
      ) : null}
      </div>
    </div>
  );
}
