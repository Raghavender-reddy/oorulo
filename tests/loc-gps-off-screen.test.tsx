import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocationCheckPage } from '@/features/customer-flow/ui/LocationCheckPage';
import { LocGpsOffScreen } from '@/features/customer-flow/ui/LocGpsOffScreen';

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

describe('R_GpsOff — Mana Oori GPS-off screen', () => {
  it('renders the exact prototype layout, copy and Retry action', () => {
    const onRetry = vi.fn();
    const { container } = render(<LocGpsOffScreen onRetry={onRetry} />);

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

    const glyph = screen.getByText('⌖');
    expect(glyph).toHaveAttribute('aria-hidden', 'true');
    expect(glyph).toHaveClass(
      'flex',
      'h-[104px]',
      'w-[104px]',
      'items-center',
      'justify-center',
      'rounded-full',
      'bg-warn-bg',
      'text-[48px]',
      'font-extrabold',
      'text-ink',
    );

    const heading = screen.getByRole('heading', {
      level: 1,
      name: 'GPS is turned off',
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
      'Switch on location on your phone, then retry.',
    );
    expect(copy).toHaveClass('m-0', 'text-[14px]', 'leading-[20px]', 'text-muted');

    const retry = screen.getByRole('button', { name: 'Retry' });
    expect(retry.parentElement).toHaveClass(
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
    expect(retry).toHaveClass(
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
    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Just browse the store' })).toBeInTheDocument();

    fireEvent.click(retry);
    expect(onRetry).toHaveBeenCalledTimes(1);
    expectEnglishOnly();
  });

  it('shows exact copy on GPS error and Retry restarts the location check', async () => {
    townState.geoStatus = 'error';
    townState.geoErrorMessage = 'Custom provider error';
    townState.resolveFromGps.mockImplementation(
      () => new Promise<unknown>(() => undefined),
    );
    renderLocation();

    fireEvent.click(
      screen.getByRole('button', { name: 'Allow while using app' }),
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'GPS is turned off' }),
      ).toBeInTheDocument();
    });
    expect(
      screen.getByText('Switch on location on your phone, then retry.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Custom provider error')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Just browse the store' }),
    ).toBeInTheDocument();
    expect(townState.resolveFromGps).toHaveBeenCalledTimes(1);

    townState.geoStatus = 'locating';
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(townState.resolveFromGps).toHaveBeenCalledTimes(2);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Finding your location…' }),
    ).toBeInTheDocument();
  });
});
