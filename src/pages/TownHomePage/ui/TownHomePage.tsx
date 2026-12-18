import { useQuery } from '@tanstack/react-query';
import { AlertCircle, ArrowLeft, MapPinPlus } from 'lucide-react';
import { useEffect } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import type { Town } from '@/entities/town';
import { CustomerFlow } from '@/features/customer-flow/ui/CustomerFlow';
import { useTownContext } from '@/features/town-discovery';
import { townRepository } from '@/shared/config/container';
import { NotFoundError } from '@/shared/lib/result';
import { StorefrontSkeleton } from '@/shared/ui/Skeleton';

export interface TownHomePageProps {
  readonly townOverride?: Town;
}

export function TownHomePage({ townOverride }: TownHomePageProps = {}) {
  const { townSlug = '' } = useParams<{ townSlug: string }>();
  const { selectTown, distanceKm, setWaitlistOpen, areaChecked, supabaseConfigured } =
    useTownContext();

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
    }
  }, [town, selectTown, distanceKm]);

  // Nobody sees the store before the delivery-area check (GPS or a chosen place).
  // Strict `=== false`: a context that does not report the flag never redirects.
  if (supabaseConfigured && areaChecked === false) {
    return <Navigate to="/location" replace />;
  }

  if (!townOverride && townQuery.isLoading) {
    return <StorefrontSkeleton label="Loading town…" />;
  }

  if ((!townOverride && townQuery.error) || !town) {
    const isNotFound = townQuery.error instanceof NotFoundError;
    return (
      <div className="rounded-2xl border border-line bg-white p-6 text-center">
        <AlertCircle className="mx-auto h-10 w-10 text-brand" aria-hidden="true" />
        <h1 className="mt-3 text-xl font-extrabold text-ink">
          {isNotFound ? `We are not in ${townSlug || 'your area'} yet` : 'Could not load town details'}
        </h1>
        <p className="mt-2 text-sm text-muted">
          {townQuery.error instanceof Error
            ? townQuery.error.message
            : 'We deliver only within 5 km of our town hub. Tell us where you are.'}
        </p>
        <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
          <Link
            to="/"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-sm font-extrabold text-white"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to home
          </Link>
          <button
            type="button"
            onClick={() => setWaitlistOpen(true)}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-extrabold text-ink"
          >
            <MapPinPlus className="h-4 w-4 text-brand" aria-hidden="true" />
            Tell me when you arrive
          </button>
        </div>
      </div>
    );
  }

  return <CustomerFlow town={town} />;
}
