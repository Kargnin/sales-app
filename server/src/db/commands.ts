import { createHash } from 'node:crypto';
import type { Transaction } from 'firebase-admin/firestore';
import type { AuthPayload, Permission, Submission } from '@sales-app/shared';
import { db } from './connection.js';
import { CommandError } from './errors.js';
import { checkActor, entityId, tenantRef, type Tenant } from './schema.js';

// Hash validated values and route targets, never raw request bodies. Object
// key order is incidental, but the order of lines in an Order is significant.
function intentHash(input: Submission) {
  const json = JSON.stringify(input, (_, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return value;
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, value[key]]),
    );
  });
  return createHash('sha256').update(json).digest('hex');
}

// Private projections and bearer links must be reconstructed with current
// authorization. For those commands keep only the identity needed to do so.
type Receipt<Result, Stored> = {
  store(result: Result): Stored;
  replay(tx: Transaction, stored: Stored): Promise<Result>;
};

// The caller must authorize in this transaction, including on replay. The
// receipt and all effects commit together. A lost response or competing retry
// can only run the command if no commit has already claimed this submission.
export async function submitOnce<
  Input extends Submission,
  Result extends object,
  Stored extends object,
>(
  tx: Transaction,
  tenantId: string,
  actorId: string | null,
  command: string,
  input: Input,
  execute: () => Promise<Result>,
  receipt?: Receipt<Result, Stored>,
): Promise<Result> {
  const ref = tenantRef(tenantId)
    .collection('commandReceipts')
    .doc(entityId(input.submissionId).toLowerCase());
  const hash = intentHash(input);
  const previous = (await tx.get(ref)).data();
  if (previous) {
    if (
      previous.actorId !== actorId ||
      previous.command !== command ||
      previous.hash !== hash
    )
      throw new CommandError(
        409,
        'Submission ID already used for a different command',
      );
    return receipt ? receipt.replay(tx, previous.result) : previous.result;
  }
  const result = await execute();
  tx.create(ref, {
    actorId,
    command,
    hash,
    result: receipt ? receipt.store(result) : result,
  });
  return result;
}

export function runCommand<
  Input extends Submission,
  Result extends object,
  Stored extends object,
>(
  actor: AuthPayload,
  permission: Permission,
  command: string,
  input: Input,
  execute: (tx: Transaction, tenant: Tenant) => Promise<Result>,
  receipt?: Receipt<Result, Stored>,
) {
  return db.runTransaction(async (tx) => {
    const tenant = await checkActor(tx, actor, permission);
    return submitOnce(
      tx,
      tenant.id,
      actor.sub,
      command,
      input,
      () => execute(tx, tenant),
      receipt,
    );
  });
}
