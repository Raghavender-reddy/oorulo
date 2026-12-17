import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OfflineGate } from '@/features/offline/ui/OfflineGate';
import { OfflineScreen } from '@/features/offline/ui/OfflineScreen';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function expectEnglishOnly() {
  const text = document.body.textContent ?? '';
  expect(text).not.toMatch(/[\u0C00-\u0C7F]/);
  expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
  expect(text).not.toMatch(/oorulo/i);
}

describe('R_Offline — Mana Oori no internet screen', () => {
  it('renders the exact prototype layout, copy and retry action', () => {
    const onRetry = vi.fn(() => false);
    render(<OfflineScreen onRetry={onRetry} />);

    const heading = screen.getByRole('heading', {
      level: 1,
      name: 'No internet connection',
    });
    expect(heading).toHaveClass('text-[22px]', 'leading-7', 'font-extrabold');
    expect(heading.parentElement).toHaveClass(
      'flex-1',
      'flex-col',
      'items-center',
      'justify-center',
      'gap-3.5',
      'p-7',
      'text-center',
    );

    const message = screen.getByText(
      'Check mobile data or Wi-Fi. Your cart is saved on this phone.',
    );
    expect(message).toHaveClass('text-sm', 'leading-5', 'text-muted');

    const mark = screen.getByText('⌁');
    expect(mark).toHaveAttribute('aria-hidden', 'true');
    expect(mark).toHaveClass(
      'h-[104px]',
      'w-[104px]',
      'rounded-full',
      'bg-disabled',
      'text-[48px]',
      'font-extrabold',
      'text-ink',
    );

    const retry = screen.getByRole('button', { name: 'Retry' });
    expect(retry.parentElement).toHaveClass(
      'flex-none',
      'gap-2',
      'border-t',
      'border-line',
      'bg-white',
      'px-4',
      'pt-2.5',
      'pb-3.5',
    );
    expect(retry).toHaveClass(
      'h-[52px]',
      'rounded-2xl',
      'border-2',
      'border-brand',
      'bg-brand',
      'text-[15px]',
      'font-extrabold',
      'text-white',
    );

    fireEvent.click(retry);
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Still offline. Check your connection and try again.',
    );
    expectEnglishOnly();
  });

  it('replaces any screen while offline, retries, and restores the app when back online', () => {
    let online = false;
    vi.spyOn(window.navigator, 'onLine', 'get').mockImplementation(() => online);

    render(
      <OfflineGate>
        <p>Current app screen</p>
      </OfflineGate>,
    );

    expect(
      screen.getByRole('heading', { name: 'No internet connection' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Current app screen')).not.toBeInTheDocument();

    const retry = screen.getByRole('button', { name: 'Retry' });
    fireEvent.click(retry);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Still offline. Check your connection and try again.',
    );
    expect(screen.queryByText('Current app screen')).not.toBeInTheDocument();

    online = true;
    fireEvent.click(retry);
    expect(screen.getByText('Current app screen')).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'No internet connection' }),
    ).not.toBeInTheDocument();

    online = false;
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(
      screen.getByRole('heading', { name: 'No internet connection' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Current app screen')).not.toBeInTheDocument();

    online = true;
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(screen.getByText('Current app screen')).toBeInTheDocument();
  });

  it('never renders a blank screen when the app starts offline', () => {
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);

    render(
      <OfflineGate>
        <main>App content</main>
      </OfflineGate>,
    );

    expect(
      screen.getByRole('heading', { name: 'No internet connection' }),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible();
  });
});
