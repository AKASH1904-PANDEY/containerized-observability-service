import { Router } from 'express';

/**
 * Exposes the Prometheus scrape endpoint (/metrics) in standard text exposition format.
 *
 * @param {object} options
 * @param {ReturnType<import('../metrics/registry.js').createMetricsRegistry>} options.metrics
 */
export function createMetricsRouter({ metrics }) {
  const router = Router();

  router.get('/', async (_req, res) => {
    const body = await metrics.getMetrics();
    res.setHeader('Content-Type', metrics.contentType);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).send(body);
  });

  return router;
}
