import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { Transaction } from 'firebase-admin/firestore';
import {
  canEditShop,
  canReadShop,
  confirmedLocationTrust,
  hasPermission,
  shopSchema,
  type AuthPayload,
  type CreateShopCommand,
  type Permission,
  type ReferenceLocationProposal,
  type Shop,
  type ShopTransitionCommand,
  type UpdateShopCommand,
} from '@sales-app/shared';
import { runCommand } from '../db/commands.js';
import { CommandError } from '../db/errors.js';
import {
  membershipRef,
  shops,
  tenantRef,
  type StoredShop,
  type Revision,
} from '../db/schema.js';
import { cancelOrdersForShopRejection } from './order.service.js';
import {
  dispatchShopNotice,
  recordShopEvent,
  type ShopEvent,
} from './shop-events.js';

function storedShop(shop: Shop): StoredShop {
  return { ...shop, nameKey: shop.name.toLowerCase() };
}

export function shopData({ nameKey, ...data }: StoredShop) {
  return data;
}

export function visibleShop(shop: StoredShop | undefined, actor: AuthPayload) {
  if (!shop || !canReadShop(actor, shop))
    throw new CommandError(404, 'Shop not found');
  return shopSchema.parse(shopData(shop));
}

// Only the sole Admin and original registrant can change a Shop. Resolve
// their current names once, without copying personal details into audit logs.
export async function shopReviewNames(
  tx: Transaction,
  actor: AuthPayload,
  shop: Shop,
) {
  const ids = new Set([actor.sub, shop.registeredByUserId]);
  const members = await tx.getAll(...Array.from(ids, membershipRef));
  const names = new Map<string, string>();
  for (const doc of members) {
    const member = doc.data();
    if (member?.id === doc.id && member.tenantId === shop.tenantId) {
      names.set(
        doc.id,
        member.status === 'offboarding' ? 'Former Salesman' : member.username,
      );
      continue;
    }
    const former = await tx.get(
      tenantRef(shop.tenantId).collection('formerMembers').doc(doc.id),
    );
    if (former.get('id') !== doc.id || former.get('role') !== 'salesman')
      throw new CommandError(404, 'Shop registrant not found');
    names.set(doc.id, 'Former Salesman');
  }
  return names;
}

// A receipt must not duplicate a phone number or location, or let a
// Salesman retrieve a Shop which has since been archived.
function shopReceipt(actor: AuthPayload) {
  return {
    store: ({ id }: Shop) => ({ id }),
    async replay(tx: Transaction, { id }: { id: string }) {
      const ref = shops(actor.tenantId).doc(id);
      return visibleShop((await tx.get(ref)).data(), actor);
    },
  };
}

const locationRef = (tenantId: string, revisionId: string) =>
  tenantRef(tenantId)
    .collection('shopReferenceLocationRevisions')
    .doc(revisionId);

// The Shop contains the current revision for single-read lists. Historical
// references point to the original captured proposal even after replacement.
function addLocation(
  tx: Transaction,
  actor: AuthPayload,
  shopId: string,
  revisionNumber: number,
  input: ReferenceLocationProposal,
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
  tx.create(locationRef(actor.tenantId, revision.id), revision);
  return revision;
}

export async function createShop(actor: AuthPayload, input: CreateShopCommand) {
  const { tenantId, sub, role } = actor;
  const id = randomUUID();
  const shop = await runCommand(
    actor,
    'shops:register',
    'shops.create',
    input,
    async (tx, tenant) => {
      const revision = addLocation(tx, actor, id, 1, input.referenceLocation);
      const now = new Date().toISOString();
      const approvalStatus = hasPermission(role, 'shops:approve')
        ? 'approved'
        : 'pending_approval';
      const created = shopSchema.parse({
        id,
        name: input.name,
        primaryPhone: input.primaryPhone,
        addressLine: input.addressLine ?? null,
        tenantId,
        registeredByUserId: sub,
        updatedByUserId: sub,
        currentReferenceLocationRevisionId: revision.id,
        referenceLocation: revision,
        approvalStatus,
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
        archivedByUserId: null,
        version: 1,
      });
      tx.create(shops(tenantId).doc(id), storedShop(created));
      recordShopEvent(tx, created, tenant.adminId, {
        eventType: approvalStatus,
      });
      return created;
    },
    shopReceipt(actor),
  );
  if (shop.approvalStatus === 'pending_approval')
    await dispatchShopNotice(shop);
  return shop;
}

type ShopChange =
  ShopTransitionCommand | ({ action: 'edit' } & UpdateShopCommand);

export async function changeShop(
  actor: AuthPayload,
  id: string,
  command: ShopChange,
) {
  const { action, ...input } = command;
  const permission: Permission =
    action === 'edit' && !hasPermission(actor.role, 'shops:edit')
      ? 'shops:correct'
      : `shops:${action}`;
  const ref = shops(actor.tenantId).doc(id);
  const shop = await runCommand(
    actor,
    permission,
    'shops.' + action,
    { ...input, shopId: id },
    async (tx, tenant) => {
      const current = visibleShop((await tx.get(ref)).data(), actor);
      if (current.version !== input.expectedVersion)
        throw new CommandError(409, 'Shop has changed', current);
      if (current.archivedAt && action !== 'restore')
        throw new CommandError(409, 'Shop is archived', current);

      const updated: Shop = {
        ...current,
        updatedByUserId: actor.sub,
        updatedAt: new Date().toISOString(),
        version: current.version + 1,
      };
      let event: ShopEvent;
      switch (command.action) {
        case 'edit': {
          if (!canEditShop(actor, current))
            throw new CommandError(
              403,
              'You can only correct your own rejected shop',
            );
          if (command.name !== undefined) updated.name = command.name;
          if (command.primaryPhone !== undefined)
            updated.primaryPhone = command.primaryPhone;
          if (command.addressLine !== undefined)
            updated.addressLine = command.addressLine;
          if (command.referenceLocation) {
            updated.referenceLocation = addLocation(
              tx,
              actor,
              id,
              current.referenceLocation.revisionNumber + 1,
              command.referenceLocation,
            );
            updated.currentReferenceLocationRevisionId =
              updated.referenceLocation.id;
          }
          event = { eventType: 'edited' };
          break;
        }
        case 'confirm-location': {
          const proposal = current.referenceLocation;
          if (proposal.id !== command.expectedReferenceLocationRevisionId)
            throw new CommandError(409, 'Shop location has changed', current);
          if (proposal.confirmationStatus !== 'pending')
            throw new CommandError(409, 'Location already confirmed', current);

          // Verify that the reviewed projection matches the immutable proposal.
          // Store the decision on the Shop and its audit event only.
          const original = await tx.get(
            locationRef(actor.tenantId, proposal.id),
          );
          if (
            proposal.shopId !== id ||
            !isDeepStrictEqual(original.data(), proposal)
          )
            throw new CommandError(
              409,
              'Location evidence does not match the Shop',
            );
          updated.referenceLocation = {
            ...proposal,
            confirmationStatus: 'confirmed',
            confirmedByUserId: actor.sub,
            confirmedAt: updated.updatedAt,
            trustStatus: confirmedLocationTrust(proposal),
          };
          event = { eventType: 'location_confirmed' };
          break;
        }
        case 'approve':
        case 'reject':
          if (current.approvalStatus !== 'pending_approval')
            throw new CommandError(
              409,
              'Shop is not awaiting approval',
              current,
            );
          if (command.action === 'reject') {
            updated.approvalStatus = 'rejected';
            event = {
              eventType: 'rejected',
              reason: command.reason,
              ...(await cancelOrdersForShopRejection(
                tx,
                actor,
                id,
                command.reason,
                updated.updatedAt,
              )),
            };
          } else {
            updated.approvalStatus = 'approved';
            event = { eventType: 'approved' };
          }
          break;
        case 'resubmit':
          if (current.registeredByUserId !== actor.sub)
            throw new CommandError(
              403,
              'Only the registering Salesman can resubmit a Shop',
            );
          if (current.approvalStatus !== 'rejected')
            throw new CommandError(409, 'Shop is not rejected', current);
          updated.approvalStatus = 'pending_approval';
          event = { eventType: 'resubmitted' };
          break;
        case 'archive':
          updated.archivedAt = updated.updatedAt;
          updated.archivedByUserId = actor.sub;
          event = { eventType: 'archived' };
          break;
        case 'restore':
          if (!current.archivedAt)
            throw new CommandError(409, 'Shop is not archived', current);
          updated.archivedAt = null;
          updated.archivedByUserId = null;
          event = { eventType: 'restored' };
          break;
      }
      const result = shopSchema.parse(updated);
      tx.set(ref, storedShop(result));
      recordShopEvent(tx, result, tenant.adminId, event);
      return result;
    },
    shopReceipt(actor),
  );
  if (action === 'approve' || action === 'reject' || action === 'resubmit')
    await dispatchShopNotice(shop);
  return shop;
}
