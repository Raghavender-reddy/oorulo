import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PageLoader, SectionLoader, Spinner } from '@/shared/ui/Spinner';

afterEach(() => {
  cleanup();
});

describe('Mana Oori loading spinner', () => {
  it('renders the prototype ring with accessible loading semantics', () => {
    render(<Spinner />);

    const ring = screen.getByRole('img', { name: 'Loading' });
    expect(ring).toHaveClass(
      'animate-spin',
      'rounded-full',
      'border-[#D5EAE8]',
      'border-t-[#006D6F]',
      'h-[34px]',
      'w-[34px]',
      'border-4',
    );
  });

  it('supports compact and large sizes plus custom labels', () => {
    const { rerender } = render(<Spinner size="sm" label="Saving" />);

    let ring = screen.getByRole('img', { name: 'Saving' });
    expect(ring).toHaveClass('h-4', 'w-4', 'border-2');

    rerender(<Spinner size="lg" label="Signing in" />);
    ring = screen.getByRole('img', { name: 'Signing in' });
    expect(ring).toHaveClass('h-11', 'w-11', 'border-4');
  });

  it('renders page and section loaders with status text and spinner', () => {
    const { rerender } = render(<PageLoader label="Loading town…" />);

    expect(screen.getByRole('status')).toHaveTextContent('Loading town…');
    expect(screen.getByRole('img', { name: 'Loading' })).toBeInTheDocument();

    rerender(<SectionLoader label="Loading orders…" />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading orders…');
    expect(screen.getByRole('img', { name: 'Loading' })).toBeInTheDocument();
  });
});
