import { and, count, desc, eq } from 'drizzle-orm';
import {
  DEFAULT_SCORING_WEIGHTS,
  computeCodingObjectiveScore,
  evaluateMcqAttemptDeterministic,
  sanitizeTestCaseResults,
  stripMcqAnswerKeysFromResults,
} from '../server/modules/evaluation/scoring.ts';
import {
  DEFAULT_EXECUTION_LIMITS,
  ExecutionProviderUnavailableError,
  MOCK_EXECUTION_WARNING,
  getCodeExecutionProvider,
  getExecutionHealthStatus,
  isMockExecutionAllowed,
  type ExecutionTestCase,
} from '../server/modules/execution/index.ts';
import type {
  AssessmentEvaluationsListResponse,
  AssessmentRoundType,
  AttemptEvaluationDto,
  AttemptStatus,
  CodingQuestionEvaluationDto,
  EvaluationAuthorityKind,
  HiddenTestCaseDto,
  McqAnswerKeyDto,
  McqQuestionEvaluationDto,
  QuestionDifficulty,
  ScoringWeightsConfig,
  SupportedCodingLanguage,
  TopicPerformanceDto,
} from '../shared/types.ts';
import { db } from './index.ts';
import {
  assessmentAttempts,
  assessmentScoringConfigs,
  assessmentSnapshotSecrets,
  assessmentSnapshots,
  assessments,
  attemptEvaluations,
  codingExecutionJobs,
  codingSubmissions,
  mcqAnswers,
  users,
  type AttemptEvaluationRecord,
} from './schema.ts';

interface SnapshotQuestionEntry {
  questionId: string;
  orderIndex: number;
  title: string;
  topic: string;
  difficulty: QuestionDifficulty;
  marks: number;
  type: AssessmentRoundType;
  codingDetails?: {
    sampleInput?: string;
    sampleOutput?: string;
  };
}

interface SnapshotSecretsShape {
  mcqAnswerKeys?: Record<string, McqAnswerKeyDto>;
  codingHiddenTestCases?: Record<string, HiddenTestCaseDto[]>;
}

function toScoringConfig(row: {
  correctnessWeight: number;
  codeQualityWeight: number;
  efficiencyWeight: number;
} | null): ScoringWeightsConfig {
  if (!row) return { ...DEFAULT_SCORING_WEIGHTS };
  return {
    correctnessWeight: Number(row.correctnessWeight),
    codeQualityWeight: Number(row.codeQualityWeight),
    efficiencyWeight: Number(row.efficiencyWeight),
  };
}

function toEvaluationDto(
  row: AttemptEvaluationRecord,
  options: { includeMcqSecrets: boolean },
): AttemptEvaluationDto {
  const rawQuestions = Array.isArray(row.questionResults)
    ? (row.questionResults as unknown as Array<
        McqQuestionEvaluationDto | CodingQuestionEvaluationDto
      >)
    : [];

  const questionResults =
    row.roundType === 'MCQ' && !options.includeMcqSecrets
      ? stripMcqAnswerKeysFromResults(rawQuestions as McqQuestionEvaluationDto[])
      : rawQuestions;

  return {
    id: row.id,
    attemptId: row.attemptId,
    assessmentId: row.assessmentId,
    organizationId: row.organizationId,
    candidateUserId: row.candidateUserId,
    roundType: row.roundType as AssessmentRoundType,
    authority: row.authority as EvaluationAuthorityKind,
    isMock: row.isMock,
    executionProvider: row.executionProvider,
    correctCount: row.correctCount,
    incorrectCount: row.incorrectCount,
    unansweredCount: row.unansweredCount,
    totalQuestions: row.totalQuestions,
    scoreEarned: row.scoreEarned === null ? null : Number(row.scoreEarned),
    maxScore: Number(row.maxScore),
    accuracyPercent: row.accuracyPercent === null ? null : Number(row.accuracyPercent),
    answeredAccuracyPercent:
      row.answeredAccuracyPercent === null ? null : Number(row.answeredAccuracyPercent),
    simulatedScorePreview:
      row.simulatedScorePreview === null ? null : Number(row.simulatedScorePreview),
    scoringConfig: row.scoringConfig as unknown as ScoringWeightsConfig,
    topicBreakdown: (row.topicBreakdown ?? []) as unknown as TopicPerformanceDto[],
    questionResults,
    aiQualityStatus: 'NOT_CONFIGURED',
    aiQualityScore: null,
    aiEfficiencyScore: null,
    evaluatedAt: row.evaluatedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getAssessmentScoringConfig(
  organizationId: string,
  assessmentId: string,
): Promise<ScoringWeightsConfig | null> {
  try {
    const [assessment] = await db
      .select({ id: assessments.id })
      .from(assessments)
      .where(and(eq(assessments.id, assessmentId), eq(assessments.organizationId, organizationId)))
      .limit(1);
    if (!assessment) return null;

    const [row] = await db
      .select()
      .from(assessmentScoringConfigs)
      .where(
        and(
          eq(assessmentScoringConfigs.assessmentId, assessmentId),
          eq(assessmentScoringConfigs.organizationId, organizationId),
        ),
      )
      .limit(1);
    return toScoringConfig(row ?? null);
  } catch (error) {
    console.error('Database get scoring config failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function upsertAssessmentScoringConfig(params: {
  organizationId: string;
  assessmentId: string;
  config: ScoringWeightsConfig;
  updatedByUserId: string;
}): Promise<ScoringWeightsConfig | null> {
  try {
    const [assessment] = await db
      .select({ id: assessments.id })
      .from(assessments)
      .where(
        and(
          eq(assessments.id, params.assessmentId),
          eq(assessments.organizationId, params.organizationId),
        ),
      )
      .limit(1);
    if (!assessment) return null;

    const now = new Date();
    const [saved] = await db
      .insert(assessmentScoringConfigs)
      .values({
        assessmentId: params.assessmentId,
        organizationId: params.organizationId,
        correctnessWeight: params.config.correctnessWeight,
        codeQualityWeight: params.config.codeQualityWeight,
        efficiencyWeight: params.config.efficiencyWeight,
        updatedByUserId: params.updatedByUserId,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: assessmentScoringConfigs.assessmentId,
        set: {
          correctnessWeight: params.config.correctnessWeight,
          codeQualityWeight: params.config.codeQualityWeight,
          efficiencyWeight: params.config.efficiencyWeight,
          updatedByUserId: params.updatedByUserId,
          updatedAt: now,
        },
      })
      .returning();

    return toScoringConfig(saved);
  } catch (error) {
    console.error('Database upsert scoring config failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function listAssessmentEvaluationsInOrg(params: {
  organizationId: string;
  assessmentId: string;
  includeMcqSecrets: boolean;
}): Promise<AssessmentEvaluationsListResponse | null> {
  try {
    const [assessment] = await db
      .select()
      .from(assessments)
      .where(
        and(
          eq(assessments.id, params.assessmentId),
          eq(assessments.organizationId, params.organizationId),
        ),
      )
      .limit(1);
    if (!assessment) return null;

    const [scoringRow] = await db
      .select()
      .from(assessmentScoringConfigs)
      .where(eq(assessmentScoringConfigs.assessmentId, assessment.id))
      .limit(1);

    const attemptRows = await db
      .select({
        attempt: assessmentAttempts,
        candidateEmail: users.email,
        candidateDisplayName: users.displayName,
      })
      .from(assessmentAttempts)
      .innerJoin(users, eq(assessmentAttempts.candidateUserId, users.id))
      .where(
        and(
          eq(assessmentAttempts.assessmentId, assessment.id),
          eq(assessmentAttempts.organizationId, params.organizationId),
        ),
      )
      .orderBy(desc(assessmentAttempts.updatedAt));

    const evalRows = await db
      .select()
      .from(attemptEvaluations)
      .where(
        and(
          eq(attemptEvaluations.assessmentId, assessment.id),
          eq(attemptEvaluations.organizationId, params.organizationId),
        ),
      );
    const evalMap = new Map<string, AttemptEvaluationDto>();
    for (const row of evalRows) {
      evalMap.set(row.attemptId, toEvaluationDto(row, { includeMcqSecrets: params.includeMcqSecrets }));
    }

    const subCountRows = await db
      .select({
        attemptId: codingSubmissions.attemptId,
        subCount: count(),
      })
      .from(codingSubmissions)
      .groupBy(codingSubmissions.attemptId);
    const subCountMap = new Map<string, number>();
    for (const r of subCountRows) {
      subCountMap.set(r.attemptId, Number(r.subCount));
    }

    return {
      assessmentId: assessment.id,
      roundType: assessment.type as AssessmentRoundType,
      scoringConfig: toScoringConfig(scoringRow ?? null),
      executionStatus: getExecutionHealthStatus(),
      attempts: attemptRows.map(({ attempt, candidateEmail, candidateDisplayName }) => ({
        attemptId: attempt.id,
        candidateUserId: attempt.candidateUserId,
        candidateEmail,
        candidateDisplayName,
        attemptStatus: attempt.status as AttemptStatus,
        submittedAt: attempt.submittedAt ? attempt.submittedAt.toISOString() : null,
        codingSubmissionCount: subCountMap.get(attempt.id) ?? 0,
        evaluation: evalMap.get(attempt.id) ?? null,
      })),
    };
  } catch (error) {
    console.error('Database list assessment evaluations failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getAttemptEvaluationInOrg(params: {
  organizationId: string;
  assessmentId: string;
  attemptId: string;
  includeMcqSecrets: boolean;
}): Promise<AttemptEvaluationDto | null> {
  try {
    const [row] = await db
      .select()
      .from(attemptEvaluations)
      .where(
        and(
          eq(attemptEvaluations.attemptId, params.attemptId),
          eq(attemptEvaluations.assessmentId, params.assessmentId),
          eq(attemptEvaluations.organizationId, params.organizationId),
        ),
      )
      .limit(1);

    if (!row) return null;
    return toEvaluationDto(row, { includeMcqSecrets: params.includeMcqSecrets });
  } catch (error) {
    console.error('Database get attempt evaluation failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

/**
 * Candidate-safe evaluation summary read.
 * Enforces ownership, strips all answer keys/explanations, and never leaks hidden tests.
 */
export async function getCandidateAttemptEvaluation(
  candidateUserId: string,
  attemptId: string,
): Promise<{ status: 'OK'; evaluation: AttemptEvaluationDto } | { status: 'NOT_FOUND' | 'NOT_EVALUATED' }> {
  try {
    const [attempt] = await db
      .select()
      .from(assessmentAttempts)
      .where(
        and(
          eq(assessmentAttempts.id, attemptId),
          eq(assessmentAttempts.candidateUserId, candidateUserId),
        ),
      )
      .limit(1);

    if (!attempt) return { status: 'NOT_FOUND' };

    const [row] = await db
      .select()
      .from(attemptEvaluations)
      .where(
        and(
          eq(attemptEvaluations.attemptId, attemptId),
          eq(attemptEvaluations.candidateUserId, candidateUserId),
        ),
      )
      .limit(1);

    if (!row) return { status: 'NOT_EVALUATED' };

    // Always strip MCQ answer keys & explanations from candidate views
    return {
      status: 'OK',
      evaluation: toEvaluationDto(row, { includeMcqSecrets: false }),
    };
  } catch (error) {
    console.error('Database get candidate attempt evaluation failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export type EvaluateAttemptOutcome =
  | { status: 'OK'; evaluation: AttemptEvaluationDto }
  | { status: 'NOT_FOUND' }
  | {
      status:
        | 'ATTEMPT_NOT_FINISHED'
        | 'SNAPSHOT_MISSING'
        | 'EXECUTION_PROVIDER_UNAVAILABLE'
        | 'MOCK_DISABLED_IN_PRODUCTION';
      message: string;
    };

/**
 * Runs deterministic server-side evaluation for an assessment attempt.
 *
 * - For MCQ: reads frozen snapshot answer keys ONLY inside trusted backend logic,
 *   computes exact deterministic metrics, and persists the result.
 * - For AI_CODING: delegates strictly to the configured CodeExecutionProvider adapter.
 *   Never runs untrusted code in-process. Never presents MOCK output as real execution.
 */
export async function evaluateAttemptInOrg(params: {
  organizationId: string;
  assessmentId: string;
  attemptId: string;
  evaluatorUserId: string;
  executionMode: 'default' | 'mock';
  includeMcqSecretsInResponse: boolean;
}): Promise<EvaluateAttemptOutcome> {
  const now = new Date();

  try {
    const [attempt] = await db
      .select()
      .from(assessmentAttempts)
      .where(
        and(
          eq(assessmentAttempts.id, params.attemptId),
          eq(assessmentAttempts.assessmentId, params.assessmentId),
          eq(assessmentAttempts.organizationId, params.organizationId),
        ),
      )
      .limit(1);

    if (!attempt) return { status: 'NOT_FOUND' };

    if (attempt.status !== 'SUBMITTED' && attempt.status !== 'EXPIRED') {
      return {
        status: 'ATTEMPT_NOT_FINISHED',
        message: 'Only SUBMITTED or EXPIRED attempts can be evaluated.',
      };
    }

    if (!attempt.snapshotId) {
      return {
        status: 'SNAPSHOT_MISSING',
        message: 'This attempt has no frozen published snapshot to evaluate against.',
      };
    }

    const [snapshot] = await db
      .select()
      .from(assessmentSnapshots)
      .where(eq(assessmentSnapshots.id, attempt.snapshotId))
      .limit(1);
    const [secretRow] = await db
      .select()
      .from(assessmentSnapshotSecrets)
      .where(eq(assessmentSnapshotSecrets.snapshotId, attempt.snapshotId))
      .limit(1);

    if (!snapshot || !secretRow) {
      return {
        status: 'SNAPSHOT_MISSING',
        message: 'Snapshot grading secrets are missing for this attempt.',
      };
    }

    const [scoringRow] = await db
      .select()
      .from(assessmentScoringConfigs)
      .where(eq(assessmentScoringConfigs.assessmentId, params.assessmentId))
      .limit(1);
    const scoringConfig = toScoringConfig(scoringRow ?? null);

    const questions = (snapshot.questionsPayload ?? []) as unknown as SnapshotQuestionEntry[];
    const secrets = (secretRow.secretsPayload ?? {}) as unknown as SnapshotSecretsShape;

    // -------------------------------------------------------------------------
    // MCQ — Deterministic server-side scoring against frozen answer keys
    // -------------------------------------------------------------------------
    if (snapshot.type === 'MCQ') {
      const answerRows = await db
        .select()
        .from(mcqAnswers)
        .where(
          and(
            eq(mcqAnswers.attemptId, attempt.id),
            eq(mcqAnswers.candidateUserId, attempt.candidateUserId),
          ),
        );

      const evaluated = evaluateMcqAttemptDeterministic({
        questions,
        answerKeys: secrets.mcqAnswerKeys ?? {},
        answers: answerRows.map((a) => ({
          questionId: a.questionId,
          selectedOptionIndex: a.selectedOptionIndex,
        })),
        includeAnswerKeys: true,
      });

      const [saved] = await db
        .insert(attemptEvaluations)
        .values({
          attemptId: attempt.id,
          assessmentId: attempt.assessmentId,
          organizationId: attempt.organizationId,
          candidateUserId: attempt.candidateUserId,
          snapshotId: snapshot.id,
          roundType: 'MCQ',
          authority: 'DETERMINISTIC',
          isMock: false,
          executionProvider: null,
          correctCount: evaluated.correctCount,
          incorrectCount: evaluated.incorrectCount,
          unansweredCount: evaluated.unansweredCount,
          totalQuestions: evaluated.totalQuestions,
          scoreEarned: evaluated.scoreEarned,
          maxScore: evaluated.maxScore,
          accuracyPercent: evaluated.accuracyPercent,
          answeredAccuracyPercent: evaluated.answeredAccuracyPercent,
          simulatedScorePreview: null,
          scoringConfig: scoringConfig as unknown as Record<string, unknown>,
          topicBreakdown: evaluated.topicBreakdown as unknown as Record<string, unknown>[],
          questionResults: evaluated.questionResults as unknown as Record<string, unknown>[],
          aiQualityStatus: 'NOT_CONFIGURED',
          evaluatedByUserId: params.evaluatorUserId,
          evaluatedAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: attemptEvaluations.attemptId,
          set: {
            authority: 'DETERMINISTIC',
            isMock: false,
            executionProvider: null,
            correctCount: evaluated.correctCount,
            incorrectCount: evaluated.incorrectCount,
            unansweredCount: evaluated.unansweredCount,
            totalQuestions: evaluated.totalQuestions,
            scoreEarned: evaluated.scoreEarned,
            maxScore: evaluated.maxScore,
            accuracyPercent: evaluated.accuracyPercent,
            answeredAccuracyPercent: evaluated.answeredAccuracyPercent,
            simulatedScorePreview: null,
            scoringConfig: scoringConfig as unknown as Record<string, unknown>,
            topicBreakdown: evaluated.topicBreakdown as unknown as Record<string, unknown>[],
            questionResults: evaluated.questionResults as unknown as Record<string, unknown>[],
            evaluatedByUserId: params.evaluatorUserId,
            evaluatedAt: now,
            updatedAt: now,
          },
        })
        .returning();

      return {
        status: 'OK',
        evaluation: toEvaluationDto(saved, {
          includeMcqSecrets: params.includeMcqSecretsInResponse,
        }),
      };
    }

    // -------------------------------------------------------------------------
    // AI_CODING — Isolated ExecutionProvider adapter (never in-process!)
    // -------------------------------------------------------------------------
    if (params.executionMode === 'mock' && !isMockExecutionAllowed()) {
      return {
        status: 'MOCK_DISABLED_IN_PRODUCTION',
        message: 'Mock code execution is strictly disabled in production.',
      };
    }

    const provider = getCodeExecutionProvider(params.executionMode);
    if (provider.mode === 'UNAVAILABLE') {
      return {
        status: 'EXECUTION_PROVIDER_UNAVAILABLE',
        message:
          'No verified zero-cost code execution sandbox is configured. Submissions remain AWAITING_EVALUATION.',
      };
    }

    // Load latest submission version per question
    const submissionRows = await db
      .select()
      .from(codingSubmissions)
      .where(
        and(
          eq(codingSubmissions.attemptId, attempt.id),
          eq(codingSubmissions.candidateUserId, attempt.candidateUserId),
        ),
      )
      .orderBy(desc(codingSubmissions.version), desc(codingSubmissions.submittedAt));

    const latestByQuestion = new Map<string, (typeof submissionRows)[number]>();
    for (const sub of submissionRows) {
      if (!latestByQuestion.has(sub.questionId)) {
        latestByQuestion.set(sub.questionId, sub);
      }
    }

    const sortedQuestions = [...questions].sort((a, b) => a.orderIndex - b.orderIndex);
    let maxScore = 0;
    let totalCorrect = 0;
    let totalIncorrect = 0;
    let totalUnanswered = 0;
    let totalSimPreview = 0;
    const topicMap = new Map<string, TopicPerformanceDto>();
    const codingResults: CodingQuestionEvaluationDto[] = [];

    for (const q of sortedQuestions) {
      maxScore += q.marks;
      const latestSub = latestByQuestion.get(q.questionId);
      const hiddenTests = secrets.codingHiddenTestCases?.[q.questionId] ?? [];

      const testCases: ExecutionTestCase[] = [];
      if (q.codingDetails?.sampleInput || q.codingDetails?.sampleOutput) {
        testCases.push({
          orderIndex: 0,
          visibility: 'VISIBLE',
          input: q.codingDetails.sampleInput ?? '',
          expectedOutput: q.codingDetails.sampleOutput ?? '',
          weight: 1,
          timeoutMs: DEFAULT_EXECUTION_LIMITS.cpuTimeLimitMs,
        });
      }
      hiddenTests.forEach((tc) => {
        testCases.push({
          orderIndex: testCases.length,
          visibility: 'HIDDEN',
          input: tc.input,
          expectedOutput: tc.expectedOutput,
          weight: tc.weight,
          timeoutMs: tc.timeoutMs,
        });
      });

      const topicBucket = topicMap.get(q.topic) ?? {
        topic: q.topic,
        total: 0,
        correct: 0,
        incorrect: 0,
        unanswered: 0,
        earnedMarks: 0,
        maxMarks: 0,
        accuracyPercent: 0,
      };
      topicBucket.total += 1;
      topicBucket.maxMarks += q.marks;

      if (!latestSub) {
        totalUnanswered += 1;
        topicBucket.unanswered += 1;
        topicMap.set(q.topic, topicBucket);
        codingResults.push({
          questionId: q.questionId,
          orderIndex: q.orderIndex,
          title: q.title,
          topic: q.topic,
          difficulty: q.difficulty,
          marks: q.marks,
          submissionId: null,
          submissionVersion: null,
          language: null,
          executionMode: provider.mode,
          isMock: provider.isMock,
          executionStatus: 'NOT_SUBMITTED',
          passedTests: 0,
          totalTests: testCases.length,
          passedWeight: 0,
          totalWeight: testCases.reduce((sum, tc) => sum + tc.weight, 0),
          correctnessScore: null,
          simulatedScorePreview: null,
          maxMarks: q.marks,
          testCaseResults: [],
        });
        continue;
      }

      const handle = await provider.executeCode({
        language: latestSub.language as SupportedCodingLanguage,
        sourceCode: latestSub.code,
        testCases,
        limits: DEFAULT_EXECUTION_LIMITS,
        metadata: {
          attemptId: attempt.id,
          questionId: q.questionId,
          submissionId: latestSub.id,
        },
      });
      const execResult = await provider.getExecutionResult(handle.jobId);
      const sanitizedTests = sanitizeTestCaseResults(execResult.testCaseResults, false);

      const scoreCalc = computeCodingObjectiveScore({
        maxMarks: q.marks,
        passedWeight: execResult.passedWeight,
        totalWeight: execResult.totalWeight,
        executionMode: execResult.executionMode,
        isMock: execResult.isMock,
        scoringConfig,
      });

      await db.insert(codingExecutionJobs).values({
        submissionId: latestSub.id,
        attemptId: attempt.id,
        organizationId: attempt.organizationId,
        providerId: execResult.providerId,
        executionMode: execResult.executionMode,
        isMock: execResult.isMock,
        externalJobId: execResult.jobId,
        language: latestSub.language,
        status: execResult.status,
        passedTests: execResult.passedTests,
        totalTests: execResult.totalTests,
        passedWeight: execResult.passedWeight,
        totalWeight: execResult.totalWeight,
        maxExecutionTimeMs: execResult.maxExecutionTimeMs,
        maxMemoryKb: execResult.maxMemoryKb,
        testCaseResults: sanitizedTests as unknown as Record<string, unknown>[],
        createdAt: now,
        completedAt: new Date(execResult.completedAt),
      });

      const allPassed = execResult.totalTests > 0 && execResult.passedTests === execResult.totalTests;
      if (allPassed) {
        totalCorrect += 1;
        topicBucket.correct += 1;
      } else {
        totalIncorrect += 1;
        topicBucket.incorrect += 1;
      }
      if (scoreCalc.simulatedScorePreview !== null) {
        totalSimPreview += scoreCalc.simulatedScorePreview;
      }
      topicMap.set(q.topic, topicBucket);

      codingResults.push({
        questionId: q.questionId,
        orderIndex: q.orderIndex,
        title: q.title,
        topic: q.topic,
        difficulty: q.difficulty,
        marks: q.marks,
        submissionId: latestSub.id,
        submissionVersion: latestSub.version,
        language: latestSub.language,
        executionMode: execResult.executionMode,
        isMock: execResult.isMock,
        executionStatus: execResult.status,
        passedTests: execResult.passedTests,
        totalTests: execResult.totalTests,
        passedWeight: execResult.passedWeight,
        totalWeight: execResult.totalWeight,
        correctnessScore: scoreCalc.correctnessScore,
        simulatedScorePreview: scoreCalc.simulatedScorePreview,
        maxMarks: q.marks,
        testCaseResults: sanitizedTests,
        warning: execResult.isMock ? MOCK_EXECUTION_WARNING : undefined,
      });
    }

    const topicBreakdown = Array.from(topicMap.values())
      .sort((a, b) => a.topic.localeCompare(b.topic))
      .map((bucket) => ({
        ...bucket,
        accuracyPercent:
          bucket.total > 0 ? Math.round((bucket.correct / bucket.total) * 10000) / 100 : 0,
      }));

    // MOCK runs NEVER set authoritative scoreEarned or accuracyPercent
    const [saved] = await db
      .insert(attemptEvaluations)
      .values({
        attemptId: attempt.id,
        assessmentId: attempt.assessmentId,
        organizationId: attempt.organizationId,
        candidateUserId: attempt.candidateUserId,
        snapshotId: snapshot.id,
        roundType: 'AI_CODING',
        authority: provider.isMock ? 'MOCK_SIMULATED' : 'DETERMINISTIC',
        isMock: provider.isMock,
        executionProvider: provider.providerId,
        correctCount: totalCorrect,
        incorrectCount: totalIncorrect,
        unansweredCount: totalUnanswered,
        totalQuestions: sortedQuestions.length,
        scoreEarned: null,
        maxScore,
        accuracyPercent: null,
        answeredAccuracyPercent: null,
        simulatedScorePreview: provider.isMock
          ? Math.round(totalSimPreview * 100) / 100
          : null,
        scoringConfig: scoringConfig as unknown as Record<string, unknown>,
        topicBreakdown: topicBreakdown as unknown as Record<string, unknown>[],
        questionResults: codingResults as unknown as Record<string, unknown>[],
        aiQualityStatus: 'NOT_CONFIGURED',
        evaluatedByUserId: params.evaluatorUserId,
        evaluatedAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: attemptEvaluations.attemptId,
        set: {
          authority: provider.isMock ? 'MOCK_SIMULATED' : 'DETERMINISTIC',
          isMock: provider.isMock,
          executionProvider: provider.providerId,
          correctCount: totalCorrect,
          incorrectCount: totalIncorrect,
          unansweredCount: totalUnanswered,
          totalQuestions: sortedQuestions.length,
          scoreEarned: null,
          maxScore,
          accuracyPercent: null,
          answeredAccuracyPercent: null,
          simulatedScorePreview: provider.isMock
            ? Math.round(totalSimPreview * 100) / 100
            : null,
          scoringConfig: scoringConfig as unknown as Record<string, unknown>,
          topicBreakdown: topicBreakdown as unknown as Record<string, unknown>[],
          questionResults: codingResults as unknown as Record<string, unknown>[],
          evaluatedByUserId: params.evaluatorUserId,
          evaluatedAt: now,
          updatedAt: now,
        },
      })
      .returning();

    return {
      status: 'OK',
      evaluation: toEvaluationDto(saved, { includeMcqSecrets: false }),
    };
  } catch (error) {
    if (error instanceof ExecutionProviderUnavailableError) {
      return {
        status: 'EXECUTION_PROVIDER_UNAVAILABLE',
        message: error.message,
      };
    }
    console.error('Database evaluate attempt failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
