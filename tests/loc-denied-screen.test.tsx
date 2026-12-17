import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocationCheckPage } from '@/features/customer-flow/ui/LocationCheckPage';
import { LocDeniedScreen } from '@/features/customer-flow/ui/LocDeniedScreen';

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

describe('R_LocDenied — Mana Oori location permission denied screen', () => {
  it('renders the exact prototype layout, copy and actions', () => {
    const onOpenSettings = vi.fn();
    const onTryAgain = vi.fn();
    const { container } = render(
      <LocDeniedScreen
        onOpenSettings={onOpenSettings}
        onTryAgain={onTryAgain}
      />,
    );

    expect(container.firstChild).toHaveClass(
      'relative',
      'mx-auto',
      'flex',
      'min-h-dvh',
      'w-full',
      'max-w-[390px]',
      'flex-col',
      'overflow-hidden',
      'bg-bg',
      'font-medium',
      'text-ink',
    );

    const glyph = screen.getByText('!');
    expect(glyph).toHaveAttribute('aria-hidden', 'true');
    expect(glyph).toHaveClass(
      'flex',
      'h-[104px]',
      'w-[104px]',
      'items-center',
      'justify-center',
      'rounded-full',
      'bg-error',
      'text-[48px]',
      'font-extrabold',
      'text-white',
    );

    const heading = screen.getByRole('heading', {
      level: 1,
      name: 'Location permission is off',
    });
    expect(heading).toHaveClass(
      'm-0',
      'text-[22px]',
      'leading-[28px]',
      'font-extrabold',
    );
    expect(heading.parentElement).toHaveClass(
      'flex',
      'min-h-0',
      'flex-1',
      'flex-col',
      'items-center',
      'justify-center',
      'gap-3.5',
      'p-7',
      'text-center',
    );

    const copy = screen.getByText(
      'We cannot check the delivery area without it. Turn it on in phone Settings.',
    );
    expect(copy).toHaveClass('m-0', 'text-[14px]', 'leading-[20px]', 'text-muted');

    const openSettings = screen.getByRole('button', {
      name: 'Open settings',
    });
    expect(openSettings.parentElement).toHaveClass(
      'flex',
      'flex-none',
      'flex-col',
      'gap-2',
      'border-t',
      'border-line',
      'bg-white',
      'px-4',
      'pt-2.5',
      'pb-3.5',
    );
    expect(openSettings).toHaveClass(
      'flex',
      'h-[52px]',
      'w-full',
      'flex-none',
      'items-center',
      'justify-center',
      'rounded-2xl',
      'border-2',
      'border-brand',
      'bg-brand',
      'text-[15px]',
      'font-extrabold',
      'text-white',
    );

    const tryAgain = screen.getByRole('button', { name: 'Try again' });
    expect(tryAgain).toHaveClass(
      'flex',
      'h-[52px]',
      'w-full',
      'flex-none',
      'items-center',
      'justify-center',
      'rounded-2xl',
      'border-2',
      'border-transparent',
      'bg-transparent',
      'text-[15px]',
      'font-extrabold',
      'text-brand',
    );

    fireEvent.click(openSettings);
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    fireEvent.click(tryAgain);
    expect(onTryAgain).toHaveBeenCalledTimes(1);
    expectEnglishOnly();
  });

  it('returns to R_LocAsk on Open settings and retries GPS on Try again', async () => {
    let resolveRetry: (value: unknown) => void = () => undefined;
    townState.resolveFromGps.mockImplementation(
      () =>
        new Promise<unknown>((resolve) => {
          resolveRetry = resolve;
        }),
    );
    renderLocation();

    fireEvent.click(screen.getByRole('button', { name: 'Don’t allow' }));
    expect(
      screen.getByRole('heading', { level: 1, name: 'Location permission is off' }),
    ).toBeInTheDocument();
    expect(townState.resolveFromGps).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Open settings' }));
    expect(
      screen.getByRole('dialog', { name: 'Allow location?' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Location permission is off' }),
    ).not.toBeInTheDocument();
    expect(townState.resolveFromGps).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Don’t allow' }));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(townState.resolveFromGps).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Finding your location…' }),
    ).toBeInTheDocument();

    await act(async () => {
      resolveRetry(null);
    });
  });

  it('shows when the GPS permission check reports denied', async () => {
    townState.geoStatus = 'denied';
    townState.resolveFromGps.mockImplementation(
      () => new Promise<unknown>(() => undefined),
    );
    renderLocation();

    fireEvent.click(
      screen.getByRole('button', { name: 'Allow while using app' }),
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', {
          level: 1,
          name: 'Location permission is off',
        }),
      ).toBeInTheDocument();
    });
    expect(screen.getByText('!')).toBeInTheDocument();
    expect(townState.resolveFromGps).toHaveBeenCalledTimes(1);
  });
});
