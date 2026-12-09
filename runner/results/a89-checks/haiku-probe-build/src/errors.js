'use strict';

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

module.exports = {
  ApiError,
  validation: (m) => new ApiError(400, 'VALIDATION_ERROR', m),
  notFound: (m) => new ApiError(404, 'NOT_FOUND', m),
  invalidState: (m) => new ApiError(409, 'INVALID_STATE', m),
  frozen: (m) => new ApiError(423, 'ACCOUNT_FROZEN', m),
  currencyMismatch: (m) => new ApiError(422, 'CURRENCY_MISMATCH', m),
  limitExceeded: (m) => new ApiError(422, 'LIMIT_EXCEEDED', m),
  insufficientFunds: (m) => new ApiError(422, 'INSUFFICIENT_FUNDS', m),
  idempotencyConflict: (m) => new ApiError(409, 'IDEMPOTENCY_CONFLICT', m),
};
