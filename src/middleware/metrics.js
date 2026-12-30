/**
 * Captures req.baseUrl while inside a mounted Express router so error responses
 * handled outside the router still record the full route prefix in metrics.
 */
export function preserveBaseUrl(req, _res, next) {
  if (req.baseUrl) {
    req.matchedBaseUrl = req.baseUrl;
  }
  next();
}

/**
 * Derives a low-cardinality route label from an Express request.
 * Uses matched route patterns instead of raw URLs to prevent metric cardinality explosion.
 *
 * @param {import('express').Request} req
 * @returns {string}
 */
export function resolveRouteLabel(req) {
  if (!req.route || typeof req.route.path !== 'string') {
    return 'unmatched';
  }

  const baseUrl = req.matchedBaseUrl || req.baseUrl || '';
  const routePath = req.route.path;
  const combined = `${baseUrl}${routePath}`;

  if (combined === '/' || combined === '') {
    return '/';
  }

  return combined.replace(/\/+$/, '') || '/';
}

/**
 * Middleware recording HTTP RED metrics (Rate, Errors, Duration) and in-flight gauge.
 *
 * @param {object} options
 * @param {ReturnType<import('../metrics/registry.js').createMetricsRegistry>} options.metrics
 */
export function metricsMiddleware({ metrics }) {
  return function httpMetrics(req, res, next) {
    const method = req.method.toUpperCase();
    const startHr = process.hrtime.bigint();
    let inFlightReleased = false;

    metrics.httpRequestsInFlight.inc({ method });

    const releaseInFlight = () => {
      if (inFlightReleased) {
        return;
      }
      inFlightReleased = true;
      metrics.httpRequestsInFlight.dec({ method });
    };

    res.on('finish', () => {
      releaseInFlight();

      const durationSeconds = Number(process.hrtime.bigint() - startHr) / 1e9;
      const route = resolveRouteLabel(req);
      const statusCode = res.statusCode;
      const statusLabel = String(statusCode);

      metrics.httpRequestsTotal.inc({
        method,
        route,
        status_code: statusLabel,
      });

      metrics.httpRequestDurationSeconds.observe(
        {
          method,
          route,
          status_code: statusLabel,
        },
        durationSeconds,
      );

      if (statusCode >= 400) {
        metrics.httpRequestErrorsTotal.inc({
          method,
          route,
          status_code: statusLabel,
          error_type: statusCode >= 500 ? 'server' : 'client',
        });
      }
    });

    res.on('close', releaseInFlight);

    next();
  };
}
