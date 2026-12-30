import { useCallback, useEffect, useState } from 'react';
import { FileText, Loader2, MessageSquareText, Sparkles } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  AICodeAnalysisDto,
  AIReportDto,
  ApiErrorResponse,
  AssessmentRoundType,
} from '../shared/types.ts';

interface AttemptAiInsightsSectionProps {
  organizationId: string;
  attemptId: string;
  roundType: AssessmentRoundType;
}

export function AttemptAiInsightsSection({
  organizationId,
  attemptId,
  roundType,
}: AttemptAiInsightsSectionProps) {
  const [analyses, setAnalyses] = useState<AICodeAnalysisDto[]>([]);
  const [reports, setReports] = useState<AIReportDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [provider, setProvider] = useState<'groq' | 'gemini'>('gemini');
  const [readyProviders, setReadyProviders] = useState<{ groq: boolean; gemini: boolean }>({
    groq: false,
    gemini: false,
  });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadInsights = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [insightsRes, statusRes] = await Promise.all([
        authFetch(`/api/organizations/${organizationId}/ai/attempts/${attemptId}/insights`),
        authFetch('/api/ai/status'),
      ]);
      if (insightsRes.ok) {
        const body = (await insightsRes.json()) as {
          analyses: AICodeAnalysisDto[];
          reports: AIReportDto[];
        };
        setAnalyses(body.analyses);
        setReports(body.reports);
      }
      if (statusRes.ok) {
        const st = (await statusRes.json()) as {
          primaryProvider: 'groq' | 'gemini';
          providers: Array<{ id: 'groq' | 'gemini'; apiKeyConfigured: boolean }>;
        };
        const groqOk = Boolean(st.providers.find((p) => p.id === 'groq')?.apiKeyConfigured);
        const geminiOk = Boolean(st.providers.find((p) => p.id === 'gemini')?.apiKeyConfigured);
        setReadyProviders({ groq: groqOk, gemini: geminiOk });
        if (st.primaryProvider === 'groq' && groqOk) setProvider('groq');
        else if (geminiOk) setProvider('gemini');
        else if (groqOk) setProvider('groq');
      }
    } catch {
      // Non-fatal: deterministic evaluation remains fully accessible
    } finally {
      setLoading(false);
    }
  }, [organizationId, attemptId]);

  useEffect(() => {
    void loadInsights();
  }, [loadInsights]);

  const runAction = async (
    actionKey: 'code-analysis' | 'candidate-feedback' | 'recruiter-report',
    label: string,
  ) => {
    setBusyAction(actionKey);
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch(
        `/api/organizations/${organizationId}/ai/attempts/${attemptId}/${actionKey}`,
        {
          method: 'POST',
          body: JSON.stringify({ provider }),
        },
      );
      const body = (await res.json()) as { cacheHit?: boolean } | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : `${label} failed.`);
      }
      setNotice(`${label} generated${body && 'cacheHit' in body && body.cacheHit ? ' (cached)' : ''}.`);
      await loadInsights();
    } catch (err) {
      setError(err instanceof Error ? err.message : `${label} could not be completed.`);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="border-t border-border-subtle pt-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h4 className="text-xs font-semibold text-ink-primary flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
            <span>AI qualitative commentary &amp; reports</span>
          </h4>
          <p className="text-[11px] text-ink-muted">
            Strictly supplementary — numeric scores above always come from deterministic backend logic.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="AI Provider for analysis"
            value={provider}
            onChange={(e) => setProvider(e.target.value as 'groq' | 'gemini')}
            className="px-2.5 py-1.5 text-[11px] rounded border border-border-subtle bg-canvas text-ink-primary"
          >
            <option value="gemini">
              Gemini · {readyProviders.gemini ? 'Ready' : 'Needs API key'}
            </option>
            <option value="groq">
              Groq Open-Weight · {readyProviders.groq ? 'Ready' : 'Needs API key'}
            </option>
          </select>

          {roundType === 'AI_CODING' && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runAction('code-analysis', 'Code & complexity analysis')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded border border-border-subtle bg-canvas hover:bg-surface-elevated text-ink-primary disabled:opacity-60 cursor-pointer"
            >
              {busyAction === 'code-analysis' ? (
                <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="w-3 h-3 text-accent" aria-hidden="true" />
              )}
              <span>Analyze code</span>
            </button>
          )}

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void runAction('candidate-feedback', 'Candidate feedback')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded border border-border-subtle bg-canvas hover:bg-surface-elevated text-ink-primary disabled:opacity-60 cursor-pointer"
          >
            {busyAction === 'candidate-feedback' ? (
              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
            ) : (
              <MessageSquareText className="w-3 h-3" aria-hidden="true" />
            )}
            <span>Candidate feedback</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void runAction('recruiter-report', 'Recruiter report')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded bg-accent hover:bg-accent-hover text-accent-ink disabled:opacity-60 cursor-pointer"
          >
            {busyAction === 'recruiter-report' ? (
              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
            ) : (
              <FileText className="w-3 h-3" aria-hidden="true" />
            )}
            <span>Recruiter report</span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="rounded border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-300">
          {notice}
        </div>
      )}

      {loading ? (
        <div className="text-[11px] text-ink-muted flex items-center gap-1.5">
          <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
          <span>Loading saved AI commentary...</span>
        </div>
      ) : (
        <div className="space-y-3">
          {analyses.map((a) => (
            <div
              key={a.id}
              className="rounded-md border border-border-subtle bg-canvas p-4 space-y-3 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-ink-primary">Code &amp; complexity analysis</span>
                <div className="flex items-center gap-2 font-mono text-[10px]">
                  <span
                    className={`px-2 py-0.5 rounded border ${
                      a.analysisBasis === 'EXECUTION_EVIDENCE'
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                        : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                    }`}
                  >
                    {a.analysisBasis === 'EXECUTION_EVIDENCE'
                      ? 'EXECUTION EVIDENCE'
                      : 'STATIC / SOURCE-BASED'}
                  </span>
                  <span className="text-ink-muted">
                    {a.provider}/{a.modelId} ({a.modelType})
                  </span>
                </div>
              </div>

              <p className="text-ink-secondary leading-relaxed">{a.codeAnalysis.summary}</p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
                <div className="p-3 rounded border border-border-subtle bg-surface space-y-1.5 text-ink-secondary">
                  <div className="font-semibold text-ink-primary">Qualitative review</div>
                  <div><span className="text-ink-muted">Readability:</span> {a.codeAnalysis.readability}</div>
                  <div><span className="text-ink-muted">Maintainability:</span> {a.codeAnalysis.maintainability}</div>
                  <div><span className="text-ink-muted">Naming &amp; modularity:</span> {a.codeAnalysis.modularityAndNaming}</div>
                  <div><span className="text-ink-muted">Error handling:</span> {a.codeAnalysis.errorHandling}</div>
                  <div><span className="text-ink-muted">Approach:</span> {a.codeAnalysis.algorithmicApproach}</div>
                  {a.codeAnalysis.potentialEdgeCases.length > 0 && (
                    <div>
                      <span className="text-ink-muted">Edge cases:</span>{' '}
                      {a.codeAnalysis.potentialEdgeCases.join(' · ')}
                    </div>
                  )}
                </div>
                <div className="p-3 rounded border border-border-subtle bg-surface space-y-1.5 text-ink-secondary">
                  <div className="font-semibold text-ink-primary">
                    Estimated complexity (not measured)
                  </div>
                  <div className="font-mono text-ink-primary">
                    Time: {a.complexityAnalysis.estimatedTimeComplexity} · Space:{' '}
                    {a.complexityAnalysis.estimatedSpaceComplexity}
                  </div>
                  <div>
                    <span className="text-ink-muted">Confidence:</span>{' '}
                    <span className="font-mono">{a.complexityAnalysis.confidence}</span>
                  </div>
                  <div>{a.complexityAnalysis.explanation}</div>
                  <div className="text-amber-200/90">{a.complexityAnalysis.uncertaintyNotes}</div>
                  {a.complexityAnalysis.optimizationSuggestions.length > 0 && (
                    <div>
                      <span className="text-ink-muted">Optimizations:</span>{' '}
                      {a.complexityAnalysis.optimizationSuggestions.join(' · ')}
                    </div>
                  )}
                </div>
              </div>
              <div className="text-[11px] text-amber-200/90 font-mono">
                {a.codeAnalysis.evidenceNote}
              </div>
            </div>
          ))}

          {reports.map((r) => {
            const n = r.aiNarrative;
            const isRecruiter = r.reportType === 'RECRUITER_REPORT';
            return (
              <div
                key={r.id}
                className="rounded-md border border-border-subtle bg-canvas p-4 space-y-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-ink-primary">
                    {isRecruiter ? 'Recruiter report (AI narrative)' : 'Candidate feedback (AI narrative)'}
                  </span>
                  <span className="font-mono text-[10px] text-ink-muted">
                    {r.provider}/{r.modelId} ({r.modelType})
                  </span>
                </div>
                <p className="text-ink-secondary leading-relaxed">
                  {String(isRecruiter ? n.executiveSummary ?? '' : n.summary ?? '')}
                </p>
                {Array.isArray(isRecruiter ? n.topicStrengths : n.strengths) && (
                  <div className="text-[11px] text-emerald-300">
                    <span className="font-medium">Strengths:</span>{' '}
                    {((isRecruiter ? n.topicStrengths : n.strengths) as string[]).join(' · ')}
                  </div>
                )}
                {Array.isArray(isRecruiter ? n.areasForImprovement : n.areasToPractice) && (
                  <div className="text-[11px] text-amber-200">
                    <span className="font-medium">Areas to improve:</span>{' '}
                    {((isRecruiter ? n.areasForImprovement : n.areasToPractice) as string[]).join(' · ')}
                  </div>
                )}
                {isRecruiter && Array.isArray(n.evidenceBackedObservations) && (
                  <ul className="list-disc pl-4 text-[11px] text-ink-secondary space-y-0.5">
                    {(n.evidenceBackedObservations as string[]).map((obs, idx) => (
                      <li key={idx}>{obs}</li>
                    ))}
                  </ul>
                )}
                <div className="text-[10px] font-mono text-ink-muted">
                  {String(isRecruiter ? n.limitationsNote ?? '' : n.evidenceDisclaimer ?? '')}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
