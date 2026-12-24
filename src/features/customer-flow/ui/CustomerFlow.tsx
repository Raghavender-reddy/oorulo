import { useSearchParams } from 'react-router-dom';
import type { Town } from '@/entities/town';
import { CategoryScreen } from './CategoryScreen';
import { FoodMenuScreen, RestaurantsScreen } from './FoodScreens';
import { HomeScreen } from './HomeScreen';
import { PartnersScreen } from './PartnerScreens';
import { ProductScreen } from './ProductScreen';
import { SearchScreen } from './SearchScreen';

export type CustomerView =
  | 'home'
  | 'category'
  | 'search'
  | 'product'
  | 'food'
  | 'partners'
  | 'menu';

/**
 * Single customer storefront route (`/t/:townSlug`) that switches screens from
 * the `view` query parameter, keeping every screen deep-linkable and back-safe.
 */
export function CustomerFlow({ town }: { readonly town: Town }) {
  const [params] = useSearchParams();
  const view = (params.get('view') ?? 'home') as CustomerView;

  switch (view) {
    case 'category':
      return <CategoryScreen town={town} categoryId={params.get('cat') ?? 'all'} />;
    case 'search':
      return <SearchScreen town={town} />;
    case 'product':
      return <ProductScreen town={town} listingId={params.get('id') ?? ''} />;
    case 'food':
      return <RestaurantsScreen town={town} />;
    case 'partners':
      return <PartnersScreen town={town} service={params.get('service') ?? 'pharmacy'} />;
    case 'menu':
      return <FoodMenuScreen town={town} />;
    case 'home':
    default:
      return <HomeScreen town={town} />;
  }
}
