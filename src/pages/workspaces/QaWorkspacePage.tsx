import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  FlaskConical,
  Layers,
  Play,
  RefreshCw,
  ShieldAlert,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useAuth, type OoruLoRoleCode } from '@/features/auth';
import {
  buildCoverageMatrix,
  QA_CATEGORIES,
  QA_SCENARIOS,
  type QaRunStatus,
  type QaScenarioDefinition,
  type QaScenarioResult,
  type QaSeverity,
} from '@/features/qa-simulation/model/qaCatalog';
import {
  computePassRateExcludingDisabled,
  formatQaReportCsv,
  runQaScenario,
} from '@/features/qa-simulation/model/qaRunner';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';
import { CardListSkeleton } from '@/shared/ui/Skeleton';
import { WorkspaceHeader, WorkspaceUnauthorized } from '@/shared/ui/WorkspaceHeader';

type QaTab = 'categories' | 'scenarios' | 'matrix' | 'history';

const LOCAL_DISABLED_KEY = 'oorulo_qa_disabled_scenarios_v1';

const STATUS_BADGE: Record<QaRunStatus, string> = {
  PASSED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  FAILED: 'bg-rose-50 text-rose-800 border-rose-200',
  BLOCKED: 'bg-amber-50 text-amber-800 border-amber-200',
  SKIPPED: 'bg-slate-100 text-slate-600 border-slate-200',
  DISABLED: 'bg-slate-200 text-slate-600 border-slate-300',
  MANUAL_REQUIRED: 'bg-sky-50 text-sky-800 border-sky-200',
  NOT_IMPLEMENTED: 'bg-purple-50 text-purple-800 border-purple-200',
};

interface RunHistoryRow {
  readonly id: string;
  readonly run_code: string;
  readonly environment: string;
  readonly total_count: number;
  readonly passed_count: number;
  readonly failed_count: number;
  readonly blocked_count: number;
  readonly disabled_count: number;
  readonly duration_ms: number;
  readonly started_at: string;
}

export function QaWorkspacePage() {
  const { user, capabilities } = useAuth();
  const client = getSupabaseClient();
  const queryClient = useQueryClient();

  const canAccessQa =
    capabilities.roles.includes('SUPER_ADMIN') || capabilities.roles.includes('ADMIN');

  const [tab, setTab] = useState<QaTab>('categories');
  const [disabledIds, setDisabledIds] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem(LOCAL_DISABLED_KEY);
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  });
  const [resultsById, setResultsById] = useState<Record<string, QaScenarioResult>>({});
  const [previousFailures, setPreviousFailures] = useState<Record<string, boolean>>({});
  const [running, setRunning] = useState(false);
  const [runningScenarioId, setRunningScenarioId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [lastRunCode, setLastRunCode] = useState<string>('UNRUN');
  const [lastExecutedAt, setLastExecutedAt] = useState<string | null>(null);
  const [totalDurationMs, setTotalDurationMs] = useState<number>(0);

  // Filters
  const [filterCategory, setFilterCategory] = useState<string>('ALL');
  const [filterRole, setFilterRole] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [filterSeverity, setFilterSeverity] = useState<string>('ALL');
  const [searchText, setSearchText] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const environmentLabel =
    typeof window !== 'undefined' && window.location.hostname.includes('workers.dev')
      ? 'cloudflare-live-safe-qa'
      : 'local-sandbox-qa';

  // Load persisted scenario disable flags from Supabase when online
  useEffect(() => {
    if (!user?.id || !canAccessQa || !isSupabaseConfigured()) return;
    let active = true;
    void client
      .from('qa_scenario_configs')
      .select('scenario_id, is_enabled')
      .then(({ data }) => {
        if (!active || !data) return;
        const map: Record<string, boolean> = {};
        for (const r of data as Array<{ scenario_id: string; is_enabled: boolean }>) {
          if (!r.is_enabled) map[r.scenario_id] = true;
        }
        if (Object.keys(map).length > 0) {
          setDisabledIds((prev) => ({ ...prev, ...map }));
        }
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, canAccessQa]);

  const historyQuery = useQuery({
    queryKey: ['qa-ws', 'history'],
    enabled: Boolean(user && canAccessQa && isSupabaseConfigured()),
    queryFn: async () => {
      const { data, error } = await client
        .from('qa_test_runs')
        .select('id, run_code, environment, total_count, passed_count, failed_count, blocked_count, disabled_count, duration_ms, started_at')
        .order('started_at', { ascending: false })
        .limit(20);
      if (error) throw error;
      return (data ?? []) as RunHistoryRow[];
    },
  });

  const effectiveResultsById = useMemo(() => {
    const mapped: Record<string, QaScenarioResult> = {};
    for (const [id, res] of Object.entries(resultsById)) {
      mapped[id] = disabledIds[id] ? { ...res, status: 'DISABLED' } : res;
    }
    return mapped;
  }, [resultsById, disabledIds]);

  const allResults = useMemo(() => Object.values(effectiveResultsById), [effectiveResultsById]);
  const coverageRows = useMemo(() => buildCoverageMatrix(effectiveResultsById), [effectiveResultsById]);

  const summary = useMemo(() => {
    const passed = allResults.filter((r) => r.status === 'PASSED').length;
    const failed = allResults.filter((r) => r.status === 'FAILED').length;
    const blocked = allResults.filter((r) => r.status === 'BLOCKED' || r.status === 'MANUAL_REQUIRED').length;
    const skipped = allResults.filter((r) => r.status === 'SKIPPED' || r.status === 'DISABLED').length;
    const notImpl = allResults.filter((r) => r.status === 'NOT_IMPLEMENTED').length;
    const criticalDefects = allResults.filter((r) => r.status === 'FAILED' && r.severity === 'CRITICAL').length;
    const highDefects = allResults.filter((r) => r.status === 'FAILED' && r.severity === 'HIGH').length;
    const regressionFailures = allResults.filter(
      (r) => r.status === 'FAILED' && previousFailures[r.scenarioId] === false,
    ).length;
    const passRate = computePassRateExcludingDisabled(allResults);
    return {
      total: QA_SCENARIOS.length,
      passed,
      failed,
      blocked,
      skipped,
      notImpl,
      criticalDefects,
      highDefects,
      regressionFailures,
      passRate,
    };
  }, [allResults, previousFailures]);

  const filteredScenarios = useMemo(() => {
    return QA_SCENARIOS.filter((s) => {
      if (filterCategory !== 'ALL' && s.categoryId !== filterCategory) return false;
      if (filterRole !== 'ALL' && s.role !== filterRole) return false;
      if (filterSeverity !== 'ALL' && s.severity !== filterSeverity) return false;
      if (filterStatus !== 'ALL') {
        const resStatus = disabledIds[s.id] ? 'DISABLED' : (resultsById[s.id]?.status ?? 'NOT_RUN');
        if (resStatus !== filterStatus) return false;
      }
      if (searchText.trim()) {
        const q = searchText.trim().toLowerCase();
        if (!s.title.toLowerCase().includes(q) && !s.id.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [filterCategory, filterRole, filterSeverity, filterStatus, searchText, disabledIds, resultsById]);

  if (!user || !canAccessQa) {
    return <WorkspaceUnauthorized workspaceName="Mana Oori Quality Assurance & Simulation" />;
  }

  const toggleScenarioEnabled = async (scenarioId: string) => {
    const nextDisabled = !disabledIds[scenarioId];
    const nextMap = { ...disabledIds, [scenarioId]: nextDisabled };
    if (!nextDisabled) delete nextMap[scenarioId];
    setDisabledIds(nextMap);
    try {
      localStorage.setItem(LOCAL_DISABLED_KEY, JSON.stringify(nextMap));
    } catch {
      // Ignore storage quota errors
    }
    if (isSupabaseConfigured()) {
      await client.from('qa_scenario_configs').upsert({
        scenario_id: scenarioId,
        is_enabled: !nextDisabled,
        updated_by: user.id,
        updated_at: new Date().toISOString(),
      });
    }
    setFeedback(`Scenario ${scenarioId} ${nextDisabled ? 'disabled (excluded from pass rate)' : 'enabled'}.`);
  };

  const executeBatch = async (scenariosToRun: readonly QaScenarioDefinition[], suiteLabel: string) => {
    if (running || scenariosToRun.length === 0) return;
    setRunning(true);
    setFeedback(`Executing ${scenariosToRun.length} scenario(s) (${suiteLabel})...`);
    const startBatch = performance.now();
    const runCode = `QARUN-${Date.now().toString(36).toUpperCase()}`;

    // Snapshot previous pass/fail to detect regressions
    const prevSnapshot: Record<string, boolean> = {};
    for (const [id, r] of Object.entries(resultsById)) {
      if (r.status === 'PASSED') prevSnapshot[id] = false; // had passed previously
      else if (r.status === 'FAILED') prevSnapshot[id] = true;
    }
    setPreviousFailures(prevSnapshot);

    const newResults: QaScenarioResult[] = [];
    for (const sc of scenariosToRun) {
      setRunningScenarioId(sc.id);
      const isEnabled = !disabledIds[sc.id];
      const result = await runQaScenario(sc, {
        client,
        userId: user.id,
        isEnabled,
      });
      newResults.push(result);
      setResultsById((prev) => ({ ...prev, [sc.id]: result }));
    }

    const totalMs = Math.round(performance.now() - startBatch);
    setRunningScenarioId(null);
    setRunning(false);
    setLastRunCode(runCode);
    setLastExecutedAt(new Date().toISOString());
    setTotalDurationMs(totalMs);

    const passedCnt = newResults.filter((r) => r.status === 'PASSED').length;
    const failedCnt = newResults.filter((r) => r.status === 'FAILED').length;
    const blockedCnt = newResults.filter((r) => r.status === 'BLOCKED' || r.status === 'MANUAL_REQUIRED').length;
    const disabledCnt = newResults.filter((r) => r.status === 'DISABLED').length;

    if (isSupabaseConfigured()) {
      const { data: runRow } = await client
        .from('qa_test_runs')
        .insert({
          run_code: runCode,
          environment: environmentLabel,
          triggered_by: user.id,
          suite_filter: suiteLabel,
          total_count: newResults.length,
          passed_count: passedCnt,
          failed_count: failedCnt,
          blocked_count: blockedCnt,
          skipped_count: 0,
          disabled_count: disabledCnt,
          duration_ms: totalMs,
          completed_at: new Date().toISOString(),
        })
        .select('id')
        .maybeSingle();

      if (runRow?.id) {
        await client.from('qa_test_results').insert(
          newResults.map((r) => ({
            run_id: runRow.id,
            scenario_id: r.scenarioId,
            category_id: r.categoryId,
            workflow_name: r.workflowName,
            role_code: r.roleCode,
            severity: r.severity,
            status: r.status,
            coverage_status: r.coverageStatus,
            duration_ms: r.durationMs,
            steps_json: r.steps,
            expected_result: r.expectedResult,
            actual_result: r.actualResult,
            db_verification: r.dbVerification,
            realtime_verification: r.realtimeVerification,
            logs: r.logs,
            failure_reason: r.failureReason,
            root_cause: r.rootCause,
            recommended_fix: r.recommendedFix,
          })),
        );
        void queryClient.invalidateQueries({ queryKey: ['qa-ws', 'history'] });
      }
    }

    setFeedback(
      `${runCode} finished in ${totalMs}ms: ${passedCnt} Passed, ${failedCnt} Failed, ${blockedCnt} Blocked/Manual, ${disabledCnt} Disabled.`,
    );
  };

  const handleCleanupQaData = async () => {
    setFeedback(null);
    const { data, error } = await client.rpc('cleanup_qa_simulation_data', { p_prefix: 'QA-' });
    setFeedback(
      error
        ? error.message
        : `Safe QA cleanup finished (only QA-* records): ${JSON.stringify(data)}`,
    );
  };

  const exportJsonReport = () => {
    const payload = {
      runCode: lastRunCode,
      environment: environmentLabel,
      executedAt: lastExecutedAt,
      summary,
      results: allResults,
      coverageMatrix: coverageRows,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `oorulo-qa-report-${lastRunCode}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportCsvReport = () => {
    const csv = formatQaReportCsv(lastRunCode, environmentLabel, allResults);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `oorulo-qa-report-${lastRunCode}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const rolesList: readonly OoruLoRoleCode[] = [
    'CUSTOMER',
    'SUPER_ADMIN',
    'ADMIN',
    'OPERATIONS_MANAGER',
    'CATALOG_MANAGER',
    'INVENTORY_MANAGER',
    'WAREHOUSE_MANAGER',
    'PICKER_PACKER',
    'DELIVERY_SUPERVISOR',
    'DELIVERY_PARTNER',
    'CUSTOMER_SUPPORT',
    'FINANCE_MANAGER',
  ];

  return (
    <div className="space-y-4 pb-10">
      <WorkspaceHeader
        title="Quality Assurance → Workflow Simulation"
        subtitle="Real-world cross-role verification, DB/RLS probes, geocoding tolerance & coverage matrix"
        badgeText="Super Admin QA"
      />

      {/* Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3.5">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={running}
            onClick={() => void executeBatch(QA_SCENARIOS, 'ALL_22_SUITES')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? `Running ${runningScenarioId ?? ''}...` : 'Run All Tests'}
          </button>
          <button
            type="button"
            disabled={running || summary.failed === 0}
            onClick={() =>
              void executeBatch(
                QA_SCENARIOS.filter((s) => resultsById[s.id]?.status === 'FAILED'),
                'FAILED_RETEST',
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 disabled:opacity-40"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Run Failed ({summary.failed})
          </button>
          <button
            type="button"
            onClick={() => void handleCleanupQaData()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clean QA Data
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-800">
            Env: {environmentLabel}
          </span>
          <button
            type="button"
            disabled={allResults.length === 0}
            onClick={exportJsonReport}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            disabled={allResults.length === 0}
            onClick={exportCsvReport}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Overview KPI Grid */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold text-slate-500">Scenarios</p>
          <p className="text-lg font-extrabold text-slate-900">{summary.total}</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-white p-3">
          <p className="text-[11px] font-semibold text-slate-500">Passed ({summary.passRate}%)</p>
          <p className="text-lg font-extrabold text-emerald-700">{summary.passed}</p>
        </div>
        <div className="rounded-2xl border border-rose-200 bg-white p-3">
          <p className="text-[11px] font-semibold text-slate-500">Failed</p>
          <p className="text-lg font-extrabold text-rose-600">{summary.failed}</p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-white p-3">
          <p className="text-[11px] font-semibold text-slate-500">Blocked / Manual</p>
          <p className="text-lg font-extrabold text-amber-700">{summary.blocked}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold text-slate-500">Crit / High Defects</p>
          <p className="text-lg font-extrabold text-slate-900">
            {summary.criticalDefects} / {summary.highDefects}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold text-slate-500">Duration / Regress</p>
          <p className="text-sm font-extrabold text-slate-900">
            {totalDurationMs}ms • {summary.regressionFailures} reg
          </p>
          <p className="truncate text-[10px] text-slate-400">
            {lastExecutedAt ? new Date(lastExecutedAt).toLocaleTimeString('en-IN') : 'Not run yet'}
          </p>
        </div>
      </div>

      {feedback ? (
        <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
          {feedback}
        </p>
      ) : null}

      {/* Navigation Tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {[
          { id: 'categories' as const, label: `22 Workflow Suites (${QA_CATEGORIES.length})`, icon: Layers },
          { id: 'scenarios' as const, label: `Scenarios & Inspector (${filteredScenarios.length})`, icon: FlaskConical },
          { id: 'matrix' as const, label: 'Coverage Matrix', icon: Activity },
          { id: 'history' as const, label: `Execution History (${historyQuery.data?.length ?? 0})`, icon: Clock },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
                tab === t.id
                  ? 'bg-emerald-600 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Filters */}
      {tab === 'scenarios' ? (
        <div className="grid grid-cols-1 gap-2 rounded-2xl border border-slate-200 bg-white p-3 sm:grid-cols-5">
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Filter by ID or title..."
            className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
          />
          <select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
          >
            <option value="ALL">All 22 Categories</option>
            {QA_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.index}. {c.name}
              </option>
            ))}
          </select>
          <select
            value={filterRole}
            onChange={(e) => setFilterRole(e.target.value)}
            className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
          >
            <option value="ALL">All 12 Roles</option>
            {rolesList.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
          >
            <option value="ALL">All Statuses</option>
            <option value="PASSED">PASSED</option>
            <option value="FAILED">FAILED</option>
            <option value="BLOCKED">BLOCKED</option>
            <option value="MANUAL_REQUIRED">MANUAL_REQUIRED</option>
            <option value="DISABLED">DISABLED</option>
            <option value="NOT_RUN">NOT_RUN</option>
          </select>
          <select
            value={filterSeverity}
            onChange={(e) => setFilterSeverity(e.target.value)}
            className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
          >
            <option value="ALL">All Severities</option>
            {(['CRITICAL', 'HIGH', 'MEDIUM'] as readonly QaSeverity[]).map((sev) => (
              <option key={sev} value={sev}>
                {sev}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {/* TAB 1: 22 Workflow Categories */}
      {tab === 'categories' ? (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {QA_CATEGORIES.map((cat) => {
            const catScenarios = QA_SCENARIOS.filter((s) => s.categoryId === cat.id);
            const catResults = catScenarios.map((s) => resultsById[s.id]).filter(Boolean);
            const catFailed = catResults.filter((r) => r?.status === 'FAILED').length;
            const catPassed = catResults.filter((r) => r?.status === 'PASSED').length;
            return (
              <div
                key={cat.id}
                className="flex items-start justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5"
              >
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-slate-900">
                    {cat.index}. {cat.name}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">{cat.description}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] font-bold">
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">
                      {catScenarios.length} scenario(s)
                    </span>
                    {catPassed > 0 ? (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">
                        {catPassed} Passed
                      </span>
                    ) : null}
                    {catFailed > 0 ? (
                      <span className="rounded-full bg-rose-50 px-2 py-0.5 text-rose-700">
                        {catFailed} Failed
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="flex shrink-0 flex-col gap-1.5">
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => void executeBatch(catScenarios, cat.id)}
                    className="rounded-xl bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100"
                  >
                    Run Suite
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFilterCategory(cat.id);
                      setTab('scenarios');
                    }}
                    className="rounded-xl border border-slate-200 px-3 py-1 text-[10px] font-semibold text-slate-600"
                  >
                    Details
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {/* TAB 2: Scenarios & Inspector */}
      {tab === 'scenarios' ? (
        <div className="space-y-2.5">
          {filteredScenarios.map((sc) => {
            const isDisabled = Boolean(disabledIds[sc.id]);
            const res = resultsById[sc.id];
            const displayStatus: QaRunStatus | 'NOT_RUN' = isDisabled
              ? 'DISABLED'
              : (res?.status ?? 'NOT_RUN');
            const expanded = Boolean(expandedIds[sc.id]);

            return (
              <div key={sc.id} className="rounded-2xl border border-slate-200 bg-white p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                        {sc.id}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                        {sc.role}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          sc.severity === 'CRITICAL'
                            ? 'bg-rose-50 text-rose-700'
                            : sc.severity === 'HIGH'
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {sc.severity}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                          displayStatus === 'NOT_RUN'
                            ? 'border-slate-200 bg-slate-50 text-slate-500'
                            : STATUS_BADGE[displayStatus]
                        }`}
                      >
                        {displayStatus}
                      </span>
                      {res ? (
                        <span className="text-[10px] text-slate-400">{res.durationMs}ms</span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-xs font-extrabold text-slate-900">{sc.title}</p>
                    {res ? (
                      <p className="mt-0.5 text-[11px] text-slate-600">{res.actualResult}</p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void toggleScenarioEnabled(sc.id)}
                      className={`rounded-xl px-2.5 py-1 text-[10px] font-bold ${
                        isDisabled
                          ? 'bg-slate-200 text-slate-700'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {isDisabled ? 'Enable' : 'Disable'}
                    </button>
                    <button
                      type="button"
                      disabled={running}
                      onClick={() => void executeBatch([sc], sc.id)}
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-2.5 py-1 text-[10px] font-bold text-white disabled:opacity-50"
                    >
                      <Play className="h-3 w-3" />
                      {res ? 'Re-run' : 'Run'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedIds((prev) => ({ ...prev, [sc.id]: !prev[sc.id] }))
                      }
                      className="rounded-xl border border-slate-200 p-1 text-slate-600"
                      aria-label={`Inspect ${sc.id}`}
                    >
                      {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>

                {expanded ? (
                  <div className="mt-3 space-y-2 border-t border-slate-100 pt-3 text-[11px] text-slate-700">
                    <div>
                      <p className="font-bold text-slate-900">Execution Steps:</p>
                      <ol className="list-decimal pl-4">
                        {sc.steps.map((step, i) => (
                          <li key={i}>{step}</li>
                        ))}
                      </ol>
                    </div>
                    <p>
                      <strong>Expected Result:</strong> {sc.expectedResult}
                    </p>
                    <p>
                      <strong>Actual Result:</strong> {res?.actualResult ?? 'Not executed yet'}
                    </p>
                    <p>
                      <strong>Database Verification:</strong> {res?.dbVerification ?? 'Pending execution'}
                    </p>
                    <p>
                      <strong>Realtime Verification:</strong> {res?.realtimeVerification ?? 'Pending execution'}
                    </p>
                    {res?.failureReason ? (
                      <p className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-rose-800">
                        <strong>Failure Reason:</strong> {res.failureReason}
                      </p>
                    ) : null}
                    <p className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-slate-700">
                      <strong>Recommended Fix:</strong> {sc.recommendedFix}
                    </p>
                    {res?.logs ? (
                      <pre className="max-h-32 overflow-x-auto rounded-lg bg-slate-900 p-2 font-mono text-[10px] text-emerald-300">
                        {res.logs}
                      </pre>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {/* TAB 3: Workflow Coverage Matrix */}
      {tab === 'matrix' ? (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-extrabold text-slate-600">
              <tr>
                <th className="px-3.5 py-2.5">Workflow / Feature</th>
                <th className="px-2.5 py-2.5">UI</th>
                <th className="px-2.5 py-2.5">Backend</th>
                <th className="px-2.5 py-2.5">DB</th>
                <th className="px-2.5 py-2.5">Cross-Role</th>
                <th className="px-2.5 py-2.5">Latest Test</th>
                <th className="px-3.5 py-2.5">Classification</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {coverageRows.map((row) => (
                <tr key={row.feature}>
                  <td className="px-3.5 py-2.5 font-bold text-slate-900">{row.feature}</td>
                  <td className="px-2.5 py-2.5">{row.ui}</td>
                  <td className="px-2.5 py-2.5">{row.backend}</td>
                  <td className="px-2.5 py-2.5">{row.db}</td>
                  <td className="px-2.5 py-2.5">{row.crossRole}</td>
                  <td className="px-2.5 py-2.5 font-mono text-[10px]">{row.testStatus}</td>
                  <td className="px-3.5 py-2.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        row.classification === 'IMPLEMENTED_AND_VERIFIED'
                          ? 'bg-emerald-50 text-emerald-700'
                          : row.classification === 'IMPLEMENTED_BUT_FAILING'
                            ? 'bg-rose-50 text-rose-700'
                            : row.classification === 'BLOCKED_BY_EXTERNAL_DEPENDENCY'
                              ? 'bg-amber-50 text-amber-800'
                              : row.classification === 'MANUAL_VERIFICATION_REQUIRED'
                                ? 'bg-sky-50 text-sky-700'
                                : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {row.classification === 'IMPLEMENTED_AND_VERIFIED' ? (
                        <CheckCircle2 className="h-3 w-3" />
                      ) : row.classification === 'IMPLEMENTED_BUT_FAILING' ? (
                        <XCircle className="h-3 w-3" />
                      ) : row.classification === 'BLOCKED_BY_EXTERNAL_DEPENDENCY' ? (
                        <ShieldAlert className="h-3 w-3" />
                      ) : (
                        <AlertTriangle className="h-3 w-3" />
                      )}
                      {row.classification}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {/* TAB 4: Execution History */}
      {tab === 'history' ? (
        <div className="space-y-2">
          {historyQuery.isLoading ? (
            <CardListSkeleton label="Loading execution history…" count={4} rows={2} />
          ) : (historyQuery.data ?? []).length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
              No QA execution history saved yet. Tap <strong>Run All Tests</strong> to record a run.
            </div>
          ) : (
            (historyQuery.data ?? []).map((h) => (
              <div
                key={h.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3.5 text-xs"
              >
                <div>
                  <p className="font-extrabold text-slate-900">
                    {h.run_code} • <span className="font-normal text-slate-500">{h.environment}</span>
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {new Date(h.started_at).toLocaleString('en-IN')} • {h.duration_ms}ms
                  </p>
                </div>
                <div className="flex gap-1.5 text-[10px] font-bold">
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">
                    {h.passed_count} Passed
                  </span>
                  <span className="rounded-full bg-rose-50 px-2 py-0.5 text-rose-700">
                    {h.failed_count} Failed
                  </span>
                  <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-700">
                    {h.blocked_count} Blocked
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
