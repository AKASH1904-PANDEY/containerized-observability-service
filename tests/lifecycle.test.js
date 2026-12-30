import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createLifecycle } from '../src/services/lifecycle.js';

describe('createLifecycle', () => {
  it('starts in initializing state and transitions to ready', () => {
    const lifecycle = createLifecycle();
    assert.equal(lifecycle.getState(), 'initializing');
    assert.equal(lifecycle.isReady(), false);
    assert.equal(lifecycle.isShuttingDown(), false);

    assert.equal(lifecycle.setReady(true), true);
    assert.equal(lifecycle.getState(), 'ready');
    assert.equal(lifecycle.isReady(), true);
  });

  it('transitions to shutting_down once and prevents flipping back to ready', () => {
    const lifecycle = createLifecycle();
    lifecycle.setReady(true);

    assert.equal(lifecycle.startShutdown(), true);
    assert.equal(lifecycle.isShuttingDown(), true);
    assert.equal(lifecycle.isReady(), false);
    assert.equal(lifecycle.startShutdown(), false);
    assert.equal(lifecycle.setReady(true), false);

    const status = lifecycle.getStatus();
    assert.equal(status.state, 'shutting_down');
    assert.equal(status.ready, false);
    assert.equal(status.shuttingDown, true);
    assert.ok(status.shutdownStartedAt);
    assert.ok(status.uptimeSeconds >= 0);
  });
});
