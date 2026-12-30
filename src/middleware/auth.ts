import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import type { UserRecord } from '../db/schema.ts';
import { syncFirebaseUser } from '../db/users.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { logger } from '../server/lib/logger.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  dbUser?: UserRecord;
  requestId?: string;
}

/**
 * Cryptographically verifies Firebase ID tokens (zero IAM required) and atomically
 * attaches the synchronized PostgreSQL `users` record as `req.dbUser`.
 */
export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      error: {
        code: 'AUTH_MISSING_TOKEN',
        message: 'Authentication required. Please sign in and retry.',
      },
    });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({
      error: {
        code: 'AUTH_EMPTY_TOKEN',
        message: 'Authentication token is empty.',
      },
    });
    return;
  }

  let decoded: DecodedIdToken;
  try {
    decoded = await adminAuth.verifyIdToken(token);
  } catch (error) {
    logger.warn('Firebase ID token verification failed', {
      requestId: req.requestId,
      path: req.path,
      error: error instanceof Error ? error : new Error('Token verification failed'),
    });
    res.status(401).json({
      error: {
        code: 'AUTH_INVALID_TOKEN',
        message: 'Your session token is invalid or expired. Please sign in again.',
      },
    });
    return;
  }

  if (!decoded.uid || !decoded.email) {
    res.status(401).json({
      error: {
        code: 'AUTH_INCOMPLETE_CLAIMS',
        message: 'Authenticated account is missing a verified email claim.',
      },
    });
    return;
  }

  try {
    const dbUser = await syncFirebaseUser({
      uid: decoded.uid,
      email: decoded.email,
      emailVerified: Boolean(decoded.email_verified),
      displayName: typeof decoded['name'] === 'string' ? decoded['name'] : null,
      avatarUrl: typeof decoded['picture'] === 'string' ? decoded['picture'] : null,
    });
    req.user = decoded;
    req.dbUser = dbUser;
    next();
  } catch (error) {
    logger.error('Failed to sync authenticated user with PostgreSQL', {
      requestId: req.requestId,
      error: error instanceof Error ? error : new Error('User sync error'),
    });
    res.status(500).json({
      error: {
        code: 'AUTH_SYNC_FAILED',
        message: 'Unable to synchronize user identity. Please try again later.',
      },
    });
  }
};
