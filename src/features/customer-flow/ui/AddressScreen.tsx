import { useNavigate } from 'react-router-dom';
import type { Town } from '@/entities/town';
import { useCartStore } from '@/features/cart';
import { CheckoutModal } from '@/features/checkout';
import { CustomerScreen, EmptyState, PrimaryButton, ScreenHeader } from './kit';

/**
 * Checkout host. The delivery address is chosen or added inside the checkout sheet
 * (saved addresses first, one form for a new one), so there is no separate address form.
 */
export function AddressScreen({ town }: { readonly town: Town }) {
  const navigate = useNavigate();
  const items = useCartStore((state) => state.items);

  if (items.length === 0) {
    return (
      <CustomerScreen>
        <ScreenHeader title="Checkout" subtitle="Your cart is empty" />
        <div className="px-4 py-8 md:mx-auto md:max-w-lg md:py-16">
          <EmptyState
            title="Your cart is empty"
            body="Add groceries or food before choosing a delivery address."
            action={
              <PrimaryButton onClick={() => navigate(`/t/${town.slug}`)}>
                Start shopping
              </PrimaryButton>
            }
          />
        </div>
      </CustomerScreen>
    );
  }

  return (
    <CustomerScreen>
      <CheckoutModal
        isOpen
        onClose={() => navigate(`/t/${town.slug}/cart`, { replace: true })}
        onOrderPlaced={() => navigate('/orders', { replace: true })}
      />
    </CustomerScreen>
  );
}
