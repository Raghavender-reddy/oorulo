import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocationCheckPage } from '@/features/customer-flow/ui/LocationCheckPage';
import { LocOutScreen } from '@/features/customer-flow/ui/LocOutScreen';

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

describe('R_LocOut — Mana Oori outside delivery area screen', () => {
  it('renders the exact prototype illustration, panel, copy and actions', () => {
    const onCheckAgain = vi.fn();
    const onNotify = vi.fn();
    const { container } = render(
      <LocOutScreen
        townName="Makthal"
        onCheckAgain={onCheckAgain}
        onNotify={onNotify}
      />,
    );

    const illustration = container.querySelector('svg[width="240"][height="160"]');
    expect(illustration).toBeInTheDocument();
    expect(illustration).toHaveAttribute('viewBox', '0 0 240 160');
    expect(illustration).toHaveAttribute('aria-hidden', 'true');

    const heading = screen.getByRole('heading', {
      level: 1,
      name: 'We are not in your area yet',
    });
    expect(heading).toHaveClass('m-0', 'text-[24px]', 'font-extrabold');
    expect(heading.parentElement).toHaveClass(
      'flex',
      'flex-1',
      'flex-col',
      'items-center',
      'justify-center',
      'gap-4',
      'p-6',
      'text-center',
    );

    const copy = screen.getByText(
      'We deliver only within 5 km of the Makthal hub.',
    );
    expect(copy).toHaveClass('m-0', 'text-[14px]', 'text-muted');

    const checkAgain = screen.getByRole('button', {
      name: 'Check my location again',
    });
    const panel = checkAgain.parentElement;
    expect(panel).toHaveClass(
      'flex',
      'flex-none',
      'flex-col',
      'gap-2',
      'bg-white',
      'px-4',
      'pt-2.5',
      'pb-3.5',
      'shadow-[0_-6px_18px_rgba(6,40,43,0.07)]',
    );
    expect(checkAgain).toHaveClass(
      'h-[54px]',
      'w-full',
      'flex-none',
      'rounded-[18px]',
      'bg-brand',
      'text-[15px]',
      'font-extrabold',
      'text-white',
    );

    const notify = screen.getByRole('button', {
      name: 'Tell me when you arrive',
    });
    expect(notify).toHaveClass(
      'h-10',
      'w-full',
      'text-[13px]',
      'font-extrabold',
      'text-brand',
    );
    expect(screen.queryByText(/Preview/i)).not.toBeInTheDocument();

    fireEvent.click(checkAgain);
    expect(onCheckAgain).toHaveBeenCalledTimes(1);
    fireEvent.click(notify);
    expect(onNotify).toHaveBeenCalledTimes(1);
    expectEnglishOnly();
  });

  it('falls back to a generic hub label when no town name is available', () => {
    render(
      <LocOutScreen
        onCheckAgain={vi.fn()}
        onNotify={vi.fn()}
      />,
    );

    expect(
      screen.getByText('We deliver only within 5 km of the town hub.'),
    ).toBeInTheDocument();
  });

  it('shows after an unmatched GPS check and handles retry and arrival notice', async () => {
    let resolveSecond: (value: unknown) => void = () => undefined;
    townState.resolveFromGps
      .mockResolvedValueOnce({ matched: false })
      .mockImplementationOnce(
        () =>
          new Promise<unknown>((resolve) => {
            resolveSecond = resolve;
          }),
      );
    renderLocation();

    fireEvent.click(
      screen.getByRole('button', { name: 'Allow while using app' }),
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', {
          level: 1,
          name: 'We are not in your area yet',
        }),
      ).toBeInTheDocument();
    });
    expect(
      screen.getByText('We deliver only within 5 km of the Makthal hub.'),
    ).toBeInTheDocument();
    expect(townState.resolveFromGps).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Tell me when you arrive' }));
    expect(townState.setWaitlistOpen).toHaveBeenCalledWith(true);

    fireEvent.click(
      screen.getByRole('button', { name: 'Check my location again' }),
    );
    expect(townState.resolveFromGps).toHaveBeenCalledTimes(2);
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Finding your location…',
      }),
    ).toBeInTheDocument();

    await act(async () => {
      resolveSecond(null);
    });
  });
});
