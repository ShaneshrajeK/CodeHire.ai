import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_SCORING_WEIGHTS,
  computeCodingObjectiveScore,
  evaluateMcqAttemptDeterministic,
  normalizeOutput,
  sanitizeTestCaseResults,
  stripMcqAnswerKeysFromResults,
  validateScoringWeights,
} from '../src/server/modules/evaluation/scoring.ts';
import {
  ExecutionProviderUnavailableError,
  HOSTED_EXECUTION_PROVIDER_AUDIT,
  MockExecutionProvider,
  UnavailableExecutionProvider,
} from '../src/server/modules/execution/index.ts';
import { hasRolePermission } from '../src/shared/rbac.ts';
import {
  triggerAttemptEvaluationSchema,
  updateScoringConfigSchema,
} from '../src/shared/schemas.ts';

test('deterministic MCQ evaluation computes counts, total score, accuracy, and topic breakdown', () => {
  const result = evaluateMcqAttemptDeterministic({
    questions: [
      {
        questionId: 'q1',
        orderIndex: 0,
        title: 'Binary Search Complexity',
        topic: 'Algorithms',
        difficulty: 'EASY',
        marks: 4,
      },
      {
        questionId: 'q2',
        orderIndex: 1,
        title: 'Merge Sort Space',
        topic: 'Algorithms',
        difficulty: 'MEDIUM',
        marks: 6,
      },
      {
        questionId: 'q3',
        orderIndex: 2,
        title: 'HTTP Status 409',
        topic: 'Web APIs',
        difficulty: 'EASY',
        marks: 5,
      },
    ],
    answerKeys: {
      q1: { correctOptionIndex: 1, explanation: 'Halves search space each step.' },
      q2: { correctOptionIndex: 2, explanation: 'Auxiliary array takes O(n).' },
      q3: { correctOptionIndex: 0, explanation: '409 indicates Conflict.' },
    },
    answers: [
      { questionId: 'q1', selectedOptionIndex: 1 }, // correct (+4)
      { questionId: 'q2', selectedOptionIndex: 0 }, // incorrect (+0)
      { questionId: 'q3', selectedOptionIndex: null }, // unanswered (+0)
    ],
    includeAnswerKeys: true,
  });

  assert.equal(result.correctCount, 1);
  assert.equal(result.incorrectCount, 1);
  assert.equal(result.unansweredCount, 1);
  assert.equal(result.totalQuestions, 3);
  assert.equal(result.scoreEarned, 4);
  assert.equal(result.maxScore, 15);
  assert.equal(result.accuracyPercent, 33.33);
  assert.equal(result.answeredAccuracyPercent, 50);

  assert.equal(result.topicBreakdown.length, 2);
  assert.deepEqual(result.topicBreakdown[0], {
    topic: 'Algorithms',
    total: 2,
    correct: 1,
    incorrect: 1,
    unanswered: 0,
    earnedMarks: 4,
    maxMarks: 10,
    accuracyPercent: 50,
  });
  assert.deepEqual(result.topicBreakdown[1], {
    topic: 'Web APIs',
    total: 1,
    correct: 0,
    incorrect: 0,
    unanswered: 1,
    earnedMarks: 0,
    maxMarks: 5,
    accuracyPercent: 0,
  });

  const stripped = stripMcqAnswerKeysFromResults(result.questionResults);
  for (const q of stripped) {
    assert.equal('correctOptionIndex' in q, false);
    assert.equal('explanation' in q, false);
  }
});

test('MockExecutionProvider implements full adapter contract and labels every response MOCK', async () => {
  const provider = new MockExecutionProvider();
  const languages = await provider.getSupportedLanguages();
  assert.ok(languages.some((l) => l.id === 'python'));
  assert.ok(languages.some((l) => l.id === 'cpp'));
  assert.ok(languages.some((l) => l.id === 'java'));
  assert.ok(languages.some((l) => l.id === 'javascript'));

  const handle = await provider.executeCode({
    language: 'python',
    sourceCode: '# MOCK_PARTIAL\nprint(1)',
    testCases: [
      { orderIndex: 0, visibility: 'VISIBLE', input: '1', expectedOutput: '1', weight: 1, timeoutMs: 2000 },
      { orderIndex: 1, visibility: 'HIDDEN', input: '2', expectedOutput: 'secret-output', weight: 3, timeoutMs: 2000 },
    ],
  });

  assert.equal(handle.isMock, true);
  assert.equal(handle.executionMode, 'MOCK');
  assert.match(handle.warning ?? '', /MOCK/i);

  const status = await provider.getJobStatus(handle.jobId);
  assert.equal(status.isMock, true);
  assert.equal(status.executionMode, 'MOCK');

  const result = await provider.getExecutionResult(handle.jobId);
  assert.equal(result.isMock, true);
  assert.equal(result.executionMode, 'MOCK');
  assert.equal(result.passedTests, 1);
  assert.equal(result.totalTests, 2);
  assert.equal(result.passedWeight, 1);
  assert.equal(result.totalWeight, 4);

  // Hidden test stdout and expected secrets are stripped before exposure
  const sanitized = sanitizeTestCaseResults(result.testCaseResults, false);
  assert.equal(sanitized[0]?.visibility, 'VISIBLE');
  assert.ok(sanitized[0]?.actualOutputPreview);
  assert.equal(sanitized[1]?.visibility, 'HIDDEN');
  assert.equal(sanitized[1]?.actualOutputPreview, undefined);
  assert.equal(JSON.stringify(sanitized[1]).includes('secret-output'), false);

  // MOCK_TIMEOUT and MOCK_COMPILE_ERROR paths
  const timeoutHandle = await provider.executeCode({
    language: 'javascript',
    sourceCode: '// MOCK_TIMEOUT',
    testCases: [
      { orderIndex: 0, visibility: 'HIDDEN', input: '', expectedOutput: 'ok', weight: 1, timeoutMs: 1000 },
    ],
  });
  assert.equal((await provider.getExecutionResult(timeoutHandle.jobId)).status, 'TIMEOUT');

  const compileHandle = await provider.executeCode({
    language: 'java',
    sourceCode: '// MOCK_COMPILE_ERROR',
    testCases: [
      { orderIndex: 0, visibility: 'VISIBLE', input: '', expectedOutput: 'ok', weight: 1, timeoutMs: 1000 },
    ],
  });
  assert.equal((await provider.getExecutionResult(compileHandle.jobId)).status, 'COMPILE_ERROR');
});

test('UnavailableExecutionProvider fails closed instead of executing code in-process', async () => {
  const provider = new UnavailableExecutionProvider();
  assert.equal(provider.mode, 'UNAVAILABLE');
  assert.equal(provider.isMock, false);

  await assert.rejects(
    () =>
      provider.executeCode({
        language: 'javascript',
        sourceCode: 'console.log(1)',
        testCases: [],
      }),
    ExecutionProviderUnavailableError,
  );
});

test('coding objective score never promotes MOCK results to authoritative correctnessScore', () => {
  const mockScore = computeCodingObjectiveScore({
    maxMarks: 20,
    passedWeight: 3,
    totalWeight: 4,
    executionMode: 'MOCK',
    isMock: true,
    scoringConfig: { correctnessWeight: 80, codeQualityWeight: 10, efficiencyWeight: 10 },
  });
  assert.equal(mockScore.correctnessScore, null);
  assert.equal(mockScore.simulatedScorePreview, 12); // 20 * 0.80 * (3/4)

  const liveScore = computeCodingObjectiveScore({
    maxMarks: 20,
    passedWeight: 3,
    totalWeight: 4,
    executionMode: 'LIVE',
    isMock: false,
    scoringConfig: { correctnessWeight: 80, codeQualityWeight: 10, efficiencyWeight: 10 },
  });
  assert.equal(liveScore.correctnessScore, 12);
  assert.equal(liveScore.simulatedScorePreview, null);

  const unavailableScore = computeCodingObjectiveScore({
    maxMarks: 20,
    passedWeight: 0,
    totalWeight: 4,
    executionMode: 'UNAVAILABLE',
    isMock: false,
    scoringConfig: DEFAULT_SCORING_WEIGHTS,
  });
  assert.equal(unavailableScore.correctnessScore, null);
  assert.equal(unavailableScore.simulatedScorePreview, null);
});

test('scoring weights schema and normalization enforce strict invariants', () => {
  assert.equal(validateScoringWeights({ correctnessWeight: 70, codeQualityWeight: 20, efficiencyWeight: 10 }), true);
  assert.equal(validateScoringWeights({ correctnessWeight: 70, codeQualityWeight: 20, efficiencyWeight: 5 }), false);

  assert.equal(
    updateScoringConfigSchema.safeParse({
      correctnessWeight: 60,
      codeQualityWeight: 25,
      efficiencyWeight: 15,
    }).success,
    true,
  );
  assert.equal(
    updateScoringConfigSchema.safeParse({
      correctnessWeight: 50,
      codeQualityWeight: 50,
      efficiencyWeight: 10,
    }).success,
    false,
  );
  assert.equal(
    updateScoringConfigSchema.safeParse({
      correctnessWeight: 100,
      codeQualityWeight: 0,
      efficiencyWeight: 0,
      overrideScore: 99,
    }).success,
    false,
  );

  assert.equal(triggerAttemptEvaluationSchema.safeParse({}).success, true);
  assert.equal(triggerAttemptEvaluationSchema.safeParse({ executionMode: 'mock' }).success, true);
  assert.equal(triggerAttemptEvaluationSchema.safeParse({ executionMode: 'shell' }).success, false);

  assert.equal(normalizeOutput('hello   \r\nworld\t\n\n'), 'hello\nworld');
});

test('RBAC blocks candidates from evaluation routes and provider audit documents blockers', () => {
  assert.equal(hasRolePermission('candidate', 'evaluation:read'), false);
  assert.equal(hasRolePermission('candidate', 'evaluation:run'), false);
  assert.equal(hasRolePermission('evaluator', 'evaluation:read'), true);
  assert.equal(hasRolePermission('evaluator', 'evaluation:run'), true);
  assert.equal(hasRolePermission('recruiter', 'evaluation:run'), true);

  const ids = HOSTED_EXECUTION_PROVIDER_AUDIT.map((entry) => entry.id);
  assert.ok(ids.includes('piston-public'));
  assert.ok(ids.includes('judge0-public'));
  assert.ok(ids.includes('judge0-rapidapi'));
  assert.ok(ids.includes('onlinecompiler-io'));
  assert.ok(ids.includes('jdoodle'));
  assert.ok(ids.includes('sphere-engine'));
});
