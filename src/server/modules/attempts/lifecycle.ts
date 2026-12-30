import type {
  AssessmentStatus,
  AttemptStatus,
  CandidateDashboardBucket,
} from '../../../shared/types.ts';

export interface StartWindowCheckResult {
  allowed: boolean;
  code?: 'ASSESSMENT_NOT_PUBLISHED' | 'SCHEDULE_NOT_STARTED' | 'SCHEDULE_ENDED';
  reason?: string;
}

export interface SubmitCheckResult {
  allowed: boolean;
  shouldMarkExpired?: boolean;
  code?: 'ATTEMPT_NOT_STARTED' | 'ALREADY_SUBMITTED' | 'ATTEMPT_EXPIRED';
  reason?: string;
}

/**
 * Computes the server-authoritative expiry timestamp for a newly started attempt.
 * Caps expiry at the assessment's scheduled endTime if one is configured.
 */
export function computeAttemptExpiry(
  startedAt: Date,
  durationMinutes: number,
  assessmentEndTime: Date | null,
): Date {
  const durationDeadlineMs = startedAt.getTime() + durationMinutes * 60_000;
  if (assessmentEndTime && assessmentEndTime.getTime() < durationDeadlineMs) {
    return new Date(assessmentEndTime.getTime());
  }
  return new Date(durationDeadlineMs);
}

/**
 * Checks whether the server clock allows a candidate to start an assessment now.
 */
export function canStartAssessmentWindow(params: {
  assessmentStatus: AssessmentStatus;
  startTime: Date | null;
  endTime: Date | null;
  now: Date;
}): StartWindowCheckResult {
  if (params.assessmentStatus !== 'PUBLISHED') {
    return {
      allowed: false,
      code: 'ASSESSMENT_NOT_PUBLISHED',
      reason: 'This assessment is not currently open for attempts.',
    };
  }
  if (params.startTime && params.now.getTime() < params.startTime.getTime()) {
    return {
      allowed: false,
      code: 'SCHEDULE_NOT_STARTED',
      reason: 'This assessment has not opened yet.',
    };
  }
  if (params.endTime && params.now.getTime() >= params.endTime.getTime()) {
    return {
      allowed: false,
      code: 'SCHEDULE_ENDED',
      reason: 'The scheduled window for this assessment has ended.',
    };
  }
  return { allowed: true };
}

/**
 * Resolves the authoritative effective attempt status against the server clock.
 * An IN_PROGRESS attempt whose expiresAt has passed is treated as EXPIRED.
 */
export function resolveEffectiveAttemptStatus(
  attempt: { status: AttemptStatus; expiresAt: Date | null },
  now: Date,
): AttemptStatus {
  if (
    attempt.status === 'IN_PROGRESS' &&
    attempt.expiresAt &&
    now.getTime() >= attempt.expiresAt.getTime()
  ) {
    return 'EXPIRED';
  }
  return attempt.status;
}

/**
 * Validates whether a candidate attempt can be submitted at the given server timestamp.
 */
export function canSubmitAttempt(
  attempt: { status: AttemptStatus; expiresAt: Date | null },
  now: Date,
): SubmitCheckResult {
  if (attempt.status === 'NOT_STARTED') {
    return {
      allowed: false,
      code: 'ATTEMPT_NOT_STARTED',
      reason: 'You must start this attempt before submitting.',
    };
  }
  if (attempt.status === 'SUBMITTED') {
    return {
      allowed: false,
      code: 'ALREADY_SUBMITTED',
      reason: 'This attempt has already been submitted.',
    };
  }
  if (attempt.status === 'EXPIRED') {
    return {
      allowed: false,
      shouldMarkExpired: false,
      code: 'ATTEMPT_EXPIRED',
      reason: 'This attempt has expired and can no longer be submitted.',
    };
  }
  if (attempt.expiresAt && now.getTime() >= attempt.expiresAt.getTime()) {
    return {
      allowed: false,
      shouldMarkExpired: true,
      code: 'ATTEMPT_EXPIRED',
      reason: 'Submission rejected because the server-enforced time limit has expired.',
    };
  }
  return { allowed: true };
}

/**
 * Computes remaining seconds from server clock for display-only countdown sync.
 */
export function remainingSecondsFromServer(
  expiresAt: Date | null,
  now: Date,
): number | null {
  if (!expiresAt) return null;
  return Math.max(0, Math.floor((expiresAt.getTime() - now.getTime()) / 1000));
}

/**
 * Classifies an assigned assessment + attempt into one of the candidate dashboard buckets.
 */
export function classifyCandidateDashboardItem(params: {
  assessmentStatus: AssessmentStatus;
  startTime: Date | null;
  endTime: Date | null;
  attemptStatus: AttemptStatus;
  expiresAt: Date | null;
  now: Date;
}): CandidateDashboardBucket {
  const effectiveStatus = resolveEffectiveAttemptStatus(
    { status: params.attemptStatus, expiresAt: params.expiresAt },
    params.now,
  );

  if (effectiveStatus === 'SUBMITTED' || effectiveStatus === 'EXPIRED') {
    return 'completed';
  }
  if (effectiveStatus === 'IN_PROGRESS') {
    return 'active';
  }
  if (params.startTime && params.now.getTime() < params.startTime.getTime()) {
    return 'upcoming';
  }
  if (params.endTime && params.now.getTime() >= params.endTime.getTime()) {
    return 'completed';
  }
  if (params.assessmentStatus !== 'PUBLISHED') {
    return 'completed';
  }
  return 'available';
}

/**
 * Validates whether a candidate invitation record can be accepted by the given user email now.
 */
export function evaluateCandidateInvitationAcceptance(params: {
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  expiresAt: Date;
  invitedEmail: string;
  actorEmail: string;
  now: Date;
}): {
  ok: boolean;
  code?:
    | 'INVITATION_REVOKED'
    | 'INVITATION_ALREADY_ACCEPTED'
    | 'INVITATION_EXPIRED'
    | 'EMAIL_MISMATCH';
  statusCode?: 403 | 409 | 410;
  shouldMarkExpired?: boolean;
  message?: string;
} {
  if (params.status === 'revoked') {
    return {
      ok: false,
      code: 'INVITATION_REVOKED',
      statusCode: 409,
      message: 'This invitation has been revoked by the recruiter.',
    };
  }
  if (params.status === 'accepted') {
    return {
      ok: false,
      code: 'INVITATION_ALREADY_ACCEPTED',
      statusCode: 409,
      message: 'This invitation link has already been used.',
    };
  }
  if (params.status === 'expired' || params.now.getTime() >= params.expiresAt.getTime()) {
    return {
      ok: false,
      code: 'INVITATION_EXPIRED',
      statusCode: 410,
      shouldMarkExpired: params.status === 'pending',
      message: 'This invitation link has expired.',
    };
  }
  if (params.invitedEmail.trim().toLowerCase() !== params.actorEmail.trim().toLowerCase()) {
    return {
      ok: false,
      code: 'EMAIL_MISMATCH',
      statusCode: 403,
      message: 'This invitation is bound to a different email address.',
    };
  }
  return { ok: true };
}
