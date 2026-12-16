import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { Filter, type Transaction } from 'firebase-admin/firestore';
import { db } from '../db/connection.js';
import {
  checkActor,
  entityId,
  shops,
  tenantRef,
  type Shop,
  type Revision,
} from '../db/schema.js';
import { CommandError } from '../db/errors.js';
import {
  canEditShop,
  canReadShop,
  hasPermission,
  createShopSchema,
  shopSchema,
  shopQuerySchema,
  shopListSchema,
  updateShopSchema,
  approveShopSchema,
  rejectShopSchema,
  type CreateShopInput,
  type UpdateShopInput,
  type AuthPayload,
} from '@sales-app/shared';
import {
  authenticate,
  authorize,
  parseQuery,
  validate,
} from '../middleware/index.js';
import { notifyUser } from '../services/notification.service.js';
import { readList } from './paging.js';

const router = Router();
router.use(authenticate);

function visibleShop(shop: Shop | undefined, actor: AuthPayload) {
  if (!shop || !canReadShop(actor, shop))
    throw new CommandError(404, 'Shop not found');
  return shopSchema.parse(shop);
}

async function editableShop(
  tx: Transaction,
  actor: AuthPayload,
  id: string,
  expectedVersion: number,
) {
  await checkActor(tx, actor);
  const ref = shops(actor.tenantId).doc(id);
  const current = visibleShop((await tx.get(ref)).data(), actor);
  if (current.archivedAt || current.version !== expectedVersion)
    throw new CommandError(
      409,
      'Shop cannot be edited at this version',
      current,
    );
  return current;
}

// The Shop contains the current revision for single-read lists. Historical
// references point to the original captured proposal even after replacement.
function addLocation(
  tx: Transaction,
  actor: AuthPayload,
  shopId: string,
  revisionNumber: number,
  input: CreateShopInput['referenceLocation'],
): Revision {
  const revision: Revision = {
    ...input,
    id: randomUUID(),
    shopId,
    tenantId: actor.tenantId,
    proposedByUserId: actor.sub,
    revisionNumber,
    serverReceivedAt: new Date().toISOString(),
    confirmationStatus: 'pending',
    confirmedByUserId: null,
    confirmedAt: null,
    trustStatus: 'untrusted',
    trustPolicyVersion: 1,
  };
  tx.create(
    tenantRef(actor.tenantId)
      .collection('shopReferenceLocationRevisions')
      .doc(revision.id),
    revision,
  );
  return revision;
}

function recordEvent(
  tx: Transaction,
  shop: Shop,
  eventType: string,
  reason?: string,
) {
  const id = randomUUID();
  tx.create(tenantRef(shop.tenantId).collection('auditLogs').doc(id), {
    id,
    tenantId: shop.tenantId,
    actorUserId: shop.updatedByUserId,
    entityType: 'shop',
    entityId: shop.id,
    eventType,
    reason: reason ?? null,
    createdAt: shop.updatedAt,
  });
}

router.get('/', authorize('shops:read'), async (req, res) => {
  const { role, sub, tenantId } = req.user!;
  const filters = parseQuery(shopQuerySchema, req);
  let query = shops(tenantId).orderBy('name');
  if (!hasPermission(role, 'shops:read-all')) {
    query = query
      .where('archivedAt', '==', null)
      .where(
        Filter.or(
          Filter.where('approvalStatus', '==', 'approved'),
          Filter.where('registeredByUserId', '==', sub),
        ),
      );
  }
  res.json(shopListSchema.parse(await readList(query, filters, 'shops')));
});

router.get('/:id', authorize('shops:read'), async (req, res) => {
  const actor = req.user!;
  const doc = await shops(actor.tenantId).doc(entityId(req.params.id)).get();
  res.json(visibleShop(doc.data(), actor));
});

router.post(
  '/',
  authorize('shops:register'),
  validate(createShopSchema),
  async (req, res) => {
    const actor = req.user!;
    const { tenantId, sub, role } = actor;
    const {
      referenceLocation,
      name,
      primaryPhone,
      addressLine,
    }: CreateShopInput = req.body;
    const id = randomUUID();
    const shop = await db.runTransaction(async (tx) => {
      const tenant = await checkActor(tx, actor);
      const revision = addLocation(tx, actor, id, 1, referenceLocation);
      const now = new Date().toISOString();
      const created: Shop = {
        id,
        name,
        primaryPhone,
        addressLine: addressLine ?? null,
        tenantId,
        registeredByUserId: sub,
        updatedByUserId: sub,
        currentReferenceLocationRevisionId: revision.id,
        referenceLocation: revision,
        approvalStatus: hasPermission(role, 'shops:approve')
          ? 'approved'
          : 'pending_approval',
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
        archivedByUserId: null,
        version: 1,
      };
      tx.create(shops(tenantId).doc(id), created);
      recordEvent(tx, created, created.approvalStatus);
      if (created.approvalStatus === 'pending_approval') {
        notifyUser(tx, tenantId, tenant.adminId, {
          type: 'shop_approval',
          relatedEntityId: id,
          title: 'Shop needs approval',
          message: name + ' has been submitted for review.',
        });
      }
      return created;
    });
    res.status(201).json(shopSchema.parse(shop));
  },
);

for (const action of ['approve', 'reject'] as const) {
  router.post(
    '/:id/' + action,
    authorize(action === 'approve' ? 'shops:approve' : 'shops:reject'),
    validate(action === 'approve' ? approveShopSchema : rejectShopSchema),
    async (req, res) => {
      const actor = req.user!;
      const { sub, tenantId } = actor;
      const id = entityId(req.params.id);
      const { expectedVersion, reason } = req.body;
      const approvalStatus = action === 'approve' ? 'approved' : 'rejected';
      const shop = await db.runTransaction(async (tx) => {
        const current = await editableShop(tx, actor, id, expectedVersion);
        if (current.approvalStatus !== 'pending_approval')
          throw new CommandError(409, 'Shop is not awaiting approval', current);
        const updated: Shop = {
          ...current,
          approvalStatus,
          version: current.version + 1,
          updatedByUserId: sub,
          updatedAt: new Date().toISOString(),
        };
        tx.set(shops(tenantId).doc(id), updated);
        recordEvent(tx, updated, approvalStatus, reason);
        notifyUser(tx, tenantId, current.registeredByUserId, {
          type: 'shop_approval',
          relatedEntityId: id,
          title: 'Shop ' + approvalStatus,
          message: current.name + ' was ' + approvalStatus + '.',
        });
        return updated;
      });
      res.json(shopSchema.parse(shop));
    },
  );
}

router.patch('/:id', validate(updateShopSchema), async (req, res) => {
  const actor = req.user!;
  const { sub, tenantId } = actor;
  const id = entityId(req.params.id);
  const { expectedVersion, referenceLocation, ...fields }: UpdateShopInput =
    req.body;
  const shop = await db.runTransaction(async (tx) => {
    const current = await editableShop(tx, actor, id, expectedVersion);
    if (!canEditShop(actor, current))
      throw new CommandError(
        403,
        'You can only correct your own rejected shop',
      );
    const revision = referenceLocation
      ? addLocation(
          tx,
          actor,
          id,
          current.referenceLocation.revisionNumber + 1,
          referenceLocation,
        )
      : current.referenceLocation;
    const updated: Shop = {
      ...current,
      ...fields,
      updatedByUserId: sub,
      version: current.version + 1,
      updatedAt: new Date().toISOString(),
      currentReferenceLocationRevisionId: revision.id,
      referenceLocation: revision,
    };
    tx.set(shops(tenantId).doc(id), updated);
    recordEvent(tx, updated, 'edited');
    return updated;
  });
  res.json(shopSchema.parse(shop));
});

export default router;
