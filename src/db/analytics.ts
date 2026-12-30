import { and, count, desc, eq } from 'drizzle-orm';
import type {
  AnalyticsAssessmentRowDto,
  AnalyticsTopicSummaryDto,
  AssessmentRoundType,
  AssessmentStatus,
  OrganizationAnalyticsResponse,
  ScoreDistributionBucketDto,
  TopicPerformanceDto,
} from '../shared/types.ts';
import { db } from './index.ts';
import {
  assessmentAttempts,
  assessments,
  attemptEvaluations,
  candidateInvitations,
  codingSubmissions,
} from './schema.ts';

/**
 * Pure aggregation helper — unit-testable with real or fixture rows.
 * Never fabricates statistics; empty inputs yield zeros and nulls.
 */
export function buildOrganizationAnalytics(params: {
  assessmentRows: Array<{
    id: string;
    title: string;
    type: AssessmentRoundType;
    status: AssessmentStatus;
  }>;
  invitationRows: Array<{
    assessmentId: string;
    status: 'pending' | 'accepted' | 'revoked' | 'expired';
  }>;
  attemptRows: Array<{
    id: string;
    assessmentId: string;
    status: 'NOT_STARTED' | 'IN_PROGRESS' | 'SUBMITTED' | 'EXPIRED';
  }>;
  evaluationRows: Array<{
    assessmentId: string;
    roundType: AssessmentRoundType;
    authority: 'DETERMINISTIC' | 'MOCK_SIMULATED';
    isMock: boolean;
    scoreEarned: number | null;
    maxScore: number;
    accuracyPercent: number | null;
    topicBreakdown: TopicPerformanceDto[];
  }>;
  submissionCountByAssessment: Map<string, number>;
}): OrganizationAnalyticsResponse {
  const { assessmentRows, invitationRows, attemptRows, evaluationRows, submissionCountByAssessment } =
    params;

  let publishedAssessments = 0;
  let draftAssessments = 0;
  let archivedAssessments = 0;
  let codingAssessments = 0;
  let mcqAssessments = 0;

  for (const a of assessmentRows) {
    if (a.status === 'PUBLISHED') publishedAssessments += 1;
    else if (a.status === 'DRAFT') draftAssessments += 1;
    else if (a.status === 'ARCHIVED') archivedAssessments += 1;
    if (a.type === 'AI_CODING') codingAssessments += 1;
    else mcqAssessments += 1;
  }

  let acceptedInvitations = 0;
  let revokedInvitations = 0;
  let pendingInvitations = 0;
  const invByAssessment = new Map<string, { sent: number; accepted: number }>();
  for (const inv of invitationRows) {
    if (inv.status === 'accepted') acceptedInvitations += 1;
    else if (inv.status === 'revoked') revokedInvitations += 1;
    else if (inv.status === 'pending') pendingInvitations += 1;

    const bucket = invByAssessment.get(inv.assessmentId) ?? { sent: 0, accepted: 0 };
    bucket.sent += 1;
    if (inv.status === 'accepted') bucket.accepted += 1;
    invByAssessment.set(inv.assessmentId, bucket);
  }

  let activeAttempts = 0;
  let completedAttempts = 0;
  let expiredAttempts = 0;
  let startedOrDone = 0;
  const attemptsByAssessment = new Map<string, { started: number; completed: number }>();
  const assessmentTypeById = new Map(assessmentRows.map((a) => [a.id, a.type]));

  let codingAttempts = 0;
  let codingCompleted = 0;
  let mcqAttempts = 0;
  let mcqCompleted = 0;

  for (const att of attemptRows) {
    const aType = assessmentTypeById.get(att.assessmentId);
    if (aType === 'AI_CODING') codingAttempts += 1;
    else if (aType === 'MCQ') mcqAttempts += 1;

    const bucket = attemptsByAssessment.get(att.assessmentId) ?? { started: 0, completed: 0 };

    if (att.status === 'IN_PROGRESS') {
      activeAttempts += 1;
      startedOrDone += 1;
      bucket.started += 1;
    } else if (att.status === 'SUBMITTED') {
      completedAttempts += 1;
      startedOrDone += 1;
      bucket.started += 1;
      bucket.completed += 1;
      if (aType === 'AI_CODING') codingCompleted += 1;
      else if (aType === 'MCQ') mcqCompleted += 1;
    } else if (att.status === 'EXPIRED') {
      expiredAttempts += 1;
      startedOrDone += 1;
      bucket.started += 1;
      bucket.completed += 1;
      if (aType === 'AI_CODING') codingCompleted += 1;
      else if (aType === 'MCQ') mcqCompleted += 1;
    }

    attemptsByAssessment.set(att.assessmentId, bucket);
  }

  // Score distribution uses ONLY authoritative non-MOCK evaluations with real numeric scores
  const buckets: ScoreDistributionBucketDto[] = [
    { label: '0–19%', minPercent: 0, maxPercent: 19.99, count: 0 },
    { label: '20–39%', minPercent: 20, maxPercent: 39.99, count: 0 },
    { label: '40–59%', minPercent: 40, maxPercent: 59.99, count: 0 },
    { label: '60–79%', minPercent: 60, maxPercent: 79.99, count: 0 },
    { label: '80–100%', minPercent: 80, maxPercent: 100, count: 0 },
  ];

  let codingLiveEvaluated = 0;
  let codingMockEvaluated = 0;
  let codingLivePctSum = 0;
  let mcqEvaluated = 0;
  let mcqPctSum = 0;
  let mcqAccSum = 0;
  let mcqAccCount = 0;

  const evalByAssessment = new Map<
    string,
    { count: number; pctSum: number; mockOnly: number }
  >();
  const topicAgg = new Map<string, AnalyticsTopicSummaryDto>();

  for (const ev of evaluationRows) {
    const aBucket = evalByAssessment.get(ev.assessmentId) ?? { count: 0, pctSum: 0, mockOnly: 0 };

    if (ev.isMock) {
      aBucket.mockOnly += 1;
      if (ev.roundType === 'AI_CODING') codingMockEvaluated += 1;
      evalByAssessment.set(ev.assessmentId, aBucket);
      continue;
    }

    // Only authoritative deterministic results enter score averages, distributions, and topics
    if (ev.scoreEarned !== null && ev.maxScore > 0) {
      const pct = Math.max(0, Math.min(100, (ev.scoreEarned / ev.maxScore) * 100));
      const idx = pct >= 80 ? 4 : pct >= 60 ? 3 : pct >= 40 ? 2 : pct >= 20 ? 1 : 0;
      buckets[idx].count += 1;

      aBucket.count += 1;
      aBucket.pctSum += pct;

      if (ev.roundType === 'AI_CODING') {
        codingLiveEvaluated += 1;
        codingLivePctSum += pct;
      } else {
        mcqEvaluated += 1;
        mcqPctSum += pct;
      }
    }

    if (ev.roundType === 'MCQ' && ev.accuracyPercent !== null) {
      mcqAccSum += ev.accuracyPercent;
      mcqAccCount += 1;
    }

    if (Array.isArray(ev.topicBreakdown)) {
      for (const t of ev.topicBreakdown) {
        const key = String(t.topic ?? 'General').trim() || 'General';
        const cur = topicAgg.get(key) ?? {
          topic: key,
          totalQuestions: 0,
          correct: 0,
          incorrect: 0,
          unanswered: 0,
          accuracyPercent: 0,
        };
        cur.totalQuestions += Number(t.total ?? 0);
        cur.correct += Number(t.correct ?? 0);
        cur.incorrect += Number(t.incorrect ?? 0);
        cur.unanswered += Number(t.unanswered ?? 0);
        topicAgg.set(key, cur);
      }
    }

    evalByAssessment.set(ev.assessmentId, aBucket);
  }

  let totalSubmissions = 0;
  for (const val of submissionCountByAssessment.values()) totalSubmissions += val;

  const topicPerformance = Array.from(topicAgg.values())
    .map((t) => ({
      ...t,
      accuracyPercent:
        t.totalQuestions > 0 ? Math.round((t.correct / t.totalQuestions) * 10000) / 100 : 0,
    }))
    .sort((a, b) => a.topic.localeCompare(b.topic));

  const assessmentsBreakdown: AnalyticsAssessmentRowDto[] = assessmentRows.map((a) => {
    const inv = invByAssessment.get(a.id) ?? { sent: 0, accepted: 0 };
    const att = attemptsByAssessment.get(a.id) ?? { started: 0, completed: 0 };
    const ev = evalByAssessment.get(a.id) ?? { count: 0, pctSum: 0, mockOnly: 0 };
    return {
      assessmentId: a.id,
      title: a.title,
      type: a.type,
      status: a.status,
      invitationsSent: inv.sent,
      invitationsAccepted: inv.accepted,
      attemptsStarted: att.started,
      attemptsCompleted: att.completed,
      completionRatePercent:
        att.started > 0 ? Math.round((att.completed / att.started) * 10000) / 100 : 0,
      evaluatedCount: ev.count,
      averageScorePercent:
        ev.count > 0 ? Math.round((ev.pctSum / ev.count) * 100) / 100 : null,
      mockOnlyCount: ev.mockOnly,
    };
  });

  const participationDenom = Math.max(invitationRows.length, attemptRows.length);
  const completionDenom = startedOrDone;

  return {
    generatedAt: new Date().toISOString(),
    dataAuthority: 'DATABASE_LIVE',
    overview: {
      totalAssessments: assessmentRows.length,
      publishedAssessments,
      draftAssessments,
      archivedAssessments,
      codingAssessments,
      mcqAssessments,
      totalInvitations: invitationRows.length,
      acceptedInvitations,
      revokedInvitations,
      pendingInvitations,
      totalAttempts: attemptRows.length,
      activeAttempts,
      completedAttempts,
      expiredAttempts,
      participationRatePercent:
        participationDenom > 0
          ? Math.round((startedOrDone / participationDenom) * 10000) / 100
          : 0,
      completionRatePercent:
        completionDenom > 0
          ? Math.round(((completedAttempts + expiredAttempts) / completionDenom) * 10000) / 100
          : 0,
    },
    scoreDistribution: buckets,
    codingSummary: {
      totalAssessments: codingAssessments,
      totalAttempts: codingAttempts,
      completedAttempts: codingCompleted,
      totalSubmissions,
      liveEvaluatedCount: codingLiveEvaluated,
      mockEvaluatedCount: codingMockEvaluated,
      awaitingEvaluationCount: Math.max(0, codingCompleted - codingLiveEvaluated),
      averageLiveScorePercent:
        codingLiveEvaluated > 0
          ? Math.round((codingLivePctSum / codingLiveEvaluated) * 100) / 100
          : null,
    },
    mcqSummary: {
      totalAssessments: mcqAssessments,
      totalAttempts: mcqAttempts,
      completedAttempts: mcqCompleted,
      deterministicEvaluatedCount: mcqEvaluated,
      averageScorePercent:
        mcqEvaluated > 0 ? Math.round((mcqPctSum / mcqEvaluated) * 100) / 100 : null,
      averageAccuracyPercent:
        mcqAccCount > 0 ? Math.round((mcqAccSum / mcqAccCount) * 100) / 100 : null,
    },
    topicPerformance,
    assessments: assessmentsBreakdown,
  };
}

/**
 * Queries strictly tenant-isolated live database records for an organization's analytics.
 */
export async function getOrganizationAnalytics(
  organizationId: string,
): Promise<OrganizationAnalyticsResponse> {
  try {
    const [assessmentRows, invitationRows, attemptRows, evaluationRows, subCounts] =
      await Promise.all([
        db
          .select({
            id: assessments.id,
            title: assessments.title,
            type: assessments.type,
            status: assessments.status,
          })
          .from(assessments)
          .where(eq(assessments.organizationId, organizationId))
          .orderBy(desc(assessments.updatedAt)),
        db
          .select({
            assessmentId: candidateInvitations.assessmentId,
            status: candidateInvitations.status,
          })
          .from(candidateInvitations)
          .where(eq(candidateInvitations.organizationId, organizationId)),
        db
          .select({
            id: assessmentAttempts.id,
            assessmentId: assessmentAttempts.assessmentId,
            status: assessmentAttempts.status,
          })
          .from(assessmentAttempts)
          .where(eq(assessmentAttempts.organizationId, organizationId)),
        db
          .select({
            assessmentId: attemptEvaluations.assessmentId,
            roundType: attemptEvaluations.roundType,
            authority: attemptEvaluations.authority,
            isMock: attemptEvaluations.isMock,
            scoreEarned: attemptEvaluations.scoreEarned,
            maxScore: attemptEvaluations.maxScore,
            accuracyPercent: attemptEvaluations.accuracyPercent,
            topicBreakdown: attemptEvaluations.topicBreakdown,
          })
          .from(attemptEvaluations)
          .where(eq(attemptEvaluations.organizationId, organizationId)),
        db
          .select({
            assessmentId: assessmentAttempts.assessmentId,
            subCount: count(),
          })
          .from(codingSubmissions)
          .innerJoin(assessmentAttempts, eq(codingSubmissions.attemptId, assessmentAttempts.id))
          .where(
            and(
              eq(assessmentAttempts.organizationId, organizationId),
            ),
          )
          .groupBy(assessmentAttempts.assessmentId),
      ]);

    const submissionCountByAssessment = new Map<string, number>();
    for (const s of subCounts) {
      submissionCountByAssessment.set(s.assessmentId, Number(s.subCount));
    }

    return buildOrganizationAnalytics({
      assessmentRows: assessmentRows.map((a) => ({
        id: a.id,
        title: a.title,
        type: a.type as AssessmentRoundType,
        status: a.status as AssessmentStatus,
      })),
      invitationRows: invitationRows.map((i) => ({
        assessmentId: i.assessmentId,
        status: i.status,
      })),
      attemptRows: attemptRows.map((att) => ({
        id: att.id,
        assessmentId: att.assessmentId,
        status: att.status,
      })),
      evaluationRows: evaluationRows.map((ev) => ({
        assessmentId: ev.assessmentId,
        roundType: ev.roundType as AssessmentRoundType,
        authority: ev.authority,
        isMock: ev.isMock,
        scoreEarned: ev.scoreEarned === null ? null : Number(ev.scoreEarned),
        maxScore: Number(ev.maxScore),
        accuracyPercent: ev.accuracyPercent === null ? null : Number(ev.accuracyPercent),
        topicBreakdown: (ev.topicBreakdown ?? []) as unknown as TopicPerformanceDto[],
      })),
      submissionCountByAssessment,
    });
  } catch (error) {
    console.error('Database organization analytics query failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
