import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ChevronDown, ChevronRight, Loader2, Plus, Search, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  AssessmentRoundType,
  type ApiErrorResponse,
  type AssessmentSummaryDto,
} from '../shared/types.ts';
import { AssessmentDetailView } from './AssessmentDetailView.tsx';

interface AssessmentsPanelProps {
  organizationId: string;
  canWrite: boolean;
  canPublish: boolean;
  canArchive: boolean;
  canInvite: boolean;
  canReadInvitations: boolean;
  canRevokeInvitations: boolean;
  canReadEvaluations: boolean;
  canRunEvaluations: boolean;
}

const DURATION_PRESETS = [30, 45, 60, 90] as const;

const STATUS_TABS = [
  { id: '', label: 'All' },
  { id: 'DRAFT', label: 'Draft' },
  { id: 'PUBLISHED', label: 'Published' },
  { id: 'ARCHIVED', label: 'Archived' },
] as const;

export function AssessmentsPanel({
  organizationId,
  canWrite,
  canPublish,
  canArchive,
  canInvite,
  canReadInvitations,
  canRevokeInvitations,
  canReadEvaluations,
  canRunEvaluations,
}: AssessmentsPanelProps) {
  const [items, setItems] = useState<AssessmentSummaryDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Quick-create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [type, setType] = useState<AssessmentRoundType>(AssessmentRoundType.AI_CODING);
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [showOptional, setShowOptional] = useState(false);
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const loadAssessments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('q', search.trim());
      if (typeFilter) qs.set('type', typeFilter);
      if (statusFilter) qs.set('status', statusFilter);

      const res = await authFetch(
        `/api/organizations/${organizationId}/assessments?${qs.toString()}`,
      );
      const body = (await res.json()) as { assessments: AssessmentSummaryDto[] } | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to load assessments.');
      }
      setItems((body as { assessments: AssessmentSummaryDto[] }).assessments);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load assessments.');
    } finally {
      setLoading(false);
    }
  }, [organizationId, search, typeFilter, statusFilter]);

  useEffect(() => {
    setSelectedId(null);
  }, [organizationId]);

  useEffect(() => {
    void loadAssessments();
  }, [loadAssessments]);

  const openCreateModal = () => {
    setCreateError(null);
    setShowOptional(false);
    setCreateOpen(true);
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      const res = await authFetch(`/api/organizations/${organizationId}/assessments`, {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          instructions: instructions.trim(),
          type,
          durationMinutes: Number(durationMinutes),
          startTime: startTime ? new Date(startTime).toISOString() : null,
          endTime: endTime ? new Date(endTime).toISOString() : null,
        }),
      });
      const body = (await res.json()) as { assessment: AssessmentSummaryDto } | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to create assessment.');
      }
      const created = (body as { assessment: AssessmentSummaryDto }).assessment;
      setCreateOpen(false);
      setTitle('');
      setDescription('');
      setInstructions('');
      setStartTime('');
      setEndTime('');
      setShowOptional(false);
      await loadAssessments();
      setSelectedId(created.id);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Unable to create assessment.');
    } finally {
      setCreating(false);
    }
  };

  if (selectedId) {
    return (
      <AssessmentDetailView
        organizationId={organizationId}
        assessmentId={selectedId}
        canWrite={canWrite}
        canPublish={canPublish}
        canArchive={canArchive}
        canInvite={canInvite}
        canReadInvitations={canReadInvitations}
        canRevokeInvitations={canRevokeInvitations}
        canReadEvaluations={canReadEvaluations}
        canRunEvaluations={canRunEvaluations}
        onBack={() => setSelectedId(null)}
        onChanged={loadAssessments}
      />
    );
  }

  return (
    <div className="space-y-8">
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-xs font-medium text-ink-muted">AI Coding · MCQ rounds</p>
          <h1 className="text-3xl font-semibold tracking-tight text-ink-primary">Assessments</h1>
          <p className="text-sm text-ink-secondary">
            Create a round in seconds, pick questions, publish, and share candidate invite links.
          </p>
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>New assessment</span>
          </button>
        )}
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300"
        >
          {error}
        </div>
      )}

      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Filter assessments by status"
          className="inline-flex items-center gap-1 p-1 rounded-lg border border-border-subtle bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] self-start"
        >
          {STATUS_TABS.map((t) => (
            <button
              key={t.id || 'all'}
              type="button"
              role="tab"
              aria-selected={statusFilter === t.id}
              onClick={() => setStatusFilter(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                statusFilter === t.id
                  ? 'bg-accent text-accent-ink'
                  : 'text-ink-secondary hover:text-ink-primary'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title..."
              className="w-full sm:w-56 pl-9 pr-3 py-2 text-xs rounded-md border border-border-subtle bg-surface text-ink-primary placeholder:text-ink-muted"
            />
          </div>

          <select
            aria-label="Filter by assessment type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-2 text-xs rounded-md border border-border-subtle bg-surface text-ink-primary"
          >
            <option value="">All types</option>
            <option value={AssessmentRoundType.AI_CODING}>AI Coding</option>
            <option value={AssessmentRoundType.MCQ}>MCQ</option>
          </select>
        </div>
      </section>

      <section className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] overflow-x-auto">
        {loading ? (
          <div className="p-8 text-xs text-ink-muted flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            <span>Loading assessments...</span>
          </div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-medium text-ink-primary">No assessments yet</p>
            <p className="text-xs text-ink-muted max-w-md mx-auto">
              Create an AI Coding or MCQ assessment, pick questions from your Question Bank, and
              publish when you are ready to invite candidates.
            </p>
            {canWrite && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Create your first assessment</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-border-subtle text-ink-muted font-medium">
                <th className="py-3 px-4">Title</th>
                <th className="py-3 px-4 whitespace-nowrap">Type</th>
                <th className="py-3 px-4 whitespace-nowrap">Status</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Duration</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Questions</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Marks</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {items.map((item) => (
                <tr key={item.id} className="hover-row">
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      className="text-left group cursor-pointer"
                    >
                      <div className="font-medium text-ink-primary group-hover:text-accent transition-colors">
                        {item.title}
                      </div>
                      {item.description && (
                        <div className="text-ink-muted truncate max-w-md mt-0.5">
                          {item.description}
                        </div>
                      )}
                    </button>
                  </td>
                  <td className="py-3 px-4 font-mono text-ink-secondary whitespace-nowrap">
                    {item.type === 'AI_CODING' ? 'AI Coding' : 'MCQ'}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <span
                      className={
                        item.status === 'PUBLISHED'
                          ? 'text-emerald-400 font-medium'
                          : item.status === 'ARCHIVED'
                            ? 'text-ink-muted'
                            : 'text-amber-400 font-medium'
                      }
                    >
                      {item.status === 'PUBLISHED'
                        ? 'Published'
                        : item.status === 'ARCHIVED'
                          ? 'Archived'
                          : 'Draft'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-ink-secondary">
                    {item.durationMinutes} min
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-ink-secondary">
                    {item.questionCount}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-ink-primary">
                    {item.totalMarks}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      className="text-accent hover:text-accent-hover font-medium cursor-pointer"
                    >
                      {item.status === 'DRAFT' ? 'Set up' : 'Open'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75">
          <div
            role="dialog"
            aria-modal="true"
            className="hover-card w-full max-w-md border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-6 space-y-5"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-ink-primary">New assessment</h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  You will add questions on the next screen.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Close modal"
                className="p-1.5 rounded-md text-ink-muted hover:text-ink-primary hover:bg-surface-elevated cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {createError && (
              <div
                role="alert"
                className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-xs text-red-300"
              >
                {createError}
              </div>
            )}

            <form onSubmit={handleCreate} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-ink-secondary">Round type</label>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: AssessmentRoundType.AI_CODING, label: 'AI Coding' },
                      { id: AssessmentRoundType.MCQ, label: 'MCQ' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setType(opt.id)}
                      className={`px-3 py-2 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                        type === opt.id
                          ? 'border-accent bg-accent/15 text-ink-primary'
                          : 'border-border-subtle bg-canvas text-ink-secondary hover:text-ink-primary'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="new-asmt-title" className="block text-xs font-medium text-ink-secondary">
                  Title
                </label>
                <input
                  id="new-asmt-title"
                  type="text"
                  required
                  minLength={3}
                  autoFocus
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Backend Screening Round 1"
                  className="w-full px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="new-asmt-dur" className="block text-xs font-medium text-ink-secondary">
                  Duration (minutes)
                </label>
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1">
                    {DURATION_PRESETS.map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => setDurationMinutes(mins)}
                        className={`px-2.5 py-2 text-xs font-mono tabular-nums rounded-md border cursor-pointer ${
                          durationMinutes === mins
                            ? 'border-accent bg-accent/15 text-ink-primary'
                            : 'border-border-subtle bg-canvas text-ink-secondary hover:text-ink-primary'
                        }`}
                      >
                        {mins}m
                      </button>
                    ))}
                  </div>
                  <input
                    id="new-asmt-dur"
                    type="number"
                    min={5}
                    max={360}
                    required
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className="w-20 px-2.5 py-2 text-xs font-mono tabular-nums rounded-md border border-border-subtle bg-canvas text-ink-primary"
                  />
                </div>
              </div>

              <div className="pt-1 border-t border-border-subtle">
                <button
                  type="button"
                  onClick={() => setShowOptional((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 text-xs text-ink-secondary hover:text-ink-primary py-1 cursor-pointer"
                >
                  {showOptional ? (
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>Optional description, instructions &amp; schedule</span>
                </button>

                {showOptional && (
                  <div className="space-y-3 pt-3">
                    <div className="space-y-1.5">
                      <label htmlFor="new-asmt-desc" className="block text-xs font-medium text-ink-secondary">
                        Description
                      </label>
                      <textarea
                        id="new-asmt-desc"
                        rows={2}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="Short internal summary"
                        className="w-full px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary resize-none"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="new-asmt-instr" className="block text-xs font-medium text-ink-secondary">
                        Candidate instructions
                      </label>
                      <textarea
                        id="new-asmt-instr"
                        rows={2}
                        value={instructions}
                        onChange={(e) => setInstructions(e.target.value)}
                        placeholder="Shown to candidates before starting"
                        className="w-full px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary resize-none"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label htmlFor="new-asmt-start" className="block text-xs font-medium text-ink-secondary">
                          Start window
                        </label>
                        <input
                          id="new-asmt-start"
                          type="datetime-local"
                          value={startTime}
                          onChange={(e) => setStartTime(e.target.value)}
                          className="w-full px-2 py-2 text-xs font-mono rounded-md border border-border-subtle bg-canvas text-ink-primary"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label htmlFor="new-asmt-end" className="block text-xs font-medium text-ink-secondary">
                          End window
                        </label>
                        <input
                          id="new-asmt-end"
                          type="datetime-local"
                          value={endTime}
                          onChange={(e) => setEndTime(e.target.value)}
                          className="w-full px-2 py-2 text-xs font-mono rounded-md border border-border-subtle bg-canvas text-ink-primary"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 text-xs font-medium rounded-md border border-border-subtle text-ink-secondary hover:text-ink-primary cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink disabled:opacity-60 cursor-pointer"
                >
                  {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                  <span>Create &amp; add questions</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
