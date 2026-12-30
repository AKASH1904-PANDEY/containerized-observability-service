import { randomUUID } from 'node:crypto';

export class ServiceError extends Error {
  constructor(message, { statusCode = 500, code = 'INTERNAL_ERROR' } = {}) {
    super(message);
    this.name = 'ServiceError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

const DEFAULT_SEED_ITEMS = [
  {
    id: 'item-health-probes',
    name: 'Health Probes',
    description: 'Kubernetes-style /health/live and /health/ready endpoints',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'item-structured-logs',
    name: 'Structured JSON Logging',
    description: 'Single-line JSON logs correlated with X-Request-Id',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

/**
 * Creates an in-memory item repository/service for the sample domain API.
 */
export function createItemService(seedItems = DEFAULT_SEED_ITEMS) {
  const items = new Map();
  for (const item of seedItems) {
    items.set(item.id, { ...item });
  }

  return {
    list() {
      return Array.from(items.values(), (item) => ({ ...item }));
    },

    getById(id) {
      const item = items.get(id);
      return item ? { ...item } : null;
    },

    create(input) {
      if (!input || typeof input !== 'object') {
        throw new ServiceError('Request body must be a JSON object.', {
          statusCode: 400,
          code: 'INVALID_BODY',
        });
      }

      const name = typeof input.name === 'string' ? input.name.trim() : '';
      if (!name) {
        throw new ServiceError('Field "name" is required and must be a non-empty string.', {
          statusCode: 400,
          code: 'VALIDATION_ERROR',
        });
      }

      if (name.length > 100) {
        throw new ServiceError('Field "name" must not exceed 100 characters.', {
          statusCode: 400,
          code: 'VALIDATION_ERROR',
        });
      }

      const description =
        typeof input.description === 'string' ? input.description.trim() : '';
      if (description.length > 500) {
        throw new ServiceError('Field "description" must not exceed 500 characters.', {
          statusCode: 400,
          code: 'VALIDATION_ERROR',
        });
      }

      const item = {
        id: randomUUID(),
        name,
        description,
        createdAt: new Date().toISOString(),
      };
      items.set(item.id, item);
      return { ...item };
    },

    remove(id) {
      return items.delete(id);
    },
  };
}
