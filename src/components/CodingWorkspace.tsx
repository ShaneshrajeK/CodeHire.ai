import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Editor, { loader } from '@monaco-editor/react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudOff,
  History,
  Loader2,
  RotateCcw,
  Save,
  Send,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  CODING_LANGUAGE_LABELS,
  WORKSPACE_CODING_LANGUAGES,
  type ApiErrorResponse,
  type AssignedQuestionPublicDto,
  type CandidateWorkspaceResponse,
  type CodingDraftDto,
  type CodingSubmissionDto,
} from '../shared/types.ts';

type SaveState = 'saved' | 'dirty' | 'saving' | 'offline' | 'error';

interface CodingWorkspaceProps {
  workspace: CandidateWorkspaceResponse;
  onExit: () => void;
  onAttemptChanged: () => Promise<void>;
}

const DEFAULT_STARTER_TEMPLATES: Record<string, string> = {
  python: 'def solve():\n    # Write your solution here\n    pass\n\nif __name__ == "__main__":\n    solve()\n',
  cpp: '#include <iostream>\nusing namespace std;\n\nint main() {\n    // Write your solution here\n    return 0;\n}\n',
  java: 'import java.util.*;\n\npublic class Solution {\n    public static void main(String[] args) {\n        // Write your solution here\n    }\n}\n',
  javascript: 'function solve() {\n  // Write your solution here\n}\n\nsolve();\n',
  typescript: 'export function solve(): void {\n  // Write your solution here\n}\n',
  c: '#include <stdio.h>\n\nint main(void) {\n    // Write your solution here\n    return 0;\n}\n',
};

function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function getAllowedLanguages(question: AssignedQuestionPublicDto): string[] {
  const configured = question.codingDetails?.supportedLanguages ?? [];
  if (configured.length > 0) {
    return configured;
  }
  return [...WORKSPACE_CODING_LANGUAGES];
}

function getStarterCode(question: AssignedQuestionPublicDto, language: string): string {
  const starter = question.codingDetails?.starterCode?.[language];
  if (typeof starter === 'string' && starter.length > 0) {
    return starter;
  }
  return DEFAULT_STARTER_TEMPLATES[language] ?? '';
}

function draftKey(questionId: string, language: string): string {
  return `${questionId}::${language}`;
}

function localBackupKey(attemptId: string, questionId: string, language: string): string {
  return `codehire_draft:${attemptId}:${questionId}:${language}`;
}

export function CodingWorkspace({
  workspace,
  onExit,
  onAttemptChanged,
}: CodingWorkspaceProps) {
  const questions = workspace.questions;
  const isEditable = workspace.attempt.status === 'IN_PROGRESS';

  const [clockOffsetMs, setClockOffsetMs] = useState(
    () => Date.parse(workspace.serverTime) - Date.now(),
  );
  const [nowTickMs, setNowTickMs] = useState(() => Date.now());
  const [online, setOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [editorFailed, setEditorFailed] = useState(false);

  useEffect(() => {
    let active = true;
    loader
      .init()
      .catch(() => {
        if (active) setEditorFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // Saved server drafts indexed by questionId::language
  const [draftsMap, setDraftsMap] = useState<Record<string, CodingDraftDto>>(() => {
    const map: Record<string, CodingDraftDto> = {};
    for (const d of workspace.codingDrafts) {
      map[draftKey(d.questionId, d.language)] = d;
    }
    return map;
  });

  // In-memory editor buffers keyed by questionId::language
  const [buffers, setBuffers] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const d of workspace.codingDrafts) {
      map[draftKey(d.questionId, d.language)] = d.code;
    }
    // Check local backup only if newer than server draft (network interruption recovery)
    if (isEditable && typeof window !== 'undefined') {
      for (const q of workspace.questions) {
        for (const lang of getAllowedLanguages(q)) {
          const k = draftKey(q.questionId, lang);
          const raw = window.localStorage.getItem(localBackupKey(workspace.attempt.id, q.questionId, lang));
          if (!raw) continue;
          try {
            const parsed = JSON.parse(raw) as { code: string; savedAtMs: number };
            const serverTs = map[k]
              ? Date.parse(
                  workspace.codingDrafts.find(
                    (d) => d.questionId === q.questionId && d.language === lang,
                  )?.updatedAt ?? '0',
                )
              : 0;
            if (typeof parsed.code === 'string' && parsed.savedAtMs > serverTs) {
              map[k] = parsed.code;
            }
          } catch {
            // Ignore malformed local backup
          }
        }
      }
    }
    return map;
  });

  const [submissions, setSubmissions] = useState<CodingSubmissionDto[]>(workspace.codingSubmissions);

  // Selected question & preferred language per question (restored from most recently saved draft)
  const [questionIndex, setQuestionIndex] = useState(0);
  const [selectedLangByQuestion, setSelectedLangByQuestion] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const q of workspace.questions) {
      const allowed = getAllowedLanguages(q);
      // workspace.codingDrafts is sorted newest updatedAt first
      const latestDraft = workspace.codingDrafts.find(
        (d) => d.questionId === q.questionId && allowed.includes(d.language),
      );
      map[q.questionId] = latestDraft?.language ?? allowed[0] ?? 'python';
    }
    return map;
  });

  const [leftTab, setLeftTab] = useState<'problem' | 'submissions'>('problem');
  const [viewedSubmission, setViewedSubmission] = useState<CodingSubmissionDto | null>(null);

  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(
    workspace.codingDrafts[0]?.updatedAt ?? null,
  );

  const [submittingCode, setSubmittingCode] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [finalConfirmOpen, setFinalConfirmOpen] = useState(false);
  const [finalSubmitting, setFinalSubmitting] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);

  const debounceRef = useRef<number | null>(null);
  const dirtyKeysRef = useRef<Set<string>>(new Set());
  const buffersRef = useRef(buffers);
  buffersRef.current = buffers;

  const currentQuestion = questions[questionIndex] ?? null;
  const currentAllowedLanguages = useMemo(
    () => (currentQuestion ? getAllowedLanguages(currentQuestion) : ['python']),
    [currentQuestion],
  );
  const currentLanguage = currentQuestion
    ? (selectedLangByQuestion[currentQuestion.questionId] ?? currentAllowedLanguages[0] ?? 'python')
    : 'python';
  const currentKey = currentQuestion ? draftKey(currentQuestion.questionId, currentLanguage) : '';
  const currentCode = currentQuestion
    ? (buffers[currentKey] ?? getStarterCode(currentQuestion, currentLanguage))
    : '';

  const currentQuestionSubmissions = useMemo(
    () =>
      currentQuestion
        ? submissions.filter((s) => s.questionId === currentQuestion.questionId)
        : [],
    [submissions, currentQuestion],
  );

  const remainingSeconds = useMemo(() => {
    if (!workspace.attempt.expiresAt || !isEditable) return null;
    const estNow = nowTickMs + clockOffsetMs;
    return Math.max(0, Math.floor((Date.parse(workspace.attempt.expiresAt) - estNow) / 1000));
  }, [workspace.attempt.expiresAt, isEditable, nowTickMs, clockOffsetMs]);

  // Countdown tick & auto-refresh when server expiry elapses
  useEffect(() => {
    const id = window.setInterval(() => setNowTickMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (isEditable && remainingSeconds === 0) {
      void onAttemptChanged();
    }
  }, [isEditable, remainingSeconds, onAttemptChanged]);

  // Network connectivity listener
  useEffect(() => {
    const handleOnline = () => {
      setOnline(true);
      if (dirtyKeysRef.current.size > 0) {
        void flushDirtyDrafts();
      }
    };
    const handleOffline = () => {
      setOnline(false);
      if (dirtyKeysRef.current.size > 0) {
        setSaveState('offline');
      }
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  });

  const persistDraft = useCallback(
    async (questionId: string, language: string, code: string): Promise<boolean> => {
      if (!isEditable) return true;
      const k = draftKey(questionId, language);

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setSaveState('offline');
        setSaveMessage('Offline — draft backed up locally and will sync when reconnected.');
        return false;
      }

      setSaveState('saving');
      setSaveMessage(null);
      try {
        const res = await authFetch(
          `/api/candidate/attempts/${workspace.attempt.id}/coding/draft`,
          {
            method: 'PUT',
            body: JSON.stringify({ questionId, language, code }),
          },
        );
        const body = (await res.json()) as
          | { draft: CodingDraftDto; serverTime: string }
          | ApiErrorResponse;
        if (!res.ok) {
          const msg = 'error' in body ? body.error.message : 'Unable to save draft.';
          if ('error' in body && (body.error.code === 'ATTEMPT_EXPIRED' || body.error.code === 'ATTEMPT_NOT_ACTIVE')) {
            setBannerError(msg);
            await onAttemptChanged();
          }
          throw new Error(msg);
        }
        const saved = body as { draft: CodingDraftDto; serverTime: string };
        setClockOffsetMs(Date.parse(saved.serverTime) - Date.now());
        setDraftsMap((prev) => ({ ...prev, [k]: saved.draft }));
        setLastSavedAt(saved.draft.updatedAt);
        dirtyKeysRef.current.delete(k);
        if (typeof window !== 'undefined') {
          window.localStorage.removeItem(localBackupKey(workspace.attempt.id, questionId, language));
        }
        setSaveState(dirtyKeysRef.current.size === 0 ? 'saved' : 'dirty');
        return true;
      } catch (err) {
        setSaveState(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error');
        setSaveMessage(err instanceof Error ? err.message : 'Autosave failed.');
        return false;
      }
    },
    [isEditable, workspace.attempt.id, onAttemptChanged],
  );

  const flushDirtyDrafts = useCallback(async () => {
    if (!isEditable) return;
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    const keys = [...dirtyKeysRef.current];
    for (const k of keys) {
      const [qId, lang] = k.split('::');
      if (!qId || !lang) continue;
      const code = buffersRef.current[k];
      if (typeof code === 'string') {
        await persistDraft(qId, lang, code);
      }
    }
  }, [isEditable, persistDraft]);

  // Periodic safety flush every 15s when dirty (never on every keystroke)
  useEffect(() => {
    if (!isEditable) return;
    const interval = window.setInterval(() => {
      if (dirtyKeysRef.current.size > 0) {
        void flushDirtyDrafts();
      }
    }, 15_000);
    return () => window.clearInterval(interval);
  }, [isEditable, flushDirtyDrafts]);

  // Warn before closing tab with unsaved changes
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isEditable && dirtyKeysRef.current.size > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden' && isEditable && dirtyKeysRef.current.size > 0) {
        void flushDirtyDrafts();
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isEditable, flushDirtyDrafts]);

  const handleCodeChange = (nextValue: string | undefined) => {
    if (!isEditable || !currentQuestion) return;
    const code = nextValue ?? '';
    const k = draftKey(currentQuestion.questionId, currentLanguage);

    setBuffers((prev) => ({ ...prev, [k]: code }));
    dirtyKeysRef.current.add(k);
    setSaveState(online ? 'dirty' : 'offline');

    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(
          localBackupKey(workspace.attempt.id, currentQuestion.questionId, currentLanguage),
          JSON.stringify({ code, savedAtMs: Date.now() }),
        );
      } catch {
        // Ignore storage quota issues
      }
    }

    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
    }
    debounceRef.current = window.setTimeout(() => {
      void persistDraft(currentQuestion.questionId, currentLanguage, code);
    }, 2500);
  };

  const handleSwitchQuestion = async (nextIdx: number) => {
    if (nextIdx < 0 || nextIdx >= questions.length || nextIdx === questionIndex) return;
    await flushDirtyDrafts();
    setViewedSubmission(null);
    setQuestionIndex(nextIdx);
  };

  const handleSwitchLanguage = async (nextLang: string) => {
    if (!currentQuestion || nextLang === currentLanguage) return;
    await flushDirtyDrafts();
    setSelectedLangByQuestion((prev) => ({ ...prev, [currentQuestion.questionId]: nextLang }));
  };

  const handleResetStarter = async () => {
    if (!currentQuestion || !isEditable) return;
    const starter = getStarterCode(currentQuestion, currentLanguage);
    setResetConfirmOpen(false);
    handleCodeChange(starter);
    await persistDraft(currentQuestion.questionId, currentLanguage, starter);
    setBannerNotice(`Reset ${CODING_LANGUAGE_LABELS[currentLanguage] ?? currentLanguage} buffer to starter code.`);
  };

  const handleSubmitQuestionCode = async () => {
    if (!currentQuestion || !isEditable) return;
    if (currentCode.trim().length === 0) {
      setBannerError('Cannot submit empty code.');
      return;
    }

    setSubmittingCode(true);
    setBannerError(null);
    setBannerNotice(null);
    try {
      await flushDirtyDrafts();
      const res = await authFetch(
        `/api/candidate/attempts/${workspace.attempt.id}/coding/submissions`,
        {
          method: 'POST',
          body: JSON.stringify({
            questionId: currentQuestion.questionId,
            language: currentLanguage,
            code: currentCode,
          }),
        },
      );
      const body = (await res.json()) as
        | { submission: CodingSubmissionDto; draft: CodingDraftDto; serverTime: string }
        | ApiErrorResponse;
      if (!res.ok) {
        const msg = 'error' in body ? body.error.message : 'Unable to submit code.';
        if ('error' in body && (body.error.code === 'ATTEMPT_EXPIRED' || body.error.code === 'ATTEMPT_NOT_ACTIVE')) {
          await onAttemptChanged();
        }
        throw new Error(msg);
      }
      const data = body as { submission: CodingSubmissionDto; draft: CodingDraftDto; serverTime: string };
      setClockOffsetMs(Date.parse(data.serverTime) - Date.now());
      setSubmissions((prev) => [data.submission, ...prev]);
      setDraftsMap((prev) => ({ ...prev, [currentKey]: data.draft }));
      setLastSavedAt(data.draft.updatedAt);
      dirtyKeysRef.current.delete(currentKey);
      setSaveState('saved');
      setBannerNotice(
        `Saved submission v${data.submission.version} (${CODING_LANGUAGE_LABELS[data.submission.language] ?? data.submission.language}). Status: Awaiting evaluation.`,
      );
      setLeftTab('submissions');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to submit code.');
    } finally {
      setSubmittingCode(false);
    }
  };

  const handleFinalSubmitAttempt = async () => {
    setFinalSubmitting(true);
    setBannerError(null);
    setBannerNotice(null);
    try {
      await flushDirtyDrafts();
      const res = await authFetch(`/api/candidate/attempts/${workspace.attempt.id}/submit`, {
        method: 'POST',
      });
      const body = (await res.json()) as ApiErrorResponse | { status: string };
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to finalize assessment.');
      }
      setFinalConfirmOpen(false);
      await onAttemptChanged();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to finalize assessment.');
      setFinalConfirmOpen(false);
      await onAttemptChanged();
    } finally {
      setFinalSubmitting(false);
    }
  };

  const submittedQuestionIds = useMemo(
    () => new Set(submissions.map((s) => s.questionId)),
    [submissions],
  );
  const draftedQuestionIds = useMemo(
    () => new Set(Object.values(draftsMap).map((d) => d.questionId)),
    [draftsMap],
  );

  if (!currentQuestion) {
    return (
      <div className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-8 text-xs text-ink-muted">
        No coding questions were found in this assessment snapshot.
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
            onClick={() => {
              void flushDirtyDrafts().finally(onExit);
            }}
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
            <p className="text-[11px] font-mono text-ink-muted">
              {workspace.attempt.status} · {submittedQuestionIds.size}/{questions.length} submitted
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Save status */}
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
            {saveState === 'dirty' && (
              <>
                <Save className="w-3 h-3 text-amber-400" aria-hidden="true" />
                <span>Unsaved changes</span>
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
                onClick={() => void flushDirtyDrafts()}
                className="inline-flex items-center gap-1 text-red-300 hover:text-red-200 cursor-pointer"
              >
                <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                <span>Retry save</span>
              </button>
            )}
          </div>

          {/* Authoritative countdown */}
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
              onClick={() => setFinalConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Finish attempt</span>
            </button>
          )}
        </div>
      </div>

      {/* Question navigation strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {questions.map((q, idx) => {
            const active = idx === questionIndex;
            const isSubmitted = submittedQuestionIds.has(q.questionId);
            const hasDraft = draftedQuestionIds.has(q.questionId);
            return (
              <button
                key={q.questionId}
                type="button"
                onClick={() => void handleSwitchQuestion(idx)}
                className={`px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border transition-colors cursor-pointer ${
                  active
                    ? 'border-accent bg-accent text-accent-ink'
                    : isSubmitted
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      : hasDraft
                        ? 'border-border-subtle bg-surface-elevated text-ink-primary'
                        : 'border-border-subtle bg-surface text-ink-secondary hover:text-ink-primary'
                }`}
              >
                Q{idx + 1}
              </button>
            );
          })}
        </div>

        <div className="text-[11px] text-ink-muted">
          Execution runner not configured — submissions are recorded as{' '}
          <span className="font-mono text-ink-secondary">AWAITING_EVALUATION</span>
        </div>
      </div>

      {(bannerError || saveMessage) && (
        <div
          role="alert"
          className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-300"
        >
          {bannerError ?? saveMessage}
        </div>
      )}
      {bannerNotice && (
        <div
          role="status"
          className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300"
        >
          {bannerNotice}
        </div>
      )}

      {/* Split workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left: Problem Statement & Submission History */}
        <section className="hover-card xl:col-span-5 border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] flex flex-col max-h-[680px]">
          <div className="px-3 py-2 border-b border-border-subtle flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 p-0.5 rounded-md border border-border-subtle bg-canvas">
              <button
                type="button"
                onClick={() => setLeftTab('problem')}
                className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                  leftTab === 'problem'
                    ? 'bg-accent text-accent-ink'
                    : 'text-ink-secondary hover:text-ink-primary'
                }`}
              >
                Problem
              </button>
              <button
                type="button"
                onClick={() => setLeftTab('submissions')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                  leftTab === 'submissions'
                    ? 'bg-accent text-accent-ink'
                    : 'text-ink-secondary hover:text-ink-primary'
                }`}
              >
                <History className="w-3 h-3" aria-hidden="true" />
                <span>History ({currentQuestionSubmissions.length})</span>
              </button>
            </div>
            <div className="text-[11px] font-mono tabular-nums text-ink-muted">
              {currentQuestion.difficulty} · {currentQuestion.marks} marks
            </div>
          </div>

          <div className="p-5 overflow-y-auto space-y-5 text-xs">
            {leftTab === 'problem' ? (
              <>
                <div className="space-y-1">
                  <h2 className="text-base font-semibold text-ink-primary">
                    {questionIndex + 1}. {currentQuestion.title}
                  </h2>
                  <p className="text-[11px] text-ink-muted">{currentQuestion.topic}</p>
                </div>

                <div className="leading-relaxed text-ink-secondary whitespace-pre-wrap">
                  {currentQuestion.statement}
                </div>

                {currentQuestion.codingDetails?.constraints && (
                  <div className="space-y-1.5">
                    <div className="font-semibold text-ink-primary">Constraints</div>
                    <pre className="p-3 rounded border border-border-subtle bg-canvas font-mono text-[11px] text-ink-secondary whitespace-pre-wrap">
                      {currentQuestion.codingDetails.constraints}
                    </pre>
                  </div>
                )}

                {currentQuestion.codingDetails?.inputFormat && (
                  <div className="space-y-1">
                    <div className="font-semibold text-ink-primary">Input format</div>
                    <p className="text-ink-secondary whitespace-pre-wrap">
                      {currentQuestion.codingDetails.inputFormat}
                    </p>
                  </div>
                )}

                {currentQuestion.codingDetails?.outputFormat && (
                  <div className="space-y-1">
                    <div className="font-semibold text-ink-primary">Output format</div>
                    <p className="text-ink-secondary whitespace-pre-wrap">
                      {currentQuestion.codingDetails.outputFormat}
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 rounded border border-border-subtle bg-canvas space-y-1">
                    <div className="text-[11px] font-medium text-ink-muted">Sample input</div>
                    <pre className="font-mono text-[11px] text-ink-secondary whitespace-pre-wrap">
                      {currentQuestion.codingDetails?.sampleInput || '—'}
                    </pre>
                  </div>
                  <div className="p-3 rounded border border-border-subtle bg-canvas space-y-1">
                    <div className="text-[11px] font-medium text-ink-muted">Sample output</div>
                    <pre className="font-mono text-[11px] text-ink-secondary whitespace-pre-wrap">
                      {currentQuestion.codingDetails?.sampleOutput || '—'}
                    </pre>
                  </div>
                </div>
              </>
            ) : currentQuestionSubmissions.length === 0 ? (
              <p className="text-ink-muted">
                No submissions saved for this question yet. Use &ldquo;Submit code&rdquo; to save
                an immutable versioned snapshot.
              </p>
            ) : (
              <div className="space-y-3">
                {currentQuestionSubmissions.map((sub) => (
                  <div
                    key={sub.id}
                    className="border border-border-subtle rounded-md bg-canvas p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-medium text-ink-primary">
                        v{sub.version} · {CODING_LANGUAGE_LABELS[sub.language] ?? sub.language}
                      </span>
                      <span className="font-mono text-[11px] text-amber-300">
                        {sub.evaluationStatus === 'AWAITING_EVALUATION'
                          ? 'Awaiting evaluation'
                          : 'Evaluated'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
                      <span>{new Date(sub.submittedAt).toLocaleString()}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setViewedSubmission((prev) => (prev?.id === sub.id ? null : sub))
                        }
                        className="text-accent hover:text-accent-hover font-medium cursor-pointer"
                      >
                        {viewedSubmission?.id === sub.id ? 'Hide code' : 'View code'}
                      </button>
                    </div>
                    {viewedSubmission?.id === sub.id && (
                      <pre className="p-3 rounded border border-border-subtle bg-surface font-mono text-[11px] text-ink-secondary overflow-x-auto max-h-56 whitespace-pre">
                        {sub.code}
                      </pre>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Right: Monaco Code Editor */}
        <section className="hover-card xl:col-span-7 border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] flex flex-col overflow-hidden">
          <div className="px-4 py-2.5 border-b border-border-subtle flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <label htmlFor="coding-lang-select" className="text-xs text-ink-muted">
                Language
              </label>
              <select
                id="coding-lang-select"
                value={currentLanguage}
                onChange={(e) => void handleSwitchLanguage(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary"
              >
                {currentAllowedLanguages.map((lang) => (
                  <option key={lang} value={lang}>
                    {CODING_LANGUAGE_LABELS[lang] ?? lang}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              {isEditable && (
                <>
                  <button
                    type="button"
                    onClick={() => setResetConfirmOpen(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-border-subtle bg-canvas hover:bg-surface-elevated text-ink-secondary hover:text-ink-primary cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Reset</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void persistDraft(currentQuestion.questionId, currentLanguage, currentCode)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-border-subtle bg-canvas hover:bg-surface-elevated text-ink-primary cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Save draft</span>
                  </button>
                  <button
                    type="button"
                    disabled={submittingCode}
                    onClick={() => void handleSubmitQuestionCode()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink disabled:opacity-60 cursor-pointer"
                  >
                    {submittingCode ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Send className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>Submit code</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="h-[520px] w-full bg-canvas">
            {editorFailed ? (
              <div className="h-full flex flex-col">
                <div className="px-4 py-2 text-[11px] text-amber-300 border-b border-border-subtle bg-amber-500/10">
                  Fallback code editor active (Monaco failed to load). Autosave and submissions still
                  work normally.
                </div>
                <textarea
                  aria-label="Code editor fallback"
                  readOnly={!isEditable}
                  value={currentCode}
                  onChange={(e) => handleCodeChange(e.target.value)}
                  spellCheck={false}
                  className="flex-1 w-full p-4 font-mono text-xs bg-canvas text-ink-primary resize-none focus:outline-none"
                />
              </div>
            ) : (
              <Editor
                height="520px"
                language={currentLanguage === 'cpp' ? 'cpp' : currentLanguage}
                theme="midnight-saas"
                value={currentCode}
                onChange={handleCodeChange}
                loading={
                  <div className="h-full flex items-center justify-center gap-2 text-xs text-ink-muted">
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>Loading Monaco Editor...</span>
                  </div>
                }
                onMount={(editor) => {
                  editor.updateOptions({
                    readOnly: !isEditable,
                  });
                }}
                beforeMount={(monaco) => {
                  setEditorFailed(false);
                  monaco.editor.defineTheme('midnight-saas', {
                    base: 'vs-dark',
                    inherit: true,
                    rules: [],
                    colors: {
                      'editor.background': '#060D1A',
                      'editor.foreground': '#F8FAFC',
                      'editorCursor.foreground': '#34D399',
                      'editor.lineHighlightBackground': '#0F1E36',
                      'editor.selectionBackground': '#10B98133',
                      'editorLineNumber.foreground': '#4E6385',
                      'editorLineNumber.activeForeground': '#34D399',
                      'editorIndentGuide.background': '#1C2E4A',
                      'editorGutter.background': '#060D1A',
                    },
                  });
                }}
                options={{
                  readOnly: !isEditable,
                  minimap: { enabled: false },
                  fontSize: 13,
                  fontFamily: "'IBM Plex Mono', monospace",
                  automaticLayout: true,
                  scrollBeyondLastLine: false,
                  tabSize: currentLanguage === 'python' ? 4 : 2,
                  wordWrap: 'on',
                  padding: { top: 12, bottom: 12 },
                }}
              />
            )}
          </div>

          <div className="px-4 py-2.5 border-t border-border-subtle flex items-center justify-between gap-2 text-xs">
            <button
              type="button"
              disabled={questionIndex === 0}
              onClick={() => void handleSwitchQuestion(questionIndex - 1)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-border-subtle text-ink-secondary hover:text-ink-primary disabled:opacity-30 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Previous</span>
            </button>
            <span className="text-[11px] font-mono text-ink-muted">
              Question {questionIndex + 1} of {questions.length}
            </span>
            <button
              type="button"
              disabled={questionIndex === questions.length - 1}
              onClick={() => void handleSwitchQuestion(questionIndex + 1)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-border-subtle text-ink-secondary hover:text-ink-primary disabled:opacity-30 cursor-pointer"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </section>
      </div>

      {/* Reset confirmation modal */}
      {resetConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-modal-title"
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
        >
          <div className="hover-card w-full max-w-md border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-6 space-y-4">
            <h2 id="reset-modal-title" className="text-base font-semibold text-ink-primary">
              Reset to starter code?
            </h2>
            <p className="text-xs text-ink-secondary leading-relaxed">
              This will replace your current {CODING_LANGUAGE_LABELS[currentLanguage] ?? currentLanguage}{' '}
              draft for Question {questionIndex + 1}. Previous versioned submissions remain saved in
              history.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetConfirmOpen(false)}
                className="px-3 py-1.5 text-xs rounded-md border border-border-subtle text-ink-secondary hover:text-ink-primary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleResetStarter()}
                className="px-3 py-1.5 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink cursor-pointer"
              >
                Reset code
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Final attempt submission confirmation modal */}
      {finalConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="final-coding-modal-title"
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
        >
          <div className="hover-card w-full max-w-md border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-6 space-y-4">
            <h2 id="final-coding-modal-title" className="text-base font-semibold text-ink-primary">
              Finalize coding assessment?
            </h2>
            <p className="text-xs text-ink-secondary leading-relaxed">
              You have submitted code for{' '}
              <span className="font-mono text-ink-primary">
                {submittedQuestionIds.size} / {questions.length}
              </span>{' '}
              questions. Once finalized, your attempt is locked and cannot be edited again.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={finalSubmitting}
                onClick={() => setFinalConfirmOpen(false)}
                className="px-3 py-1.5 text-xs rounded-md border border-border-subtle text-ink-secondary hover:text-ink-primary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={finalSubmitting}
                onClick={() => void handleFinalSubmitAttempt()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink disabled:opacity-60 cursor-pointer"
              >
                {finalSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                <span>Confirm final submit</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
