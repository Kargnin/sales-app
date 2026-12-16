import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import type { AuthPayload, CreateEmployeeInput } from '@sales-app/shared';
import { db } from '../db/connection.js';
import { CommandError } from '../db/errors.js';
import {
  checkActor,
  membershipRef,
  tenantRef,
  identityKey,
  type Membership,
} from '../db/schema.js';
import { normalizeUsername, normalizeEmail } from '../utils/identity.js';

type Registration =
  { businessName: string } | { actor: AuthPayload } | { inviteToken: string };

export function inviteTenant(token: string) {
  try {
    const decoded = jwt.verify(token, config.JWT_SECRET);
    if (
      typeof decoded !== 'string' &&
      decoded.action === 'invite' &&
      decoded.role === 'salesman'
    )
      return decoded.tenantId as string;
  } catch (error) {
    if (!(error instanceof jwt.JsonWebTokenError)) throw error;
  }
  throw new CommandError(400, 'Invalid or expired invitation token');
}

export const usernameRef = (name: string) =>
  db.collection('usernames').doc(identityKey(name));
export const emailRef = (email: string) =>
  db.collection('emails').doc(identityKey(email));

export function profile({ passwordHash, tokenVersion, ...safe }: Membership) {
  return safe;
}

// Only creating the Tenant can create its Admin. Membership IDs and normalized
// identity reservations are committed together, including on concurrent signups.
export async function registerMembership(
  input: CreateEmployeeInput,
  target: Registration,
) {
  const id = randomUUID();
  const signup = 'businessName' in target;
  const tenantId = signup
    ? randomUUID()
    : 'actor' in target
      ? target.actor.tenantId
      : inviteTenant(target.inviteToken);
  const username = normalizeUsername(input.username);
  const email = normalizeEmail(input.email);
  if (!username || (signup && !email))
    throw new CommandError(400, 'Invalid registration');
  const user: Membership = {
    id,
    tenantId,
    username,
    email,
    phone: input.phone || null,
    role: signup ? 'admin' : 'salesman',
    status: 'active',
    tokenVersion: 0,
    passwordHash: await bcrypt.hash(input.password, 10),
    createdAt: new Date().toISOString(),
  };
  const tenantName = await db.runTransaction(async (tx) => {
    const tenant = signup
      ? null
      : 'actor' in target
        ? await checkActor(tx, target.actor, 'team:create')
        : (await tx.get(tenantRef(tenantId))).data();
    if (!signup && (tenant?.status !== 'active' || tenant.id !== tenantId))
      throw new CommandError(404, 'Tenant not found');
    if ((await tx.get(usernameRef(username))).exists)
      throw new CommandError(400, 'Username is already taken');
    if (signup) {
      tx.create(tenantRef(tenantId), {
        id: tenantId,
        name: target.businessName,
        adminId: id,
        status: 'active',
        visitTimeoutMinutes: 30,
        createdAt: user.createdAt,
      });
    }
    if (email) tx.create(emailRef(email), { userId: id });
    tx.create(usernameRef(username), { userId: id });
    tx.create(membershipRef(id), user);
    return signup ? target.businessName : tenant!.name;
  });
  return { user, tenantName };
}
