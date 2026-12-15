import { useQuery } from '@tanstack/react-query';
import { AlertCircle, ArrowLeft, MapPinPlus } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Town } from '@/entities/town';
import { CustomerFlow } from '@/features/customer-flow/ui/CustomerFlow';
import { useTownContext } from '@/features/town-discovery';
import { townRepository } from '@/shared/config/container';
import { NotFoundError } from '@/shared/lib/result';

export interface TownHomePageProps {
  readonly townOverride?: Town;
}

export function TownHomePage({ townOverride }: TownHomePageProps = {}) {
  const { townSlug = '' } = useParams<{ townSlug: string }>();
  const { selectTown, distanceKm, setWaitlistOpen } = useTownContext();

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

  if (!townOverride && townQuery.isLoading) {
    return (
      <div className="min-h-[calc(100dvh-5rem)] bg-bg pb-24">
        <div className="h-[104px] animate-pulse rounded-b-[26px] bg-brand" />
        <div className="mx-auto max-w-[430px] space-y-4 px-4 pt-4">
          <div className="h-11 animate-pulse rounded-[14px] bg-gold/60" />
          <div className="grid grid-cols-2 gap-2.5">
            <div className="h-[104px] animate-pulse rounded-[22px] bg-[#DDF3CF]" />
            <div className="h-[104px] animate-pulse rounded-[22px] bg-[#EADFF7]" />
          </div>
          <div className="h-[134px] animate-pulse rounded-[24px] bg-white" />
          <div className="grid grid-cols-4 gap-2.5">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="aspect-square animate-pulse rounded-2xl bg-white" />
            ))}
          </div>
        </div>
      </div>
    );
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
