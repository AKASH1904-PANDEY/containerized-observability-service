import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createMetricsRegistry } from '../src/metrics/registry.js';
import { metricsMiddleware, resolveRouteLabel } from '../src/middleware/metrics.js';
import { createLifecycle } from '../src/services/lifecycle.js';

describe('createMetricsRegistry', () => {
  it('creates isolated registries with default service labels', async () => {
    const first = createMetricsRegistry({
      serviceName: 'svc-a',
      serviceVersion: '1.0.0',
      registerDefaultMetrics: false,
    });
    const second = createMetricsRegistry({
      serviceName: 'svc-b',
      serviceVersion: '2.0.0',
      registerDefaultMetrics: false,
    });

    first.httpRequestsTotal.inc({ method: 'GET', route: '/health/live', status_code: '200' });

    const firstOutput = await first.getMetrics();
    const secondOutput = await second.getMetrics();

    assert.match(firstOutput, /http_requests_total\{[^}]*service="svc-a"[^}]*\} 1/);
    assert.doesNotMatch(secondOutput, /service="svc-a"/);
  });

  it('tracks lifecycle readiness through the service_ready gauge', async () => {
    const lifecycle = createLifecycle();
    const metrics = createMetricsRegistry({
      serviceName: 'ready-svc',
      lifecycle,
      registerDefaultMetrics: false,
    });

    assert.match(await metrics.getMetrics(), /service_ready\{[^}]*\} 0/);

    lifecycle.setReady(true);
    assert.match(await metrics.getMetrics(), /service_ready\{[^}]*\} 1/);

    lifecycle.startShutdown();
    assert.match(await metrics.getMetrics(), /service_ready\{[^}]*\} 0/);
  });
});

describe('resolveRouteLabel', () => {
  it('normalizes matched parameterized routes and strips trailing slashes', () => {
    assert.equal(resolveRouteLabel({ baseUrl: '', route: { path: '/' } }), '/');
    assert.equal(
      resolveRouteLabel({ baseUrl: '/api/v1/items', route: { path: '/' } }),
      '/api/v1/items',
    );
    assert.equal(
      resolveRouteLabel({ baseUrl: '/api/v1/items', route: { path: '/:id' } }),
      '/api/v1/items/:id',
    );
    assert.equal(
      resolveRouteLabel({ baseUrl: '/health', route: { path: '/ready/' } }),
      '/health/ready',
    );
  });

  it('returns unmatched when no Express route matched to avoid cardinality explosion', () => {
    assert.equal(resolveRouteLabel({ originalUrl: '/random/path/123' }), 'unmatched');
    assert.equal(resolveRouteLabel({ baseUrl: '', route: {} }), 'unmatched');
  });
});

describe('metricsMiddleware', () => {
  it('releases in-flight gauge once on aborted client close without finish', async () => {
    const metrics = createMetricsRegistry({ registerDefaultMetrics: false });
    const middleware = metricsMiddleware({ metrics });
    const req = { method: 'GET', baseUrl: '/health', route: { path: '/live' } };
    const res = new EventEmitter();
    res.statusCode = 200;

    middleware(req, res, () => {});
    const duringOutput = await metrics.getMetrics();
    assert.match(duringOutput, /http_requests_in_flight\{[^}]*method="GET"[^}]*\} 1/);

    res.emit('close');
    res.emit('close');

    const afterOutput = await metrics.getMetrics();
    assert.match(afterOutput, /http_requests_in_flight\{[^}]*method="GET"[^}]*\} 0/);
  });

  it('records client and server errors with distinct error_type labels', async () => {
    const metrics = createMetricsRegistry({ registerDefaultMetrics: false });
    const middleware = metricsMiddleware({ metrics });

    for (const statusCode of [400, 503]) {
      const req = { method: 'POST', baseUrl: '/api/v1/items', route: { path: '/' } };
      const res = new EventEmitter();
      res.statusCode = statusCode;
      middleware(req, res, () => {});
      res.emit('finish');
      res.emit('close');
    }

    const output = await metrics.getMetrics();
    assert.match(
      output,
      /http_request_errors_total\{[^}]*method="POST",route="\/api\/v1\/items",status_code="400",error_type="client"[^}]*\} 1/,
    );
    assert.match(
      output,
      /http_request_errors_total\{[^}]*method="POST",route="\/api\/v1\/items",status_code="503",error_type="server"[^}]*\} 1/,
    );
  });
});
