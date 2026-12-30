const LEVEL_PRIORITY = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100,
};

function serializeError(err) {
  if (!(err instanceof Error)) {
    return err;
  }

  return {
    name: err.name,
    message: err.message,
    ...(err.code !== undefined ? { code: err.code } : {}),
    ...(err.statusCode !== undefined ? { statusCode: err.statusCode } : {}),
    ...(err.stack ? { stack: err.stack } : {}),
  };
}

function normalizeMeta(meta) {
  if (!meta || typeof meta !== 'object') {
    return {};
  }

  const normalized = {};
  for (const [key, value] of Object.entries(meta)) {
    normalized[key] = value instanceof Error ? serializeError(value) : value;
  }
  return normalized;
}

/**
 * Creates a structured single-line JSON logger suitable for container stdout/stderr aggregation.
 *
 * @param {object} options
 * @param {string} [options.level='info']
 * @param {string} [options.service='containerized-observability-service']
 * @param {string} [options.version='1.0.0']
 * @param {import('node:stream').Writable} [options.stdout=process.stdout]
 * @param {import('node:stream').Writable} [options.stderr=process.stderr]
 * @param {object} [options.bindings={}]
 */
export function createLogger({
  level = 'info',
  service = 'containerized-observability-service',
  version = '1.0.0',
  stdout = process.stdout,
  stderr = process.stderr,
  bindings = {},
} = {}) {
  const normalizedLevel = level in LEVEL_PRIORITY ? level : 'info';
  const threshold = LEVEL_PRIORITY[normalizedLevel];

  function write(entryLevel, message, meta) {
    if (LEVEL_PRIORITY[entryLevel] < threshold) {
      return;
    }

    const payload = {
      timestamp: new Date().toISOString(),
      level: entryLevel,
      service,
      version,
      ...bindings,
      ...normalizeMeta(meta),
      message,
    };

    const target = entryLevel === 'error' || entryLevel === 'warn' ? stderr : stdout;
    target.write(`${JSON.stringify(payload)}\n`);
  }

  return {
    level: normalizedLevel,
    debug(message, meta) {
      write('debug', message, meta);
    },
    info(message, meta) {
      write('info', message, meta);
    },
    warn(message, meta) {
      write('warn', message, meta);
    },
    error(message, meta) {
      write('error', message, meta);
    },
    child(childBindings = {}) {
      return createLogger({
        level: normalizedLevel,
        service,
        version,
        stdout,
        stderr,
        bindings: {
          ...bindings,
          ...normalizeMeta(childBindings),
        },
      });
    },
  };
}
