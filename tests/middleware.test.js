import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { requestIdMiddleware } from '../src/middleware/requestId.js';
import { createErrorHandler, notFoundHandler } from '../src/middleware/errorHandler.js';

function createMockRes() {
  const headers = new Map();
  return {
    statusCode: 200,
    headersSent: false,
    body: null,
    setHeader(name, value) {
      headers.set(name.toLowerCase(), value);
    },
    getHeader(name) {
      return headers.get(name.toLowerCase());
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      this.headersSent = true;
      return this;
    },
  };
}

describe('requestIdMiddleware', () => {
  it('reuses valid incoming X-Request-Id header', () => {
    const middleware = requestIdMiddleware();
    const req = { get: (name) => (name === 'x-request-id' ? 'trace-abc_123:9' : undefined) };
    const res = createMockRes();
    let calledNext = false;

    middleware(req, res, () => {
      calledNext = true;
    });

    assert.equal(calledNext, true);
    assert.equal(req.id, 'trace-abc_123:9');
    assert.equal(res.getHeader('x-request-id'), 'trace-abc_123:9');
  });

  it('replaces missing or unsafe X-Request-Id values with a UUID', () => {
    const middleware = requestIdMiddleware();
    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

    for (const badValue of [undefined, '', 'bad\nid', 'x'.repeat(200), 'space here']) {
      const req = { get: () => badValue };
      const res = createMockRes();
      middleware(req, res, () => {});
      assert.match(req.id, uuidPattern);
      assert.equal(res.getHeader('x-request-id'), req.id);
    }
  });
});

describe('errorHandler and notFoundHandler', () => {
  it('returns structured 404 payload with requestId', () => {
    const req = { method: 'GET', originalUrl: '/missing', id: 'req-404' };
    const res = createMockRes();
    notFoundHandler(req, res);

    assert.equal(res.statusCode, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
    assert.equal(res.body.requestId, 'req-404');
  });

  it('hides internal error messages and stack traces in production', () => {
    const handler = createErrorHandler({ isProduction: true });
    const req = { id: 'req-500' };
    const res = createMockRes();
    handler(new Error('sensitive db password'), req, res, () => {});

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.error.code, 'INTERNAL_ERROR');
    assert.equal(res.body.error.message, 'Internal server error.');
    assert.equal(res.body.error.stack, undefined);
    assert.equal(res.body.requestId, 'req-500');
  });

  it('exposes stack trace for 500 errors outside production', () => {
    const handler = createErrorHandler({ isProduction: false });
    const req = { id: 'req-dev' };
    const res = createMockRes();
    handler(new Error('debug failure'), req, res, () => {});

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.error.message, 'debug failure');
    assert.ok(typeof res.body.error.stack === 'string');
  });
});
