import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CardListSkeleton,
  LoadingRegion,
  ProductGridSkeleton,
  ProductRowSkeleton,
  Skeleton,
  StatCardsSkeleton,
  StorefrontSkeleton,
} from '@/shared/ui/Skeleton';
import { Spinner } from '@/shared/ui/Spinner';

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
});

describe('Mana Oori page skeletons', () => {
  it('renders pulsing skeleton blocks that respect reduced motion', () => {
    render(<Skeleton className="h-4 w-20" />);

    const block = document.querySelector('[data-skeleton]');
    expect(block).toHaveClass('animate-pulse', 'motion-reduce:animate-none');
    expect(block).toHaveAttribute('aria-hidden', 'true');
  });

  it('renders accessible page-shaped loading regions', () => {
    const { rerender } = render(
      <LoadingRegion label="Loading page…">
        <Skeleton className="h-10 w-full" />
      </LoadingRegion>,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Loading page…');
    expect(document.querySelectorAll('[data-skeleton]')).toHaveLength(1);

    rerender(<StorefrontSkeleton label="Loading town…" />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading town…');
    expect(document.querySelectorAll('[data-skeleton]').length).toBeGreaterThan(5);
  });

  it('renders selectable list, grid, and dashboard skeletons', () => {
    const { rerender } = render(<ProductRowSkeleton label="Loading items…" count={2} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading items…');
    expect(document.querySelectorAll('[data-skeleton]')).toHaveLength(8);

    rerender(<ProductGridSkeleton label="Loading catalogue…" count={2} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading catalogue…');
    expect(document.querySelectorAll('[data-skeleton]').length).toBeGreaterThan(4);

    rerender(<CardListSkeleton label="Loading orders…" count={2} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading orders…');

    rerender(<StatCardsSkeleton label="Loading report…" count={2} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading report…');
  });
});
