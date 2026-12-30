import { AlertTriangle, CheckCircle2, Loader2, Sparkles } from 'lucide-react';
import type {
  CandidateFullReportResponse,
  CodingQuestionEvaluationDto,
} from '../shared/types.ts';

interface CandidateReportModalProps {
  title: string;
  loading: boolean;
  report: CandidateFullReportResponse | null;
  onClose: () => void;
}

export function CandidateReportModal({
  title,
  loading,
  report,
  onClose,
}: CandidateReportModalProps) {
  const ev = report?.evaluation ?? null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 overflow-y-auto">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-2xl border border-border-subtle rounded-xl bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-6 space-y-5 my-8 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-4 border-b border-border-subtle pb-3">
          <div>
            <h2 className="text-base font-semibold text-ink-primary">{title}</h2>
            <p className="text-xs text-ink-muted mt-0.5">
              {report ? `${report.organizationName} · ${report.roundType}` : 'Candidate report'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-ink-secondary hover:text-ink-primary cursor-pointer"
          >
            Close
          </button>
        </div>

        {loading ? (
          <div className="py-8 flex items-center gap-2 text-xs text-ink-muted">
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            <span>Loading report...</span>
          </div>
        ) : !report ? (
          <div className="py-4 text-xs text-red-300">Unable to load report data.</div>
        ) : (
          <div className="space-y-5 text-xs">
            {/* Section 1: Deterministic / Objective Evaluation */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-ink-primary flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  <span>Objective evaluation</span>
                </h3>
                {!ev ? (
                  <span className="font-mono text-[10px] px-2 py-0.5 rounded border border-border-subtle text-ink-muted">
                    UNAVAILABLE / AWAITING_EVALUATION
                  </span>
                ) : ev.isMock ? (
                  <span className="inline-flex items-center gap-1 font-mono text-[10px] px-2 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-200">
                    <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                    MOCK — NOT REAL EXECUTION
                  </span>
                ) : (
                  <span className="font-mono text-[10px] px-2 py-0.5 rounded border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
                    DETERMINISTIC
                  </span>
                )}
              </div>

              {!ev ? (
                <div className="rounded-md border border-border-subtle bg-canvas p-4 text-ink-secondary leading-relaxed">
                  {report.roundType === 'AI_CODING'
                    ? 'Live sandbox code execution is not configured yet, so official test-case results and coding scores are UNAVAILABLE.'
                    : 'Your MCQ submission is awaiting deterministic scoring by the organizer.'}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="rounded border border-border-subtle bg-canvas p-2.5">
                      <div className="text-[11px] text-ink-muted">
                        {ev.isMock ? 'Simulated preview' : 'Total score'}
                      </div>
                      <div className="text-sm font-mono tabular-nums text-ink-primary mt-0.5">
                        {ev.isMock
                          ? `${ev.simulatedScorePreview ?? 0}/${ev.maxScore}`
                          : `${ev.scoreEarned ?? 0}/${ev.maxScore}`}
                      </div>
                    </div>
                    <div className="rounded border border-border-subtle bg-canvas p-2.5">
                      <div className="text-[11px] text-ink-muted">Correct</div>
                      <div className="text-sm font-mono tabular-nums text-emerald-400 mt-0.5">
                        {ev.correctCount}
                      </div>
                    </div>
                    <div className="rounded border border-border-subtle bg-canvas p-2.5">
                      <div className="text-[11px] text-ink-muted">Incorrect</div>
                      <div className="text-sm font-mono tabular-nums text-red-400 mt-0.5">
                        {ev.incorrectCount}
                      </div>
                    </div>
                    <div className="rounded border border-border-subtle bg-canvas p-2.5">
                      <div className="text-[11px] text-ink-muted">Unanswered</div>
                      <div className="text-sm font-mono tabular-nums text-ink-secondary mt-0.5">
                        {ev.unansweredCount}
                      </div>
                    </div>
                  </div>

                  {ev.accuracyPercent !== null && (
                    <p className="font-mono tabular-nums text-[11px] text-ink-secondary">
                      Accuracy: {ev.accuracyPercent}% overall ·{' '}
                      {ev.answeredAccuracyPercent ?? 0}% on answered questions
                    </p>
                  )}

                  {ev.roundType === 'AI_CODING' && (
                    <div className="space-y-2">
                      <div className="text-[11px] font-medium text-ink-secondary">
                        Coding test-case summary
                      </div>
                      {(ev.questionResults as CodingQuestionEvaluationDto[]).map((q) => (
                        <div
                          key={q.questionId}
                          className="rounded border border-border-subtle bg-canvas p-3 flex flex-wrap items-center justify-between gap-2"
                        >
                          <span className="text-ink-primary font-medium">{q.title}</span>
                          <span className="font-mono text-[11px] text-ink-secondary">
                            {q.isMock
                              ? `MOCK ${q.passedTests}/${q.totalTests} (not real execution)`
                              : q.correctnessScore !== null
                                ? `${q.passedTests}/${q.totalTests} passed · ${q.correctnessScore}/${q.maxMarks}`
                                : 'Unavailable (no live sandbox)'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {ev.topicBreakdown.length > 0 && (
                    <div className="border border-border-subtle rounded-md bg-canvas overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-border-subtle text-ink-muted">
                            <th className="py-2 px-3">Topic</th>
                            <th className="py-2 px-3 text-right">Correct</th>
                            <th className="py-2 px-3 text-right">Accuracy</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border-subtle font-mono tabular-nums">
                          {ev.topicBreakdown.map((t) => (
                            <tr key={t.topic}>
                              <td className="py-2 px-3 font-sans text-ink-primary">{t.topic}</td>
                              <td className="py-2 px-3 text-right text-ink-secondary">
                                {t.correct}/{t.total}
                              </td>
                              <td className="py-2 px-3 text-right text-ink-primary">
                                {t.accuracyPercent}%
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Section 2: AI Code Quality & Complexity Estimates */}
            {report.codeAnalyses.length > 0 && (
              <section className="border-t border-border-subtle pt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-ink-primary flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                    <span>Code quality &amp; complexity estimates</span>
                  </h3>
                  <span className="font-mono text-[10px] px-2 py-0.5 rounded border border-amber-500/30 bg-amber-500/10 text-amber-200">
                    AI-GENERATED
                  </span>
                </div>
                {report.codeAnalyses.map((a) => (
                  <div
                    key={a.id}
                    className="rounded-md border border-border-subtle bg-canvas p-3.5 space-y-2 text-[11px] text-ink-secondary"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px]">
                      <span className="text-amber-200">
                        {a.analysisBasis === 'EXECUTION_EVIDENCE'
                          ? 'EXECUTION EVIDENCE'
                          : 'STATIC / SOURCE-BASED (NOT EXECUTED)'}
                      </span>
                      <span className="text-ink-muted">
                        {a.provider}/{a.modelId} ({a.modelType})
                      </span>
                    </div>
                    <p className="text-ink-primary leading-relaxed">{a.summary}</p>
                    <div className="font-mono text-ink-primary">
                      Estimated Time: {a.estimatedTimeComplexity} · Estimated Space:{' '}
                      {a.estimatedSpaceComplexity} (confidence: {a.confidence})
                    </div>
                    <div>{a.complexityExplanation}</div>
                    <div>
                      <span className="text-ink-muted">Readability:</span> {a.readability}
                    </div>
                    <div>
                      <span className="text-ink-muted">Maintainability:</span> {a.maintainability}
                    </div>
                    {a.optimizationSuggestions.length > 0 && (
                      <div>
                        <span className="text-ink-muted">Optimizations:</span>{' '}
                        {a.optimizationSuggestions.join(' · ')}
                      </div>
                    )}
                    <div className="text-[10px] font-mono text-ink-muted">{a.uncertaintyNotes}</div>
                  </div>
                ))}
              </section>
            )}

            {/* Section 3: AI Candidate Feedback */}
            <section className="border-t border-border-subtle pt-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-ink-primary">AI feedback</h3>
                <span className="font-mono text-[10px] px-2 py-0.5 rounded border border-border-subtle text-ink-muted">
                  {report.aiFeedback ? 'AI-GENERATED' : 'UNAVAILABLE'}
                </span>
              </div>
              {!report.aiFeedback ? (
                <div className="rounded border border-border-subtle bg-canvas p-3 text-[11px] text-ink-muted">
                  No AI-generated candidate feedback has been released for this attempt yet.
                </div>
              ) : (
                <div className="rounded-md border border-border-subtle bg-canvas p-3.5 space-y-2 text-[11px]">
                  <p className="text-ink-primary leading-relaxed">{report.aiFeedback.summary}</p>
                  {report.aiFeedback.strengths.length > 0 && (
                    <div className="text-emerald-300">
                      <span className="font-medium">Strengths:</span>{' '}
                      {report.aiFeedback.strengths.join(' · ')}
                    </div>
                  )}
                  {report.aiFeedback.areasToPractice.length > 0 && (
                    <div className="text-amber-200">
                      <span className="font-medium">Areas to practice:</span>{' '}
                      {report.aiFeedback.areasToPractice.join(' · ')}
                    </div>
                  )}
                  {report.aiFeedback.recommendedNextSteps.length > 0 && (
                    <div className="text-ink-secondary">
                      <span className="font-medium">Next steps:</span>{' '}
                      {report.aiFeedback.recommendedNextSteps.join(' · ')}
                    </div>
                  )}
                  <div className="font-mono text-[10px] text-ink-muted">
                    {report.aiFeedback.evidenceDisclaimer} · {report.aiFeedback.provider}/
                    {report.aiFeedback.modelId} ({report.aiFeedback.modelType})
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
