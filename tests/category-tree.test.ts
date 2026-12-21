import { describe, expect, it } from 'vitest';
import { descendantIds, flattenTree, isDeleteBlock } from '@/pages/workspaces/categoryTree';

const rows = [
  { id: 'b', name: 'B', parent_id: null, sort_order: 20, is_active: true },
  { id: 'a', name: 'A', parent_id: null, sort_order: 10, is_active: true },
  { id: 'a1', name: 'A1', parent_id: 'a', sort_order: 1, is_active: true },
  { id: 'a11', name: 'A11', parent_id: 'a1', sort_order: 1, is_active: true },
];

describe('category tree', () => {
  it('puts children under parents', () => {
    expect(flattenTree(rows).map((r) => `${r.depth}${r.cat.id}`)).toEqual(['0a', '1a1', '2a11', '0b']);
  });
  it('finds everything below a category', () => {
    expect([...descendantIds(rows, 'a')].sort()).toEqual(['a', 'a1', 'a11']);
  });
  it('reads server delete blocks', () => {
    expect(isDeleteBlock('P0020', '')).toBe('products');
    expect(isDeleteBlock(undefined, 'CATEGORY_HAS_CHILDREN: 2')).toBe('children');
    expect(isDeleteBlock('42501', 'x')).toBeNull();
  });
});
