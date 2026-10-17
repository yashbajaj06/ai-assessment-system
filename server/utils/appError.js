/**
 * A deliberate, expected failure (bad input, not found, unauthorized, etc.)
 * as opposed to a bug. errorHandler.js uses isOperational to decide whether
 * it's safe to show the message to the client as-is, or whether to hide
 * the real details behind a generic message in production.
 */
class AppError extends Error {
  constructor(message, statusCode) {
    super(message);
    this.statusCode = statusCode;
    this.status = `${statusCode}`.startsWith("4") ? "fail" : "error";
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

module.exports = AppError;
