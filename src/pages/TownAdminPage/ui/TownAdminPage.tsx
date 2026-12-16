import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, BadgeCheck, ShieldAlert, Sparkles, Store } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '@/features/auth';
import { useTownContext } from '@/features/town-discovery';
import { analyticsTracker, shopRepository } from '@/shared/config/container';
import { formatPaiseToInr } from '@/shared/lib/format';
import { PageLoader, SectionLoader } from '@/shared/ui/Spinner';

export function TownAdminPage() {
  const { user, openAuthModal } = useAuth();
  const { launchedTowns, activeTown } = useTownContext();
  const queryClient = useQueryClient();

  const [selectedTownId, setSelectedTownId] = useState(
    activeTown?.id ?? launchedTowns[0]?.id ?? '',
  );
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const townId = selectedTownId || activeTown?.id || launchedTowns[0]?.id || '';

  const summaryQuery = useQuery({
    queryKey: ['admin', 'summary', townId, user?.id],
    enabled: user !== null && Boolean(townId),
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
    enabled: user !== null && Boolean(townId),
    queryFn: async () => {
      const res = await shopRepository.listTownShopsForAdmin(townId);
      if (!res.ok) {
        throw res.error;
      }
      return res.value;
    },
  });

  if (!user) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs">
        <ShieldAlert className="mx-auto h-10 w-10 text-emerald-600" />
        <h1 className="mt-3 text-lg font-bold text-slate-900">Town Admin Console</h1>
        <p className="mt-1 text-xs text-slate-600">
          Sign in with a Town Manager or Super Admin account to moderate shops and view analytics.
        </p>
        <button
          type="button"
          onClick={() => openAuthModal('signin')}
          className="mt-4 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white"
        >
          Sign In
        </button>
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
          <h1 className="text-xl font-extrabold text-slate-900">Town Admin &amp; Analytics</h1>
          <p className="text-xs text-slate-500">
            Verify local shops, promote featured partners, and monitor town GMV
          </p>
        </div>

        <select
          value={townId}
          onChange={(e) => setSelectedTownId(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
        >
          {launchedTowns.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}, {t.state}
            </option>
          ))}
        </select>
      </div>

      {actionMsg ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          {actionMsg}
        </div>
      ) : null}

      {summaryQuery.isLoading ? (
        <div className="rounded-2xl border border-slate-200 bg-white">
          <PageLoader label="Loading town analytics…" />
        </div>
      ) : summaryQuery.error ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-xs text-amber-900">
          <p className="font-bold">Admin access required</p>
          <p className="mt-1">
            {summaryQuery.error instanceof Error
              ? summaryQuery.error.message
              : 'Your profile must be assigned in town_admins or have role SUPER_ADMIN.'}
          </p>
        </div>
      ) : summary ? (
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-[11px] font-medium text-slate-500">Total Shops</p>
            <p className="mt-1 text-xl font-extrabold text-slate-900">{summary.total_shops}</p>
            <p className="text-[11px] text-emerald-700">{summary.verified_shops} verified</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-[11px] font-medium text-slate-500">Orders</p>
            <p className="mt-1 text-xl font-extrabold text-slate-900">{summary.total_orders}</p>
            <p className="text-[11px] text-emerald-700">{summary.delivered_orders} delivered</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-[11px] font-medium text-slate-500">Town GMV</p>
            <p className="mt-1 text-xl font-extrabold text-emerald-700">
              {formatPaiseToInr(summary.gmv_paise)}
            </p>
            <p className="text-[11px] text-slate-500">{summary.total_listings} listings</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
              <BarChart3 className="h-3.5 w-3.5 text-emerald-600" />
              7d Events
            </p>
            <p className="mt-1 text-xl font-extrabold text-slate-900">{summary.events_7d}</p>
            <p className="text-[11px] text-slate-500">{summary.waitlist_count} waitlist leads</p>
          </div>
        </section>
      ) : null}

      <section className="space-y-3">
        <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Store className="h-4 w-4 text-emerald-600" />
          Town Shops &amp; Service Providers ({shops.length})
        </h2>

        <div className="space-y-2.5">
          {shopsQuery.isLoading ? (
            <SectionLoader label="Loading shops…" />
          ) : null}
          {shops.map((shop) => (
            <div
              key={shop.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4"
            >
              <div>
                <p className="text-sm font-bold text-slate-900">{shop.name}</p>
                <p className="text-xs text-slate-500">
                  {shop.shop_kind} • {shop.category} • {shop.address_line}
                </p>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void handleModerate(shop.id, { isVerified: !shop.is_verified })
                  }
                  className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold ${
                    shop.is_verified
                      ? 'bg-emerald-600 text-white'
                      : 'border border-slate-300 text-slate-800'
                  }`}
                >
                  <BadgeCheck className="h-3.5 w-3.5" />
                  {shop.is_verified ? 'Verified' : 'Verify'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleModerate(shop.id, { isFeatured: !shop.is_featured })
                  }
                  className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold ${
                    shop.is_featured
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-300 text-slate-800'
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
