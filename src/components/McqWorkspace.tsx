import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudOff,
  Loader2,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  ApiErrorResponse,
  CandidateWorkspaceResponse,
  McqAnswerDto,
} from '../shared/types.ts';

interface McqLocalState {
  selectedOptionIndex: number | null;
  markedForReview: boolean;
}

type SaveState = 'saved' | 'saving' | 'offline' | 'error';

interface McqWorkspaceProps {
  workspace: CandidateWorkspaceResponse;
  onExit: () => void;
  onAttemptChanged: () => Promise<void>;
}

function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function McqWorkspace({
  workspace,
  onExit,
  onAttemptChanged,
}: McqWorkspaceProps) {
  const questions = workspace.questions;
  const isEditable = workspace.attempt.status === 'IN_PROGRESS';

  const [clockOffsetMs, setClockOffsetMs] = useState(
    () => Date.parse(workspace.serverTime) - Date.now(),
  );
  const [nowTickMs, setNowTickMs] = useState(() => Date.now());
  const [online, setOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));

  const [questionIndex, setQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, McqLocalState>>(() => {
    const map: Record<string, McqLocalState> = {};
    for (const ans of workspace.mcqAnswers) {
      map[ans.questionId] = {
        selectedOptionIndex: ans.selectedOptionIndex,
        markedForReview: ans.markedForReview,
      };
    }
    return map;
  });

  const lastPersistedRef = useRef<Record<string, string>>({});
  useEffect(() => {
    for (const ans of workspace.mcqAnswers) {
      lastPersistedRef.current[ans.questionId] = JSON.stringify({
        selectedOptionIndex: ans.selectedOptionIndex,
        markedForReview: ans.markedForReview,
      });
    }
  }, [workspace.mcqAnswers]);

  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(
    workspace.mcqAnswers[0]?.updatedAt ?? null,
  );
  const pendingRetryRef = useRef<Record<string, McqLocalState>>({});

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const currentQuestion = questions[questionIndex] ?? null;
  const currentState: McqLocalState = currentQuestion
    ? (answers[currentQuestion.questionId] ?? {
        selectedOptionIndex: null,
        markedForReview: false,
      })
    : { selectedOptionIndex: null, markedForReview: false };

  const remainingSeconds = useMemo(() => {
    if (!workspace.attempt.expiresAt || !isEditable) return null;
    const estNow = nowTickMs + clockOffsetMs;
    return Math.max(0, Math.floor((Date.parse(workspace.attempt.expiresAt) - estNow) / 1000));
  }, [workspace.attempt.expiresAt, isEditable, nowTickMs, clockOffsetMs]);

  useEffect(() => {
    const id = window.setInterval(() => setNowTickMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (isEditable && remainingSeconds === 0) {
      void onAttemptChanged();
    }
  }, [isEditable, remainingSeconds, onAttemptChanged]);

  const saveAnswer = useCallback(
    async (questionId: string, next: McqLocalState): Promise<void> => {
      if (!isEditable) return;
      const serialized = JSON.stringify(next);
      // Avoid redundant writes when state matches what the server already saved
      if (lastPersistedRef.current[questionId] === serialized) {
        return;
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        pendingRetryRef.current[questionId] = next;
        setSaveState('offline');
        setSaveError('Offline — selection will sync automatically when reconnected.');
        return;
      }

      setSaveState('saving');
      setSaveError(null);
      try {
        const res = await authFetch(`/api/candidate/attempts/${workspace.attempt.id}/mcq/answer`, {
          method: 'PUT',
          body: JSON.stringify({
            questionId,
            selectedOptionIndex: next.selectedOptionIndex,
            markedForReview: next.markedForReview,
          }),
        });
        const body = (await res.json()) as
          | { answer: McqAnswerDto; serverTime: string }
          | ApiErrorResponse;
        if (!res.ok) {
          const msg = 'error' in body ? body.error.message : 'Unable to save answer.';
          if (
            'error' in body &&
            (body.error.code === 'ATTEMPT_EXPIRED' || body.error.code === 'ATTEMPT_NOT_ACTIVE')
          ) {
            setBannerError(msg);
            await onAttemptChanged();
          }
          throw new Error(msg);
        }
        const saved = body as { answer: McqAnswerDto; serverTime: string };
        setClockOffsetMs(Date.parse(saved.serverTime) - Date.now());
        lastPersistedRef.current[questionId] = serialized;
        delete pendingRetryRef.current[questionId];
        setLastSavedAt(saved.answer.updatedAt);
        setSaveState(Object.keys(pendingRetryRef.current).length === 0 ? 'saved' : 'error');
      } catch (err) {
        pendingRetryRef.current[questionId] = next;
        setSaveState(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error');
        setSaveError(err instanceof Error ? err.message : 'Unable to save answer.');
      }
    },
    [isEditable, workspace.attempt.id, onAttemptChanged],
  );

  const retryPending = useCallback(async () => {
    const entries = Object.entries(pendingRetryRef.current);
    for (const [qId, state] of entries) {
      await saveAnswer(qId, state);
    }
  }, [saveAnswer]);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      void retryPending();
    };
    const onOffline = () => {
      setOnline(false);
      if (Object.keys(pendingRetryRef.current).length > 0) {
        setSaveState('offline');
      }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [retryPending]);

  const updateCurrentState = (patch: Partial<McqLocalState>) => {
    if (!currentQuestion || !isEditable) return;
    const next: McqLocalState = {
      selectedOptionIndex:
        patch.selectedOptionIndex !== undefined
          ? patch.selectedOptionIndex
          : currentState.selectedOptionIndex,
      markedForReview:
        patch.markedForReview !== undefined
          ? patch.markedForReview
          : currentState.markedForReview,
    };
    setAnswers((prev) => ({ ...prev, [currentQuestion.questionId]: next }));
    void saveAnswer(currentQuestion.questionId, next);
  };

  const handleFinalSubmit = async () => {
    setSubmitting(true);
    setBannerError(null);
    try {
      await retryPending();
      const res = await authFetch(`/api/candidate/attempts/${workspace.attempt.id}/submit`, {
        method: 'POST',
      });
      const body = (await res.json()) as ApiErrorResponse | { status: string };
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to submit assessment.');
      }
      setConfirmOpen(false);
      await onAttemptChanged();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to submit assessment.');
      setConfirmOpen(false);
      await onAttemptChanged();
    } finally {
      setSubmitting(false);
    }
  };

  const summary = useMemo(() => {
    let answeredCount = 0;
    let markedCount = 0;
    for (const q of questions) {
      const s = answers[q.questionId];
      if (s?.selectedOptionIndex !== null && s?.selectedOptionIndex !== undefined) {
        answeredCount += 1;
      }
      if (s?.markedForReview) {
        markedCount += 1;
      }
    }
    return {
      total: questions.length,
      answeredCount,
      unansweredCount: questions.length - answeredCount,
      markedCount,
    };
  }, [questions, answers]);

  if (!currentQuestion) {
    return (
      <div className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-8 text-xs text-ink-muted">
        No MCQ questions were found in this assessment snapshot.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top workspace toolbar */}
      <div className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 text-xs text-ink-secondary hover:text-ink-primary cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Back</span>
          </button>
          <span className="text-border-subtle">|</span>
          <div className="min-w-0">
            <h1 className="text-sm font-semibold text-ink-primary truncate">
              {workspace.assessment.title}
            </h1>
            <p className="text-[11px] font-mono tabular-nums text-ink-muted">
              {workspace.attempt.status} · {summary.answeredCount}/{summary.total} answered ·{' '}
              {summary.markedCount} marked for review
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-1.5 text-[11px] text-ink-secondary px-2 py-1 rounded border border-border-subtle bg-canvas">
            {saveState === 'saving' && (
              <>
                <Loader2 className="w-3 h-3 animate-spin text-accent" aria-hidden="true" />
                <span>Saving...</span>
              </>
            )}
            {saveState === 'saved' && (
              <>
                <CheckCircle2 className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                <span>
                  {lastSavedAt
                    ? `Saved ${new Date(lastSavedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                    : 'Saved'}
                </span>
              </>
            )}
            {(saveState === 'offline' || !online) && (
              <>
                <CloudOff className="w-3 h-3 text-amber-400" aria-hidden="true" />
                <span>Offline</span>
              </>
            )}
            {saveState === 'error' && (
              <button
                type="button"
                onClick={() => void retryPending()}
                className="inline-flex items-center gap-1 text-red-300 hover:text-red-200 cursor-pointer"
              >
                <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                <span>Retry save</span>
              </button>
            )}
          </div>

          {isEditable && remainingSeconds !== null && (
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs font-mono tabular-nums ${
                remainingSeconds < 300
                  ? 'border-red-500/40 bg-red-500/10 text-red-300'
                  : 'border-border-subtle bg-canvas text-ink-primary'
              }`}
            >
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{formatCountdown(remainingSeconds)}</span>
            </div>
          )}

          {isEditable && (
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Submit assessment</span>
            </button>
          )}
        </div>
      </div>

      {(bannerError || saveError) && (
        <div
          role="alert"
          className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-300"
        >
          {bannerError ?? saveError}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Main MCQ card */}
        <section className="hover-card lg:col-span-8 border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-6 space-y-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border-subtle pb-4">
            <div className="space-y-0.5">
              <p className="text-[11px] font-mono text-ink-muted">
                Question {questionIndex + 1} of {questions.length} · {currentQuestion.topic}
              </p>
              <h2 className="text-base font-semibold text-ink-primary">
                {currentQuestion.title}
              </h2>
            </div>
            <span className="text-xs font-mono tabular-nums text-ink-muted">
              {currentQuestion.difficulty} · {currentQuestion.marks} marks
            </span>
          </div>

          <p className="text-sm leading-relaxed text-ink-primary whitespace-pre-wrap">
            {currentQuestion.statement}
          </p>

          <fieldset className="space-y-2.5" disabled={!isEditable}>
            <legend className="sr-only">Choose one option</legend>
            {(currentQuestion.mcqOptions ?? []).map((opt) => {
              const selected = currentState.selectedOptionIndex === opt.optionIndex;
              return (
                <label
                  key={opt.optionIndex}
                  className={`flex items-start gap-3 p-3.5 rounded-md border transition-colors ${
                    isEditable ? 'cursor-pointer' : 'cursor-default'
                  } ${
                    selected
                      ? 'border-accent bg-accent/10 text-ink-primary'
                      : 'border-border-subtle bg-canvas hover:bg-surface-elevated text-ink-secondary'
                  }`}
                >
                  <input
                    type="radio"
                    name={`mcq-${currentQuestion.questionId}`}
                    checked={selected}
                    onChange={() => updateCurrentState({ selectedOptionIndex: opt.optionIndex })}
                    className="mt-0.5 accent-[#10B981]"
                  />
                  <span className="font-mono text-xs font-medium text-ink-muted shrink-0">
                    {opt.label}.
                  </span>
                  <span className="text-xs leading-relaxed text-ink-primary">{opt.text}</span>
                </label>
              );
            })}
          </fieldset>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-border-subtle">
            <div className="flex flex-wrap items-center gap-2">
              {isEditable && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      updateCurrentState({ markedForReview: !currentState.markedForReview })
                    }
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                      currentState.markedForReview
                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                        : 'border-border-subtle bg-canvas text-ink-secondary hover:text-ink-primary'
                    }`}
                  >
                    <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {currentState.markedForReview ? 'Marked for review' : 'Mark for review'}
                    </span>
                  </button>

                  {currentState.selectedOptionIndex !== null && (
                    <button
                      type="button"
                      onClick={() => updateCurrentState({ selectedOptionIndex: null })}
                      className="px-3 py-1.5 text-xs rounded-md border border-border-subtle bg-canvas text-ink-muted hover:text-ink-primary cursor-pointer"
                    >
                      Clear choice
                    </button>
                  )}
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={questionIndex === 0}
                onClick={() => setQuestionIndex((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded-md border border-border-subtle text-ink-secondary hover:text-ink-primary disabled:opacity-30 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                disabled={questionIndex === questions.length - 1}
                onClick={() => setQuestionIndex((i) => Math.min(questions.length - 1, i + 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink disabled:opacity-30 cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>

        {/* Right: Question palette */}
        <aside className="hover-card lg:col-span-4 border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-5 space-y-5">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-ink-primary">Question navigator</h2>
            <p className="text-[11px] text-ink-muted">
              {isEditable ? 'Click any number to jump directly.' : 'Read-only completed attempt.'}
            </p>
          </div>

          <div className="grid grid-cols-5 gap-2">
            {questions.map((q, idx) => {
              const s = answers[q.questionId];
              const isAnswered =
                s?.selectedOptionIndex !== null && s?.selectedOptionIndex !== undefined;
              const isMarked = Boolean(s?.markedForReview);
              const isCurrent = idx === questionIndex;

              let styleClass = 'border-border-subtle bg-canvas text-ink-secondary hover:text-ink-primary';
              if (isCurrent) {
                styleClass = 'border-accent bg-accent text-accent-ink';
              } else if (isAnswered && isMarked) {
                styleClass = 'border-amber-500/50 bg-emerald-500/15 text-amber-200';
              } else if (isMarked) {
                styleClass = 'border-amber-500/40 bg-amber-500/10 text-amber-300';
              } else if (isAnswered) {
                styleClass = 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300';
              }

              return (
                <button
                  key={q.questionId}
                  type="button"
                  onClick={() => setQuestionIndex(idx)}
                  aria-label={`Question ${idx + 1}${isAnswered ? ', answered' : ''}${isMarked ? ', marked for review' : ''}`}
                  className={`h-9 rounded-md border text-xs font-mono tabular-nums transition-colors cursor-pointer ${styleClass}`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>

          <div className="border-t border-border-subtle pt-4 space-y-2 text-[11px] text-ink-secondary">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500/30 border border-emerald-500/50" />
                Answered
              </span>
              <span className="font-mono tabular-nums text-ink-primary">
                {summary.answeredCount}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-sm bg-amber-500/20 border border-amber-500/50" />
                Marked for review
              </span>
              <span className="font-mono tabular-nums text-ink-primary">{summary.markedCount}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-sm bg-canvas border border-border-subtle" />
                Unanswered
              </span>
              <span className="font-mono tabular-nums text-ink-primary">
                {summary.unansweredCount}
              </span>
            </div>
          </div>
        </aside>
      </div>

      {/* Submission confirmation dialog */}
      {confirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="mcq-submit-modal-title"
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
        >
          <div className="hover-card w-full max-w-md border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-6 space-y-4">
            <h2 id="mcq-submit-modal-title" className="text-base font-semibold text-ink-primary">
              Submit MCQ assessment?
            </h2>
            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <div className="border border-border-subtle rounded bg-canvas p-3">
                <div className="font-mono text-base font-semibold text-emerald-300 tabular-nums">
                  {summary.answeredCount}
                </div>
                <div className="text-[11px] text-ink-muted">Answered</div>
              </div>
              <div className="border border-border-subtle rounded bg-canvas p-3">
                <div className="font-mono text-base font-semibold text-amber-300 tabular-nums">
                  {summary.markedCount}
                </div>
                <div className="text-[11px] text-ink-muted">Marked</div>
              </div>
              <div className="border border-border-subtle rounded bg-canvas p-3">
                <div className="font-mono text-base font-semibold text-ink-primary tabular-nums">
                  {summary.unansweredCount}
                </div>
                <div className="text-[11px] text-ink-muted">Unanswered</div>
              </div>
            </div>
            <p className="text-xs text-ink-secondary leading-relaxed">
              Once submitted, your answers are locked by the server and cannot be changed.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmOpen(false)}
                className="px-3 py-1.5 text-xs rounded-md border border-border-subtle text-ink-secondary hover:text-ink-primary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleFinalSubmit()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink disabled:opacity-60 cursor-pointer"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                <span>Confirm submit</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
