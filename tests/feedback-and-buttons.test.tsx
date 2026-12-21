import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FeedbackBanner, inferFeedbackTone } from '@/shared/ui/FeedbackBanner';
import { Toaster } from '@/shared/ui/Toaster';
import { toast, useToastStore } from '@/shared/ui/toastStore';
import {
  BTN_ACTION_GOLD,
  BTN_DANGER,
  BTN_SUBMIT,
  toggleStatusButtonClass,
} from '@/shared/ui/buttonStyles';

afterEach(() => {
  useToastStore.getState().clearToasts();
  vi.useRealTimers();
  cleanup();
});

describe('Floating Toaster, FeedbackBanner & semantic button role colors', () => {
  it('classifies error messages as red alerts with role="alert" and renders in floating viewport', () => {
    expect(inferFeedbackTone('Product cannot go live: Selling Price cannot exceed MRP.')).toBe(
      'error',
    );
    expect(inferFeedbackTone('You do not have permission to change categories.')).toBe('error');
    expect(inferFeedbackTone('Could not create product')).toBe('error');
    expect(inferFeedbackTone('10 Passed, 0 Failed')).toBe('success');
    expect(inferFeedbackTone('10 Passed, 1 Failed')).toBe('error');
    expect(
      inferFeedbackTone(
        'Moved listing to OoruLo Makthal, but Stock is 0 — add stock in Inventory so customers can see it.',
      ),
    ).toBe('warning');

    render(<FeedbackBanner message="Permission denied by policy" onDismiss={vi.fn()} />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveClass('bg-error-bg', 'text-error');
    expect(alert.parentElement).toHaveClass('fixed', 'top-4', 'right-4', 'z-50');
  });

  it('routes FeedbackBanner messages to the global <Toaster /> stack and auto-dismisses', () => {
    vi.useFakeTimers();
    const dismissSpy = vi.fn();

    render(
      <>
        <Toaster />
        <FeedbackBanner message="Category added." onDismiss={dismissSpy} />
      </>,
    );

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Category added.');
    expect(status).toHaveClass('bg-success-bg', 'text-success');
    expect(dismissSpy).toHaveBeenCalledTimes(1);

    act(() => {
      toast.error('Selling Price cannot exceed MRP.');
    });

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Selling Price cannot exceed MRP.');
    expect(alert).toHaveClass('bg-error-bg', 'text-error');

    // Success toast auto-dismisses after 4500ms while error remains until 9000ms
    act(() => {
      vi.advanceTimersByTime(4600);
    });
    expect(screen.queryByText('Category added.')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Dismiss message/i }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('uses distinct colors for warnings vs success messages', () => {
    const { rerender } = render(
      <FeedbackBanner message="Product saved as Draft / Disabled." />,
    );
    expect(screen.getByRole('status')).toHaveClass('bg-warn-bg', 'text-warn-ink');

    rerender(<FeedbackBanner message="Product is now Live on catalog & storefront." />);
    expect(screen.getByRole('status')).toHaveClass('bg-success-bg', 'text-success');
  });

  it('distinguishes submit buttons, gold publish/sync buttons, danger buttons, and Enabled vs Disabled toggles', () => {
    const enabledCls = toggleStatusButtonClass(true);
    const disabledCls = toggleStatusButtonClass(false);

    expect(enabledCls).not.toBe(disabledCls);
    expect(enabledCls).toContain('bg-white');
    expect(enabledCls).toContain('text-brand');
    expect(disabledCls).toContain('bg-warn-bg');
    expect(disabledCls).toContain('text-warn-ink');

    expect(BTN_SUBMIT).toContain('bg-brand');
    expect(BTN_ACTION_GOLD).toContain('bg-gold');
    expect(BTN_DANGER).toContain('bg-error-bg');
    expect(BTN_SUBMIT).not.toContain('bg-warn-bg');
  });
});
