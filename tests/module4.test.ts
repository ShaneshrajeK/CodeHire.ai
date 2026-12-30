import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canStartAssessmentWindow,
  canSubmitAttempt,
  classifyCandidateDashboardItem,
  computeAttemptExpiry,
  evaluateCandidateInvitationAcceptance,
  remainingSecondsFromServer,
  resolveEffectiveAttemptStatus,
} from '../src/server/modules/attempts/lifecycle.ts';
import {
  generateInvitationToken,
  hashInvitationToken,
  verifyTokenHashMatch,
} from '../src/server/modules/authorization/permissions.ts';
import {
  acceptCandidateInvitationSchema,
  createBulkCandidateInvitationsSchema,
  createCandidateInvitationSchema,
} from '../src/shared/schemas.ts';

test('candidate invitation Zod schemas enforce strict inputs and batch bounds', () => {
  assert.equal(
    createCandidateInvitationSchema.safeParse({
      email: 'Alice@College.EDU',
      expiresInDays: 7,
    }).success,
    true,
  );

  // Reject mass-assignment fields like organizationId or status
  assert.equal(
    createCandidateInvitationSchema.safeParse({
      email: 'alice@college.edu',
      organizationId: '550e8400-e29b-41d4-a716-446655440000',
    }).success,
    false,
  );

  assert.equal(
    createBulkCandidateInvitationsSchema.safeParse({
      emails: ['a@b.edu', 'c@d.com'],
      expiresInDays: 14,
    }).success,
    true,
  );

  assert.equal(
    createBulkCandidateInvitationsSchema.safeParse({ emails: [] }).success,
    false,
  );

  const tooMany = Array.from({ length: 101 }, (_, i) => `cand${i}@example.edu`);
  assert.equal(
    createBulkCandidateInvitationsSchema.safeParse({ emails: tooMany }).success,
    false,
  );

  assert.equal(acceptCandidateInvitationSchema.safeParse({ token: 'short' }).success, false);
});

test('candidate invitation token hashing produces unique 256-bit tokens verified in constant time', () => {
  const first = generateInvitationToken();
  const second = generateInvitationToken();

  assert.equal(first.rawToken.length, 64);
  assert.notEqual(first.rawToken, second.rawToken);
  assert.notEqual(first.rawToken, first.tokenHash);
  assert.equal(hashInvitationToken(first.rawToken), first.tokenHash);
  assert.equal(verifyTokenHashMatch(first.rawToken, first.tokenHash), true);
  assert.equal(verifyTokenHashMatch(second.rawToken, first.tokenHash), false);
});

test('invitation acceptance enforces email binding, single-use, revocation, and expiration', () => {
  const now = new Date('2026-12-26T12:00:00.000Z');
  const future = new Date('2026-12-28T12:00:00.000Z');
  const past = new Date('2026-12-25T12:00:00.000Z');

  // Happy path (case-insensitive normalized email match)
  assert.equal(
    evaluateCandidateInvitationAcceptance({
      status: 'pending',
      expiresAt: future,
      invitedEmail: 'Alice@College.edu',
      actorEmail: 'alice@college.edu',
      now,
    }).ok,
    true,
  );

  // Wrong candidate email
  const mismatch = evaluateCandidateInvitationAcceptance({
    status: 'pending',
    expiresAt: future,
    invitedEmail: 'alice@college.edu',
    actorEmail: 'mallory@other.edu',
    now,
  });
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.code, 'EMAIL_MISMATCH');
  assert.equal(mismatch.statusCode, 403);

  // Token reuse prevented
  const reused = evaluateCandidateInvitationAcceptance({
    status: 'accepted',
    expiresAt: future,
    invitedEmail: 'alice@college.edu',
    actorEmail: 'alice@college.edu',
    now,
  });
  assert.equal(reused.ok, false);
  assert.equal(reused.code, 'INVITATION_ALREADY_ACCEPTED');
  assert.equal(reused.statusCode, 409);

  // Revoked token rejected
  const revoked = evaluateCandidateInvitationAcceptance({
    status: 'revoked',
    expiresAt: future,
    invitedEmail: 'alice@college.edu',
    actorEmail: 'alice@college.edu',
    now,
  });
  assert.equal(revoked.ok, false);
  assert.equal(revoked.code, 'INVITATION_REVOKED');
  assert.equal(revoked.statusCode, 409);

  // Expired token rejected and flagged for DB transition
  const expired = evaluateCandidateInvitationAcceptance({
    status: 'pending',
    expiresAt: past,
    invitedEmail: 'alice@college.edu',
    actorEmail: 'alice@college.edu',
    now,
  });
  assert.equal(expired.ok, false);
  assert.equal(expired.code, 'INVITATION_EXPIRED');
  assert.equal(expired.statusCode, 410);
  assert.equal(expired.shouldMarkExpired, true);
});

test('server-authoritative timer caps expiry at assessment schedule endTime', () => {
  const start = new Date('2026-12-26T10:00:00.000Z');

  // No schedule cap: full 60 min
  const uncapped = computeAttemptExpiry(start, 60, null);
  assert.equal(uncapped.toISOString(), '2026-12-26T11:00:00.000Z');

  // Schedule ends in 25 min: capped at 10:25
  const earlyEnd = new Date('2026-12-26T10:25:00.000Z');
  const capped = computeAttemptExpiry(start, 60, earlyEnd);
  assert.equal(capped.toISOString(), '2026-12-26T10:25:00.000Z');

  // Schedule ends after duration: duration wins
  const lateEnd = new Date('2026-12-26T14:00:00.000Z');
  const durationWins = computeAttemptExpiry(start, 60, lateEnd);
  assert.equal(durationWins.toISOString(), '2026-12-26T11:00:00.000Z');
});

test('schedule window enforcement blocks drafts, archived, early, and closed windows', () => {
  const now = new Date('2026-12-26T12:00:00.000Z');

  assert.equal(
    canStartAssessmentWindow({
      assessmentStatus: 'DRAFT',
      startTime: null,
      endTime: null,
      now,
    }).allowed,
    false,
  );

  assert.equal(
    canStartAssessmentWindow({
      assessmentStatus: 'ARCHIVED',
      startTime: null,
      endTime: null,
      now,
    }).allowed,
    false,
  );

  const tooEarly = canStartAssessmentWindow({
    assessmentStatus: 'PUBLISHED',
    startTime: new Date('2026-12-26T13:00:00.000Z'),
    endTime: new Date('2026-12-26T15:00:00.000Z'),
    now,
  });
  assert.equal(tooEarly.allowed, false);
  assert.equal(tooEarly.code, 'SCHEDULE_NOT_STARTED');

  const ended = canStartAssessmentWindow({
    assessmentStatus: 'PUBLISHED',
    startTime: new Date('2026-12-26T09:00:00.000Z'),
    endTime: new Date('2026-12-26T11:59:59.000Z'),
    now,
  });
  assert.equal(ended.allowed, false);
  assert.equal(ended.code, 'SCHEDULE_ENDED');

  assert.equal(
    canStartAssessmentWindow({
      assessmentStatus: 'PUBLISHED',
      startTime: new Date('2026-12-26T11:00:00.000Z'),
      endTime: new Date('2026-12-26T13:00:00.000Z'),
      now,
    }).allowed,
    true,
  );
});

test('attempt submission rejects NOT_STARTED, duplicate SUBMITTED, and expired attempts', () => {
  const now = new Date('2026-12-26T12:00:00.000Z');
  const expiresFuture = new Date('2026-12-26T12:15:00.000Z');
  const expiresPast = new Date('2026-12-26T11:59:00.000Z');

  assert.equal(canSubmitAttempt({ status: 'NOT_STARTED', expiresAt: null }, now).allowed, false);
  assert.equal(
    canSubmitAttempt({ status: 'SUBMITTED', expiresAt: expiresFuture }, now).code,
    'ALREADY_SUBMITTED',
  );
  assert.equal(
    canSubmitAttempt({ status: 'IN_PROGRESS', expiresAt: expiresFuture }, now).allowed,
    true,
  );

  const late = canSubmitAttempt({ status: 'IN_PROGRESS', expiresAt: expiresPast }, now);
  assert.equal(late.allowed, false);
  assert.equal(late.code, 'ATTEMPT_EXPIRED');
  assert.equal(late.shouldMarkExpired, true);

  assert.equal(
    resolveEffectiveAttemptStatus({ status: 'IN_PROGRESS', expiresAt: expiresPast }, now),
    'EXPIRED',
  );
  assert.equal(remainingSecondsFromServer(expiresFuture, now), 900);
  assert.equal(remainingSecondsFromServer(expiresPast, now), 0);
});

test('candidate dashboard classifies upcoming, available, active, and completed accurately', () => {
  const now = new Date('2026-12-26T12:00:00.000Z');

  assert.equal(
    classifyCandidateDashboardItem({
      assessmentStatus: 'PUBLISHED',
      startTime: new Date('2026-12-27T12:00:00.000Z'),
      endTime: null,
      attemptStatus: 'NOT_STARTED',
      expiresAt: null,
      now,
    }),
    'upcoming',
  );

  assert.equal(
    classifyCandidateDashboardItem({
      assessmentStatus: 'PUBLISHED',
      startTime: new Date('2026-12-26T10:00:00.000Z'),
      endTime: new Date('2026-12-26T14:00:00.000Z'),
      attemptStatus: 'NOT_STARTED',
      expiresAt: null,
      now,
    }),
    'available',
  );

  assert.equal(
    classifyCandidateDashboardItem({
      assessmentStatus: 'PUBLISHED',
      startTime: null,
      endTime: null,
      attemptStatus: 'IN_PROGRESS',
      expiresAt: new Date('2026-12-26T12:30:00.000Z'),
      now,
    }),
    'active',
  );

  // Overdue IN_PROGRESS moves to completed automatically
  assert.equal(
    classifyCandidateDashboardItem({
      assessmentStatus: 'PUBLISHED',
      startTime: null,
      endTime: null,
      attemptStatus: 'IN_PROGRESS',
      expiresAt: new Date('2026-12-26T11:30:00.000Z'),
      now,
    }),
    'completed',
  );

  assert.equal(
    classifyCandidateDashboardItem({
      assessmentStatus: 'PUBLISHED',
      startTime: null,
      endTime: null,
      attemptStatus: 'SUBMITTED',
      expiresAt: new Date('2026-12-26T12:30:00.000Z'),
      now,
    }),
    'completed',
  );
});
