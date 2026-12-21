import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  MAX_VISIT_PHOTO_BYTES,
  MAX_VISIT_PHOTO_DIMENSION,
} from '@sales-app/shared';
import { visitS3Endpoint } from '../config.js';
import { validateVisitPhoto } from '../services/visit-photo-store.js';

const image = (width = 640, height = 480) =>
  sharp({ create: { width, height, channels: 3, background: 'orange' } });

describe('Visit photos', () => {
  it('honors camera orientation and strips metadata and trailing private data', async () => {
    const bytes = await image(MAX_VISIT_PHOTO_DIMENSION, 480)
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    const marker = Buffer.from('private-camera-details');
    const result = await validateVisitPhoto(Buffer.concat([bytes, marker]));
    const metadata = await sharp(result.jpeg).metadata();
    expect(result.width).toBe(480);
    expect(result.height).toBe(MAX_VISIT_PHOTO_DIMENSION);
    expect(metadata).toMatchObject({
      format: 'jpeg',
      width: result.width,
      height: result.height,
    });
    expect(metadata.exif).toBeUndefined();
    expect(metadata.orientation).toBeUndefined();
    expect(result.jpeg.includes(marker)).toBe(false);
  });

  it('rejects incomplete pixels, imitation JPEGs and other image formats', async () => {
    const bytes = await image().jpeg().toBuffer();
    for (const input of [
      bytes.subarray(0, -100),
      Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
      await image().png().toBuffer(),
      Buffer.alloc(0),
    ]) {
      await expect(validateVisitPhoto(input)).rejects.toMatchObject({
        status: 400,
      });
    }
  });

  it('limits bytes and both axes before decoding pixels', async () => {
    await expect(
      validateVisitPhoto(Buffer.alloc(MAX_VISIT_PHOTO_BYTES + 1)),
    ).rejects.toMatchObject({ status: 413 });
    const large = MAX_VISIT_PHOTO_DIMENSION + 1;
    for (const input of [
      image(large, 480),
      image(480, large),
      image(large, large),
    ]) {
      const bytes = await input.jpeg().toBuffer();
      await expect(validateVisitPhoto(bytes)).rejects.toMatchObject({
        status: 400,
      });
    }
  });

  it('restricts demo storage to loopback and hosted storage to HTTPS', () => {
    const local = 'http://127.0.0.1:19090';
    const hosted = 'https://bucket.example.com';
    expect(visitS3Endpoint(local, 'demo-sales-app')).toBe(local);
    expect(visitS3Endpoint(hosted, 'sales-cloud')).toBe(hosted);
    expect(() => visitS3Endpoint(hosted, 'demo-sales-app')).toThrow();
    expect(() => visitS3Endpoint(local, 'sales-cloud')).toThrow();
  });
});
