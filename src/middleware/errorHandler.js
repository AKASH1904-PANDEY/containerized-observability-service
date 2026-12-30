/**
 * Terminal 404 handler for unmatched routes.
 */
export function notFoundHandler(req, res) {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: `Route ${req.method} ${req.originalUrl} not found.`,
    },
    requestId: req.id,
  });
}

/**
 * Centralized Express error-handling middleware returning structured JSON payloads.
 *
 * @param {object} options
 * @param {boolean} [options.isProduction=false]
 * @param {ReturnType<import('../services/logger.js').createLogger>} [options.logger]
 */
export function createErrorHandler({ isProduction = false, logger } = {}) {
  return function errorHandler(err, req, res, next) {
    if (res.headersSent) {
      return next(err);
    }

    const isJsonSyntaxError =
      err instanceof SyntaxError && err.status === 400 && 'body' in err;
    const statusCode = isJsonSyntaxError
      ? 400
      : Number.isInteger(err?.statusCode)
        ? err.statusCode
        : Number.isInteger(err?.status)
          ? err.status
          : 500;

    const code = isJsonSyntaxError
      ? 'INVALID_JSON'
      : err?.code || (statusCode >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR');

    const exposeMessage = !isProduction || statusCode < 500;
    const message = isJsonSyntaxError
      ? 'Request body contains invalid JSON.'
      : exposeMessage
        ? err?.message || 'An error occurred.'
        : 'Internal server error.';

    const activeLogger = req.log || logger;
    if (activeLogger) {
      if (statusCode >= 500) {
        activeLogger.error('Unhandled request error', { err, statusCode, code });
      } else {
        activeLogger.warn('Handled request error', { statusCode, code, errorMessage: message });
      }
    }

    const payload = {
      error: {
        code,
        message,
        ...(!isProduction && statusCode >= 500 && err?.stack ? { stack: err.stack } : {}),
      },
      requestId: req.id,
    };

    return res.status(statusCode).json(payload);
  };
}
