import crypto from 'node:crypto';
import { NextFunction, Request, Response } from 'express';
import { AppError } from './errorHandler';

function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function requireApiKey(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const configuredKey = process.env.API_KEY;
  if (!configuredKey) {
    next(
      new AppError(
        500,
        'SERVER_MISCONFIGURED',
        'API_KEY is not configured on the server',
      ),
    );
    return;
  }

  const providedKey = req.header('X-API-Key');
  if (!providedKey || !safeCompare(providedKey, configuredKey)) {
    next(
      new AppError(
        401,
        'UNAUTHORIZED',
        'Missing or invalid X-API-Key header',
      ),
    );
    return;
  }

  next();
}
