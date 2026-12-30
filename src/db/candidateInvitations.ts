import { and, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  generateInvitationToken,
  hashInvitationToken,
  verifyTokenHashMatch,
} from '../server/modules/authorization/permissions.ts';
import { evaluateCandidateInvitationAcceptance } from '../server/modules/attempts/lifecycle.ts';
import type {
  BulkCandidateInvitationItemResult,
  CandidateInvitationDto,
  CreatedCandidateInvitationResult,
} from '../shared/types.ts';
import { db } from './index.ts';
import {
  assessmentAttempts,
  assessments,
  candidateInvitations,
  organizationMemberships,
  users,
  type CandidateInvitationRecord,
} from './schema.ts';

const singleEmailCheck = z.string().trim().toLowerCase().email().max(255);

function toDto(row: CandidateInvitationRecord, nowMs = Date.now()): CandidateInvitationDto {
  const effectiveStatus =
    row.status === 'pending' && row.expiresAt.getTime() <= nowMs ? 'expired' : row.status;

  return {
    id: row.id,
    organizationId: row.organizationId,
    assessmentId: row.assessmentId,
    candidateEmail: row.candidateEmail,
    status: effectiveStatus,
    invitedByUserId: row.invitedByUserId,
    acceptedByUserId: row.acceptedByUserId,
    expiresAt: row.expiresAt.toISOString(),
    acceptedAt: row.acceptedAt ? row.acceptedAt.toISOString() : null,
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Marks any pending candidate invitations past their expiry timestamp as expired
 * so the partial unique index frees the slot for a fresh invitation if needed.
 */
async function expireStaleInvitations(organizationId: string, assessmentId: string): Promise<void> {
  const now = new Date();
  await db
    .update(candidateInvitations)
    .set({ status: 'expired', updatedAt: now })
    .where(
      and(
        eq(candidateInvitations.organizationId, organizationId),
        eq(candidateInvitations.assessmentId, assessmentId),
        eq(candidateInvitations.status, 'pending'),
        lt(candidateInvitations.expiresAt, now),
      ),
    );
}

/**
 * Lists candidate invitations for an assessment. Never exposes token hashes.
 */
export async function listCandidateInvitationsInOrg(
  organizationId: string,
  assessmentId: string,
): Promise<CandidateInvitationDto[]> {
  try {
    await expireStaleInvitations(organizationId, assessmentId);
    const rows = await db
      .select()
      .from(candidateInvitations)
      .where(
        and(
          eq(candidateInvitations.organizationId, organizationId),
          eq(candidateInvitations.assessmentId, assessmentId),
        ),
      )
      .orderBy(desc(candidateInvitations.createdAt));

    const nowMs = Date.now();
    return rows.map((row) => toDto(row, nowMs));
  } catch (error) {
    console.error('Database list candidate invitations failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getCandidateInvitationByIdInOrg(
  organizationId: string,
  assessmentId: string,
  invitationId: string,
): Promise<CandidateInvitationRecord | null> {
  try {
    const [row] = await db
      .select()
      .from(candidateInvitations)
      .where(
        and(
          eq(candidateInvitations.id, invitationId),
          eq(candidateInvitations.organizationId, organizationId),
          eq(candidateInvitations.assessmentId, assessmentId),
        ),
      )
      .limit(1);
    return row ?? null;
  } catch (error) {
    console.error('Database get candidate invitation failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export type CreateCandidateInviteOutcome =
  | { status: 'OK'; result: CreatedCandidateInvitationResult }
  | { status: 'ASSESSMENT_NOT_FOUND' }
  | { status: 'ASSESSMENT_NOT_PUBLISHED' }
  | { status: 'DUPLICATE_ACTIVE_INVITATION' }
  | { status: 'ALREADY_ASSIGNED' };

/**
 * Issues a single candidate invitation bound to a normalized email address.
 * Stores only SHA-256 tokenHash; returns the raw token once for manual sharing.
 */
export async function createSingleCandidateInvitation(params: {
  organizationId: string;
  assessmentId: string;
  email: string;
  invitedByUserId: string;
  expiresInDays: number;
}): Promise<CreateCandidateInviteOutcome> {
  const normalizedEmail = params.email.trim().toLowerCase();

  try {
    const [assessment] = await db
      .select({
        id: assessments.id,
        status: assessments.status,
      })
      .from(assessments)
      .where(
        and(
          eq(assessments.id, params.assessmentId),
          eq(assessments.organizationId, params.organizationId),
        ),
      )
      .limit(1);

    if (!assessment) return { status: 'ASSESSMENT_NOT_FOUND' };
    if (assessment.status !== 'PUBLISHED') return { status: 'ASSESSMENT_NOT_PUBLISHED' };

    await expireStaleInvitations(params.organizationId, params.assessmentId);

    // Check if a user with this email already has an attempt record for this assessment
    const existingAttemptRows = await db
      .select({ id: assessmentAttempts.id })
      .from(assessmentAttempts)
      .innerJoin(users, eq(assessmentAttempts.candidateUserId, users.id))
      .where(
        and(
          eq(assessmentAttempts.assessmentId, params.assessmentId),
          sql`lower(${users.email}) = ${normalizedEmail}`,
        ),
      )
      .limit(1);

    if (existingAttemptRows.length > 0) {
      return { status: 'ALREADY_ASSIGNED' };
    }

    const { rawToken, tokenHash } = generateInvitationToken();
    const expiresAt = new Date(Date.now() + params.expiresInDays * 24 * 60 * 60 * 1000);

    try {
      const [created] = await db
        .insert(candidateInvitations)
        .values({
          organizationId: params.organizationId,
          assessmentId: params.assessmentId,
          candidateEmail: normalizedEmail,
          tokenHash,
          status: 'pending',
          invitedByUserId: params.invitedByUserId,
          expiresAt,
        })
        .returning();

      return {
        status: 'OK',
        result: {
          invitation: toDto(created),
          token: rawToken,
          acceptPath: `/?candidateInvite=${encodeURIComponent(rawToken)}`,
        },
      };
    } catch (insertErr: unknown) {
      const code =
        (insertErr as { code?: string; cause?: { code?: string } })?.code ??
        (insertErr as { code?: string; cause?: { code?: string } })?.cause?.code;
      if (code === '23505') {
        return { status: 'DUPLICATE_ACTIVE_INVITATION' };
      }
      throw insertErr;
    }
  } catch (error) {
    console.error('Database create candidate invitation failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

/**
 * Creates candidate invitations in bulk, deduplicating input emails and skipping
 * duplicates or already-assigned candidates without aborting the batch.
 */
export async function createBulkCandidateInvitations(params: {
  organizationId: string;
  assessmentId: string;
  emails: string[];
  invitedByUserId: string;
  expiresInDays: number;
}): Promise<
  | { status: 'ASSESSMENT_NOT_FOUND' }
  | { status: 'ASSESSMENT_NOT_PUBLISHED' }
  | { status: 'OK'; results: BulkCandidateInvitationItemResult[]; createdCount: number; skippedCount: number }
> {
  try {
    const [assessment] = await db
      .select({ id: assessments.id, status: assessments.status })
      .from(assessments)
      .where(
        and(
          eq(assessments.id, params.assessmentId),
          eq(assessments.organizationId, params.organizationId),
        ),
      )
      .limit(1);

    if (!assessment) return { status: 'ASSESSMENT_NOT_FOUND' };
    if (assessment.status !== 'PUBLISHED') return { status: 'ASSESSMENT_NOT_PUBLISHED' };

    await expireStaleInvitations(params.organizationId, params.assessmentId);

    const seenInBatch = new Set<string>();
    const validEmails: string[] = [];
    const results: BulkCandidateInvitationItemResult[] = [];
    let createdCount = 0;
    let skippedCount = 0;

    for (const raw of params.emails) {
      const normalized = raw.trim().toLowerCase();
      if (!normalized) continue;
      if (!singleEmailCheck.safeParse(normalized).success) {
        results.push({
          email: normalized,
          outcome: 'invalid_email',
          reason: 'Email format is invalid.',
        });
        skippedCount += 1;
        continue;
      }
      if (seenInBatch.has(normalized)) {
        results.push({
          email: normalized,
          outcome: 'skipped_duplicate',
          reason: 'Duplicate entry inside this batch.',
        });
        skippedCount += 1;
        continue;
      }
      seenInBatch.add(normalized);
      validEmails.push(normalized);
    }

    if (validEmails.length === 0) {
      return { status: 'OK', results, createdCount, skippedCount };
    }

    // Fetch existing pending invitations & assigned candidates in two batched queries
    const existingPending = await db
      .select({ candidateEmail: candidateInvitations.candidateEmail })
      .from(candidateInvitations)
      .where(
        and(
          eq(candidateInvitations.assessmentId, params.assessmentId),
          eq(candidateInvitations.status, 'pending'),
          inArray(candidateInvitations.candidateEmail, validEmails),
        ),
      );
    const pendingEmailSet = new Set(existingPending.map((r) => r.candidateEmail.toLowerCase()));

    const existingAttempts = await db
      .select({ email: users.email })
      .from(assessmentAttempts)
      .innerJoin(users, eq(assessmentAttempts.candidateUserId, users.id))
      .where(
        and(
          eq(assessmentAttempts.assessmentId, params.assessmentId),
          inArray(sql`lower(${users.email})`, validEmails),
        ),
      );
    const assignedEmailSet = new Set(existingAttempts.map((r) => r.email.toLowerCase()));

    const expiresAt = new Date(Date.now() + params.expiresInDays * 24 * 60 * 60 * 1000);

    for (const email of validEmails) {
      if (assignedEmailSet.has(email)) {
        results.push({
          email,
          outcome: 'skipped_already_assigned',
          reason: 'Candidate already has an assigned attempt for this assessment.',
        });
        skippedCount += 1;
        continue;
      }
      if (pendingEmailSet.has(email)) {
        results.push({
          email,
          outcome: 'skipped_duplicate',
          reason: 'An active pending invitation already exists for this email.',
        });
        skippedCount += 1;
        continue;
      }

      const { rawToken, tokenHash } = generateInvitationToken();
      try {
        const [created] = await db
          .insert(candidateInvitations)
          .values({
            organizationId: params.organizationId,
            assessmentId: params.assessmentId,
            candidateEmail: email,
            tokenHash,
            status: 'pending',
            invitedByUserId: params.invitedByUserId,
            expiresAt,
          })
          .returning();

        results.push({
          email,
          outcome: 'created',
          invitation: toDto(created),
          token: rawToken,
          acceptPath: `/?candidateInvite=${encodeURIComponent(rawToken)}`,
        });
        createdCount += 1;
      } catch (insertErr: unknown) {
        const code =
          (insertErr as { code?: string; cause?: { code?: string } })?.code ??
          (insertErr as { code?: string; cause?: { code?: string } })?.cause?.code;
        if (code === '23505') {
          results.push({
            email,
            outcome: 'skipped_duplicate',
            reason: 'An active pending invitation already exists for this email.',
          });
          skippedCount += 1;
        } else {
          throw insertErr;
        }
      }
    }

    return { status: 'OK', results, createdCount, skippedCount };
  } catch (error) {
    console.error('Database bulk candidate invitations failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function revokeCandidateInvitationInOrg(
  organizationId: string,
  assessmentId: string,
  invitationId: string,
): Promise<CandidateInvitationDto | null> {
  try {
    const now = new Date();
    const [updated] = await db
      .update(candidateInvitations)
      .set({
        status: 'revoked',
        revokedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(candidateInvitations.id, invitationId),
          eq(candidateInvitations.organizationId, organizationId),
          eq(candidateInvitations.assessmentId, assessmentId),
          eq(candidateInvitations.status, 'pending'),
        ),
      )
      .returning();

    return updated ? toDto(updated, now.getTime()) : null;
  } catch (error) {
    console.error('Database revoke candidate invitation failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export type AcceptCandidateInviteResult =
  | {
      ok: true;
      invitationId: string;
      organizationId: string;
      assessmentId: string;
      attemptId: string;
      membershipCreated: boolean;
    }
  | {
      ok: false;
      statusCode: 403 | 404 | 409 | 410;
      code: string;
      message: string;
    };

/**
 * Atomically verifies and consumes a candidate invitation token:
 * - Constant-time hash verification
 * - Rejects revoked, reused, expired, and email-mismatched tokens
 * - Ensures candidate membership exists without downgrading existing org roles
 * - Creates a NOT_STARTED attempt linked to the assessment's immutable snapshot
 */
export async function acceptCandidateInvitationByToken(params: {
  rawToken: string;
  userId: string;
  userEmail: string;
}): Promise<AcceptCandidateInviteResult> {
  const tokenHash = hashInvitationToken(params.rawToken);
  const now = new Date();

  try {
    return await db.transaction(async (tx) => {
      // Lock invitation row inside transaction to prevent concurrent double-acceptance
      const lockedRows = await tx
        .select()
        .from(candidateInvitations)
        .where(eq(candidateInvitations.tokenHash, tokenHash))
        .for('update')
        .limit(1);

      const inv = lockedRows[0];
      if (!inv || !verifyTokenHashMatch(params.rawToken, inv.tokenHash)) {
        return {
          ok: false,
          statusCode: 404,
          code: 'INVITATION_NOT_FOUND',
          message: 'This invitation link is invalid or could not be found.',
        };
      }

      const check = evaluateCandidateInvitationAcceptance({
        status: inv.status,
        expiresAt: inv.expiresAt,
        invitedEmail: inv.candidateEmail,
        actorEmail: params.userEmail,
        now,
      });

      if (!check.ok) {
        if (check.shouldMarkExpired) {
          await tx
            .update(candidateInvitations)
            .set({ status: 'expired', updatedAt: now })
            .where(eq(candidateInvitations.id, inv.id));
        }
        return {
          ok: false,
          statusCode: check.statusCode ?? 409,
          code: check.code ?? 'INVITATION_INVALID',
          message: check.message ?? 'Invitation cannot be accepted.',
        };
      }

      const [assessment] = await tx
        .select({
          id: assessments.id,
          status: assessments.status,
          publishedSnapshotId: assessments.publishedSnapshotId,
        })
        .from(assessments)
        .where(
          and(
            eq(assessments.id, inv.assessmentId),
            eq(assessments.organizationId, inv.organizationId),
          ),
        )
        .limit(1);

      if (!assessment || assessment.status !== 'PUBLISHED' || !assessment.publishedSnapshotId) {
        return {
          ok: false,
          statusCode: 409,
          code: 'ASSESSMENT_UNAVAILABLE',
          message: 'This assessment is no longer open for new candidates.',
        };
      }

      // Check existing org membership — never downgrade elevated roles or silently re-add removed users
      const [existingMembership] = await tx
        .select()
        .from(organizationMemberships)
        .where(
          and(
            eq(organizationMemberships.organizationId, inv.organizationId),
            eq(organizationMemberships.userId, params.userId),
          ),
        )
        .limit(1);

      if (existingMembership && existingMembership.status === 'removed') {
        return {
          ok: false,
          statusCode: 403,
          code: 'MEMBERSHIP_REMOVED',
          message: 'Your access to this organization was previously removed.',
        };
      }

      let membershipCreated = false;
      if (!existingMembership) {
        await tx.insert(organizationMemberships).values({
          organizationId: inv.organizationId,
          userId: params.userId,
          role: 'candidate',
          status: 'active',
          invitedByUserId: inv.invitedByUserId,
        });
        membershipCreated = true;
      }

      // Atomically mark invitation accepted (single-use)
      const [consumed] = await tx
        .update(candidateInvitations)
        .set({
          status: 'accepted',
          acceptedByUserId: params.userId,
          acceptedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(candidateInvitations.id, inv.id),
            eq(candidateInvitations.status, 'pending'),
          ),
        )
        .returning();

      if (!consumed) {
        return {
          ok: false,
          statusCode: 409,
          code: 'INVITATION_ALREADY_ACCEPTED',
          message: 'This invitation link has already been used.',
        };
      }

      // Ensure unique attempt record per (assessmentId, candidateUserId)
      const [existingAttempt] = await tx
        .select()
        .from(assessmentAttempts)
        .where(
          and(
            eq(assessmentAttempts.assessmentId, inv.assessmentId),
            eq(assessmentAttempts.candidateUserId, params.userId),
          ),
        )
        .limit(1);

      let attemptId: string;
      if (existingAttempt) {
        attemptId = existingAttempt.id;
      } else {
        const [attempt] = await tx
          .insert(assessmentAttempts)
          .values({
            assessmentId: inv.assessmentId,
            organizationId: inv.organizationId,
            candidateUserId: params.userId,
            invitationId: inv.id,
            snapshotId: assessment.publishedSnapshotId,
            status: 'NOT_STARTED',
          })
          .returning();
        attemptId = attempt.id;
      }

      return {
        ok: true,
        invitationId: inv.id,
        organizationId: inv.organizationId,
        assessmentId: inv.assessmentId,
        attemptId,
        membershipCreated,
      };
    });
  } catch (error) {
    console.error('Database accept candidate invitation failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
