export interface CategoryRow {
  readonly id: string;
  readonly name: string;
  readonly parent_id: string | null;
  readonly sort_order: number;
  readonly is_active: boolean;
}

export interface TreeRow<T extends CategoryRow> {
  readonly cat: T;
  readonly depth: number;
}

/** Parents first (by order), each followed by its children; orphans fall back to the top level. */
export function flattenTree<T extends CategoryRow>(rows: readonly T[]): TreeRow<T>[] {
  const ids = new Set(rows.map((r) => r.id));
  const byOrder = (a: T, b: T) => a.sort_order - b.sort_order || a.name.localeCompare(b.name);
  const roots = rows.filter((r) => !r.parent_id || !ids.has(r.parent_id)).sort(byOrder);
  const out: TreeRow<T>[] = [];
  const walk = (node: T, depth: number, seen: Set<string>) => {
    if (seen.has(node.id)) return;
    seen.add(node.id);
    out.push({ cat: node, depth });
    rows
      .filter((r) => r.parent_id === node.id)
      .sort(byOrder)
      .forEach((child) => walk(child, depth + 1, seen));
  };
  const seen = new Set<string>();
  roots.forEach((r) => walk(r, 0, seen));
  return out;
}

export function childCount(rows: readonly CategoryRow[], id: string): number {
  return rows.filter((r) => r.parent_id === id).length;
}

/** Ids that cannot become the parent of `id` (itself and everything below it). */
export function descendantIds(rows: readonly CategoryRow[], id: string): Set<string> {
  const out = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const r of rows) {
      if (r.parent_id && out.has(r.parent_id) && !out.has(r.id)) {
        out.add(r.id);
        grew = true;
      }
    }
  }
  return out;
}

export function isDeleteBlock(code: string | undefined, message: string | undefined): 'products' | 'children' | null {
  if (code === 'P0020' || message?.includes('CATEGORY_HAS_PRODUCTS')) return 'products';
  if (code === 'P0021' || message?.includes('CATEGORY_HAS_CHILDREN')) return 'children';
  return null;
}
