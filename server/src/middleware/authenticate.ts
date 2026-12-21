import type { Request, Response, NextFunction } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import {
  membershipRequiredSchema,
  tenantClosingSchema,
  type AuthPayload,
} from '@sales-app/shared';
import { auth } from '../auth.js';
import { CommandError } from '../db/errors.js';
import {
  activeTenant,
  membershipRef,
  tenantRef,
  type Identity,
} from '../db/schema.js';
import { activateDirectMember } from '../services/membership.service.js';
import { recoverableClosure } from '../services/identity-erasure.service.js';

declare global {
  namespace Express {
    interface Request {
      identity?: Identity;
      user?: AuthPayload;
    }
  }
}

async function verifiedIdentity(req: Request): Promise<Identity> {
  const result = await auth.api.getSession({
    headers: fromNodeHeaders(req.headers),
    query: { disableCookieCache: true, disableRefresh: true },
  });
  if (!result?.user.emailVerified || result.user.id !== result.session.userId)
    throw new CommandError(401, 'A verified sign-in is required');

  // Browser tabs share cookies. The caller's last known identity can veto a
  // request after an account switch, but can never select the actor.
  const expected = req.get('X-Expected-User');
  if (expected !== undefined && expected !== result.user.id)
    throw new CommandError(401, 'The signed-in account has changed');

  return {
    id: result.user.id,
    email: result.user.email,
    sid: result.session.id,
  };
}

// Onboarding routes accept a verified identity before membership exists.
export async function identify(
  req: Request,
  _res: Response,
  next: NextFunction,
) {
  req.identity = await verifiedIdentity(req);
  next();
}

export async function authenticate(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const identity = await verifiedIdentity(req);
  const ref = membershipRef(identity.id);
  let member = (await ref.get()).data();
  if (member?.pendingActivation) {
    await activateDirectMember(identity);
    member = (await ref.get()).data();
  }
  if (!member) {
    res.status(403).json(
      membershipRequiredSchema.parse({
        error: 'A verified account needs a membership',
        code: 'MEMBERSHIP_REQUIRED',
        identityId: identity.id,
      }),
    );
    return;
  }
  if (member.email !== identity.email)
    throw new CommandError(401, 'Session is no longer active');
  const actor: AuthPayload = {
    sub: identity.id,
    sid: identity.sid,
    tenantId: member.tenantId,
    role: member.role,
    tokenVersion: member.tokenVersion,
  };
  const tenant = (await tenantRef(actor.tenantId).get()).data();
  const closure = recoverableClosure(actor.sub, member, tenant);
  if (closure) {
    res.status(403).json(
      tenantClosingSchema.parse({
        error: 'Only closure cancellation is available',
        code: 'TENANT_CLOSING',
        identityId: identity.id,
        ...closure,
      }),
    );
    return;
  }
  activeTenant(actor, member, tenant);
  req.user = actor;
  next();
}
