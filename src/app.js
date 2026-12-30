import express from 'express';
import { requestIdMiddleware } from './middleware/requestId.js';
import { requestLoggerMiddleware } from './middleware/requestLogger.js';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createHealthRouter } from './routes/health.js';
import { createItemsRouter } from './routes/items.js';

/**
 * Builds and configures the Express application with injectable dependencies
 * for clean unit and integration testing.
 *
 * @param {object} options
 * @param {object} options.config
 * @param {ReturnType<import('./services/logger.js').createLogger>} options.logger
 * @param {ReturnType<import('./services/lifecycle.js').createLifecycle>} options.lifecycle
 * @param {ReturnType<import('./services/itemService.js').createItemService>} options.itemService
 */
export function createApp({ config, logger, lifecycle, itemService }) {
  const app = express();

  app.disable('x-powered-by');
  app.use(requestIdMiddleware({ headerName: config.requestIdHeader }));
  app.use(requestLoggerMiddleware({ logger }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/', (_req, res) => {
    res.status(200).json({
      service: config.serviceName,
      version: config.serviceVersion,
      status: 'running',
      endpoints: {
        live: '/health/live',
        ready: '/health/ready',
        items: '/api/v1/items',
      },
    });
  });

  app.use('/health', createHealthRouter({ config, lifecycle }));
  app.use('/api/v1/items', createItemsRouter({ itemService }));

  app.use(notFoundHandler);
  app.use(createErrorHandler({ isProduction: config.isProduction, logger }));

  return app;
}
