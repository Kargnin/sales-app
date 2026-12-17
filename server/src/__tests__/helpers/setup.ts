import { afterAll, expect, vi } from 'vitest';
import { closeDatabase } from '../../db/connection.js';
import { CommandError } from '../../db/errors.js';
import type { VisitPhotoStore } from '../../services/s3-visit-photos.js';

// Retention and Shop notice recovery run global queries across Tenants.
// Give each worker suite its own real emulator database. The Better Auth
// adapter and every business service share this same SDK instance. Rules
// and Auth tests continue to exercise the configured default database.
vi.mock('../../db/connection.js', async (importOriginal) => {
  const original =
    await importOriginal<typeof import('../../db/connection.js')>();
  const suite = expect.getState().testPath?.split('/').pop()?.split('.')[0];
  if (
    !suite ||
    ![
      'retention-worker',
      'identity-erasure',
      'tenant-erasure',
      'shop-events',
    ].includes(suite)
  )
    return original;
  const { getFirestore } = await import('firebase-admin/firestore');
  const db = getFirestore(original.firebaseApp, suite);
  return {
    ...original,
    db,
    async closeDatabase() {
      await db.terminate();
      await original.closeDatabase();
    },
  };
});

// The emulator suite cannot reach a real bucket. test:storage exercises the
// production adapter separately against an isolated loopback container.
vi.mock('../../services/s3-visit-photos.js', () => ({
  s3VisitPhotos(): VisitPhotoStore {
    const objects = new Map<string, Buffer>();
    return {
      async put(key, jpeg) {
        const existing = objects.get(key);
        if (existing && !existing.equals(jpeg))
          throw new CommandError(409, 'Visit photo already exists');
        objects.set(key, Buffer.from(jpeg));
      },
      async get(key) {
        const bytes = objects.get(key);
        if (!bytes)
          throw new CommandError(503, 'Visit photo storage unavailable');
        return Buffer.from(bytes);
      },
      async remove(key) {
        objects.delete(key);
      },
    };
  },
}));

afterAll(closeDatabase);
