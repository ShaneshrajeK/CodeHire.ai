import { and, desc, eq, gt } from 'drizzle-orm';
import type {
  AIAnalysisBasis,
  AICodeAnalysisDto,
  AIDraftStatus,
  AIModelWeightType,
  AIQuestionDraftDto,
  AIReportDto,
  AIReportType,
  AIUsageSummaryDto,
  AssessmentRoundType,
  QuestionDifficulty,
} from '../shared/types.ts';
import {
  type GatewayCacheEntry,
  type GatewayHooks,
  type GatewayUsageEvent,
} from '../server/modules/ai-gateway/gateway.ts';
import {
  validateGeneratedCodingQuestion,
  validateGeneratedMcqs,
} from '../server/modules/ai-gateway/schemas.ts';
import type { AIProviderId, AITaskType } from '../server/modules/ai-gateway/types.ts';
import { db } from './index.ts';
import { createQuestion } from './questions.ts';
import {
  aiCodeAnalyses,
  aiQuestionDrafts,
  aiReports,
  aiResponseCache,
  aiUsageLogs,
  assessmentAttempts,
  assessmentSnapshots,
  assessments,
  attemptEvaluations,
  codingExecutionJobs,
  codingSubmissions,
} from './schema.ts';

/**
 * Creates Drizzle-backed cache & usage telemetry hooks for the AI Gateway.
 */
export function createDbGatewayHooks<T>(): GatewayHooks<T> {
  return {
    async readCache(cacheKey: string): Promise<GatewayCacheEntry<T> | null> {
      try {
        const now = new Date();
        const [row] = await db
          .select()
          .from(aiResponseCache)
          .where(and(eq(aiResponseCache.cacheKey, cacheKey), gt(aiResponseCache.expiresAt, now)))
          .limit(1);
        if (!row) return null;
        return {
          payload: row.payload as unknown as T,
          provider: row.provider as AIProviderId,
          modelId: row.modelId,
          modelType: row.modelType as AIModelWeightType,
        };
      } catch (err) {
        console.error('AI cache read failed (continuing without cache):', err);
        return null;
      }
    },
    async writeCache(params): Promise<void> {
      try {
        const expiresAt = new Date(Date.now() + params.ttlSeconds * 1000);
        await db
          .insert(aiResponseCache)
          .values({
            cacheKey: params.cacheKey,
            organizationId: params.organizationId,
            taskType: params.taskType,
            provider: params.provider,
            modelId: params.modelId,
            modelType: params.modelType,
            payload: params.payload as unknown as Record<string, unknown>,
            expiresAt,
          })
          .onConflictDoUpdate({
            target: aiResponseCache.cacheKey,
            set: {
              payload: params.payload as unknown as Record<string, unknown>,
              provider: params.provider,
              modelId: params.modelId,
              modelType: params.modelType,
              expiresAt,
            },
          });
      } catch (err) {
        console.error('AI cache write failed (non-fatal):', err);
      }
    },
    async logUsage(event: GatewayUsageEvent): Promise<void> {
      try {
        await db.insert(aiUsageLogs).values({
          organizationId: event.organizationId,
          userId: event.userId,
          provider: event.provider,
          modelId: event.modelId,
          modelType: event.modelType,
          taskType: event.taskType,
          cacheHit: event.cacheHit,
          status: event.status,
          promptTokens: event.promptTokens,
          completionTokens: event.completionTokens,
          totalTokens: event.totalTokens,
          latencyMs: Math.max(0, Math.round(event.latencyMs)),
          errorCode: event.errorCode,
        });
      } catch (err) {
        console.error('AI usage log write failed (non-fatal):', err);
      }
    },
  };
}

function toDraftDto(row: typeof aiQuestionDrafts.$inferSelect): AIQuestionDraftDto {
  return {
    id: row.id,
    organizationId: row.organizationId,
    roundType: row.roundType as AssessmentRoundType,
    status: row.status as AIDraftStatus,
    provider: row.provider,
    modelId: row.modelId,
    modelType: row.modelType as AIModelWeightType,
    modelLicense: row.modelLicense,
    requestParams: row.requestParams,
    generatedPayload: row.generatedPayload,
    approvedQuestionId: row.approvedQuestionId,
    reviewerNotes: row.reviewerNotes,
    reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toCodeAnalysisDto(row: typeof aiCodeAnalyses.$inferSelect): AICodeAnalysisDto {
  return {
    id: row.id,
    attemptId: row.attemptId,
    submissionId: row.submissionId,
    questionId: row.questionId,
    analysisBasis: row.analysisBasis as AIAnalysisBasis,
    provider: row.provider,
    modelId: row.modelId,
    modelType: row.modelType as AIModelWeightType,
    codeAnalysis: row.codeAnalysis as unknown as AICodeAnalysisDto['codeAnalysis'],
    complexityAnalysis:
      row.complexityAnalysis as unknown as AICodeAnalysisDto['complexityAnalysis'],
    createdAt: row.createdAt.toISOString(),
  };
}

function toReportDto(row: typeof aiReports.$inferSelect): AIReportDto {
  return {
    id: row.id,
    attemptId: row.attemptId,
    reportType: row.reportType as AIReportType,
    deterministicSnapshot: row.deterministicSnapshot,
    aiNarrative: row.aiNarrative,
    provider: row.provider,
    modelId: row.modelId,
    modelType: row.modelType as AIModelWeightType,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function getOrgAiUsageSummary(organizationId: string): Promise<AIUsageSummaryDto> {
  const rows = await db
    .select()
    .from(aiUsageLogs)
    .where(eq(aiUsageLogs.organizationId, organizationId))
    .orderBy(desc(aiUsageLogs.createdAt))
    .limit(100);

  let cacheHits = 0;
  let errorCount = 0;
  let rateLimitedCount = 0;
  let totalTokens = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  const providerMap = new Map<
    string,
    { provider: string; modelType: AIModelWeightType; requests: number; totalTokens: number }
  >();

  for (const r of rows) {
    if (r.cacheHit) cacheHits += 1;
    if (r.status === 'rate_limited') rateLimitedCount += 1;
    if (r.status !== 'ok') errorCount += 1;
    const tot = r.totalTokens ?? 0;
    const pr = r.promptTokens ?? 0;
    const cp = r.completionTokens ?? 0;
    totalTokens += tot;
    promptTokens += pr;
    completionTokens += cp;

    const key = `${r.provider}:${r.modelType}`;
    const existing = providerMap.get(key) ?? {
      provider: r.provider,
      modelType: r.modelType as AIModelWeightType,
      requests: 0,
      totalTokens: 0,
    };
    existing.requests += 1;
    existing.totalTokens += tot;
    providerMap.set(key, existing);
  }

  return {
    totalRequests: rows.length,
    cacheHits,
    errorCount,
    rateLimitedCount,
    totalTokens,
    promptTokens,
    completionTokens,
    byProvider: Array.from(providerMap.values()),
    recentLogs: rows.slice(0, 20).map((r) => ({
      id: r.id,
      provider: r.provider,
      modelId: r.modelId,
      modelType: r.modelType as AIModelWeightType,
      taskType: r.taskType as AITaskType,
      cacheHit: r.cacheHit,
      status: r.status,
      totalTokens: r.totalTokens,
      latencyMs: r.latencyMs,
      errorCode: r.errorCode,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export async function createAiQuestionDraftRecord(params: {
  organizationId: string;
  createdByUserId: string;
  roundType: AssessmentRoundType;
  provider: AIProviderId;
  modelId: string;
  modelType: AIModelWeightType;
  modelLicense: string;
  requestParams: Record<string, unknown>;
  generatedPayload: Record<string, unknown>;
}): Promise<AIQuestionDraftDto> {
  const [inserted] = await db
    .insert(aiQuestionDrafts)
    .values({
      organizationId: params.organizationId,
      createdByUserId: params.createdByUserId,
      roundType: params.roundType,
      status: 'DRAFT',
      provider: params.provider,
      modelId: params.modelId,
      modelType: params.modelType,
      modelLicense: params.modelLicense,
      requestParams: params.requestParams,
      generatedPayload: params.generatedPayload,
    })
    .returning();
  return toDraftDto(inserted);
}

export async function listAiQuestionDraftsInOrg(params: {
  organizationId: string;
  status?: AIDraftStatus;
  roundType?: AssessmentRoundType;
}): Promise<AIQuestionDraftDto[]> {
  const filters = [eq(aiQuestionDrafts.organizationId, params.organizationId)];
  if (params.status) filters.push(eq(aiQuestionDrafts.status, params.status));
  if (params.roundType) filters.push(eq(aiQuestionDrafts.roundType, params.roundType));
  const rows = await db
    .select()
    .from(aiQuestionDrafts)
    .where(and(...filters))
    .orderBy(desc(aiQuestionDrafts.createdAt))
    .limit(50);
  return rows.map(toDraftDto);
}

export async function getAiQuestionDraftByIdInOrg(params: {
  organizationId: string;
  draftId: string;
}): Promise<AIQuestionDraftDto | null> {
  const [row] = await db
    .select()
    .from(aiQuestionDrafts)
    .where(
      and(
        eq(aiQuestionDrafts.id, params.draftId),
        eq(aiQuestionDrafts.organizationId, params.organizationId),
      ),
    )
    .limit(1);
  return row ? toDraftDto(row) : null;
}

export async function updateAiDraftTestCasesInOrg(params: {
  organizationId: string;
  draftId: string;
  sampleTestCases: Array<{ input: string; expectedOutput: string; explanation: string }>;
  hiddenTestCases: Array<{ input: string; expectedOutput: string; weight: number; timeoutMs: number }>;
}): Promise<AIQuestionDraftDto | null> {
  const [existing] = await db
    .select()
    .from(aiQuestionDrafts)
    .where(
      and(
        eq(aiQuestionDrafts.id, params.draftId),
        eq(aiQuestionDrafts.organizationId, params.organizationId),
        eq(aiQuestionDrafts.status, 'DRAFT'),
        eq(aiQuestionDrafts.roundType, 'AI_CODING'),
      ),
    )
    .limit(1);

  if (!existing) return null;

  const firstSample = params.sampleTestCases[0];
  const mergedPayload: Record<string, unknown> = {
    ...existing.generatedPayload,
    sampleTestCases: params.sampleTestCases,
    hiddenTestCases: params.hiddenTestCases,
    ...(firstSample && !existing.generatedPayload.sampleInput
      ? {
          sampleInput: firstSample.input,
          sampleOutput: firstSample.expectedOutput,
          sampleExplanation: firstSample.explanation || existing.generatedPayload.sampleExplanation,
        }
      : {}),
  };

  const [updated] = await db
    .update(aiQuestionDrafts)
    .set({
      generatedPayload: mergedPayload,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(aiQuestionDrafts.id, params.draftId),
        eq(aiQuestionDrafts.organizationId, params.organizationId),
        eq(aiQuestionDrafts.status, 'DRAFT'),
      ),
    )
    .returning();

  return updated ? toDraftDto(updated) : null;
}

export async function discardAiQuestionDraftInOrg(params: {
  organizationId: string;
  draftId: string;
  reviewerUserId: string;
  reviewerNotes?: string;
}): Promise<AIQuestionDraftDto | null> {
  const [updated] = await db
    .update(aiQuestionDrafts)
    .set({
      status: 'DISCARDED',
      reviewerNotes: params.reviewerNotes ?? null,
      reviewedByUserId: params.reviewerUserId,
      reviewedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(aiQuestionDrafts.id, params.draftId),
        eq(aiQuestionDrafts.organizationId, params.organizationId),
        eq(aiQuestionDrafts.status, 'DRAFT'),
      ),
    )
    .returning();
  return updated ? toDraftDto(updated) : null;
}

/**
 * Promotes a human-reviewed AI question draft into the real Question Bank.
 * Reuses createQuestion() so confidential answer keys and hidden tests stay isolated.
 */
export async function approveAiQuestionDraftInOrg(params: {
  organizationId: string;
  draftId: string;
  reviewerUserId: string;
  reviewerNotes?: string;
}): Promise<
  | { status: 'OK'; draft: AIQuestionDraftDto; questionId: string }
  | { status: 'NOT_FOUND' | 'ALREADY_REVIEWED' | 'INVALID_DRAFT'; message?: string }
> {
  const [draft] = await db
    .select()
    .from(aiQuestionDrafts)
    .where(
      and(
        eq(aiQuestionDrafts.id, params.draftId),
        eq(aiQuestionDrafts.organizationId, params.organizationId),
      ),
    )
    .limit(1);

  if (!draft) return { status: 'NOT_FOUND' };
  if (draft.status !== 'DRAFT') return { status: 'ALREADY_REVIEWED' };

  let approvedQuestionId: string;

  // Validate payload before claiming the draft row
  const validatedCoding =
    draft.roundType === 'AI_CODING'
      ? validateGeneratedCodingQuestion(draft.generatedPayload)
      : null;
  if (validatedCoding && !validatedCoding.ok) {
    return { status: 'INVALID_DRAFT', message: validatedCoding.reasons.join('; ') };
  }
  const validatedMcq =
    draft.roundType !== 'AI_CODING'
      ? validateGeneratedMcqs({ questions: [draft.generatedPayload] }, 1)
      : null;
  if (validatedMcq && !validatedMcq.ok) {
    return { status: 'INVALID_DRAFT', message: validatedMcq.reasons.join('; ') };
  }

  // Conditionally claim the draft so concurrent approve clicks cannot duplicate questions
  const [claimed] = await db
    .update(aiQuestionDrafts)
    .set({
      status: 'APPROVED',
      reviewerNotes: params.reviewerNotes ?? null,
      reviewedByUserId: params.reviewerUserId,
      reviewedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(and(eq(aiQuestionDrafts.id, draft.id), eq(aiQuestionDrafts.status, 'DRAFT')))
    .returning();

  if (!claimed) {
    return { status: 'ALREADY_REVIEWED' };
  }

  try {
    if (draft.roundType === 'AI_CODING' && validatedCoding?.ok) {
      const q = validatedCoding.data;
      const hiddenTestCases = (q.hiddenTestCases ?? []).map((tc) => ({
        input: tc.input,
        expectedOutput: tc.expectedOutput,
        weight: Math.min(100, Math.max(1, Math.round(tc.weight || 1))),
        timeoutMs: Math.min(15000, Math.max(200, Math.round(tc.timeoutMs || 2000))),
      }));
      const firstSample = q.sampleTestCases?.[0];
      const created = await createQuestion({
        organizationId: params.organizationId,
        creatorUserId: params.reviewerUserId,
        type: 'AI_CODING' as AssessmentRoundType.AI_CODING,
        title: q.title,
        statement: q.problemStatement,
        topic: q.topic,
        difficulty: q.difficulty as QuestionDifficulty,
        defaultMarks: q.recommendedMarks,
        constraints: q.constraints,
        inputFormat: q.inputFormat,
        outputFormat: q.outputFormat,
        sampleInput: q.sampleInput || firstSample?.input || '',
        sampleOutput: q.sampleOutput || firstSample?.expectedOutput || '',
        supportedLanguages: [q.language],
        starterCode: { [q.language]: q.starterCode },
        hiddenTestCases,
      });
      approvedQuestionId = created.id;
    } else if (validatedMcq?.ok) {
      const q = validatedMcq.data.questions[0];
      const created = await createQuestion({
        organizationId: params.organizationId,
        creatorUserId: params.reviewerUserId,
        type: 'MCQ' as AssessmentRoundType.MCQ,
        title: q.title,
        statement: q.questionStatement,
        topic: q.topic,
        difficulty: q.difficulty as QuestionDifficulty,
        defaultMarks: q.marks,
        options: q.options,
        correctOptionIndex: q.correctOptionIndex,
        explanation: q.explanation,
      });
      approvedQuestionId = created.id;
    } else {
      throw new Error('Unexpected draft validation state.');
    }
  } catch (err) {
    // Revert draft back to DRAFT so the recruiter can retry safely
    await db
      .update(aiQuestionDrafts)
      .set({
        status: 'DRAFT',
        reviewerNotes: draft.reviewerNotes,
        reviewedByUserId: null,
        reviewedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(aiQuestionDrafts.id, draft.id));
    throw err;
  }

  const [updated] = await db
    .update(aiQuestionDrafts)
    .set({
      approvedQuestionId,
      updatedAt: new Date(),
    })
    .where(eq(aiQuestionDrafts.id, draft.id))
    .returning();

  return { status: 'OK', draft: toDraftDto(updated), questionId: approvedQuestionId };
}

export async function loadAttemptContextForAi(params: {
  organizationId: string;
  attemptId: string;
}) {
  const [attempt] = await db
    .select()
    .from(assessmentAttempts)
    .where(
      and(
        eq(assessmentAttempts.id, params.attemptId),
        eq(assessmentAttempts.organizationId, params.organizationId),
      ),
    )
    .limit(1);
  if (!attempt) return null;

  const [assessment] = await db
    .select()
    .from(assessments)
    .where(eq(assessments.id, attempt.assessmentId))
    .limit(1);
  if (!assessment) return null;

  const [evaluation] = await db
    .select()
    .from(attemptEvaluations)
    .where(eq(attemptEvaluations.attemptId, attempt.id))
    .limit(1);

  const [snapshot] = attempt.snapshotId
    ? await db
        .select()
        .from(assessmentSnapshots)
        .where(eq(assessmentSnapshots.id, attempt.snapshotId))
        .limit(1)
    : [];

  const submissions = await db
    .select()
    .from(codingSubmissions)
    .where(eq(codingSubmissions.attemptId, attempt.id))
    .orderBy(desc(codingSubmissions.version), desc(codingSubmissions.submittedAt));

  const execJobs = await db
    .select()
    .from(codingExecutionJobs)
    .where(eq(codingExecutionJobs.attemptId, attempt.id))
    .orderBy(desc(codingExecutionJobs.createdAt));

  const existingAnalyses = await db
    .select()
    .from(aiCodeAnalyses)
    .where(eq(aiCodeAnalyses.attemptId, attempt.id))
    .orderBy(desc(aiCodeAnalyses.createdAt));

  const existingReports = await db
    .select()
    .from(aiReports)
    .where(eq(aiReports.attemptId, attempt.id))
    .orderBy(desc(aiReports.createdAt));

  return {
    attempt,
    assessment,
    evaluation: evaluation ?? null,
    snapshot: snapshot ?? null,
    submissions,
    execJobs,
    existingAnalyses: existingAnalyses.map(toCodeAnalysisDto),
    existingReports: existingReports.map(toReportDto),
  };
}

export async function saveAiCodeAnalysis(params: {
  organizationId: string;
  attemptId: string;
  submissionId: string | null;
  questionId: string | null;
  analysisBasis: AIAnalysisBasis;
  provider: AIProviderId;
  modelId: string;
  modelType: AIModelWeightType;
  codeAnalysis: Record<string, unknown>;
  complexityAnalysis: Record<string, unknown>;
  createdByUserId: string;
}): Promise<AICodeAnalysisDto> {
  const [inserted] = await db
    .insert(aiCodeAnalyses)
    .values({
      organizationId: params.organizationId,
      attemptId: params.attemptId,
      submissionId: params.submissionId,
      questionId: params.questionId,
      analysisBasis: params.analysisBasis,
      provider: params.provider,
      modelId: params.modelId,
      modelType: params.modelType,
      codeAnalysis: params.codeAnalysis,
      complexityAnalysis: params.complexityAnalysis,
      createdByUserId: params.createdByUserId,
    })
    .returning();
  return toCodeAnalysisDto(inserted);
}

export async function saveAiReport(params: {
  organizationId: string;
  attemptId: string;
  reportType: AIReportType;
  deterministicSnapshot: Record<string, unknown>;
  aiNarrative: Record<string, unknown>;
  provider: AIProviderId;
  modelId: string;
  modelType: AIModelWeightType;
  createdByUserId: string;
}): Promise<AIReportDto> {
  const [inserted] = await db
    .insert(aiReports)
    .values({
      organizationId: params.organizationId,
      attemptId: params.attemptId,
      reportType: params.reportType,
      deterministicSnapshot: params.deterministicSnapshot,
      aiNarrative: params.aiNarrative,
      provider: params.provider,
      modelId: params.modelId,
      modelType: params.modelType,
      createdByUserId: params.createdByUserId,
    })
    .returning();
  return toReportDto(inserted);
}
