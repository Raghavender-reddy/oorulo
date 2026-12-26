import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocNotifyScreen } from '@/features/customer-flow/ui/LocNotifyScreen';
import { WaitlistModal } from '@/features/town-discovery/ui/WaitlistModal';

const waitlistState = vi.hoisted(() => ({
  isWaitlistOpen: true,
  setWaitlistOpen: vi.fn<(open: boolean) => void>(),
  userCoords: null as { lat: number; lng: number } | null,
}));

const townRepository = vi.hoisted(() => ({
  submitWaitlist: vi.fn(),
}));

vi.mock('@/features/town-discovery/model/TownProvider', () => ({
  useTownContext: () => waitlistState,
}));

vi.mock('@/shared/config/container', () => ({
  townRepository,
}));

function expectEnglishOnly() {
  const text = document.body.textContent ?? '';
  expect(text).not.toMatch(/[\u0C00-\u0C7F]/);
  expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
  expect(text).not.toMatch(/oorulo/i);
}

beforeEach(() => {
  waitlistState.isWaitlistOpen = true;
  waitlistState.setWaitlistOpen.mockReset();
  waitlistState.setWaitlistOpen.mockImplementation((open) => {
    waitlistState.isWaitlistOpen = open;
  });
  waitlistState.userCoords = null;
  townRepository.submitWaitlist.mockReset();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('R_LocNotify — Mana Oori area request saved screen', () => {
  it('renders the exact prototype layout, copy and Done action', () => {
    const onDone = vi.fn();
    const { container } = render(<LocNotifyScreen onDone={onDone} />);

    expect(container.firstChild).toHaveClass(
      'mx-auto',
      'flex',
      'min-h-dvh',
      'w-full',
      'max-w-[560px]',
      'flex-col',
      'overflow-hidden',
      'bg-bg',
      'font-medium',
      'text-ink',
    );

    const glyph = screen.getByText('✓');
    expect(glyph).toHaveAttribute('aria-hidden', 'true');
    expect(glyph).toHaveClass(
      'flex',
      'h-[104px]',
      'w-[104px]',
      'items-center',
      'justify-center',
      'rounded-full',
      'bg-brand',
      'text-[48px]',
      'font-extrabold',
      'text-white',
    );

    const heading = screen.getByRole('heading', { level: 1, name: 'Saved' });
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
      'We will tell you when delivery reaches your area.',
    );
    expect(copy).toHaveClass('m-0', 'text-[14px]', 'leading-[20px]', 'text-muted');

    const done = screen.getByRole('button', { name: 'Done' });
    expect(done.parentElement).toHaveClass(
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
    expect(done).toHaveClass(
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

    fireEvent.click(done);
    expect(onDone).toHaveBeenCalledTimes(1);
    expectEnglishOnly();
  });

  it('replaces the waitlist form with R_LocNotify after a successful request and closes on Done', async () => {
    townRepository.submitWaitlist.mockResolvedValue({
      ok: true,
      value: {
        id: '00000000-0000-4000-8000-000000000001',
        requested_town_name: 'Satara',
        state: null,
        contact_handle: 'you@example.com',
        interest_type: 'BUYER',
        created_at: '2026-12-18T00:00:00.000Z',
      },
    });

    render(<WaitlistModal />);
    expect(
      screen.getByRole('dialog', { name: 'Request Town Launch' }),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Town / City Name *'), {
      target: { value: 'Satara' },
    });
    fireEvent.change(screen.getByLabelText('WhatsApp Number or Email *'), {
      target: { value: 'you@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Town Request' }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Saved' }),
      ).toBeInTheDocument();
    });
    expect(townRepository.submitWaitlist).toHaveBeenCalledTimes(1);
    expect(townRepository.submitWaitlist).toHaveBeenCalledWith(
      expect.objectContaining({
        requestedTownName: 'Satara',
        contactHandle: 'you@example.com',
        interestType: 'BUYER',
      }),
    );
    expect(
      screen.queryByRole('dialog', { name: 'Request Town Launch' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("You're on the list!")).not.toBeInTheDocument();
    expect(
      screen.getByText('We will tell you when delivery reaches your area.'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(waitlistState.setWaitlistOpen).toHaveBeenCalledWith(false);
    await waitFor(() => {
      expect(
        screen.queryByRole('heading', { level: 1, name: 'Saved' }),
      ).not.toBeInTheDocument();
    });
  });
});
