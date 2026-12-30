import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  Code2,
  ListChecks,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  CODING_LANGUAGE_LABELS,
  WORKSPACE_CODING_LANGUAGES,
  type AIGatewayStatusResponse,
  type AIModelCatalogDto,
  type AIQuestionDraftDto,
  type AIUsageSummaryDto,
  type ApiErrorResponse,
  type QuestionDifficulty,
  type WorkspaceCodingLanguage,
} from '../shared/types.ts';

interface AIGatewayPanelProps {
  organizationId: string;
  canWriteQuestions: boolean;
}

type StudioView = 'workspace' | 'models';
type DraftFilter = 'DRAFT' | 'APPROVED' | 'DISCARDED' | 'ALL';

const CODING_PRESETS: Array<{
  label: string;
  topic: string;
  difficulty: QuestionDifficulty;
  language: WorkspaceCodingLanguage;
  minutes: number;
  constraints: string;
}> = [
  {
    label: 'Arrays & Hash Maps',
    topic: 'Hash Maps & Prefix Sums',
    difficulty: 'MEDIUM',
    language: 'python',
    minutes: 30,
    constraints: 'Array length n <= 10^5, aim for O(n) time and O(n) space.',
  },
  {
    label: 'Graphs & Shortest Path',
    topic: 'Graphs & BFS Traversal',
    difficulty: 'MEDIUM',
    language: 'cpp',
    minutes: 40,
    constraints: 'Up to 50,000 nodes and 100,000 edges, handle disconnected components.',
  },
  {
    label: 'Async Rate Limiter',
    topic: 'Sliding Window & Queue Design',
    difficulty: 'HARD',
    language: 'javascript',
    minutes: 45,
    constraints: 'Timestamps in milliseconds up to 10^9, deterministic FIFO ordering.',
  },
];

const MCQ_PRESETS: Array<{
  label: string;
  topic: string;
  subtopic: string;
  difficulty: QuestionDifficulty;
  count: number;
}> = [
  {
    label: 'Operating Systems',
    topic: 'Operating Systems',
    subtopic: 'Processes, Threads & Deadlocks',
    difficulty: 'MEDIUM',
    count: 3,
  },
  {
    label: 'Databases & SQL',
    topic: 'Relational Databases & SQL',
    subtopic: 'Indexing, Joins & Transactions',
    difficulty: 'MEDIUM',
    count: 3,
  },
  {
    label: 'Backend & HTTP',
    topic: 'Web Architecture & REST APIs',
    subtopic: 'HTTP Caching, Status Codes & Auth',
    difficulty: 'EASY',
    count: 4,
  },
];

function pickPreferredModel(
  models: AIModelCatalogDto[],
  provider: 'groq' | 'gemini',
  configuredModelId: string | null | undefined,
): string {
  const matching = models.filter((m) => m.provider === provider);
  if (matching.length === 0) return '';
  if (configuredModelId && matching.some((m) => m.modelId === configuredModelId)) {
    return configuredModelId;
  }
  if (provider === 'gemini') {
    const flashLite = matching.find((m) => m.modelId === 'gemini-3.5-flash-lite');
    if (flashLite) return flashLite.modelId;
  }
  const active = matching.find((m) => m.freeTierStatus !== 'limited-or-enterprise');
  return active?.modelId ?? matching[0].modelId;
}

export function AIGatewayPanel({ organizationId, canWriteQuestions }: AIGatewayPanelProps) {
  const [studioView, setStudioView] = useState<StudioView>('workspace');
  const [status, setStatus] = useState<AIGatewayStatusResponse | null>(null);
  const [usage, setUsage] = useState<AIUsageSummaryDto | null>(null);
  const [drafts, setDrafts] = useState<AIQuestionDraftDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [genTab, setGenTab] = useState<'AI_CODING' | 'MCQ'>('AI_CODING');
  const [providerChoice, setProviderChoice] = useState<'groq' | 'gemini' | null>(null);
  const [modelOverride, setModelOverride] = useState<string>('');
  const [skipCache, setSkipCache] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generatingTestsId, setGeneratingTestsId] = useState<string | null>(null);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [draftFilter, setDraftFilter] = useState<DraftFilter>('DRAFT');
  const [expandedStarterId, setExpandedStarterId] = useState<string | null>(null);
  const [expandedHiddenId, setExpandedHiddenId] = useState<string | null>(null);

  // Coding generation inputs
  const [codingTopic, setCodingTopic] = useState('Hash Maps & Prefix Sums');
  const [codingDifficulty, setCodingDifficulty] = useState<QuestionDifficulty>('MEDIUM');
  const [codingLanguage, setCodingLanguage] = useState<WorkspaceCodingLanguage>('python');
  const [codingMinutes, setCodingMinutes] = useState(30);
  const [codingConstraints, setCodingConstraints] = useState(
    'Array length n <= 10^5, aim for O(n) time and O(n) space.',
  );

  // MCQ generation inputs
  const [mcqTopic, setMcqTopic] = useState('Operating Systems');
  const [mcqSubtopic, setMcqSubtopic] = useState('Processes, Threads & Deadlocks');
  const [mcqDifficulty, setMcqDifficulty] = useState<QuestionDifficulty>('MEDIUM');
  const [mcqCount, setMcqCount] = useState(3);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statusRes, usageRes, draftsRes] = await Promise.all([
        authFetch('/api/ai/status'),
        authFetch(`/api/organizations/${organizationId}/ai/usage`),
        authFetch(`/api/organizations/${organizationId}/ai/drafts`),
      ]);

      if (statusRes.ok) {
        const s = (await statusRes.json()) as AIGatewayStatusResponse;
        setStatus(s);
        setProviderChoice((current) => {
          if (current) return current;
          const primaryInfo = s.providers.find((p) => p.id === s.primaryProvider);
          if (primaryInfo?.apiKeyConfigured) return primaryInfo.id;
          const readyFallback = s.providers.find((p) => p.apiKeyConfigured);
          return readyFallback?.id ?? s.primaryProvider;
        });
      }
      if (usageRes.ok) {
        const u = (await usageRes.json()) as { usage: AIUsageSummaryDto };
        setUsage(u.usage);
      }
      if (draftsRes.ok) {
        const d = (await draftsRes.json()) as { drafts: AIQuestionDraftDto[] };
        setDrafts(d.drafts);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load AI Question Studio.');
    } finally {
      setLoading(false);
    }
  }, [organizationId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const activeProvider: 'groq' | 'gemini' = providerChoice ?? status?.primaryProvider ?? 'gemini';
  const activeProviderInfo = status?.providers.find((p) => p.id === activeProvider) ?? null;
  const anyProviderReady = Boolean(status?.providers.some((p) => p.apiKeyConfigured));

  const catalogForProvider = useMemo(
    () => status?.modelCatalog.filter((m) => m.provider === activeProvider) ?? [],
    [status, activeProvider],
  );

  useEffect(() => {
    if (catalogForProvider.length > 0 && !catalogForProvider.some((m) => m.modelId === modelOverride)) {
      setModelOverride(
        pickPreferredModel(
          status?.modelCatalog ?? [],
          activeProvider,
          activeProviderInfo?.configuredModelId,
        ),
      );
    }
  }, [activeProvider, catalogForProvider, activeProviderInfo, modelOverride, status]);

  const draftCounts = useMemo(() => {
    const counts = { DRAFT: 0, APPROVED: 0, DISCARDED: 0, ALL: drafts.length };
    for (const d of drafts) {
      if (d.status === 'DRAFT') counts.DRAFT += 1;
      else if (d.status === 'APPROVED') counts.APPROVED += 1;
      else if (d.status === 'DISCARDED') counts.DISCARDED += 1;
    }
    return counts;
  }, [drafts]);

  const visibleDrafts = useMemo(
    () => (draftFilter === 'ALL' ? drafts : drafts.filter((d) => d.status === draftFilter)),
    [drafts, draftFilter],
  );

  const handleGenerateCoding = async (e: FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    setError(null);
    setNotice(null);
    try {
      const safeMinutes = Number.isFinite(codingMinutes)
        ? Math.min(180, Math.max(5, Math.round(codingMinutes)))
        : 30;
      const res = await authFetch(
        `/api/organizations/${organizationId}/ai/questions/coding/generate`,
        {
          method: 'POST',
          body: JSON.stringify({
            topic: codingTopic.trim(),
            difficulty: codingDifficulty,
            language: codingLanguage,
            expectedSolvingMinutes: safeMinutes,
            constraintsNote: codingConstraints.trim() || undefined,
            provider: activeProvider,
            modelId: modelOverride || undefined,
            skipCache,
          }),
        },
      );
      const body = (await res.json()) as
        | { draft: AIQuestionDraftDto; cacheHit: boolean }
        | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Coding generation failed.');
      }
      const ok = body as { draft: AIQuestionDraftDto; cacheHit: boolean };
      setDraftFilter('DRAFT');
      const hiddenCount = Array.isArray(ok.draft.generatedPayload.hiddenTestCases)
        ? ok.draft.generatedPayload.hiddenTestCases.length
        : 0;
      const sampleCount = Array.isArray(ok.draft.generatedPayload.sampleTestCases)
        ? ok.draft.generatedPayload.sampleTestCases.length
        : 0;
      setNotice(
        `Draft "${String(ok.draft.generatedPayload.title ?? 'Coding Question')}" is ready for review` +
          (hiddenCount > 0 ? ` (${sampleCount} sample · ${hiddenCount} hidden test cases)` : '') +
          `${ok.cacheHit ? ' — from cache; toggle "Generate fresh variation" for a new problem.' : '.'}`,
      );
      if (hiddenCount > 0) setExpandedHiddenId(ok.draft.id);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate coding question.');
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerateMcq = async (e: FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    setError(null);
    setNotice(null);
    try {
      const safeCount = Number.isFinite(mcqCount)
        ? Math.min(5, Math.max(1, Math.round(mcqCount)))
        : 3;
      const res = await authFetch(
        `/api/organizations/${organizationId}/ai/questions/mcq/generate`,
        {
          method: 'POST',
          body: JSON.stringify({
            topic: mcqTopic.trim(),
            subtopic: mcqSubtopic.trim() || undefined,
            difficulty: mcqDifficulty,
            questionCount: safeCount,
            provider: activeProvider,
            modelId: modelOverride || undefined,
            skipCache,
          }),
        },
      );
      const body = (await res.json()) as
        | { drafts: AIQuestionDraftDto[]; cacheHit: boolean }
        | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'MCQ generation failed.');
      }
      const ok = body as { drafts: AIQuestionDraftDto[]; cacheHit: boolean };
      setDraftFilter('DRAFT');
      setNotice(
        `Created ${ok.drafts.length} MCQ draft${ok.drafts.length === 1 ? '' : 's'} for review${ok.cacheHit ? ' (from cache)' : ''}.`,
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate MCQs.');
    } finally {
      setGenerating(false);
    }
  };

  const handleApproveDraft = async (draftId: string, roundType: 'AI_CODING' | 'MCQ') => {
    setReviewingId(draftId);
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch(
        `/api/organizations/${organizationId}/ai/drafts/${draftId}/approve`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      const body = (await res.json()) as
        | { questionId: string; hiddenTestCaseCount?: number }
        | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to approve draft.');
      }
      const hiddenCount = 'hiddenTestCaseCount' in body ? (body.hiddenTestCaseCount ?? 0) : 0;
      setNotice(
        roundType === 'AI_CODING'
          ? hiddenCount > 0
            ? `Approved with ${hiddenCount} hidden test case${hiddenCount === 1 ? '' : 's'} saved securely in Question Bank. Ready to attach and publish.`
            : 'Approved and added to your Question Bank. Add at least 1 hidden test case in Question Bank before publishing an AI Coding assessment.'
          : 'Approved and added to your Question Bank. You can now attach it to any MCQ assessment.',
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to approve draft.');
    } finally {
      setReviewingId(null);
    }
  };

  const handleGenerateTestCases = async (draftId: string) => {
    setGeneratingTestsId(draftId);
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch(
        `/api/organizations/${organizationId}/ai/drafts/${draftId}/generate-test-cases`,
        {
          method: 'POST',
          body: JSON.stringify({
            provider: activeProvider,
            modelId: modelOverride || undefined,
            skipCache,
          }),
        },
      );
      const body = (await res.json()) as { draft: AIQuestionDraftDto } | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to generate test cases.');
      }
      const updated = (body as { draft: AIQuestionDraftDto }).draft;
      const sampleCount = Array.isArray(updated.generatedPayload.sampleTestCases)
        ? updated.generatedPayload.sampleTestCases.length
        : 0;
      const hiddenCount = Array.isArray(updated.generatedPayload.hiddenTestCases)
        ? updated.generatedPayload.hiddenTestCases.length
        : 0;
      setExpandedHiddenId(draftId);
      setNotice(
        `Generated ${sampleCount} sample and ${hiddenCount} hidden test cases. Verify expected outputs before approving.`,
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate test cases.');
    } finally {
      setGeneratingTestsId(null);
    }
  };

  const handleDiscardDraft = async (draftId: string) => {
    setReviewingId(draftId);
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch(
        `/api/organizations/${organizationId}/ai/drafts/${draftId}/discard`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      if (!res.ok) {
        const body = (await res.json()) as ApiErrorResponse;
        throw new Error(body.error.message);
      }
      setNotice('Draft moved to Discarded.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to discard draft.');
    } finally {
      setReviewingId(null);
    }
  };

  if (loading && !status) {
    return (
      <div className="hover-card p-8 border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] text-xs text-ink-muted flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
        <span>Loading AI Question Studio...</span>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Header matching QuestionBankPanel hierarchy */}
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-xs font-medium text-ink-muted">Question authoring · Human review required</p>
          <h1 className="text-3xl font-semibold tracking-tight text-ink-primary">
            AI Question Studio
          </h1>
          <p className="text-sm text-ink-secondary">
            Generate coding problems and MCQs from a topic prompt, inspect every detail, and
            approve the drafts you want in your Question Bank.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 p-1 rounded-lg border border-border-subtle bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)]">
            <button
              type="button"
              onClick={() => setStudioView('workspace')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                studioView === 'workspace'
                  ? 'bg-accent text-accent-ink'
                  : 'text-ink-secondary hover:text-ink-primary'
              }`}
            >
              Generator &amp; Review ({draftCounts.DRAFT})
            </button>
            <button
              type="button"
              onClick={() => setStudioView('models')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                studioView === 'models'
                  ? 'bg-accent text-accent-ink'
                  : 'text-ink-secondary hover:text-ink-primary'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Engines &amp; Usage</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-border-subtle bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] hover:bg-surface-elevated text-ink-secondary hover:text-ink-primary whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300"
        >
          {notice}
        </div>
      )}

      {!anyProviderReady && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          No AI API key is currently active in project Secrets. You can continue creating coding and
          MCQ questions manually in the Question Bank at any time.
        </div>
      )}

      {studioView === 'workspace' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Question Generator */}
          <section className="hover-card lg:col-span-5 border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-6 space-y-5">
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-border-subtle">
              <div>
                <h2 className="text-base font-semibold text-ink-primary">Create new draft</h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Choose a round format and topic
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 rounded-lg border border-border-subtle bg-canvas">
                <button
                  type="button"
                  onClick={() => setGenTab('AI_CODING')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                    genTab === 'AI_CODING'
                      ? 'bg-accent text-accent-ink'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Coding</span>
                </button>
                <button
                  type="button"
                  onClick={() => setGenTab('MCQ')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                    genTab === 'MCQ'
                      ? 'bg-accent text-accent-ink'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  <ListChecks className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>MCQ</span>
                </button>
              </div>
            </div>

            {!canWriteQuestions ? (
              <div className="py-6 text-xs text-ink-muted">
                Your current role can inspect existing drafts, while Recruiters, Admins, and Owners
                can generate and approve new questions.
              </div>
            ) : (
              <>
                {/* 1-click presets */}
                <div className="space-y-2">
                  <div className="text-[11px] font-medium text-ink-muted">Quick-start topics</div>
                  <div className="flex flex-wrap gap-1.5">
                    {genTab === 'AI_CODING'
                      ? CODING_PRESETS.map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => {
                              setCodingTopic(preset.topic);
                              setCodingDifficulty(preset.difficulty);
                              setCodingLanguage(preset.language);
                              setCodingMinutes(preset.minutes);
                              setCodingConstraints(preset.constraints);
                            }}
                            className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-border-subtle bg-canvas hover:bg-surface-elevated text-ink-secondary hover:text-ink-primary whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {preset.label}
                          </button>
                        ))
                      : MCQ_PRESETS.map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => {
                              setMcqTopic(preset.topic);
                              setMcqSubtopic(preset.subtopic);
                              setMcqDifficulty(preset.difficulty);
                              setMcqCount(preset.count);
                            }}
                            className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-border-subtle bg-canvas hover:bg-surface-elevated text-ink-secondary hover:text-ink-primary whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {preset.label}
                          </button>
                        ))}
                  </div>
                </div>

                {genTab === 'AI_CODING' ? (
                  <form onSubmit={handleGenerateCoding} className="space-y-4">
                    <div className="space-y-1.5">
                      <label htmlFor="cg-topic" className="block text-xs font-medium text-ink-secondary">
                        Problem topic
                      </label>
                      <input
                        id="cg-topic"
                        required
                        minLength={2}
                        maxLength={120}
                        placeholder="e.g., Hash Maps & Prefix Sums"
                        value={codingTopic}
                        onChange={(e) => setCodingTopic(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary"
                      />
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                      <div className="space-y-1.5">
                        <label htmlFor="cg-diff" className="block text-xs font-medium text-ink-secondary">
                          Difficulty
                        </label>
                        <select
                          id="cg-diff"
                          value={codingDifficulty}
                          onChange={(e) => setCodingDifficulty(e.target.value as QuestionDifficulty)}
                          className="w-full px-2.5 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary"
                        >
                          <option value="EASY">Easy</option>
                          <option value="MEDIUM">Medium</option>
                          <option value="HARD">Hard</option>
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <label htmlFor="cg-lang" className="block text-xs font-medium text-ink-secondary">
                          Starter code
                        </label>
                        <select
                          id="cg-lang"
                          value={codingLanguage}
                          onChange={(e) => setCodingLanguage(e.target.value as WorkspaceCodingLanguage)}
                          className="w-full px-2.5 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary"
                        >
                          {WORKSPACE_CODING_LANGUAGES.map((l) => (
                            <option key={l} value={l}>
                              {CODING_LANGUAGE_LABELS[l] ?? l}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <label htmlFor="cg-mins" className="block text-xs font-medium text-ink-secondary">
                          Minutes
                        </label>
                        <input
                          id="cg-mins"
                          type="number"
                          min={5}
                          max={180}
                          value={codingMinutes}
                          onChange={(e) => setCodingMinutes(Number(e.target.value))}
                          className="w-full px-2.5 py-2 text-xs font-mono tabular-nums rounded-md border border-border-subtle bg-canvas text-ink-primary"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="cg-constraints" className="block text-xs font-medium text-ink-secondary">
                        Constraints or focus (optional)
                      </label>
                      <textarea
                        id="cg-constraints"
                        rows={2}
                        maxLength={500}
                        placeholder="Input bounds, edge cases, or complexity expectations"
                        value={codingConstraints}
                        onChange={(e) => setCodingConstraints(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary resize-none"
                      />
                    </div>

                    <div className="pt-3 border-t border-border-subtle space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label htmlFor="ai-provider" className="block text-[11px] font-medium text-ink-muted">
                            AI provider
                          </label>
                          <select
                            id="ai-provider"
                            value={activeProvider}
                            onChange={(e) => setProviderChoice(e.target.value as 'groq' | 'gemini')}
                            className="w-full px-2.5 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary"
                          >
                            {status?.providers.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.id === 'gemini' ? 'Gemini' : 'Groq Open-Weight'} ·{' '}
                                {p.apiKeyConfigured ? 'Ready' : 'Needs API key'}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label htmlFor="ai-model" className="block text-[11px] font-medium text-ink-muted">
                            Model
                          </label>
                          <select
                            id="ai-model"
                            value={modelOverride}
                            onChange={(e) => setModelOverride(e.target.value)}
                            className="w-full px-2.5 py-2 text-xs font-mono rounded-md border border-border-subtle bg-canvas text-ink-primary"
                          >
                            {catalogForProvider.map((m) => (
                              <option key={m.modelId} value={m.modelId}>
                                {m.modelId}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <label className="flex items-center gap-2 text-xs text-ink-secondary cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={skipCache}
                          onChange={(e) => setSkipCache(e.target.checked)}
                          className="rounded border-border-subtle bg-canvas text-accent"
                        />
                        <span>Generate fresh variation (bypass 24h cache)</span>
                      </label>
                    </div>

                    <button
                      type="submit"
                      disabled={generating || !activeProviderInfo?.apiKeyConfigured}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink disabled:opacity-50 cursor-pointer"
                    >
                      {generating ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Sparkles className="w-4 h-4" aria-hidden="true" />
                      )}
                      <span>
                        {generating
                          ? `Drafting coding problem with ${activeProvider === 'gemini' ? 'Gemini' : 'Groq'}...`
                          : 'Generate coding draft'}
                      </span>
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleGenerateMcq} className="space-y-4">
                    <div className="space-y-1.5">
                      <label htmlFor="mg-topic" className="block text-xs font-medium text-ink-secondary">
                        Subject / topic
                      </label>
                      <input
                        id="mg-topic"
                        required
                        minLength={2}
                        maxLength={120}
                        placeholder="e.g., Operating Systems"
                        value={mcqTopic}
                        onChange={(e) => setMcqTopic(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="mg-sub" className="block text-xs font-medium text-ink-secondary">
                        Subtopic (optional)
                      </label>
                      <input
                        id="mg-sub"
                        maxLength={120}
                        placeholder="e.g., Deadlocks & Scheduling"
                        value={mcqSubtopic}
                        onChange={(e) => setMcqSubtopic(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label htmlFor="mg-diff" className="block text-xs font-medium text-ink-secondary">
                          Difficulty
                        </label>
                        <select
                          id="mg-diff"
                          value={mcqDifficulty}
                          onChange={(e) => setMcqDifficulty(e.target.value as QuestionDifficulty)}
                          className="w-full px-2.5 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary"
                        >
                          <option value="EASY">Easy</option>
                          <option value="MEDIUM">Medium</option>
                          <option value="HARD">Hard</option>
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <label htmlFor="mg-count" className="block text-xs font-medium text-ink-secondary">
                          Questions (1–5)
                        </label>
                        <input
                          id="mg-count"
                          type="number"
                          min={1}
                          max={5}
                          value={mcqCount}
                          onChange={(e) => setMcqCount(Number(e.target.value))}
                          className="w-full px-2.5 py-2 text-xs font-mono tabular-nums rounded-md border border-border-subtle bg-canvas text-ink-primary"
                        />
                      </div>
                    </div>

                    <div className="pt-3 border-t border-border-subtle space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label htmlFor="ai-provider-mcq" className="block text-[11px] font-medium text-ink-muted">
                            AI provider
                          </label>
                          <select
                            id="ai-provider-mcq"
                            value={activeProvider}
                            onChange={(e) => setProviderChoice(e.target.value as 'groq' | 'gemini')}
                            className="w-full px-2.5 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary"
                          >
                            {status?.providers.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.id === 'gemini' ? 'Gemini' : 'Groq Open-Weight'} ·{' '}
                                {p.apiKeyConfigured ? 'Ready' : 'Needs API key'}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label htmlFor="ai-model-mcq" className="block text-[11px] font-medium text-ink-muted">
                            Model
                          </label>
                          <select
                            id="ai-model-mcq"
                            value={modelOverride}
                            onChange={(e) => setModelOverride(e.target.value)}
                            className="w-full px-2.5 py-2 text-xs font-mono rounded-md border border-border-subtle bg-canvas text-ink-primary"
                          >
                            {catalogForProvider.map((m) => (
                              <option key={m.modelId} value={m.modelId}>
                                {m.modelId}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <label className="flex items-center gap-2 text-xs text-ink-secondary cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={skipCache}
                          onChange={(e) => setSkipCache(e.target.checked)}
                          className="rounded border-border-subtle bg-canvas text-accent"
                        />
                        <span>Generate fresh variation (bypass 24h cache)</span>
                      </label>
                    </div>

                    <button
                      type="submit"
                      disabled={generating || !activeProviderInfo?.apiKeyConfigured}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink disabled:opacity-50 cursor-pointer"
                    >
                      {generating ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Sparkles className="w-4 h-4" aria-hidden="true" />
                      )}
                      <span>
                        {generating
                          ? `Drafting MCQs with ${activeProvider === 'gemini' ? 'Gemini' : 'Groq'}...`
                          : 'Generate MCQ drafts'}
                      </span>
                    </button>
                  </form>
                )}

                {activeProviderInfo && !activeProviderInfo.apiKeyConfigured && (
                  <p className="text-[11px] text-amber-300">
                    {activeProvider === 'groq'
                      ? 'Groq API key is not set yet. Switch AI provider to Gemini above or add GROQ_API_KEY in AI Studio Secrets.'
                      : 'Gemini API key is not set. Switch to Groq or configure GEMINI_API_KEY in Secrets.'}
                  </p>
                )}
              </>
            )}
          </section>

          {/* Right Column: Draft Review Queue */}
          <section className="hover-card lg:col-span-7 border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-border-subtle">
              <div>
                <h2 className="text-base font-semibold text-ink-primary">Review queue</h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Inspect generated content before promoting it to the Question Bank
                </p>
              </div>

              <div className="flex items-center gap-1 p-1 rounded-lg border border-border-subtle bg-canvas">
                {(
                  [
                    { key: 'DRAFT', label: `Pending (${draftCounts.DRAFT})` },
                    { key: 'APPROVED', label: `Approved (${draftCounts.APPROVED})` },
                    { key: 'DISCARDED', label: `Discarded (${draftCounts.DISCARDED})` },
                    { key: 'ALL', label: `All (${draftCounts.ALL})` },
                  ] as Array<{ key: DraftFilter; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setDraftFilter(tab.key)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                      draftFilter === tab.key
                        ? 'bg-accent text-accent-ink'
                        : 'text-ink-secondary hover:text-ink-primary'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {visibleDrafts.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <p className="text-sm font-medium text-ink-primary">
                  {draftFilter === 'DRAFT'
                    ? 'No pending drafts to review'
                    : `No ${draftFilter.toLowerCase()} drafts yet`}
                </p>
                <p className="text-xs text-ink-muted max-w-md mx-auto">
                  {draftCounts.ALL === 0
                    ? 'Pick a quick-start topic on the left and click Generate to create your first coding or MCQ draft.'
                    : 'Switch filter tabs above to inspect approved or discarded drafts, or generate a new one on the left.'}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border-subtle">
                {visibleDrafts.map((d) => {
                  const p = d.generatedPayload;
                  const isMcq = d.roundType === 'MCQ';
                  const busy = reviewingId === d.id;
                  const showStarter = expandedStarterId === d.id;
                  const statusColor =
                    d.status === 'APPROVED'
                      ? 'text-emerald-400'
                      : d.status === 'DISCARDED'
                        ? 'text-ink-muted'
                        : 'text-amber-300';

                  return (
                    <article key={d.id} className="py-5 first:pt-1 last:pb-1 space-y-3.5 text-xs">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1">
                          <h3 className="text-sm font-semibold text-ink-primary">
                            {String(p.title ?? 'Untitled Draft')}
                          </h3>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted">
                            <span>{isMcq ? 'Multiple choice' : 'Coding problem'}</span>
                            <span aria-hidden="true">·</span>
                            <span>{String(p.difficulty ?? '')}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {String(isMcq ? p.marks ?? 1 : p.recommendedMarks ?? 10)} marks
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">{d.modelId}</span>
                            <span aria-hidden="true">·</span>
                            <span className={`font-medium ${statusColor}`}>
                              {d.status === 'DRAFT'
                                ? 'Pending review'
                                : d.status === 'APPROVED'
                                  ? 'Approved'
                                  : 'Discarded'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <p className="text-ink-secondary leading-relaxed whitespace-pre-line">
                        {String(isMcq ? p.questionStatement : p.problemStatement ?? '')}
                      </p>

                      {isMcq && Array.isArray(p.options) && (
                        <div className="space-y-2.5 pt-1">
                          <ul className="space-y-1.5">
                            {p.options.map((opt, idx) => {
                              const isCorrect = Number(p.correctOptionIndex) === idx;
                              return (
                                <li
                                  key={idx}
                                  className={`flex items-start justify-between gap-3 px-3 py-2 rounded-md border text-xs ${
                                    isCorrect
                                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                                      : 'border-border-subtle bg-canvas text-ink-secondary'
                                  }`}
                                >
                                  <span>
                                    <span className="font-mono mr-2 text-ink-muted">
                                      {String.fromCharCode(65 + idx)}.
                                    </span>
                                    {String(opt)}
                                  </span>
                                  {isCorrect && (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300 shrink-0">
                                      <Check className="w-3 h-3" aria-hidden="true" />
                                      Correct
                                    </span>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                          {Boolean(p.explanation) && (
                            <p className="text-[11px] text-ink-muted leading-relaxed">
                              <span className="font-medium text-ink-secondary">Explanation: </span>
                              {String(p.explanation)}
                            </p>
                          )}
                        </div>
                      )}

                      {!isMcq && (() => {
                        const sampleCases = Array.isArray(p.sampleTestCases)
                          ? (p.sampleTestCases as Array<{
                              input?: string;
                              expectedOutput?: string;
                              explanation?: string;
                            }>)
                          : [];
                        const hiddenCases = Array.isArray(p.hiddenTestCases)
                          ? (p.hiddenTestCases as Array<{
                              input?: string;
                              expectedOutput?: string;
                              weight?: number;
                              timeoutMs?: number;
                            }>)
                          : [];
                        const showHidden = expandedHiddenId === d.id;

                        return (
                          <div className="space-y-3 pt-1 text-[11px] text-ink-secondary">
                            {sampleCases.length > 0 ? (
                              <div className="space-y-2 pt-2 border-t border-border-subtle">
                                <div className="font-medium text-ink-primary">
                                  Sample test cases ({sampleCases.length} · visible to candidates)
                                </div>
                                <div className="space-y-2">
                                  {sampleCases.map((tc, tcIdx) => (
                                    <div
                                      key={tcIdx}
                                      className="rounded border border-border-subtle bg-canvas p-2.5 space-y-1.5"
                                    >
                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                        <div>
                                          <div className="text-[10px] text-ink-muted mb-0.5">
                                            Sample {tcIdx + 1} input
                                          </div>
                                          <pre className="font-mono text-[11px] overflow-x-auto whitespace-pre-wrap text-ink-primary">
                                            {String(tc.input ?? '')}
                                          </pre>
                                        </div>
                                        <div>
                                          <div className="text-[10px] text-ink-muted mb-0.5">
                                            Expected output
                                          </div>
                                          <pre className="font-mono text-[11px] overflow-x-auto whitespace-pre-wrap text-emerald-300">
                                            {String(tc.expectedOutput ?? '')}
                                          </pre>
                                        </div>
                                      </div>
                                      {tc.explanation && (
                                        <p className="text-[11px] text-ink-muted">{tc.explanation}</p>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ) : (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-border-subtle">
                                <div>
                                  <div className="font-medium text-ink-primary mb-1">Sample input</div>
                                  <pre className="font-mono text-[11px] bg-canvas px-2.5 py-2 rounded border border-border-subtle overflow-x-auto whitespace-pre-wrap">
                                    {String(p.sampleInput ?? '—')}
                                  </pre>
                                </div>
                                <div>
                                  <div className="font-medium text-ink-primary mb-1">Sample output</div>
                                  <pre className="font-mono text-[11px] bg-canvas px-2.5 py-2 rounded border border-border-subtle overflow-x-auto whitespace-pre-wrap">
                                    {String(p.sampleOutput ?? '—')}
                                  </pre>
                                </div>
                              </div>
                            )}

                            <div className="pt-2 border-t border-border-subtle space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-medium text-ink-primary">
                                  Hidden test cases ({hiddenCases.length} · confidential)
                                </span>
                                {hiddenCases.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setExpandedHiddenId(showHidden ? null : d.id)}
                                    className="text-xs font-medium text-accent hover:underline cursor-pointer"
                                  >
                                    {showHidden ? 'Hide cases' : 'Inspect hidden cases'}
                                  </button>
                                )}
                              </div>

                              {hiddenCases.length === 0 ? (
                                <p className="text-amber-300">
                                  No hidden test cases generated yet. Click &ldquo;Generate test
                                  cases&rdquo; below to add sample &amp; hidden cases before
                                  approving.
                                </p>
                              ) : showHidden ? (
                                <div className="space-y-2">
                                  {hiddenCases.map((tc, tcIdx) => (
                                    <div
                                      key={tcIdx}
                                      className="rounded border border-border-subtle bg-canvas p-2.5 space-y-1.5"
                                    >
                                      <div className="flex items-center justify-between text-[10px] text-ink-muted font-mono tabular-nums">
                                        <span>Hidden case #{tcIdx + 1}</span>
                                        <span>
                                          weight {tc.weight ?? 1} · {tc.timeoutMs ?? 2000} ms
                                        </span>
                                      </div>
                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                        <pre className="font-mono text-[11px] overflow-x-auto whitespace-pre-wrap text-ink-primary">
                                          {String(tc.input ?? '')}
                                        </pre>
                                        <pre className="font-mono text-[11px] overflow-x-auto whitespace-pre-wrap text-emerald-300">
                                          {String(tc.expectedOutput ?? '')}
                                        </pre>
                                      </div>
                                    </div>
                                  ))}
                                  <p className="text-[11px] text-ink-muted">
                                    Saved securely in Question Bank secrets on approval. Double-check
                                    AI-generated outputs before publishing.
                                  </p>
                                </div>
                              ) : null}
                            </div>

                            <div className="space-y-1 pt-1">
                              <div>
                                <span className="font-medium text-ink-primary">Reference approach: </span>
                                <span>{String(p.expectedSolutionApproach ?? '')}</span>
                              </div>
                              <div className="font-mono text-ink-muted">
                                Target Time: {String(p.expectedTimeComplexity ?? '—')} · Target Space:{' '}
                                {String(p.expectedSpaceComplexity ?? '—')}
                              </div>
                              {Array.isArray(p.suggestedHiddenTestCategories) &&
                                p.suggestedHiddenTestCategories.length > 0 && (
                                  <div>
                                    <span className="font-medium text-ink-primary">
                                      Coverage categories:{' '}
                                    </span>
                                    <span className="text-ink-muted">
                                      {(p.suggestedHiddenTestCategories as string[]).join(' · ')}
                                    </span>
                                  </div>
                                )}
                            </div>

                            {Boolean(p.starterCode) && (
                              <div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedStarterId(showStarter ? null : d.id)
                                  }
                                  className="text-xs font-medium text-accent hover:underline cursor-pointer"
                                >
                                  {showStarter ? 'Hide starter code' : `Preview ${String(p.language ?? 'starter')} stub`}
                                </button>
                                {showStarter && (
                                  <pre className="mt-2 font-mono text-[11px] bg-canvas p-3 rounded border border-border-subtle overflow-x-auto text-ink-primary">
                                    {String(p.starterCode)}
                                  </pre>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {d.status === 'DRAFT' && canWriteQuestions && (
                        <div className="flex flex-wrap items-center gap-2 pt-2">
                          <button
                            type="button"
                            disabled={busy || generatingTestsId === d.id}
                            onClick={() => void handleApproveDraft(d.id, d.roundType)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {busy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                            <span>Approve &amp; Add to Question Bank</span>
                          </button>
                          {!isMcq && (
                            <button
                              type="button"
                              disabled={
                                busy ||
                                generatingTestsId === d.id ||
                                !activeProviderInfo?.apiKeyConfigured
                              }
                              onClick={() => void handleGenerateTestCases(d.id)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-border-subtle bg-canvas hover:bg-surface-elevated text-ink-primary disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              {generatingTestsId === d.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                              ) : (
                                <Sparkles className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                              )}
                              <span>
                                {Array.isArray(p.hiddenTestCases) && p.hiddenTestCases.length > 0
                                  ? 'Regenerate test cases'
                                  : 'Generate test cases'}
                              </span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy || generatingTestsId === d.id}
                            onClick={() => void handleDiscardDraft(d.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-border-subtle bg-canvas hover:bg-surface-elevated text-ink-secondary hover:text-ink-primary disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Discard</span>
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Usage & token telemetry */}
          {usage && (
            <section className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
              <div className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-4">
                <div className="text-[11px] text-ink-muted">AI requests</div>
                <div className="text-lg font-mono tabular-nums text-ink-primary mt-0.5">
                  {usage.totalRequests}
                </div>
              </div>
              <div className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-4">
                <div className="text-[11px] text-ink-muted">Cache hits</div>
                <div className="text-lg font-mono tabular-nums text-emerald-400 mt-0.5">
                  {usage.cacheHits}
                </div>
              </div>
              <div className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-4">
                <div className="text-[11px] text-ink-muted">Rate limits (429)</div>
                <div className="text-lg font-mono tabular-nums text-amber-300 mt-0.5">
                  {usage.rateLimitedCount}
                </div>
              </div>
              <div className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-4">
                <div className="text-[11px] text-ink-muted">Errors</div>
                <div className="text-lg font-mono tabular-nums text-red-400 mt-0.5">
                  {usage.errorCount}
                </div>
              </div>
              <div className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] p-4">
                <div className="text-[11px] text-ink-muted">Total tokens</div>
                <div className="text-lg font-mono tabular-nums text-ink-primary mt-0.5">
                  {usage.totalTokens.toLocaleString()}
                </div>
              </div>
            </section>
          )}

          {/* Provider Readiness */}
          <section className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] overflow-x-auto">
            <div className="px-5 py-4 border-b border-border-subtle">
              <h2 className="text-sm font-semibold text-ink-primary">Configured AI engines</h2>
              <p className="text-xs text-ink-muted mt-0.5">
                API keys are managed strictly through Google AI Studio Secrets.
              </p>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border-subtle text-ink-muted font-medium">
                  <th className="py-2.5 px-4">Provider</th>
                  <th className="py-2.5 px-4">Role</th>
                  <th className="py-2.5 px-4">Weight licensing</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Default model</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {status?.providers.map((p) => (
                  <tr key={p.id}>
                    <td className="py-3 px-4 font-medium text-ink-primary">
                      {p.id === 'groq' ? 'Groq' : 'Gemini'}
                    </td>
                    <td className="py-3 px-4 text-ink-secondary capitalize">{p.role}</td>
                    <td className="py-3 px-4 text-ink-secondary">
                      {p.weightType === 'open-weight' ? 'Open-weight' : 'Proprietary'}
                    </td>
                    <td className="py-3 px-4">
                      <span className={p.apiKeyConfigured ? 'text-emerald-400' : 'text-amber-300'}>
                        {p.apiKeyConfigured ? 'Ready' : 'API key not set in Secrets'}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-ink-secondary">
                      {p.configuredModelId ?? 'Selected per task'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {/* Verified Model Catalog */}
          <section className="hover-card border border-border-subtle rounded-lg bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] overflow-x-auto">
            <div className="px-5 py-4 border-b border-border-subtle">
              <h2 className="text-sm font-semibold text-ink-primary">
                Verified model catalog &amp; licenses
              </h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Open-weight Groq models are separated from optional proprietary Gemini models.
              </p>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border-subtle text-ink-muted font-medium">
                  <th className="py-2.5 px-4">Model ID</th>
                  <th className="py-2.5 px-4">Weight type</th>
                  <th className="py-2.5 px-4">License</th>
                  <th className="py-2.5 px-4">Context</th>
                  <th className="py-2.5 px-4">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {status?.modelCatalog.map((m) => (
                  <tr key={`${m.provider}-${m.modelId}`}>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-ink-primary">
                      <div>{m.modelId}</div>
                      <div className="text-ink-muted font-sans">{m.provider.toUpperCase()}</div>
                    </td>
                    <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                      <span
                        className={
                          m.weightType === 'open-weight' ? 'text-emerald-400' : 'text-amber-300'
                        }
                      >
                        {m.weightType === 'open-weight' ? 'Open-weight' : 'Proprietary'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-ink-secondary max-w-[200px]">{m.license}</td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-ink-secondary whitespace-nowrap">
                      {m.contextWindow}
                    </td>
                    <td className="py-2.5 px-4 text-ink-secondary max-w-[280px]">
                      {m.rateLimitNotes}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}
    </div>
  );
}
