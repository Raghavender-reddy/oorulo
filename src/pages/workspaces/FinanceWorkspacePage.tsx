import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, BookOpen, CreditCard, Download, RotateCcw } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useAuth } from '@/features/auth';
import { formatPaiseToInr } from '@/shared/lib/format';
import { isBalancedJournal } from '@/shared/lib/inventory';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { FeedbackBanner } from '@/shared/ui/FeedbackBanner';
import { BTN_DANGER, BTN_SUBMIT } from '@/shared/ui/buttonStyles';
import { CardListSkeleton } from '@/shared/ui/Skeleton';
import { WorkspaceHeader, WorkspaceUnauthorized } from '@/shared/ui/WorkspaceHeader';

type FinanceTab = 'payments' | 'settlements' | 'refunds' | 'journals';

interface PaymentRow {
  readonly id: string;
  readonly order_id: string;
  readonly method: string;
  readonly amount_paise: number;
  readonly status: string;
  readonly created_at: string;
  readonly order?: { readonly order_number?: string | null } | null;
}

interface RefundRow {
  readonly id: string;
  readonly order_id: string;
  readonly requested_by?: string;
  readonly amount_paise: number;
  readonly reason: string;
  readonly status: string;
  readonly created_at: string;
}

interface SettlementRow {
  readonly id: string;
  readonly delivery_partner_id: string;
  readonly settlement_date: string;
  readonly expected_cash_paise: number;
  readonly handed_over_paise: number;
  readonly shortfall_paise: number;
  readonly status: string;
  readonly notes?: string | null;
}

interface JournalRow {
  readonly id: string;
  readonly journal_number: string;
  readonly description: string;
  readonly reference_type: string;
  readonly posted_at: string;
}

export function FinanceWorkspacePage() {
  const { user, capabilities } = useAuth();
  const client = getSupabaseClient();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<FinanceTab>('payments');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [journalDesc, setJournalDesc] = useState('');
  const [journalAmountInr, setJournalAmountInr] = useState('100');
  const [handedOverInrMap, setHandedOverInrMap] = useState<Record<string, string>>({});

  const paymentsQuery = useQuery({
    queryKey: ['finance-ws', 'payments'],
    enabled: Boolean(user && capabilities.canAccessFinance),
    queryFn: async () => {
      const { data, error } = await client
        .from('payments')
        .select('id, order_id, method, amount_paise, status, created_at, order:orders(order_number)')
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as unknown as PaymentRow[];
    },
  });

  const settlementsQuery = useQuery({
    queryKey: ['finance-ws', 'settlements'],
    enabled: Boolean(user && capabilities.canAccessFinance && tab === 'settlements'),
    queryFn: async () => {
      const { data, error } = await client
        .from('rider_cash_settlements')
        .select('id, delivery_partner_id, settlement_date, expected_cash_paise, handed_over_paise, shortfall_paise, status, notes')
        .order('settlement_date', { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as SettlementRow[];
    },
  });

  const refundsQuery = useQuery({
    queryKey: ['finance-ws', 'refunds'],
    enabled: Boolean(user && capabilities.canAccessFinance && tab === 'refunds'),
    queryFn: async () => {
      const { data, error } = await client
        .from('refunds')
        .select('id, order_id, requested_by, amount_paise, reason, status, created_at')
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as RefundRow[];
    },
  });

  const journalsQuery = useQuery({
    queryKey: ['finance-ws', 'journals'],
    enabled: Boolean(user && capabilities.canAccessFinance && tab === 'journals'),
    queryFn: async () => {
      const { data, error } = await client
        .from('financial_journals')
        .select('id, journal_number, description, reference_type, posted_at')
        .order('posted_at', { ascending: false })
        .limit(40);
      if (error) throw error;
      return (data ?? []) as JournalRow[];
    },
  });

  if (!user || !capabilities.canAccessFinance) {
    return <WorkspaceUnauthorized workspaceName="Oorulo Finance & Reconciliation" />;
  }

  const handleRefundDecision = async (refundId: string, decision: 'APPROVED' | 'REJECTED' | 'PROCESSED') => {
    setFeedback(null);
    const { error } = await client.rpc('approve_refund_atomic', {
      p_refund_id: refundId,
      p_decision: decision,
    });
    if (error) {
      setFeedback(error.message);
      return;
    }
    setFeedback(`Refund marked ${decision}.`);
    void queryClient.invalidateQueries({ queryKey: ['finance-ws', 'refunds'] });
  };

  const handlePostBalancedJournal = async (e: FormEvent) => {
    e.preventDefault();
    const paise = Math.max(0, Math.round(Number(journalAmountInr) * 100));
    const entries = [
      { accountCode: '1010', debitPaise: paise, creditPaise: 0 },
      { accountCode: '4010', debitPaise: 0, creditPaise: paise },
    ];
    if (!isBalancedJournal(entries)) {
      setFeedback('Journal must balance with positive debit = credit.');
      return;
    }
    const { error } = await client.rpc('post_financial_journal_atomic', {
      p_description: journalDesc.trim() || 'COD Cash Reconciliation',
      p_reference_type: 'MANUAL_RECONCILIATION',
      p_reference_id: `REC-${Date.now()}`,
      p_entries: entries.map((en) => ({
        account_code: en.accountCode,
        debit_paise: en.debitPaise,
        credit_paise: en.creditPaise,
      })),
    });
    if (error) {
      setFeedback(error.message);
      return;
    }
    setJournalDesc('');
    setFeedback('Balanced double-entry journal posted.');
    void queryClient.invalidateQueries({ queryKey: ['finance-ws', 'journals'] });
  };

  const handleReverseJournal = async (journal: JournalRow) => {
    setFeedback(null);
    const { data: lines, error: linesErr } = await client
      .from('financial_entries')
      .select('debit_paise, credit_paise, account:financial_accounts(code)')
      .eq('journal_id', journal.id);
    if (linesErr || !lines || lines.length === 0) {
      setFeedback(linesErr?.message ?? 'Could not load original journal entries to reverse.');
      return;
    }
    const reversedEntries = (
      lines as Array<{
        debit_paise: number;
        credit_paise: number;
        account: { code?: string } | { code?: string }[] | null;
      }>
    )
      .map((entry) => {
        const code = Array.isArray(entry.account) ? entry.account[0]?.code : entry.account?.code;
        return {
          account_code: code ?? '',
          debit_paise: Number(entry.credit_paise ?? 0),
          credit_paise: Number(entry.debit_paise ?? 0),
        };
      })
      .filter((entry) => entry.account_code.length > 0);
    if (reversedEntries.length === 0) {
      setFeedback('Original journal entries are missing account codes.');
      return;
    }
    const { error } = await client.rpc('post_financial_journal_atomic', {
      p_description: `Reversal of ${journal.journal_number}: ${journal.description}`,
      p_reference_type: 'REVERSAL',
      p_reference_id: journal.id,
      p_reversal_of_id: journal.id,
      p_entries: reversedEntries,
    });
    setFeedback(error ? error.message : `Posted reversal for ${journal.journal_number}.`);
    void queryClient.invalidateQueries({ queryKey: ['finance-ws', 'journals'] });
  };

  const exportFinanceCsv = () => {
    const header = 'OrderID,Method,AmountINR,Status,Timestamp\n';
    const body = payments
      .map(
        (p) =>
          `"${p.order_id}","${p.method}",${(p.amount_paise / 100).toFixed(2)},"${p.status}","${p.created_at}"`,
      )
      .join('\n');
    const blob = new Blob([header + body], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'mana-oori-finance-report.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const payments = paymentsQuery.data ?? [];
  const codTotalPaise = payments
    .filter((p) => p.method === 'COD' && p.status === 'COD_COLLECTED')
    .reduce((s, p) => s + p.amount_paise, 0);
  const upiTotalPaise = payments
    .filter((p) => p.method !== 'COD' && p.status === 'VERIFIED')
    .reduce((s, p) => s + p.amount_paise, 0);
  const totalVerifiedPaise = codTotalPaise + upiTotalPaise;

  return (
    <div className="space-y-4 pb-8">
      <WorkspaceHeader
        title="Finance & Reconciliation"
        subtitle="Payment history, COD records, refunds & immutable double-entry journals"
        badgeText="Finance"
      />

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-2xl border border-line bg-white p-3.5">
          <p className="text-[11px] font-semibold text-muted">Total Settled</p>
          <p className="text-lg font-extrabold text-brand">
            {formatPaiseToInr(totalVerifiedPaise)}
          </p>
        </div>
        <div className="rounded-2xl border border-line bg-white p-3.5">
          <p className="text-[11px] font-semibold text-muted">COD Collected</p>
          <p className="text-lg font-extrabold text-ink">{formatPaiseToInr(codTotalPaise)}</p>
        </div>
        <div className="rounded-2xl border border-line bg-white p-3.5">
          <p className="text-[11px] font-semibold text-muted">UPI Verified</p>
          <p className="text-lg font-extrabold text-ink">{formatPaiseToInr(upiTotalPaise)}</p>
        </div>
        <div className="flex flex-col justify-between rounded-2xl border border-line bg-white p-3.5">
          <p className="text-[11px] font-semibold text-muted">Transactions ({payments.length})</p>
          <button
            type="button"
            onClick={exportFinanceCsv}
            className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-brand hover:underline"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setTab('payments')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
            tab === 'payments' ? 'bg-cta text-white' : 'border border-line bg-white text-ink'
          }`}
        >
          <CreditCard className="h-3.5 w-3.5" />
          Payments &amp; COD
        </button>
        <button
          type="button"
          onClick={() => setTab('settlements')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
            tab === 'settlements' ? 'bg-cta text-white' : 'border border-line bg-white text-ink'
          }`}
        >
          <Banknote className="h-3.5 w-3.5" />
          Rider Cash Settlement
        </button>
        <button
          type="button"
          onClick={() => setTab('refunds')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
            tab === 'refunds' ? 'bg-cta text-white' : 'border border-line bg-white text-ink'
          }`}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Refunds
        </button>
        <button
          type="button"
          onClick={() => setTab('journals')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
            tab === 'journals' ? 'bg-cta text-white' : 'border border-line bg-white text-ink'
          }`}
        >
          <BookOpen className="h-3.5 w-3.5" />
          Journals
        </button>
      </div>

      <FeedbackBanner message={feedback} sticky onDismiss={() => setFeedback(null)} />

      {tab === 'payments' ? (
        <div className="space-y-2">
          {paymentsQuery.isLoading ? (
            <CardListSkeleton label="Loading payments…" count={4} rows={2} />
          ) : payments.length === 0 ? (
            <p className="rounded-2xl border border-line bg-white p-5 text-xs text-muted">
              No payment transactions recorded yet.
            </p>
          ) : (
            payments.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-2xl border border-line bg-white p-3.5 text-xs"
              >
                <div>
                  <p className="font-extrabold text-ink">
                    {formatPaiseToInr(p.amount_paise)} • {p.method}
                  </p>
                  <p className="text-[11px] text-muted">
                    Order #{p.order?.order_number ?? p.order_id.slice(0, 8)}
                  </p>
                </div>
                <span className="rounded-full bg-tint px-2.5 py-0.5 text-[10px] font-bold text-brand">
                  {p.status}
                </span>
              </div>
            ))
          )}
        </div>
      ) : null}

      {tab === 'settlements' ? (
        <div className="space-y-2">
          {settlementsQuery.isLoading ? (
            <CardListSkeleton label="Loading rider settlements…" count={3} rows={2} />
          ) : (settlementsQuery.data ?? []).length === 0 ? (
            <p className="rounded-2xl border border-line bg-white p-5 text-xs text-muted">
              No daily rider cash settlements recorded yet.
            </p>
          ) : (
            (settlementsQuery.data ?? []).map((s) => (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-white p-3.5 text-xs"
              >
                <div>
                  <p className="font-extrabold text-ink">
                    {s.settlement_date} • Partner #{s.delivery_partner_id.slice(0, 8)}
                  </p>
                  <p className="text-[11px] text-muted">
                    Expected: {formatPaiseToInr(s.expected_cash_paise)} • Handed over:{' '}
                    {formatPaiseToInr(s.handed_over_paise)} •{' '}
                    <span className={s.shortfall_paise > 0 ? 'font-bold text-error' : 'font-bold text-brand'}>
                      Shortfall: {formatPaiseToInr(Math.max(0, s.shortfall_paise))}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min="0"
                    step="1"
                    placeholder="Cash Rs"
                    value={handedOverInrMap[s.id] ?? String(Math.round(s.expected_cash_paise / 100))}
                    onChange={(e) =>
                      setHandedOverInrMap((prev) => ({ ...prev, [s.id]: e.target.value }))
                    }
                    className="w-24 rounded-lg border border-line px-2 py-1 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      void (async () => {
                        const rawInr =
                          handedOverInrMap[s.id] ?? String(Math.round(s.expected_cash_paise / 100));
                        const handedPaise = Math.max(0, Math.round(Number(rawInr || '0') * 100));
                        const { error } = await client.rpc('reconcile_rider_settlement', {
                          p_settlement_id: s.id,
                          p_handed_over_paise: handedPaise,
                          p_notes: null,
                        });
                        setFeedback(
                          error ? error.message : `Settlement reconciled for ${s.settlement_date}.`,
                        );
                        void queryClient.invalidateQueries({ queryKey: ['finance-ws', 'settlements'] });
                      })()
                    }
                    className={`rounded-xl px-3 py-1.5 font-bold transition ${BTN_SUBMIT}`}
                  >
                    Reconcile
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : null}

      {tab === 'refunds' ? (
        <div className="space-y-2">
          {refundsQuery.isLoading ? (
            <CardListSkeleton label="Loading refunds…" count={3} rows={2} />
          ) : null}
          {(refundsQuery.data ?? []).map((r) => {
            const isSelfRequested = r.requested_by === user.id;
            return (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-white p-3.5 text-xs"
              >
                <div>
                  <p className="font-extrabold text-ink">
                    {formatPaiseToInr(r.amount_paise)} — {r.status}
                  </p>
                  <p className="text-[11px] text-muted">{r.reason}</p>
                </div>
                {r.status === 'REQUESTED' ? (
                  <div className="flex items-center gap-1.5">
                    {isSelfRequested ? (
                      <span className="rounded-lg bg-warn-bg px-2.5 py-1 text-[11px] font-bold text-warn-ink">
                        SoD: Another Finance reviewer must approve
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleRefundDecision(r.id, 'APPROVED')}
                        className={`rounded-xl px-3 py-1.5 font-bold transition ${BTN_SUBMIT}`}
                      >
                        Approve
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleRefundDecision(r.id, 'REJECTED')}
                      className={`rounded-xl px-3 py-1.5 font-bold transition ${BTN_DANGER}`}
                    >
                      Reject
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {tab === 'journals' ? (
        <div className="space-y-3">
          <form
            onSubmit={handlePostBalancedJournal}
            className="grid grid-cols-1 gap-2 rounded-2xl border border-line bg-white p-4 sm:grid-cols-3"
          >
            <input
              type="text"
              required
              value={journalDesc}
              onChange={(e) => setJournalDesc(e.target.value)}
              placeholder="Journal description (e.g. COD Settlement)"
              className="rounded-xl border border-line px-3 py-2 text-xs"
            />
            <input
              type="number"
              min="1"
              required
              value={journalAmountInr}
              onChange={(e) => setJournalAmountInr(e.target.value)}
              placeholder="Amount (₹)"
              className="rounded-xl border border-line px-3 py-2 text-xs"
            />
            <button
              type="submit"
              className={`rounded-xl px-3 py-2 text-xs font-bold transition ${BTN_SUBMIT}`}
            >
              Post Balanced Journal
            </button>
          </form>
          <div className="space-y-2">
            {journalsQuery.isLoading ? (
              <CardListSkeleton label="Loading journals…" count={3} rows={2} />
            ) : null}
            {(journalsQuery.data ?? []).map((j) => (
              <div
                key={j.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-white p-3 text-xs"
              >
                <div>
                  <p className="font-bold text-ink">
                    {j.journal_number} — {j.description}
                  </p>
                  <p className="text-[11px] text-muted">
                    {j.reference_type} • {new Date(j.posted_at).toLocaleString('en-IN')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleReverseJournal(j)}
                  className="rounded-xl bg-warn-bg px-3 py-1.5 text-[11px] font-bold text-warn-ink hover:bg-warn-bg"
                >
                  Create Reversal
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
