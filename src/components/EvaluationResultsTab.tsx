import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Play,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { AttemptAiInsightsSection } from './AttemptAiInsightsSection.tsx';
import { authFetch } from '../lib/firebase.ts';
import type {
  ApiErrorResponse,
  AssessmentEvaluationsListResponse,
  AttemptEvaluationDto,
  CodingQuestionEvaluationDto,
  ExecutionProvidersStatusResponse,
  McqQuestionEvaluationDto,
  ScoringWeightsConfig,
} from '../shared/types.ts';

interface EvaluationResultsTabProps {
  organizationId: string;
  assessmentId: string;
  canWriteConfig: boolean;
  canRunEvaluation: boolean;
}

export function EvaluationResultsTab({
  organizationId,
  assessmentId,
  canWriteConfig,
  canRunEvaluation,
}: EvaluationResultsTabProps) {
  const [data, setData] = useState<AssessmentEvaluationsListResponse | null>(null);
  const [providers, setProviders] = useState<ExecutionProvidersStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAttemptId, setBusyAttemptId] = useState<string | null>(null);
  const [savingWeights, setSavingWeights] = useState(false);
  const [showAuditMatrix, setShowAuditMatrix] = useState(false);
  const [selectedEvaluation, setSelectedEvaluation] = useState<AttemptEvaluationDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [weights, setWeights] = useState<ScoringWeightsConfig>({
    correctnessWeight: 100,
    codeQualityWeight: 0,
    efficiencyWeight: 0,
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [evalRes, provRes] = await Promise.all([
        authFetch(`/api/organizations/${organizationId}/assessments/${assessmentId}/evaluations`),
        authFetch('/api/execution/providers'),
      ]);

      const evalBody = (await evalRes.json()) as
        | AssessmentEvaluationsListResponse
        | ApiErrorResponse;
      if (!evalRes.ok) {
        throw new Error('error' in evalBody ? evalBody.error.message : 'Unable to load evaluations.');
      }
      const list = evalBody as AssessmentEvaluationsListResponse;
      setData(list);
      setWeights(list.scoringConfig);

      if (provRes.ok) {
        const provBody = (await provRes.json()) as ExecutionProvidersStatusResponse;
        setProviders(provBody);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load evaluation data.');
    } finally {
      setLoading(false);
    }
  }, [organizationId, assessmentId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveWeights = async (e: FormEvent) => {
    e.preventDefault();
    setSavingWeights(true);
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch(
        `/api/organizations/${organizationId}/assessments/${assessmentId}/scoring-config`,
        {
          method: 'PUT',
          body: JSON.stringify({
            correctnessWeight: Number(weights.correctnessWeight),
            codeQualityWeight: Number(weights.codeQualityWeight),
            efficiencyWeight: Number(weights.efficiencyWeight),
          }),
        },
      );
      const body = (await res.json()) as { scoringConfig: ScoringWeightsConfig } | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to save scoring weights.');
      }
      setWeights((body as { scoringConfig: ScoringWeightsConfig }).scoringConfig);
      setNotice('Objective scoring component weights saved.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save scoring weights.');
    } finally {
      setSavingWeights(false);
    }
  };

  const handleEvaluate = async (attemptId: string, executionMode: 'default' | 'mock') => {
    setBusyAttemptId(attemptId);
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch(
        `/api/organizations/${organizationId}/assessments/${assessmentId}/attempts/${attemptId}/evaluate`,
        {
          method: 'POST',
          body: JSON.stringify({ executionMode }),
        },
      );
      const body = (await res.json()) as { evaluation: AttemptEvaluationDto } | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Evaluation could not be completed.');
      }
      const evaluation = (body as { evaluation: AttemptEvaluationDto }).evaluation;
      setSelectedEvaluation(evaluation);
      setNotice(
        evaluation.isMock
          ? 'MOCK simulation completed — NOT genuine code execution. Official score remains blank.'
          : 'Deterministic MCQ evaluation completed.',
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to evaluate attempt.');
    } finally {
      setBusyAttemptId(null);
    }
  };

  if (loading || !data) {
    return (
      <div className="hover-card p-8 border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] text-xs text-ink-muted flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
        <span>Loading evaluation records...</span>
      </div>
    );
  }

  const isCoding = data.roundType === 'AI_CODING';
  const weightSum =
    Number(weights.correctnessWeight) +
    Number(weights.codeQualityWeight) +
    Number(weights.efficiencyWeight);

  return (
    <div className="space-y-6">
      {error && (
        <div
          role="alert"
          className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300"
        >
          {notice}
        </div>
      )}

      {/* Execution provider boundary status banner */}
      <section className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-ink-primary">
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
              <span>
                {data.executionStatus.realProviderConfigured
                  ? 'Isolated execution sandbox connected'
                  : 'Real code execution sandbox not configured'}
              </span>
            </div>
            <p className="text-xs text-ink-secondary leading-relaxed max-w-3xl">
              {data.executionStatus.blockerSummary} Untrusted candidate code is never executed
              inside the Node.js application server.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowAuditMatrix((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-border-subtle bg-canvas hover:bg-surface-elevated text-ink-primary cursor-pointer"
            >
              <span>Provider audit</span>
              {showAuditMatrix ? (
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-border-subtle bg-canvas hover:bg-surface-elevated text-ink-secondary hover:text-ink-primary cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {showAuditMatrix && providers && (
          <div className="border-t border-border-subtle pt-4 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="rounded-md border border-border-subtle bg-canvas p-3.5 space-y-1.5">
                <h3 className="font-semibold text-ink-primary">Mandatory isolation requirements</h3>
                <ul className="space-y-1 text-ink-secondary list-disc pl-4">
                  {providers.securityRequirements.map((req) => (
                    <li key={req}>{req}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-md border border-border-subtle bg-canvas p-3.5 space-y-1.5">
                <h3 className="font-semibold text-ink-primary">Configured adapter state</h3>
                <p className="text-ink-secondary font-mono text-[11px]">
                  Default mode: {providers.defaultMode} · Real provider:{' '}
                  {providers.realProviderConfigured ? 'YES' : 'NO'} · In-process execution: BLOCKED
                </p>
                <p className="text-ink-secondary">
                  Mock simulation is {providers.mockAvailableInDev ? 'available strictly for dev/test' : 'disabled in production'} and
                  never contributes to official correctness scores.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto border border-border-subtle rounded-md bg-canvas">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-border-subtle text-ink-muted font-medium">
                    <th className="py-2.5 px-3">Provider</th>
                    <th className="py-2.5 px-3">Free tier / API</th>
                    <th className="py-2.5 px-3">Commercial terms</th>
                    <th className="py-2.5 px-3">Isolation &amp; limits</th>
                    <th className="py-2.5 px-3">Verdict</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {providers.auditMatrix.map((entry) => (
                    <tr key={entry.id}>
                      <td className="py-2.5 px-3 align-top">
                        <div className="font-medium text-ink-primary">{entry.name}</div>
                        <div className="text-[11px] text-ink-muted">
                          Key required: {entry.apiKeyRequired ? 'Yes' : 'No'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 align-top text-ink-secondary max-w-[200px]">
                        <div>{entry.apiAvailability}</div>
                        <div className="text-[11px] text-ink-muted mt-0.5">{entry.freeTierLimits}</div>
                      </td>
                      <td className="py-2.5 px-3 align-top text-ink-secondary max-w-[220px]">
                        {entry.termsAndCommercialUse}
                      </td>
                      <td className="py-2.5 px-3 align-top text-ink-secondary max-w-[240px]">
                        <div>{entry.securityModel}</div>
                        <div className="text-[11px] text-ink-muted mt-0.5">
                          {entry.networkIsolation} · {entry.limitsSummary}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 align-top font-mono text-[11px] whitespace-nowrap">
                        <span
                          className={
                            entry.verdict === 'REQUIRES_KEY_AND_AUDIT'
                              ? 'text-amber-300'
                              : 'text-ink-muted'
                          }
                        >
                          {entry.verdict}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Configurable scoring component weights (strictly keeping AI review separate) */}
      {isCoding && (
        <form
          onSubmit={handleSaveWeights}
          className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-5 space-y-4"
        >
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-ink-primary">Scoring component weights</h2>
            <p className="text-xs text-ink-muted">
              Weights must sum to 100%. Only verified execution evidence populates Correctness;
              AI-generated Code Quality and Efficiency assessments remain strictly separate.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <div className="space-y-1">
              <label htmlFor="w-correctness" className="block text-[11px] text-ink-secondary">
                Correctness (%)
              </label>
              <input
                id="w-correctness"
                type="number"
                min={0}
                max={100}
                step={1}
                disabled={!canWriteConfig}
                value={weights.correctnessWeight}
                onChange={(e) =>
                  setWeights((prev) => ({ ...prev, correctnessWeight: Number(e.target.value) }))
                }
                className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-md border border-border-subtle bg-canvas text-ink-primary disabled:opacity-60"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="w-quality" className="block text-[11px] text-ink-secondary">
                Code quality — AI (%)
              </label>
              <input
                id="w-quality"
                type="number"
                min={0}
                max={100}
                step={1}
                disabled={!canWriteConfig}
                value={weights.codeQualityWeight}
                onChange={(e) =>
                  setWeights((prev) => ({ ...prev, codeQualityWeight: Number(e.target.value) }))
                }
                className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-md border border-border-subtle bg-canvas text-ink-primary disabled:opacity-60"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="w-efficiency" className="block text-[11px] text-ink-secondary">
                Efficiency — AI (%)
              </label>
              <input
                id="w-efficiency"
                type="number"
                min={0}
                max={100}
                step={1}
                disabled={!canWriteConfig}
                value={weights.efficiencyWeight}
                onChange={(e) =>
                  setWeights((prev) => ({ ...prev, efficiencyWeight: Number(e.target.value) }))
                }
                className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-md border border-border-subtle bg-canvas text-ink-primary disabled:opacity-60"
              />
            </div>
            <div className="flex items-center gap-2">
              {canWriteConfig && (
                <button
                  type="submit"
                  disabled={savingWeights || Math.abs(weightSum - 100) > 0.01}
                  className="px-4 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {savingWeights ? 'Saving...' : 'Save weights'}
                </button>
              )}
              <span className="text-[11px] font-mono tabular-nums text-ink-muted">
                Sum: {weightSum}%
              </span>
            </div>
          </div>
        </form>
      )}

      {/* Candidate attempts evaluation table */}
      <section className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] overflow-x-auto">
        <div className="px-5 py-4 border-b border-border-subtle">
          <h2 className="text-sm font-semibold text-ink-primary">
            {isCoding ? 'Coding attempt evaluation status' : 'Deterministic MCQ evaluations'}
          </h2>
          <p className="text-xs text-ink-muted mt-0.5">
            {isCoding
              ? 'Official correctness scores require a verified live execution sandbox.'
              : 'Correct answer keys are read strictly on the backend from immutable published snapshots.'}
          </p>
        </div>

        {data.attempts.length === 0 ? (
          <div className="p-6 text-xs text-ink-muted">No candidate attempts assigned yet.</div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-border-subtle text-ink-muted font-medium">
                <th className="py-3 px-4">Candidate</th>
                <th className="py-3 px-4">Attempt</th>
                <th className="py-3 px-4">Evaluation</th>
                <th className="py-3 px-4 text-right">Score</th>
                <th className="py-3 px-4 text-right">Accuracy</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {data.attempts.map((row) => {
                const finished =
                  row.attemptStatus === 'SUBMITTED' || row.attemptStatus === 'EXPIRED';
                const ev = row.evaluation;
                const isBusy = busyAttemptId === row.attemptId;

                return (
                  <tr
                    key={row.attemptId}
                    className="hover-row"
                  >
                    <td className="py-3 px-4">
                      <div className="font-medium text-ink-primary">
                        {row.candidateDisplayName || row.candidateEmail}
                      </div>
                      {row.candidateDisplayName && (
                        <div className="text-[11px] text-ink-muted">{row.candidateEmail}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-ink-secondary">
                      <div>{row.attemptStatus}</div>
                      {isCoding && (
                        <div className="text-ink-muted">
                          {row.codingSubmissionCount} submission
                          {row.codingSubmissionCount === 1 ? '' : 's'}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px]">
                      {!ev ? (
                        <span className="text-ink-muted">AWAITING_EVALUATION</span>
                      ) : ev.isMock ? (
                        <span className="text-amber-300">MOCK (NOT REAL EXECUTION)</span>
                      ) : (
                        <span className="text-emerald-400">DETERMINISTIC</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-ink-primary">
                      {!ev ? (
                        '—'
                      ) : ev.isMock ? (
                        <span className="text-amber-300">
                          Sim {ev.simulatedScorePreview ?? 0} / {ev.maxScore}
                        </span>
                      ) : (
                        <span>
                          {ev.scoreEarned ?? 0} / {ev.maxScore}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-ink-secondary">
                      {!ev || ev.accuracyPercent === null ? '—' : `${ev.accuracyPercent}%`}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {ev && (
                          <button
                            type="button"
                            onClick={() => setSelectedEvaluation(ev)}
                            className="px-2.5 py-1 text-[11px] font-medium rounded border border-border-subtle bg-canvas hover:bg-surface-elevated text-ink-primary cursor-pointer"
                          >
                            Breakdown
                          </button>
                        )}
                        {canRunEvaluation && finished && !isCoding && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleEvaluate(row.attemptId, 'default')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded bg-accent hover:bg-accent-hover text-accent-ink disabled:opacity-60 cursor-pointer"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                            ) : (
                              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                            )}
                            <span>{ev ? 'Re-score' : 'Evaluate MCQ'}</span>
                          </button>
                        )}
                        {canRunEvaluation &&
                          finished &&
                          isCoding &&
                          data.executionStatus.mockAvailableInDev && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleEvaluate(row.attemptId, 'mock')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-200 disabled:opacity-60 cursor-pointer"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                              ) : (
                                <Play className="w-3 h-3" aria-hidden="true" />
                              )}
                              <span>Run MOCK</span>
                            </button>
                          )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      {/* Detailed breakdown panel */}
      {selectedEvaluation && (
        <section className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-ink-primary">Evaluation breakdown</h3>
                {selectedEvaluation.isMock && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono rounded bg-amber-500/15 border border-amber-500/30 text-amber-200">
                    <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                    MOCK — NOT REAL EXECUTION
                  </span>
                )}
              </div>
              <p className="text-xs text-ink-muted font-mono tabular-nums">
                Authority: {selectedEvaluation.authority} · AI quality review:{' '}
                {selectedEvaluation.aiQualityStatus}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedEvaluation(null)}
              className="text-xs text-ink-secondary hover:text-ink-primary cursor-pointer"
            >
              Close breakdown
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            <div className="rounded border border-border-subtle bg-canvas p-3">
              <div className="text-[11px] text-ink-muted">
                {selectedEvaluation.isMock ? 'Simulated preview' : 'Total score'}
              </div>
              <div className="text-base font-mono tabular-nums text-ink-primary mt-0.5">
                {selectedEvaluation.isMock
                  ? `${selectedEvaluation.simulatedScorePreview ?? 0} / ${selectedEvaluation.maxScore}`
                  : `${selectedEvaluation.scoreEarned ?? 0} / ${selectedEvaluation.maxScore}`}
              </div>
            </div>
            <div className="rounded border border-border-subtle bg-canvas p-3">
              <div className="text-[11px] text-ink-muted">Correct</div>
              <div className="text-base font-mono tabular-nums text-emerald-400 mt-0.5">
                {selectedEvaluation.correctCount}
              </div>
            </div>
            <div className="rounded border border-border-subtle bg-canvas p-3">
              <div className="text-[11px] text-ink-muted">Incorrect</div>
              <div className="text-base font-mono tabular-nums text-red-400 mt-0.5">
                {selectedEvaluation.incorrectCount}
              </div>
            </div>
            <div className="rounded border border-border-subtle bg-canvas p-3">
              <div className="text-[11px] text-ink-muted">Unanswered</div>
              <div className="text-base font-mono tabular-nums text-ink-secondary mt-0.5">
                {selectedEvaluation.unansweredCount}
              </div>
            </div>
            <div className="rounded border border-border-subtle bg-canvas p-3">
              <div className="text-[11px] text-ink-muted">Accuracy</div>
              <div className="text-base font-mono tabular-nums text-ink-primary mt-0.5">
                {selectedEvaluation.accuracyPercent === null
                  ? '—'
                  : `${selectedEvaluation.accuracyPercent}%`}
              </div>
            </div>
          </div>

          {selectedEvaluation.topicBreakdown.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-ink-primary">Topic-wise performance</h4>
              <div className="overflow-x-auto border border-border-subtle rounded-md bg-canvas">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-border-subtle text-ink-muted font-medium">
                      <th className="py-2 px-3">Topic</th>
                      <th className="py-2 px-3 text-right">Questions</th>
                      <th className="py-2 px-3 text-right">Correct</th>
                      <th className="py-2 px-3 text-right">Incorrect</th>
                      <th className="py-2 px-3 text-right">Unanswered</th>
                      <th className="py-2 px-3 text-right">Accuracy</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle font-mono tabular-nums">
                    {selectedEvaluation.topicBreakdown.map((t) => (
                      <tr key={t.topic}>
                        <td className="py-2 px-3 font-sans text-ink-primary">{t.topic}</td>
                        <td className="py-2 px-3 text-right text-ink-secondary">{t.total}</td>
                        <td className="py-2 px-3 text-right text-emerald-400">{t.correct}</td>
                        <td className="py-2 px-3 text-right text-red-400">{t.incorrect}</td>
                        <td className="py-2 px-3 text-right text-ink-muted">{t.unanswered}</td>
                        <td className="py-2 px-3 text-right text-ink-primary">
                          {t.accuracyPercent}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {selectedEvaluation.roundType === 'MCQ' ? (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-ink-primary">Per-question results</h4>
              <div className="overflow-x-auto border border-border-subtle rounded-md bg-canvas">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-border-subtle text-ink-muted font-medium">
                      <th className="py-2 px-3">Question</th>
                      <th className="py-2 px-3">Topic</th>
                      <th className="py-2 px-3">Result</th>
                      <th className="py-2 px-3 text-right">Marks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {(selectedEvaluation.questionResults as McqQuestionEvaluationDto[]).map((q) => (
                      <tr key={q.questionId}>
                        <td className="py-2 px-3 text-ink-primary">{q.title}</td>
                        <td className="py-2 px-3 text-ink-secondary">{q.topic}</td>
                        <td className="py-2 px-3 font-mono text-[11px]">
                          <span
                            className={
                              q.status === 'CORRECT'
                                ? 'text-emerald-400'
                                : q.status === 'INCORRECT'
                                  ? 'text-red-400'
                                  : 'text-ink-muted'
                            }
                          >
                            {q.status}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-ink-primary">
                          {q.earnedMarks} / {q.marks}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-ink-primary">Coding question results</h4>
              {(selectedEvaluation.questionResults as CodingQuestionEvaluationDto[]).map((q) => (
                <div
                  key={q.questionId}
                  className="rounded-md border border-border-subtle bg-canvas p-4 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-medium text-ink-primary">
                      {q.title}{' '}
                      <span className="font-mono text-[11px] text-ink-muted">
                        ({q.language ?? 'unsubmitted'}
                        {q.submissionVersion ? ` · v${q.submissionVersion}` : ''})
                      </span>
                    </div>
                    <div className="font-mono tabular-nums text-[11px] text-ink-secondary">
                      {q.passedTests}/{q.totalTests} tests ·{' '}
                      {q.isMock
                        ? `MOCK preview ${q.simulatedScorePreview ?? 0}/${q.maxMarks}`
                        : q.correctnessScore !== null
                          ? `${q.correctnessScore}/${q.maxMarks}`
                          : 'Awaiting live sandbox'}
                    </div>
                  </div>
                  {q.testCaseResults.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {q.testCaseResults.map((tc) => (
                        <span
                          key={`${q.questionId}-${tc.orderIndex}`}
                          className={`px-2 py-0.5 rounded border font-mono text-[10px] ${
                            tc.passed
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                              : 'border-red-500/30 bg-red-500/10 text-red-300'
                          }`}
                        >
                          {tc.visibility} #{tc.orderIndex + 1}: {tc.status} (w{tc.weight})
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          <AttemptAiInsightsSection
            organizationId={organizationId}
            attemptId={selectedEvaluation.attemptId}
            roundType={selectedEvaluation.roundType}
          />
        </section>
      )}
    </div>
  );
}
