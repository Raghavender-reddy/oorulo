import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocationCheckPage } from '@/features/customer-flow/ui/LocationCheckPage';
import { LocOkScreen } from '@/features/customer-flow/ui/LocOkScreen';

const townState = vi.hoisted(() => ({
  resolveFromGps: vi.fn<() => Promise<unknown>>(),
  geoStatus: 'idle',
  geoErrorMessage: null as string | null,
  activeTown: null as { name: string; slug: string } | null,
  launchedTowns: [] as Array<{ name: string; slug: string }>,
  setWaitlistOpen: vi.fn(),
  supabaseConfigured: true,
}));

vi.mock('@/features/town-discovery', () => ({
  useTownContext: () => townState,
}));

function renderLocation() {
  return render(
    <MemoryRouter initialEntries={['/location']}>
      <Routes>
        <Route path="/location" element={<LocationCheckPage />} />
        <Route path="/t/:townSlug" element={<p>Town home</p>} />
        <Route path="/home" element={<p>Home</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

function expectEnglishOnly() {
  const text = document.body.textContent ?? '';
  expect(text).not.toMatch(/[\u0C00-\u0C7F]/);
  expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
  expect(text).not.toMatch(/oorulo/i);
}

beforeEach(() => {
  townState.resolveFromGps.mockReset();
  townState.geoStatus = 'idle';
  townState.geoErrorMessage = null;
  townState.activeTown = { name: 'Makthal', slug: 'makthal' };
  townState.launchedTowns = [{ name: 'Makthal', slug: 'makthal' }];
  townState.setWaitlistOpen.mockReset();
  townState.supabaseConfigured = true;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('R_LocOk — Mana Oori inside delivery area screen', () => {
  it('renders the exact prototype map, bottom panel, copy and Start shopping action', () => {
    const onStartShopping = vi.fn();
    render(<LocOkScreen townName="Makthal" onStartShopping={onStartShopping} />);

    const map = screen.getByRole('img', { name: 'Illustrative map of Makthal' });
    expect(map).toHaveAttribute('viewBox', '0 0 390 520');
    expect(map).toHaveAttribute('preserveAspectRatio', 'xMidYMid slice');
    expect(map).toHaveClass('block', 'h-full', 'w-full');
    expect(screen.getByText('Hub')).toBeInTheDocument();

    const heading = screen.getByRole('heading', {
      level: 1,
      name: 'You are in our delivery area',
    });
    expect(heading).toHaveClass('mt-1.5', 'mb-0', 'text-[21px]', 'font-extrabold');

    const panel = heading.parentElement;
    expect(panel).toHaveClass(
      'flex-none',
      'gap-2',
      'bg-white',
      'px-4',
      'pt-2.5',
      'pb-3.5',
      'shadow-[0_-6px_18px_rgba(6,40,43,0.07)]',
    );

    const copy = screen.getByText(
      'Checked with GPS. We deliver within 5 km of our hub.',
    );
    expect(copy).toHaveClass('text-[13px]', 'text-muted');

    const start = screen.getByRole('button', { name: 'Start shopping' });
    expect(start).toHaveClass(
      'h-[54px]',
      'w-full',
      'flex-none',
      'rounded-[18px]',
      'bg-brand',
      'text-[15px]',
      'font-extrabold',
      'text-white',
    );
    expect(screen.queryByText(/Preview/i)).not.toBeInTheDocument();

    fireEvent.click(start);
    expect(onStartShopping).toHaveBeenCalledTimes(1);
    expectEnglishOnly();
  });

  it('falls back to a generic map label when no town name is available', () => {
    render(<LocOkScreen onStartShopping={vi.fn()} />);

    expect(
      screen.getByRole('img', { name: 'Illustrative map of your town' }),
    ).toBeInTheDocument();
  });

  it('shows after a matched GPS check and Start shopping opens the town store', async () => {
    let resolveGps: (value: unknown) => void = () => undefined;
    townState.resolveFromGps.mockImplementation(
      () =>
        new Promise<unknown>((resolve) => {
          resolveGps = resolve;
        }),
    );
    renderLocation();

    fireEvent.click(
      screen.getByRole('button', { name: 'Allow while using app' }),
    );

    await act(async () => {
      resolveGps({ matched: true, town: { name: 'Makthal', slug: 'makthal' } });
    });

    await waitFor(() => {
      expect(
        screen.getByRole('heading', {
          level: 1,
          name: 'You are in our delivery area',
        }),
      ).toBeInTheDocument();
    });
    expect(
      screen.getByRole('img', { name: 'Illustrative map of Makthal' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Start shopping' }));
    expect(screen.getByText('Town home')).toBeInTheDocument();
  });
});
