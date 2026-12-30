import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { loadConfig } from './config/env.js';
import { createLogger } from './services/logger.js';
import { createLifecycle } from './services/lifecycle.js';
import { createItemService } from './services/itemService.js';
import { createMetricsRegistry } from './metrics/registry.js';
import { createApp } from './app.js';

/**
 * Builds an idempotent graceful shutdown handler that:
 * 1. Flips /health/ready to 503 immediately via lifecycle.startShutdown().
 * 2. Stops accepting new connections and drains in-flight requests.
 * 3. Closes idle keep-alive sockets so shutdown does not stall.
 * 4. Forces socket teardown if draining exceeds shutdownTimeoutMs.
 *
 * @param {object} options
 * @param {import('node:http').Server} options.server
 * @param {ReturnType<typeof createLifecycle>} options.lifecycle
 * @param {ReturnType<typeof createLogger>} options.logger
 * @param {number} [options.shutdownTimeoutMs=10000]
 * @param {(code: number) => void} [options.exit=(code) => process.exit(code)]
 */
export function createShutdownHandler({
  server,
  lifecycle,
  logger,
  shutdownTimeoutMs = 10000,
  exit = (code) => process.exit(code),
}) {
  let shutdownPromise = null;

  const onRequest = (_req, res) => {
    if (lifecycle.isShuttingDown() && !res.headersSent) {
      res.setHeader('Connection', 'close');
    }

    res.on('finish', () => {
      if (lifecycle.isShuttingDown()) {
        setImmediate(() => server.closeIdleConnections?.());
      }
    });
  };

  server.on('request', onRequest);
  server.once('close', () => {
    server.removeListener('request', onRequest);
  });

  return function shutdown(signal) {
    if (shutdownPromise) {
      logger.warn('Shutdown already in progress; ignoring duplicate signal', { signal });
      return shutdownPromise;
    }

    lifecycle.startShutdown();
    logger.info('Graceful shutdown initiated; /health/ready now returns 503', {
      signal,
      shutdownTimeoutMs,
    });

    shutdownPromise = new Promise((resolve) => {
      let settled = false;

      const finish = (exitCode) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(forceTimer);
        exit(exitCode);
        resolve(exitCode);
      };

      const forceTimer = setTimeout(() => {
        logger.error('Graceful shutdown timed out; forcing active connections closed', {
          signal,
          shutdownTimeoutMs,
        });
        server.closeAllConnections?.();
        finish(1);
      }, shutdownTimeoutMs);
      forceTimer.unref?.();

      server.close((err) => {
        if (err) {
          logger.error('Error while closing HTTP server', { err, signal });
          finish(1);
          return;
        }

        logger.info('HTTP server closed cleanly after draining in-flight requests', {
          signal,
        });
        finish(0);
      });

      server.closeIdleConnections?.();
    });

    return shutdownPromise;
  };
}

export function startServer({
  config = loadConfig(),
  logger = createLogger({
    level: config.logLevel,
    service: config.serviceName,
    version: config.serviceVersion,
  }),
  lifecycle = createLifecycle(),
  itemService = createItemService(),
  metrics = createMetricsRegistry({
    serviceName: config.serviceName,
    serviceVersion: config.serviceVersion,
    lifecycle,
  }),
} = {}) {
  const app = createApp({ config, logger, lifecycle, itemService, metrics });
  const server = http.createServer(app);

  const shutdown = createShutdownHandler({
    server,
    lifecycle,
    logger,
    shutdownTimeoutMs: config.shutdownTimeoutMs,
  });

  const onSigterm = () => shutdown('SIGTERM');
  const onSigint = () => shutdown('SIGINT');

  server.listen(config.port, () => {
    lifecycle.setReady(true);
    const address = server.address();
    const listeningPort = typeof address === 'object' && address ? address.port : config.port;
    logger.info('HTTP server listening', {
      port: listeningPort,
      nodeEnv: config.nodeEnv,
      logLevel: config.logLevel,
    });
  });

  process.once('SIGTERM', onSigterm);
  process.once('SIGINT', onSigint);

  server.on('close', () => {
    process.removeListener('SIGTERM', onSigterm);
    process.removeListener('SIGINT', onSigint);
  });

  return { app, server, lifecycle, logger, metrics, shutdown };
}

const isMainModule =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainModule) {
  startServer();
}
