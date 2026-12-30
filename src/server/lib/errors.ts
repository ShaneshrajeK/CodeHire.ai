import type { NextFunction, Request, Response } from 'express';
import { logger } from './logger.ts';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface RequestWithId extends Request {
  requestId?: string;
}

export function errorHandler(
  err: unknown,
  req: RequestWithId,
  res: Response,
  _next: NextFunction,
): void {
  const requestId = req.requestId;

  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      logger.error('Handled server error', {
        requestId,
        code: err.code,
        statusCode: err.statusCode,
        path: req.path,
        error: err,
      });
    }
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(requestId ? { requestId } : {}),
      },
    });
    return;
  }

  logger.error('Unhandled server error', {
    requestId,
    path: req.path,
    error: err instanceof Error ? err : new Error('Unknown error'),
  });

  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected server error occurred.',
      ...(requestId ? { requestId } : {}),
    },
  });
}
