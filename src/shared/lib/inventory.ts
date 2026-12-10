export interface StockQuantities {
  readonly physicalQty: number;
  readonly reservedQty: number;
  readonly damagedQty: number;
  readonly expiredQty: number;
}

/**
 * Available stock always excludes reserved, damaged, and expired quantities.
 */
export function computeAvailableStock(q: StockQuantities): number {
  return Math.max(0, q.physicalQty - q.reservedQty - q.damagedQty - q.expiredQty);
}

export interface JournalEntryInput {
  readonly accountCode: string;
  readonly debitPaise: number;
  readonly creditPaise: number;
}

export function isBalancedJournal(entries: readonly JournalEntryInput[]): boolean {
  if (entries.length < 2) return false;
  let totalDebit = 0;
  let totalCredit = 0;
  for (const e of entries) {
    if (e.debitPaise < 0 || e.creditPaise < 0) return false;
    if (e.debitPaise > 0 && e.creditPaise > 0) return false;
    if (e.debitPaise === 0 && e.creditPaise === 0) return false;
    totalDebit += e.debitPaise;
    totalCredit += e.creditPaise;
  }
  return totalDebit > 0 && totalDebit === totalCredit;
}

export interface BulkCsvProductRow {
  readonly name: string;
  readonly sku: string;
  readonly variantName: string;
  readonly packageSize: string;
  readonly mrpPaise: number;
  readonly sellingPricePaise: number;
  readonly barcode?: string;
  readonly initialStock: number;
}

export function parseBulkProductCsv(csvText: string): BulkCsvProductRow[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const rows: BulkCsvProductRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const cols = line.split(',').map((c) => c.trim());
    if (cols.length < 6 || !cols[0] || !cols[1]) continue;
    const mrpPaise = Math.max(0, Math.round(Number(cols[4]) * 100));
    const sellingPricePaise = Math.max(0, Math.round(Number(cols[5]) * 100));
    rows.push({
      name: cols[0],
      sku: cols[1],
      variantName: cols[2] || 'Standard',
      packageSize: cols[3] || '1 unit',
      mrpPaise,
      sellingPricePaise: sellingPricePaise > 0 ? sellingPricePaise : mrpPaise,
      barcode: cols[6] || undefined,
      initialStock: Math.max(0, Number.parseInt(cols[7] ?? '0', 10) || 0),
    });
  }
  return rows;
}
