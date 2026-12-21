export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHENTICATED"
  | "INVALID_CREDENTIALS"
  | "EMAIL_TAKEN"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "RATE_LIMITED"
  | "DISH_NOT_ALLOWED"
  | "DISH_UNAVAILABLE"
  | "RESTAURANT_CLOSED"
  | "RESTAURANT_MISMATCH"
  | "OUT_OF_DELIVERY_AREA"
  | "CART_EMPTY"
  | "CART_INVALID"
  | "MAX_TOTAL_EXCEEDED"
  | "CONFIRMATION_NOT_FOUND"
  | "CONFIRMATION_EXPIRED"
  | "CONFIRMATION_CONSUMED"
  | "CONFIRMATION_STALE"
  | "APPROVAL_REQUIRED"
  | "APPROVAL_MISMATCH"
  | "ORDER_NOT_CANCELLABLE"
  | "CONFLICT"
  | "UPSTREAM_ERROR"
  | "INTERNAL";

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  EMAIL_TAKEN: 409,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  RATE_LIMITED: 429,
  DISH_NOT_ALLOWED: 422,
  DISH_UNAVAILABLE: 409,
  RESTAURANT_CLOSED: 409,
  RESTAURANT_MISMATCH: 409,
  OUT_OF_DELIVERY_AREA: 422,
  CART_EMPTY: 422,
  CART_INVALID: 422,
  MAX_TOTAL_EXCEEDED: 422,
  // Deliberately also used for another user's confirmation, so existence never leaks.
  CONFIRMATION_NOT_FOUND: 404,
  CONFIRMATION_EXPIRED: 410,
  CONFIRMATION_CONSUMED: 409,
  CONFIRMATION_STALE: 409,
  APPROVAL_REQUIRED: 403,
  APPROVAL_MISMATCH: 409,
  ORDER_NOT_CANCELLABLE: 409,
  CONFLICT: 409,
  UPSTREAM_ERROR: 502,
  INTERNAL: 500,
};

export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "AppError";
    this.status = STATUS[code] ?? 500;
  }
  toJSON() {
    return { error: { code: this.code, message: this.message, ...(this.details ? { details: this.details } : {}) } };
  }
}
