import { afterAll, vi } from 'vitest';
import { closeDatabase } from '../../db/connection.js';
import { CommandError } from '../../db/errors.js';
import type { VisitPhotoStore } from '../../services/s3-visit-photos.js';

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
