import { useNavigate } from 'react-router-dom';
import type { Town } from '@/entities/town';
import { CheckoutModal } from '@/features/checkout';
import { CustomerScreen } from './kit';

/**
 * Checkout host. The delivery address is chosen or added inside the checkout sheet
 * (saved addresses first, one form for a new one), so there is no separate address form.
 */
export function AddressScreen({ town }: { readonly town: Town }) {
  const navigate = useNavigate();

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
