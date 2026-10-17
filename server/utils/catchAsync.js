/**
 * Wraps an async route handler so a rejected promise is forwarded to
 * Express's error-handling middleware automatically, instead of every
 * controller needing its own try/catch { next(err) } boilerplate.
 * New routes should use this; existing routes keep their explicit
 * try/catch, which is an equally valid pattern already in place.
 */
function catchAsync(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

module.exports = catchAsync;
