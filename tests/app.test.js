import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { loadConfig } from '../src/config/env.js';
import { createLogger } from '../src/services/logger.js';
import { createLifecycle } from '../src/services/lifecycle.js';
import { createItemService } from '../src/services/itemService.js';
import { createApp } from '../src/app.js';
import { createShutdownHandler } from '../src/server.js';

async function startTestServer() {
  const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });
  const logger = createLogger({ level: 'silent' });
  const lifecycle = createLifecycle();
  const itemService = createItemService();
  const app = createApp({ config, logger, lifecycle, itemService });
  const server = http.createServer(app);

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  lifecycle.setReady(true);

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  return {
    config,
    logger,
    lifecycle,
    itemService,
    app,
    server,
    baseUrl,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

describe('Express app endpoints and graceful shutdown', () => {
  it('returns service metadata on GET / with generated X-Request-Id', async () => {
    const ctx = await startTestServer();
    try {
      const res = await fetch(`${ctx.baseUrl}/`);
      assert.equal(res.status, 200);
      assert.ok(res.headers.get('x-request-id'));
      assert.equal(res.headers.get('x-powered-by'), null);

      const body = await res.json();
      assert.equal(body.status, 'running');
      assert.equal(body.endpoints.live, '/health/live');
      assert.equal(body.endpoints.ready, '/health/ready');
      assert.equal(body.endpoints.items, '/api/v1/items');
    } finally {
      await ctx.close();
    }
  });

  it('propagates incoming X-Request-Id header and reports health probes accurately', async () => {
    const ctx = await startTestServer();
    try {
      const liveRes = await fetch(`${ctx.baseUrl}/health/live`, {
        headers: { 'X-Request-Id': 'probe-live-001' },
      });
      assert.equal(liveRes.status, 200);
      assert.equal(liveRes.headers.get('x-request-id'), 'probe-live-001');
      assert.equal((await liveRes.json()).status, 'alive');

      const readyRes = await fetch(`${ctx.baseUrl}/health/ready`);
      assert.equal(readyRes.status, 200);
      assert.equal((await readyRes.json()).status, 'ready');

      ctx.lifecycle.startShutdown();
      const drainingRes = await fetch(`${ctx.baseUrl}/health/ready`);
      assert.equal(drainingRes.status, 503);
      const drainingBody = await drainingRes.json();
      assert.equal(drainingBody.status, 'not_ready');
      assert.equal(drainingBody.checks.lifecycle, 'shutting_down');
    } finally {
      await ctx.close();
    }
  });

  it('supports CRUD lifecycle on /api/v1/items and handles validation errors', async () => {
    const ctx = await startTestServer();
    try {
      const listRes = await fetch(`${ctx.baseUrl}/api/v1/items`);
      assert.equal(listRes.status, 200);
      const initialList = await listRes.json();
      assert.ok(initialList.count >= 1);

      const createRes = await fetch(`${ctx.baseUrl}/api/v1/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Prometheus Scrape', description: 'Phase 2 target' }),
      });
      assert.equal(createRes.status, 201);
      const { data: created } = await createRes.json();
      assert.ok(created.id);
      assert.equal(created.name, 'Prometheus Scrape');

      const getRes = await fetch(`${ctx.baseUrl}/api/v1/items/${created.id}`);
      assert.equal(getRes.status, 200);
      assert.equal((await getRes.json()).data.id, created.id);

      const badCreateRes = await fetch(`${ctx.baseUrl}/api/v1/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '' }),
      });
      assert.equal(badCreateRes.status, 400);
      assert.equal((await badCreateRes.json()).error.code, 'VALIDATION_ERROR');

      const invalidJsonRes = await fetch(`${ctx.baseUrl}/api/v1/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{invalid-json',
      });
      assert.equal(invalidJsonRes.status, 400);
      assert.equal((await invalidJsonRes.json()).error.code, 'INVALID_JSON');

      const deleteRes = await fetch(`${ctx.baseUrl}/api/v1/items/${created.id}`, {
        method: 'DELETE',
      });
      assert.equal(deleteRes.status, 204);

      const missingRes = await fetch(`${ctx.baseUrl}/api/v1/items/${created.id}`);
      assert.equal(missingRes.status, 404);
      assert.equal((await missingRes.json()).error.code, 'ITEM_NOT_FOUND');

      const unknownRouteRes = await fetch(`${ctx.baseUrl}/does-not-exist`);
      assert.equal(unknownRouteRes.status, 404);
      assert.equal((await unknownRouteRes.json()).error.code, 'NOT_FOUND');
    } finally {
      await ctx.close();
    }
  });

  it('drains in-flight requests and flips readiness to 503 during shutdown', async () => {
    const logger = createLogger({ level: 'silent' });
    const lifecycle = createLifecycle();
    const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });
    const itemService = createItemService();
    const app = createApp({ config, logger, lifecycle, itemService });

    let releaseSlowRequest;
    const slowRequestStarted = new Promise((resolve) => {
      app._slowHook = resolve;
    });
    const slowServer = http.createServer((req, res) => {
      if (req.url === '/slow') {
        app._slowHook();
        releaseSlowRequest = () => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ drained: true }));
        };
        return;
      }
      app(req, res);
    });

    await new Promise((resolve) => slowServer.listen(0, '127.0.0.1', resolve));
    lifecycle.setReady(true);
    const { port } = slowServer.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    let exitCode = null;
    const shutdown = createShutdownHandler({
      server: slowServer,
      lifecycle,
      logger,
      shutdownTimeoutMs: 2000,
      exit: (code) => {
        exitCode = code;
      },
    });

    const slowFetch = fetch(`${baseUrl}/slow`);
    await slowRequestStarted;

    const shutdownPromise = shutdown('SIGTERM');
    assert.equal(lifecycle.isReady(), false);
    assert.equal(lifecycle.isShuttingDown(), true);

    releaseSlowRequest();
    const slowRes = await slowFetch;
    assert.equal(slowRes.status, 200);
    assert.deepEqual(await slowRes.json(), { drained: true });

    const resultCode = await shutdownPromise;
    assert.equal(resultCode, 0);
    assert.equal(exitCode, 0);
  });
});
