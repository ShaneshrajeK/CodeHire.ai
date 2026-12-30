import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.ts';
import { getExecutionProvidersOverview } from '../modules/execution/index.ts';
import { AppError } from '../lib/errors.ts';

export const executionRouter = Router();

executionRouter.use(requireAuth);

/**
 * GET /api/execution/providers
 * Returns sanitized execution provider status, supported languages,
 * isolation security requirements, and the hosted provider verification matrix.
 */
executionRouter.get('/providers', async (_req, res, next) => {
  try {
    const overview = await getExecutionProvidersOverview();
    res.status(200).json(overview);
  } catch (error) {
    next(
      new AppError(500, 'EXECUTION_OVERVIEW_FAILED', 'Unable to load execution provider status.', {
        cause: error,
      }),
    );
  }
});
