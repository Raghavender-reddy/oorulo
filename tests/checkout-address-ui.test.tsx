import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BuyerAddress } from '@/entities/order';
import { CheckoutAddressSection } from '@/features/checkout/ui/CheckoutAddressSection';

vi.mock('@/features/geo-map/ui/LocationPickerMap', () => ({
  LocationPickerMap: () => <div data-testid="map" />,
}));

afterEach(cleanup);

const saved: BuyerAddress = {
  id: '11111111-1111-4111-8111-111111111111',
  user_id: '22222222-2222-4222-8222-222222222222',
  label: 'Home',
  address_line: '4-12, Main Road',
  landmark: null,
  phone: '+919848011101',
  is_default: true,
  lat: null,
  lng: null,
};

const base = {
  onModeChange: vi.fn(),
  saved: [saved],
  selected: saved,
  onSelect: vi.fn(),
  onDelete: vi.fn(),
  form: { label: 'Home', house: '', street: '', landmark: '', name: '', phone: '' } as const,
  onFormChange: vi.fn(),
  forSomeoneElse: false,
  onForSomeoneElseChange: vi.fn(),
  errors: {},
  pin: null,
  pinCenter: { lat: 16.5, lng: 77.5 },
  pinStatus: 'idle' as const,
  onPinChange: vi.fn(),
  needsPin: false,
  upgradePin: null,
  onUpgradePinChange: vi.fn(),
};

describe('checkout address section', () => {
  it('shows the saved default address without a form', () => {
    render(<CheckoutAddressSection {...base} mode="summary" />);
    expect(screen.getByText(/4-12, Main Road/)).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('House / flat no')).not.toBeInTheDocument();
  });

  it('asks for a pin on an older address that has none', () => {
    render(<CheckoutAddressSection {...base} mode="summary" needsPin />);
    expect(screen.getByTestId('map')).toBeInTheDocument();
  });

  it('shows errors under each field', () => {
    render(
      <CheckoutAddressSection
        {...base}
        mode="form"
        errors={{ house: 'Enter the house or flat number.', phone: 'Enter a valid 10-digit number.' }}
      />,
    );
    expect(screen.getByText('Enter the house or flat number.')).toBeInTheDocument();
    expect(screen.getByText('Enter a valid 10-digit number.')).toBeInTheDocument();
  });

  it('lets the customer pick Home, Work or Other', () => {
    const onFormChange = vi.fn();
    render(<CheckoutAddressSection {...base} mode="form" onFormChange={onFormChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Work' }));
    expect(onFormChange).toHaveBeenCalledWith(expect.objectContaining({ label: 'Work' }));
  });

  it('explains when the pin is outside the delivery area', () => {
    render(<CheckoutAddressSection {...base} mode="form" pinStatus="far" hubName="Makthal" />);
    expect(screen.getByRole('alert')).toHaveTextContent('outside our delivery area');
  });
});
