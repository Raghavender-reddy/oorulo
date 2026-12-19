import { useQuery } from '@tanstack/react-query';
import { useState, type ChangeEvent } from 'react';
import { formatPaiseToInr } from '@/shared/lib/format';
import { getSupabaseClient } from '@/shared/lib/supabase';
import {
  DEFAULT_MAX_FILE_KB,
  DEFAULT_MAX_ROWS,
  fileProblem,
  parseImportFile,
  planImport,
  type ExistingVariant,
  type ImportPlan,
  type ImportRow,
  type PlannedRow,
  type RowError,
} from './importPlan';

export interface StarterItem {
  readonly id: string;
  readonly name: string;
  readonly package_size: string;
  readonly category_slug: string | null;
  readonly suggested_mrp_paise: number;
}

interface Props {
  readonly userId: string;
  readonly existing: readonly ExistingVariant[];
  readonly createRow: (row: ImportRow, categorySlug?: string | null) => Promise<string | null>;
  readonly updateRow: (planned: Extract<PlannedRow, { kind: 'update' }>) => Promise<string | null>;
  readonly onFinished: () => void;
}

type Phase = 'pick' | 'reading' | 'preview' | 'importing' | 'done' | 'failed';
type Mode = 'file' | 'starter';

export const TEMPLATE_CSV =
  'name,sku,variant_name,package_size,mrp_inr,selling_inr,barcode,initial_stock\nSona Masoori Rice,RICE-5KG,5 kg Bag,5 kg,320,289,8901234567890,25\n';

/** File import with a preview, plus a starter catalogue. Nothing is written until the admin confirms. */
export function AddStockPanel({ userId, existing, createRow, updateRow, onFinished }: Props) {
  const client = getSupabaseClient();
  const [mode, setMode] = useState<Mode>('file');
  const [phase, setPhase] = useState<Phase>('pick');
  const [fileName, setFileName] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [result, setResult] = useState<{ created: number; updated: number; failed: RowError[] } | null>(null);

  const limitsQuery = useQuery({
    queryKey: ['import-limits'],
    queryFn: async () => {
      const { data } = await client
        .from('platform_settings')
        .select('key, value')
        .in('key', ['import_max_file_kb', 'import_max_rows']);
      const map = new Map((data ?? []).map((r: { key: string; value: unknown }) => [r.key, Number(r.value)]));
      return {
        maxKb: map.get('import_max_file_kb') || DEFAULT_MAX_FILE_KB,
        maxRows: map.get('import_max_rows') || DEFAULT_MAX_ROWS,
      };
    },
  });
  const limits = limitsQuery.data ?? { maxKb: DEFAULT_MAX_FILE_KB, maxRows: DEFAULT_MAX_ROWS };

  const starterQuery = useQuery({
    queryKey: ['starter-catalog'],
    enabled: mode === 'starter',
    queryFn: async () => {
      const { data, error } = await client
        .from('starter_catalog')
        .select('id, name, package_size, category_slug, suggested_mrp_paise')
        .eq('is_active', true)
        .order('sort_order');
      if (error) return [] as StarterItem[];
      return (data ?? []) as StarterItem[];
    },
  });
  const [picked, setPicked] = useState<Record<string, { price: string; qty: string }>>({});

  const reset = () => {
    setPhase('pick');
    setPlan(null);
    setProblem(null);
    setResult(null);
    setFileName('');
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFileName(file.name);
    const bad = fileProblem(file, limits.maxKb);
    if (bad === 'type') {
      setProblem('This is not a CSV file. Save your sheet as CSV and try again.');
      return;
    }
    if (bad === 'big') {
      setProblem(`This file is bigger than ${limits.maxKb} KB. Split it into smaller files.`);
      return;
    }
    setProblem(null);
    setPhase('reading');
    const text = await file.text();
    const parsed = parseImportFile(text);
    if (parsed.missingColumns.length > 0) {
      setPhase('pick');
      setProblem(`Columns missing: ${parsed.missingColumns.join(', ')}. Download the template to see the format.`);
      return;
    }
    if (parsed.rows.length + parsed.errors.length > limits.maxRows) {
      setPhase('pick');
      setProblem(`Too many rows. The limit is ${limits.maxRows} rows per file.`);
      return;
    }
    setPlan(planImport(parsed.rows, existing, parsed.errors));
    setPhase('preview');
  };

  const saveJob = async (
    source: 'FILE' | 'STARTER',
    total: number,
    created: number,
    updated: number,
    failed: RowError[],
  ) => {
    const { data: job } = await client
      .from('import_jobs')
      .insert({
        created_by: userId,
        source,
        file_name: source === 'FILE' ? fileName : null,
        status: 'DONE',
        total_rows: total,
        created_count: created,
        updated_count: updated,
        failed_count: failed.length,
      })
      .select('id')
      .single();
    if (job && failed.length > 0) {
      await client.from('import_rows').insert(
        failed.map((f) => ({
          job_id: (job as { id: string }).id,
          row_number: f.line,
          name: f.name,
          outcome: 'FAILED',
          error_text: f.message,
        })),
      );
    }
  };

  const runImport = async () => {
    if (!plan) return;
    setPhase('importing');
    let created = 0;
    let updated = 0;
    const failed: RowError[] = [...plan.errors];
    for (const p of plan.planned) {
      const err = p.kind === 'create' ? await createRow(p.row) : await updateRow(p);
      if (err) failed.push({ line: p.row.line, name: p.row.name, message: err });
      else if (p.kind === 'create') created += 1;
      else updated += 1;
    }
    await saveJob('FILE', plan.planned.length + plan.errors.length, created, updated, failed);
    setResult({ created, updated, failed });
    setPhase(created + updated === 0 && failed.length > 0 ? 'failed' : 'done');
    onFinished();
  };

  const runStarter = async () => {
    const items = (starterQuery.data ?? []).filter((i) => picked[i.id]);
    setPhase('importing');
    let created = 0;
    let updated = 0;
    const failed: RowError[] = [];
    let line = 0;
    for (const item of items) {
      line += 1;
      const entry = picked[item.id];
      const price = Number(entry?.price ?? '');
      const qty = Number(entry?.qty ?? '0');
      if (!Number.isFinite(price) || price <= 0) {
        failed.push({ line, name: item.name, message: 'Enter a price above zero.' });
        continue;
      }
      if (!Number.isInteger(qty) || qty < 0) {
        failed.push({ line, name: item.name, message: 'Quantity must be a whole number.' });
        continue;
      }
      const row: ImportRow = {
        line,
        name: item.name,
        sku: '',
        variantName: 'Standard',
        packageSize: item.package_size,
        mrpPaise: Math.round(price * 100),
        sellingPricePaise: Math.round(price * 100),
        barcode: '',
        qty,
      };
      const one = planImport([row], existing).planned[0];
      if (!one) continue;
      const err = one.kind === 'create' ? await createRow(row, item.category_slug) : await updateRow(one);
      if (err) failed.push({ line, name: item.name, message: err });
      else if (one.kind === 'create') created += 1;
      else updated += 1;
    }
    await saveJob('STARTER', items.length, created, updated, failed);
    setResult({ created, updated, failed });
    setPhase(created + updated === 0 && failed.length > 0 ? 'failed' : 'done');
    setPicked({});
    onFinished();
  };

  const downloadTemplate = () => {
    const url = URL.createObjectURL(new Blob([TEMPLATE_CSV], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mana-oori-products-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const tabBtn = (m: Mode, label: string) => (
    <button
      type="button"
      onClick={() => {
        setMode(m);
        reset();
      }}
      className={`rounded-xl px-3.5 py-2 text-xs font-bold ${
        mode === m ? 'bg-cta text-white' : 'border border-line bg-white text-ink'
      }`}
    >
      {label}
    </button>
  );

  return (
    <section aria-label="Add stock" className="space-y-3 rounded-2xl border border-line bg-white p-4 text-xs">
      <div className="flex gap-1.5">
        {tabBtn('file', 'Upload file')}
        {tabBtn('starter', 'Starter catalogue')}
      </div>

      {phase === 'importing' ? <p role="status" className="m-0 font-bold text-brand">Importing. Please wait...</p> : null}

      {phase === 'done' || phase === 'failed' ? (
        <div className="space-y-2">
          <p role="status" className="m-0 font-extrabold text-ink">
            {phase === 'failed'
              ? 'Import failed. No product was saved.'
              : `Done. ${result?.created ?? 0} added, ${result?.updated ?? 0} updated.`}
          </p>
          {result && result.failed.length > 0 ? (
            <ul className="m-0 space-y-0.5 p-0 text-error">
              {result.failed.map((f) => (
                <li key={`${f.line}-${f.name}`} className="list-none">
                  Row {f.line}, {f.name}: {f.message}
                </li>
              ))}
            </ul>
          ) : null}
          <button type="button" onClick={reset} className="rounded-lg bg-tint px-3 py-1.5 font-bold text-brand">
            Add more
          </button>
        </div>
      ) : null}

      {mode === 'file' && (phase === 'pick' || phase === 'reading') ? (
        <div className="space-y-2">
          <p className="m-0 text-muted">
            CSV file, up to {limits.maxKb} KB and {limits.maxRows} rows. Columns:{' '}
            <code>name,sku,variant_name,package_size,mrp_inr,selling_inr,barcode,initial_stock</code>. Only name and
            mrp_inr are required.
          </p>
          <div className="flex flex-wrap gap-2">
            <label className="cursor-pointer rounded-lg bg-cta px-3 py-1.5 font-bold text-white">
              Choose CSV file
              <input type="file" accept=".csv,text/csv" onChange={(e) => void onFile(e)} className="sr-only" />
            </label>
            <button type="button" onClick={downloadTemplate} className="rounded-lg bg-tint px-3 py-1.5 font-bold text-brand">
              Download template
            </button>
          </div>
          {phase === 'reading' ? <p role="status" className="m-0 font-bold text-brand">Reading {fileName}...</p> : null}
          {problem ? <p role="alert" className="m-0 font-bold text-error">{problem}</p> : null}
        </div>
      ) : null}

      {mode === 'file' && phase === 'preview' && plan ? (
        <div className="space-y-2">
          <p className="m-0 font-extrabold text-ink">
            {fileName}: {plan.createCount} new, {plan.updateCount} to update, {plan.errors.length} with errors
          </p>
          <ul className="m-0 max-h-56 space-y-1 overflow-auto p-0">
            {plan.planned.slice(0, 50).map((p) => (
              <li key={p.row.line} className="list-none rounded-lg bg-tint px-2.5 py-1.5">
                <span className="font-bold text-ink">{p.row.name}</span> {p.row.packageSize} ·{' '}
                {formatPaiseToInr(p.row.sellingPricePaise)} ·{' '}
                <span className="font-bold text-brand">{p.kind === 'create' ? 'New' : 'Update'}</span>
              </li>
            ))}
          </ul>
          {plan.planned.length > 50 ? <p className="m-0 text-muted">Showing the first 50 rows.</p> : null}
          {plan.errors.length > 0 ? (
            <div className="space-y-0.5 rounded-lg bg-error-bg p-2.5 text-error">
              <p className="m-0 font-extrabold">Fix these rows in your file. They will not be imported.</p>
              {plan.errors.map((er) => (
                <p key={`${er.line}-${er.message}`} className="m-0">
                  Row {er.line}, {er.name}: {er.message}
                </p>
              ))}
            </div>
          ) : null}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={plan.planned.length === 0}
              onClick={() => void runImport()}
              className="rounded-lg bg-cta px-3 py-1.5 font-bold text-white disabled:opacity-50"
            >
              Import {plan.planned.length} valid rows
            </button>
            <button type="button" onClick={reset} className="rounded-lg bg-tint px-3 py-1.5 font-bold text-ink">
              Choose another file
            </button>
          </div>
        </div>
      ) : null}

      {mode === 'starter' && phase === 'pick' ? (
        <div className="space-y-2">
          <p className="m-0 text-muted">Tick the products you sell, then set price and quantity.</p>
          {(starterQuery.data ?? []).length === 0 ? (
            <p className="m-0 font-bold text-muted">No starter products yet.</p>
          ) : null}
          <ul className="m-0 max-h-72 space-y-1.5 overflow-auto p-0">
            {(starterQuery.data ?? []).map((i) => {
              const on = picked[i.id];
              return (
                <li key={i.id} className="list-none space-y-1 rounded-lg bg-tint px-2.5 py-1.5">
                  <label className="flex items-center gap-2 font-bold text-ink">
                    <input
                      type="checkbox"
                      checked={Boolean(on)}
                      onChange={(e) =>
                        setPicked((p) => {
                          const next = { ...p };
                          if (e.target.checked) {
                            next[i.id] = { price: String(i.suggested_mrp_paise / 100), qty: '10' };
                          } else {
                            delete next[i.id];
                          }
                          return next;
                        })
                      }
                    />
                    {i.name} {i.package_size}
                  </label>
                  {on ? (
                    <div className="flex gap-2">
                      <input
                        aria-label={`Price for ${i.name} ${i.package_size}`}
                        inputMode="decimal"
                        value={on.price}
                        onChange={(e) => setPicked((p) => ({ ...p, [i.id]: { ...on, price: e.target.value } }))}
                        className="w-24 rounded-lg border border-line px-2 py-1"
                      />
                      <input
                        aria-label={`Quantity for ${i.name} ${i.package_size}`}
                        inputMode="numeric"
                        value={on.qty}
                        onChange={(e) => setPicked((p) => ({ ...p, [i.id]: { ...on, qty: e.target.value } }))}
                        className="w-20 rounded-lg border border-line px-2 py-1"
                      />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <button
            type="button"
            disabled={Object.keys(picked).length === 0}
            onClick={() => void runStarter()}
            className="rounded-lg bg-cta px-3 py-1.5 font-bold text-white disabled:opacity-50"
          >
            Add {Object.keys(picked).length} products
          </button>
        </div>
      ) : null}
    </section>
  );
}
