import type {
  AuthPayload,
  Submission,
  UpdateTenantSettingsInput,
} from '@sales-app/shared';
import { runCommand } from '../db/commands.js';
import { db } from '../db/connection.js';
import { CommandError } from '../db/errors.js';
import {
  checkActor,
  membershipRef,
  sessions,
  tenantRef,
} from '../db/schema.js';
import { profile } from './membership.service.js';

// Query Better Auth's Firestore adapter by verified user ID. Never select a
// provider by email or return its account ID, a session ID or any credential.
const activeSessions = (userId: string) =>
  sessions.where('userId', '==', userId).where('expiresAt', '>', new Date());

export function accountSecurity(actor: AuthPayload) {
  return db.runTransaction(
    async (tx) => {
      const tenant = await checkActor(tx, actor, 'profile:read');
      const [member, accounts, active] = await Promise.all([
        tx.get(membershipRef(actor.sub)),
        tx.get(
          db
            .collection('accounts')
            .where('userId', '==', actor.sub)
            .limit(2)
            .select('providerId'),
        ),
        tx.get(activeSessions(actor.sub).select('createdAt', 'expiresAt')),
      ]);
      if (accounts.size !== 1)
        throw new CommandError(409, 'Cannot identify the linked provider');
      const current = active.docs.find((doc) => doc.id === actor.sid);
      if (!current) throw new CommandError(401, 'Session is no longer active');
      return {
        user: { ...profile(member.data()!), tenantName: tenant.name },
        provider: accounts.docs[0].get('providerId'),
        signedInAt: current.get('createdAt').toDate().toISOString(),
        expiresAt: current.get('expiresAt').toDate().toISOString(),
        otherSessionCount: active.size - 1,
      };
    },
    { readOnly: true },
  );
}

export function revokeOtherSessions(actor: AuthPayload, input: Submission) {
  return runCommand(
    actor,
    'profile:edit',
    'profile.revoke-other-sessions',
    input,
    async (tx) => {
      // These same documents gate the API and live Firebase reads. A retry
      // uses the receipt and cannot revoke a sign-in made after the command.
      const active = await tx.get(activeSessions(actor.sub).select());
      for (const session of active.docs)
        if (session.id !== actor.sid) tx.delete(session.ref);
      return { success: true };
    },
  );
}

export function getTenantSettings(actor: AuthPayload) {
  return db.runTransaction(
    async (tx) => (await checkActor(tx, actor, 'tenant:settings')).settings,
    { readOnly: true },
  );
}

export function updateTenantSettings(
  actor: AuthPayload,
  input: UpdateTenantSettingsInput,
) {
  const ref = tenantRef(actor.tenantId);
  return runCommand(
    actor,
    'tenant:settings',
    'tenant.settings',
    input,
    async (tx) => {
      const settings = {
        visitSessionTimeoutMinutes: input.visitSessionTimeoutMinutes,
      };
      tx.update(ref, { settings });
      return settings;
    },
    {
      store: () => ({}),
      async replay(tx) {
        return (await tx.get(ref)).data()!.settings;
      },
    },
  );
}
