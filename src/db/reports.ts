import { and, desc, eq } from 'drizzle-orm';
import type {
  AIAnalysisBasis,
  AIModelWeightType,
  AssessmentRoundType,
  AttemptStatus,
  CandidateFullReportResponse,
} from '../shared/types.ts';
import { getCandidateAttemptEvaluation } from './evaluations.ts';
import { db } from './index.ts';
import {
  aiCodeAnalyses,
  aiReports,
  assessmentAttempts,
  assessments,
  organizations,
} from './schema.ts';

/**
 * Loads a candidate-safe comprehensive report strictly owned by candidateUserId.
 *
 * Security invariants:
 * - Enforces candidateUserId ownership at every query.
 * - Reuses getCandidateAttemptEvaluation() so MCQ answer keys, explanations,
 *   and hidden coding test-case inputs/expected outputs are NEVER exposed.
 * - Includes CANDIDATE_FEEDBACK AI report ONLY — RECRUITER_REPORT is strictly excluded.
 */
export async function getCandidateFullReport(
  candidateUserId: string,
  attemptId: string,
): Promise<{ status: 'OK'; report: CandidateFullReportResponse } | { status: 'NOT_FOUND' }> {
  const [row] = await db
    .select({
      attempt: assessmentAttempts,
      assessmentTitle: assessments.title,
      assessmentType: assessments.type,
      organizationName: organizations.name,
    })
    .from(assessmentAttempts)
    .innerJoin(assessments, eq(assessmentAttempts.assessmentId, assessments.id))
    .innerJoin(organizations, eq(assessmentAttempts.organizationId, organizations.id))
    .where(
      and(
        eq(assessmentAttempts.id, attemptId),
        eq(assessmentAttempts.candidateUserId, candidateUserId),
      ),
    )
    .limit(1);

  if (!row) return { status: 'NOT_FOUND' };

  const evalResult = await getCandidateAttemptEvaluation(candidateUserId, attemptId);
  const evaluation = evalResult.status === 'OK' ? evalResult.evaluation : null;

  const analysisRows = await db
    .select()
    .from(aiCodeAnalyses)
    .where(
      and(
        eq(aiCodeAnalyses.attemptId, attemptId),
        eq(aiCodeAnalyses.organizationId, row.attempt.organizationId),
      ),
    )
    .orderBy(desc(aiCodeAnalyses.createdAt))
    .limit(5);

  const [feedbackRow] = await db
    .select()
    .from(aiReports)
    .where(
      and(
        eq(aiReports.attemptId, attemptId),
        eq(aiReports.organizationId, row.attempt.organizationId),
        eq(aiReports.reportType, 'CANDIDATE_FEEDBACK'),
      ),
    )
    .orderBy(desc(aiReports.createdAt))
    .limit(1);

  return {
    status: 'OK',
    report: {
      attemptId: row.attempt.id,
      assessmentTitle: row.assessmentTitle,
      organizationName: row.organizationName,
      roundType: row.assessmentType as AssessmentRoundType,
      attemptStatus: row.attempt.status as AttemptStatus,
      submittedAt: row.attempt.submittedAt ? row.attempt.submittedAt.toISOString() : null,
      evaluation,
      codeAnalyses: analysisRows.map((a) => {
        const ca = a.codeAnalysis as Record<string, unknown>;
        const cx = a.complexityAnalysis as Record<string, unknown>;
        return {
          id: a.id,
          analysisBasis: a.analysisBasis as AIAnalysisBasis,
          provider: a.provider,
          modelId: a.modelId,
          modelType: a.modelType as AIModelWeightType,
          summary: String(ca.summary ?? ''),
          readability: String(ca.readability ?? ''),
          maintainability: String(ca.maintainability ?? ''),
          modularityAndNaming: String(ca.modularityAndNaming ?? ''),
          errorHandling: String(ca.errorHandling ?? ''),
          algorithmicApproach: String(ca.algorithmicApproach ?? ''),
          potentialEdgeCases: Array.isArray(ca.potentialEdgeCases)
            ? ca.potentialEdgeCases.map(String)
            : [],
          possibleInefficiencies: Array.isArray(ca.possibleInefficiencies)
            ? ca.possibleInefficiencies.map(String)
            : [],
          evidenceNote: String(ca.evidenceNote ?? ''),
          estimatedTimeComplexity: String(cx.estimatedTimeComplexity ?? 'Unavailable'),
          estimatedSpaceComplexity: String(cx.estimatedSpaceComplexity ?? 'Unavailable'),
          complexityExplanation: String(cx.explanation ?? ''),
          optimizationSuggestions: Array.isArray(cx.optimizationSuggestions)
            ? cx.optimizationSuggestions.map(String)
            : [],
          confidence:
            cx.confidence === 'HIGH' || cx.confidence === 'LOW' ? cx.confidence : 'MEDIUM',
          uncertaintyNotes: String(cx.uncertaintyNotes ?? ''),
          createdAt: a.createdAt.toISOString(),
        };
      }),
      aiFeedback: feedbackRow
        ? (() => {
            const n = feedbackRow.aiNarrative as Record<string, unknown>;
            return {
              id: feedbackRow.id,
              provider: feedbackRow.provider,
              modelId: feedbackRow.modelId,
              modelType: feedbackRow.modelType as AIModelWeightType,
              summary: String(n.summary ?? ''),
              strengths: Array.isArray(n.strengths) ? n.strengths.map(String) : [],
              areasToPractice: Array.isArray(n.areasToPractice)
                ? n.areasToPractice.map(String)
                : [],
              recommendedNextSteps: Array.isArray(n.recommendedNextSteps)
                ? n.recommendedNextSteps.map(String)
                : [],
              evidenceDisclaimer: String(n.evidenceDisclaimer ?? ''),
              createdAt: feedbackRow.createdAt.toISOString(),
            };
          })()
        : null,
    },
  };
}
