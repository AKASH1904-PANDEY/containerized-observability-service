import { randomUUID } from 'node:crypto';

const SAFE_REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

/**
 * Middleware that propagates a validated X-Request-Id header or generates a UUID v4.
 * Protects structured logs from oversized or control-character-injected correlation IDs.
 *
 * @param {object} [options]
 * @param {string} [options.headerName='x-request-id']
 */
export function requestIdMiddleware({ headerName = 'x-request-id' } = {}) {
  const normalizedHeader = headerName.toLowerCase();

  return function requestId(req, res, next) {
    const incoming = req.get(normalizedHeader);
    const trimmed = typeof incoming === 'string' ? incoming.trim() : '';
    const correlationId = SAFE_REQUEST_ID_PATTERN.test(trimmed) ? trimmed : randomUUID();

    req.id = correlationId;
    res.setHeader(normalizedHeader, correlationId);
    next();
  };
}
