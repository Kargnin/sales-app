import { randomUUID } from 'node:crypto';
import type {
  CollectionReference,
  Transaction,
} from 'firebase-admin/firestore';
import {
  orderSignatureStatusSchema,
  orderSigningLinkSchema,
  type AuthPayload,
  type RequestOrderSignatureInput,
} from '@sales-app/shared';
import { config } from '../config.js';
import { db } from '../db/connection.js';
import { submitOnce } from '../db/commands.js';
import { CommandError } from '../db/errors.js';
import { identityKey, tenantRef } from '../db/schema.js';
import {
  CreationRefused,
  createEnvelope,
  distributeEnvelope,
  findEnvelope,
  readEnvelope,
  requireSigningKey,
} from './documenso.js';
import { signingPdf } from './order-signing-pdf.js';
import { orderForAction } from './order.service.js';

type SigningRequest = {
  tenantId: string;
  externalId: string;
  envelopeId: string | null;
  recipientHash: string;
  requestedBy: string;
  requestedAt: string;
};

const action = 'orders:request-signature';

async function signingRecord(
  tx: Transaction,
  actor: AuthPayload,
  orderId: string,
) {
  const { order } = await orderForAction(tx, actor, orderId, action);
  const records = tenantRef(actor.tenantId).collection(
    'orderSignatures',
  ) as CollectionReference<SigningRequest>;
  const ref = records.doc(order.id);
  const record = (await tx.get(ref)).data();
  if (record && record.tenantId !== actor.tenantId)
    throw new CommandError(404, 'Signing request not found');
  return { order, record, ref };
}

export async function requestOrderSignature(
  actor: AuthPayload,
  input: RequestOrderSignatureInput,
) {
  const { orderId, recipientEmail } = input;
  const { tenantId } = actor;
  const recipientHash = identityKey(recipientEmail);
  // A transaction can run more than once. Reserve the Order first, then
  // create exactly once outside Firestore, even across different submissions.
  const { order, record, create, ref } = await db.runTransaction(async (tx) => {
    const { order, record, ref } = await signingRecord(tx, actor, orderId);
    requireSigningKey();
    if (record && record.recipientHash !== recipientHash)
      throw new CommandError(
        409,
        'A different recipient was already requested',
      );
    await submitOnce(tx, tenantId, actor.sub, action, input, async () => ({
      orderId,
    }));
    if (record) return { order, record, create: false, ref };
    const reservation: SigningRequest = {
      tenantId,
      externalId: randomUUID(),
      envelopeId: null,
      recipientHash,
      requestedBy: actor.sub,
      requestedAt: new Date().toISOString(),
    };
    tx.create(ref, reservation);
    return { order, record: reservation, create: true, ref };
  });

  const { externalId } = record;
  let envelopeId = record.envelopeId;
  if (create) {
    let attempted = false;
    try {
      const pdf = await signingPdf(order);
      attempted = true;
      envelopeId = await createEnvelope(externalId, recipientEmail, pdf);
    } catch (error) {
      if (!attempted || error instanceof CreationRefused) {
        await db.runTransaction(async (tx) => {
          if ((await tx.get(ref)).get('externalId') === externalId)
            tx.delete(ref);
        });
      }
      throw error;
    }
  }
  // Documenso does not promise idempotent creation. An ambiguous outcome
  // must resolve to the original externalId before any further action.
  envelopeId ??= await findEnvelope(externalId);
  if (!record.envelopeId)
    await db.runTransaction(async (tx) => {
      const current = await signingRecord(tx, actor, orderId);
      if (current.record?.externalId !== externalId)
        throw new CommandError(409, 'Signing request changed');
      tx.update(ref, { envelopeId });
    });

  let result = await readEnvelope(envelopeId, externalId, recipientHash);
  if (result.status === 'draft') {
    await distributeEnvelope(envelopeId);
    result = await readEnvelope(envelopeId, externalId, recipientHash);
  }
  return checkedLink(actor, orderId, result.signingUrl);
}

async function checkedLink(
  actor: AuthPayload,
  orderId: string,
  signingUrl: string | null,
) {
  if (!signingUrl)
    throw new CommandError(409, 'There is no pending signing link');
  // A remote call may have overlapped a sign-out, deactivation or closure.
  await db.runTransaction((tx) => orderForAction(tx, actor, orderId, action), {
    readOnly: true,
  });
  return orderSigningLinkSchema.parse({ orderId, signingUrl });
}

async function currentSignature(actor: AuthPayload, orderId: string) {
  const { record } = await db.runTransaction(
    (tx) => signingRecord(tx, actor, orderId),
    { readOnly: true },
  );
  // Report missing configuration only after checking access to this Order.
  if (!config.DOCUMENSO_API_KEY)
    return { status: 'disabled', updatedAt: null, signingUrl: null };
  if (!record) return null;
  const envelopeId =
    record.envelopeId ?? (await findEnvelope(record.externalId));
  return readEnvelope(envelopeId, record.externalId, record.recipientHash);
}

export async function orderSignatureStatus(
  actor: AuthPayload,
  orderId: string,
) {
  const result = await currentSignature(actor, orderId);
  return orderSignatureStatusSchema.parse({
    orderId,
    status: result?.status ?? 'not_requested',
    updatedAt: result?.updatedAt ?? null,
  });
}

export async function orderSigningLink(actor: AuthPayload, orderId: string) {
  const result = await currentSignature(actor, orderId);
  return checkedLink(actor, orderId, result?.signingUrl ?? null);
}
