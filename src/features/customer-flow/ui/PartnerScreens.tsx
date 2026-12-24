import { Store } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { Town } from '@/entities/town';
import { ProductRowSkeleton } from '@/shared/ui/Skeleton';
import { PARTNER_LABEL, useFoodCatalog, type PartnerService } from '../model/useFoodCatalog';
import { CartSummaryBar, CustomerScreen, EmptyState, ScreenHeader, StoreHeader } from './kit';

const SERVICES: readonly PartnerService[] = ['food', 'pharmacy', 'electronics', 'home_services'];

/** Partner shops of one service (pharmacy, electronics, home services) in the town. */
export function PartnersScreen({ town, service }: { readonly town: Town; readonly service: string }) {
  const navigate = useNavigate();
  const catalog = useFoodCatalog(town);
  const key = (SERVICES.includes(service as PartnerService) ? service : 'pharmacy') as PartnerService;
  const shops = catalog.partners.filter((entry) => entry.service === key);

  return (
    <CustomerScreen>
      <StoreHeader
        town={town}
        hoursLabel={shops.some((entry) => entry.open) ? 'Open' : 'Closed'}
        searchPlaceholder={`Search ${PARTNER_LABEL[key].toLowerCase()}`}
        onSearch={() => navigate(`/t/${town.slug}?view=search`)}
      />
      <ScreenHeader title={PARTNER_LABEL[key]} subtitle="Shops in your town" onBack={() => navigate(`/t/${town.slug}`)} />

      <div className="space-y-3 px-4 py-3 md:px-0">
        {catalog.isLoading ? (
          <ProductRowSkeleton label="Loading shops..." />
        ) : shops.length > 0 ? (
          <div className="space-y-3 md:grid md:grid-cols-2 md:gap-4 md:space-y-0 lg:grid-cols-3">
            {shops.map((entry) => (
              <button
                key={entry.shop.id}
                type="button"
                onClick={() => navigate(`/restaurant/${entry.shop.slug}`)}
                className={`flex w-full items-center gap-3 rounded-[22px] border border-line bg-white p-3 text-left transition hover:shadow-md md:p-4 ${
                  entry.open ? '' : 'opacity-75'
                }`}
              >
                {entry.shop.cover_image_url ? (
                  <img
                    src={entry.shop.cover_image_url}
                    alt=""
                    loading="lazy"
                    className="h-16 w-16 shrink-0 rounded-2xl border border-line object-cover"
                  />
                ) : (
                  <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-tint">
                    <Store className="h-7 w-7 text-brand" aria-hidden="true" />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-extrabold text-ink">{entry.shop.name}</span>
                  <span className="mt-0.5 block truncate text-[11px] font-semibold text-muted">
                    {entry.shop.address_line ?? PARTNER_LABEL[key]}
                    {entry.dishes.length > 0 ? ` · ${entry.dishes.length} items` : ''}
                  </span>
                  <span
                    className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                      entry.open ? 'bg-tint text-brand' : 'bg-warn-bg text-warn-ink'
                    }`}
                  >
                    {entry.open ? 'Accepting orders' : (entry.closedNote ?? 'Closed')}
                  </span>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <EmptyState
            title={`${PARTNER_LABEL[key]} coming soon`}
            body="We are adding shops in your town. Please check back soon."
          />
        )}
      </div>

      <CartSummaryBar />
    </CustomerScreen>
  );
}
