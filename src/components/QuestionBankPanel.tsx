import { useCallback, useEffect, useState } from 'react';
import { Loader2, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  AssessmentRoundType,
  type ApiErrorResponse,
  type QuestionDetailRecruiterDto,
  type QuestionSummaryDto,
} from '../shared/types.ts';
import { QuestionEditorModal } from './QuestionEditorModal.tsx';

interface QuestionBankPanelProps {
  organizationId: string;
  canWrite: boolean;
}

export function QuestionBankPanel({ organizationId, canWrite }: QuestionBankPanelProps) {
  const [questions, setQuestions] = useState<QuestionSummaryDto[]>([]);
  const [topics, setTopics] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [topicFilter, setTopicFilter] = useState('');
  const [difficultyFilter, setDifficultyFilter] = useState('');

  const [editorOpen, setEditorOpen] = useState(false);
  const [editorType, setEditorType] = useState<AssessmentRoundType>(AssessmentRoundType.AI_CODING);
  const [editingQuestion, setEditingQuestion] = useState<QuestionDetailRecruiterDto | null>(null);

  const loadQuestions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('q', search.trim());
      if (typeFilter) qs.set('type', typeFilter);
      if (topicFilter) qs.set('topic', topicFilter);
      if (difficultyFilter) qs.set('difficulty', difficultyFilter);

      const [qRes, tRes] = await Promise.all([
        authFetch(`/api/organizations/${organizationId}/questions?${qs.toString()}`),
        authFetch(`/api/organizations/${organizationId}/questions/topics`),
      ]);
      const qBody = (await qRes.json()) as { questions: QuestionSummaryDto[] } | ApiErrorResponse;
      if (!qRes.ok) {
        throw new Error('error' in qBody ? qBody.error.message : 'Unable to load questions.');
      }
      setQuestions((qBody as { questions: QuestionSummaryDto[] }).questions);

      if (tRes.ok) {
        const tBody = (await tRes.json()) as { topics: string[] };
        setTopics(tBody.topics);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load question bank.');
    } finally {
      setLoading(false);
    }
  }, [organizationId, search, typeFilter, topicFilter, difficultyFilter]);

  useEffect(() => {
    void loadQuestions();
  }, [loadQuestions]);

  const handleOpenEdit = async (questionId: string) => {
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch(
        `/api/organizations/${organizationId}/questions/${questionId}?includeConfidential=true`,
      );
      const body = (await res.json()) as { question: QuestionDetailRecruiterDto } | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to load question.');
      }
      const q = (body as { question: QuestionDetailRecruiterDto }).question;
      setEditingQuestion(q);
      setEditorType(q.type);
      setEditorOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open question editor.');
    }
  };

  const handleDelete = async (question: QuestionSummaryDto) => {
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch(`/api/organizations/${organizationId}/questions/${question.id}`, {
        method: 'DELETE',
      });
      const body = (await res.json()) as { deleted: boolean } | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to delete question.');
      }
      setNotice(`Deleted "${question.title}".`);
      await loadQuestions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete question.');
    }
  };

  return (
    <div className="space-y-8">
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-xs font-medium text-ink-muted">Reusable repository</p>
          <h1 className="text-3xl font-semibold tracking-tight text-ink-primary">Question bank</h1>
          <p className="text-sm text-ink-secondary">
            Manage AI Coding and MCQ questions. Edits never alter previously published assessment
            snapshots.
          </p>
        </div>

        {canWrite && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setEditingQuestion(null);
                setEditorType(AssessmentRoundType.AI_CODING);
                setEditorOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Coding question</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingQuestion(null);
                setEditorType(AssessmentRoundType.MCQ);
                setEditorOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md border border-border-subtle bg-surface hover:bg-surface-elevated text-ink-primary cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>MCQ question</span>
            </button>
          </div>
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
      {notice && (
        <div
          role="status"
          className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300"
        >
          {notice}
        </div>
      )}

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
          <Search
            className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search title, prompt, or topic"
            className="w-full pl-9 pr-3 py-2 text-xs rounded-md border border-border-subtle bg-surface text-ink-primary placeholder:text-ink-muted"
          />
        </div>

        <select
          aria-label="Filter by question type"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="px-3 py-2 text-xs rounded-md border border-border-subtle bg-surface text-ink-primary"
        >
          <option value="">All types</option>
          <option value={AssessmentRoundType.AI_CODING}>AI Coding</option>
          <option value={AssessmentRoundType.MCQ}>MCQ</option>
        </select>

        <select
          aria-label="Filter by topic"
          value={topicFilter}
          onChange={(e) => setTopicFilter(e.target.value)}
          className="px-3 py-2 text-xs rounded-md border border-border-subtle bg-surface text-ink-primary"
        >
          <option value="">All topics</option>
          {topics.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by difficulty"
          value={difficultyFilter}
          onChange={(e) => setDifficultyFilter(e.target.value)}
          className="px-3 py-2 text-xs rounded-md border border-border-subtle bg-surface text-ink-primary"
        >
          <option value="">All difficulties</option>
          <option value="EASY">EASY</option>
          <option value="MEDIUM">MEDIUM</option>
          <option value="HARD">HARD</option>
        </select>
      </section>

      <section className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] overflow-x-auto">
        {loading ? (
          <div className="p-8 text-xs text-ink-muted flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            <span>Loading question bank...</span>
          </div>
        ) : questions.length === 0 ? (
          <div className="p-8 text-xs text-ink-muted">
            No questions match your filters. Create your first Coding or MCQ question to start
            building assessments.
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-border-subtle text-ink-muted font-medium">
                <th className="py-3 px-4">Question</th>
                <th className="py-3 px-4 whitespace-nowrap">Type</th>
                <th className="py-3 px-4 whitespace-nowrap">Topic</th>
                <th className="py-3 px-4 whitespace-nowrap">Difficulty</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Marks</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Assigned</th>
                {canWrite && <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {questions.map((q) => (
                <tr key={q.id} className="hover-row">
                  <td className="py-3 px-4 max-w-md">
                    <div className="font-medium text-ink-primary truncate">{q.title}</div>
                    <div className="text-ink-muted truncate mt-0.5">{q.statement}</div>
                  </td>
                  <td className="py-3 px-4 font-mono text-ink-secondary whitespace-nowrap">
                    {q.type}
                  </td>
                  <td className="py-3 px-4 text-ink-secondary whitespace-nowrap">{q.topic}</td>
                  <td className="py-3 px-4 whitespace-nowrap font-medium text-ink-primary">
                    {q.difficulty}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-ink-primary">
                    {q.defaultMarks}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-ink-muted">
                    {q.usageCount}
                  </td>
                  {canWrite && (
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => void handleOpenEdit(q.id)}
                          className="inline-flex items-center gap-1 text-accent hover:text-accent-hover font-medium cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          disabled={!q.canDelete}
                          onClick={() => void handleDelete(q)}
                          title={
                            q.canDelete
                              ? 'Delete question'
                              : 'Assigned questions cannot be deleted'
                          }
                          className="inline-flex items-center gap-1 text-red-400 hover:text-red-300 font-medium cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Delete</span>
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

      {editorOpen && (
        <QuestionEditorModal
          open={editorOpen}
          organizationId={organizationId}
          initialType={editorType}
          editingQuestion={editingQuestion}
          onClose={() => {
            setEditorOpen(false);
            setEditingQuestion(null);
          }}
          onSaved={loadQuestions}
        />
      )}
    </div>
  );
}
