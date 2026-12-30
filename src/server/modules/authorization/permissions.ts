import crypto from 'crypto';
import {
  INVITABLE_ROLES_BY_ACTOR,
  hasRolePermission,
  type OrganizationRole,
  type Permission,
} from '../../../shared/rbac.ts';

export interface AuthorizationActor {
  userId: string;
  isPlatformAdmin: boolean;
  orgRole: OrganizationRole | null;
}

export interface AuthorizationDecision {
  allowed: boolean;
  statusCode: 200 | 401 | 403 | 409;
  code?: string;
  reason?: string;
}

/**
 * Generates a 256-bit cryptographically random invitation token and its SHA-256 hash.
 * Only `tokenHash` is persisted in PostgreSQL; `rawToken` is returned once to the inviter.
 */
export function generateInvitationToken(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashInvitationToken(rawToken);
  return { rawToken, tokenHash };
}

export function hashInvitationToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken.trim(), 'utf8').digest('hex');
}

export function verifyTokenHashMatch(rawToken: string, storedHash: string): boolean {
  const candidateHash = hashInvitationToken(rawToken);
  const candidateBuf = Buffer.from(candidateHash, 'utf8');
  const storedBuf = Buffer.from(storedHash, 'utf8');
  if (candidateBuf.length !== storedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(candidateBuf, storedBuf);
}

/**
 * Enforces cross-organization access boundaries and permission matrix.
 */
export function evaluateOrgPermission(
  actor: AuthorizationActor,
  permission: Permission,
): AuthorizationDecision {
  if (actor.isPlatformAdmin) {
    return { allowed: true, statusCode: 200 };
  }
  if (!actor.orgRole) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'ORG_ACCESS_DENIED',
      reason: 'You do not have active membership in this organization.',
    };
  }
  if (!hasRolePermission(actor.orgRole, permission, false)) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'FORBIDDEN_ROLE',
      reason: `Your role (${actor.orgRole}) does not have permission for ${permission}.`,
    };
  }
  return { allowed: true, statusCode: 200 };
}

/**
 * Prevents privilege escalation during organization invitations.
 */
export function canInviteRole(
  actor: AuthorizationActor,
  targetRole: OrganizationRole,
): AuthorizationDecision {
  if (actor.isPlatformAdmin) {
    return { allowed: true, statusCode: 200 };
  }
  if (!actor.orgRole) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'ORG_ACCESS_DENIED',
      reason: 'You do not belong to this organization.',
    };
  }
  const allowedTargets = INVITABLE_ROLES_BY_ACTOR[actor.orgRole];
  if (!allowedTargets.includes(targetRole)) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'FORBIDDEN_INVITE_ROLE',
      reason: `Your role cannot invite users as ${targetRole}.`,
    };
  }
  return { allowed: true, statusCode: 200 };
}

/**
 * Prevents privilege escalation and protects the last active Organization Owner.
 */
export function canUpdateMemberRole(
  actor: AuthorizationActor,
  currentTargetRole: OrganizationRole,
  nextTargetRole: OrganizationRole,
  activeOwnerCount: number,
): AuthorizationDecision {
  if (!actor.isPlatformAdmin) {
    if (!actor.orgRole || !hasRolePermission(actor.orgRole, 'member:update_role', false)) {
      return {
        allowed: false,
        statusCode: 403,
        code: 'FORBIDDEN_ROLE',
        reason: 'Only Organization Owners and Admins can update member roles.',
      };
    }

    if (actor.orgRole !== 'org_owner') {
      if (currentTargetRole === 'org_owner' || nextTargetRole === 'org_owner') {
        return {
          allowed: false,
          statusCode: 403,
          code: 'OWNER_REQUIRED',
          reason: 'Only an Organization Owner can assign or modify the Owner role.',
        };
      }
    }
  }

  if (
    currentTargetRole === 'org_owner' &&
    nextTargetRole !== 'org_owner' &&
    activeOwnerCount <= 1
  ) {
    return {
      allowed: false,
      statusCode: 409,
      code: 'LAST_OWNER_PROTECTED',
      reason: 'Cannot demote the last active Organization Owner.',
    };
  }

  return { allowed: true, statusCode: 200 };
}

/**
 * Enforces safe member removal (supports self-leave, protects Owners and last Owner).
 */
export function canRemoveMember(
  actor: AuthorizationActor,
  targetUserId: string,
  targetRole: OrganizationRole,
  activeOwnerCount: number,
): AuthorizationDecision {
  const isSelf = actor.userId === targetUserId;

  if (!actor.isPlatformAdmin && !isSelf) {
    if (!actor.orgRole || !hasRolePermission(actor.orgRole, 'member:remove', false)) {
      return {
        allowed: false,
        statusCode: 403,
        code: 'FORBIDDEN_ROLE',
        reason: 'You do not have permission to remove members from this organization.',
      };
    }
    if (actor.orgRole !== 'org_owner' && targetRole === 'org_owner') {
      return {
        allowed: false,
        statusCode: 403,
        code: 'OWNER_REQUIRED',
        reason: 'Only an Organization Owner can remove another Owner.',
      };
    }
  }

  if (targetRole === 'org_owner' && activeOwnerCount <= 1) {
    return {
      allowed: false,
      statusCode: 409,
      code: 'LAST_OWNER_PROTECTED',
      reason: 'Cannot remove the last active Organization Owner.',
    };
  }

  return { allowed: true, statusCode: 200 };
}

/**
 * Resource ownership check for invitation revocation.
 * Owners/Admins may revoke any pending invitation in their org;
 * Recruiters may only revoke invitations they created.
 */
export function canRevokeInvitation(
  actor: AuthorizationActor,
  invitedByUserId: string | null,
): AuthorizationDecision {
  if (actor.isPlatformAdmin) {
    return { allowed: true, statusCode: 200 };
  }
  if (!actor.orgRole) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'ORG_ACCESS_DENIED',
      reason: 'You do not belong to this organization.',
    };
  }
  if (actor.orgRole === 'org_owner' || actor.orgRole === 'org_admin') {
    return { allowed: true, statusCode: 200 };
  }
  if (actor.orgRole === 'recruiter' && invitedByUserId === actor.userId) {
    return { allowed: true, statusCode: 200 };
  }
  return {
    allowed: false,
    statusCode: 403,
    code: 'FORBIDDEN_OWNERSHIP',
    reason: 'Recruiters can only revoke invitations they created.',
  };
}
