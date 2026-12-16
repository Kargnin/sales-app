import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { Transaction } from 'firebase-admin/firestore';
import {
  createProductCommandSchema,
  hasPermission,
  productSchema,
  productListSchema,
  productQuerySchema,
  updateProductCommandSchema,
  type UpdateProductCommand,
} from '@sales-app/shared';
import { runCommand } from '../db/commands.js';
import {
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
import { readList, searchPrefix } from './paging.js';

const router = Router();
router.use(authenticate);

function productData({ nameKey, ...data }: Product) {
  return data;
}

async function tenantProduct(tx: Transaction, tenantId: string, id: string) {
  const current = (await tx.get(products(tenantId).doc(id))).data();
  if (current?.tenantId !== tenantId || current.id !== id)
    throw new CommandError(404, 'Product not found');
  return current;
}

function productReceipt(tenantId: string) {
  return {
    store: ({ id }: { id: string }) => ({ id }),
    async replay(tx: Transaction, { id }: { id: string }) {
      return productData(await tenantProduct(tx, tenantId, id));
    },
  };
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
        [['nameKey', 'asc']],
        productData,
      ),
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
  validate(createProductCommandSchema),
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
    const result = await runCommand(
      actor,
      'products:create',
      'products.create',
      req.body,
      async (tx) => {
        tx.create(nameRef(tenantId, name), { productId: id });
        tx.create(products(tenantId).doc(id), product);
        tx.create(activeProductRef(tenantId, id), projection);
        return projection;
      },
      productReceipt(tenantId),
    );
    res.status(201).json(productSchema.parse(result));
  },
);

router.patch(
  '/:id',
  authorize('products:edit'),
  validate(updateProductCommandSchema),
  async (req, res) => {
    const actor = req.user!;
    const { tenantId, sub } = actor;
    const { submissionId, expectedVersion, ...fields }: UpdateProductCommand =
      req.body;
    const ref = products(tenantId).doc(entityId(req.params.id));
    const product = await runCommand(
      actor,
      'products:edit',
      'products.edit',
      { submissionId, productId: ref.id, expectedVersion, ...fields },
      async (tx) => {
        const current = await tenantProduct(tx, tenantId, ref.id);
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
      },
      productReceipt(tenantId),
    );
    res.json(productSchema.parse(product));
  },
);

export default router;
