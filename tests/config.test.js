import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config/env.js';

describe('loadConfig', () => {
  it('returns sensible defaults when env is empty', () => {
    const config = loadConfig({});
    assert.equal(config.nodeEnv, 'development');
    assert.equal(config.isProduction, false);
    assert.equal(config.port, 3000);
    assert.equal(config.logLevel, 'info');
    assert.equal(config.serviceName, 'containerized-observability-service');
    assert.equal(config.serviceVersion, '1.0.0');
    assert.equal(config.requestIdHeader, 'x-request-id');
    assert.equal(config.shutdownTimeoutMs, 10000);
    assert.equal(Object.isFrozen(config), true);
  });

  it('defaults LOG_LEVEL to silent in test environment', () => {
    const config = loadConfig({ NODE_ENV: 'test' });
    assert.equal(config.logLevel, 'silent');
  });

  it('parses valid overrides accurately', () => {
    const config = loadConfig({
      NODE_ENV: 'production',
      PORT: '8080',
      LOG_LEVEL: 'DEBUG',
      SERVICE_NAME: 'obs-svc',
      SERVICE_VERSION: '2.3.4',
      REQUEST_ID_HEADER: 'X-Correlation-Id',
      SHUTDOWN_TIMEOUT_MS: '5000',
    });

    assert.equal(config.nodeEnv, 'production');
    assert.equal(config.isProduction, true);
    assert.equal(config.port, 8080);
    assert.equal(config.logLevel, 'debug');
    assert.equal(config.serviceName, 'obs-svc');
    assert.equal(config.serviceVersion, '2.3.4');
    assert.equal(config.requestIdHeader, 'x-correlation-id');
    assert.equal(config.shutdownTimeoutMs, 5000);
  });

  it('throws on invalid PORT values', () => {
    assert.throws(() => loadConfig({ PORT: '0' }), /Invalid PORT/);
    assert.throws(() => loadConfig({ PORT: '70000' }), /Invalid PORT/);
    assert.throws(() => loadConfig({ PORT: 'abc' }), /Invalid PORT/);
    assert.throws(() => loadConfig({ PORT: '3000.5' }), /Invalid PORT/);
  });

  it('throws on invalid LOG_LEVEL values', () => {
    assert.throws(() => loadConfig({ LOG_LEVEL: 'verbose' }), /Invalid LOG_LEVEL/);
  });

  it('throws on invalid SHUTDOWN_TIMEOUT_MS values', () => {
    assert.throws(
      () => loadConfig({ SHUTDOWN_TIMEOUT_MS: '50' }),
      /Invalid SHUTDOWN_TIMEOUT_MS/,
    );
    assert.throws(
      () => loadConfig({ SHUTDOWN_TIMEOUT_MS: '200000' }),
      /Invalid SHUTDOWN_TIMEOUT_MS/,
    );
  });
});
