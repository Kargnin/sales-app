import { randomUUID } from 'node:crypto';
import { shopSchema } from '@sales-app/shared';
import sharp from 'sharp';
import request from 'supertest';
import { shopInput, type Actor } from './fixtures.js';
import { app } from './http.js';

// Exercise the same confirmation and upload commands used in production.
// A successful start requires both the Shop decision and the JPEG receipt.
export async function prepareTrustedVisit(admin: Actor, salesman: Actor) {
  const fix = {
    ...shopInput.referenceLocation,
    source: 'device_current',
    requestedAccuracy: 'high',
    reportedHorizontalAccuracyM: 30,
    permissionPrecision: 'precise',
    mockedSignal: 'not_mocked',
  };
  const { body: proposal } = await request(app)
    .post('/api/shops')
    .set('Cookie', admin.cookie)
    .send({
      submissionId: randomUUID(),
      ...shopInput,
      referenceLocation: { ...fix, fixTime: new Date().toISOString() },
    })
    .expect(201);
  const { body } = await request(app)
    .post('/api/shops/' + proposal.id + '/reference-location/confirm')
    .set('Cookie', admin.cookie)
    .send({
      submissionId: randomUUID(),
      expectedVersion: proposal.version,
      expectedReferenceLocationRevisionId: proposal.referenceLocation.id,
    })
    .expect(200);
  const shop = shopSchema.parse(body);

  // Two minutes of upload latency with a photo and first fix exactly at
  // the inclusive age limit. Retrying preserves the original capture times.
  const timestamp = Date.now() - 120_000;
  const capturedAt = new Date(timestamp).toISOString();
  const receipt = {
    source: 'live_camera',
    mediaId: randomUUID(),
    capturedAt: new Date(timestamp - 60_000).toISOString(),
  };
  const jpeg = await sharp({
    create: { width: 80, height: 60, channels: 3, background: 'green' },
  })
    .jpeg()
    .toBuffer();
  return {
    shop,
    capturedAt,
    receipt,
    upload: () =>
      request(app)
        .put('/api/visits/photo-uploads/' + receipt.mediaId)
        .set('Cookie', salesman.cookie)
        .query({
          shopId: shop.id,
          source: receipt.source,
          capturedAt: receipt.capturedAt,
        })
        .type('image/jpeg')
        .send(jpeg),
    start: (submissionId: string = randomUUID()) =>
      request(app)
        .post('/api/visits')
        .set('Cookie', salesman.cookie)
        .send({
          shopId: shop.id,
          submissionId,
          photo: receipt,
          evidenceCapturedAt: capturedAt,
          readings: [
            { ...fix, fixTimestamp: receipt.capturedAt },
            {
              ...fix,
              fixTimestamp: new Date(timestamp - 57_000).toISOString(),
            },
          ],
        }),
  };
}
