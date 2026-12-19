export interface ImportRow {
  readonly line: number;
  readonly name: string;
  readonly sku: string;
  readonly variantName: string;
  readonly packageSize: string;
  readonly mrpPaise: number;
  readonly sellingPricePaise: number;
  readonly barcode: string;
  readonly qty: number | null;
}

export interface ExistingVariant {
  readonly variantId: string;
  readonly sku: string;
  readonly productName: string;
  readonly packageSize: string;
  readonly barcodes: readonly string[];
  readonly physicalQty: number;
}

export interface RowError {
  readonly line: number;
  readonly name: string;
  readonly message: string;
}

export type PlannedRow =
  | { readonly kind: 'create'; readonly row: ImportRow }
  | { readonly kind: 'update'; readonly row: ImportRow; readonly match: ExistingVariant };

export interface ImportPlan {
  readonly planned: PlannedRow[];
  readonly errors: RowError[];
  readonly createCount: number;
  readonly updateCount: number;
}

export const DEFAULT_MAX_FILE_KB = 2048;
export const DEFAULT_MAX_ROWS = 1000;

/** Splits one CSV line, honouring "quoted, values". */
export function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function fileProblem(
  file: { readonly name: string; readonly size: number },
  maxKb: number,
): 'type' | 'big' | null {
  if (!/\.csv$/i.test(file.name)) return 'type';
  if (file.size > maxKb * 1024) return 'big';
  return null;
}

export interface ParsedFile {
  readonly rows: ImportRow[];
  readonly errors: RowError[];
  readonly missingColumns: string[];
}

const REQUIRED = ['name', 'mrp_inr'] as const;

/** Reads a CSV with a header row. Column order is free; names are matched. */
export function parseImportFile(text: string): ParsedFile {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const headerIdx = lines.findIndex((l) => l.trim().length > 0);
  if (headerIdx < 0) return { rows: [], errors: [], missingColumns: [...REQUIRED] };
  const header = splitCsvLine(lines[headerIdx] ?? '').map((h) => h.toLowerCase().replace(/\s+/g, '_'));
  const col = (key: string) => header.indexOf(key);
  const missingColumns = REQUIRED.filter((k) => col(k) < 0);
  if (missingColumns.length > 0) return { rows: [], errors: [], missingColumns };

  const rows: ImportRow[] = [];
  const errors: RowError[] = [];
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const raw = lines[i] ?? '';
    if (!raw.trim()) continue;
    const c = splitCsvLine(raw);
    const get = (k: string) => (col(k) >= 0 ? (c[col(k)] ?? '').trim() : '');
    const line = i + 1;
    const name = get('name');
    const mrp = Number(get('mrp_inr'));
    const sellRaw = get('selling_inr');
    const sell = sellRaw === '' ? mrp : Number(sellRaw);
    const qtyRaw = get('initial_stock') || get('stock');
    const qty = qtyRaw === '' ? null : Number(qtyRaw);

    const fail = (message: string) => errors.push({ line, name: name || '(no name)', message });
    if (!name) {
      fail('Name is missing.');
      continue;
    }
    if (!Number.isFinite(mrp) || mrp < 0) {
      fail('MRP must be a number that is not negative.');
      continue;
    }
    if (!Number.isFinite(sell) || sell < 0) {
      fail('Selling price must be a number that is not negative.');
      continue;
    }
    if (mrp > 0 && sell > mrp) {
      fail('Selling price is higher than MRP.');
      continue;
    }
    if (qty !== null && (!Number.isInteger(qty) || qty < 0)) {
      fail('Stock must be a whole number that is not negative.');
      continue;
    }
    rows.push({
      line,
      name,
      sku: get('sku').toUpperCase(),
      variantName: get('variant_name') || 'Standard',
      packageSize: get('package_size') || '1 unit',
      mrpPaise: Math.round(mrp * 100),
      sellingPricePaise: Math.round((sell > 0 ? sell : mrp) * 100),
      barcode: get('barcode'),
      qty,
    });
  }
  return { rows, errors, missingColumns: [] };
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** Match by barcode, then SKU, then name and size. Repeated rows in one file collapse to one. */
export function planImport(
  rows: readonly ImportRow[],
  existing: readonly ExistingVariant[],
  baseErrors: readonly RowError[] = [],
): ImportPlan {
  const byBarcode = new Map<string, ExistingVariant>();
  const bySku = new Map<string, ExistingVariant>();
  const byNameSize = new Map<string, ExistingVariant>();
  for (const v of existing) {
    v.barcodes.forEach((b) => byBarcode.set(b, v));
    if (v.sku) bySku.set(v.sku.toUpperCase(), v);
    byNameSize.set(`${norm(v.productName)}|${norm(v.packageSize)}`, v);
  }
  const planned: PlannedRow[] = [];
  const errors: RowError[] = [...baseErrors];
  const seen = new Set<string>();
  for (const row of rows) {
    const key = row.barcode || row.sku || `${norm(row.name)}|${norm(row.packageSize)}`;
    if (seen.has(key)) {
      errors.push({ line: row.line, name: row.name, message: 'Same product appears twice in this file.' });
      continue;
    }
    seen.add(key);
    const match =
      (row.barcode ? byBarcode.get(row.barcode) : undefined) ??
      (row.sku ? bySku.get(row.sku) : undefined) ??
      byNameSize.get(`${norm(row.name)}|${norm(row.packageSize)}`);
    planned.push(match ? { kind: 'update', row, match } : { kind: 'create', row });
  }
  return {
    planned,
    errors,
    createCount: planned.filter((p) => p.kind === 'create').length,
    updateCount: planned.filter((p) => p.kind === 'update').length,
  };
}

/** Stock change that makes the shelf equal the file; zero when it already matches. */
export function stockDelta(row: ImportRow, match: ExistingVariant): number {
  return row.qty === null ? 0 : row.qty - match.physicalQty;
}
