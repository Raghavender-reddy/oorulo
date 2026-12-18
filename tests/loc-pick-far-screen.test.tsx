import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocPickFarScreen } from '@/features/customer-flow/ui/LocPickFarScreen';

afterEach(cleanup);

describe('R_LocPickFar', () => {
  it('explains the radius and lets the customer move the pin', () => {
    const onMovePin = vi.fn();
    render(
      <MemoryRouter>
        <LocPickFarScreen radiusKm={5} townName="Makthal" onMovePin={onMovePin} onBack={() => undefined} />
      </MemoryRouter>,
    );
    expect(screen.getByText(/within 5 km of the Makthal hub/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('Move the pin'));
    expect(onMovePin).toHaveBeenCalledTimes(1);
  });
});
