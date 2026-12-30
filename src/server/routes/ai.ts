import { Router } from 'express';
import { z } from 'zod';
import { writeAuditLog } from '../../db/audit.ts';
import {
  approveAiQuestionDraftInOrg,
  createAiQuestionDraftRecord,
  createDbGatewayHooks,
  discardAiQuestionDraftInOrg,
  getAiQuestionDraftByIdInOrg,
  getOrgAiUsageSummary,
  listAiQuestionDraftsInOrg,
  loadAttemptContextForAi,
  saveAiCodeAnalysis,
  saveAiReport,
  updateAiDraftTestCasesInOrg,
} from '../../db/ai.ts';
import { requireAuth } from '../../middleware/auth.ts';
import { requireOrgPermission, type OrgAuthRequest } from '../../middleware/organization.ts';
import { uuidParamSchema } from '../../shared/schemas.ts';
import {
  AssessmentRoundType,
  WORKSPACE_CODING_LANGUAGES,
  type AIAnalysisBasis,
  type AIDraftStatus,
} from '../../shared/types.ts';
import { AppError } from '../lib/errors.ts';
import {
  AIGatewayError,
  CANDIDATE_FEEDBACK_JSON_SCHEMA,
  CODE_AND_COMPLEXITY_JSON_SCHEMA,
  CODING_QUESTION_JSON_SCHEMA,
  CODING_TEST_CASES_JSON_SCHEMA,
  MCQ_GENERATION_JSON_SCHEMA,
  RECRUITER_REPORT_JSON_SCHEMA,
  buildCandidateFeedbackPrompt,
  buildCodeAndComplexityPrompt,
  buildCodingQuestionPrompt,
  buildCodingTestCasesPrompt,
  buildMcqQuestionPrompt,
  buildRecruiterReportPrompt,
  candidateFeedbackSchema,
  codeAndComplexityAnalysisSchema,
  defaultAIGateway,
  getFullAIGatewayInfo,
  recruiterReportNarrativeSchema,
  validateGeneratedCodingQuestion,
  validateGeneratedCodingTestCases,
  validateGeneratedMcqs,
  type CodingTestCasesOutputPayload,
} from '../modules/ai-gateway/index.ts';

function toHttpError(err: unknown, fallbackCode: string, fallbackMessage: string): AppError {
  if (err instanceof AppError) return err;
  if (err instanceof AIGatewayError) {
    return new AppError(err.statusCode, err.code, err.message, { cause: err });
  }
  return new AppError(500, fallbackCode, fallbackMessage, { cause: err });
}

const providerPrefSchema = z.enum(['groq', 'gemini']).optional();
const modelOverrideSchema = z.string().trim().min(2).max(120).optional();

const generateCodingDraftSchema = z.object({
  topic: z.string().trim().min(2).max(120),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']),
  language: z.enum(WORKSPACE_CODING_LANGUAGES),
  expectedSolvingMinutes: z.coerce.number().int().min(5).max(180).default(30),
  constraintsNote: z.string().trim().max(500).optional(),
  provider: providerPrefSchema,
  modelId: modelOverrideSchema,
  skipCache: z.boolean().optional(),
});

const generateMcqDraftSchema = z.object({
  topic: z.string().trim().min(2).max(120),
  subtopic: z.string().trim().max(120).optional(),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']),
  questionCount: z.coerce.number().int().min(1).max(5).default(3),
  provider: providerPrefSchema,
  modelId: modelOverrideSchema,
  skipCache: z.boolean().optional(),
});

const reviewDraftBodySchema = z.object({
  reviewerNotes: z.string().trim().max(500).optional(),
});

const generateDraftTestCasesSchema = z.object({
  provider: providerPrefSchema,
  modelId: modelOverrideSchema,
  skipCache: z.boolean().optional(),
});

const analyzeAttemptSchema = z.object({
  submissionId: z.string().uuid().optional(),
  provider: providerPrefSchema,
  modelId: modelOverrideSchema,
});

const generateReportSchema = z.object({
  provider: providerPrefSchema,
  modelId: modelOverrideSchema,
});

// -----------------------------------------------------------------------------
// Public-auth (non-org) AI Gateway status & verified model catalog
// -----------------------------------------------------------------------------
export const aiRouter = Router();
aiRouter.use(requireAuth);

aiRouter.get('/status', (_req, res) => {
  res.status(200).json(getFullAIGatewayInfo());
});

// -----------------------------------------------------------------------------
// Tenant-isolated org AI routes: /api/organizations/:orgId/ai/*
// -----------------------------------------------------------------------------
export const orgAiRouter = Router({ mergeParams: true });

orgAiRouter.get('/usage', requireOrgPermission('ai:use'), async (req: OrgAuthRequest, res, next) => {
  try {
    const summary = await getOrgAiUsageSummary(req.orgContext!.organizationId);
    res.status(200).json({ usage: summary });
  } catch (err) {
    next(toHttpError(err, 'AI_USAGE_LOAD_FAILED', 'Unable to load AI usage metrics.'));
  }
});

orgAiRouter.get('/drafts', requireOrgPermission('ai:use'), async (req: OrgAuthRequest, res, next) => {
  try {
    const statusParam = typeof req.query.status === 'string' ? req.query.status : undefined;
    const roundParam = typeof req.query.roundType === 'string' ? req.query.roundType : undefined;
    const status =
      statusParam === 'DRAFT' || statusParam === 'APPROVED' || statusParam === 'DISCARDED'
        ? (statusParam as AIDraftStatus)
        : undefined;
    const roundType =
      roundParam === 'AI_CODING' || roundParam === 'MCQ'
        ? (roundParam as AssessmentRoundType)
        : undefined;

    const drafts = await listAiQuestionDraftsInOrg({
      organizationId: req.orgContext!.organizationId,
      status,
      roundType,
    });
    res.status(200).json({ drafts });
  } catch (err) {
    next(toHttpError(err, 'AI_DRAFTS_LOAD_FAILED', 'Unable to load AI question drafts.'));
  }
});

orgAiRouter.post(
  '/questions/coding/generate',
  requireOrgPermission('question:write'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsed = generateCodingDraftSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid coding question generation request.',
        );
      }
      const input = parsed.data;
      const { systemInstruction, prompt } = buildCodingQuestionPrompt({
        topic: input.topic,
        difficulty: input.difficulty,
        language: input.language,
        expectedSolvingMinutes: input.expectedSolvingMinutes,
        constraintsNote: input.constraintsNote,
      });

      const gwResult = await defaultAIGateway.runStructuredTask({
        organizationId: req.orgContext!.organizationId,
        userId: req.dbUser!.id,
        taskType: 'coding_question_gen',
        providerPreference: input.provider,
        modelIdOverride: input.modelId,
        schemaName: 'coding_question_draft',
        jsonSchema: CODING_QUESTION_JSON_SCHEMA,
        systemInstruction,
        prompt,
        cachePayloadInput: {
          topic: input.topic.toLowerCase(),
          difficulty: input.difficulty,
          language: input.language,
          expectedSolvingMinutes: input.expectedSolvingMinutes,
          constraintsNote: input.constraintsNote ?? '',
        },
        skipCache: input.skipCache ?? false,
        maxOutputTokens: 4096,
        validate: validateGeneratedCodingQuestion,
        hooks: createDbGatewayHooks(),
      });

      const draft = await createAiQuestionDraftRecord({
        organizationId: req.orgContext!.organizationId,
        createdByUserId: req.dbUser!.id,
        roundType: AssessmentRoundType.AI_CODING,
        provider: gwResult.provider,
        modelId: gwResult.modelId,
        modelType: gwResult.modelType,
        modelLicense: gwResult.modelLicense,
        requestParams: {
          topic: input.topic,
          difficulty: input.difficulty,
          language: input.language,
          expectedSolvingMinutes: input.expectedSolvingMinutes,
          constraintsNote: input.constraintsNote ?? null,
        },
        generatedPayload: gwResult.data as unknown as Record<string, unknown>,
      });

      await writeAuditLog({
        organizationId: req.orgContext!.organizationId,
        actorUserId: req.dbUser!.id,
        action: 'ai.coding_question_draft_generated',
        resourceType: 'ai_question_draft',
        resourceId: draft.id,
        metadata: {
          provider: gwResult.provider,
          modelId: gwResult.modelId,
          modelType: gwResult.modelType,
          cacheHit: gwResult.cacheHit,
        },
      });

      res.status(201).json({ draft, cacheHit: gwResult.cacheHit, usage: gwResult.usage });
    } catch (err) {
      next(toHttpError(err, 'AI_CODING_GEN_FAILED', 'Unable to generate coding question draft.'));
    }
  },
);

orgAiRouter.post(
  '/questions/mcq/generate',
  requireOrgPermission('question:write'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsed = generateMcqDraftSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid MCQ generation request.',
        );
      }
      const input = parsed.data;
      const { systemInstruction, prompt } = buildMcqQuestionPrompt({
        topic: input.topic,
        subtopic: input.subtopic,
        difficulty: input.difficulty,
        questionCount: input.questionCount,
      });

      const gwResult = await defaultAIGateway.runStructuredTask<{
        questions: Array<Record<string, unknown>>;
      }>({
        organizationId: req.orgContext!.organizationId,
        userId: req.dbUser!.id,
        taskType: 'mcq_question_gen',
        providerPreference: input.provider,
        modelIdOverride: input.modelId,
        schemaName: 'mcq_question_batch_draft',
        jsonSchema: MCQ_GENERATION_JSON_SCHEMA,
        systemInstruction,
        prompt,
        cachePayloadInput: {
          topic: input.topic.toLowerCase(),
          subtopic: (input.subtopic ?? '').toLowerCase(),
          difficulty: input.difficulty,
          questionCount: input.questionCount,
        },
        skipCache: input.skipCache ?? false,
        maxOutputTokens: 2048,
        validate: (raw) =>
          validateGeneratedMcqs(raw, input.questionCount) as
            | { ok: true; data: { questions: Array<Record<string, unknown>> } }
            | { ok: false; reasons: string[] },
        hooks: createDbGatewayHooks(),
      });

      const drafts = [];
      for (const item of gwResult.data.questions) {
        const draft = await createAiQuestionDraftRecord({
          organizationId: req.orgContext!.organizationId,
          createdByUserId: req.dbUser!.id,
          roundType: AssessmentRoundType.MCQ,
          provider: gwResult.provider,
          modelId: gwResult.modelId,
          modelType: gwResult.modelType,
          modelLicense: gwResult.modelLicense,
          requestParams: {
            topic: input.topic,
            subtopic: input.subtopic ?? null,
            difficulty: input.difficulty,
            questionCount: input.questionCount,
          },
          generatedPayload: item as unknown as Record<string, unknown>,
        });
        drafts.push(draft);
      }

      await writeAuditLog({
        organizationId: req.orgContext!.organizationId,
        actorUserId: req.dbUser!.id,
        action: 'ai.mcq_question_drafts_generated',
        resourceType: 'ai_question_draft',
        resourceId: drafts[0]?.id ?? null,
        metadata: {
          count: drafts.length,
          provider: gwResult.provider,
          modelId: gwResult.modelId,
          modelType: gwResult.modelType,
          cacheHit: gwResult.cacheHit,
        },
      });

      res.status(201).json({ drafts, cacheHit: gwResult.cacheHit, usage: gwResult.usage });
    } catch (err) {
      next(toHttpError(err, 'AI_MCQ_GEN_FAILED', 'Unable to generate MCQ drafts.'));
    }
  },
);

orgAiRouter.post(
  '/drafts/:draftId/approve',
  requireOrgPermission('question:write'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const idCheck = uuidParamSchema.safeParse(req.params.draftId);
      if (!idCheck.success) throw new AppError(400, 'INVALID_ID', 'Invalid draft ID.');
      const bodyCheck = reviewDraftBodySchema.safeParse(req.body ?? {});
      if (!bodyCheck.success) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid reviewer notes.');
      }

      const result = await approveAiQuestionDraftInOrg({
        organizationId: req.orgContext!.organizationId,
        draftId: idCheck.data,
        reviewerUserId: req.dbUser!.id,
        reviewerNotes: bodyCheck.data.reviewerNotes,
      });

      if (result.status !== 'OK') {
        if (result.status === 'NOT_FOUND') {
          throw new AppError(404, 'DRAFT_NOT_FOUND', 'AI question draft not found.');
        }
        if (result.status === 'ALREADY_REVIEWED') {
          throw new AppError(409, 'DRAFT_ALREADY_REVIEWED', 'This draft has already been reviewed.');
        }
        throw new AppError(400, 'INVALID_DRAFT', result.message ?? 'Draft failed validation.');
      }

      await writeAuditLog({
        organizationId: req.orgContext!.organizationId,
        actorUserId: req.dbUser!.id,
        action: 'ai.question_draft_approved',
        resourceType: 'question',
        resourceId: result.questionId,
        metadata: { draftId: idCheck.data },
      });

      const hiddenTestCaseCount = Array.isArray(result.draft.generatedPayload.hiddenTestCases)
        ? result.draft.generatedPayload.hiddenTestCases.length
        : 0;
      res.status(200).json({
        draft: result.draft,
        questionId: result.questionId,
        hiddenTestCaseCount,
      });
    } catch (err) {
      next(toHttpError(err, 'AI_DRAFT_APPROVE_FAILED', 'Unable to approve AI draft.'));
    }
  },
);

orgAiRouter.post(
  '/drafts/:draftId/generate-test-cases',
  requireOrgPermission('question:write'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const idCheck = uuidParamSchema.safeParse(req.params.draftId);
      if (!idCheck.success) throw new AppError(400, 'INVALID_ID', 'Invalid draft ID.');
      const parsed = generateDraftTestCasesSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid test-case generation request.');
      }

      const draft = await getAiQuestionDraftByIdInOrg({
        organizationId: req.orgContext!.organizationId,
        draftId: idCheck.data,
      });
      if (!draft) {
        throw new AppError(404, 'DRAFT_NOT_FOUND', 'AI question draft not found.');
      }
      if (draft.status !== 'DRAFT') {
        throw new AppError(409, 'DRAFT_ALREADY_REVIEWED', 'Only pending drafts can be updated.');
      }
      if (draft.roundType !== 'AI_CODING') {
        throw new AppError(
          400,
          'WRONG_ROUND_TYPE',
          'Test case generation applies only to AI Coding drafts.',
        );
      }

      const p = draft.generatedPayload;
      const { systemInstruction, prompt } = buildCodingTestCasesPrompt({
        title: String(p.title ?? 'Coding Problem'),
        problemStatement: String(p.problemStatement ?? ''),
        constraints: String(p.constraints ?? ''),
        inputFormat: String(p.inputFormat ?? ''),
        outputFormat: String(p.outputFormat ?? ''),
        sampleInput: String(p.sampleInput ?? ''),
        sampleOutput: String(p.sampleOutput ?? ''),
        suggestedCategories: Array.isArray(p.suggestedHiddenTestCategories)
          ? p.suggestedHiddenTestCategories.map(String)
          : [],
      });

      const gwResult = await defaultAIGateway.runStructuredTask<CodingTestCasesOutputPayload>({
        organizationId: req.orgContext!.organizationId,
        userId: req.dbUser!.id,
        taskType: 'coding_question_gen',
        providerPreference: parsed.data.provider,
        modelIdOverride: parsed.data.modelId,
        schemaName: 'coding_test_cases_draft',
        jsonSchema: CODING_TEST_CASES_JSON_SCHEMA,
        systemInstruction,
        prompt,
        cachePayloadInput: {
          draftId: draft.id,
          title: String(p.title ?? ''),
          task: 'generate_test_cases',
        },
        skipCache: parsed.data.skipCache ?? false,
        maxOutputTokens: 2500,
        validate: validateGeneratedCodingTestCases,
        hooks: createDbGatewayHooks(),
      });

      const updated = await updateAiDraftTestCasesInOrg({
        organizationId: req.orgContext!.organizationId,
        draftId: draft.id,
        sampleTestCases: gwResult.data.sampleTestCases,
        hiddenTestCases: gwResult.data.hiddenTestCases,
      });
      if (!updated) {
        throw new AppError(409, 'DRAFT_UPDATE_FAILED', 'Unable to update pending draft test cases.');
      }

      await writeAuditLog({
        organizationId: req.orgContext!.organizationId,
        actorUserId: req.dbUser!.id,
        action: 'ai.coding_test_cases_generated',
        resourceType: 'ai_question_draft',
        resourceId: draft.id,
        metadata: {
          sampleCount: gwResult.data.sampleTestCases.length,
          hiddenCount: gwResult.data.hiddenTestCases.length,
          provider: gwResult.provider,
          modelId: gwResult.modelId,
        },
      });

      res.status(200).json({ draft: updated, cacheHit: gwResult.cacheHit, usage: gwResult.usage });
    } catch (err) {
      next(toHttpError(err, 'AI_TEST_CASES_GEN_FAILED', 'Unable to generate test cases.'));
    }
  },
);

orgAiRouter.post(
  '/drafts/:draftId/discard',
  requireOrgPermission('question:write'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const idCheck = uuidParamSchema.safeParse(req.params.draftId);
      if (!idCheck.success) throw new AppError(400, 'INVALID_ID', 'Invalid draft ID.');
      const bodyCheck = reviewDraftBodySchema.safeParse(req.body ?? {});
      if (!bodyCheck.success) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid reviewer notes.');
      }

      const updated = await discardAiQuestionDraftInOrg({
        organizationId: req.orgContext!.organizationId,
        draftId: idCheck.data,
        reviewerUserId: req.dbUser!.id,
        reviewerNotes: bodyCheck.data.reviewerNotes,
      });
      if (!updated) {
        throw new AppError(404, 'DRAFT_NOT_FOUND', 'Pending AI question draft not found.');
      }
      res.status(200).json({ draft: updated });
    } catch (err) {
      next(toHttpError(err, 'AI_DRAFT_DISCARD_FAILED', 'Unable to discard AI draft.'));
    }
  },
);

orgAiRouter.get(
  '/attempts/:attemptId/insights',
  requireOrgPermission('evaluation:read'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const idCheck = uuidParamSchema.safeParse(req.params.attemptId);
      if (!idCheck.success) throw new AppError(400, 'INVALID_ID', 'Invalid attempt ID.');
      const ctx = await loadAttemptContextForAi({
        organizationId: req.orgContext!.organizationId,
        attemptId: idCheck.data,
      });
      if (!ctx) throw new AppError(404, 'ATTEMPT_NOT_FOUND', 'Attempt not found.');
      res.status(200).json({
        analyses: ctx.existingAnalyses,
        reports: ctx.existingReports,
      });
    } catch (err) {
      next(toHttpError(err, 'AI_INSIGHTS_LOAD_FAILED', 'Unable to load AI attempt insights.'));
    }
  },
);

orgAiRouter.post(
  '/attempts/:attemptId/code-analysis',
  requireOrgPermission('ai:use'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const idCheck = uuidParamSchema.safeParse(req.params.attemptId);
      if (!idCheck.success) throw new AppError(400, 'INVALID_ID', 'Invalid attempt ID.');
      const parsed = analyzeAttemptSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid code analysis request.');
      }

      const ctx = await loadAttemptContextForAi({
        organizationId: req.orgContext!.organizationId,
        attemptId: idCheck.data,
      });
      if (!ctx) throw new AppError(404, 'ATTEMPT_NOT_FOUND', 'Attempt not found.');
      if (ctx.assessment.type !== 'AI_CODING') {
        throw new AppError(
          400,
          'WRONG_ROUND_TYPE',
          'Code and complexity analysis applies only to AI_CODING assessments.',
        );
      }

      const targetSub = parsed.data.submissionId
        ? ctx.submissions.find((s) => s.id === parsed.data.submissionId)
        : ctx.submissions[0];

      if (!targetSub) {
        throw new AppError(
          400,
          'NO_SUBMISSION',
          'No coding submission found for this attempt yet.',
        );
      }

      const snapshotQuestions = (ctx.snapshot?.questionsPayload ?? []) as Array<{
        questionId?: string;
        title?: string;
        statement?: string;
        codingDetails?: { constraints?: string };
      }>;
      const qMeta = snapshotQuestions.find((q) => q.questionId === targetSub.questionId);

      // Strictly distinguish real LIVE execution from MOCK or absent execution
      const realExec = ctx.execJobs.find(
        (job) => job.submissionId === targetSub.id && !job.isMock && job.executionMode === 'LIVE',
      );
      const analysisBasis: AIAnalysisBasis = realExec ? 'EXECUTION_EVIDENCE' : 'STATIC_SOURCE_ONLY';

      const { systemInstruction, prompt } = buildCodeAndComplexityPrompt({
        questionTitle: qMeta?.title ?? 'Coding Problem',
        problemStatement: qMeta?.statement ?? '',
        constraints: qMeta?.codingDetails?.constraints ?? '',
        language: targetSub.language,
        candidateCode: targetSub.code,
        analysisBasis,
        executionSummary: realExec
          ? {
              passedTests: realExec.passedTests,
              totalTests: realExec.totalTests,
              status: realExec.status,
              isMock: false,
            }
          : null,
      });

      const gwResult = await defaultAIGateway.runStructuredTask<{
        codeAnalysis: Record<string, unknown>;
        complexityAnalysis: Record<string, unknown>;
      }>({
        organizationId: req.orgContext!.organizationId,
        userId: req.dbUser!.id,
        taskType: 'code_analysis',
        providerPreference: parsed.data.provider,
        modelIdOverride: parsed.data.modelId,
        schemaName: 'code_and_complexity_analysis',
        jsonSchema: CODE_AND_COMPLEXITY_JSON_SCHEMA,
        systemInstruction,
        prompt,
        cachePayloadInput: {
          submissionId: targetSub.id,
          analysisBasis,
          execId: realExec?.id ?? null,
        },
        maxOutputTokens: 2048,
        validate: (raw) => {
          const check = codeAndComplexityAnalysisSchema.safeParse(raw);
          if (!check.success) {
            return {
              ok: false,
              reasons: check.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
            };
          }
          return {
            ok: true,
            data: check.data as unknown as {
              codeAnalysis: Record<string, unknown>;
              complexityAnalysis: Record<string, unknown>;
            },
          };
        },
        hooks: createDbGatewayHooks(),
      });

      const saved = await saveAiCodeAnalysis({
        organizationId: req.orgContext!.organizationId,
        attemptId: ctx.attempt.id,
        submissionId: targetSub.id,
        questionId: targetSub.questionId,
        analysisBasis,
        provider: gwResult.provider,
        modelId: gwResult.modelId,
        modelType: gwResult.modelType,
        codeAnalysis: gwResult.data.codeAnalysis as unknown as Record<string, unknown>,
        complexityAnalysis: gwResult.data.complexityAnalysis as unknown as Record<string, unknown>,
        createdByUserId: req.dbUser!.id,
      });

      res.status(201).json({ analysis: saved, cacheHit: gwResult.cacheHit, usage: gwResult.usage });
    } catch (err) {
      next(toHttpError(err, 'AI_CODE_ANALYSIS_FAILED', 'Unable to run AI code analysis.'));
    }
  },
);

orgAiRouter.post(
  '/attempts/:attemptId/candidate-feedback',
  requireOrgPermission('ai:use'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const idCheck = uuidParamSchema.safeParse(req.params.attemptId);
      if (!idCheck.success) throw new AppError(400, 'INVALID_ID', 'Invalid attempt ID.');
      const parsed = generateReportSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid feedback generation request.');
      }

      const ctx = await loadAttemptContextForAi({
        organizationId: req.orgContext!.organizationId,
        attemptId: idCheck.data,
      });
      if (!ctx) throw new AppError(404, 'ATTEMPT_NOT_FOUND', 'Attempt not found.');

      const deterministicEvidence = ctx.evaluation
        ? {
            authority: ctx.evaluation.authority,
            isMock: ctx.evaluation.isMock,
            scoreEarned: ctx.evaluation.isMock ? null : ctx.evaluation.scoreEarned,
            maxScore: ctx.evaluation.maxScore,
            accuracyPercent: ctx.evaluation.isMock ? null : ctx.evaluation.accuracyPercent,
            correctCount: ctx.evaluation.correctCount,
            incorrectCount: ctx.evaluation.incorrectCount,
            unansweredCount: ctx.evaluation.unansweredCount,
            topicBreakdown: ctx.evaluation.topicBreakdown,
          }
        : {
            authority: 'NOT_EVALUATED',
            submissionsCount: ctx.submissions.length,
            note: 'No deterministic evaluation record exists yet.',
          };

      const latestAnalysis = ctx.existingAnalyses[0] ?? null;

      const { systemInstruction, prompt } = buildCandidateFeedbackPrompt({
        roundType: ctx.assessment.type as 'AI_CODING' | 'MCQ',
        assessmentTitle: ctx.assessment.title,
        deterministicEvidence,
        codeAnalysisSummary: latestAnalysis?.codeAnalysis?.summary ?? null,
        complexitySummary: latestAnalysis
          ? `Estimated Time: ${latestAnalysis.complexityAnalysis.estimatedTimeComplexity}, Estimated Space: ${latestAnalysis.complexityAnalysis.estimatedSpaceComplexity}`
          : null,
      });

      const gwResult = await defaultAIGateway.runStructuredTask({
        organizationId: req.orgContext!.organizationId,
        userId: req.dbUser!.id,
        taskType: 'candidate_feedback',
        providerPreference: parsed.data.provider,
        modelIdOverride: parsed.data.modelId,
        schemaName: 'candidate_feedback',
        jsonSchema: CANDIDATE_FEEDBACK_JSON_SCHEMA,
        systemInstruction,
        prompt,
        cachePayloadInput: {
          attemptId: ctx.attempt.id,
          evalUpdatedAt: ctx.evaluation?.updatedAt.toISOString() ?? null,
          analysisId: latestAnalysis?.id ?? null,
        },
        maxOutputTokens: 1200,
        validate: (raw) => {
          const check = candidateFeedbackSchema.safeParse(raw);
          if (!check.success) {
            return {
              ok: false,
              reasons: check.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
            };
          }
          return { ok: true, data: check.data };
        },
        hooks: createDbGatewayHooks(),
      });

      const report = await saveAiReport({
        organizationId: req.orgContext!.organizationId,
        attemptId: ctx.attempt.id,
        reportType: 'CANDIDATE_FEEDBACK',
        deterministicSnapshot: deterministicEvidence,
        aiNarrative: gwResult.data as unknown as Record<string, unknown>,
        provider: gwResult.provider,
        modelId: gwResult.modelId,
        modelType: gwResult.modelType,
        createdByUserId: req.dbUser!.id,
      });

      res.status(201).json({ report, cacheHit: gwResult.cacheHit, usage: gwResult.usage });
    } catch (err) {
      next(toHttpError(err, 'AI_FEEDBACK_FAILED', 'Unable to generate candidate feedback.'));
    }
  },
);

orgAiRouter.post(
  '/attempts/:attemptId/recruiter-report',
  requireOrgPermission('evaluation:read'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const idCheck = uuidParamSchema.safeParse(req.params.attemptId);
      if (!idCheck.success) throw new AppError(400, 'INVALID_ID', 'Invalid attempt ID.');
      const parsed = generateReportSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid recruiter report request.');
      }

      const ctx = await loadAttemptContextForAi({
        organizationId: req.orgContext!.organizationId,
        attemptId: idCheck.data,
      });
      if (!ctx) throw new AppError(404, 'ATTEMPT_NOT_FOUND', 'Attempt not found.');

      // STRICT INVARIANT: All numeric scores come strictly from deterministic backend calculations
      const deterministicSnapshot = ctx.evaluation
        ? {
            roundType: ctx.assessment.type,
            authority: ctx.evaluation.authority,
            isMock: ctx.evaluation.isMock,
            overallScoreEarned: ctx.evaluation.isMock ? null : ctx.evaluation.scoreEarned,
            codingScoreEarned:
              ctx.assessment.type === 'AI_CODING' && !ctx.evaluation.isMock
                ? ctx.evaluation.scoreEarned
                : null,
            mcqScoreEarned:
              ctx.assessment.type === 'MCQ' ? ctx.evaluation.scoreEarned : null,
            maxScore: ctx.evaluation.maxScore,
            accuracyPercent: ctx.evaluation.isMock ? null : ctx.evaluation.accuracyPercent,
            correctCount: ctx.evaluation.correctCount,
            incorrectCount: ctx.evaluation.incorrectCount,
            unansweredCount: ctx.evaluation.unansweredCount,
            topicBreakdown: ctx.evaluation.topicBreakdown,
          }
        : {
            roundType: ctx.assessment.type,
            authority: 'NOT_EVALUATED',
            overallScoreEarned: null,
            codingScoreEarned: null,
            mcqScoreEarned: null,
            maxScore: null,
            submissionsCount: ctx.submissions.length,
          };

      const latestAnalysis = ctx.existingAnalyses[0] ?? null;

      const { systemInstruction, prompt } = buildRecruiterReportPrompt({
        roundType: ctx.assessment.type as 'AI_CODING' | 'MCQ',
        assessmentTitle: ctx.assessment.title,
        deterministicSnapshot,
        codeAnalysisDigest: latestAnalysis
          ? `[${latestAnalysis.analysisBasis}] ${latestAnalysis.codeAnalysis.summary} | Est. Time: ${latestAnalysis.complexityAnalysis.estimatedTimeComplexity}, Est. Space: ${latestAnalysis.complexityAnalysis.estimatedSpaceComplexity}`
          : null,
      });

      const gwResult = await defaultAIGateway.runStructuredTask({
        organizationId: req.orgContext!.organizationId,
        userId: req.dbUser!.id,
        taskType: 'recruiter_report',
        providerPreference: parsed.data.provider,
        modelIdOverride: parsed.data.modelId,
        schemaName: 'recruiter_report_narrative',
        jsonSchema: RECRUITER_REPORT_JSON_SCHEMA,
        systemInstruction,
        prompt,
        cachePayloadInput: {
          attemptId: ctx.attempt.id,
          evalUpdatedAt: ctx.evaluation?.updatedAt.toISOString() ?? null,
          analysisId: latestAnalysis?.id ?? null,
        },
        maxOutputTokens: 1500,
        validate: (raw) => {
          const check = recruiterReportNarrativeSchema.safeParse(raw);
          if (!check.success) {
            return {
              ok: false,
              reasons: check.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
            };
          }
          return { ok: true, data: check.data };
        },
        hooks: createDbGatewayHooks(),
      });

      const report = await saveAiReport({
        organizationId: req.orgContext!.organizationId,
        attemptId: ctx.attempt.id,
        reportType: 'RECRUITER_REPORT',
        deterministicSnapshot,
        aiNarrative: gwResult.data as unknown as Record<string, unknown>,
        provider: gwResult.provider,
        modelId: gwResult.modelId,
        modelType: gwResult.modelType,
        createdByUserId: req.dbUser!.id,
      });

      res.status(201).json({ report, cacheHit: gwResult.cacheHit, usage: gwResult.usage });
    } catch (err) {
      next(toHttpError(err, 'AI_RECRUITER_REPORT_FAILED', 'Unable to generate recruiter report.'));
    }
  },
);
