import { useTownContext } from '@/features/town-discovery';
import { FoodMenuScreen } from '@/features/customer-flow/ui/FoodScreens';
import { PageLoader } from '@/shared/ui/Spinner';

/**
 * Food menu route. In the hub model every town has one Mana Oori-owned kitchen,
 * so the restaurant slug is resolved through the active town's hub.
 */
export function RestaurantMenuPage() {
  const { activeTown, launchedTowns, isLoadingTowns } = useTownContext();
  const town = activeTown ?? launchedTowns[0] ?? null;

  if (!town) {
    return (
      <div className="space-y-3 p-4">
        {isLoadingTowns ? (
          <PageLoader label="Loading kitchen…" />
        ) : (
          <div className="rounded-2xl border border-line bg-white p-6 text-center">
            <h1 className="text-base font-extrabold text-ink">Choose your town first</h1>
            <p className="mt-1 text-xs text-muted">
              Food is prepared by the Mana Oori kitchen in your town.
            </p>
          </div>
        )}
      </div>
    );
  }

  return <FoodMenuScreen town={town} />;
}
