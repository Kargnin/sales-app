import { memberNames } from '../services/membership.service.js';
import { Router, type Request, type Response } from 'express';
import { Filter } from 'firebase-admin/firestore';
import {
  createShopCommandSchema,
  hasPermission,
  pageQuerySchema,
  SHOP_MAP_LIMIT,
  shopMapQuerySchema,
  shopMapSchema,
  shopQuerySchema,
  shopListSchema,
  shopReviewSchema,
  shopSubmissionListSchema,
  shopSubmissionSchema,
  shopTransitionSchemas,
  updateShopCommandSchema,
  type AuthPayload,
  type ShopMapQuery,
  type ShopTransitionAction,
} from '@sales-app/shared';
import { CommandError } from '../db/errors.js';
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
  ownSubmission,
  visibleShop,
} from '../services/shop.service.js';
import { readList, searchPrefix } from './paging.js';

const router = Router();
router.use(authenticate);

function scopedShops(
  { role, sub, tenantId }: AuthPayload,
  {
    search,
    approvalStatus,
    includeArchived,
  }: Pick<ShopMapQuery, 'search' | 'approvalStatus' | 'includeArchived'>,
  submissions: boolean,
) {
  let query = searchPrefix(shops(tenantId), 'nameKey', search);
  const readAll = hasPermission(role, 'shops:read-all');
  if (!readAll || includeArchived !== 'true')
    query = query.where('archivedAt', '==', null);
  if (submissions) {
    query = query.where('registeredByUserId', '==', sub);
  } else if (!readAll) {
    if (approvalStatus && approvalStatus !== 'approved')
      throw new CommandError(403, 'Use My Submissions for unapproved Shops');
    approvalStatus = 'approved';
  }
  if (approvalStatus)
    query = query.where('approvalStatus', '==', approvalStatus);
  return query;
}

async function listShops(req: Request, res: Response, submissions: boolean) {
  const actor = req.user!;
  // Bind the cursor to the endpoint as well as the User and query.
  const filters = { ...parseQuery(shopQuerySchema, req), submissions };
  const page = await readList(
    scopedShops(actor, filters, submissions),
    filters,
    actor,
    'shops',
    [['nameKey', filters.sort === 'name_desc' ? 'desc' : 'asc']],
    (shop) =>
      submissions ? ownSubmission(shop, actor) : visibleShop(shop, actor),
  );
  const schema = submissions ? shopSubmissionListSchema : shopListSchema;
  res.json(schema.parse(page));
}

router.get('/', authorize('shops:read'), (req, res) =>
  listShops(req, res, false),
);

// Keep viewport coordinates out of URLs. Filter the whole directory before
// limiting the response, including when a viewport crosses the date line.
router.post(
  '/map',
  authorize('shops:read'),
  validate(shopMapQuerySchema),
  async (req, res) => {
    const actor = req.user!;
    const { north, south, east, west, ...filters }: ShopMapQuery = req.body;
    const latField = 'referenceLocation.latitude';
    const lngField = 'referenceLocation.longitude';
    const lower = Filter.where(lngField, '>=', west);
    const upper = Filter.where(lngField, '<=', east);
    const result = await scopedShops(actor, filters, false)
      .where(latField, '>=', south)
      .where(latField, '<=', north)
      .where(west > east ? Filter.or(lower, upper) : Filter.and(lower, upper))
      .orderBy(latField)
      .orderBy(lngField)
      .orderBy('nameKey')
      .limit(SHOP_MAP_LIMIT + 1)
      .get();
    const items = result.docs.slice(0, SHOP_MAP_LIMIT).map((doc) => {
      const {
        id,
        name,
        addressLine,
        approvalStatus,
        archivedAt,
        referenceLocation: { latitude, longitude },
      } = visibleShop(doc.data(), actor);
      return {
        id,
        name,
        addressLine,
        approvalStatus,
        archivedAt,
        referenceLocation: { latitude, longitude },
      };
    });
    res.json(
      shopMapSchema.parse({
        shops: items,
        hasMore: result.size > SHOP_MAP_LIMIT,
      }),
    );
  },
);

router.get('/submissions', authorize('shops:read-submissions'), (req, res) =>
  listShops(req, res, true),
);

router.get(
  '/submissions/:id',
  authorize('shops:read-submissions'),
  async (req, res) => {
    const actor = req.user!;
    const doc = await shops(actor.tenantId).doc(entityId(req.params.id)).get();
    res.json(shopSubmissionSchema.parse(ownSubmission(doc.data(), actor)));
  },
);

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
