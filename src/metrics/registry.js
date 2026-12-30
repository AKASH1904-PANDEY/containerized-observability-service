import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from 'prom-client';

const DEFAULT_DURATION_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5];

/**
 * Creates an isolated Prometheus metrics registry with default runtime metrics
 * and HTTP RED metrics (Rate, Errors, Duration) plus readiness and in-flight gauges.
 *
 * @param {object} [options]
 * @param {string} [options.serviceName='containerized-observability-service']
 * @param {string} [options.serviceVersion='1.0.0']
 * @param {ReturnType<import('../services/lifecycle.js').createLifecycle>} [options.lifecycle]
 * @param {boolean} [options.registerDefaultMetrics=true]
 */
export function createMetricsRegistry({
  serviceName = 'containerized-observability-service',
  serviceVersion = '1.0.0',
  lifecycle,
  registerDefaultMetrics = true,
} = {}) {
  const register = new Registry();
  register.setDefaultLabels({
    service: serviceName,
    version: serviceVersion,
  });

  if (registerDefaultMetrics) {
    collectDefaultMetrics({ register });
  }

  const httpRequestsTotal = new Counter({
    name: 'http_requests_total',
    help: 'Total number of completed HTTP requests partitioned by method, route, and status code',
    labelNames: ['method', 'route', 'status_code'],
    registers: [register],
  });

  const httpRequestErrorsTotal = new Counter({
    name: 'http_request_errors_total',
    help: 'Total number of HTTP error responses (4xx/5xx) partitioned by method, route, status code, and error type',
    labelNames: ['method', 'route', 'status_code', 'error_type'],
    registers: [register],
  });

  const httpRequestDurationSeconds = new Histogram({
    name: 'http_request_duration_seconds',
    help: 'Duration of HTTP requests in seconds partitioned by method, route, and status code',
    labelNames: ['method', 'route', 'status_code'],
    buckets: DEFAULT_DURATION_BUCKETS,
    registers: [register],
  });

  const httpRequestsInFlight = new Gauge({
    name: 'http_requests_in_flight',
    help: 'Current number of in-flight HTTP requests partitioned by method',
    labelNames: ['method'],
    registers: [register],
  });

  const serviceReadyGauge = lifecycle
    ? new Gauge({
        name: 'service_ready',
        help: 'Indicates whether the service readiness probe reports ready (1) or not ready (0)',
        registers: [register],
        collect() {
          this.set(lifecycle.isReady() ? 1 : 0);
        },
      })
    : null;

  return {
    register,
    contentType: register.contentType,
    httpRequestsTotal,
    httpRequestErrorsTotal,
    httpRequestDurationSeconds,
    httpRequestsInFlight,
    serviceReadyGauge,
    getMetrics() {
      return register.metrics();
    },
  };
}
