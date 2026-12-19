export type DeskTab = 'new' | 'active' | 'done';

export const DESK_TABS: ReadonlyArray<{ readonly id: DeskTab; readonly label: string }> = [
  { id: 'new', label: 'New' },
  { id: 'active', label: 'Active' },
  { id: 'done', label: 'Done' },
];

export function deskTabOf(status: string): DeskTab {
  if (status === 'PENDING') return 'new';
  if (status === 'DELIVERED' || status === 'CANCELLED') return 'done';
  return 'active';
}

export interface DeskItem {
  readonly id: string;
  readonly title_snapshot: string;
  readonly qty: number;
  readonly line_total_paise: number;
  readonly is_removed?: boolean | null;
}

/** Items still on the order (missing ones are removed from the packing list). */
export function liveItems<T extends DeskItem>(items: readonly T[]): T[] {
  return items.filter((i) => !i.is_removed);
}

/** True when every remaining item is ticked, so the order can go to a rider. */
export function allPacked(items: readonly DeskItem[], ticked: ReadonlySet<string>): boolean {
  const live = liveItems(items);
  return live.length > 0 && live.every((i) => ticked.has(i.id));
}

export const REJECT_REASONS = [
  'Shop is closing',
  'Items not available',
  'Cannot deliver to this address',
  'Other',
] as const;

/** What the desk offers next for an order in this status. */
export function nextStep(status: string): 'confirm' | 'pack' | 'assign' | null {
  if (status === 'PENDING') return 'confirm';
  if (status === 'CONFIRMED') return 'pack';
  if (status === 'PREPARING') return 'assign';
  return null;
}

export function canReject(status: string): boolean {
  return status === 'PENDING' || status === 'CONFIRMED' || status === 'PREPARING';
}
