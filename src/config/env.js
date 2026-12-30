const VALID_LOG_LEVELS = new Set(['debug', 'info', 'warn', 'error', 'silent']);

function parseIntegerInRange(rawValue, name, defaultValue, min, max) {
  if (rawValue === undefined || rawValue === '') {
    return defaultValue;
  }

  const parsed = Number(rawValue);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(
      `Invalid ${name}="${rawValue}". Expected an integer between ${min} and ${max}.`,
    );
  }

  return parsed;
}

function parseLogLevel(rawValue, defaultValue) {
  if (rawValue === undefined || rawValue === '') {
    return defaultValue;
  }

  const normalized = String(rawValue).trim().toLowerCase();
  if (!VALID_LOG_LEVELS.has(normalized)) {
    throw new Error(
      `Invalid LOG_LEVEL="${rawValue}". Expected one of: ${Array.from(VALID_LOG_LEVELS).join(', ')}.`,
    );
  }

  return normalized;
}

/**
 * Parses and validates runtime configuration from environment variables.
 *
 * @param {Record<string, string | undefined>} [env=process.env]
 */
export function loadConfig(env = process.env) {
  const nodeEnv = (env.NODE_ENV || 'development').trim().toLowerCase();
  const defaultLogLevel = nodeEnv === 'test' ? 'silent' : 'info';

  return Object.freeze({
    nodeEnv,
    isProduction: nodeEnv === 'production',
    port: parseIntegerInRange(env.PORT, 'PORT', 3000, 1, 65535),
    logLevel: parseLogLevel(env.LOG_LEVEL, defaultLogLevel),
    serviceName: (env.SERVICE_NAME || 'containerized-observability-service').trim(),
    serviceVersion: (env.SERVICE_VERSION || '1.0.0').trim(),
    requestIdHeader: (env.REQUEST_ID_HEADER || 'x-request-id').trim().toLowerCase(),
    shutdownTimeoutMs: parseIntegerInRange(
      env.SHUTDOWN_TIMEOUT_MS,
      'SHUTDOWN_TIMEOUT_MS',
      10000,
      100,
      120000,
    ),
  });
}
