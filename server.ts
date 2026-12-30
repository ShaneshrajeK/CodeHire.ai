import crypto from 'crypto';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { env } from './src/server/config/env.ts';
import { errorHandler, type RequestWithId } from './src/server/lib/errors.ts';
import { logger } from './src/server/lib/logger.ts';
import { aiRouter } from './src/server/routes/ai.ts';
import { authRouter } from './src/server/routes/auth.ts';
import { candidateRouter } from './src/server/routes/candidate.ts';
import { executionRouter } from './src/server/routes/execution.ts';
import { healthRouter } from './src/server/routes/health.ts';
import { invitationsRouter } from './src/server/routes/invitations.ts';
import { organizationsRouter } from './src/server/routes/organizations.ts';
import { platformRouter } from './src/server/routes/platform.ts';
import { profileRouter } from './src/server/routes/profile.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer(): Promise<void> {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  // Lightweight iframe-safe response security headers (no X-Frame-Options)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Attach request ID and structured request completion logging
  app.use((req: RequestWithId, res, next) => {
    const requestId = crypto.randomUUID();
    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    const start = Date.now();

    res.on('finish', () => {
      if (req.path.startsWith('/api/')) {
        logger.info('API request completed', {
          requestId,
          method: req.method,
          path: req.path,
          statusCode: res.statusCode,
          durationMs: Date.now() - start,
        });
      }
    });

    next();
  });

  // API Routes
  app.use('/api/health', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/profile', profileRouter);
  app.use('/api/organizations', organizationsRouter);
  app.use('/api/invitations', invitationsRouter);
  app.use('/api/candidate', candidateRouter);
  app.use('/api/execution', executionRouter);
  app.use('/api/ai', aiRouter);
  app.use('/api/platform', platformRouter);

  // Unknown API routes return structured JSON 404
  app.all('/api/*', (req, res) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: `Endpoint ${req.method} ${req.path} does not exist.`,
      },
    });
  });

  // Mount Vite middleware in development; serve built static assets in production
  if (env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  // Centralized error handling middleware (must be registered last)
  app.use(errorHandler);

  app.listen(env.PORT, '0.0.0.0', () => {
    logger.info('CODEHIRE AI server started', {
      port: env.PORT,
      environment: env.NODE_ENV,
      host: '0.0.0.0',
    });
  });
}

startServer().catch((err) => {
  logger.error('Fatal server startup failure', { error: err });
  process.exit(1);
});
