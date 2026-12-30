import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { loadConfig } from '../src/config/env.js';
import { createLogger } from '../src/services/logger.js';
import { createLifecycle } from '../src/services/lifecycle.js';
import { createItemService } from '../src/services/itemService.js';
import { createMetricsRegistry } from '../src/metrics/registry.js';
import { createApp } from '../src/app.js';

async function startObservableServer() {
  const config = loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    SERVICE_NAME: 'obs-integration-svc',
    SERVICE_VERSION: '1.2.3',
  });
  const logger = createLogger({ level: 'silent' });
  const lifecycle = createLifecycle();
  const itemService = createItemService();
  const metrics = createMetricsRegistry({
    serviceName: config.serviceName,
    serviceVersion: config.serviceVersion,
    lifecycle,
  });

  const app = createApp({ config, logger, lifecycle, itemService, metrics });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  return {
    baseUrl,
    lifecycle,
    metrics,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

function getMetricValue(prometheusText, metricLinePattern) {
  const match = prometheusText.match(metricLinePattern);
  return match ? Number(match[1]) : null;
}

describe('Observability integration (health probes + Prometheus /metrics)', () => {
  it('exposes probe codes, Prometheus format, default metrics, and RED metrics per route', async () => {
    const ctx = await startObservableServer();
    try {
      // Initializing state: live is 200, ready is 503
      const initLive = await fetch(`${ctx.baseUrl}/health/live`);
      assert.equal(initLive.status, 200);
      const initReady = await fetch(`${ctx.baseUrl}/health/ready`);
      assert.equal(initReady.status, 503);

      // Flip to ready
      ctx.lifecycle.setReady(true);
      const okReady = await fetch(`${ctx.baseUrl}/health/ready`);
      assert.equal(okReady.status, 200);

      // Root advertises /metrics
      const rootRes = await fetch(`${ctx.baseUrl}/`);
      assert.equal(rootRes.status, 200);
      assert.equal((await rootRes.json()).endpoints.metrics, '/metrics');

      // Generate API traffic including success, validation error, item 404, and unmatched 404
      assert.equal((await fetch(`${ctx.baseUrl}/api/v1/items`)).status, 200);
      const createRes = await fetch(`${ctx.baseUrl}/api/v1/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Metric Item', description: 'Integration test' }),
      });
      assert.equal(createRes.status, 201);
      const { data: created } = await createRes.json();

      assert.equal((await fetch(`${ctx.baseUrl}/api/v1/items/${created.id}`)).status, 200);
      assert.equal((await fetch(`${ctx.baseUrl}/api/v1/items/does-not-exist`)).status, 404);
      assert.equal(
        (
          await fetch(`${ctx.baseUrl}/api/v1/items`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: '' }),
          })
        ).status,
        400,
      );
      assert.equal((await fetch(`${ctx.baseUrl}/unknown/probe/99999`)).status, 404);

      // Scrape /metrics
      const metricsRes = await fetch(`${ctx.baseUrl}/metrics`);
      assert.equal(metricsRes.status, 200);
      assert.match(metricsRes.headers.get('content-type') || '', /text\/plain/);
      assert.equal(metricsRes.headers.get('cache-control'), 'no-store');

      const body = await metricsRes.text();

      // Default Node/process metrics and HELP/TYPE metadata
      assert.match(body, /^# HELP http_requests_total /m);
      assert.match(body, /^# TYPE http_request_duration_seconds histogram$/m);
      assert.match(body, /^nodejs_version_info\{/m);

      // Default labels attached
      assert.match(body, /service="obs-integration-svc",version="1\.2\.3"/);

      // RED: Rate counters per normalized route, method, and status_code
      assert.equal(
        getMetricValue(
          body,
          /^http_requests_total\{[^}]*method="GET",route="\/health\/live",status_code="200"[^}]*\} (\d+(?:\.\d+)?)$/m,
        ),
        1,
      );
      assert.equal(
        getMetricValue(
          body,
          /^http_requests_total\{[^}]*method="GET",route="\/health\/ready",status_code="503"[^}]*\} (\d+(?:\.\d+)?)$/m,
        ),
        1,
      );
      assert.equal(
        getMetricValue(
          body,
          /^http_requests_total\{[^}]*method="GET",route="\/health\/ready",status_code="200"[^}]*\} (\d+(?:\.\d+)?)$/m,
        ),
        1,
      );
      assert.equal(
        getMetricValue(
          body,
          /^http_requests_total\{[^}]*method="GET",route="\/api\/v1\/items\/:id",status_code="200"[^}]*\} (\d+(?:\.\d+)?)$/m,
        ),
        1,
      );
      assert.equal(
        getMetricValue(
          body,
          /^http_requests_total\{[^}]*method="GET",route="\/api\/v1\/items\/:id",status_code="404"[^}]*\} (\d+(?:\.\d+)?)$/m,
        ),
        1,
      );
      assert.equal(
        getMetricValue(
          body,
          /^http_requests_total\{[^}]*method="GET",route="unmatched",status_code="404"[^}]*\} (\d+(?:\.\d+)?)$/m,
        ),
        1,
      );

      // Cardinality guard: raw IDs and arbitrary paths must NOT appear as route labels
      assert.doesNotMatch(body, new RegExp(`route="/api/v1/items/${created.id}"`));
      assert.doesNotMatch(body, /route="\/unknown\/probe\/99999"/);

      // RED: Errors counter
      assert.equal(
        getMetricValue(
          body,
          /^http_request_errors_total\{[^}]*method="POST",route="\/api\/v1\/items",status_code="400",error_type="client"[^}]*\} (\d+(?:\.\d+)?)$/m,
        ),
        1,
      );
      assert.equal(
        getMetricValue(
          body,
          /^http_request_errors_total\{[^}]*method="GET",route="\/api\/v1\/items\/:id",status_code="404",error_type="client"[^}]*\} (\d+(?:\.\d+)?)$/m,
        ),
        1,
      );
      assert.equal(
        getMetricValue(
          body,
          /^http_request_errors_total\{[^}]*method="GET",route="\/health\/ready",status_code="503",error_type="server"[^}]*\} (\d+(?:\.\d+)?)$/m,
        ),
        1,
      );

      // RED: Duration histogram series
      assert.match(
        body,
        /^http_request_duration_seconds_bucket\{(?=[^}]*le="\+Inf")(?=[^}]*method="GET")(?=[^}]*route="\/api\/v1\/items")(?=[^}]*status_code="200")[^}]*\} 1$/m,
      );
      assert.match(
        body,
        /^http_request_duration_seconds_count\{[^}]*method="GET",route="\/api\/v1\/items",status_code="200"[^}]*\} 1$/m,
      );
      assert.match(
        body,
        /^http_request_duration_seconds_sum\{[^}]*method="GET",route="\/api\/v1\/items",status_code="200"[^}]*\} \d+(?:\.\d+)?(?:e[+-]\d+)?$/m,
      );

      // Readiness gauge is 1 while ready
      assert.equal(getMetricValue(body, /^service_ready\{[^}]*\} (\d+)$/m), 1);

      // Flip to shutting_down and verify both /health/ready and service_ready gauge
      ctx.lifecycle.startShutdown();
      assert.equal((await fetch(`${ctx.baseUrl}/health/ready`)).status, 503);

      const shutdownMetrics = await (await fetch(`${ctx.baseUrl}/metrics`)).text();
      assert.equal(getMetricValue(shutdownMetrics, /^service_ready\{[^}]*\} (\d+)$/m), 0);
    } finally {
      await ctx.close();
    }
  });
});
