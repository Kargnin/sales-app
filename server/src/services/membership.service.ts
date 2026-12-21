import { createHash, createHmac, randomUUID } from 'node:crypto';
import type {
  CollectionReference,
  Transaction,
} from 'firebase-admin/firestore';
import {
  FREE_TIER_LIMITS,
  RECENT_EXPIRED_INVITATIONS,
  type AuthPayload,
  type CreateEmployeeCommand,
  type CreateEmployeeInput,
  type Invitation,
  type RegisterBusinessInput,
  type RegisterSalesmanInput,
  type Submission,
  type TeamQuery,
  type UpdateEmployeeInput,
} from '@sales-app/shared';
import { config } from '../config.js';
import { db } from '../db/connection.js';
import { runCommand } from '../db/commands.js';
import { CommandError } from '../db/errors.js';
import {
  checkActor,
  checkSession,
  identityKey,
  membershipRef,
  memberships,
  removeSessions,
  reserveUserId,
  tenantRef,
  type Identity,
  type Membership,
  type Tenant,
} from '../db/schema.js';
import { normalizeUsername } from '../utils/identity.js';

export const usernameRef = (name: string) =>
  db.collection('usernames').doc(identityKey(name));
export const emailRef = (email: string) =>
  db.collection('emails').doc(identityKey(email));

// Resolve current display names on authorized detail reads. Historic events
// keep only opaque actor IDs so erasure needs no audit or Order rewrites.
export async function memberNames(
  tx: Transaction,
  tenantId: string,
  ids: Set<string>,
) {
  const members = await tx.getAll(...Array.from(ids, membershipRef));
  const names = new Map<string, string>();
  for (const doc of members) {
    const member = doc.data();
    if (member?.id === doc.id && member.tenantId === tenantId) {
      names.set(
        doc.id,
        member.status === 'offboarding' ? 'Former Salesman' : member.username,
      );
      continue;
    }
    const former = await tx.get(
      tenantRef(tenantId).collection('formerMembers').doc(doc.id),
    );
    if (former.get('id') !== doc.id || former.get('role') !== 'salesman')
      throw new CommandError(404, 'Member not found');
    names.set(doc.id, 'Former Salesman');
  }
  return names;
}

export function profile({
  tokenVersion,
  pendingActivation,
  invitationId,
  ...safe
}: Membership) {
  return safe;
}

export function salesmanProfile(member: Membership) {
  return {
    ...profile(member),
    pendingActivation: member.pendingActivation,
    joinedBy: member.invitationId ? 'invitation' : 'direct',
  };
}

async function requireAvailableEmail(tx: Transaction, email: string) {
  if ((await tx.get(emailRef(email))).exists)
    throw new CommandError(409, 'This email already has a membership');
}

async function requireAvailableUsername(tx: Transaction, username: string) {
  if ((await tx.get(usernameRef(username))).exists)
    throw new CommandError(400, 'Username is already taken');
}

// Identity, normalized email, and username are all unique, including when
// simultaneous requests try different routes to create the same membership.
function createMember(
  tx: Transaction,
  id: string,
  tenantId: string,
  input: CreateEmployeeInput,
  role: Membership['role'],
  pendingActivation: boolean,
  invitationId?: string,
) {
  const member: Membership = {
    id,
    tenantId,
    username: normalizeUsername(input.username),
    email: input.email,
    phone: input.phone ?? null,
    role,
    status: 'active',
    tokenVersion: 0,
    pendingActivation,
    ...(invitationId && { invitationId }),
    createdAt: new Date().toISOString(),
  };
  tx.create(emailRef(member.email), { userId: id });
  tx.create(usernameRef(member.username), { userId: id });
  tx.create(membershipRef(id), member);
  return member;
}

export async function registerBusiness(
  identity: Identity,
  input: RegisterBusinessInput,
) {
  const tenantId = randomUUID();
  return db.runTransaction(async (tx) => {
    await checkSession(tx, identity);
    await requireAvailableEmail(tx, identity.email);
    await requireAvailableUsername(tx, input.username);
    const admin = createMember(
      tx,
      identity.id,
      tenantId,
      { ...input, email: identity.email },
      'admin',
      false,
    );
    tx.create(tenantRef(tenantId), {
      id: tenantId,
      name: input.businessName,
      adminId: admin.id,
      status: 'active',
      teamVersion: 0,
      settings: { visitSessionTimeoutMinutes: 30 },
      createdAt: admin.createdAt,
    });
    return { ...profile(admin), tenantName: input.businessName };
  });
}

type StoredInvitation = Invitation & { tenantId: string; tokenHash: string };
export const invitations = db.collection(
  'invitations',
) as CollectionReference<StoredInvitation>;
const tokenHash = (token: string) =>
  createHash('sha256').update(token).digest('hex');
const invitationLifetime = 7 * 24 * 60 * 60 * 1000;
const maxSalesmen = FREE_TIER_LIMITS.maxSalesmen;
const tenantInvitations = (tenantId: string) =>
  invitations.where('tenantId', '==', tenantId);
const liveInvitations = (tenantId: string, now: string) =>
  tenantInvitations(tenantId).where('expiresAt', '>', now).limit(maxSalesmen);
const salesmen = (tenantId: string) =>
  memberships.where('tenantId', '==', tenantId).where('role', '==', 'salesman');
const reservedSeats = (tenantId: string) =>
  salesmen(tenantId).where('status', '==', 'active').limit(maxSalesmen);

// Direct profiles reserve a seat, but aren't active in Team or Dashboard
// until the verified provider account signs in. Disabled profiles stay inactive.
export function teamMembers(tenantId: string, status: TeamQuery['status']) {
  const query = salesmen(tenantId);
  if (!status) return query.where('status', 'in', ['active', 'inactive']);
  if (status === 'inactive') return query.where('status', '==', 'inactive');
  return query
    .where('status', '==', 'active')
    .where('pendingActivation', '==', status === 'pending');
}

// Counts and invitation state must match the page's snapshot, even when an
// invitation is accepted, expires or gets replaced while fetching the page.
export async function teamOverview(tx: Transaction, actor: AuthPayload) {
  const { tenantId } = actor;
  const now = new Date().toISOString();
  const [admin, occupied, inactive, live, expired] = await Promise.all([
    tx.get(membershipRef(actor.sub)),
    tx.get(reservedSeats(tenantId).select('pendingActivation')),
    tx.get(teamMembers(tenantId, 'inactive').count()),
    tx.get(liveInvitations(tenantId, now).select('id', 'email', 'expiresAt')),
    tx.get(
      tenantInvitations(tenantId)
        .where('expiresAt', '<=', now)
        .orderBy('expiresAt', 'desc')
        .limit(RECENT_EXPIRED_INVITATIONS)
        .select('id', 'email', 'expiresAt'),
    ),
    checkActor(tx, actor, 'team:read'),
  ]);
  const pending = occupied.docs.filter((doc) =>
    doc.get('pendingActivation'),
  ).length;
  return {
    admin: profile(admin.data()!),
    counts: {
      active: occupied.size - pending,
      pending,
      inactive: inactive.data().count,
    },
    invitations: live.docs.map((doc) => doc.data()),
    expiredInvitations: expired.docs.map((doc) => doc.data()),
    maxSalesmen,
    remainingSeats: maxSalesmen - occupied.size - live.size,
  };
}

// Directly created members and unexpired invitations occupy a seat. A resend
// or acceptance uses its existing seat. Deactivation and expiry release it.
async function requireSeat(
  tx: Transaction,
  tenantId: string,
  email: string,
  invitationId?: string,
) {
  const [active, pending] = await Promise.all([
    tx.get(reservedSeats(tenantId)),
    tx.get(liveInvitations(tenantId, new Date().toISOString())),
  ]);
  const otherInvites = pending.docs.filter((doc) => doc.id !== invitationId);
  if (otherInvites.some((doc) => doc.data().email === email))
    throw new CommandError(
      409,
      'An invitation is already pending for this email',
    );
  if (active.size + otherInvites.length >= maxSalesmen)
    throw new CommandError(
      409,
      'Your plan is full. Deactivate a Salesman or revoke an invitation to free a seat.',
      { remainingSeats: 0 },
    );
}

// After requireSeat has excluded a live invitation, a new link or a direct
// profile supersedes the previous expired link for this address in this Tenant.
async function expiredInvitation(
  tx: Transaction,
  tenantId: string,
  email: string,
) {
  const previous = await tx.get(
    tenantInvitations(tenantId).where('email', '==', email).limit(1),
  );
  return previous.docs[0]?.ref;
}

// A shared write serializes competing allocations even when a query returned
// no documents to lock. Every allocation reads the Tenant in its transaction.
function allocateSeat(tx: Transaction, tenant: Tenant) {
  tx.update(tenantRef(tenant.id), { teamVersion: tenant.teamVersion + 1 });
}

export async function tenantSalesman(
  tx: Transaction,
  actor: AuthPayload,
  id: string,
) {
  const current = (await tx.get(membershipRef(id))).data();
  if (
    current?.tenantId !== actor.tenantId ||
    current.id !== id ||
    current.status === 'offboarding'
  )
    throw new CommandError(404, 'Employee not found in this tenant');
  if (current.role !== 'salesman' || id === actor.sub)
    throw new CommandError(400, 'Team management is for Salesmen only');
  return current;
}

function salesmanReceipt(actor: AuthPayload) {
  return {
    store: ({ id }: { id: string }) => ({ id }),
    async replay(tx: Transaction, { id }: { id: string }) {
      return salesmanProfile(await tenantSalesman(tx, actor, id));
    },
  };
}

export async function createSalesman(
  actor: AuthPayload,
  input: CreateEmployeeCommand,
) {
  return runCommand(
    actor,
    'team:create',
    'team.create',
    input,
    async (tx, tenant) => {
      await requireAvailableEmail(tx, input.email);
      await requireAvailableUsername(tx, input.username);
      await requireSeat(tx, tenant.id, input.email);
      const previous = await expiredInvitation(tx, tenant.id, input.email);
      const id = await reserveUserId(tx, input.email);
      if (previous) tx.delete(previous);
      allocateSeat(tx, tenant);
      return salesmanProfile(
        createMember(tx, id, tenant.id, input, 'salesman', true),
      );
    },
    salesmanReceipt(actor),
  );
}

// A reservation has no access until its verified provider identity signs in.
// Keep the preallocated ID stable in Team and in the provider account.
export async function activateDirectMember(identity: Identity) {
  await db.runTransaction(async (tx) => {
    await checkSession(tx, identity);
    const ref = membershipRef(identity.id);
    const member = (await tx.get(ref)).data();
    if (
      member?.id !== identity.id ||
      member.email !== identity.email ||
      member.role !== 'salesman' ||
      member.status !== 'active'
    )
      throw new CommandError(401, 'Session is no longer active');
    const tenant = (await tx.get(tenantRef(member.tenantId))).data();
    if (
      tenant?.status !== 'active' ||
      tenant.id !== member.tenantId ||
      tenant.adminId === member.id
    )
      throw new CommandError(401, 'Session is no longer active');
    if (member.pendingActivation) tx.update(ref, { pendingActivation: false });
  });
}

export async function updateSalesman(
  actor: AuthPayload,
  id: string,
  input: UpdateEmployeeInput,
) {
  return runCommand(
    actor,
    'team:edit',
    'team.edit',
    { ...input, id },
    async (tx, tenant) => {
      const { status, phone } = input;
      const ref = membershipRef(id);
      const current = await tenantSalesman(tx, actor, id);
      const updates: Partial<Membership> = {};
      if (phone !== undefined) updates.phone = phone;
      if (status && status !== current.status) {
        updates.status = status;
        if (status === 'active')
          await requireSeat(tx, tenant.id, current.email);
        // Require fresh sign-in even if a provider session was started while inactive.
        await removeSessions(tx, id);
        if (status === 'active') allocateSeat(tx, tenant);
        else updates.tokenVersion = current.tokenVersion + 1;
      }
      if (Object.keys(updates).length) tx.update(ref, updates);
      return salesmanProfile({ ...current, ...updates });
    },
    salesmanReceipt(actor),
  );
}

async function tenantInvitation(tx: Transaction, tenantId: string, id: string) {
  const invitation = (await tx.get(invitations.doc(id))).data();
  if (invitation?.tenantId !== tenantId || invitation.id !== id)
    throw new CommandError(
      404,
      'Invitation not found. It may already have been accepted or revoked.',
    );
  return invitation;
}

export async function issueInvitation(
  actor: AuthPayload,
  target: Submission & ({ email: string } | { id: string }),
) {
  // Each explicit issuance has its own token. Retries can reconstruct it
  // without persisting a bearer credential in the invitation or receipt.
  const tokenFor = (id: string) =>
    createHmac('sha256', config.BETTER_AUTH_SECRET)
      .update(
        ['team.invite', actor.tenantId, id, target.submissionId].join(':'),
      )
      .digest('base64url');
  const command = 'id' in target ? 'team.resend' : 'team.invite';
  const invitation = await runCommand(
    actor,
    'team:invite',
    command,
    target,
    async (tx, tenant) => {
      const id = 'id' in target ? target.id : randomUUID();
      const { email } =
        'id' in target ? await tenantInvitation(tx, tenant.id, id) : target;
      await requireAvailableEmail(tx, email);
      await requireSeat(tx, tenant.id, email, id);
      if ('email' in target) {
        const previous = await expiredInvitation(tx, tenant.id, email);
        if (previous) tx.delete(previous);
      }
      const invitation = {
        id,
        email,
        expiresAt: new Date(Date.now() + invitationLifetime).toISOString(),
      };
      allocateSeat(tx, tenant);
      tx.set(invitations.doc(id), {
        ...invitation,
        tenantId: tenant.id,
        tokenHash: tokenHash(tokenFor(id)),
      });
      return invitation;
    },
    {
      store: ({ id }) => ({ id }),
      async replay(tx, { id }) {
        const current = await tenantInvitation(tx, actor.tenantId, id);
        if (
          current.tokenHash !== tokenHash(tokenFor(id)) ||
          current.expiresAt <= new Date().toISOString()
        )
          throw new CommandError(410, 'Invitation is no longer available');
        return { id, email: current.email, expiresAt: current.expiresAt };
      },
    },
  );
  return {
    ...invitation,
    inviteUrl: config.PUBLIC_APP_ORIGIN + '/invite#' + tokenFor(invitation.id),
  };
}

export async function revokeInvitation(
  actor: AuthPayload,
  id: string,
  input: Submission,
) {
  return runCommand(
    actor,
    'team:invite',
    'team.revoke',
    { ...input, id },
    async (tx, tenant) => {
      await tenantInvitation(tx, tenant.id, id);
      tx.delete(invitations.doc(id));
      return { success: true };
    },
  );
}

async function resolveInvitation(
  tx: Transaction,
  identity: Identity,
  token: string,
) {
  await checkSession(tx, identity);
  const matches = await tx.get(
    invitations.where('tokenHash', '==', tokenHash(token)).limit(2),
  );
  if (matches.size !== 1)
    throw new CommandError(
      410,
      'This invitation link is invalid or has already been used, replaced or revoked.',
    );
  const invitation = matches.docs[0].data();
  if (invitation.email !== identity.email)
    throw new CommandError(
      403,
      'Sign in with the email that received the invitation',
    );
  if (invitation.expiresAt <= new Date().toISOString())
    throw new CommandError(410, 'Invitation has expired');
  const tenant = (await tx.get(tenantRef(invitation.tenantId))).data();
  if (tenant?.status !== 'active' || tenant.id !== invitation.tenantId)
    throw new CommandError(410, 'Invitation is no longer available');
  await requireAvailableEmail(tx, identity.email);
  return { tenant, invitation };
}

export function verifyInvitation(identity: Identity, token: string) {
  return db.runTransaction(
    async (tx) => {
      const { tenant } = await resolveInvitation(tx, identity, token);
      return { tenantId: tenant.id, tenantName: tenant.name, role: 'salesman' };
    },
    { readOnly: true },
  );
}

export function acceptInvitation(
  identity: Identity,
  input: RegisterSalesmanInput,
) {
  return db.runTransaction(async (tx) => {
    const { tenant, invitation } = await resolveInvitation(
      tx,
      identity,
      input.token,
    );
    await requireAvailableUsername(tx, input.username);
    await requireSeat(tx, tenant.id, identity.email, invitation.id);
    allocateSeat(tx, tenant);
    const member = createMember(
      tx,
      identity.id,
      tenant.id,
      { ...input, email: identity.email },
      'salesman',
      false,
      invitation.id,
    );
    tx.delete(invitations.doc(invitation.id));
    return { ...profile(member), tenantName: tenant.name };
  });
}
