import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import {
  createProductSchema,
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
  tenantScope,
  parseQuery,
  validate,
} from '../middleware/index.js';
import { readList } from './paging.js';

const router = Router();
router.use(authenticate, tenantScope);

function productData({ nameKey, ...data }: Product) {
  return data;
}

function nameRef(tenantId: string, name: string) {
  return tenantRef(tenantId).collection('productNames').doc(identityKey(name));
}

router.get('/', async (req, res) => {
  const { tenantId, role } = req.user!;
  const filters = parseQuery(productQuerySchema, req);
  let query = products(tenantId).orderBy('nameKey');
  if (role !== 'admin' || filters.includeArchived !== 'true')
    query = query.where('archivedAt', '==', null);
  const search = filters.search?.toLowerCase();
  if (search) query = query.startAt(search).endAt(search + '\uf8ff');
  res.json(
    productListSchema.parse(
      await readList(query, filters, 'products', productData),
    ),
  );
});

router.get('/:id', async (req, res) => {
  const { tenantId, role } = req.user!;
  const product = (
    await products(tenantId).doc(entityId(req.params.id)).get()
  ).data();
  if (!product || (role !== 'admin' && product.archivedAt))
    throw new CommandError(404, 'Product not found');
  res.json(productSchema.parse(productData(product)));
});

router.post(
  '/',
  authorize('admin'),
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
    await db.runTransaction(async (tx) => {
      await checkActor(tx, actor);
      tx.create(nameRef(tenantId, name), { productId: id });
      tx.create(products(tenantId).doc(id), product);
    });
    res.status(201).json(productSchema.parse(productData(product)));
  },
);

router.patch(
  '/:id',
  authorize('admin'),
  validate(updateProductSchema),
  async (req, res) => {
    const actor = req.user!;
    const { tenantId, sub } = actor;
    const { expectedVersion, ...fields }: UpdateProductInput = req.body;
    const ref = products(tenantId).doc(entityId(req.params.id));
    const product = await db.runTransaction(async (tx) => {
      await checkActor(tx, actor);
      const current = (await tx.get(ref)).data();
      if (!current) throw new CommandError(404, 'Product not found');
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
      tx.set(ref, updated);
      return productData(updated);
    });
    res.json(productSchema.parse(product));
  },
);

export default router;
