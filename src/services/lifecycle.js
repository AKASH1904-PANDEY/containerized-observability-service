/**
 * Manages service lifecycle and readiness state for Kubernetes-style probes
 * and graceful shutdown orchestration.
 */
export function createLifecycle({ now = () => new Date() } = {}) {
  const startedAt = now();
  const startedAtHr = process.hrtime.bigint();
  let state = 'initializing';
  let shutdownStartedAt = null;

  return {
    getState() {
      return state;
    },
    isReady() {
      return state === 'ready';
    },
    isShuttingDown() {
      return state === 'shutting_down';
    },
    setReady(ready) {
      if (state === 'shutting_down') {
        return false;
      }
      state = ready ? 'ready' : 'initializing';
      return true;
    },
    startShutdown() {
      if (state === 'shutting_down') {
        return false;
      }
      state = 'shutting_down';
      shutdownStartedAt = now();
      return true;
    },
    getStatus() {
      const elapsedSeconds = Number(process.hrtime.bigint() - startedAtHr) / 1e9;
      return {
        state,
        ready: state === 'ready',
        shuttingDown: state === 'shutting_down',
        startedAt: startedAt.toISOString(),
        shutdownStartedAt: shutdownStartedAt ? shutdownStartedAt.toISOString() : null,
        uptimeSeconds: Number(elapsedSeconds.toFixed(3)),
      };
    },
  };
}
