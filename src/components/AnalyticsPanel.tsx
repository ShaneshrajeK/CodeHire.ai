import { useCallback, useEffect, useState } from 'react';
import { BarChart3, Loader2, RefreshCw } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { ApiErrorResponse, OrganizationAnalyticsResponse } from '../shared/types.ts';

interface AnalyticsPanelProps {
  organizationId: string;
}

export function AnalyticsPanel({ organizationId }: AnalyticsPanelProps) {
  const [data, setData] = useState<OrganizationAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch(`/api/organizations/${organizationId}/analytics`);
      const body = (await res.json()) as OrganizationAnalyticsResponse | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to load analytics.');
      }
      setData(body as OrganizationAnalyticsResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load analytics.');
    } finally {
      setLoading(false);
    }
  }, [organizationId]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  if (loading && !data) {
    return (
      <div className="hover-card p-8 border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] text-xs text-ink-muted flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
        <span>Computing live organization analytics...</span>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="space-y-4">
        <div
          role="alert"
          className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300"
        >
          {error ?? 'Analytics unavailable.'}
        </div>
        <button
          type="button"
          onClick={() => void loadAnalytics()}
          className="px-3 py-1.5 text-xs font-medium rounded-md border border-border-subtle bg-surface hover:bg-surface-elevated text-ink-primary cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  const maxBucket = Math.max(1, ...data.scoreDistribution.map((b) => b.count));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold text-ink-primary flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-accent" aria-hidden="true" />
            <span>Recruiter Analytics</span>
          </h1>
          <p className="text-xs text-ink-secondary max-w-2xl leading-relaxed">
            Computed directly from live PostgreSQL records for this organization. Score
            distributions include only authoritative deterministic evaluations — mock simulations
            are tracked separately and never mixed into averages.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAnalytics()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-border-subtle bg-surface hover:bg-surface-elevated text-ink-secondary hover:text-ink-primary cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      {/* Overview KPI strip */}
      <section className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3 text-xs">
        <div className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-4">
          <div className="text-[11px] text-ink-muted">Total assessments</div>
          <div className="text-2xl font-semibold metric-num text-ink-primary mt-1">
            {data.overview.totalAssessments}
          </div>
          <div className="text-[11px] font-mono text-ink-muted mt-1.5">
            {data.overview.codingAssessments} coding · {data.overview.mcqAssessments} MCQ
          </div>
        </div>
        <div className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-4">
          <div className="text-[11px] font-medium text-ink-muted">Published</div>
          <div className="text-2xl font-semibold metric-num text-accent mt-1">
            {data.overview.publishedAssessments}
          </div>
          <div className="text-[11px] font-mono text-ink-muted mt-1.5">
            {data.overview.draftAssessments} draft · {data.overview.archivedAssessments} archived
          </div>
        </div>
        <div className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-4">
          <div className="text-[11px] font-medium text-ink-muted">Invitations</div>
          <div className="text-2xl font-semibold metric-num text-ink-primary mt-1">
            {data.overview.totalInvitations}
          </div>
          <div className="text-[11px] font-mono text-ink-muted mt-1.5">
            {data.overview.acceptedInvitations} accepted · {data.overview.pendingInvitations} pending
          </div>
        </div>
        <div className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-4">
          <div className="text-[11px] font-medium text-ink-muted">Participation rate</div>
          <div className="text-2xl font-semibold metric-num text-ink-primary mt-1">
            {data.overview.participationRatePercent}%
          </div>
          <div className="text-[11px] font-mono text-ink-muted mt-1.5">
            {data.overview.totalAttempts} assigned attempts
          </div>
        </div>
        <div className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-4">
          <div className="text-[11px] font-medium text-ink-muted">Completion rate</div>
          <div className="text-2xl font-semibold metric-num text-ink-primary mt-1">
            {data.overview.completionRatePercent}%
          </div>
          <div className="text-[11px] font-mono text-ink-muted mt-1.5">
            {data.overview.completedAttempts + data.overview.expiredAttempts} finished ·{' '}
            {data.overview.activeAttempts} active
          </div>
        </div>
      </section>

      {/* Coding vs MCQ summaries + deterministic score distribution */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink-primary">AI Coding summary</h2>
            <span className="text-[11px] font-medium text-ink-muted">
              Live / awaiting
            </span>
          </div>
          <dl className="space-y-2 text-xs">
            <div className="flex justify-between">
              <dt className="text-ink-muted">Completed attempts</dt>
              <dd className="font-mono tabular-nums text-ink-primary">
                {data.codingSummary.completedAttempts} / {data.codingSummary.totalAttempts}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-muted">Saved submissions</dt>
              <dd className="font-mono tabular-nums text-ink-primary">
                {data.codingSummary.totalSubmissions}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-muted">Live-executed evaluations</dt>
              <dd className="font-mono tabular-nums text-emerald-400">
                {data.codingSummary.liveEvaluatedCount}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-muted">MOCK simulations (excluded)</dt>
              <dd className="font-mono tabular-nums text-amber-300">
                {data.codingSummary.mockEvaluatedCount}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-muted">Awaiting live sandbox</dt>
              <dd className="font-mono tabular-nums text-ink-secondary">
                {data.codingSummary.awaitingEvaluationCount}
              </dd>
            </div>
            <div className="flex justify-between border-t border-border-subtle pt-2">
              <dt className="text-ink-muted">Avg live score</dt>
              <dd className="font-mono tabular-nums text-ink-primary">
                {data.codingSummary.averageLiveScorePercent === null
                  ? 'Unavailable (no live sandbox)'
                  : `${data.codingSummary.averageLiveScorePercent}%`}
              </dd>
            </div>
          </dl>
        </div>

        <div className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink-primary">MCQ summary</h2>
            <span className="text-[11px] font-medium text-success">
              Deterministic
            </span>
          </div>
          <dl className="space-y-2 text-xs">
            <div className="flex justify-between">
              <dt className="text-ink-muted">Completed attempts</dt>
              <dd className="font-mono tabular-nums text-ink-primary">
                {data.mcqSummary.completedAttempts} / {data.mcqSummary.totalAttempts}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-muted">Evaluated deterministically</dt>
              <dd className="font-mono tabular-nums text-emerald-400">
                {data.mcqSummary.deterministicEvaluatedCount}
              </dd>
            </div>
            <div className="flex justify-between border-t border-border-subtle pt-2">
              <dt className="text-ink-muted">Average score</dt>
              <dd className="font-mono tabular-nums text-ink-primary">
                {data.mcqSummary.averageScorePercent === null
                  ? '—'
                  : `${data.mcqSummary.averageScorePercent}%`}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-muted">Average accuracy</dt>
              <dd className="font-mono tabular-nums text-ink-primary">
                {data.mcqSummary.averageAccuracyPercent === null
                  ? '—'
                  : `${data.mcqSummary.averageAccuracyPercent}%`}
              </dd>
            </div>
          </dl>
        </div>

        <div className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-ink-primary">Authoritative score distribution</h2>
          <p className="text-[11px] text-ink-muted">
            Deterministic non-mock attempts grouped by percentage earned.
          </p>
          <div className="space-y-2.5 pt-1">
            {data.scoreDistribution.map((b) => {
              const widthPct = b.count > 0 ? Math.max(6, Math.round((b.count / maxBucket) * 100)) : 0;
              return (
                <div key={b.label} className="space-y-1 text-[11px]">
                  <div className="flex justify-between font-mono tabular-nums">
                    <span className="text-ink-secondary">{b.label}</span>
                    <span className="text-ink-primary">{b.count}</span>
                  </div>
                  <div className="h-2 w-full rounded bg-canvas overflow-hidden">
                    <div
                      className="h-full bg-accent transition-all"
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Topic-wise performance */}
      <section className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] overflow-x-auto">
        <div className="px-5 py-4 border-b border-border-subtle">
          <h2 className="text-sm font-semibold text-ink-primary">Topic-wise performance</h2>
          <p className="text-xs text-ink-muted">
            Aggregated across authoritative deterministic evaluations only.
          </p>
        </div>
        {data.topicPerformance.length === 0 ? (
          <div className="p-6 text-xs text-ink-muted">
            No deterministic evaluations recorded yet — run MCQ scoring to populate topic breakdowns.
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-border-subtle text-ink-muted font-medium">
                <th className="py-2.5 px-4">Topic</th>
                <th className="py-2.5 px-4 text-right">Questions</th>
                <th className="py-2.5 px-4 text-right">Correct</th>
                <th className="py-2.5 px-4 text-right">Incorrect</th>
                <th className="py-2.5 px-4 text-right">Unanswered</th>
                <th className="py-2.5 px-4 text-right">Accuracy</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle font-mono tabular-nums">
              {data.topicPerformance.map((t) => (
                <tr key={t.topic}>
                  <td className="py-2.5 px-4 font-sans text-ink-primary">{t.topic}</td>
                  <td className="py-2.5 px-4 text-right text-ink-secondary">{t.totalQuestions}</td>
                  <td className="py-2.5 px-4 text-right text-emerald-400">{t.correct}</td>
                  <td className="py-2.5 px-4 text-right text-red-400">{t.incorrect}</td>
                  <td className="py-2.5 px-4 text-right text-ink-muted">{t.unanswered}</td>
                  <td className="py-2.5 px-4 text-right text-ink-primary">{t.accuracyPercent}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* Per-assessment breakdown */}
      <section className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] overflow-x-auto">
        <div className="px-5 py-4 border-b border-border-subtle">
          <h2 className="text-sm font-semibold text-ink-primary">Per-assessment metrics</h2>
        </div>
        {data.assessments.length === 0 ? (
          <div className="p-6 text-xs text-ink-muted">No assessments created yet.</div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-border-subtle text-ink-muted font-medium">
                <th className="py-2.5 px-4">Assessment</th>
                <th className="py-2.5 px-4">Type / Status</th>
                <th className="py-2.5 px-4 text-right">Invites</th>
                <th className="py-2.5 px-4 text-right">Completed</th>
                <th className="py-2.5 px-4 text-right">Completion</th>
                <th className="py-2.5 px-4 text-right">Avg score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {data.assessments.map((a) => (
                <tr key={a.assessmentId}>
                  <td className="py-2.5 px-4 font-medium text-ink-primary">{a.title}</td>
                  <td className="py-2.5 px-4 font-mono text-[11px] text-ink-secondary">
                    {a.type} · {a.status}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-ink-secondary">
                    {a.invitationsAccepted}/{a.invitationsSent}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-ink-primary">
                    {a.attemptsCompleted}/{a.attemptsStarted}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-ink-secondary">
                    {a.completionRatePercent}%
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-ink-primary">
                    {a.averageScorePercent !== null ? (
                      `${a.averageScorePercent}%`
                    ) : a.mockOnlyCount > 0 ? (
                      <span className="text-amber-300">MOCK only</span>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
