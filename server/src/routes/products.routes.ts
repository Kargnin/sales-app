import { Router } from 'express';
import {
  createProductCommandSchema,
  hasPermission,
  productListSchema,
  productQuerySchema,
  productTransitionSchemas,
  updateProductCommandSchema,
  type ProductTransitionAction,
} from '@sales-app/shared';
import { entityId, products } from '../db/schema.js';
import {
  authenticate,
  authorize,
  parseQuery,
  validate,
} from '../middleware/index.js';
import {
  changeProduct,
  createProduct,
  productData,
  visibleProduct,
} from '../services/product.service.js';
import { readList, searchPrefix } from './paging.js';

const router = Router();
router.use(authenticate);

router.get('/', authorize('products:read'), async (req, res) => {
  const { tenantId, role } = req.user!;
  const filters = parseQuery(productQuerySchema, req);
  let query = searchPrefix(products(tenantId), 'nameKey', filters.search);
  if (
    !hasPermission(role, 'products:read-archived') ||
    filters.includeArchived !== 'true'
  )
    query = query.where('archivedAt', '==', null);
  res.json(
    productListSchema.parse(
      await readList(
        query,
        filters,
        req.user!,
        'products',
        [['nameKey', filters.sort === 'name_desc' ? 'desc' : 'asc']],
        productData,
      ),
    ),
  );
});

router.get('/:id', authorize('products:read'), async (req, res) => {
  const actor = req.user!;
  const id = entityId(req.params.id);
  const doc = await products(actor.tenantId).doc(id).get();
  res.json(visibleProduct(actor, id, doc.data()));
});

router.post(
  '/',
  authorize('products:create'),
  validate(createProductCommandSchema),
  async (req, res) => {
    res.status(201).json(await createProduct(req.user!, req.body));
  },
);

router.patch(
  '/:id',
  authorize('products:edit'),
  validate(updateProductCommandSchema),
  async (req, res) => {
    res.json(
      await changeProduct(req.user!, entityId(req.params.id), {
        ...req.body,
        action: 'edit',
      }),
    );
  },
);

for (const action of Object.keys(
  productTransitionSchemas,
) as ProductTransitionAction[]) {
  router.post(
    '/:id/' + action,
    authorize(`products:${action}`),
    validate(productTransitionSchemas[action]),
    async (req, res) => {
      res.json(
        await changeProduct(req.user!, entityId(req.params.id), {
          ...req.body,
          action,
        }),
      );
    },
  );
}

export default router;
