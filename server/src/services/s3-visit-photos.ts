import { NotFound, S3, S3ServiceException } from '@aws-sdk/client-s3';
import type { config } from '../config.js';
import { CommandError } from '../db/errors.js';

export interface VisitPhotoStore {
  put(key: string, jpeg: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
}

function unavailable(): never {
  throw new CommandError(503, 'Visit photo storage unavailable');
}

export function s3VisitPhotos({
  bucket: Bucket,
  ...options
}: typeof config.VISIT_S3): VisitPhotoStore {
  const s3 = new S3({
    ...options,
    forcePathStyle: true,
    requestHandler: { requestTimeout: 15000, throwOnRequestTimeout: true },
  });

  // An ordinary delete on a versioned bucket can leave the bytes retrievable.
  async function requireUnversionedBucket() {
    const { Status } = await s3
      .getBucketVersioning({ Bucket })
      .catch(unavailable);
    if (Status) unavailable();
  }

  async function get(Key: string) {
    const { Body } = await s3.getObject({ Bucket, Key }).catch(unavailable);
    if (!Body) unavailable();
    return Buffer.from(await Body.transformToByteArray().catch(unavailable));
  }

  return {
    get,
    async put(Key, jpeg) {
      await requireUnversionedBucket();
      try {
        await s3.putObject({
          Bucket,
          Key,
          Body: jpeg,
          ContentType: 'image/jpeg',
          CacheControl: 'private, no-store',
          IfNoneMatch: '*',
        });
      } catch (error) {
        if (!(
          error instanceof S3ServiceException &&
          error.$metadata.httpStatusCode === 412
        ))
          unavailable();
        // A retry after a lost response may find its own immutable object.
        if (!(await get(Key)).equals(jpeg))
          throw new CommandError(409, 'Visit photo already exists');
      }
    },
    async remove(Key) {
      await requireUnversionedBucket();
      const deleted = await s3.deleteObject({ Bucket, Key }).catch(unavailable);
      if (deleted.DeleteMarker || deleted.VersionId) unavailable();
      try {
        await s3.headObject({ Bucket, Key });
      } catch (error) {
        if (error instanceof NotFound) return;
      }
      // A successful HEAD or an ambiguous error cannot prove absence.
      unavailable();
    },
  };
}
