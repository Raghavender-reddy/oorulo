import type { HTMLAttributes, ReactNode } from 'react';

export interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
  readonly className?: string;
}

/**
 * Base Mana Oori skeleton block. Uses a quiet pulse and respects reduced-motion.
 */
export function Skeleton({ className = '', ...props }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      data-skeleton="true"
      {...props}
      className={`animate-pulse bg-slate-200/75 motion-reduce:animate-none ${className}`}
    />
  );
}

export interface LoadingRegionProps {
  readonly label?: string;
  readonly className?: string;
  readonly children: ReactNode;
}

/**
 * Accessible wrapper for page-shaped skeletons.
 */
export function LoadingRegion({
  label = 'Loading…',
  className = '',
  children,
}: LoadingRegionProps) {
  return (
    <div role="status" aria-live="polite" className={className}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

export interface ProductRowSkeletonProps {
  readonly count?: number;
  readonly label?: string;
  readonly className?: string;
  readonly imageClassName?: string;
  readonly withRegion?: boolean;
}

/**
 * Skeleton for customer product rows (grocery list, search, category, cart).
 */
export function ProductRowSkeleton({
  count = 3,
  label = 'Loading items…',
  className = '',
  imageClassName = 'h-14 w-14',
  withRegion = true,
}: ProductRowSkeletonProps) {
  const rows = (
    <div className="rounded-2xl border border-line bg-white px-3">
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          className="flex items-center gap-3 border-b border-line py-3 last:border-b-0"
        >
          <Skeleton className={`${imageClassName} shrink-0 rounded-xl`} />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-3 w-2/3 rounded-full" />
            <Skeleton className="h-2.5 w-1/3 rounded-full" />
          </div>
          <Skeleton className="h-8 w-16 shrink-0 rounded-xl" />
        </div>
      ))}
    </div>
  );

  if (!withRegion) {
    return rows;
  }

  return (
    <LoadingRegion label={label} className={className}>
      {rows}
    </LoadingRegion>
  );
}

export interface ProductGridSkeletonProps {
  readonly count?: number;
  readonly label?: string;
  readonly className?: string;
}

/**
 * Skeleton for product card grids (shop catalogue, filtered results, discovery).
 */
export function ProductGridSkeleton({
  count = 4,
  label = 'Loading items…',
  className = 'grid grid-cols-2 gap-2.5 sm:grid-cols-3',
}: ProductGridSkeletonProps) {
  return (
    <LoadingRegion label={label} className={className}>
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          className="rounded-2xl border border-slate-200 bg-white p-2.5"
        >
          <Skeleton className="h-24 w-full rounded-xl" />
          <div className="mt-2.5 space-y-1.5">
            <Skeleton className="h-2.5 w-1/2 rounded-full" />
            <Skeleton className="h-3 w-4/5 rounded-full" />
            <Skeleton className="h-2.5 w-1/3 rounded-full" />
          </div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <Skeleton className="h-4 w-14 rounded-full" />
            <Skeleton className="h-8 w-16 rounded-xl" />
          </div>
        </div>
      ))}
    </LoadingRegion>
  );
}

export interface CardListSkeletonProps {
  readonly count?: number;
  readonly label?: string;
  readonly className?: string;
  readonly rows?: number;
  readonly compact?: boolean;
}

/**
 * Skeleton for stacked cards/rows (orders, tickets, notifications, workspace lists).
 */
export function CardListSkeleton({
  count = 3,
  label = 'Loading…',
  className = 'space-y-2.5',
  rows = 2,
  compact = false,
}: CardListSkeletonProps) {
  return (
    <LoadingRegion label={label} className={className}>
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          className={`rounded-2xl border border-slate-200 bg-white ${
            compact ? 'p-3' : 'p-3.5'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-2">
              {Array.from({ length: rows }, (_, rowIndex) => (
                <Skeleton
                  key={rowIndex}
                  className={`h-3 rounded-full ${
                    rowIndex === 0 ? 'w-1/2' : rowIndex === rows - 1 ? 'w-3/4' : 'w-2/3'
                  }`}
                />
              ))}
            </div>
            <Skeleton className="h-6 w-16 shrink-0 rounded-full" />
          </div>
        </div>
      ))}
    </LoadingRegion>
  );
}

export interface StatCardsSkeletonProps {
  readonly count?: number;
  readonly label?: string;
  readonly className?: string;
}

/**
 * Skeleton for dashboard summary tiles.
 */
export function StatCardsSkeleton({
  count = 4,
  label = 'Loading summary…',
  className = 'grid grid-cols-2 gap-3 sm:grid-cols-4',
}: StatCardsSkeletonProps) {
  return (
    <LoadingRegion label={label} className={className}>
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          className="rounded-2xl border border-slate-200 bg-white p-4"
        >
          <Skeleton className="h-2.5 w-1/2 rounded-full" />
          <Skeleton className="mt-3 h-6 w-2/3 rounded-full" />
          <Skeleton className="mt-2 h-2.5 w-1/3 rounded-full" />
        </div>
      ))}
    </LoadingRegion>
  );
}

export interface StorefrontSkeletonProps {
  readonly label?: string;
}

/**
 * Skeleton for the Mana Oori storefront landing screen.
 */
export function StorefrontSkeleton({ label = 'Loading town…' }: StorefrontSkeletonProps) {
  return (
    <LoadingRegion
      label={label}
      className="min-h-[calc(100dvh-5rem)] bg-bg pb-24"
    >
      <div
        className="h-[104px] animate-pulse rounded-b-[26px] motion-reduce:animate-none"
        style={{ backgroundColor: '#006D6F' }}
      />
      <div className="mx-auto max-w-[430px] space-y-4 px-4 pt-4">
        <Skeleton
          className="h-11 w-full rounded-[14px]"
          style={{ backgroundColor: 'rgba(245, 196, 81, 0.45)' }}
        />
        <div className="grid grid-cols-2 gap-2.5">
          <Skeleton
            className="h-[104px] rounded-[22px]"
            style={{ backgroundColor: '#DDF3CF' }}
          />
          <Skeleton
            className="h-[104px] rounded-[22px]"
            style={{ backgroundColor: '#EADFF7' }}
          />
        </div>
        <Skeleton className="h-[134px] w-full rounded-[24px]" style={{ backgroundColor: '#FFFFFF' }} />
        <div className="grid grid-cols-4 gap-2.5">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton
              key={index}
              className="aspect-square rounded-2xl"
              style={{ backgroundColor: '#FFFFFF' }}
            />
          ))}
        </div>
        <div className="space-y-2">
          <Skeleton className="h-4 w-1/3 rounded-full" />
          <div className="rounded-2xl border border-line bg-white px-3">
            {Array.from({ length: 3 }, (_, index) => (
              <div
                key={index}
                className="flex items-center gap-3 border-b border-line py-3 last:border-b-0"
              >
                <Skeleton className="h-14 w-14 shrink-0 rounded-xl" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-3 w-2/3 rounded-full" />
                  <Skeleton className="h-2.5 w-1/3 rounded-full" />
                </div>
                <Skeleton className="h-8 w-16 shrink-0 rounded-xl" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </LoadingRegion>
  );
}
