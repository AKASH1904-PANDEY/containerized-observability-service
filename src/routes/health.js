import { Router } from 'express';

/**
 * Creates Kubernetes-style health probe routes:
 * - GET /health/live: confirms the process event loop is responsive.
 * - GET /health/ready: confirms the service can accept traffic (returns 503 during startup/shutdown).
 *
 * @param {object} options
 * @param {object} options.config
 * @param {ReturnType<import('../services/lifecycle.js').createLifecycle>} options.lifecycle
 */
export function createHealthRouter({ config, lifecycle }) {
  const router = Router();

  router.get('/live', (_req, res) => {
    const status = lifecycle.getStatus();
    res.status(200).json({
      status: 'alive',
      service: config.serviceName,
      version: config.serviceVersion,
      uptimeSeconds: status.uptimeSeconds,
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/ready', (_req, res) => {
    const status = lifecycle.getStatus();
    const isReady = status.ready;

    res.status(isReady ? 200 : 503).json({
      status: isReady ? 'ready' : 'not_ready',
      service: config.serviceName,
      version: config.serviceVersion,
      checks: {
        lifecycle: status.state,
      },
      uptimeSeconds: status.uptimeSeconds,
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}
