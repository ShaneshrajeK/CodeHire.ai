import { and, desc, eq, lt } from 'drizzle-orm';
import { toPublicAssignedQuestion } from '../server/modules/assessments/projections.ts';
import {
  canStartAssessmentWindow,
  canSubmitAttempt,
  classifyCandidateDashboardItem,
  computeAttemptExpiry,
  remainingSecondsFromServer,
  resolveEffectiveAttemptStatus,
} from '../server/modules/attempts/lifecycle.ts';
import type {
  AssignedQuestionPublicDto,
  CandidateAssessmentItemDto,
  CandidateAttemptDetailResponse,
  CandidateDashboardResponse,
  RecruiterAttemptDto,
} from '../shared/types.ts';
import { AssessmentRoundType } from '../shared/types.ts';
import { db } from './index.ts';
import {
  assessmentAttempts,
  assessmentSnapshots,
  assessments,
  organizations,
  users,
} from './schema.ts';

/**
 * Lazily persists EXPIRED status for any IN_PROGRESS attempt whose server-enforced
 * expiry timestamp has passed. Eliminates background cron costs on zero-budget hosting.
 */
async function expireOverdueAttemptsForCandidate(candidateUserId: string, now: Date): Promise<void> {
  await db
    .update(assessmentAttempts)
    .set({ status: 'EXPIRED', updatedAt: now })
    .where(
      and(
        eq(assessmentAttempts.candidateUserId, candidateUserId),
        eq(assessmentAttempts.status, 'IN_PROGRESS'),
        lt(assessmentAttempts.expiresAt, now),
      ),
    );
}

async function expireOverdueAttemptsForAssessment(
  organizationId: string,
  assessmentId: string,
  now: Date,
): Promise<void> {
  await db
    .update(assessmentAttempts)
    .set({ status: 'EXPIRED', updatedAt: now })
    .where(
      and(
        eq(assessmentAttempts.organizationId, organizationId),
        eq(assessmentAttempts.assessmentId, assessmentId),
        eq(assessmentAttempts.status, 'IN_PROGRESS'),
        lt(assessmentAttempts.expiresAt, now),
      ),
    );
}

/**
 * Recruiter/evaluator view of all candidate attempts for an assessment within their org.
 * Zero confidential grading keys or hidden test cases are queried.
 */
export async function listAttemptsForAssessmentInOrg(
  organizationId: string,
  assessmentId: string,
): Promise<RecruiterAttemptDto[]> {
  try {
    const now = new Date();
    await expireOverdueAttemptsForAssessment(organizationId, assessmentId, now);

    const rows = await db
      .select({
        id: assessmentAttempts.id,
        assessmentId: assessmentAttempts.assessmentId,
        organizationId: assessmentAttempts.organizationId,
        candidateUserId: assessmentAttempts.candidateUserId,
        candidateEmail: users.email,
        candidateDisplayName: users.displayName,
        status: assessmentAttempts.status,
        startedAt: assessmentAttempts.startedAt,
        expiresAt: assessmentAttempts.expiresAt,
        submittedAt: assessmentAttempts.submittedAt,
        createdAt: assessmentAttempts.createdAt,
      })
      .from(assessmentAttempts)
      .innerJoin(users, eq(assessmentAttempts.candidateUserId, users.id))
      .where(
        and(
          eq(assessmentAttempts.organizationId, organizationId),
          eq(assessmentAttempts.assessmentId, assessmentId),
        ),
      )
      .orderBy(desc(assessmentAttempts.createdAt));

    return rows.map((row) => ({
      id: row.id,
      assessmentId: row.assessmentId,
      organizationId: row.organizationId,
      candidateUserId: row.candidateUserId,
      candidateEmail: row.candidateEmail,
      candidateDisplayName: row.candidateDisplayName,
      status: resolveEffectiveAttemptStatus({ status: row.status, expiresAt: row.expiresAt }, now),
      startedAt: row.startedAt ? row.startedAt.toISOString() : null,
      expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
      submittedAt: row.submittedAt ? row.submittedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error('Database list assessment attempts failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

/**
 * Returns the authenticated candidate's own assigned assessments and attempts,
 * classified server-side into upcoming, available, active, and completed buckets.
 * Strictly reads public snapshot metadata only (zero secrets).
 */
export async function getCandidateDashboard(candidateUserId: string): Promise<CandidateDashboardResponse> {
  try {
    const now = new Date();
    await expireOverdueAttemptsForCandidate(candidateUserId, now);

    const rows = await db
      .select({
        attemptId: assessmentAttempts.id,
        assessmentId: assessmentAttempts.assessmentId,
        organizationId: assessmentAttempts.organizationId,
        organizationName: organizations.name,
        attemptStatus: assessmentAttempts.status,
        startedAt: assessmentAttempts.startedAt,
        expiresAt: assessmentAttempts.expiresAt,
        submittedAt: assessmentAttempts.submittedAt,
        assessmentStatus: assessments.status,
        liveTitle: assessments.title,
        liveDescription: assessments.description,
        liveType: assessments.type,
        liveDurationMinutes: assessments.durationMinutes,
        liveTotalMarks: assessments.totalMarks,
        liveStartTime: assessments.startTime,
        liveEndTime: assessments.endTime,
        snapTitle: assessmentSnapshots.title,
        snapDescription: assessmentSnapshots.description,
        snapType: assessmentSnapshots.type,
        snapDurationMinutes: assessmentSnapshots.durationMinutes,
        snapTotalMarks: assessmentSnapshots.totalMarks,
        snapStartTime: assessmentSnapshots.startTime,
        snapEndTime: assessmentSnapshots.endTime,
        snapQuestionsPayload: assessmentSnapshots.questionsPayload,
      })
      .from(assessmentAttempts)
      .innerJoin(assessments, eq(assessmentAttempts.assessmentId, assessments.id))
      .innerJoin(organizations, eq(assessmentAttempts.organizationId, organizations.id))
      .leftJoin(assessmentSnapshots, eq(assessmentAttempts.snapshotId, assessmentSnapshots.id))
      .where(eq(assessmentAttempts.candidateUserId, candidateUserId))
      .orderBy(desc(assessmentAttempts.createdAt));

    const assigned: CandidateAssessmentItemDto[] = [];
    const upcoming: CandidateAssessmentItemDto[] = [];
    const available: CandidateAssessmentItemDto[] = [];
    const active: CandidateAssessmentItemDto[] = [];
    const completed: CandidateAssessmentItemDto[] = [];

    for (const row of rows) {
      const startTime = row.snapStartTime ?? row.liveStartTime;
      const endTime = row.snapEndTime ?? row.liveEndTime;
      const effectiveStatus = resolveEffectiveAttemptStatus(
        { status: row.attemptStatus, expiresAt: row.expiresAt },
        now,
      );
      const bucket = classifyCandidateDashboardItem({
        assessmentStatus: row.assessmentStatus,
        startTime,
        endTime,
        attemptStatus: effectiveStatus,
        expiresAt: row.expiresAt,
        now,
      });

      const windowCheck = canStartAssessmentWindow({
        assessmentStatus: row.assessmentStatus,
        startTime,
        endTime,
        now,
      });

      const canStart = effectiveStatus === 'NOT_STARTED' && windowCheck.allowed;
      const questionList = Array.isArray(row.snapQuestionsPayload)
        ? row.snapQuestionsPayload
        : [];

      const item: CandidateAssessmentItemDto = {
        attemptId: row.attemptId,
        assessmentId: row.assessmentId,
        organizationId: row.organizationId,
        organizationName: row.organizationName,
        title: row.snapTitle ?? row.liveTitle,
        description: row.snapDescription ?? row.liveDescription,
        type: (row.snapType ?? row.liveType) as AssessmentRoundType,
        durationMinutes: row.snapDurationMinutes ?? row.liveDurationMinutes,
        totalMarks: row.snapTotalMarks ?? row.liveTotalMarks,
        questionCount: questionList.length,
        assessmentStatus: row.assessmentStatus,
        scheduleStartTime: startTime ? startTime.toISOString() : null,
        scheduleEndTime: endTime ? endTime.toISOString() : null,
        attemptStatus: effectiveStatus,
        startedAt: row.startedAt ? row.startedAt.toISOString() : null,
        expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
        submittedAt: row.submittedAt ? row.submittedAt.toISOString() : null,
        remainingSeconds:
          effectiveStatus === 'IN_PROGRESS' ? remainingSecondsFromServer(row.expiresAt, now) : null,
        bucket,
        canStart,
        startBlockedReason:
          effectiveStatus === 'NOT_STARTED' && !windowCheck.allowed
            ? (windowCheck.reason ?? null)
            : null,
      };

      assigned.push(item);
      if (bucket === 'upcoming') upcoming.push(item);
      else if (bucket === 'available') available.push(item);
      else if (bucket === 'active') active.push(item);
      else completed.push(item);
    }

    return {
      serverTime: now.toISOString(),
      assigned,
      upcoming,
      available,
      active,
      completed,
    };
  } catch (error) {
    console.error('Database candidate dashboard failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

/**
 * Returns a single candidate-owned attempt plus its candidate-safe snapshot questions.
 * Double-strips confidential fields via toPublicAssignedQuestion().
 */
export async function getCandidateAttemptDetail(
  candidateUserId: string,
  attemptId: string,
): Promise<CandidateAttemptDetailResponse | null> {
  try {
    const now = new Date();
    const [row] = await db
      .select({
        id: assessmentAttempts.id,
        assessmentId: assessmentAttempts.assessmentId,
        organizationId: assessmentAttempts.organizationId,
        organizationName: organizations.name,
        candidateUserId: assessmentAttempts.candidateUserId,
        status: assessmentAttempts.status,
        startedAt: assessmentAttempts.startedAt,
        expiresAt: assessmentAttempts.expiresAt,
        submittedAt: assessmentAttempts.submittedAt,
        snapshotId: assessmentAttempts.snapshotId,
        liveTitle: assessments.title,
        liveDescription: assessments.description,
        liveInstructions: assessments.instructions,
        liveType: assessments.type,
        liveDurationMinutes: assessments.durationMinutes,
        liveTotalMarks: assessments.totalMarks,
        liveStartTime: assessments.startTime,
        liveEndTime: assessments.endTime,
        snapTitle: assessmentSnapshots.title,
        snapDescription: assessmentSnapshots.description,
        snapInstructions: assessmentSnapshots.instructions,
        snapType: assessmentSnapshots.type,
        snapDurationMinutes: assessmentSnapshots.durationMinutes,
        snapTotalMarks: assessmentSnapshots.totalMarks,
        snapStartTime: assessmentSnapshots.startTime,
        snapEndTime: assessmentSnapshots.endTime,
        snapQuestionsPayload: assessmentSnapshots.questionsPayload,
      })
      .from(assessmentAttempts)
      .innerJoin(assessments, eq(assessmentAttempts.assessmentId, assessments.id))
      .innerJoin(organizations, eq(assessmentAttempts.organizationId, organizations.id))
      .leftJoin(assessmentSnapshots, eq(assessmentAttempts.snapshotId, assessmentSnapshots.id))
      .where(
        and(
          eq(assessmentAttempts.id, attemptId),
          eq(assessmentAttempts.candidateUserId, candidateUserId),
        ),
      )
      .limit(1);

    if (!row) return null;

    let effectiveStatus = resolveEffectiveAttemptStatus(
      { status: row.status, expiresAt: row.expiresAt },
      now,
    );

    if (effectiveStatus === 'EXPIRED' && row.status === 'IN_PROGRESS') {
      await db
        .update(assessmentAttempts)
        .set({ status: 'EXPIRED', updatedAt: now })
        .where(
          and(
            eq(assessmentAttempts.id, row.id),
            eq(assessmentAttempts.status, 'IN_PROGRESS'),
          ),
        );
    }

    const startTime = row.snapStartTime ?? row.liveStartTime;
    const endTime = row.snapEndTime ?? row.liveEndTime;

    // Only reveal candidate-safe questions once the candidate has started (or finished) the attempt
    const rawQuestions =
      effectiveStatus !== 'NOT_STARTED' && Array.isArray(row.snapQuestionsPayload)
        ? (row.snapQuestionsPayload as unknown as AssignedQuestionPublicDto[])
        : [];
    const safeQuestions = rawQuestions.map((q) => toPublicAssignedQuestion(q));
    const totalSnapshotQuestions = Array.isArray(row.snapQuestionsPayload)
      ? row.snapQuestionsPayload.length
      : 0;

    return {
      serverTime: now.toISOString(),
      attempt: {
        id: row.id,
        assessmentId: row.assessmentId,
        organizationId: row.organizationId,
        organizationName: row.organizationName,
        status: effectiveStatus,
        startedAt: row.startedAt ? row.startedAt.toISOString() : null,
        expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
        submittedAt: row.submittedAt ? row.submittedAt.toISOString() : null,
        remainingSeconds:
          effectiveStatus === 'IN_PROGRESS' ? remainingSecondsFromServer(row.expiresAt, now) : null,
      },
      assessment: {
        id: row.assessmentId,
        title: row.snapTitle ?? row.liveTitle,
        description: row.snapDescription ?? row.liveDescription,
        instructions: row.snapInstructions ?? row.liveInstructions,
        type: (row.snapType ?? row.liveType) as AssessmentRoundType,
        durationMinutes: row.snapDurationMinutes ?? row.liveDurationMinutes,
        totalMarks: row.snapTotalMarks ?? row.liveTotalMarks,
        scheduleStartTime: startTime ? startTime.toISOString() : null,
        scheduleEndTime: endTime ? endTime.toISOString() : null,
        questionCount: totalSnapshotQuestions,
      },
      questions: safeQuestions,
    };
  } catch (error) {
    console.error('Database get candidate attempt failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export type StartAttemptOutcome =
  | {
      status: 'OK';
      attemptId: string;
      assessmentId: string;
      organizationId: string;
      startedAt: string;
      expiresAt: string;
      serverTime: string;
    }
  | { status: 'NOT_FOUND' }
  | { status: 'ALREADY_ACTIVE' | 'ALREADY_COMPLETED' | 'ASSESSMENT_NOT_PUBLISHED' | 'SCHEDULE_NOT_STARTED' | 'SCHEDULE_ENDED'; message: string };

/**
 * Starts a candidate's NOT_STARTED attempt atomically using the server clock.
 * Prevents duplicate active attempts and starting outside the schedule window.
 */
export async function startCandidateAttempt(
  candidateUserId: string,
  attemptId: string,
): Promise<StartAttemptOutcome> {
  const now = new Date();

  try {
    return await db.transaction(async (tx) => {
      const [attempt] = await tx
        .select()
        .from(assessmentAttempts)
        .where(
          and(
            eq(assessmentAttempts.id, attemptId),
            eq(assessmentAttempts.candidateUserId, candidateUserId),
          ),
        )
        .for('update')
        .limit(1);

      if (!attempt) return { status: 'NOT_FOUND' };

      const effectiveStatus = resolveEffectiveAttemptStatus(
        { status: attempt.status, expiresAt: attempt.expiresAt },
        now,
      );

      if (effectiveStatus === 'IN_PROGRESS') {
        return {
          status: 'ALREADY_ACTIVE',
          message: 'This attempt is already in progress.',
        };
      }
      if (effectiveStatus === 'SUBMITTED' || effectiveStatus === 'EXPIRED') {
        if (effectiveStatus === 'EXPIRED' && attempt.status === 'IN_PROGRESS') {
          await tx
            .update(assessmentAttempts)
            .set({ status: 'EXPIRED', updatedAt: now })
            .where(eq(assessmentAttempts.id, attempt.id));
        }
        return {
          status: 'ALREADY_COMPLETED',
          message: 'This attempt has already ended and cannot be restarted.',
        };
      }

      const [assessment] = await tx
        .select()
        .from(assessments)
        .where(eq(assessments.id, attempt.assessmentId))
        .limit(1);

      if (!assessment) return { status: 'NOT_FOUND' };

      const [snapshot] = attempt.snapshotId
        ? await tx
            .select()
            .from(assessmentSnapshots)
            .where(eq(assessmentSnapshots.id, attempt.snapshotId))
            .limit(1)
        : [];

      const startTime = snapshot?.startTime ?? assessment.startTime;
      const endTime = snapshot?.endTime ?? assessment.endTime;
      const durationMinutes = snapshot?.durationMinutes ?? assessment.durationMinutes;

      const windowCheck = canStartAssessmentWindow({
        assessmentStatus: assessment.status,
        startTime,
        endTime,
        now,
      });

      if (!windowCheck.allowed) {
        return {
          status: windowCheck.code ?? 'SCHEDULE_ENDED',
          message: windowCheck.reason ?? 'Assessment cannot be started now.',
        };
      }

      const expiresAt = computeAttemptExpiry(now, durationMinutes, endTime);

      const [updated] = await tx
        .update(assessmentAttempts)
        .set({
          status: 'IN_PROGRESS',
          startedAt: now,
          expiresAt,
          snapshotId: attempt.snapshotId ?? assessment.publishedSnapshotId,
          updatedAt: now,
        })
        .where(
          and(
            eq(assessmentAttempts.id, attempt.id),
            eq(assessmentAttempts.status, 'NOT_STARTED'),
          ),
        )
        .returning();

      if (!updated) {
        return {
          status: 'ALREADY_ACTIVE',
          message: 'This attempt could not be started because its state changed.',
        };
      }

      return {
        status: 'OK',
        attemptId: updated.id,
        assessmentId: updated.assessmentId,
        organizationId: updated.organizationId,
        startedAt: now.toISOString(),
        expiresAt: expiresAt.toISOString(),
        serverTime: now.toISOString(),
      };
    });
  } catch (error) {
    console.error('Database start attempt failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export type SubmitAttemptOutcome =
  | {
      status: 'OK';
      attemptId: string;
      assessmentId: string;
      organizationId: string;
      submittedAt: string;
      serverTime: string;
    }
  | { status: 'NOT_FOUND' }
  | {
      status: 'ATTEMPT_NOT_STARTED' | 'ALREADY_SUBMITTED' | 'ATTEMPT_EXPIRED';
      message: string;
    };

/**
 * Submits an IN_PROGRESS attempt atomically strictly against the server clock.
 * Rejects submissions after expiresAt and transitions overdue attempts to EXPIRED.
 */
export async function submitCandidateAttempt(
  candidateUserId: string,
  attemptId: string,
): Promise<SubmitAttemptOutcome> {
  const now = new Date();

  try {
    return await db.transaction(async (tx) => {
      const [attempt] = await tx
        .select()
        .from(assessmentAttempts)
        .where(
          and(
            eq(assessmentAttempts.id, attemptId),
            eq(assessmentAttempts.candidateUserId, candidateUserId),
          ),
        )
        .for('update')
        .limit(1);

      if (!attempt) return { status: 'NOT_FOUND' };

      const check = canSubmitAttempt(
        { status: attempt.status, expiresAt: attempt.expiresAt },
        now,
      );

      if (!check.allowed) {
        if (check.shouldMarkExpired) {
          await tx
            .update(assessmentAttempts)
            .set({ status: 'EXPIRED', updatedAt: now })
            .where(eq(assessmentAttempts.id, attempt.id));
        }
        return {
          status: check.code ?? 'ATTEMPT_EXPIRED',
          message: check.reason ?? 'Attempt cannot be submitted.',
        };
      }

      const [updated] = await tx
        .update(assessmentAttempts)
        .set({
          status: 'SUBMITTED',
          submittedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(assessmentAttempts.id, attempt.id),
            eq(assessmentAttempts.status, 'IN_PROGRESS'),
          ),
        )
        .returning();

      if (!updated) {
        return {
          status: 'ALREADY_SUBMITTED',
          message: 'This attempt was already finalized.',
        };
      }

      return {
        status: 'OK',
        attemptId: updated.id,
        assessmentId: updated.assessmentId,
        organizationId: updated.organizationId,
        submittedAt: now.toISOString(),
        serverTime: now.toISOString(),
      };
    });
  } catch (error) {
    console.error('Database submit attempt failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
