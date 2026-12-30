import express from 'express';
import { requestIdMiddleware } from './middleware/requestId.js';
import { requestLoggerMiddleware } from './middleware/requestLogger.js';
import { metricsMiddleware, preserveBaseUrl } from './middleware/metrics.js';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createHealthRouter } from './routes/health.js';
import { createItemsRouter } from './routes/items.js';
import { createMetricsRouter } from './routes/metrics.js';

/**
 * Builds and configures the Express application with injectable dependencies
 * for clean unit and integration testing.
 *
 * @param {object} options
 * @param {object} options.config
 * @param {ReturnType<import('./services/logger.js').createLogger>} options.logger
 * @param {ReturnType<import('./services/lifecycle.js').createLifecycle>} options.lifecycle
 * @param {ReturnType<import('./services/itemService.js').createItemService>} options.itemService
 * @param {ReturnType<import('./metrics/registry.js').createMetricsRegistry>} [options.metrics]
 */
export function createApp({ config, logger, lifecycle, itemService, metrics }) {
  const app = express();

  app.disable('x-powered-by');
  app.use(requestIdMiddleware({ headerName: config.requestIdHeader }));
  app.use(requestLoggerMiddleware({ logger }));
  if (metrics) {
    app.use(metricsMiddleware({ metrics }));
  }
  app.use(express.json({ limit: '1mb' }));

  app.get('/', (_req, res) => {
    res.status(200).json({
      service: config.serviceName,
      version: config.serviceVersion,
      status: 'running',
      endpoints: {
        live: '/health/live',
        ready: '/health/ready',
        ...(metrics ? { metrics: '/metrics' } : {}),
        items: '/api/v1/items',
      },
    });
  });

  app.use('/health', preserveBaseUrl, createHealthRouter({ config, lifecycle }));
  if (metrics) {
    app.use('/metrics', preserveBaseUrl, createMetricsRouter({ metrics }));
  }
  app.use('/api/v1/items', preserveBaseUrl, createItemsRouter({ itemService }));

  app.use(notFoundHandler);
  app.use(createErrorHandler({ isProduction: config.isProduction, logger }));

  return app;
}
