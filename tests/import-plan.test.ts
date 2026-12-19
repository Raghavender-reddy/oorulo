import { describe, expect, it } from 'vitest';
import { fileProblem, parseImportFile, planImport, splitCsvLine, stockDelta } from '@/pages/workspaces/importPlan';

const csv = [
  'name,sku,variant_name,package_size,mrp_inr,selling_inr,barcode,initial_stock',
  'Rice,RICE-5,5 kg,5 kg,320,289,8901,25',
  'Dal,,1 kg,1 kg,-5,4,,3',
  'Oil,,1 L,1 L,140,150,,3',
].join('\n');

describe('import plan', () => {
  it('splits quoted values', () => {
    expect(splitCsvLine('"A, B",2,"x ""y"""')).toEqual(['A, B', '2', 'x "y"']);
  });
  it('rejects a negative price and a price above MRP', () => {
    const p = parseImportFile(csv);
    expect(p.rows).toHaveLength(1);
    expect(p.errors.map((e) => e.line)).toEqual([3, 4]);
  });
  it('reports missing columns', () => {
    expect(parseImportFile('foo,bar\n1,2').missingColumns).toEqual(['name', 'mrp_inr']);
  });
  it('importing the same file twice only updates', () => {
    const rows = parseImportFile(csv).rows;
    const first = planImport(rows, []);
    expect(first.createCount).toBe(1);
    const existing = [{ variantId: 'v1', sku: 'RICE-5', productName: 'Rice', packageSize: '5 kg', barcodes: ['8901'], physicalQty: 25 }];
    const second = planImport(rows, existing);
    expect(second.createCount).toBe(0);
    expect(second.updateCount).toBe(1);
    const only = second.planned[0];
    if (only?.kind === 'update') expect(stockDelta(only.row, only.match)).toBe(0);
  });
  it('matches by name and size when there is no barcode', () => {
    const rows = parseImportFile('name,package_size,mrp_inr\nrice,5 KG,300').rows;
    const plan = planImport(rows, [{ variantId: 'v', sku: 'X', productName: 'Rice', packageSize: '5 kg', barcodes: [], physicalQty: 1 }]);
    expect(plan.updateCount).toBe(1);
  });
  it('checks file type and size', () => {
    expect(fileProblem({ name: 'a.xlsx', size: 1 }, 10)).toBe('type');
    expect(fileProblem({ name: 'a.csv', size: 20_000 }, 10)).toBe('big');
    expect(fileProblem({ name: 'a.csv', size: 100 }, 10)).toBeNull();
  });
});
