import { Router } from 'express';
import { getPlatformOverview } from '../../db/organizations.ts';
import { requireAuth } from '../../middleware/auth.ts';
import { requirePlatformAdmin } from '../../middleware/organization.ts';
import { AppError } from '../lib/errors.ts';

export const platformRouter = Router();

/**
 * GET /api/platform/overview
 * Strictly restricted to verified Platform Administrators.
 */
platformRouter.get('/overview', requireAuth, requirePlatformAdmin, async (_req, res, next) => {
  try {
    const overview = await getPlatformOverview();
    res.status(200).json(overview);
  } catch (error) {
    next(
      new AppError(500, 'PLATFORM_OVERVIEW_FAILED', 'Unable to load platform overview.', {
        cause: error,
      }),
    );
  }
});
