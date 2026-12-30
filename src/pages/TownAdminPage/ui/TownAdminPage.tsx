import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, BadgeCheck, ShieldAlert, Sparkles, Store } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '@/features/auth';
import { useTownContext } from '@/features/town-discovery';
import { analyticsTracker, shopRepository } from '@/shared/config/container';
import { formatPaiseToInr } from '@/shared/lib/format';
import { useOperatingStorefronts } from '@/shared/lib/storefronts';
import { FeedbackBanner } from '@/shared/ui/FeedbackBanner';
import { toggleStatusButtonClass } from '@/shared/ui/buttonStyles';
import { CardListSkeleton, StatCardsSkeleton } from '@/shared/ui/Skeleton';

export function TownAdminPage() {
  const { user, capabilities, openAuthModal } = useAuth();
  const { activeTown } = useTownContext();
  const { storefronts, currentStorefront } = useOperatingStorefronts();
  const queryClient = useQueryClient();

  const [selectedTownId, setSelectedTownId] = useState('');
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const townId = selectedTownId || currentStorefront?.id || activeTown?.id || '';

  const summaryQuery = useQuery({
    queryKey: ['admin', 'summary', townId, user?.id],
    enabled: user !== null && capabilities.isAdmin && Boolean(townId),
    queryFn: async () => {
      const res = await analyticsTracker.getTownSummary(townId);
      if (!res.ok) {
        throw res.error;
      }
      return res.value;
    },
  });

  const shopsQuery = useQuery({
    queryKey: ['admin', 'shops', townId, user?.id],
    enabled: user !== null && capabilities.isAdmin && Boolean(townId),
    queryFn: async () => {
      const res = await shopRepository.listTownShopsForAdmin(townId);
      if (!res.ok) {
        throw res.error;
      }
      return res.value;
    },
  });

  if (!user || !capabilities.isAdmin) {
    return (
      <div className="rounded-2xl border border-line bg-white p-8 text-center shadow-xs">
        <ShieldAlert className="mx-auto h-10 w-10 text-brand" />
        <h1 className="mt-3 text-lg font-bold text-ink">Town Admin Console</h1>
        <p className="mt-1 text-xs text-muted">
          {user
            ? 'Your account does not have Town Manager or Super Admin access.'
            : 'Sign in with a Town Manager or Super Admin account to moderate shops and view analytics.'}
        </p>
        {!user ? (
          <button
            type="button"
            onClick={() => openAuthModal('signin')}
            className="mt-4 rounded-xl bg-cta px-5 py-2.5 text-sm font-semibold text-white"
          >
            Sign In
          </button>
        ) : null}
      </div>
    );
  }

  const handleModerate = async (
    shopId: string,
    patch: { readonly isVerified?: boolean; readonly isFeatured?: boolean },
  ) => {
    setActionMsg(null);
    const res = await shopRepository.adminModerateShop(shopId, patch);
    if (!res.ok) {
      setActionMsg(res.error.message);
      return;
    }
    setActionMsg(`Updated ${res.value.name}.`);
    void queryClient.invalidateQueries({ queryKey: ['admin', 'shops', townId, user.id] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'summary', townId, user.id] });
  };

  const summary = summaryQuery.data;
  const shops = shopsQuery.data ?? [];

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-ink">Town Admin &amp; Analytics</h1>
          <p className="text-xs text-muted">
            Verify local shops, promote featured partners, and monitor town GMV
          </p>
        </div>

        <select
          value={townId}
          onChange={(e) => setSelectedTownId(e.target.value)}
          className="rounded-xl border border-line bg-white px-3 py-2 text-xs font-semibold text-ink"
        >
          {storefronts.map((sf) => (
            <option key={sf.id} value={sf.id} disabled={!sf.isOperating}>
              {sf.isOperating
                ? `${sf.name}, ${sf.state}`
                : `${sf.name}, ${sf.state} (Not operating)`}
            </option>
          ))}
        </select>
      </div>

      <FeedbackBanner message={actionMsg} sticky onDismiss={() => setActionMsg(null)} />

      {summaryQuery.isLoading ? (
        <StatCardsSkeleton label="Loading town analytics…" />      ) : summaryQuery.error ? (
        <div className="rounded-2xl border border-warn-ink/25 bg-warn-bg p-5 text-xs text-warn-ink">
          <p className="font-bold">Admin access required</p>
          <p className="mt-1">
            {summaryQuery.error instanceof Error
              ? summaryQuery.error.message
              : 'Your profile must be assigned in town_admins or have role SUPER_ADMIN.'}
          </p>
        </div>
      ) : summary ? (
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-line bg-white p-4">
            <p className="text-[11px] font-medium text-muted">Total Shops</p>
            <p className="mt-1 text-xl font-extrabold text-ink">{summary.total_shops}</p>
            <p className="text-[11px] text-brand">{summary.verified_shops} verified</p>
          </div>
          <div className="rounded-2xl border border-line bg-white p-4">
            <p className="text-[11px] font-medium text-muted">Orders</p>
            <p className="mt-1 text-xl font-extrabold text-ink">{summary.total_orders}</p>
            <p className="text-[11px] text-brand">{summary.delivered_orders} delivered</p>
          </div>
          <div className="rounded-2xl border border-line bg-white p-4">
            <p className="text-[11px] font-medium text-muted">Town GMV</p>
            <p className="mt-1 text-xl font-extrabold text-brand">
              {formatPaiseToInr(summary.gmv_paise)}
            </p>
            <p className="text-[11px] text-muted">{summary.total_listings} listings</p>
          </div>
          <div className="rounded-2xl border border-line bg-white p-4">
            <p className="flex items-center gap-1 text-[11px] font-medium text-muted">
              <BarChart3 className="h-3.5 w-3.5 text-brand" />
              7d Events
            </p>
            <p className="mt-1 text-xl font-extrabold text-ink">{summary.events_7d}</p>
            <p className="text-[11px] text-muted">{summary.waitlist_count} waitlist leads</p>
          </div>
        </section>
      ) : null}

      <section className="space-y-3">
        <h2 className="flex items-center gap-2 text-sm font-bold text-ink">
          <Store className="h-4 w-4 text-brand" />
          Town Shops &amp; Service Providers ({shops.length})
        </h2>

        <div className="space-y-2.5 md:grid md:grid-cols-2 md:gap-3 md:space-y-0">
          {shopsQuery.isLoading ? (
            <div className="md:col-span-2">
              <CardListSkeleton label="Loading shops…" count={3} rows={2} />
            </div>
          ) : null}
          {shops.map((shop) => (
            <div
              key={shop.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-white p-4"
            >
              <div>
                <p className="text-sm font-bold text-ink">{shop.name}</p>
                <p className="text-xs text-muted">
                  {shop.shop_kind} • {shop.category} • {shop.address_line}
                </p>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void handleModerate(shop.id, { isVerified: !shop.is_verified })
                  }
                  className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs transition ${toggleStatusButtonClass(
                    shop.is_verified,
                  )}`}
                >
                  <BadgeCheck className="h-3.5 w-3.5" />
                  {shop.is_verified ? 'Verified' : 'Verify'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleModerate(shop.id, { isFeatured: !shop.is_featured })
                  }
                  className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                    shop.is_featured
                      ? 'border border-gold bg-gold text-ink font-extrabold'
                      : 'border border-line bg-white text-ink hover:bg-tint'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {shop.is_featured ? 'Featured' : 'Feature'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
