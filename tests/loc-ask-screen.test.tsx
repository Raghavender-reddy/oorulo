import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocationCheckPage } from '@/features/customer-flow/ui/LocationCheckPage';
import { LocAskScreen } from '@/features/customer-flow/ui/LocAskScreen';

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

describe('R_LocAsk — Mana Oori location permission screen', () => {
  it('renders the exact prototype map, bottom sheet, copy and actions', () => {
    const onAllow = vi.fn();
    const onDeny = vi.fn();
    render(<LocAskScreen onAllow={onAllow} onDeny={onDeny} />);

    const map = screen.getByRole('img', { name: 'Illustrative map' });
    expect(map).toHaveAttribute('viewBox', '0 0 390 844');
    expect(map).toHaveAttribute('preserveAspectRatio', 'xMidYMid slice');
    expect(map).toHaveClass('absolute', 'inset-0', 'block', 'h-full', 'w-full');

    const dialog = screen.getByRole('dialog', { name: 'Allow location?' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveClass(
      'flex',
      'flex-col',
      'gap-3',
      'rounded-t-[28px]',
      'bg-white',
      'px-4',
      'py-5',
    );
    expect(dialog.parentElement).toHaveClass(
      'absolute',
      'inset-0',
      'flex',
      'flex-col',
      'justify-end',
      'bg-[rgba(10,25,17,0.55)]',
    );

    const heading = screen.getByRole('heading', {
      level: 1,
      name: 'Allow location?',
    });
    expect(heading).toHaveClass('text-[19px]', 'font-bold');
    expect(
      screen.getByText('We check if we deliver to you (within 5 km of our hub).'),
    ).toHaveClass('text-[13px]', 'text-muted');

    const allow = screen.getByRole('button', {
      name: 'Allow while using app',
    });
    expect(allow).toHaveClass(
      'h-[52px]',
      'rounded-2xl',
      'border-2',
      'border-brand',
      'bg-brand',
      'text-[15px]',
      'font-extrabold',
      'text-white',
    );

    const deny = screen.getByRole('button', { name: 'Don’t allow' });
    expect(deny).toHaveClass(
      'h-[52px]',
      'rounded-2xl',
      'border-2',
      'border-transparent',
      'bg-transparent',
      'text-[15px]',
      'font-extrabold',
      'text-brand',
    );

    fireEvent.click(allow);
    expect(onAllow).toHaveBeenCalledTimes(1);
    fireEvent.click(deny);
    expect(onDeny).toHaveBeenCalledTimes(1);
    expectEnglishOnly();
  });

  it('starts the GPS check when Allow while using app is pressed', () => {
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
      screen.getByRole('heading', { name: 'Finding your location…' }),
    ).toBeInTheDocument();
    expect(townState.resolveFromGps).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole('dialog', { name: 'Allow location?' }),
    ).not.toBeInTheDocument();

    act(() => {
      resolveGps(null);
    });
  });

  it('moves to the permission-off state when Don’t allow is pressed', () => {
    renderLocation();

    fireEvent.click(screen.getByRole('button', { name: 'Don’t allow' }));

    expect(
      screen.getByRole('heading', { name: 'Location permission is off' }),
    ).toBeInTheDocument();
    expect(townState.resolveFromGps).not.toHaveBeenCalled();
  });
});
