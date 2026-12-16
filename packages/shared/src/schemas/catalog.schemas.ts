import { z } from 'zod';
import { entityIdSchema, isoDateSchema, versionSchema } from './common.schemas';

// Only the server can stamp identity, revision and archival metadata.
export const catalogEntrySchema = z
  .object({
    id: entityIdSchema,
    tenantId: entityIdSchema,
    version: versionSchema,
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
    updatedByUserId: entityIdSchema,
    archivedAt: isoDateSchema.nullable(),
    archivedByUserId: entityIdSchema.nullable(),
  })
  .strict();
