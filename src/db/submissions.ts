import { and, desc, eq, max } from 'drizzle-orm';
import { getCandidateAttemptDetail } from './attempts.ts';
import { resolveEffectiveAttemptStatus } from '../server/modules/attempts/lifecycle.ts';
import type {
  CandidateWorkspaceResponse,
  CodingDraftDto,
  CodingSubmissionDto,
  EvaluationStatus,
  McqAnswerDto,
} from '../shared/types.ts';
import { db } from './index.ts';
import {
  assessmentAttempts,
  assessmentSnapshots,
  codingDrafts,
  codingSubmissions,
  mcqAnswers,
  type CodingDraftRecord,
  type CodingSubmissionRecord,
  type McqAnswerRecord,
} from './schema.ts';

function toDraftDto(row: CodingDraftRecord): CodingDraftDto {
  return {
    id: row.id,
    attemptId: row.attemptId,
    questionId: row.questionId,
    language: row.language,
    code: row.code,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toSubmissionDto(row: CodingSubmissionRecord): CodingSubmissionDto {
  return {
    id: row.id,
    attemptId: row.attemptId,
    candidateUserId: row.candidateUserId,
    questionId: row.questionId,
    language: row.language,
    code: row.code,
    version: row.version,
    evaluationStatus: row.evaluationStatus as EvaluationStatus,
    submittedAt: row.submittedAt.toISOString(),
  };
}

function toMcqAnswerDto(row: McqAnswerRecord): McqAnswerDto {
  return {
    id: row.id,
    attemptId: row.attemptId,
    candidateUserId: row.candidateUserId,
    questionId: row.questionId,
    selectedOptionIndex: row.selectedOptionIndex,
    markedForReview: row.markedForReview,
    answeredAt: row.answeredAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

interface SnapshotQuestionRef {
  questionId?: string;
  type?: string;
  codingDetails?: {
    supportedLanguages?: string[];
  };
}

function findSnapshotQuestion(
  payload: unknown,
  questionId: string,
): SnapshotQuestionRef | null {
  if (!Array.isArray(payload)) return null;
  for (const raw of payload) {
    if (raw && typeof raw === 'object' && (raw as SnapshotQuestionRef).questionId === questionId) {
      return raw as SnapshotQuestionRef;
    }
  }
  return null;
}

/**
 * Loads the candidate's full workspace state for an owned attempt:
 * - Candidate-safe snapshot questions (zero answers / hidden tests)
 * - Saved coding drafts (ordered newest updatedAt first)
 * - Versioned coding submission history (labeled AWAITING_EVALUATION)
 * - Saved MCQ answers & mark-for-review flags (zero correct-answer metadata)
 */
export async function getCandidateWorkspace(
  candidateUserId: string,
  attemptId: string,
): Promise<CandidateWorkspaceResponse | null> {
  try {
    const detail = await getCandidateAttemptDetail(candidateUserId, attemptId);
    if (!detail) return null;

    const [draftRows, submissionRows, answerRows] = await Promise.all([
      db
        .select()
        .from(codingDrafts)
        .where(
          and(
            eq(codingDrafts.attemptId, attemptId),
            eq(codingDrafts.candidateUserId, candidateUserId),
          ),
        )
        .orderBy(desc(codingDrafts.updatedAt)),
      db
        .select()
        .from(codingSubmissions)
        .where(
          and(
            eq(codingSubmissions.attemptId, attemptId),
            eq(codingSubmissions.candidateUserId, candidateUserId),
          ),
        )
        .orderBy(desc(codingSubmissions.version), desc(codingSubmissions.submittedAt)),
      db
        .select()
        .from(mcqAnswers)
        .where(
          and(
            eq(mcqAnswers.attemptId, attemptId),
            eq(mcqAnswers.candidateUserId, candidateUserId),
          ),
        ),
    ]);

    return {
      ...detail,
      executionConfigured: false,
      codingDrafts: draftRows.map(toDraftDto),
      codingSubmissions: submissionRows.map(toSubmissionDto),
      mcqAnswers: answerRows.map(toMcqAnswerDto),
    };
  } catch (error) {
    console.error('Database get candidate workspace failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export type WorkspaceWriteError =
  | { status: 'NOT_FOUND' }
  | { status: 'ATTEMPT_NOT_ACTIVE'; message: string }
  | { status: 'ATTEMPT_EXPIRED'; message: string }
  | { status: 'INVALID_QUESTION'; message: string }
  | { status: 'LANGUAGE_NOT_ALLOWED'; message: string };

/**
 * Upserts an autosaved coding draft inside an attempt ownership + server-expiry guard.
 */
export async function upsertCodingDraft(params: {
  candidateUserId: string;
  attemptId: string;
  questionId: string;
  language: string;
  code: string;
}): Promise<{ status: 'OK'; draft: CodingDraftDto; serverTime: string } | WorkspaceWriteError> {
  const now = new Date();

  try {
    return await db.transaction(async (tx) => {
      const [attempt] = await tx
        .select()
        .from(assessmentAttempts)
        .where(
          and(
            eq(assessmentAttempts.id, params.attemptId),
            eq(assessmentAttempts.candidateUserId, params.candidateUserId),
          ),
        )
        .for('update')
        .limit(1);

      if (!attempt) return { status: 'NOT_FOUND' };

      const effective = resolveEffectiveAttemptStatus(
        { status: attempt.status, expiresAt: attempt.expiresAt },
        now,
      );

      if (effective === 'EXPIRED') {
        if (attempt.status === 'IN_PROGRESS') {
          await tx
            .update(assessmentAttempts)
            .set({ status: 'EXPIRED', updatedAt: now })
            .where(eq(assessmentAttempts.id, attempt.id));
        }
        return {
          status: 'ATTEMPT_EXPIRED',
          message: 'Attempt time has expired. Drafts can no longer be saved.',
        };
      }

      if (effective !== 'IN_PROGRESS') {
        return {
          status: 'ATTEMPT_NOT_ACTIVE',
          message: 'Drafts can only be saved while an attempt is in progress.',
        };
      }

      const [snapshot] = attempt.snapshotId
        ? await tx
            .select({ questionsPayload: assessmentSnapshots.questionsPayload })
            .from(assessmentSnapshots)
            .where(eq(assessmentSnapshots.id, attempt.snapshotId))
            .limit(1)
        : [];

      const qRef = findSnapshotQuestion(snapshot?.questionsPayload, params.questionId);
      if (!qRef || qRef.type !== 'AI_CODING') {
        return {
          status: 'INVALID_QUESTION',
          message: 'This coding question does not belong to your assessment attempt.',
        };
      }

      const allowedLanguages = qRef.codingDetails?.supportedLanguages ?? [];
      if (allowedLanguages.length > 0 && !allowedLanguages.includes(params.language)) {
        return {
          status: 'LANGUAGE_NOT_ALLOWED',
          message: `Language '${params.language}' is not enabled for this question.`,
        };
      }

      const [saved] = await tx
        .insert(codingDrafts)
        .values({
          attemptId: params.attemptId,
          candidateUserId: params.candidateUserId,
          questionId: params.questionId,
          language: params.language,
          code: params.code,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [codingDrafts.attemptId, codingDrafts.questionId, codingDrafts.language],
          set: {
            code: params.code,
            updatedAt: now,
          },
        })
        .returning();

      return {
        status: 'OK',
        draft: toDraftDto(saved),
        serverTime: now.toISOString(),
      };
    });
  } catch (error) {
    console.error('Database upsert coding draft failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

/**
 * Records an immutable, versioned coding submission inside a locked transaction.
 * Always assigns evaluationStatus = 'AWAITING_EVALUATION' server-side (no fake test results).
 */
export async function createCodingSubmission(params: {
  candidateUserId: string;
  attemptId: string;
  questionId: string;
  language: string;
  code: string;
}): Promise<
  | { status: 'OK'; submission: CodingSubmissionDto; draft: CodingDraftDto; serverTime: string }
  | WorkspaceWriteError
> {
  const now = new Date();

  try {
    return await db.transaction(async (tx) => {
      const [attempt] = await tx
        .select()
        .from(assessmentAttempts)
        .where(
          and(
            eq(assessmentAttempts.id, params.attemptId),
            eq(assessmentAttempts.candidateUserId, params.candidateUserId),
          ),
        )
        .for('update')
        .limit(1);

      if (!attempt) return { status: 'NOT_FOUND' };

      const effective = resolveEffectiveAttemptStatus(
        { status: attempt.status, expiresAt: attempt.expiresAt },
        now,
      );

      if (effective === 'EXPIRED') {
        if (attempt.status === 'IN_PROGRESS') {
          await tx
            .update(assessmentAttempts)
            .set({ status: 'EXPIRED', updatedAt: now })
            .where(eq(assessmentAttempts.id, attempt.id));
        }
        return {
          status: 'ATTEMPT_EXPIRED',
          message: 'Attempt time has expired. Submissions are no longer accepted.',
        };
      }

      if (effective !== 'IN_PROGRESS') {
        return {
          status: 'ATTEMPT_NOT_ACTIVE',
          message: 'Code can only be submitted while an attempt is in progress.',
        };
      }

      const [snapshot] = attempt.snapshotId
        ? await tx
            .select({ questionsPayload: assessmentSnapshots.questionsPayload })
            .from(assessmentSnapshots)
            .where(eq(assessmentSnapshots.id, attempt.snapshotId))
            .limit(1)
        : [];

      const qRef = findSnapshotQuestion(snapshot?.questionsPayload, params.questionId);
      if (!qRef || qRef.type !== 'AI_CODING') {
        return {
          status: 'INVALID_QUESTION',
          message: 'This coding question does not belong to your assessment attempt.',
        };
      }

      const allowedLanguages = qRef.codingDetails?.supportedLanguages ?? [];
      if (allowedLanguages.length > 0 && !allowedLanguages.includes(params.language)) {
        return {
          status: 'LANGUAGE_NOT_ALLOWED',
          message: `Language '${params.language}' is not enabled for this question.`,
        };
      }

      // Compute next immutable version atomically under the attempt row lock
      const [maxRow] = await tx
        .select({ maxVersion: max(codingSubmissions.version) })
        .from(codingSubmissions)
        .where(
          and(
            eq(codingSubmissions.attemptId, params.attemptId),
            eq(codingSubmissions.questionId, params.questionId),
          ),
        );
      const nextVersion = Number(maxRow?.maxVersion ?? 0) + 1;

      const [created] = await tx
        .insert(codingSubmissions)
        .values({
          attemptId: params.attemptId,
          candidateUserId: params.candidateUserId,
          questionId: params.questionId,
          language: params.language,
          code: params.code,
          version: nextVersion,
          evaluationStatus: 'AWAITING_EVALUATION',
          submittedAt: now,
        })
        .returning();

      // Keep draft synchronized with the submitted snapshot
      const [draft] = await tx
        .insert(codingDrafts)
        .values({
          attemptId: params.attemptId,
          candidateUserId: params.candidateUserId,
          questionId: params.questionId,
          language: params.language,
          code: params.code,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [codingDrafts.attemptId, codingDrafts.questionId, codingDrafts.language],
          set: {
            code: params.code,
            updatedAt: now,
          },
        })
        .returning();

      return {
        status: 'OK',
        submission: toSubmissionDto(created),
        draft: toDraftDto(draft),
        serverTime: now.toISOString(),
      };
    });
  } catch (error) {
    console.error('Database create coding submission failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

/**
 * Upserts a candidate's MCQ choice and mark-for-review flag.
 * Strictly enforces attempt ownership, IN_PROGRESS state, server expiry, and snapshot membership.
 */
export async function upsertMcqAnswer(params: {
  candidateUserId: string;
  attemptId: string;
  questionId: string;
  selectedOptionIndex: number | null;
  markedForReview: boolean;
}): Promise<{ status: 'OK'; answer: McqAnswerDto; serverTime: string } | WorkspaceWriteError> {
  const now = new Date();

  try {
    return await db.transaction(async (tx) => {
      const [attempt] = await tx
        .select()
        .from(assessmentAttempts)
        .where(
          and(
            eq(assessmentAttempts.id, params.attemptId),
            eq(assessmentAttempts.candidateUserId, params.candidateUserId),
          ),
        )
        .for('update')
        .limit(1);

      if (!attempt) return { status: 'NOT_FOUND' };

      const effective = resolveEffectiveAttemptStatus(
        { status: attempt.status, expiresAt: attempt.expiresAt },
        now,
      );

      if (effective === 'EXPIRED') {
        if (attempt.status === 'IN_PROGRESS') {
          await tx
            .update(assessmentAttempts)
            .set({ status: 'EXPIRED', updatedAt: now })
            .where(eq(assessmentAttempts.id, attempt.id));
        }
        return {
          status: 'ATTEMPT_EXPIRED',
          message: 'Attempt time has expired. Answers can no longer be changed.',
        };
      }

      if (effective !== 'IN_PROGRESS') {
        return {
          status: 'ATTEMPT_NOT_ACTIVE',
          message: 'Answers can only be saved while an attempt is in progress.',
        };
      }

      const [snapshot] = attempt.snapshotId
        ? await tx
            .select({ questionsPayload: assessmentSnapshots.questionsPayload })
            .from(assessmentSnapshots)
            .where(eq(assessmentSnapshots.id, attempt.snapshotId))
            .limit(1)
        : [];

      const qRef = findSnapshotQuestion(snapshot?.questionsPayload, params.questionId);
      if (!qRef || qRef.type !== 'MCQ') {
        return {
          status: 'INVALID_QUESTION',
          message: 'This MCQ question does not belong to your assessment attempt.',
        };
      }

      const [saved] = await tx
        .insert(mcqAnswers)
        .values({
          attemptId: params.attemptId,
          candidateUserId: params.candidateUserId,
          questionId: params.questionId,
          selectedOptionIndex: params.selectedOptionIndex,
          markedForReview: params.markedForReview,
          answeredAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [mcqAnswers.attemptId, mcqAnswers.questionId],
          set: {
            selectedOptionIndex: params.selectedOptionIndex,
            markedForReview: params.markedForReview,
            answeredAt: now,
            updatedAt: now,
          },
        })
        .returning();

      return {
        status: 'OK',
        answer: toMcqAnswerDto(saved),
        serverTime: now.toISOString(),
      };
    });
  } catch (error) {
    console.error('Database upsert MCQ answer failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
