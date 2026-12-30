import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createLogger } from '../src/services/logger.js';

function createBufferStream() {
  const lines = [];
  return {
    lines,
    write(chunk) {
      lines.push(String(chunk));
    },
  };
}

describe('createLogger', () => {
  it('writes single-line structured JSON to stdout for info and stderr for warn/error', () => {
    const stdout = createBufferStream();
    const stderr = createBufferStream();
    const logger = createLogger({
      level: 'info',
      service: 'test-svc',
      version: '0.1.0',
      stdout,
      stderr,
    });

    logger.info('started', { port: 3000 });
    logger.warn('high latency', { durationMs: 450 });
    logger.error('boom', { code: 'E_FAIL' });

    assert.equal(stdout.lines.length, 1);
    assert.equal(stderr.lines.length, 2);

    const infoEntry = JSON.parse(stdout.lines[0]);
    assert.equal(infoEntry.level, 'info');
    assert.equal(infoEntry.service, 'test-svc');
    assert.equal(infoEntry.version, '0.1.0');
    assert.equal(infoEntry.message, 'started');
    assert.equal(infoEntry.port, 3000);
    assert.ok(!Number.isNaN(Date.parse(infoEntry.timestamp)));

    const warnEntry = JSON.parse(stderr.lines[0]);
    assert.equal(warnEntry.level, 'warn');
    assert.equal(warnEntry.durationMs, 450);

    const errorEntry = JSON.parse(stderr.lines[1]);
    assert.equal(errorEntry.level, 'error');
    assert.equal(errorEntry.code, 'E_FAIL');
  });

  it('filters log entries below configured threshold', () => {
    const stdout = createBufferStream();
    const stderr = createBufferStream();
    const logger = createLogger({ level: 'warn', stdout, stderr });

    logger.debug('debug msg');
    logger.info('info msg');
    logger.warn('warn msg');

    assert.equal(stdout.lines.length, 0);
    assert.equal(stderr.lines.length, 1);
  });

  it('propagates bindings in child loggers and serializes Error instances', () => {
    const stdout = createBufferStream();
    const stderr = createBufferStream();
    const logger = createLogger({ level: 'debug', stdout, stderr });
    const reqLogger = logger.child({ requestId: 'req-123' });

    const err = new Error('connection reset');
    err.code = 'ECONNRESET';
    reqLogger.error('request failed', { err });

    assert.equal(stderr.lines.length, 1);
    const entry = JSON.parse(stderr.lines[0]);
    assert.equal(entry.requestId, 'req-123');
    assert.equal(entry.err.name, 'Error');
    assert.equal(entry.err.message, 'connection reset');
    assert.equal(entry.err.code, 'ECONNRESET');
    assert.ok(typeof entry.err.stack === 'string');
  });
});
