import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

export interface ErrorDetail {
  path: string;
  message: string;
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details: ErrorDetail[];

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details: ErrorDetail[] = [],
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function formatErrorResponse(
  code: string,
  message: string,
  details: ErrorDetail[] = [],
) {
  return {
    error: {
      code,
      message,
      details,
    },
  };
}

export function notFoundHandler(_req: Request, res: Response): void {
  res
    .status(404)
    .json(formatErrorResponse('NOT_FOUND', 'Endpoint not found', []));
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof AppError) {
    res
      .status(err.statusCode)
      .json(formatErrorResponse(err.code, err.message, err.details));
    return;
  }

  if (err instanceof ZodError) {
    const details: ErrorDetail[] = err.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
    const firstMessage = details[0]?.message ?? 'Invalid request data';
    res
      .status(400)
      .json(formatErrorResponse('VALIDATION_ERROR', firstMessage, details));
    return;
  }

  if (err instanceof SyntaxError && 'status' in err && err.status === 400) {
    res
      .status(400)
      .json(
        formatErrorResponse('INVALID_JSON', 'Malformed JSON request body', []),
      );
    return;
  }

  console.error('Unhandled error:', err);
  res
    .status(500)
    .json(
      formatErrorResponse('INTERNAL_ERROR', 'Internal server error', []),
    );
}
