import { randomUUID } from 'node:crypto';
import type { Transaction } from 'firebase-admin/firestore';
import {
  hasPermission,
  productSchema,
  type AuthPayload,
  type CreateProductCommand,
  type Product,
  type ProductTransitionCommand,
  type UpdateProductCommand,
} from '@sales-app/shared';
import { runCommand } from '../db/commands.js';
import { CommandError } from '../db/errors.js';
import {
  identityKey,
  products,
  tenantRef,
  type Product as StoredProduct,
} from '../db/schema.js';

// Only the catalog contract belongs in lists, detail and price conflicts.
export function productData(product: StoredProduct): Product {
  return {
    id: product.id,
    tenantId: product.tenantId,
    name: product.name,
    sellingPrice: product.sellingPrice,
    version: product.version,
    createdAt: product.createdAt,
    createdByUserId: product.createdByUserId,
    updatedAt: product.updatedAt,
    updatedByUserId: product.updatedByUserId,
    archivedAt: product.archivedAt,
    archivedByUserId: product.archivedByUserId,
  };
}

export function visibleProduct(
  actor: AuthPayload,
  id: string,
  product: StoredProduct | undefined,
) {
  if (
    product?.tenantId !== actor.tenantId ||
    product.id !== id ||
    (product.archivedAt && !hasPermission(actor.role, 'products:read-archived'))
  )
    throw new CommandError(404, 'Product not found');
  return productSchema.parse(productData(product));
}

function productReceipt(actor: AuthPayload) {
  return {
    store: ({ id }: Product) => ({ id }),
    async replay(tx: Transaction, { id }: { id: string }) {
      const ref = products(actor.tenantId).doc(id);
      return visibleProduct(actor, id, (await tx.get(ref)).data());
    },
  };
}

function nameRef(product: Product) {
  return tenantRef(product.tenantId)
    .collection('productNames')
    .doc(identityKey(product.name));
}

// The private record, unique active name and public-to-members projection
// change together. A failed claim must leave the previous name intact.
async function saveProduct(
  tx: Transaction,
  product: Product,
  previous?: Product,
) {
  const { id, tenantId } = product;
  const nameKey = product.name.toLowerCase();
  const renamed = previous && previous.name.toLowerCase() !== nameKey;
  if (!product.archivedAt && (!previous || previous.archivedAt || renamed)) {
    const claim = nameRef(product);
    if ((await tx.get(claim)).exists)
      throw new CommandError(409, 'An active product already uses this name');
    tx.create(claim, { productId: id });
  }
  if (previous && (product.archivedAt || renamed)) tx.delete(nameRef(previous));

  const ref = products(tenantId).doc(id);
  const stored = { ...product, nameKey };
  if (previous) tx.set(ref, stored);
  else tx.create(ref, stored);

  const projection = tenantRef(tenantId).collection('activeProducts').doc(id);
  if (product.archivedAt) tx.delete(projection);
  else tx.set(projection, product);
  return product;
}

export function createProduct(actor: AuthPayload, input: CreateProductCommand) {
  return runCommand(
    actor,
    'products:create',
    'products.create',
    input,
    async (tx) => {
      const now = new Date().toISOString();
      const product = productSchema.parse({
        id: randomUUID(),
        tenantId: actor.tenantId,
        name: input.name,
        sellingPrice: input.sellingPrice,
        createdByUserId: actor.sub,
        updatedByUserId: actor.sub,
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
        archivedByUserId: null,
        version: 1,
      });
      return saveProduct(tx, product);
    },
    productReceipt(actor),
  );
}

type ProductChange =
  ProductTransitionCommand | ({ action: 'edit' } & UpdateProductCommand);

export function changeProduct(
  actor: AuthPayload,
  id: string,
  command: ProductChange,
) {
  const { action, ...input } = command;
  const { tenantId, sub } = actor;
  return runCommand(
    actor,
    `products:${action}`,
    'products.' + action,
    { ...input, productId: id },
    async (tx) => {
      const ref = products(tenantId).doc(id);
      const current = visibleProduct(actor, id, (await tx.get(ref)).data());
      if (current.version !== input.expectedVersion)
        throw new CommandError(409, 'Product has changed', current);
      if (current.archivedAt && action !== 'restore')
        throw new CommandError(409, 'Product is archived', current);
      if (!current.archivedAt && action === 'restore')
        throw new CommandError(409, 'Product is already active', current);

      const updated = {
        ...current,
        updatedByUserId: sub,
        updatedAt: new Date().toISOString(),
        version: current.version + 1,
      };
      if (command.action === 'edit') {
        if (command.name !== undefined) updated.name = command.name;
        if (command.sellingPrice !== undefined)
          updated.sellingPrice = command.sellingPrice;
      } else {
        const archive = command.action === 'archive';
        updated.archivedAt = archive ? updated.updatedAt : null;
        updated.archivedByUserId = archive ? sub : null;
      }
      const result = await saveProduct(
        tx,
        productSchema.parse(updated),
        current,
      );
      if (action !== 'edit') {
        const eventId = randomUUID();
        tx.create(tenantRef(tenantId).collection('auditLogs').doc(eventId), {
          id: eventId,
          tenantId,
          actorUserId: sub,
          entityType: 'product',
          entityId: id,
          version: updated.version,
          createdAt: updated.updatedAt,
          eventType: action === 'archive' ? 'archived' : 'restored',
        });
      }
      return result;
    },
    productReceipt(actor),
  );
}
