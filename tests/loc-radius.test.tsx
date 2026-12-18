import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { LocOkScreen } from '@/features/customer-flow/ui/LocOkScreen';
import { LocOutScreen } from '@/features/customer-flow/ui/LocOutScreen';

afterEach(cleanup);

describe('delivery radius copy comes from the server value', () => {
  it('shows the radius passed in on the inside screen', () => {
    render(<LocOkScreen townName="Makthal" radiusKm={3} onStartShopping={() => undefined} />);
    expect(screen.getByText('Checked with GPS. We deliver within 3 km of our hub.')).toBeInTheDocument();
  });

  it('falls back to 5 km when no radius is known yet', () => {
    render(<LocOkScreen townName="Makthal" onStartShopping={() => undefined} />);
    expect(screen.getByText('Checked with GPS. We deliver within 5 km of our hub.')).toBeInTheDocument();
  });

  it('shows the radius passed in on the outside screen', () => {
    render(
      <LocOutScreen townName="Makthal" radiusKm={2.5} onCheckAgain={() => undefined} onNotify={() => undefined} />,
    );
    expect(screen.getByText('We deliver only within 2.5 km of the Makthal hub.')).toBeInTheDocument();
  });
});

describe('ordering for someone else', () => {
  it('offers the map option on the outside screen only when a handler is given', async () => {
    const { fireEvent } = await import('@testing-library/react');
    const onPick = () => undefined;
    const { rerender } = render(
      <LocOutScreen townName="Makthal" onCheckAgain={() => undefined} onNotify={() => undefined} />,
    );
    expect(screen.queryByText('Deliver to a place in Makthal')).not.toBeInTheDocument();

    rerender(
      <LocOutScreen
        townName="Makthal"
        onCheckAgain={() => undefined}
        onNotify={() => undefined}
        onPickPlace={onPick}
      />,
    );
    fireEvent.click(screen.getByText('Deliver to a place in Makthal'));
    expect(screen.getByText('Check my location again')).toBeInTheDocument();
  });
});
