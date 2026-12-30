const QUIET_PATHS = new Set(['/health/live', '/health/ready', '/metrics']);

/**
 * Middleware that attaches a correlation-scoped child logger to req.log
 * and emits a structured JSON completion log for every HTTP response.
 *
 * @param {object} options
 * @param {ReturnType<import('../services/logger.js').createLogger>} options.logger
 */
export function requestLoggerMiddleware({ logger }) {
  return function requestLogger(req, res, next) {
    const startHr = process.hrtime.bigint();
    req.log = logger.child({ requestId: req.id });

    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startHr) / 1e6;
      const statusCode = res.statusCode;
      const contentLengthHeader = res.getHeader('content-length');
      const path = req.originalUrl ? req.originalUrl.split('?')[0] : req.path;

      const meta = {
        method: req.method,
        path,
        statusCode,
        durationMs: Number(durationMs.toFixed(3)),
        contentLength:
          contentLengthHeader !== undefined ? Number(contentLengthHeader) : undefined,
        userAgent: req.get('user-agent'),
        remoteAddress: req.ip,
      };

      if (statusCode >= 500) {
        req.log.error('HTTP request failed', meta);
      } else if (statusCode >= 400) {
        req.log.warn('HTTP request client error', meta);
      } else if (QUIET_PATHS.has(path)) {
        req.log.debug('HTTP probe completed', meta);
      } else {
        req.log.info('HTTP request completed', meta);
      }
    });

    next();
  };
}
