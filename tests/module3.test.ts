import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildImmutableSnapshotPair,
  toPublicAssignedQuestion,
  toPublicQuestionDetail,
  type SnapshotSourceItem,
} from '../src/server/modules/assessments/projections.ts';
import { evaluateOrgPermission } from '../src/server/modules/authorization/permissions.ts';
import {
  assessmentRoundSchema,
  assignAssessmentQuestionsSchema,
  createAssessmentSchema,
  createCodingQuestionSchema,
  createMcqQuestionSchema,
  createQuestionSchema,
} from '../src/shared/schemas.ts';
import {
  AssessmentRoundType,
  type AssignedQuestionRecruiterDto,
  type QuestionDetailRecruiterDto,
} from '../src/shared/types.ts';

const VALID_UUID_1 = '550e8400-e29b-41d4-a716-446655440001';
const VALID_UUID_2 = '550e8400-e29b-41d4-a716-446655440002';

test('assessmentRoundSchema allows strictly AI_CODING and MCQ only', () => {
  assert.equal(assessmentRoundSchema.safeParse('AI_CODING').success, true);
  assert.equal(assessmentRoundSchema.safeParse('MCQ').success, true);

  assert.equal(assessmentRoundSchema.safeParse('AI_INTERVIEW').success, false);
  assert.equal(assessmentRoundSchema.safeParse('VOICE_INTERVIEW').success, false);
  assert.equal(assessmentRoundSchema.safeParse('PROJECT').success, false);
  assert.equal(assessmentRoundSchema.safeParse('SYSTEM_DESIGN').success, false);
});

test('createAssessmentSchema enforces valid window and strict fields', () => {
  const valid = createAssessmentSchema.safeParse({
    title: 'Backend Screening Round',
    description: 'Core coding round',
    instructions: 'Complete all problems.',
    type: AssessmentRoundType.AI_CODING,
    durationMinutes: 60,
    startTime: '2026-12-27T10:00:00.000Z',
    endTime: '2026-12-27T12:00:00.000Z',
  });
  assert.equal(valid.success, true);

  const invertedWindow = createAssessmentSchema.safeParse({
    title: 'Invalid Window',
    type: AssessmentRoundType.MCQ,
    durationMinutes: 30,
    startTime: '2026-12-27T12:00:00.000Z',
    endTime: '2026-12-27T10:00:00.000Z',
  });
  assert.equal(invertedWindow.success, false);

  const equalWindow = createAssessmentSchema.safeParse({
    title: 'Equal Window',
    type: AssessmentRoundType.MCQ,
    durationMinutes: 30,
    startTime: '2026-12-27T10:00:00.000Z',
    endTime: '2026-12-27T10:00:00.000Z',
  });
  assert.equal(equalWindow.success, false);

  const excludedType = createAssessmentSchema.safeParse({
    title: 'Disallowed Interview',
    type: 'AI_INTERVIEW',
    durationMinutes: 30,
  });
  assert.equal(excludedType.success, false);
});

test('coding question validation requires language, hidden test case, valid difficulty, and strict fields', () => {
  const validCoding = {
    type: AssessmentRoundType.AI_CODING,
    title: 'Two Sum',
    statement: 'Given an integer array and a target, return indices of two numbers adding up to target.',
    topic: 'Arrays',
    difficulty: 'EASY',
    defaultMarks: 20,
    constraints: '2 <= n <= 10^5',
    inputFormat: 'Array and target',
    outputFormat: 'Two indices',
    sampleInput: '[2,7,11,15]\n9',
    sampleOutput: '0 1',
    supportedLanguages: ['typescript', 'python'],
    starterCode: { typescript: 'export function solve() {}' },
    hiddenTestCases: [{ input: '[3,2,4]\n6', expectedOutput: '1 2', weight: 1, timeoutMs: 2000 }],
  };

  assert.equal(createCodingQuestionSchema.safeParse(validCoding).success, true);
  assert.equal(createQuestionSchema.safeParse(validCoding).success, true);

  assert.equal(
    createCodingQuestionSchema.safeParse({ ...validCoding, supportedLanguages: [] }).success,
    false,
  );
  assert.equal(
    createCodingQuestionSchema.safeParse({ ...validCoding, hiddenTestCases: [] }).success,
    false,
  );
  assert.equal(
    createCodingQuestionSchema.safeParse({ ...validCoding, difficulty: 'EXPERT' }).success,
    false,
  );
  assert.equal(
    createCodingQuestionSchema.safeParse({ ...validCoding, extraUnexpectedKey: true }).success,
    false,
  );
});

test('MCQ question validation requires exactly 4 options, valid answer index, and strict fields', () => {
  const validMcq = {
    type: AssessmentRoundType.MCQ,
    title: 'Binary Search Complexity',
    statement: 'What is the worst-case time complexity of binary search?',
    topic: 'Algorithms',
    difficulty: 'EASY',
    defaultMarks: 5,
    options: ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)'],
    correctOptionIndex: 1,
    explanation: 'Binary search halves the search space on each iteration.',
  };

  assert.equal(createMcqQuestionSchema.safeParse(validMcq).success, true);
  assert.equal(createQuestionSchema.safeParse(validMcq).success, true);

  assert.equal(
    createMcqQuestionSchema.safeParse({ ...validMcq, options: ['A', 'B', 'C'] }).success,
    false,
  );
  assert.equal(
    createMcqQuestionSchema.safeParse({ ...validMcq, options: ['A', 'B', 'C', 'D', 'E'] }).success,
    false,
  );
  assert.equal(
    createMcqQuestionSchema.safeParse({ ...validMcq, correctOptionIndex: 4 }).success,
    false,
  );
  assert.equal(
    createMcqQuestionSchema.safeParse({ ...validMcq, correctOptionIndex: -1 }).success,
    false,
  );
  assert.equal(
    createMcqQuestionSchema.safeParse({ ...validMcq, organizationId: VALID_UUID_1 }).success,
    false,
  );
});

test('assignAssessmentQuestionsSchema rejects duplicate questionId entries', () => {
  const valid = assignAssessmentQuestionsSchema.safeParse({
    items: [
      { questionId: VALID_UUID_1, marks: 10 },
      { questionId: VALID_UUID_2, marks: 15 },
    ],
  });
  assert.equal(valid.success, true);

  const duplicated = assignAssessmentQuestionsSchema.safeParse({
    items: [
      { questionId: VALID_UUID_1, marks: 10 },
      { questionId: VALID_UUID_1, marks: 20 },
    ],
  });
  assert.equal(duplicated.success, false);
});

test('buildImmutableSnapshotPair splits public and secret payloads, computes totalMarks, and deep-copies', () => {
  const sourceItems: SnapshotSourceItem[] = [
    {
      questionId: VALID_UUID_2,
      orderIndex: 1,
      marks: 30,
      type: AssessmentRoundType.AI_CODING,
      title: 'Merge Intervals',
      statement: 'Merge all overlapping intervals.',
      topic: 'Sorting',
      difficulty: 'MEDIUM',
      codingDetails: {
        constraints: '1 <= n <= 10^4',
        inputFormat: 'Pairs',
        outputFormat: 'Merged pairs',
        sampleInput: '[[1,3],[2,6]]',
        sampleOutput: '[[1,6]]',
        starterCode: { python: 'def merge(intervals): pass' },
        supportedLanguages: ['python'],
      },
      hiddenTestCases: [
        { orderIndex: 0, input: '[[1,4],[4,5]]', expectedOutput: '[[1,5]]', weight: 2, timeoutMs: 2000 },
      ],
    },
    {
      questionId: VALID_UUID_1,
      orderIndex: 0,
      marks: 5,
      type: AssessmentRoundType.MCQ,
      title: 'HTTP Status 403',
      statement: 'Which status indicates forbidden access?',
      topic: 'Web Security',
      difficulty: 'EASY',
      mcqOptions: [
        { optionIndex: 0, label: 'A', text: '401' },
        { optionIndex: 1, label: 'B', text: '403' },
        { optionIndex: 2, label: 'C', text: '404' },
        { optionIndex: 3, label: 'D', text: '409' },
      ],
      answerKey: {
        correctOptionIndex: 1,
        explanation: '403 means authenticated but not authorized.',
      },
    },
  ];

  const snapshot = buildImmutableSnapshotPair(sourceItems);

  assert.equal(snapshot.totalMarks, 35);
  assert.equal(snapshot.publicQuestions.length, 2);
  assert.equal(snapshot.publicQuestions[0].questionId, VALID_UUID_1);
  assert.equal(snapshot.publicQuestions[0].orderIndex, 0);
  assert.equal(snapshot.publicQuestions[1].questionId, VALID_UUID_2);
  assert.equal(snapshot.publicQuestions[1].orderIndex, 1);

  // Zero confidential fields inside publicQuestions
  const serializedPublic = JSON.stringify(snapshot.publicQuestions);
  assert.equal(serializedPublic.includes('answerKey'), false);
  assert.equal(serializedPublic.includes('correctOptionIndex'), false);
  assert.equal(serializedPublic.includes('explanation'), false);
  assert.equal(serializedPublic.includes('hiddenTestCases'), false);
  assert.equal(serializedPublic.includes('[[1,5]]'), false);
  assert.equal(serializedPublic.includes('403 means authenticated'), false);

  // Confidential data preserved in separate secretsPayload
  assert.deepEqual(snapshot.secretsPayload.mcqAnswerKeys[VALID_UUID_1], {
    correctOptionIndex: 1,
    explanation: '403 means authenticated but not authorized.',
  });
  assert.equal(snapshot.secretsPayload.codingHiddenTestCases[VALID_UUID_2].length, 1);
  assert.equal(
    snapshot.secretsPayload.codingHiddenTestCases[VALID_UUID_2][0].expectedOutput,
    '[[1,5]]',
  );

  // Deep-copy immutability check: mutating source items must NOT alter snapshot
  sourceItems[0].codingDetails!.starterCode.python = 'MUTATED';
  sourceItems[0].codingDetails!.supportedLanguages.push('go');
  sourceItems[0].hiddenTestCases![0].expectedOutput = 'MUTATED';
  sourceItems[1].mcqOptions![1].text = 'MUTATED';
  sourceItems[1].answerKey!.correctOptionIndex = 3;

  assert.equal(
    snapshot.publicQuestions[1].codingDetails!.starterCode.python,
    'def merge(intervals): pass',
  );
  assert.deepEqual(snapshot.publicQuestions[1].codingDetails!.supportedLanguages, ['python']);
  assert.equal(
    snapshot.secretsPayload.codingHiddenTestCases[VALID_UUID_2][0].expectedOutput,
    '[[1,5]]',
  );
  assert.equal(snapshot.publicQuestions[0].mcqOptions![1].text, '403');
  assert.equal(snapshot.secretsPayload.mcqAnswerKeys[VALID_UUID_1].correctOptionIndex, 1);
});

test('toPublicQuestionDetail and toPublicAssignedQuestion strip all confidential fields', () => {
  const recruiterQuestion: QuestionDetailRecruiterDto = {
    id: VALID_UUID_1,
    organizationId: VALID_UUID_2,
    type: AssessmentRoundType.MCQ,
    title: 'ACID Isolation',
    statement: 'Which property prevents dirty reads?',
    topic: 'Databases',
    difficulty: 'MEDIUM',
    defaultMarks: 5,
    usageCount: 1,
    canDelete: false,
    mcqOptions: [
      { optionIndex: 0, label: 'A', text: 'Atomicity' },
      { optionIndex: 1, label: 'B', text: 'Consistency' },
      { optionIndex: 2, label: 'C', text: 'Isolation' },
      { optionIndex: 3, label: 'D', text: 'Durability' },
    ],
    answerKey: {
      correctOptionIndex: 2,
      explanation: 'Isolation controls concurrent transaction visibility.',
    },
    createdAt: '2026-12-26T00:00:00.000Z',
    updatedAt: '2026-12-26T00:00:00.000Z',
  };

  const publicDetail = toPublicQuestionDetail(recruiterQuestion) as unknown as Record<string, unknown>;
  assert.equal('answerKey' in publicDetail, false);
  assert.equal('hiddenTestCases' in publicDetail, false);
  assert.equal('hasAnswerKey' in publicDetail, false);
  assert.equal('hiddenTestCaseCount' in publicDetail, false);

  const recruiterAssigned: AssignedQuestionRecruiterDto = {
    questionId: VALID_UUID_2,
    orderIndex: 0,
    marks: 25,
    type: AssessmentRoundType.AI_CODING,
    title: 'Valid Parentheses',
    statement: 'Check bracket balance.',
    topic: 'Stacks',
    difficulty: 'EASY',
    hasAnswerKey: false,
    hiddenTestCaseCount: 1,
    codingDetails: {
      constraints: '1 <= s.length <= 10^4',
      inputFormat: 'String',
      outputFormat: 'Boolean',
      sampleInput: '()[]{}',
      sampleOutput: 'true',
      starterCode: { javascript: 'function isValid(s) {}' },
      supportedLanguages: ['javascript'],
    },
    hiddenTestCases: [
      { orderIndex: 0, input: '(]', expectedOutput: 'false', weight: 1, timeoutMs: 2000 },
    ],
  };

  const publicAssigned = toPublicAssignedQuestion(recruiterAssigned) as unknown as Record<string, unknown>;
  assert.equal('answerKey' in publicAssigned, false);
  assert.equal('hiddenTestCases' in publicAssigned, false);
  assert.equal('hasAnswerKey' in publicAssigned, false);
  assert.equal('hiddenTestCaseCount' in publicAssigned, false);
});

test('Module 3 RBAC enforces candidate denial, evaluator read-only, and recruiter full access', () => {
  const candidate = { userId: 'u-cand', isPlatformAdmin: false, orgRole: 'candidate' as const };
  const evaluator = { userId: 'u-eval', isPlatformAdmin: false, orgRole: 'evaluator' as const };
  const recruiter = { userId: 'u-rec', isPlatformAdmin: false, orgRole: 'recruiter' as const };
  const admin = { userId: 'u-adm', isPlatformAdmin: false, orgRole: 'org_admin' as const };
  const owner = { userId: 'u-own', isPlatformAdmin: false, orgRole: 'org_owner' as const };

  // Candidate denied all assessment management & question bank permissions
  for (const perm of [
    'assessment:read',
    'assessment:write',
    'assessment:publish',
    'assessment:archive',
    'question:read',
    'question:write',
    'question:secrets_read',
  ] as const) {
    assert.equal(evaluateOrgPermission(candidate, perm).allowed, false);
    assert.equal(evaluateOrgPermission(candidate, perm).statusCode, 403);
  }

  // Evaluator has read-only access without secrets or mutations
  assert.equal(evaluateOrgPermission(evaluator, 'assessment:read').allowed, true);
  assert.equal(evaluateOrgPermission(evaluator, 'question:read').allowed, true);
  assert.equal(evaluateOrgPermission(evaluator, 'question:secrets_read').allowed, false);
  assert.equal(evaluateOrgPermission(evaluator, 'assessment:write').allowed, false);
  assert.equal(evaluateOrgPermission(evaluator, 'assessment:publish').allowed, false);
  assert.equal(evaluateOrgPermission(evaluator, 'assessment:archive').allowed, false);
  assert.equal(evaluateOrgPermission(evaluator, 'question:write').allowed, false);

  // Recruiter, Org Admin, and Org Owner have full Module 3 management access
  for (const actor of [recruiter, admin, owner]) {
    assert.equal(evaluateOrgPermission(actor, 'assessment:read').allowed, true);
    assert.equal(evaluateOrgPermission(actor, 'assessment:write').allowed, true);
    assert.equal(evaluateOrgPermission(actor, 'assessment:publish').allowed, true);
    assert.equal(evaluateOrgPermission(actor, 'assessment:archive').allowed, true);
    assert.equal(evaluateOrgPermission(actor, 'question:read').allowed, true);
    assert.equal(evaluateOrgPermission(actor, 'question:write').allowed, true);
    assert.equal(evaluateOrgPermission(actor, 'question:secrets_read').allowed, true);
  }
});
