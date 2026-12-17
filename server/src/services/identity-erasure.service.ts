import { getAuth } from 'firebase-admin/auth';
import { FieldValue, type Transaction } from 'firebase-admin/firestore';
import {
  FREE_TIER_LIMITS,
  hasPermission,
  tenantClosureSchema,
  type AuthPayload,
  type CancelClosureInput,
  type OffboardSalesmanInput,
  type RequestClosureInput,
} from '@sales-app/shared';
import { runCommand, submitOnce } from '../db/commands.js';
import { db, firebaseApp } from '../db/connection.js';
import { CommandError } from '../db/errors.js';
import {
  checkSession,
  membershipRef,
  memberships,
  removeSessions,
  tenantRef,
  type Identity,
  type Membership,
  type Tenant,
} from '../db/schema.js';
import { invitations, tenantSalesman } from './membership.service.js';
import { cancelRetention, scheduleRetention } from './retention.js';

const pageSize = 50;
const memberInvitations = (member: Membership) =>
  invitations
    .where('tenantId', '==', member.tenantId)
    .where('email', '==', member.email)
    .limit(pageSize);

export function offboardSalesman(
  actor: AuthPayload,
  id: string,
  input: OffboardSalesmanInput,
) {
  return runCommand(
    actor,
    'team:offboard',
    'team.offboard',
    { ...input, id },
    async (tx, tenant) => {
      const member = await tenantSalesman(tx, actor, id);
      const invites = await tx.get(memberInvitations(member));
      await removeSessions(tx, id);
      for (const invite of invites.docs) tx.delete(invite.ref);
      // Keep the email reserved until the provider identity and every old
      // invitation have gone. No Team edit or sign-in may reopen this member.
      tx.update(membershipRef(id), {
        status: 'offboarding',
        tokenVersion: member.tokenVersion + 1,
      });
      scheduleRetention(
        tx,
        {
          kind: 'member',
          tenantId: tenant.id,
          id,
          ...(member.invitationId && { invitationId: member.invitationId }),
        },
        new Date().toISOString(),
      );
      return { success: true };
    },
  );
}

export function closureDeadline(requestedAt: string) {
  return new Date(Date.parse(requestedAt) + 30 * 86_400_000).toISOString();
}

function isClosureAdmin(id: string, member: Membership, tenant: Tenant) {
  return (
    member.id === id &&
    member.status === 'active' &&
    member.pendingActivation === false &&
    Number.isInteger(member.tokenVersion) &&
    hasPermission(member.role, 'tenant:close') &&
    tenant.id === member.tenantId &&
    tenant.adminId === id
  );
}

// Recovery accepts only the original, verified sole Admin. A normal actor
// check intentionally rejects every closing Tenant, including this Admin.
async function closureAdmin(tx: Transaction, identity: Identity) {
  await checkSession(tx, identity);
  const member = (await tx.get(membershipRef(identity.id))).data();
  if (!member || member.email !== identity.email)
    throw new CommandError(403, 'Only the active Admin can manage closure');
  const tenant = (await tx.get(tenantRef(member.tenantId))).data();
  if (
    !tenant ||
    !isClosureAdmin(identity.id, member, tenant) ||
    (tenant.status !== 'active' && tenant.status !== 'closing')
  )
    throw new CommandError(403, 'Only the active Admin can manage closure');
  return tenant;
}

export function recoverableClosure(
  id: string,
  member: Membership,
  tenant: Tenant | undefined,
) {
  if (tenant?.status === 'closing' && isClosureAdmin(id, member, tenant))
    return pendingClosure(tenant);
}

function pendingClosure(tenant: Tenant) {
  const { closureId, closureRequestedAt, eraseAfter } = tenant;
  const result = tenantClosureSchema.safeParse({
    closureId,
    closureRequestedAt,
    eraseAfter,
  });
  if (
    tenant.status === 'closing' &&
    result.success &&
    result.data.eraseAfter ===
      closureDeadline(result.data.closureRequestedAt) &&
    result.data.eraseAfter > new Date().toISOString()
  )
    return result.data;
}

export function getClosure(identity: Identity) {
  return db.runTransaction(
    async (tx) => {
      const closure = pendingClosure(await closureAdmin(tx, identity));
      if (!closure) throw new CommandError(404, 'No cancellable closure');
      return closure;
    },
    { readOnly: true },
  );
}

export function requestClosure(identity: Identity, input: RequestClosureInput) {
  return db.runTransaction(async (tx) => {
    const tenant = await closureAdmin(tx, identity);
    const tenantId = tenant.id;
    return submitOnce(
      tx,
      tenantId,
      identity.id,
      'tenant.close',
      input,
      async () => {
        if (tenant.status !== 'active')
          throw new CommandError(409, 'Closure already requested');
        const team = await tx.get(
          memberships
            .where('tenantId', '==', tenantId)
            .where('status', '==', 'active')
            .limit(FREE_TIER_LIMITS.maxAdmins + FREE_TIER_LIMITS.maxSalesmen),
        );
        // Reopening must not revive a pre-closure Firebase grant. Recovery
        // requires a new provider sign-in, even on the requesting device.
        await removeSessions(tx, ...team.docs.map((doc) => doc.id));
        const closureRequestedAt = new Date().toISOString();
        const closure = {
          closureId: input.submissionId,
          closureRequestedAt,
          eraseAfter: closureDeadline(closureRequestedAt),
        };
        tx.update(tenantRef(tenantId), { status: 'closing', ...closure });
        scheduleRetention(
          tx,
          { kind: 'tenant', tenantId, id: tenantId },
          closure.eraseAfter,
        );
        return closure;
      },
      {
        store: ({ closureId }) => ({ closureId }),
        async replay(_tx, { closureId }) {
          const closure = pendingClosure(tenant);
          if (!closure || closure.closureId !== closureId)
            throw new CommandError(409, 'Closure is no longer pending');
          return closure;
        },
      },
    );
  });
}

export function cancelClosure(identity: Identity, input: CancelClosureInput) {
  return db.runTransaction(async (tx) => {
    const tenant = await closureAdmin(tx, identity);
    const tenantId = tenant.id;
    if (tenant.status === 'closing' && tenant.closureId !== input.closureId)
      throw new CommandError(409, 'Closure has changed');
    return submitOnce(
      tx,
      tenantId,
      identity.id,
      'tenant.cancel',
      input,
      async () => {
        if (!pendingClosure(tenant))
          throw new CommandError(409, 'No cancellable closure');
        tx.update(tenantRef(tenantId), {
          status: 'active',
          closureId: FieldValue.delete(),
          closureRequestedAt: FieldValue.delete(),
          eraseAfter: FieldValue.delete(),
        });
        cancelRetention(tx, { kind: 'tenant', tenantId, id: tenantId });
        return { success: true };
      },
    );
  });
}

// Authorize before touching Firebase Auth and again in the transaction that
// releases the global email and username. A restore can predate offboarding.
async function erasureTarget(
  tx: Transaction,
  tenantId: string,
  id: string,
  replay: boolean,
) {
  const member = (await tx.get(membershipRef(id))).data();
  if (!member && !replay) return;
  const tenant = (await tx.get(tenantRef(tenantId))).data();
  // A snapshot can predate membership but already contain a provider sign-in
  // and its ID reservation. Only offline receipt replay may erase that UID.
  if (!member) {
    if (tenant?.adminId === id)
      throw new Error('Identity is outside the erasure scope');
    return { member, tenant };
  }
  if (
    member.id !== id ||
    member.tenantId !== tenantId ||
    tenant?.id !== tenantId ||
    (tenant.status !== 'closed' &&
      (tenant.adminId === id ||
        member.role !== 'salesman' ||
        (!replay && member.status !== 'offboarding')))
  )
    throw new Error('Identity is outside the erasure scope');
  return { member, tenant };
}

export async function eraseMember(
  tenantId: string,
  id: string,
  _now: string,
  replay: boolean,
  invitationId?: string,
): Promise<boolean> {
  const target = await db.runTransaction(async (tx) => {
    const current = await erasureTarget(tx, tenantId, id, replay);
    if (!current) return false;
    // Even a snapshot taken before the first provider sign-in can contain
    // the accepted invitation. Revoke only that Tenant's exact link.
    if (replay && invitationId) {
      const invite = await tx.get(invitations.doc(invitationId));
      if (invite.exists) {
        if (invite.get('tenantId') !== tenantId)
          throw new Error('Invitation is outside the erasure scope');
        tx.delete(invite.ref);
      }
    }
    if (replay && current.member && current.tenant.status !== 'closed')
      tx.update(membershipRef(id), { status: 'offboarding' });
    return true;
  });
  if (!target) return true;

  // Firebase identities may never have been created, or a previous attempt
  // may have removed one before Firestore could finish the transaction.
  try {
    await getAuth(firebaseApp).deleteUser(id);
  } catch (error) {
    if (!(
      error instanceof Error &&
      'code' in error &&
      error.code === 'auth/user-not-found'
    ))
      throw error;
  }

  return db.runTransaction(async (tx) => {
    const current = await erasureTarget(tx, tenantId, id, replay);
    if (!current) return true;
    const { member, tenant } = current;
    // Use the immutable UID to find the old owner's reservations. An email or
    // username might now belong to another account, even in another Tenant.
    const [sessions, accounts, invites, user, emails, usernames, reservations] =
      await Promise.all([
        tx.get(
          db.collection('sessions').where('userId', '==', id).limit(pageSize),
        ),
        tx.get(
          db.collection('accounts').where('userId', '==', id).limit(pageSize),
        ),
        member && tx.get(memberInvitations(member)),
        tx.get(db.collection('users').doc(id)),
        tx.get(db.collection('emails').where('userId', '==', id).limit(1)),
        tx.get(db.collection('usernames').where('userId', '==', id).limit(1)),
        tx.get(db.collection('identityIds').where('id', '==', id).limit(1)),
      ]);
    if (member && user.exists && user.get('email') !== member.email)
      throw new Error('Provider account does not belong to this member');

    for (const page of [sessions, accounts, invites]) {
      if (!page) continue;
      for (const doc of page.docs) tx.delete(doc.ref);
    }
    if ([sessions, accounts, invites].some((page) => page?.size === pageSize))
      return false;

    for (const page of [emails, usernames, reservations])
      for (const doc of page.docs) tx.delete(doc.ref);
    tx.delete(user.ref);
    if (!member) return true;
    tx.delete(membershipRef(id));
    if (tenant.status !== 'closed')
      tx.set(tenantRef(tenantId).collection('formerMembers').doc(id), {
        id,
        role: member.role,
      });
    return true;
  });
}
