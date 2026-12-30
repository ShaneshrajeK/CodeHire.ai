import { Router } from 'express';
import { isDatabaseConfigured } from '../../db/index.ts';
import { firebaseProjectId } from '../../lib/firebase-admin.ts';
import {
  AssessmentRoundType,
  PERMANENTLY_EXCLUDED_ROUNDS,
  type HealthResponse,
} from '../../shared/types.ts';
import { env } from '../config/env.ts';
import { getAIGatewayStatus } from '../modules/ai-gateway/index.ts';
import { getExecutionHealthStatus } from '../modules/execution/index.ts';

export const healthRouter = Router();

/**
 * GET /api/health
 * Verifies backend availability and reports sanitized configuration status.
 * Intentionally avoids eager DB probes (`SELECT 1`) and never returns secrets.
 */
healthRouter.get('/', (_req, res) => {
  const payload: HealthResponse = {
    status: 'ok',
    service: 'CODEHIRE AI',
    module: 'module-8-analytics-audit-deployment',
    timestamp: new Date().toISOString(),
    environment: env.NODE_ENV,
    runtime: {
      nodeVersion: process.version,
      port: env.PORT,
    },
    scope: {
      supportedRounds: [AssessmentRoundType.AI_CODING, AssessmentRoundType.MCQ],
      excludedCapabilitiesCount: PERMANENTLY_EXCLUDED_ROUNDS.length,
    },
    services: {
      database: {
        provider: 'postgresql-cloud-sql',
        orm: 'drizzle-orm',
        configured: isDatabaseConfigured(),
        eagerStartupProbe: false,
      },
      auth: {
        provider: 'firebase-auth',
        verificationMethod: 'verifyIdToken-zero-iam',
        projectConfigured: Boolean(firebaseProjectId && firebaseProjectId !== 'remixed-project-id'),
      },
      aiGateway: getAIGatewayStatus(),
      execution: getExecutionHealthStatus(),
    },
  };

  res.status(200).json(payload);
});
