import { Router } from 'express';
import { writeAuditLog } from '../../db/audit.ts';
import { acceptInvitationByToken } from '../../db/organizations.ts';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import { acceptInvitationSchema } from '../../shared/schemas.ts';
import { AppError } from '../lib/errors.ts';

export const invitationsRouter = Router();

/**
 * POST /api/invitations/accept
 * Accepts a pending organization invitation by verifying its hashed token,
 * expiration window, and exact email match with the authenticated user.
 */
invitationsRouter.post('/accept', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const parsed = acceptInvitationSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid invitation token.',
      );
    }

    const result = await acceptInvitationByToken({
      rawToken: parsed.data.token,
      userId: req.dbUser!.id,
      userEmail: req.dbUser!.email,
    });

    if (!result.ok) {
      const statusCode =
        result.code === 'EMAIL_MISMATCH' ? 403 : result.code === 'EXPIRED' ? 410 : 404;
      throw new AppError(statusCode, result.code, result.message);
    }

    await writeAuditLog({
      organizationId: result.organizationId,
      actorUserId: req.dbUser!.id,
      action: 'member.joined',
      resourceType: 'organization_membership',
      resourceId: result.membershipId,
      metadata: {
        invitationId: result.invitationId,
        assignedRole: result.role,
      },
      ipAddress: req.ip ?? null,
    });

    res.status(200).json({
      accepted: true,
      organizationId: result.organizationId,
      membershipId: result.membershipId,
      role: result.role,
    });
  } catch (error) {
    if (error instanceof AppError) {
      next(error);
      return;
    }
    next(
      new AppError(500, 'INVITATION_ACCEPT_FAILED', 'Unable to accept invitation.', {
        cause: error,
      }),
    );
  }
});
