import { Router } from 'express';
import { writeAuditLog } from '../../db/audit.ts';
import { updateUserProfile } from '../../db/users.ts';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import { updateProfileSchema } from '../../shared/schemas.ts';
import { AppError } from '../lib/errors.ts';

export const profileRouter = Router();

/**
 * PATCH /api/profile
 * Updates safe user-owned profile fields (never role or platform admin flags).
 */
profileRouter.patch('/', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const dbUser = req.dbUser;
    if (!dbUser) {
      throw new AppError(401, 'AUTH_REQUIRED', 'Authentication required.');
    }

    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid profile update payload.',
      );
    }

    const updated = await updateUserProfile(dbUser.id, parsed.data);
    if (!updated) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User profile not found.');
    }

    await writeAuditLog({
      actorUserId: dbUser.id,
      action: parsed.data.onboardingCompleted ? 'user.onboarding_completed' : 'user.profile_updated',
      resourceType: 'user',
      resourceId: dbUser.id,
      metadata: {
        updatedFields: Object.keys(parsed.data),
      },
      ipAddress: req.ip ?? null,
    });

    res.status(200).json({
      user: {
        id: updated.id,
        uid: updated.uid,
        email: updated.email,
        displayName: updated.displayName,
        avatarUrl: updated.avatarUrl,
        emailVerified: updated.emailVerified,
        isPlatformAdmin: updated.isPlatformAdmin,
        onboardingCompleted: updated.onboardingCompleted,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      },
    });
  } catch (error) {
    if (error instanceof AppError) {
      next(error);
      return;
    }
    next(new AppError(500, 'PROFILE_UPDATE_FAILED', 'Unable to update profile.', { cause: error }));
  }
});
