import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createItemService, ServiceError } from '../src/services/itemService.js';

describe('createItemService', () => {
  it('supports listing, fetching, creating, and deleting items', () => {
    const service = createItemService([
      { id: 'seed-1', name: 'Seed', description: 'Initial item', createdAt: '2026-01-01T00:00:00.000Z' },
    ]);

    assert.equal(service.list().length, 1);
    assert.equal(service.getById('seed-1')?.name, 'Seed');
    assert.equal(service.getById('missing'), null);

    const created = service.create({ name: '  Metrics  ', description: '  RED metrics  ' });
    assert.ok(created.id);
    assert.equal(created.name, 'Metrics');
    assert.equal(created.description, 'RED metrics');
    assert.equal(service.list().length, 2);

    assert.equal(service.remove(created.id), true);
    assert.equal(service.remove(created.id), false);
    assert.equal(service.list().length, 1);
  });

  it('rejects invalid payloads with 400 ServiceError', () => {
    const service = createItemService([]);

    assert.throws(
      () => service.create(null),
      (err) => err instanceof ServiceError && err.statusCode === 400 && err.code === 'INVALID_BODY',
    );
    assert.throws(
      () => service.create({ name: '   ' }),
      (err) => err instanceof ServiceError && err.statusCode === 400 && err.code === 'VALIDATION_ERROR',
    );
    assert.throws(
      () => service.create({ name: 'a'.repeat(101) }),
      (err) => err instanceof ServiceError && err.statusCode === 400,
    );
    assert.throws(
      () => service.create({ name: 'valid', description: 'd'.repeat(501) }),
      (err) => err instanceof ServiceError && err.statusCode === 400,
    );
  });
});
