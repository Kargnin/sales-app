import { z } from 'zod';
import type { OrderSignatureStatus } from '@sales-app/shared';
import { config } from '../config.js';
import { CommandError } from '../db/errors.js';
import { identityKey } from '../db/schema.js';
import type { signingPdf } from './order-signing-pdf.js';

const origin = 'https://app.documenso.com';
const manual = {
  distributionMethod: 'NONE',
  emailSettings: {
    recipientSigningRequest: false,
    recipientRemoved: false,
    recipientSigned: false,
    documentPending: false,
    documentCompleted: false,
    documentDeleted: false,
    ownerDocumentCompleted: false,
    ownerRecipientExpired: false,
    ownerDocumentCreated: false,
  },
};

export function requireSigningKey() {
  if (!config.DOCUMENSO_API_KEY)
    throw new CommandError(503, 'Order signing is not configured');
  return config.DOCUMENSO_API_KEY;
}

const unavailable = () => new CommandError(503, 'Order signing is unavailable');

// Only a definite refusal lets a new create attempt go ahead. Timeouts,
// malformed responses and server failures can leave a real envelope behind.
export class CreationRefused extends CommandError {
  constructor() {
    super(503, 'Order signing request was refused');
  }
}

async function request<T>(
  path: string,
  schema: z.ZodType<T>,
  body?: FormData | string,
) {
  const key = requireSigningKey();
  try {
    const response = await fetch(origin + '/api/v2/envelope' + path, {
      method: body ? 'POST' : 'GET',
      redirect: 'error',
      headers: {
        Authorization: key,
        ...(typeof body === 'string' && { 'Content-Type': 'application/json' }),
      },
      body,
      signal: AbortSignal.timeout(15_000),
    });
    if (path === '/create' && [400, 401, 403, 429].includes(response.status))
      throw new CreationRefused();
    if (!response.ok) throw unavailable();
    return schema.parse(await response.json());
  } catch (error) {
    // Provider diagnostics can contain bearer links, recipient details or PDF contents.
    if (error instanceof CreationRefused) throw error;
    throw unavailable();
  }
}

const id = z.string().regex(/^envelope_[\w-]+$/);
export async function createEnvelope(
  externalId: string,
  email: string,
  pdf: Awaited<ReturnType<typeof signingPdf>>,
) {
  const form = new FormData();
  form.set(
    'payload',
    JSON.stringify({
      type: 'DOCUMENT',
      title: 'Order Summary ' + externalId,
      externalId,
      visibility: 'ADMIN',
      recipients: [{ email, name: '', role: 'SIGNER', fields: [pdf.field] }],
      meta: {
        ...manual,
        reminderSettings: {
          sendAfter: { disabled: true },
          repeatEvery: { disabled: true },
        },
      },
    }),
  );
  form.set(
    'files',
    new Blob([new Uint8Array(pdf.bytes)], { type: 'application/pdf' }),
    'order-summary.pdf',
  );
  return (await request('/create', z.object({ id }), form)).id;
}

// The opaque reference is in the searchable title as well as externalId.
// A lost response can recover only the exact original draft, never a guess.
export async function findEnvelope(externalId: string) {
  const found = await request(
    '?type=DOCUMENT&query=' + encodeURIComponent(externalId),
    z.object({
      count: z.literal(1),
      data: z.tuple([z.object({ id, externalId: z.literal(externalId) })]),
    }),
  );
  return found.data[0].id;
}

export async function distributeEnvelope(envelopeId: string) {
  await request(
    '/distribute',
    z.object({ success: z.literal(true), id: z.literal(envelopeId) }),
    JSON.stringify({ envelopeId, meta: manual }),
  );
}

const date = z.string().datetime({ offset: true });
const envelope = z.object({
  id,
  type: z.literal('DOCUMENT'),
  externalId: z.string(),
  deletedAt: z.null(),
  status: z.enum(['DRAFT', 'PENDING', 'COMPLETED', 'REJECTED', 'CANCELLED']),
  updatedAt: date,
  documentMeta: z.object({ distributionMethod: z.literal('NONE') }),
  fields: z.tuple([
    z.object({ type: z.literal('SIGNATURE'), recipientId: z.number() }),
  ]),
  recipients: z.tuple([
    z.object({
      id: z.number(),
      email: z.string(),
      role: z.literal('SIGNER'),
      token: z.string(),
      signingStatus: z.enum(['NOT_SIGNED', 'SIGNED', 'REJECTED']),
      expired: date.nullable(),
      expiresAt: date.nullable(),
    }),
  ]),
});

export async function readEnvelope(
  envelopeId: string,
  externalId: string,
  recipientHash: string,
) {
  const result = await request('/' + encodeURIComponent(envelopeId), envelope);
  const [signer] = result.recipients;
  if (
    result.id !== envelopeId ||
    result.externalId !== externalId ||
    identityKey(signer.email) !== recipientHash ||
    result.fields[0].recipientId !== signer.id
  )
    throw unavailable();

  let status: OrderSignatureStatus['status'] = 'failed';
  if (result.status === 'COMPLETED' && signer.signingStatus === 'SIGNED')
    status = 'signed';
  else if (result.status === 'DRAFT') status = 'draft';
  else if (result.status === 'CANCELLED') status = 'cancelled';
  else if (result.status === 'REJECTED') status = 'declined';
  else if (result.status === 'PENDING') {
    status =
      signer.expired ||
      (signer.expiresAt && Date.parse(signer.expiresAt) <= Date.now())
        ? 'expired'
        : 'pending';
  }
  const signingUrl =
    status === 'pending' &&
    signer.signingStatus === 'NOT_SIGNED' &&
    /^[\w-]+$/.test(signer.token)
      ? origin + '/sign/' + signer.token
      : null;
  return {
    status,
    signingUrl,
    updatedAt: new Date(result.updatedAt).toISOString(),
  };
}
