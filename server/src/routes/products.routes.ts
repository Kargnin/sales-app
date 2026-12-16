import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import {
  createProductSchema,
  hasPermission,
  productSchema,
  productListSchema,
  productQuerySchema,
  updateProductSchema,
  type UpdateProductInput,
} from '@sales-app/shared';
import { db } from '../db/connection.js';
import {
  checkActor,
  entityId,
  identityKey,
  products,
  tenantRef,
  type Product,
} from '../db/schema.js';
import { CommandError } from '../db/errors.js';
import {
  authenticate,
  authorize,
  parseQuery,
  validate,
} from '../middleware/index.js';
import { readList } from './paging.js';

const router = Router();
router.use(authenticate);

function productData({ nameKey, ...data }: Product) {
  return data;
}

function nameRef(tenantId: string, name: string) {
  return tenantRef(tenantId).collection('productNames').doc(identityKey(name));
}

// SDK readers receive the same strict projection as HTTP, never the search key.
function activeProductRef(tenantId: string, id: string) {
  return tenantRef(tenantId).collection('activeProducts').doc(id);
}

router.get('/', authorize('products:read'), async (req, res) => {
  const { tenantId, role } = req.user!;
  const filters = parseQuery(productQuerySchema, req);
  let query = products(tenantId).orderBy('nameKey');
  if (
    !hasPermission(role, 'products:read-archived') ||
    filters.includeArchived !== 'true'
  )
    query = query.where('archivedAt', '==', null);
  const search = filters.search?.toLowerCase();
  if (search) query = query.startAt(search).endAt(search + '\uf8ff');
  res.json(
    productListSchema.parse(
      await readList(query, filters, 'products', productData),
    ),
  );
});

router.get('/:id', authorize('products:read'), async (req, res) => {
  const { tenantId, role } = req.user!;
  const product = (
    await products(tenantId).doc(entityId(req.params.id)).get()
  ).data();
  if (
    product?.tenantId !== tenantId ||
    (product.archivedAt && !hasPermission(role, 'products:read-archived'))
  )
    throw new CommandError(404, 'Product not found');
  res.json(productSchema.parse(productData(product)));
});

router.post(
  '/',
  authorize('products:create'),
  validate(createProductSchema),
  async (req, res) => {
    const actor = req.user!;
    const { tenantId, sub } = actor;
    const { name, sellingPrice } = req.body;
    const id = randomUUID();
    const now = new Date().toISOString();
    const product: Product = {
      id,
      tenantId,
      name,
      nameKey: name.toLowerCase(),
      sellingPrice,
      createdByUserId: sub,
      updatedByUserId: sub,
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
      archivedByUserId: null,
      version: 1,
    };
    const projection = productSchema.parse(productData(product));
    await db.runTransaction(async (tx) => {
      await checkActor(tx, actor);
      tx.create(nameRef(tenantId, name), { productId: id });
      tx.create(products(tenantId).doc(id), product);
      tx.create(activeProductRef(tenantId, id), projection);
    });
    res.status(201).json(projection);
  },
);

router.patch(
  '/:id',
  authorize('products:edit'),
  validate(updateProductSchema),
  async (req, res) => {
    const actor = req.user!;
    const { tenantId, sub } = actor;
    const { expectedVersion, ...fields }: UpdateProductInput = req.body;
    const ref = products(tenantId).doc(entityId(req.params.id));
    const product = await db.runTransaction(async (tx) => {
      await checkActor(tx, actor);
      const current = (await tx.get(ref)).data();
      if (current?.tenantId !== tenantId || current.id !== ref.id)
        throw new CommandError(404, 'Product not found');
      if (current.archivedAt || current.version !== expectedVersion)
        throw new CommandError(
          409,
          'Product cannot be edited at this version',
          productSchema.parse(productData(current)),
        );
      const nameKey = (fields.name ?? current.name).toLowerCase();
      if (nameKey !== current.nameKey) {
        tx.create(nameRef(tenantId, nameKey), { productId: current.id });
        tx.delete(nameRef(tenantId, current.nameKey));
      }
      const updated = {
        ...current,
        ...fields,
        nameKey,
        updatedByUserId: sub,
        updatedAt: new Date().toISOString(),
        version: current.version + 1,
      };
      const projection = productSchema.parse(productData(updated));
      tx.set(ref, updated);
      tx.set(activeProductRef(tenantId, ref.id), projection);
      return projection;
    });
    res.json(product);
  },
);

export default router;
