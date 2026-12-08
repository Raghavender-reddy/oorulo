import { useQuery } from '@tanstack/react-query';
import { AlertCircle, ArrowLeft, MapPinPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Town } from '@/entities/town';
import { useTownContext } from '@/features/town-discovery';
import { townRepository } from '@/shared/config/container';
import { NotFoundError } from '@/shared/lib/result';
import { DiscoveryFeed } from '@/widgets/DiscoveryFeed';

export interface TownHomePageProps {
  readonly townOverride?: Town;
}

export function TownHomePage({ townOverride }: TownHomePageProps = {}) {
  const { townSlug = '' } = useParams<{ townSlug: string }>();
  const { selectTown, distanceKm, setWaitlistOpen } = useTownContext();
  const [selectedCategory, setSelectedCategory] = useState<string>('All');

  const townQuery = useQuery({
    queryKey: ['towns', 'by-slug', townSlug],
    enabled: !townOverride && Boolean(townSlug),
    staleTime: 1000 * 60 * 5,
    queryFn: async () => {
      const result = await townRepository.getTownBySlug(townSlug);
      if (!result.ok) {
        throw result.error;
      }
      return result.value;
    },
  });

  const town = townOverride ?? townQuery.data ?? null;

  useEffect(() => {
    if (town) {
      selectTown(town, distanceKm);
      setSelectedCategory('All');
    }
  }, [town, selectTown, distanceKm]);

  if (!townOverride && townQuery.isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-56 animate-pulse rounded-3xl bg-emerald-600/25" />
        <div className="grid grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="aspect-square animate-pulse rounded-2xl bg-slate-200" />
          ))}
        </div>
      </div>
    );
  }

  if ((!townOverride && townQuery.error) || !town) {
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

  return (
    <DiscoveryFeed
      town={town}
      selectedCategory={selectedCategory}
      onSelectCategory={setSelectedCategory}
    />
  );
}
