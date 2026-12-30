import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Loader2,
  Plus,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  ApiErrorResponse,
  AssessmentDetailResponse,
  CandidatePreviewResponse,
  QuestionSummaryDto,
} from '../shared/types.ts';

import { AssessmentCandidatesTab } from './AssessmentCandidatesTab.tsx';
import { EvaluationResultsTab } from './EvaluationResultsTab.tsx';

type DetailTab = 'questions' | 'candidates' | 'evaluations' | 'preview' | 'details';

interface AssessmentDetailViewProps {
  organizationId: string;
  assessmentId: string;
  canWrite: boolean;
  canPublish: boolean;
  canArchive: boolean;
  canInvite: boolean;
  canReadInvitations: boolean;
  canRevokeInvitations: boolean;
  canReadEvaluations: boolean;
  canRunEvaluations: boolean;
  onBack: () => void;
  onChanged: () => Promise<void>;
}

interface DraftAssignmentItem {
  questionId: string;
  title: string;
  topic: string;
  difficulty: string;
  marks: number;
  hiddenTestCaseCount?: number;
}

export function AssessmentDetailView({
  organizationId,
  assessmentId,
  canWrite,
  canPublish,
  canArchive,
  canInvite,
  canReadInvitations,
  canRevokeInvitations,
  canReadEvaluations,
  canRunEvaluations,
  onBack,
  onChanged,
}: AssessmentDetailViewProps) {
  const [tab, setTab] = useState<DetailTab>('questions');
  const initializedTabRef = useRef(false);

  const [detail, setDetail] = useState<AssessmentDetailResponse | null>(null);
  const [bankQuestions, setBankQuestions] = useState<QuestionSummaryDto[]>([]);
  const [bankSearch, setBankSearch] = useState('');
  const [preview, setPreview] = useState<CandidatePreviewResponse | null>(null);

  const [loading, setLoading] = useState(true);
  const [savingAssignments, setSavingAssignments] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Editable draft form
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [draftItems, setDraftItems] = useState<DraftAssignmentItem[]>([]);
  const [marksDirty, setMarksDirty] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const detailUrl = canWrite
        ? `/api/organizations/${organizationId}/assessments/${assessmentId}?includeConfidential=true`
        : `/api/organizations/${organizationId}/assessments/${assessmentId}`;

      const res = await authFetch(detailUrl);
      const body = (await res.json()) as AssessmentDetailResponse | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to load assessment.');
      }
      const data = body as AssessmentDetailResponse;
      setDetail(data);
      setTitle(data.assessment.title);
      setDescription(data.assessment.description);
      setInstructions(data.assessment.instructions);
      setDurationMinutes(data.assessment.durationMinutes);
      setStartTime(data.assessment.startTime ? data.assessment.startTime.slice(0, 16) : '');
      setEndTime(data.assessment.endTime ? data.assessment.endTime.slice(0, 16) : '');
      setDraftItems(
        data.questions.map((q) => ({
          questionId: q.questionId,
          title: q.title,
          topic: q.topic,
          difficulty: q.difficulty,
          marks: q.marks,
          hiddenTestCaseCount: q.hiddenTestCaseCount,
        })),
      );
      setMarksDirty(false);

      if (!initializedTabRef.current) {
        initializedTabRef.current = true;
        setTab(data.assessment.status === 'DRAFT' ? 'questions' : 'candidates');
      }

      if (data.assessment.status === 'DRAFT' && canWrite) {
        const bRes = await authFetch(
          `/api/organizations/${organizationId}/questions?type=${data.assessment.type}&limit=100`,
        );
        if (bRes.ok) {
          const bBody = (await bRes.json()) as { questions: QuestionSummaryDto[] };
          setBankQuestions(bBody.questions);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load assessment.');
    } finally {
      setLoading(false);
    }
  }, [organizationId, assessmentId, canWrite]);

  const loadPreview = useCallback(async () => {
    setError(null);
    try {
      const res = await authFetch(
        `/api/organizations/${organizationId}/assessments/${assessmentId}/candidate-preview`,
      );
      const body = (await res.json()) as CandidatePreviewResponse | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to load preview.');
      }
      setPreview(body as CandidatePreviewResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load candidate preview.');
    }
  }, [organizationId, assessmentId]);

  useEffect(() => {
    initializedTabRef.current = false;
    void loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    if (tab === 'preview') void loadPreview();
  }, [tab, loadPreview]);

  const isDraft = detail?.assessment.status === 'DRAFT';
  const isPublished = detail?.assessment.status === 'PUBLISHED';
  const editable = Boolean(isDraft && canWrite);

  const missingHiddenTests = useMemo(() => {
    if (!detail || detail.assessment.type !== 'AI_CODING' || !canWrite) return [];
    return draftItems.filter((item) => item.hiddenTestCaseCount === 0);
  }, [detail, draftItems, canWrite]);

  const persistAssignments = useCallback(
    async (nextItems: DraftAssignmentItem[], successMessage: string): Promise<boolean> => {
      setSavingAssignments(true);
      setError(null);
      setNotice(null);
      try {
        const res = await authFetch(
          `/api/organizations/${organizationId}/assessments/${assessmentId}/questions`,
          {
            method: 'PUT',
            body: JSON.stringify({
              items: nextItems.map((item) => ({
                questionId: item.questionId,
                marks: Math.max(1, Number(item.marks) || 1),
              })),
            }),
          },
        );
        const body = (await res.json()) as
          | { totalMarks: number; questionCount: number }
          | ApiErrorResponse;
        if (!res.ok) {
          throw new Error('error' in body ? body.error.message : 'Unable to update questions.');
        }
        setNotice(successMessage);
        setMarksDirty(false);
        await loadDetail();
        await onChanged();
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to update question assignments.');
        return false;
      } finally {
        setSavingAssignments(false);
      }
    },
    [organizationId, assessmentId, loadDetail, onChanged],
  );

  const handleAssignQuestion = async (q: QuestionSummaryDto) => {
    const nextItems: DraftAssignmentItem[] = [
      ...draftItems,
      {
        questionId: q.id,
        title: q.title,
        topic: q.topic,
        difficulty: q.difficulty,
        marks: q.defaultMarks,
      },
    ];
    await persistAssignments(nextItems, `Added "${q.title}".`);
  };

  const handleRemoveQuestion = async (questionId: string, titleText: string) => {
    const nextItems = draftItems.filter((row) => row.questionId !== questionId);
    await persistAssignments(nextItems, `Removed "${titleText}".`);
  };

  const handleMoveQuestion = async (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= draftItems.length) return;
    const nextItems = [...draftItems];
    const [moved] = nextItems.splice(index, 1);
    nextItems.splice(target, 0, moved);
    setDraftItems(nextItems);
    await persistAssignments(nextItems, 'Question order updated.');
  };

  const handleSaveDetails = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch(
        `/api/organizations/${organizationId}/assessments/${assessmentId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            title: title.trim(),
            description: description.trim(),
            instructions: instructions.trim(),
            durationMinutes: Number(durationMinutes),
            startTime: startTime ? new Date(startTime).toISOString() : null,
            endTime: endTime ? new Date(endTime).toISOString() : null,
          }),
        },
      );
      const body = (await res.json()) as ApiErrorResponse | { assessment: unknown };
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to update draft.');
      }
      setNotice('Assessment details saved.');
      await loadDetail();
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save assessment.');
    } finally {
      setBusy(false);
    }
  };

  const handlePublish = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (marksDirty) {
        const saved = await persistAssignments(draftItems, 'Saved latest marks.');
        if (!saved) {
          setBusy(false);
          return;
        }
      }

      const res = await authFetch(
        `/api/organizations/${organizationId}/assessments/${assessmentId}/publish`,
        { method: 'POST' },
      );
      const body = (await res.json()) as { snapshotVersion: number } | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to publish assessment.');
      }
      setNotice(
        `Published as snapshot v${(body as { snapshotVersion: number }).snapshotVersion}. You can now invite candidates.`,
      );
      await loadDetail();
      await onChanged();
      setTab('candidates');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish assessment.');
    } finally {
      setBusy(false);
    }
  };

  const handleArchive = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch(
        `/api/organizations/${organizationId}/assessments/${assessmentId}/archive`,
        { method: 'POST' },
      );
      const body = (await res.json()) as ApiErrorResponse | { assessment: unknown };
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to archive assessment.');
      }
      setNotice('Assessment archived.');
      await loadDetail();
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to archive assessment.');
    } finally {
      setBusy(false);
    }
  };

  const totalDraftMarks = draftItems.reduce((sum, item) => sum + Number(item.marks || 0), 0);
  const assignedIds = useMemo(() => new Set(draftItems.map((i) => i.questionId)), [draftItems]);
  const availableQuestions = useMemo(() => {
    const query = bankSearch.trim().toLowerCase();
    return bankQuestions.filter((q) => {
      if (assignedIds.has(q.id)) return false;
      if (!query) return true;
      return (
        q.title.toLowerCase().includes(query) ||
        q.topic.toLowerCase().includes(query) ||
        q.difficulty.toLowerCase().includes(query)
      );
    });
  }, [bankQuestions, assignedIds, bankSearch]);

  if (loading || !detail) {
    return (
      <div className="hover-card p-8 border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] text-xs text-ink-muted flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
        <span>Loading assessment...</span>
      </div>
    );
  }

  const readyToPublish = draftItems.length > 0 && missingHiddenTests.length === 0;

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs text-ink-secondary hover:text-ink-primary cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Back to assessments</span>
        </button>

        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-ink-muted">
              {detail.assessment.type === 'AI_CODING' ? 'AI Coding' : 'MCQ'} ·{' '}
              <span
                className={
                  isPublished
                    ? 'text-emerald-400'
                    : isDraft
                      ? 'text-amber-400'
                      : 'text-ink-muted'
                }
              >
                {detail.assessment.status === 'PUBLISHED'
                  ? 'Published'
                  : detail.assessment.status === 'ARCHIVED'
                    ? 'Archived'
                    : 'Draft'}
              </span>
              {detail.source === 'published-snapshot'
                ? ` · Snapshot v${detail.snapshotVersion ?? 1}`
                : ''}
            </p>
            <h1 className="text-3xl font-semibold tracking-tight text-ink-primary">
              {detail.assessment.title}
            </h1>
            <p className="text-xs font-mono tabular-nums text-ink-secondary">
              {detail.assessment.durationMinutes} min · {totalDraftMarks} marks ·{' '}
              {draftItems.length} question{draftItems.length === 1 ? '' : 's'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isDraft && canPublish && (
              <button
                type="button"
                disabled={busy || savingAssignments || !readyToPublish}
                onClick={() => void handlePublish()}
                title={
                  draftItems.length === 0
                    ? 'Add at least 1 question first'
                    : missingHiddenTests.length > 0
                      ? 'Add hidden test cases to assigned coding questions in Question Bank'
                      : 'Publish immutable snapshot'
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {busy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Publish assessment</span>
              </button>
            )}
            {detail.assessment.status !== 'ARCHIVED' && canArchive && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleArchive()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md border border-border-subtle bg-surface hover:bg-surface-elevated text-ink-primary disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Archive</span>
              </button>
            )}
          </div>
        </div>

        {/* Concise 3-step readiness bar for drafts */}
        {isDraft && (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3 px-4 rounded-lg border border-border-subtle bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] text-xs">
            <button
              type="button"
              onClick={() => setTab('questions')}
              className="inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span
                className={
                  readyToPublish ? 'text-emerald-400 font-medium' : 'text-ink-primary font-medium'
                }
              >
                {readyToPublish ? (
                  <Check className="w-3.5 h-3.5 inline mr-1" aria-hidden="true" />
                ) : (
                  '1. '
                )}
                Add questions
              </span>
              <span className="text-ink-muted font-mono tabular-nums">({draftItems.length})</span>
            </button>
            <span className="text-ink-muted" aria-hidden="true">
              →
            </span>
            <span
              className={
                readyToPublish ? 'text-ink-primary font-medium' : 'text-ink-muted'
              }
            >
              2. Publish snapshot
            </span>
            <span className="text-ink-muted" aria-hidden="true">
              →
            </span>
            <button
              type="button"
              onClick={() => setTab('candidates')}
              className="text-ink-muted hover:text-ink-primary cursor-pointer"
            >
              3. Invite candidates
            </button>
          </div>
        )}

        <div
          role="tablist"
          aria-label="Assessment sections"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg border border-border-subtle bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)]"
        >
          {(
            [
              { id: 'questions', label: `Questions (${draftItems.length})` },
              { id: 'candidates', label: 'Candidates' },
              ...(canReadEvaluations
                ? [{ id: 'evaluations' as const, label: 'Evaluations' }]
                : []),
              { id: 'preview', label: 'Preview' },
              { id: 'details', label: 'Settings' },
            ] as { id: DetailTab; label: string }[]
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                tab === item.id
                  ? 'bg-accent text-accent-ink'
                  : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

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

      {isDraft && missingHiddenTests.length > 0 && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" aria-hidden="true" />
          <span>
            {missingHiddenTests.length === 1
              ? `"${missingHiddenTests[0].title}" needs at least 1 hidden test case before publishing.`
              : `${missingHiddenTests.length} coding questions need at least 1 hidden test case before publishing.`}{' '}
            Open Question Bank, edit the question, add a hidden test case, and return here to
            publish.
          </span>
        </div>
      )}

      {tab === 'questions' && (
        <div className="space-y-6">
          <section className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] overflow-x-auto">
            <div className="px-5 py-4 border-b border-border-subtle flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-ink-primary">Assigned questions</h2>
                <p className="text-xs text-ink-muted font-mono tabular-nums mt-0.5">
                  {draftItems.length} assigned · {totalDraftMarks} total marks
                  {savingAssignments ? ' · Saving...' : editable ? ' · Changes save automatically' : ''}
                </p>
              </div>
              {editable && marksDirty && (
                <button
                  type="button"
                  disabled={savingAssignments}
                  onClick={() => void persistAssignments(draftItems, 'Marks updated.')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink disabled:opacity-60 cursor-pointer"
                >
                  {savingAssignments && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  )}
                  <span>Save marks</span>
                </button>
              )}
            </div>

            {draftItems.length === 0 ? (
              <div className="p-6 text-xs text-ink-muted">
                No questions assigned yet. Click <span className="text-ink-primary">Add</span> on
                any question below to include it in this assessment.
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-border-subtle text-ink-muted font-medium">
                    <th className="py-3 px-4 w-14">#</th>
                    <th className="py-3 px-4">Question</th>
                    <th className="py-3 px-4">Topic</th>
                    <th className="py-3 px-4">Difficulty</th>
                    <th className="py-3 px-4 w-28">Marks</th>
                    {editable && <th className="py-3 px-4 text-right w-32">Order</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {draftItems.map((item, idx) => (
                    <tr key={item.questionId}>
                      <td className="py-3 px-4 font-mono tabular-nums text-ink-muted">
                        {String(idx + 1).padStart(2, '0')}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-ink-primary">{item.title}</div>
                        {isDraft &&
                          detail.assessment.type === 'AI_CODING' &&
                          item.hiddenTestCaseCount === 0 && (
                            <div className="text-[11px] text-amber-300 mt-0.5">
                              Missing hidden test case — add one in Question Bank before publishing
                            </div>
                          )}
                      </td>
                      <td className="py-3 px-4 text-ink-secondary">{item.topic}</td>
                      <td className="py-3 px-4 text-ink-secondary">{item.difficulty}</td>
                      <td className="py-3 px-4">
                        {editable ? (
                          <input
                            type="number"
                            min={1}
                            max={500}
                            aria-label={`Marks for ${item.title}`}
                            value={item.marks}
                            onChange={(e) => {
                              setMarksDirty(true);
                              setDraftItems((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, marks: Number(e.target.value) } : row,
                                ),
                              );
                            }}
                            className="w-20 px-2 py-1 text-xs font-mono tabular-nums rounded border border-border-subtle bg-canvas text-ink-primary"
                          />
                        ) : (
                          <span className="font-mono tabular-nums text-ink-primary">
                            {item.marks}
                          </span>
                        )}
                      </td>
                      {editable && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-label="Move up"
                              disabled={idx === 0 || savingAssignments}
                              onClick={() => void handleMoveQuestion(idx, -1)}
                              className="p-1 rounded border border-border-subtle text-ink-secondary hover:text-ink-primary disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-label="Move down"
                              disabled={idx === draftItems.length - 1 || savingAssignments}
                              onClick={() => void handleMoveQuestion(idx, 1)}
                              className="p-1 rounded border border-border-subtle text-ink-secondary hover:text-ink-primary disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-label="Remove from assessment"
                              disabled={savingAssignments}
                              onClick={() => void handleRemoveQuestion(item.questionId, item.title)}
                              className="p-1 rounded border border-border-subtle text-red-400 hover:text-red-300 disabled:opacity-30 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {editable && (
            <section className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] overflow-x-auto">
              <div className="px-5 py-4 border-b border-border-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-ink-primary">
                  Add {detail.assessment.type === 'AI_CODING' ? 'coding' : 'MCQ'} questions
                </h2>
                <div className="relative">
                  <Search
                    className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={bankSearch}
                    onChange={(e) => setBankSearch(e.target.value)}
                    placeholder="Filter by title or topic..."
                    className="w-full sm:w-56 pl-9 pr-3 py-1.5 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary placeholder:text-ink-muted"
                  />
                </div>
              </div>
              {availableQuestions.length === 0 ? (
                <div className="p-6 text-xs text-ink-muted">
                  {bankQuestions.length === 0
                    ? `No ${detail.assessment.type === 'AI_CODING' ? 'AI Coding' : 'MCQ'} questions in your Question Bank yet. Create one in Question Bank or generate one in AI Question Studio.`
                    : 'No matching unassigned questions.'}
                </div>
              ) : (
                <table className="w-full text-left border-collapse text-xs">
                  <tbody className="divide-y divide-border-subtle">
                    {availableQuestions.map((q) => (
                      <tr key={q.id} className="hover-row">
                        <td className="py-3 px-4 font-medium text-ink-primary">{q.title}</td>
                        <td className="py-3 px-4 text-ink-secondary">{q.topic}</td>
                        <td className="py-3 px-4 text-ink-secondary">{q.difficulty}</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-ink-muted whitespace-nowrap">
                          {q.defaultMarks} marks
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            disabled={savingAssignments}
                            onClick={() => void handleAssignQuestion(q)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-border-subtle bg-canvas hover:bg-accent/15 hover:border-accent/50 text-accent font-medium disabled:opacity-50 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Add</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}
        </div>
      )}

      {tab === 'candidates' && (
        <AssessmentCandidatesTab
          organizationId={organizationId}
          assessmentId={assessmentId}
          assessmentStatus={detail.assessment.status}
          canInvite={canInvite}
          canReadInvitations={canReadInvitations}
          canRevokeInvitations={canRevokeInvitations}
        />
      )}

      {tab === 'evaluations' && canReadEvaluations && (
        <EvaluationResultsTab
          organizationId={organizationId}
          assessmentId={assessmentId}
          canWriteConfig={canWrite}
          canRunEvaluation={canRunEvaluations}
        />
      )}

      {tab === 'preview' && (
        <section className="space-y-4">
          <div className="rounded-md border border-border-subtle bg-surface px-5 py-3 text-xs text-ink-secondary">
            Candidate-safe preview. Correct MCQ answers, explanations, and hidden coding test cases
            are never sent to candidates.
          </div>

          {!preview ? (
            <div className="hover-card p-8 border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] text-xs text-ink-muted flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>Loading preview...</span>
            </div>
          ) : (
            <div className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-6 space-y-6">
              <div className="border-b border-border-subtle pb-4 space-y-2">
                <h2 className="text-xl font-semibold text-ink-primary">
                  {preview.assessment.title}
                </h2>
                {preview.assessment.description && (
                  <p className="text-xs text-ink-secondary">{preview.assessment.description}</p>
                )}
                <p className="text-xs font-mono tabular-nums text-ink-muted">
                  {preview.assessment.type === 'AI_CODING' ? 'AI Coding' : 'MCQ'} ·{' '}
                  {preview.assessment.durationMinutes} min · {preview.assessment.totalMarks} marks
                </p>
                {preview.assessment.instructions && (
                  <p className="text-xs text-ink-secondary pt-2 leading-relaxed">
                    {preview.assessment.instructions}
                  </p>
                )}
              </div>

              {preview.questions.length === 0 ? (
                <p className="text-xs text-ink-muted">No questions assigned yet.</p>
              ) : (
                <div className="space-y-6 divide-y divide-border-subtle">
                  {preview.questions.map((q, idx) => (
                    <div key={q.questionId} className="pt-6 first:pt-0 space-y-3">
                      <div className="flex items-baseline justify-between gap-4">
                        <h3 className="text-sm font-semibold text-ink-primary">
                          {idx + 1}. {q.title}
                        </h3>
                        <span className="text-xs font-mono tabular-nums text-ink-muted whitespace-nowrap">
                          {q.difficulty} · {q.marks} marks
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-ink-secondary whitespace-pre-wrap">
                        {q.statement}
                      </p>

                      {q.type === 'MCQ' && q.mcqOptions && (
                        <ul className="space-y-1.5 text-xs text-ink-primary pl-1">
                          {q.mcqOptions.map((opt) => (
                            <li key={opt.optionIndex} className="flex gap-2">
                              <span className="font-mono text-ink-muted">{opt.label}.</span>
                              <span>{opt.text}</span>
                            </li>
                          ))}
                        </ul>
                      )}

                      {q.type === 'AI_CODING' && q.codingDetails && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                          <div className="rounded border border-border-subtle bg-canvas p-3">
                            <div className="text-[11px] text-ink-muted mb-1">Sample input</div>
                            <pre className="font-mono text-ink-secondary whitespace-pre-wrap">
                              {q.codingDetails.sampleInput || '—'}
                            </pre>
                          </div>
                          <div className="rounded border border-border-subtle bg-canvas p-3">
                            <div className="text-[11px] text-ink-muted mb-1">Sample output</div>
                            <pre className="font-mono text-ink-secondary whitespace-pre-wrap">
                              {q.codingDetails.sampleOutput || '—'}
                            </pre>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {tab === 'details' && (
        <form
          onSubmit={handleSaveDetails}
          className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-6 space-y-4 max-w-3xl"
        >
          {!isDraft && (
            <div className="rounded-md border border-border-subtle bg-canvas px-4 py-3 text-xs text-ink-secondary">
              This assessment is {detail.assessment.status.toLowerCase()}. Published snapshots are
              locked so later Question Bank edits will never affect active candidates.
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="asmt-title" className="block text-xs font-medium text-ink-secondary">
              Title
            </label>
            <input
              id="asmt-title"
              type="text"
              required
              disabled={!editable}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary disabled:opacity-60"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="asmt-dur" className="block text-xs font-medium text-ink-secondary">
                Duration (minutes)
              </label>
              <input
                id="asmt-dur"
                type="number"
                min={5}
                max={360}
                required
                disabled={!editable}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-md border border-border-subtle bg-canvas text-ink-primary disabled:opacity-60"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="asmt-start" className="block text-xs font-medium text-ink-secondary">
                Start window (optional)
              </label>
              <input
                id="asmt-start"
                type="datetime-local"
                disabled={!editable}
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-md border border-border-subtle bg-canvas text-ink-primary disabled:opacity-60"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="asmt-end" className="block text-xs font-medium text-ink-secondary">
                End window (optional)
              </label>
              <input
                id="asmt-end"
                type="datetime-local"
                disabled={!editable}
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-md border border-border-subtle bg-canvas text-ink-primary disabled:opacity-60"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="asmt-desc" className="block text-xs font-medium text-ink-secondary">
              Description (optional)
            </label>
            <textarea
              id="asmt-desc"
              rows={2}
              disabled={!editable}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary disabled:opacity-60 resize-none"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="asmt-instr" className="block text-xs font-medium text-ink-secondary">
              Candidate instructions (optional)
            </label>
            <textarea
              id="asmt-instr"
              rows={3}
              disabled={!editable}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary disabled:opacity-60 resize-y"
            />
          </div>

          {editable && (
            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink disabled:opacity-60 cursor-pointer"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                <span>Save settings</span>
              </button>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
