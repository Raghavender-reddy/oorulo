import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocationCheckPage } from '@/features/customer-flow/ui/LocationCheckPage';
import { LocFindScreen } from '@/features/customer-flow/ui/LocFindScreen';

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

describe('R_LocFind — Mana Oori finding-location screen', () => {
  it('renders the exact prototype layout, spinner and copy', () => {
    render(<LocFindScreen />);

    const content = screen.getByRole('status');
    expect(content).toHaveClass(
      'flex-1',
      'flex-col',
      'items-center',
      'justify-center',
      'gap-4',
      'p-6',
      'text-center',
    );

    const spinner = screen.getByRole('img', { name: 'Loading' });
    expect(spinner).toHaveClass(
      'inline-block',
      'h-16',
      'w-16',
      'animate-spin',
      'rounded-full',
      'border-4',
      'border-[#D5EAE8]',
      'border-t-[#006D6F]',
    );

    const heading = screen.getByRole('heading', {
      level: 1,
      name: 'Finding your location…',
    });
    expect(heading).toHaveClass('text-[20px]', 'font-bold');

    const copy = screen.getByText('This takes a few seconds.');
    expect(copy).toHaveClass('text-[13px]', 'text-muted');
    expect(screen.queryByText(/Demo/i)).not.toBeInTheDocument();
    expectEnglishOnly();
  });

  it('shows while GPS is pending and advances to the delivery-area result', async () => {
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

    expect(
      screen.getByRole('heading', { level: 1, name: 'Finding your location…' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Loading' })).toHaveClass(
      'h-16',
      'w-16',
    );
    expect(townState.resolveFromGps).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveGps({ matched: true, town: { name: 'Makthal', slug: 'makthal' } });
    });

    await waitFor(() => {
      expect(
        screen.getByRole('heading', {
          name: 'You are in our delivery area',
        }),
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole('heading', { name: 'Finding your location…' }),
    ).not.toBeInTheDocument();
  });
});
