import { Router } from 'express';
import { getOrganizationAnalytics } from '../../db/analytics.ts';
import { requireOrgPermission, type OrgAuthRequest } from '../../middleware/organization.ts';
import { AppError } from '../lib/errors.ts';

export const orgAnalyticsRouter = Router({ mergeParams: true });

/**
 * GET /api/organizations/:orgId/analytics
 * Returns live database-computed recruiter analytics scoped strictly to the organization.
 * Requires evaluation:read (blocks candidates and cross-org callers).
 */
orgAnalyticsRouter.get(
  '/',
  requireOrgPermission('evaluation:read'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const analytics = await getOrganizationAnalytics(req.orgContext!.organizationId);
      res.status(200).json(analytics);
    } catch (error) {
      next(
        new AppError(500, 'ANALYTICS_LOAD_FAILED', 'Unable to load organization analytics.', {
          cause: error,
        }),
      );
    }
  },
);
