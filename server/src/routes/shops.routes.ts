import { memberNames } from '../services/membership.service.js';
import { Router } from 'express';
import { Filter } from 'firebase-admin/firestore';
import {
  createShopCommandSchema,
  hasPermission,
  pageQuerySchema,
  shopQuerySchema,
  shopListSchema,
  shopReviewSchema,
  shopTransitionSchemas,
  updateShopCommandSchema,
  type ShopTransitionAction,
} from '@sales-app/shared';
import { entityId, shops, tenantRef } from '../db/schema.js';
import {
  authenticate,
  authorize,
  parseQuery,
  validate,
} from '../middleware/index.js';
import {
  changeShop,
  createShop,
  shopData,
  visibleShop,
} from '../services/shop.service.js';
import { readList, searchPrefix } from './paging.js';

const router = Router();
router.use(authenticate);

router.get('/', authorize('shops:read'), async (req, res) => {
  const { role, sub, tenantId } = req.user!;
  const filters = parseQuery(shopQuerySchema, req);
  let query = searchPrefix(shops(tenantId), 'nameKey', filters.search);
  const readAll = hasPermission(role, 'shops:read-all');
  if (!readAll || filters.includeArchived !== 'true')
    query = query.where('archivedAt', '==', null);
  if (filters.approvalStatus) {
    query = query.where('approvalStatus', '==', filters.approvalStatus);
    if (!readAll && filters.approvalStatus !== 'approved')
      query = query.where('registeredByUserId', '==', sub);
  } else if (!readAll) {
    query = query.where(
      Filter.or(
        Filter.where('approvalStatus', '==', 'approved'),
        Filter.where('registeredByUserId', '==', sub),
      ),
    );
  }
  res.json(
    shopListSchema.parse(
      await readList(
        query,
        filters,
        req.user!,
        'shops',
        [['nameKey', filters.sort === 'name_desc' ? 'desc' : 'asc']],
        shopData,
      ),
    ),
  );
});

router.get('/:id', authorize('shops:read'), async (req, res) => {
  const actor = req.user!;
  const doc = await shops(actor.tenantId).doc(entityId(req.params.id)).get();
  res.json(visibleShop(doc.data(), actor));
});

router.get('/:id/review', authorize('shops:read-all'), async (req, res) => {
  const actor = req.user!;
  const shopId = entityId(req.params.id);
  // Include the Shop in the cursor scope. Only pagination is client-supplied.
  const filters = { ...parseQuery(pageQuerySchema, req), shopId };
  const events = tenantRef(actor.tenantId)
    .collection('auditLogs')
    .where('entityType', '==', 'shop')
    .where('entityId', '==', shopId);
  const latestRejection = events
    .where('eventType', '==', 'rejected')
    .orderBy('version', 'desc')
    .select('reason')
    .limit(1);
  let names: Map<string, string>;
  const review = await readList(
    events.select(
      'id',
      'version',
      'actorUserId',
      'createdAt',
      'eventType',
      'reason',
      'cancelledOrderCount',
    ),
    filters,
    actor,
    'history',
    [['version', 'desc']],
    (event) => ({ ...event, actorName: names.get(event.actorUserId) }),
    async (tx) => {
      const [doc, rejected] = await Promise.all([
        tx.get(shops(actor.tenantId).doc(shopId)),
        tx.get(latestRejection),
      ]);
      const shop = visibleShop(doc.data(), actor);
      names = await memberNames(
        tx,
        shop.tenantId,
        new Set([actor.sub, shop.registeredByUserId]),
      );
      return {
        shop,
        registeredByName: names.get(shop.registeredByUserId),
        lastRejectionReason: rejected.docs[0]?.get('reason') ?? null,
      };
    },
  );
  res.json(shopReviewSchema.parse(review));
});

router.post(
  '/',
  authorize('shops:register'),
  validate(createShopCommandSchema),
  async (req, res) => {
    res.status(201).json(await createShop(req.user!, req.body));
  },
);

router.patch('/:id', validate(updateShopCommandSchema), async (req, res) => {
  res.json(
    await changeShop(req.user!, entityId(req.params.id), {
      ...req.body,
      action: 'edit',
    }),
  );
});

for (const action of Object.keys(
  shopTransitionSchemas,
) as ShopTransitionAction[]) {
  router.post(
    action === 'confirm-location'
      ? '/:id/reference-location/confirm'
      : '/:id/' + action,
    authorize(`shops:${action}`),
    validate(shopTransitionSchemas[action]),
    async (req, res) => {
      res.json(
        await changeShop(req.user!, entityId(req.params.id), {
          ...req.body,
          action,
        }),
      );
    },
  );
}

export default router;
