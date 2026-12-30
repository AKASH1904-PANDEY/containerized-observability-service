import { Router } from 'express';
import { ServiceError } from '../services/itemService.js';

/**
 * Creates RESTful domain routes for /api/v1/items.
 *
 * @param {object} options
 * @param {ReturnType<import('../services/itemService.js').createItemService>} options.itemService
 */
export function createItemsRouter({ itemService }) {
  const router = Router();

  router.get('/', (_req, res) => {
    const items = itemService.list();
    res.status(200).json({
      data: items,
      count: items.length,
    });
  });

  router.get('/:id', (req, res, next) => {
    const item = itemService.getById(req.params.id);
    if (!item) {
      return next(
        new ServiceError(`Item "${req.params.id}" not found.`, {
          statusCode: 404,
          code: 'ITEM_NOT_FOUND',
        }),
      );
    }

    return res.status(200).json({ data: item });
  });

  router.post('/', (req, res, next) => {
    try {
      const created = itemService.create(req.body);
      req.log?.info('Item created', { itemId: created.id });
      return res.status(201).json({ data: created });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/:id', (req, res, next) => {
    const deleted = itemService.remove(req.params.id);
    if (!deleted) {
      return next(
        new ServiceError(`Item "${req.params.id}" not found.`, {
          statusCode: 404,
          code: 'ITEM_NOT_FOUND',
        }),
      );
    }

    req.log?.info('Item deleted', { itemId: req.params.id });
    return res.status(204).send();
  });

  return router;
}
