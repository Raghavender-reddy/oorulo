import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  BadgeCheck,
  Compass,
  MapPin,
  MapPinPlus,
  Truck,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTownContext } from '@/features/town-discovery';
import { townRepository } from '@/shared/config/container';
import {
  formatBpsToPercent,
  formatMetersToKm,
  formatPaiseToInr,
} from '@/shared/lib/format';
import { NotFoundError } from '@/shared/lib/result';
import { DiscoveryFeed } from '@/widgets/DiscoveryFeed';

export function TownHomePage() {
  const { townSlug = '' } = useParams<{ townSlug: string }>();
  const { selectTown, distanceKm, setWaitlistOpen, setSwitcherOpen } = useTownContext();
  const [selectedCategory, setSelectedCategory] = useState<string>('All');

  const townQuery = useQuery({
    queryKey: ['towns', 'by-slug', townSlug],
    enabled: Boolean(townSlug),
    staleTime: 1000 * 60 * 5,
    queryFn: async () => {
      const result = await townRepository.getTownBySlug(townSlug);
      if (!result.ok) {
        throw result.error;
      }
      return result.value;
    },
  });

  const town = townQuery.data ?? null;

  const flagsQuery = useQuery({
    queryKey: ['towns', 'feature-flags', town?.id],
    enabled: town !== null,
    staleTime: 1000 * 60 * 5,
    queryFn: async () => {
      if (!town) {
        return [];
      }
      const result = await townRepository.getTownFeatureFlags(town.id);
      if (!result.ok) {
        throw result.error;
      }
      return result.value;
    },
  });

  useEffect(() => {
    if (town) {
      selectTown(town, distanceKm);
      setSelectedCategory('All');
    }
  }, [town, selectTown, distanceKm]);

  if (townQuery.isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-44 animate-pulse rounded-2xl border border-slate-200 bg-white" />
        <div className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-white" />
      </div>
    );
  }

  if (townQuery.error || !town) {
    const isNotFound = townQuery.error instanceof NotFoundError;
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs">
        <AlertCircle className="mx-auto h-10 w-10 text-emerald-600" aria-hidden="true" />
        <h1 className="mt-3 text-xl font-bold text-slate-900">
          {isNotFound ? `Town "${townSlug}" isn't live yet` : 'Could not load town details'}
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          {townQuery.error instanceof Error
            ? townQuery.error.message
            : 'Please pick one of our launched towns or request launch for your area.'}
        </p>
        <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
          <Link
            to="/"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Browse Launched Towns
          </Link>
          <button
            type="button"
            onClick={() => setWaitlistOpen(true)}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 hover:bg-slate-50"
          >
            <MapPinPlus className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            Join Waitlist
          </button>
        </div>
      </div>
    );
  }

  const activeFlags = (flagsQuery.data ?? []).filter((flag) => flag.enabled);

  return (
    <div className="space-y-5 pb-8">
      {/* Emerald Grocery Hero & Town Delivery Banner */}
      <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-700 via-emerald-600 to-teal-700 p-5 text-white shadow-md sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-white backdrop-blur-xs">
              <MapPin className="h-3.5 w-3.5 text-emerald-100" aria-hidden="true" />
              {town.name}, {town.state}
              {distanceKm !== null ? ` • ${distanceKm} km` : ''}
            </div>
            <h1 className="mt-3 text-xl font-extrabold tracking-tight sm:text-2xl">
              Find your daily groceries &amp; town services
            </h1>
            <p className="mt-1 text-xs text-emerald-100 sm:text-sm">
              Fresh essentials from verified neighbourhood stores within{' '}
              {formatMetersToKm(town.service_radius_meters)}.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setSwitcherOpen(true)}
            className="rounded-xl border border-white/25 bg-white/15 px-3.5 py-2 text-xs font-semibold text-white backdrop-blur-xs transition hover:bg-white/25"
          >
            Switch Town
          </button>
        </div>

        <div className="no-scrollbar mt-4 flex gap-2 overflow-x-auto pb-0.5">
          <div className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-[11px] font-semibold text-white">
            <Truck className="h-3.5 w-3.5 text-emerald-100" aria-hidden="true" />
            {town.default_delivery_fee_paise === 0
              ? 'Free Delivery'
              : `Delivery ${formatPaiseToInr(town.default_delivery_fee_paise)}`}
            {town.free_delivery_above_paise > 0
              ? ` (Free ≥ ${formatPaiseToInr(town.free_delivery_above_paise)})`
              : ''}
          </div>

          <div className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-[11px] font-semibold text-white">
            <Compass className="h-3.5 w-3.5 text-emerald-100" aria-hidden="true" />
            Radius {formatMetersToKm(town.default_search_radius_meters)}
          </div>

          <div className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-[11px] font-semibold text-white">
            <BadgeCheck className="h-3.5 w-3.5 text-emerald-100" aria-hidden="true" />
            {town.commission_bps === 0
              ? 'Direct Store Prices'
              : `${formatBpsToPercent(town.commission_bps)} partner fee`}
          </div>
        </div>

        {activeFlags.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {activeFlags.map((flag) => (
              <span
                key={`${flag.key}-${flag.town_id ?? 'global'}`}
                className="rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-medium text-emerald-50"
              >
                {flag.key.replace(/_/g, ' ')}
              </span>
            ))}
          </div>
        ) : null}
      </section>

      {/* Live Multi-Town Catalogue, Search & 10 km Geo Feed */}
      <DiscoveryFeed
        town={town}
        selectedCategory={selectedCategory}
        onSelectCategory={setSelectedCategory}
      />
    </div>
  );
}
