import { Router } from 'express';
import { listUserMemberships } from '../../db/organizations.ts';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import type { AuthenticatedUserResponse } from '../../shared/types.ts';
import { AppError } from '../lib/errors.ts';

export const authRouter = Router();

/**
 * GET /api/auth/me
 * Returns the verified user profile and all active organization memberships.
 */
authRouter.get('/me', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const dbUser = req.dbUser;
    if (!dbUser) {
      throw new AppError(401, 'AUTH_REQUIRED', 'Authentication required.');
    }

    const memberships = await listUserMemberships(dbUser.id);

    const payload: AuthenticatedUserResponse = {
      verified: true,
      verificationMethod: 'firebase-id-token',
      user: {
        id: dbUser.id,
        uid: dbUser.uid,
        email: dbUser.email,
        displayName: dbUser.displayName,
        avatarUrl: dbUser.avatarUrl,
        emailVerified: dbUser.emailVerified,
        isPlatformAdmin: dbUser.isPlatformAdmin,
        onboardingCompleted: dbUser.onboardingCompleted,
        createdAt: dbUser.createdAt.toISOString(),
        updatedAt: dbUser.updatedAt.toISOString(),
      },
      memberships,
      persistence: {
        engine: 'postgresql-cloud-sql',
        synced: true,
      },
    };

    res.status(200).json(payload);
  } catch (error) {
    if (error instanceof AppError) {
      next(error);
      return;
    }
    next(
      new AppError(500, 'AUTH_ME_FAILED', 'Unable to load authenticated user profile.', {
        cause: error,
      }),
    );
  }
});
