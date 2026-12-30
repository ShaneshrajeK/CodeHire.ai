import type {
  ExecutionMode,
  McqAnswerKeyDto,
  McqQuestionEvaluationDto,
  QuestionDifficulty,
  SanitizedTestCaseResultDto,
  ScoringWeightsConfig,
  TopicPerformanceDto,
} from '../../../shared/types.ts';
import type { ExecutionTestCaseOutcome } from '../execution/types.ts';

export const DEFAULT_SCORING_WEIGHTS: ScoringWeightsConfig = {
  correctnessWeight: 100,
  codeQualityWeight: 0,
  efficiencyWeight: 0,
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function normalizeOutput(value: string): string {
  return value
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n+$/g, '');
}

export function validateScoringWeights(config: ScoringWeightsConfig): boolean {
  const { correctnessWeight, codeQualityWeight, efficiencyWeight } = config;
  if (
    !Number.isFinite(correctnessWeight) ||
    !Number.isFinite(codeQualityWeight) ||
    !Number.isFinite(efficiencyWeight)
  ) {
    return false;
  }
  if (correctnessWeight < 0 || codeQualityWeight < 0 || efficiencyWeight < 0) {
    return false;
  }
  return Math.abs(correctnessWeight + codeQualityWeight + efficiencyWeight - 100) < 0.01;
}

export interface SnapshotMcqQuestionInput {
  questionId: string;
  orderIndex: number;
  title: string;
  topic: string;
  difficulty: QuestionDifficulty;
  marks: number;
}

export interface CandidateMcqAnswerInput {
  questionId: string;
  selectedOptionIndex: number | null;
}

export interface DeterministicMcqEvaluationOutput {
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  totalQuestions: number;
  scoreEarned: number;
  maxScore: number;
  accuracyPercent: number;
  answeredAccuracyPercent: number;
  topicBreakdown: TopicPerformanceDto[];
  questionResults: McqQuestionEvaluationDto[];
}

/**
 * Pure server-side deterministic MCQ scoring engine.
 * Reads answer keys ONLY inside trusted backend logic and supports stripping
 * answerKey/explanation before returning candidate-facing views.
 */
export function evaluateMcqAttemptDeterministic(params: {
  questions: SnapshotMcqQuestionInput[];
  answerKeys: Record<string, McqAnswerKeyDto>;
  answers: CandidateMcqAnswerInput[];
  includeAnswerKeys: boolean;
}): DeterministicMcqEvaluationOutput {
  const answerMap = new Map<string, number | null>();
  for (const ans of params.answers) {
    answerMap.set(ans.questionId, ans.selectedOptionIndex);
  }

  const sortedQuestions = [...params.questions].sort((a, b) => a.orderIndex - b.orderIndex);
  let correctCount = 0;
  let incorrectCount = 0;
  let unansweredCount = 0;
  let scoreEarned = 0;
  let maxScore = 0;

  const topicMap = new Map<
    string,
    {
      topic: string;
      total: number;
      correct: number;
      incorrect: number;
      unanswered: number;
      earnedMarks: number;
      maxMarks: number;
    }
  >();

  const questionResults: McqQuestionEvaluationDto[] = sortedQuestions.map((q) => {
    maxScore += q.marks;
    const key = params.answerKeys[q.questionId];
    const selected = answerMap.has(q.questionId) ? (answerMap.get(q.questionId) ?? null) : null;

    let status: 'CORRECT' | 'INCORRECT' | 'UNANSWERED';
    let isCorrect = false;
    let earnedMarks = 0;

    if (selected === null || selected === undefined) {
      status = 'UNANSWERED';
      unansweredCount += 1;
    } else if (key && selected === key.correctOptionIndex) {
      status = 'CORRECT';
      isCorrect = true;
      earnedMarks = q.marks;
      correctCount += 1;
      scoreEarned += q.marks;
    } else {
      status = 'INCORRECT';
      incorrectCount += 1;
    }

    const bucket = topicMap.get(q.topic) ?? {
      topic: q.topic,
      total: 0,
      correct: 0,
      incorrect: 0,
      unanswered: 0,
      earnedMarks: 0,
      maxMarks: 0,
    };
    bucket.total += 1;
    bucket.maxMarks += q.marks;
    bucket.earnedMarks += earnedMarks;
    if (status === 'CORRECT') bucket.correct += 1;
    else if (status === 'INCORRECT') bucket.incorrect += 1;
    else bucket.unanswered += 1;
    topicMap.set(q.topic, bucket);

    const entry: McqQuestionEvaluationDto = {
      questionId: q.questionId,
      orderIndex: q.orderIndex,
      title: q.title,
      topic: q.topic,
      difficulty: q.difficulty,
      marks: q.marks,
      selectedOptionIndex: selected,
      status,
      isCorrect,
      earnedMarks,
    };

    if (params.includeAnswerKeys && key) {
      entry.correctOptionIndex = key.correctOptionIndex;
      entry.explanation = key.explanation;
    }

    return entry;
  });

  const totalQuestions = sortedQuestions.length;
  const answeredCount = correctCount + incorrectCount;
  const accuracyPercent = totalQuestions > 0 ? round2((correctCount / totalQuestions) * 100) : 0;
  const answeredAccuracyPercent =
    answeredCount > 0 ? round2((correctCount / answeredCount) * 100) : 0;

  const topicBreakdown: TopicPerformanceDto[] = Array.from(topicMap.values())
    .sort((a, b) => a.topic.localeCompare(b.topic))
    .map((bucket) => ({
      ...bucket,
      earnedMarks: round2(bucket.earnedMarks),
      maxMarks: round2(bucket.maxMarks),
      accuracyPercent: bucket.total > 0 ? round2((bucket.correct / bucket.total) * 100) : 0,
    }));

  return {
    correctCount,
    incorrectCount,
    unansweredCount,
    totalQuestions,
    scoreEarned: round2(scoreEarned),
    maxScore: round2(maxScore),
    accuracyPercent,
    answeredAccuracyPercent,
    topicBreakdown,
    questionResults,
  };
}

/**
 * Strips confidential answer keys and explanations from persisted MCQ results
 * when serving candidates or reviewers without question:secrets_read.
 */
export function stripMcqAnswerKeysFromResults(
  results: McqQuestionEvaluationDto[],
): McqQuestionEvaluationDto[] {
  return results.map((item) => {
    const safe: McqQuestionEvaluationDto = {
      questionId: item.questionId,
      orderIndex: item.orderIndex,
      title: item.title,
      topic: item.topic,
      difficulty: item.difficulty,
      marks: item.marks,
      selectedOptionIndex: item.selectedOptionIndex,
      status: item.status,
      isCorrect: item.isCorrect,
      earnedMarks: item.earnedMarks,
    };
    return safe;
  });
}

/**
 * Strips hidden test stdout/error details so hidden test data never leaks outside authorized reviewers.
 */
export function sanitizeTestCaseResults(
  outcomes: ExecutionTestCaseOutcome[],
  includeHiddenPreviews: boolean,
): SanitizedTestCaseResultDto[] {
  return outcomes.map((tc) => {
    const entry: SanitizedTestCaseResultDto = {
      orderIndex: tc.orderIndex,
      visibility: tc.visibility,
      passed: tc.passed,
      weight: tc.weight,
      status: tc.status,
      executionTimeMs: tc.executionTimeMs,
      memoryKb: tc.memoryKb,
    };
    if (tc.visibility === 'VISIBLE' || includeHiddenPreviews) {
      if (tc.stdout) {
        entry.actualOutputPreview = tc.stdout.slice(0, 500);
      }
      if (tc.errorMessage) {
        entry.errorMessage = tc.errorMessage.slice(0, 300);
      }
    } else if (tc.errorMessage) {
      // Non-leaking summary for hidden tests
      entry.errorMessage =
        tc.status === 'TIMEOUT'
          ? 'Hidden test exceeded time limit.'
          : tc.status === 'COMPILE_ERROR'
            ? 'Compilation error.'
            : 'Hidden test did not match expected output.';
    }
    return entry;
  });
}

/**
 * Calculates objective coding correctness score strictly from execution evidence.
 *
 * CRITICAL INVARIANT:
 * - Only `executionMode === 'LIVE' && !isMock` produces an authoritative `correctnessScore`.
 * - MOCK results return `correctnessScore: null` and place the preview in `simulatedScorePreview`.
 * - AI-generated code quality and efficiency scores remain strictly separate (null here).
 */
export function computeCodingObjectiveScore(params: {
  maxMarks: number;
  passedWeight: number;
  totalWeight: number;
  executionMode: ExecutionMode;
  isMock: boolean;
  scoringConfig: ScoringWeightsConfig;
}): {
  correctnessScore: number | null;
  simulatedScorePreview: number | null;
  maxCorrectnessMarks: number;
} {
  const correctnessShare = params.scoringConfig.correctnessWeight / 100;
  const maxCorrectnessMarks = round2(params.maxMarks * correctnessShare);

  if (params.totalWeight <= 0 || params.executionMode === 'UNAVAILABLE') {
    return {
      correctnessScore: null,
      simulatedScorePreview: null,
      maxCorrectnessMarks,
    };
  }

  const ratio = Math.min(1, Math.max(0, params.passedWeight / params.totalWeight));
  const computed = round2(maxCorrectnessMarks * ratio);

  if (params.executionMode === 'LIVE' && !params.isMock) {
    return {
      correctnessScore: computed,
      simulatedScorePreview: null,
      maxCorrectnessMarks,
    };
  }

  // MOCK execution NEVER populates authoritative correctnessScore
  return {
    correctnessScore: null,
    simulatedScorePreview: computed,
    maxCorrectnessMarks,
  };
}
