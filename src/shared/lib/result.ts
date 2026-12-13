export type Result<T, E = DomainError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export type DomainErrorCode =
  | 'OUT_OF_STOCK'
  | 'SHOP_CLOSED'
  | 'MIN_ORDER_NOT_MET'
  | 'INVALID_STATUS_TRANSITION'
  | 'OUT_OF_DELIVERY_RANGE'
  | 'ELIGIBILITY_FAILED'
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'UNAUTHORIZED'
  | 'NETWORK_ERROR'
  | 'GEO_PERMISSION_ERROR'
  | 'DATABASE_ERROR'
  | 'UNKNOWN_ERROR';

export interface DomainErrorOptions {
  readonly code: DomainErrorCode;
  readonly message: string;
  readonly cause?: unknown;
  readonly sqlState?: string;
  readonly details?: string;
}

export class DomainError extends Error {
  public readonly code: DomainErrorCode;
  public readonly sqlState?: string;
  public readonly details?: string;

  constructor(options: DomainErrorOptions) {
    super(options.message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'DomainError';
    this.code = options.code;
    this.sqlState = options.sqlState;
    this.details = options.details;
  }
}

export class OutOfStockError extends DomainError {
  constructor(message: string, cause?: unknown) {
    super({ code: 'OUT_OF_STOCK', message, sqlState: 'P0001', cause });
    this.name = 'OutOfStockError';
  }
}

export class ShopClosedError extends DomainError {
  constructor(message: string, cause?: unknown) {
    super({ code: 'SHOP_CLOSED', message, sqlState: 'P0002', cause });
    this.name = 'ShopClosedError';
  }
}

export class MinOrderError extends DomainError {
  constructor(message: string, cause?: unknown) {
    super({ code: 'MIN_ORDER_NOT_MET', message, sqlState: 'P0003', cause });
    this.name = 'MinOrderError';
  }
}

export class InvalidStatusTransitionError extends DomainError {
  constructor(message: string, cause?: unknown) {
    super({ code: 'INVALID_STATUS_TRANSITION', message, sqlState: 'P0004', cause });
    this.name = 'InvalidStatusTransitionError';
  }
}

export class OutOfDeliveryRangeError extends DomainError {
  constructor(message: string, cause?: unknown) {
    super({ code: 'OUT_OF_DELIVERY_RANGE', message, sqlState: 'P0005', cause });
    this.name = 'OutOfDeliveryRangeError';
  }
}

/**
 * SEC-05 server-side eligibility rejection. The SQLSTATE identifies the exact
 * reason: P0016 outside area, P0017 outside hours, P0018 hub paused,
 * P0019 weak GPS fix, P0020 no hub configured for the town.
 */
export class EligibilityError extends DomainError {
  constructor(message: string, sqlState: string, cause?: unknown) {
    super({ code: 'ELIGIBILITY_FAILED', message, sqlState, cause });
    this.name = 'EligibilityError';
  }
}

export class ValidationError extends DomainError {
  constructor(message: string, details?: string, cause?: unknown) {
    super({ code: 'VALIDATION_ERROR', message, details, cause });
    this.name = 'ValidationError';
  }
}

export class NotFoundError extends DomainError {
  constructor(message: string, cause?: unknown) {
    super({ code: 'NOT_FOUND', message, cause });
    this.name = 'NotFoundError';
  }
}

export class UnauthorizedError extends DomainError {
  constructor(message: string, cause?: unknown) {
    super({ code: 'UNAUTHORIZED', message, sqlState: '42501', cause });
    this.name = 'UnauthorizedError';
  }
}

export class NetworkError extends DomainError {
  constructor(message: string, cause?: unknown) {
    super({ code: 'NETWORK_ERROR', message, cause });
    this.name = 'NetworkError';
  }
}

export class GeoPermissionError extends DomainError {
  constructor(message: string, cause?: unknown) {
    super({ code: 'GEO_PERMISSION_ERROR', message, cause });
    this.name = 'GeoPermissionError';
  }
}

export class DatabaseError extends DomainError {
  constructor(message: string, sqlState?: string, details?: string, cause?: unknown) {
    super({ code: 'DATABASE_ERROR', message, sqlState, details, cause });
    this.name = 'DatabaseError';
  }
}

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}

export function isOk<T, E>(result: Result<T, E>): result is { readonly ok: true; readonly value: T } {
  return result.ok;
}

export function isErr<T, E>(result: Result<T, E>): result is { readonly ok: false; readonly error: E } {
  return !result.ok;
}

export function unwrapOr<T, E>(result: Result<T, E>, fallback: T): T {
  return result.ok ? result.value : fallback;
}

export interface PostgrestLikeError {
  readonly code?: string;
  readonly message: string;
  readonly details?: string | null;
  readonly hint?: string | null;
}

export function mapPostgrestError(error: PostgrestLikeError | null | undefined, context?: string): DomainError {
  if (!error) {
    return new DomainError({
      code: 'UNKNOWN_ERROR',
      message: context ? `${context}: Unknown error` : 'Unknown backend error',
    });
  }

  const sqlState = error.code ?? '';
  const message = error.message || 'Database operation failed';
  const details = error.details ?? undefined;

  switch (sqlState) {
    case 'P0001':
      return new OutOfStockError(message, error);
    case 'P0002':
      return new ShopClosedError(message, error);
    case 'P0003':
      return new MinOrderError(message, error);
    case 'P0004':
      return new InvalidStatusTransitionError(message, error);
    case 'P0005':
      return new OutOfDeliveryRangeError(message, error);
    case 'P0016': // outside delivery area
    case 'P0017': // outside operating hours
    case 'P0018': // hub paused
    case 'P0019': // weak GPS fix
    case 'P0020': // no hub for this town
      return new EligibilityError(message, sqlState, error);
    case '22023':
    case '23514':
      return new ValidationError(message, details, error);
    case '42501':
      return new UnauthorizedError(message, error);
    case 'PGRST116':
      return new NotFoundError(context ? `${context} not found` : 'Requested record not found', error);
    default: {
      if (
        message.toLowerCase().includes('fetch') ||
        message.toLowerCase().includes('network') ||
        message.toLowerCase().includes('failed to fetch')
      ) {
        return new NetworkError('Unable to reach server. Please check your internet connection.', error);
      }
      return new DatabaseError(message, sqlState || undefined, details, error);
    }
  }
}
