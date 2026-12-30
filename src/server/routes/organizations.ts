import { Router } from 'express';
import { listOrganizationAuditLogs, writeAuditLog } from '../../db/audit.ts';
import {
  countActiveOwners,
  createOrganizationInvitation,
  createOrganizationWithOwner,
  getInvitationByIdInOrg,
  getMembershipByIdInOrg,
  getOrganizationById,
  listOrganizationInvitations,
  listOrganizationMembers,
  listUserMemberships,
  removeMembership,
  revokeOrganizationInvitation,
  updateMembershipRole,
  updateOrganization,
} from '../../db/organizations.ts';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import {
  requireOrgMembership,
  requireOrgPermission,
  type OrgAuthRequest,
} from '../../middleware/organization.ts';
import {
  createInvitationSchema,
  createOrganizationSchema,
  paginationQuerySchema,
  updateMemberRoleSchema,
  updateOrganizationSchema,
  uuidParamSchema,
} from '../../shared/schemas.ts';
import { AppError } from '../lib/errors.ts';
import {
  canInviteRole,
  canRemoveMember,
  canRevokeInvitation,
  canUpdateMemberRole,
} from '../modules/authorization/permissions.ts';
import { orgAiRouter } from './ai.ts';
import { orgAnalyticsRouter } from './analytics.ts';
import { assessmentsRouter } from './assessments.ts';
import { questionsRouter } from './questions.ts';

export const organizationsRouter = Router();

// All organization routes require verified Firebase identity
organizationsRouter.use(requireAuth);

// Tenant-isolated Module 3 nested routers
organizationsRouter.use('/:orgId/assessments', requireOrgMembership, assessmentsRouter);
organizationsRouter.use('/:orgId/questions', requireOrgMembership, questionsRouter);
organizationsRouter.use('/:orgId/ai', requireOrgMembership, orgAiRouter);
organizationsRouter.use('/:orgId/analytics', requireOrgMembership, orgAnalyticsRouter);

/**
 * GET /api/organizations
 * Lists only organizations where the authenticated user has active membership.
 */
organizationsRouter.get('/', async (req: AuthRequest, res, next) => {
  try {
    const memberships = await listUserMemberships(req.dbUser!.id);
    res.status(200).json({ memberships });
  } catch (error) {
    next(
      new AppError(500, 'ORG_LIST_FAILED', 'Unable to load your organizations.', { cause: error }),
    );
  }
});

/**
 * POST /api/organizations
 * Creates a college or company and atomically assigns the creator as Organization Owner.
 */
organizationsRouter.post('/', async (req: AuthRequest, res, next) => {
  try {
    const parsed = createOrganizationSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid organization payload.',
      );
    }

    const result = await createOrganizationWithOwner({
      name: parsed.data.name,
      slug: parsed.data.slug,
      type: parsed.data.type,
      description: parsed.data.description,
      website: parsed.data.website,
      creatorUserId: req.dbUser!.id,
    });

    await writeAuditLog({
      organizationId: result.organization.id,
      actorUserId: req.dbUser!.id,
      action: 'org.created',
      resourceType: 'organization',
      resourceId: result.organization.id,
      metadata: {
        type: result.organization.type,
        slug: result.organization.slug,
      },
      ipAddress: req.ip ?? null,
    });

    res.status(201).json({
      organization: result.organization,
      membership: {
        membershipId: result.membership.id,
        organizationId: result.organization.id,
        role: result.membership.role,
        status: result.membership.status,
        joinedAt: result.membership.joinedAt.toISOString(),
        organization: result.organization,
      },
    });
  } catch (error) {
    if (error instanceof AppError) {
      next(error);
      return;
    }
    if (error instanceof Error && error.message === 'DUPLICATE_SLUG') {
      next(
        new AppError(
          409,
          'ORG_SLUG_EXISTS',
          'That organization slug is already taken. Please choose another.',
        ),
      );
      return;
    }
    next(
      new AppError(500, 'ORG_CREATE_FAILED', 'Unable to create organization.', { cause: error }),
    );
  }
});

/**
 * GET /api/organizations/:orgId
 * Tenant-isolated organization profile.
 */
organizationsRouter.get(
  '/:orgId',
  requireOrgMembership,
  requireOrgPermission('org:read'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const org = await getOrganizationById(req.orgContext!.organizationId);
      if (!org) {
        throw new AppError(404, 'ORG_NOT_FOUND', 'Organization not found.');
      }
      res.status(200).json({
        organization: org,
        role: req.orgContext!.role,
        isPlatformAdmin: req.dbUser!.isPlatformAdmin,
      });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(new AppError(500, 'ORG_READ_FAILED', 'Unable to load organization.', { cause: error }));
    }
  },
);

/**
 * PATCH /api/organizations/:orgId
 * Updates organization profile. Restricted to Owners, Admins, and Platform Admins.
 */
organizationsRouter.patch(
  '/:orgId',
  requireOrgMembership,
  requireOrgPermission('org:update'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsed = updateOrganizationSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid organization update payload.',
        );
      }

      const updated = await updateOrganization(req.orgContext!.organizationId, parsed.data);
      if (!updated) {
        throw new AppError(404, 'ORG_NOT_FOUND', 'Organization not found.');
      }

      await writeAuditLog({
        organizationId: updated.id,
        actorUserId: req.dbUser!.id,
        action: 'org.updated',
        resourceType: 'organization',
        resourceId: updated.id,
        metadata: {
          updatedFields: Object.keys(parsed.data),
        },
        ipAddress: req.ip ?? null,
      });

      res.status(200).json({ organization: updated });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'ORG_UPDATE_FAILED', 'Unable to update organization.', { cause: error }),
      );
    }
  },
);

/**
 * GET /api/organizations/:orgId/members
 * Lists active organization members. Candidates are blocked from enumerating members.
 */
organizationsRouter.get(
  '/:orgId/members',
  requireOrgMembership,
  requireOrgPermission('member:list'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const members = await listOrganizationMembers(req.orgContext!.organizationId);
      res.status(200).json({ members });
    } catch (error) {
      next(
        new AppError(500, 'MEMBER_LIST_FAILED', 'Unable to load organization members.', {
          cause: error,
        }),
      );
    }
  },
);

/**
 * PATCH /api/organizations/:orgId/members/:membershipId
 * Updates a member's role with privilege escalation and last-owner protections.
 */
organizationsRouter.patch(
  '/:orgId/members/:membershipId',
  requireOrgMembership,
  requireOrgPermission('member:update_role'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsedMemberId = uuidParamSchema.safeParse(req.params['membershipId']);
      if (!parsedMemberId.success) {
        throw new AppError(400, 'INVALID_MEMBERSHIP_ID', 'Membership ID must be a valid UUID.');
      }

      const parsedBody = updateMemberRoleSchema.safeParse(req.body);
      if (!parsedBody.success) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          parsedBody.error.issues[0]?.message ?? 'Invalid role assignment.',
        );
      }

      const orgId = req.orgContext!.organizationId;
      const target = await getMembershipByIdInOrg(orgId, parsedMemberId.data);
      if (!target) {
        throw new AppError(404, 'MEMBERSHIP_NOT_FOUND', 'Active membership not found in this organization.');
      }

      const activeOwnerCount = await countActiveOwners(orgId);
      const decision = canUpdateMemberRole(
        req.orgContext!.actor,
        target.role,
        parsedBody.data.role,
        activeOwnerCount,
      );
      if (!decision.allowed) {
        throw new AppError(
          decision.statusCode,
          decision.code ?? 'FORBIDDEN',
          decision.reason ?? 'Role update denied.',
        );
      }

      const updated = await updateMembershipRole(orgId, target.id, parsedBody.data.role);
      if (!updated) {
        throw new AppError(404, 'MEMBERSHIP_NOT_FOUND', 'Membership not found.');
      }

      await writeAuditLog({
        organizationId: orgId,
        actorUserId: req.dbUser!.id,
        action: 'member.role_updated',
        resourceType: 'organization_membership',
        resourceId: updated.id,
        metadata: {
          targetUserId: target.userId,
          previousRole: target.role,
          nextRole: parsedBody.data.role,
        },
        ipAddress: req.ip ?? null,
      });

      res.status(200).json({
        membership: {
          id: updated.id,
          organizationId: updated.organizationId,
          userId: updated.userId,
          role: updated.role,
          status: updated.status,
          updatedAt: updated.updatedAt.toISOString(),
        },
      });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'MEMBER_ROLE_UPDATE_FAILED', 'Unable to update member role.', {
          cause: error,
        }),
      );
    }
  },
);

/**
 * DELETE /api/organizations/:orgId/members/:membershipId
 * Soft-removes a member (or self-leave) while protecting Owners and last active Owner.
 */
organizationsRouter.delete(
  '/:orgId/members/:membershipId',
  requireOrgMembership,
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsedMemberId = uuidParamSchema.safeParse(req.params['membershipId']);
      if (!parsedMemberId.success) {
        throw new AppError(400, 'INVALID_MEMBERSHIP_ID', 'Membership ID must be a valid UUID.');
      }

      const orgId = req.orgContext!.organizationId;
      const target = await getMembershipByIdInOrg(orgId, parsedMemberId.data);
      if (!target) {
        throw new AppError(404, 'MEMBERSHIP_NOT_FOUND', 'Active membership not found in this organization.');
      }

      const activeOwnerCount = await countActiveOwners(orgId);
      const decision = canRemoveMember(
        req.orgContext!.actor,
        target.userId,
        target.role,
        activeOwnerCount,
      );
      if (!decision.allowed) {
        throw new AppError(
          decision.statusCode,
          decision.code ?? 'FORBIDDEN',
          decision.reason ?? 'Member removal denied.',
        );
      }

      await removeMembership(orgId, target.id);

      await writeAuditLog({
        organizationId: orgId,
        actorUserId: req.dbUser!.id,
        action: target.userId === req.dbUser!.id ? 'member.left' : 'member.removed',
        resourceType: 'organization_membership',
        resourceId: target.id,
        metadata: {
          removedUserId: target.userId,
          removedRole: target.role,
        },
        ipAddress: req.ip ?? null,
      });

      res.status(200).json({ removed: true, membershipId: target.id });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'MEMBER_REMOVE_FAILED', 'Unable to remove member.', { cause: error }),
      );
    }
  },
);

/**
 * GET /api/organizations/:orgId/invitations
 * Lists invitations for the organization (never returns token hashes).
 */
organizationsRouter.get(
  '/:orgId/invitations',
  requireOrgMembership,
  requireOrgPermission('invitation:read'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const invitations = await listOrganizationInvitations(req.orgContext!.organizationId);
      res.status(200).json({ invitations });
    } catch (error) {
      next(
        new AppError(500, 'INVITATION_LIST_FAILED', 'Unable to load invitations.', {
          cause: error,
        }),
      );
    }
  },
);

/**
 * POST /api/organizations/:orgId/invitations
 * Issues a cryptographically random invitation token (only SHA-256 hash is stored).
 */
organizationsRouter.post(
  '/:orgId/invitations',
  requireOrgMembership,
  requireOrgPermission('member:invite'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsed = createInvitationSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid invitation payload.',
        );
      }

      const inviteDecision = canInviteRole(req.orgContext!.actor, parsed.data.role);
      if (!inviteDecision.allowed) {
        throw new AppError(
          inviteDecision.statusCode,
          inviteDecision.code ?? 'FORBIDDEN_INVITE_ROLE',
          inviteDecision.reason ?? 'You cannot invite this role.',
        );
      }

      const orgId = req.orgContext!.organizationId;
      const { invitation, rawToken } = await createOrganizationInvitation({
        organizationId: orgId,
        email: parsed.data.email,
        role: parsed.data.role,
        invitedByUserId: req.dbUser!.id,
        expiresInDays: parsed.data.expiresInDays,
      });

      await writeAuditLog({
        organizationId: orgId,
        actorUserId: req.dbUser!.id,
        action: 'member.invited',
        resourceType: 'organization_invitation',
        resourceId: invitation.id,
        metadata: {
          invitedEmail: invitation.email,
          invitedRole: invitation.role,
          expiresAt: invitation.expiresAt,
        },
        ipAddress: req.ip ?? null,
      });

      res.status(201).json({
        invitation,
        token: rawToken,
        acceptPath: `/?invite=${encodeURIComponent(rawToken)}`,
      });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'INVITATION_CREATE_FAILED', 'Unable to create invitation.', {
          cause: error,
        }),
      );
    }
  },
);

/**
 * DELETE /api/organizations/:orgId/invitations/:invitationId
 * Revokes a pending invitation with ownership check for recruiters.
 */
organizationsRouter.delete(
  '/:orgId/invitations/:invitationId',
  requireOrgMembership,
  requireOrgPermission('invitation:revoke'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsedInviteId = uuidParamSchema.safeParse(req.params['invitationId']);
      if (!parsedInviteId.success) {
        throw new AppError(400, 'INVALID_INVITATION_ID', 'Invitation ID must be a valid UUID.');
      }

      const orgId = req.orgContext!.organizationId;
      const existing = await getInvitationByIdInOrg(orgId, parsedInviteId.data);
      if (!existing) {
        throw new AppError(404, 'INVITATION_NOT_FOUND', 'Invitation not found in this organization.');
      }

      const decision = canRevokeInvitation(req.orgContext!.actor, existing.invitedByUserId);
      if (!decision.allowed) {
        throw new AppError(
          decision.statusCode,
          decision.code ?? 'FORBIDDEN_OWNERSHIP',
          decision.reason ?? 'You cannot revoke this invitation.',
        );
      }

      const revoked = await revokeOrganizationInvitation(orgId, existing.id);
      if (!revoked) {
        throw new AppError(409, 'INVITATION_NOT_PENDING', 'Only pending invitations can be revoked.');
      }

      await writeAuditLog({
        organizationId: orgId,
        actorUserId: req.dbUser!.id,
        action: 'invitation.revoked',
        resourceType: 'organization_invitation',
        resourceId: existing.id,
        metadata: { invitedEmail: existing.email },
        ipAddress: req.ip ?? null,
      });

      res.status(200).json({ invitation: revoked });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'INVITATION_REVOKE_FAILED', 'Unable to revoke invitation.', {
          cause: error,
        }),
      );
    }
  },
);

/**
 * GET /api/organizations/:orgId/audit-logs
 * Paginated immutable audit trail. Restricted to Owners, Admins, and Platform Admins.
 */
organizationsRouter.get(
  '/:orgId/audit-logs',
  requireOrgMembership,
  requireOrgPermission('audit:read'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsed = paginationQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError(400, 'INVALID_PAGINATION', 'Invalid pagination parameters.');
      }
      const logs = await listOrganizationAuditLogs(
        req.orgContext!.organizationId,
        parsed.data.limit,
        parsed.data.offset,
      );
      res.status(200).json({ logs });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(new AppError(500, 'AUDIT_LIST_FAILED', 'Unable to load audit logs.', { cause: error }));
    }
  },
);
