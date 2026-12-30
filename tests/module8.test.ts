import assert from 'node:assert/strict';
import test from 'node:test';
import { buildOrganizationAnalytics } from '../src/db/analytics.ts';
import { parseServerEnv } from '../src/server/config/env.ts';
import { hasRolePermission } from '../src/shared/rbac.ts';
import { AssessmentRoundType } from '../src/shared/types.ts';

test('buildOrganizationAnalytics returns zeros and nulls on empty organization (no fabricated KPIs)', () => {
  const result = buildOrganizationAnalytics({
    assessmentRows: [],
    invitationRows: [],
    attemptRows: [],
    evaluationRows: [],
    submissionCountByAssessment: new Map(),
  });

  assert.equal(result.dataAuthority, 'DATABASE_LIVE');
  assert.equal(result.overview.totalAssessments, 0);
  assert.equal(result.overview.publishedAssessments, 0);
  assert.equal(result.overview.totalInvitations, 0);
  assert.equal(result.overview.participationRatePercent, 0);
  assert.equal(result.overview.completionRatePercent, 0);
  assert.equal(result.codingSummary.averageLiveScorePercent, null);
  assert.equal(result.mcqSummary.averageScorePercent, null);
  assert.equal(result.mcqSummary.averageAccuracyPercent, null);
  assert.equal(result.topicPerformance.length, 0);
  assert.equal(result.scoreDistribution.every((b) => b.count === 0), true);
});

test('buildOrganizationAnalytics computes exact deterministic metrics and excludes MOCK runs from authoritative scores', () => {
  const result = buildOrganizationAnalytics({
    assessmentRows: [
      { id: 'a-mcq', title: 'CS MCQ', type: AssessmentRoundType.MCQ, status: 'PUBLISHED' },
      { id: 'a-code', title: 'Algorithms Coding', type: AssessmentRoundType.AI_CODING, status: 'PUBLISHED' },
      { id: 'a-draft', title: 'Upcoming Draft', type: AssessmentRoundType.MCQ, status: 'DRAFT' },
    ],
    invitationRows: [
      { assessmentId: 'a-mcq', status: 'accepted' },
      { assessmentId: 'a-mcq', status: 'accepted' },
      { assessmentId: 'a-code', status: 'accepted' },
      { assessmentId: 'a-code', status: 'pending' },
    ],
    attemptRows: [
      { id: 'att-1', assessmentId: 'a-mcq', status: 'SUBMITTED' },
      { id: 'att-2', assessmentId: 'a-mcq', status: 'SUBMITTED' },
      { id: 'att-3', assessmentId: 'a-code', status: 'SUBMITTED' },
      { id: 'att-4', assessmentId: 'a-code', status: 'IN_PROGRESS' },
    ],
    evaluationRows: [
      {
        assessmentId: 'a-mcq',
        roundType: AssessmentRoundType.MCQ,
        authority: 'DETERMINISTIC',
        isMock: false,
        scoreEarned: 9,
        maxScore: 10,
        accuracyPercent: 90,
        topicBreakdown: [
          {
            topic: 'SQL',
            total: 2,
            correct: 2,
            incorrect: 0,
            unanswered: 0,
            earnedMarks: 10,
            maxMarks: 10,
            accuracyPercent: 100,
          },
        ],
      },
      {
        assessmentId: 'a-mcq',
        roundType: AssessmentRoundType.MCQ,
        authority: 'DETERMINISTIC',
        isMock: false,
        scoreEarned: 5,
        maxScore: 10,
        accuracyPercent: 50,
        topicBreakdown: [
          {
            topic: 'SQL',
            total: 2,
            correct: 1,
            incorrect: 1,
            unanswered: 0,
            earnedMarks: 5,
            maxMarks: 10,
            accuracyPercent: 50,
          },
        ],
      },
      // MOCK coding run MUST NEVER enter score distribution or official average
      {
        assessmentId: 'a-code',
        roundType: AssessmentRoundType.AI_CODING,
        authority: 'MOCK_SIMULATED',
        isMock: true,
        scoreEarned: null,
        maxScore: 20,
        accuracyPercent: null,
        topicBreakdown: [],
      },
    ],
    submissionCountByAssessment: new Map([['a-code', 3]]),
  });

  assert.equal(result.overview.totalAssessments, 3);
  assert.equal(result.overview.publishedAssessments, 2);
  assert.equal(result.overview.draftAssessments, 1);
  assert.equal(result.overview.totalInvitations, 4);
  assert.equal(result.overview.acceptedInvitations, 3);
  assert.equal(result.overview.pendingInvitations, 1);
  assert.equal(result.overview.participationRatePercent, 100);
  assert.equal(result.overview.completionRatePercent, 75);

  // MCQ authoritative stats: (90% + 50%) / 2 = 70%
  assert.equal(result.mcqSummary.deterministicEvaluatedCount, 2);
  assert.equal(result.mcqSummary.averageScorePercent, 70);
  assert.equal(result.mcqSummary.averageAccuracyPercent, 70);

  // Coding mock excluded from live average
  assert.equal(result.codingSummary.totalSubmissions, 3);
  assert.equal(result.codingSummary.liveEvaluatedCount, 0);
  assert.equal(result.codingSummary.mockEvaluatedCount, 1);
  assert.equal(result.codingSummary.awaitingEvaluationCount, 1);
  assert.equal(result.codingSummary.averageLiveScorePercent, null);

  // Score distribution contains ONLY the 2 real MCQ attempts (50% in 40-59%, 90% in 80-100%)
  assert.equal(result.scoreDistribution[2].count, 1);
  assert.equal(result.scoreDistribution[4].count, 1);
  assert.equal(
    result.scoreDistribution.reduce((sum, b) => sum + b.count, 0),
    2,
  );

  // Topic aggregation: SQL 3/4 = 75%
  assert.equal(result.topicPerformance.length, 1);
  assert.equal(result.topicPerformance[0].topic, 'SQL');
  assert.equal(result.topicPerformance[0].correct, 3);
  assert.equal(result.topicPerformance[0].totalQuestions, 4);
  assert.equal(result.topicPerformance[0].accuracyPercent, 75);

  // Per-assessment coding row tracks mockOnlyCount cleanly
  const codeRow = result.assessments.find((a) => a.assessmentId === 'a-code')!;
  assert.equal(codeRow.mockOnlyCount, 1);
  assert.equal(codeRow.averageScorePercent, null);
  assert.equal(codeRow.completionRatePercent, 50);
});

test('RBAC blocks candidates from recruiter analytics while allowing staff roles', () => {
  assert.equal(hasRolePermission('org_owner', 'evaluation:read'), true);
  assert.equal(hasRolePermission('org_admin', 'evaluation:read'), true);
  assert.equal(hasRolePermission('recruiter', 'evaluation:read'), true);
  assert.equal(hasRolePermission('evaluator', 'evaluation:read'), true);
  assert.equal(hasRolePermission('candidate', 'evaluation:read'), false);
});

test('parseServerEnv falls back to safe defaults when optional fields are empty strings', () => {
  const parsed = parseServerEnv({
    NODE_ENV: '',
    PORT: '   ',
    LOG_LEVEL: '',
    AI_PRIMARY_PROVIDER: '',
    AI_CACHE_TTL_SECONDS: '',
    GROQ_API_KEY: '  ',
    GROQ_MODEL_ID: '',
    GROQ_MODEL_LICENSE: '',
    GROQ_REQUEST_TIMEOUT_MS: '',
    GEMINI_API_KEY: '',
    GEMINI_MODEL_ID: '',
    GEMINI_MODEL_LICENSE: '',
    GEMINI_REQUEST_TIMEOUT_MS: '',
    PLATFORM_ADMIN_EMAILS: '',
  });

  assert.equal(parsed.NODE_ENV, 'development');
  assert.equal(parsed.PORT, 3000);
  assert.equal(parsed.LOG_LEVEL, 'info');
  assert.equal(parsed.AI_PRIMARY_PROVIDER, 'groq');
  assert.equal(parsed.AI_CACHE_TTL_SECONDS, 86400);
  assert.equal(parsed.GROQ_REQUEST_TIMEOUT_MS, 25000);
  assert.equal(parsed.GEMINI_REQUEST_TIMEOUT_MS, 25000);
  assert.equal(parsed.GROQ_API_KEY, undefined);
  assert.equal(parsed.PLATFORM_ADMIN_EMAILS, undefined);
});

test('parseServerEnv trims and normalizes case-insensitive provider and log level values', () => {
  const parsed = parseServerEnv({
    AI_PRIMARY_PROVIDER: ' GEMINI ',
    LOG_LEVEL: ' WARN ',
    NODE_ENV: 'Production',
    AI_CACHE_TTL_SECONDS: '3600',
  });

  assert.equal(parsed.AI_PRIMARY_PROVIDER, 'gemini');
  assert.equal(parsed.LOG_LEVEL, 'warn');
  assert.equal(parsed.NODE_ENV, 'production');
  assert.equal(parsed.AI_CACHE_TTL_SECONDS, 3600);
});
