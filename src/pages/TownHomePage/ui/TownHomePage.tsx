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
    <div className="space-y-6 pb-8">
      {/* Town Delivery & Rules Banner */}
      <section className="rounded-2xl bg-slate-900 p-5 text-white shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-2.5 py-1 text-xs font-semibold text-emerald-300">
              <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Launched Town
            </div>
            <h1 className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">
              {town.name}, {town.state}
            </h1>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-300 sm:text-sm">
              <MapPin className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              Service radius {formatMetersToKm(town.service_radius_meters)}
              {distanceKm !== null ? ` • ${distanceKm} km from your GPS` : ''}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setSwitcherOpen(true)}
            className="rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-700"
          >
            Switch Town
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <div className="rounded-xl bg-slate-800/80 p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
              <Truck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              Standard Delivery
            </div>
            <p className="mt-0.5 text-sm font-bold text-white">
              {town.default_delivery_fee_paise === 0
                ? 'Free Delivery'
                : formatPaiseToInr(town.default_delivery_fee_paise)}
              {town.free_delivery_above_paise > 0
                ? ` (Free ≥ ${formatPaiseToInr(town.free_delivery_above_paise)})`
                : ''}
            </p>
          </div>

          <div className="rounded-xl bg-slate-800/80 p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
              <Compass className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              Default Search Radius
            </div>
            <p className="mt-0.5 text-sm font-bold text-white">
              {formatMetersToKm(town.default_search_radius_meters)}
            </p>
          </div>

          <div className="rounded-xl bg-slate-800/80 p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
              <BadgeCheck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              Platform Fee
            </div>
            <p className="mt-0.5 text-sm font-bold text-white">
              {town.commission_bps === 0
                ? '0% Zero Commission'
                : `${formatBpsToPercent(town.commission_bps)} partner fee`}
            </p>
          </div>
        </div>

        {activeFlags.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {activeFlags.map((flag) => (
              <span
                key={`${flag.key}-${flag.town_id ?? 'global'}`}
                className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-medium text-emerald-200"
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
