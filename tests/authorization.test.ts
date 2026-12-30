import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canInviteRole,
  canRemoveMember,
  canRevokeInvitation,
  canUpdateMemberRole,
  evaluateOrgPermission,
  generateInvitationToken,
  hashInvitationToken,
  verifyTokenHashMatch,
} from '../src/server/modules/authorization/permissions.ts';
import {
  acceptInvitationSchema,
  createOrganizationSchema,
  safeHttpUrlSchema,
  uuidParamSchema,
} from '../src/shared/schemas.ts';

test('cross-organization access is denied when user has no membership in target org', () => {
  const recruiterFromOrgA = {
    userId: 'user-recruiter-a',
    isPlatformAdmin: false,
    orgRole: null,
  };

  assert.equal(evaluateOrgPermission(recruiterFromOrgA, 'org:read').allowed, false);
  assert.equal(evaluateOrgPermission(recruiterFromOrgA, 'org:read').statusCode, 403);
  assert.equal(evaluateOrgPermission(recruiterFromOrgA, 'member:list').allowed, false);
  assert.equal(evaluateOrgPermission(recruiterFromOrgA, 'audit:read').allowed, false);
});

test('role permission matrix enforces strict boundaries for all 6 roles', () => {
  const owner = { userId: 'u1', isPlatformAdmin: false, orgRole: 'org_owner' as const };
  const admin = { userId: 'u2', isPlatformAdmin: false, orgRole: 'org_admin' as const };
  const recruiter = { userId: 'u3', isPlatformAdmin: false, orgRole: 'recruiter' as const };
  const evaluator = { userId: 'u4', isPlatformAdmin: false, orgRole: 'evaluator' as const };
  const candidate = { userId: 'u5', isPlatformAdmin: false, orgRole: 'candidate' as const };
  const platformAdmin = { userId: 'u6', isPlatformAdmin: true, orgRole: null };

  assert.equal(evaluateOrgPermission(owner, 'audit:read').allowed, true);
  assert.equal(evaluateOrgPermission(owner, 'platform:admin').allowed, false);

  assert.equal(evaluateOrgPermission(admin, 'org:update').allowed, true);
  assert.equal(evaluateOrgPermission(admin, 'audit:read').allowed, true);
  assert.equal(evaluateOrgPermission(admin, 'platform:admin').allowed, false);

  assert.equal(evaluateOrgPermission(recruiter, 'member:invite').allowed, true);
  assert.equal(evaluateOrgPermission(recruiter, 'org:update').allowed, false);
  assert.equal(evaluateOrgPermission(recruiter, 'member:update_role').allowed, false);
  assert.equal(evaluateOrgPermission(recruiter, 'audit:read').allowed, false);

  assert.equal(evaluateOrgPermission(evaluator, 'member:list').allowed, true);
  assert.equal(evaluateOrgPermission(evaluator, 'member:invite').allowed, false);
  assert.equal(evaluateOrgPermission(evaluator, 'invitation:read').allowed, false);

  assert.equal(evaluateOrgPermission(candidate, 'org:read').allowed, true);
  assert.equal(evaluateOrgPermission(candidate, 'member:list').allowed, false);
  assert.equal(evaluateOrgPermission(candidate, 'member:invite').allowed, false);

  assert.equal(evaluateOrgPermission(platformAdmin, 'platform:admin').allowed, true);
  assert.equal(evaluateOrgPermission(platformAdmin, 'audit:read').allowed, true);
});

test('recruiters cannot escalate privileges via invitations', () => {
  const recruiter = { userId: 'r1', isPlatformAdmin: false, orgRole: 'recruiter' as const };
  assert.equal(canInviteRole(recruiter, 'candidate').allowed, true);
  assert.equal(canInviteRole(recruiter, 'evaluator').allowed, true);
  assert.equal(canInviteRole(recruiter, 'recruiter').allowed, false);
  assert.equal(canInviteRole(recruiter, 'org_admin').allowed, false);
  assert.equal(canInviteRole(recruiter, 'org_owner').allowed, false);
});

test('org admins cannot assign, modify, or remove owners', () => {
  const admin = { userId: 'a1', isPlatformAdmin: false, orgRole: 'org_admin' as const };
  assert.equal(canInviteRole(admin, 'org_owner').allowed, false);
  assert.equal(canInviteRole(admin, 'org_admin').allowed, true);

  const promoteDecision = canUpdateMemberRole(admin, 'recruiter', 'org_owner', 1);
  assert.equal(promoteDecision.allowed, false);
  assert.equal(promoteDecision.statusCode, 403);

  const demoteOwnerDecision = canUpdateMemberRole(admin, 'org_owner', 'org_admin', 2);
  assert.equal(demoteOwnerDecision.allowed, false);
  assert.equal(demoteOwnerDecision.statusCode, 403);

  const removeOwnerDecision = canRemoveMember(admin, 'owner-id', 'org_owner', 2);
  assert.equal(removeOwnerDecision.allowed, false);
  assert.equal(removeOwnerDecision.statusCode, 403);
});

test('last active organization owner cannot be demoted or removed', () => {
  const owner = { userId: 'o1', isPlatformAdmin: false, orgRole: 'org_owner' as const };

  const demoteSelf = canUpdateMemberRole(owner, 'org_owner', 'org_admin', 1);
  assert.equal(demoteSelf.allowed, false);
  assert.equal(demoteSelf.statusCode, 409);

  const removeSelf = canRemoveMember(owner, 'o1', 'org_owner', 1);
  assert.equal(removeSelf.allowed, false);
  assert.equal(removeSelf.statusCode, 409);

  const removeWithBackupOwner = canRemoveMember(owner, 'o1', 'org_owner', 2);
  assert.equal(removeWithBackupOwner.allowed, true);
});

test('recruiter can only revoke invitations they created (resource ownership)', () => {
  const recruiter = { userId: 'r1', isPlatformAdmin: false, orgRole: 'recruiter' as const };
  const admin = { userId: 'a1', isPlatformAdmin: false, orgRole: 'org_admin' as const };

  assert.equal(canRevokeInvitation(recruiter, 'r1').allowed, true);
  assert.equal(canRevokeInvitation(recruiter, 'other-user').allowed, false);
  assert.equal(canRevokeInvitation(admin, 'other-user').allowed, true);
});

test('invitation token hashing uses SHA-256 and constant-time match', () => {
  const { rawToken, tokenHash } = generateInvitationToken();
  assert.equal(rawToken.length, 64);
  assert.notEqual(rawToken, tokenHash);
  assert.equal(hashInvitationToken(rawToken), tokenHash);
  assert.equal(verifyTokenHashMatch(rawToken, tokenHash), true);
  assert.equal(verifyTokenHashMatch(`${rawToken.slice(0, -1)}x`, tokenHash), false);
});

test('Zod validation blocks unsafe URLs, invalid UUIDs, and unexpected role fields', () => {
  assert.equal(safeHttpUrlSchema.safeParse('https://example.edu').success, true);
  assert.equal(safeHttpUrlSchema.safeParse('javascript:alert(1)').success, false);
  assert.equal(safeHttpUrlSchema.safeParse('data:text/html,<script>').success, false);

  assert.equal(uuidParamSchema.safeParse('not-a-uuid').success, false);
  assert.equal(
    uuidParamSchema.safeParse('550e8400-e29b-41d4-a716-446655440000').success,
    true,
  );

  // Rejects mass-assignment fields like role / isPlatformAdmin on org creation
  const strictOrgResult = createOrganizationSchema.safeParse({
    name: 'Valid College',
    slug: 'valid-college',
    type: 'college',
    isPlatformAdmin: true,
  });
  assert.equal(strictOrgResult.success, false);

  assert.equal(acceptInvitationSchema.safeParse({ token: 'short' }).success, false);
});
