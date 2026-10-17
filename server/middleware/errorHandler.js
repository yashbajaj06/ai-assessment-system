const logger = require("../utils/logger");

function notFound(req, res, next) {
  res.status(404).json({ message: `Route not found: ${req.originalUrl}` });
}

// Operational errors (AppError, or anything that already set a deliberate
// statusCode - e.g. "both AI providers failed") are safe to show to the
// client as-is: they were anticipated. Anything else is an unexpected bug -
// it's always logged in full server-side, but in production the client
// only sees a generic message so internals (stack traces, library errors)
// never leak over the wire.
function errorHandler(err, req, res, next) {
  const status = err.statusCode || 500;
  const isOperational = err.isOperational || !!err.statusCode;

  logger.error(`${req.method} ${req.originalUrl} -> ${status}`, {
    message: err.message,
    ...(isOperational ? {} : { stack: err.stack }),
  });

  const clientMessage =
    isOperational || process.env.NODE_ENV !== "production"
      ? err.message || "Something went wrong on the server."
      : "Something went wrong on the server. Please try again.";

  res.status(status).json({ message: clientMessage });
}

module.exports = { notFound, errorHandler };
