import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FeedbackBanner, inferFeedbackTone } from '@/shared/ui/FeedbackBanner';
import {
  BTN_ACTION_GOLD,
  BTN_DANGER,
  BTN_SUBMIT,
  toggleStatusButtonClass,
} from '@/shared/ui/buttonStyles';

afterEach(() => {
  cleanup();
});

describe('FeedbackBanner & semantic button role colors', () => {
  it('classifies error messages as red alerts with role="alert"', () => {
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
  });

  it('uses distinct colors for warnings vs success messages', () => {
    const { rerender } = render(
      <FeedbackBanner message="Product saved as Draft / Disabled." />,
    );
    expect(screen.getByRole('status')).toHaveClass('bg-warn-bg', 'text-warn-ink');

    rerender(<FeedbackBanner message="Product is now Live on catalog & storefront." />);
    expect(screen.getByRole('status')).toHaveClass('bg-tint', 'text-brand');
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
