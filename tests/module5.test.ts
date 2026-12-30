import assert from 'node:assert/strict';
import test from 'node:test';
import { toPublicAssignedQuestion } from '../src/server/modules/assessments/projections.ts';
import { resolveEffectiveAttemptStatus } from '../src/server/modules/attempts/lifecycle.ts';
import {
  createCodingSubmissionSchema,
  saveCodingDraftSchema,
  saveMcqAnswerSchema,
} from '../src/shared/schemas.ts';
import {
  AssessmentRoundType,
  WORKSPACE_CODING_LANGUAGES,
  type AssignedQuestionRecruiterDto,
} from '../src/shared/types.ts';

const VALID_QUESTION_ID = '550e8400-e29b-41d4-a716-446655440010';

test('workspace coding languages include Python, C++, Java, and JavaScript', () => {
  assert.deepEqual([...WORKSPACE_CODING_LANGUAGES], ['python', 'cpp', 'java', 'javascript']);
});

test('saveCodingDraftSchema validates languages, size limit, and blocks mass-assignment fields', () => {
  for (const language of ['python', 'cpp', 'java', 'javascript'] as const) {
    assert.equal(
      saveCodingDraftSchema.safeParse({
        questionId: VALID_QUESTION_ID,
        language,
        code: '// draft',
      }).success,
      true,
    );
  }

  // Unsupported language rejected
  assert.equal(
    saveCodingDraftSchema.safeParse({
      questionId: VALID_QUESTION_ID,
      language: 'ruby',
      code: 'puts 1',
    }).success,
    false,
  );

  // Oversized code (>100 KB) rejected
  assert.equal(
    saveCodingDraftSchema.safeParse({
      questionId: VALID_QUESTION_ID,
      language: 'python',
      code: 'x'.repeat(100_001),
    }).success,
    false,
  );

  // Rejects client-supplied ownership / status fields
  assert.equal(
    saveCodingDraftSchema.safeParse({
      questionId: VALID_QUESTION_ID,
      language: 'python',
      code: 'print(1)',
      candidateUserId: VALID_QUESTION_ID,
    }).success,
    false,
  );
});

test('createCodingSubmissionSchema rejects empty code and fake evaluation fields', () => {
  assert.equal(
    createCodingSubmissionSchema.safeParse({
      questionId: VALID_QUESTION_ID,
      language: 'java',
      code: 'class Solution {}',
    }).success,
    true,
  );

  assert.equal(
    createCodingSubmissionSchema.safeParse({
      questionId: VALID_QUESTION_ID,
      language: 'cpp',
      code: '   \n\t  ',
    }).success,
    false,
  );

  // Never allow clients to inject evaluation status, score, or version
  assert.equal(
    createCodingSubmissionSchema.safeParse({
      questionId: VALID_QUESTION_ID,
      language: 'python',
      code: 'print(1)',
      evaluationStatus: 'EVALUATED',
    }).success,
    false,
  );

  assert.equal(
    createCodingSubmissionSchema.safeParse({
      questionId: VALID_QUESTION_ID,
      language: 'javascript',
      code: 'console.log(1)',
      version: 99,
    }).success,
    false,
  );
});

test('saveMcqAnswerSchema allows single option or null for review-only, and blocks answer metadata', () => {
  for (const idx of [0, 1, 2, 3, null]) {
    assert.equal(
      saveMcqAnswerSchema.safeParse({
        questionId: VALID_QUESTION_ID,
        selectedOptionIndex: idx,
        markedForReview: true,
      }).success,
      true,
    );
  }

  assert.equal(
    saveMcqAnswerSchema.safeParse({
      questionId: VALID_QUESTION_ID,
      selectedOptionIndex: 4,
      markedForReview: false,
    }).success,
    false,
  );

  assert.equal(
    saveMcqAnswerSchema.safeParse({
      questionId: VALID_QUESTION_ID,
      selectedOptionIndex: -1,
      markedForReview: false,
    }).success,
    false,
  );

  assert.equal(
    saveMcqAnswerSchema.safeParse({
      questionId: VALID_QUESTION_ID,
      selectedOptionIndex: 1,
      markedForReview: false,
      isCorrect: true,
    }).success,
    false,
  );
});

test('candidate workspace question projection strips all confidential grading metadata', () => {
  const mcqWithSecret: AssignedQuestionRecruiterDto = {
    questionId: VALID_QUESTION_ID,
    orderIndex: 0,
    marks: 5,
    type: AssessmentRoundType.MCQ,
    title: 'HTTP Idempotency',
    statement: 'Which method is idempotent?',
    topic: 'Web APIs',
    difficulty: 'EASY',
    mcqOptions: [
      { optionIndex: 0, label: 'A', text: 'POST' },
      { optionIndex: 1, label: 'B', text: 'PUT' },
      { optionIndex: 2, label: 'C', text: 'CONNECT' },
      { optionIndex: 3, label: 'D', text: 'None' },
    ],
    hasAnswerKey: true,
    answerKey: {
      correctOptionIndex: 1,
      explanation: 'PUT replaces the target resource idempotently.',
    },
  };

  const safe = toPublicAssignedQuestion(mcqWithSecret) as unknown as Record<string, unknown>;
  assert.equal('answerKey' in safe, false);
  assert.equal('hasAnswerKey' in safe, false);
  assert.equal(JSON.stringify(safe).includes('replaces the target resource'), false);
});

test('expired attempts cannot accept new workspace drafts or answers under server clock', () => {
  const expiredAt = new Date('2026-12-26T10:00:00.000Z');
  const afterExpiry = new Date('2026-12-26T10:00:01.000Z');

  assert.equal(
    resolveEffectiveAttemptStatus({ status: 'IN_PROGRESS', expiresAt: expiredAt }, afterExpiry),
    'EXPIRED',
  );
});
