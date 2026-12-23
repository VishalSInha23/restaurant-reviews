import { ERROR_CODES, ERROR_HTTP_STATUS, type ErrorCode } from '@restaurants/core';

// An error the service layer raises deliberately. The error handler renders it as
// `{ error: { code, message, fields? } }` with the HTTP status mapped from `code`.
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: ErrorCode;
  readonly fields?: Record<string, string>;

  constructor(code: ErrorCode, message: string, fields?: Record<string, string>) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = ERROR_HTTP_STATUS[code];
    this.fields = fields;
  }
}

export function badRequest(message: string, fields?: Record<string, string>): AppError {
  return new AppError(ERROR_CODES.VALIDATION_ERROR, message, fields);
}

export function unauthenticated(message = 'Authentication required'): AppError {
  return new AppError(ERROR_CODES.UNAUTHENTICATED, message);
}

export function invalidCredentials(): AppError {
  return new AppError(ERROR_CODES.INVALID_CREDENTIALS, 'Invalid email or password');
}

export function forbidden(message = 'Forbidden'): AppError {
  return new AppError(ERROR_CODES.FORBIDDEN, message);
}

export function notFound(message = 'Not found'): AppError {
  return new AppError(ERROR_CODES.NOT_FOUND, message);
}

export function conflict(
  code: ErrorCode,
  message: string,
  fields?: Record<string, string>,
): AppError {
  return new AppError(code, message, fields);
}

export function appError(
  code: ErrorCode,
  message: string,
  fields?: Record<string, string>,
): AppError {
  return new AppError(code, message, fields);
}
