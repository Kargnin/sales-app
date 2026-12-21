import { randomUUID } from 'node:crypto';
import { MAX_VISIT_PHOTO_BYTES } from '@sales-app/shared';
import sharp from 'sharp';
import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { app } from './helpers/http.js';
import {
  createShop,
  registerAdmin,
  registerSalesman,
  signIn,
  type Actor,
} from './helpers/fixtures.js';
import { db } from '../db/connection.js';
import { CommandError } from '../db/errors.js';
import { tenantRef } from '../db/schema.js';
import * as photoStore from '../services/visit-photo-store.js';
import {
  cleanupVisitPhotoUploads,
  purgeVisitEvidence,
  visitEvidencePurgeAfter,
} from '../services/visit-photo.service.js';

describe('Private Visit photos', () => {
  const { visitPhotoStore } = photoStore;
  let admin: Actor, salesman: Actor, teammate: Actor, outsider: Actor;
  let jpeg: Buffer;
  beforeAll(async () => {
    admin = await registerAdmin();
    salesman = await registerSalesman(admin);
    teammate = await registerSalesman(admin);
    outsider = await registerSalesman(await registerAdmin());
    jpeg = await sharp({
      create: { width: 128, height: 96, channels: 3, background: 'green' },
    })
      .jpeg()
      .toBuffer();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function capture() {
    const shopId = (await createShop(admin)).id;
    const mediaId = randomUUID();
    const path = '/api/visits/photo-uploads/' + mediaId;
    const photo = {
      source: 'live_camera',
      mediaId,
      capturedAt: new Date().toISOString(),
    };
    const query = {
      source: photo.source,
      capturedAt: photo.capturedAt,
      shopId,
    };
    const ref = tenantRef(admin.tenantId)
      .collection('visitPhotos')
      .doc(mediaId);
    return {
      shopId,
      photo,
      ref,
      query,
      path,
      upload: (
        actor = salesman,
        body = jpeg,
        fields = {},
        type = 'image/jpeg',
      ) =>
        request(app)
          .put(path)
          .set('Cookie', actor.cookie)
          .query({ ...query, ...fields })
          .type(type)
          .send(body),
      cancel: (actor = salesman) =>
        request(app).delete(path).set('Cookie', actor.cookie),
      start: (actor = salesman, changes = {}) =>
        request(app)
          .post('/api/visits')
          .set('Cookie', actor.cookie)
          .send({
            submissionId: randomUUID(),
            shopId,
            photo,
            evidenceCapturedAt: photo.capturedAt,
            readings: [],
            ...changes,
          }),
    };
  }

  const read = (id: string, cookie: string) =>
    request(app)
      .get('/api/visits/' + id + '/photo')
      .set('Cookie', cookie);
  const visitRef = (id: string) =>
    tenantRef(admin.tenantId).collection('visits').doc(id);

  it('reconciles one Visit and attachment after a lost response without starting another Session', async () => {
    const draft = await capture();
    await draft.upload().expect(200);
    const input = { submissionId: randomUUID(), notes: 'Private Visit notes' };
    const { body: visit } = await draft.start(salesman, input).expect(201);
    await draft.start(salesman, input).expect(201, visit);
    await draft.start(salesman, { ...input, notes: 'Changed' }).expect(409);
    await draft.start(teammate, input).expect(409);
    const tenant = tenantRef(admin.tenantId);
    const receipt = await tenant
      .collection('commandReceipts')
      .doc(input.submissionId)
      .get();
    expect(receipt.get('result')).toEqual({ id: visit.id });
    const notifications = await tenant
      .collection('notifications')
      .where('relatedEntityId', '==', visit.id)
      .get();
    expect(notifications.size).toBe(1);
    expect((await draft.ref.get()).get('visitId')).toBe(visit.id);
    await visitRef(visit.id).update({ sessionStatus: 'completed' });
    await draft
      .start(salesman, input)
      .expect(201, { ...visit, sessionStatus: 'completed' });
  });

  it('delivers saved bytes to a new session and the Admin, never in the Visit list or to a teammate or another Tenant', async () => {
    const draft = await capture();
    await draft.upload().expect(200, draft.photo);
    const { body: visit } = await draft.start().expect(201);
    expect(visit).toMatchObject({
      reviewStatus: 'review_required',
      hadLivePhoto: true,
      missingPhotoReason: null,
      failureReasons: ['missing_readings', 'untrusted_shop'],
    });
    expect(visit).not.toHaveProperty('photoId');
    const stored = (await draft.ref.get()).data()!;
    expect(stored).toMatchObject({
      visitId: visit.id,
      state: 'attached',
      width: 128,
      height: 96,
      salesmanId: salesman.id,
    });
    expect(stored).not.toHaveProperty('cleanupAfter');
    expect(stored).not.toHaveProperty('digest');
    const session = await signIn(salesman.email);
    const delivered = await read(visit.id, session)
      .expect(200)
      .expect('Content-Type', 'image/jpeg')
      .expect('Cache-Control', 'no-store');
    expect(await sharp(delivered.body).metadata()).toMatchObject({
      format: 'jpeg',
      width: 128,
      height: 96,
    });
    expect((await read(visit.id, admin.cookie).expect(200)).body).toEqual(
      delivered.body,
    );
    for (const user of [teammate, outsider])
      await read(visit.id, user.cookie).expect(404);
    await read(visit.id, '').expect(401);
    const list = await request(app)
      .get('/api/visits')
      .set('Cookie', admin.cookie)
      .query({ shopId: draft.shopId })
      .expect(200);
    expect(list.text).not.toContain(draft.photo.mediaId);
    expect(list.text).not.toContain(stored.objectId);
    await draft.cancel().expect(409);
    await visitRef(visit.id).update({ sessionStatus: 'completed' });
    await draft.start().expect(409);
    await read(visit.id, admin.cookie).expect(200);
  });

  it('rejects other Salesmen, other Shops, altered metadata and unauthenticated uploads', async () => {
    const draft = await capture();
    await request(app)
      .put(draft.path)
      .query(draft.query)
      .type('image/jpeg')
      .send(jpeg)
      .expect(401);
    await draft.upload(admin).expect(403);
    await draft.upload(outsider).expect(404);
    await draft
      .upload(salesman, jpeg, { shopId: (await createShop(salesman)).id })
      .expect(409);
    await draft.start().expect(404);
    await draft.upload().expect(200);
    await draft.upload(teammate).expect(404);
    await draft.cancel(teammate).expect(404);
    await draft.start(teammate).expect(404);
    await draft.start(outsider).expect(404);
    await draft
      .start(salesman, { shopId: (await createShop(admin)).id })
      .expect(404);
    await draft
      .start(salesman, {
        photo: { ...draft.photo, capturedAt: '2024-01-01T00:00:00Z' },
      })
      .expect(404);
    await draft.start().expect(201);
  });

  it('requires an actual JPEG and strict camera metadata before reserving any object', async () => {
    const draft = await capture();
    const write = vi.spyOn(visitPhotoStore, 'put');
    for (const fields of [
      { source: 'gallery' },
      { source: 'file' },
      { uri: 'file:///image.jpg' },
      { tenantId: admin.tenantId },
    ])
      await draft.upload(salesman, jpeg, fields).expect(400);
    await draft.upload(salesman, jpeg, {}, 'image/png').expect(415);
    await draft.upload(salesman, Buffer.from('not an image')).expect(400);
    await draft
      .upload(salesman, Buffer.alloc(MAX_VISIT_PHOTO_BYTES + 1))
      .expect(413);
    expect(write).not.toHaveBeenCalled();
    expect((await draft.ref.get()).exists).toBe(false);
  });

  it('recovers a lost storage acknowledgement and rejects reuse with different bytes', async () => {
    const draft = await capture();
    const put = visitPhotoStore.put;
    const write = vi
      .spyOn(visitPhotoStore, 'put')
      .mockImplementationOnce(async (key, data) => {
        await put(key, data);
        throw new CommandError(503, 'Connection failed');
      });
    await draft.upload().expect(503);
    await draft.start().expect(409);
    await draft.upload().expect(200, draft.photo);
    await draft.upload().expect(200, draft.photo);
    expect(write).toHaveBeenCalledTimes(2);
    expect(write.mock.calls[0][0]).toBe(write.mock.calls[1][0]);
    await draft
      .upload(salesman, await sharp(jpeg).negate().jpeg().toBuffer())
      .expect(409);
    await draft
      .upload(salesman, jpeg, { capturedAt: '2026-01-01T00:00:00.000Z' })
      .expect(409);
    await draft.start().expect(201);
  });

  it('records an explicit failed upload for review and expires its abandoned object', async () => {
    const draft = await capture();
    await draft.upload().expect(200);
    const remove = vi.spyOn(visitPhotoStore, 'remove');
    await cleanupVisitPhotoUploads();
    expect(remove).not.toHaveBeenCalled();
    await draft.ref.update({ cleanupAfter: new Date(0).toISOString() });
    await draft.start().expect(409);
    const { body: visit } = await draft
      .start(salesman, {
        photo: { source: 'missing', reason: 'upload_failed' },
      })
      .expect(201);
    expect(visit).toMatchObject({
      hadLivePhoto: false,
      missingPhotoReason: 'upload_failed',
      reviewStatus: 'review_required',
    });
    await read(visit.id, admin.cookie).expect(404);
    await cleanupVisitPhotoUploads();
    expect(remove).toHaveBeenCalledTimes(1);
    expect((await draft.ref.get()).exists).toBe(false);
    await expect(
      visitPhotoStore.get(remove.mock.calls[0][0]),
    ).rejects.toThrow();
  });

  it('rejects an upload acknowledgement after revocation and allows the same account to recover it', async () => {
    const user = { ...teammate, cookie: await signIn(teammate.email) };
    const { body } = await request(app)
      .get('/api/auth/get-session')
      .set('Cookie', user.cookie)
      .expect(200);
    const draft = await capture();
    const put = visitPhotoStore.put;
    vi.spyOn(visitPhotoStore, 'put').mockImplementationOnce(
      async (key, data) => {
        await put(key, data);
        await db.collection('sessions').doc(body.session.id).delete();
      },
    );
    await draft.upload(user).expect(401);
    expect((await draft.ref.get()).get('state')).toBe('uploading');
    await draft.upload(teammate).expect(200);
    const { body: visit } = await draft.start(teammate).expect(201);
    await read(visit.id, user.cookie).expect(401);
    await read(visit.id, teammate.cookie).expect(200);
  });

  it('honors cancellation during JPEG validation before any storage reservation', async () => {
    const draft = await capture();
    const validate = photoStore.validateVisitPhoto;
    vi.spyOn(photoStore, 'validateVisitPhoto').mockImplementationOnce(
      async (bytes) => {
        await draft.cancel().expect(204);
        return validate(bytes);
      },
    );
    const write = vi.spyOn(visitPhotoStore, 'put');
    await draft.upload().expect(409);
    await draft.start().expect(404);
    expect(write).not.toHaveBeenCalled();
    // A cancellation applies only to its Salesman, even before a draft exists.
    await draft.upload(teammate).expect(200);
    await draft.start(teammate).expect(201);
  });

  it('blocks delayed retries after object deletion and expires the cancellation marker', async () => {
    const draft = await capture();
    const write = vi.spyOn(visitPhotoStore, 'put');
    await draft.upload().expect(200);
    await draft.cancel().expect(204);
    expect((await draft.ref.get()).exists).toBe(false);
    await expect(visitPhotoStore.get(write.mock.calls[0][0])).rejects.toThrow();
    await draft.upload().expect(409);
    await draft.start().expect(404);
    expect(write).toHaveBeenCalledTimes(1);
    const marker = draft.ref.parent.doc(
      salesman.id + '_' + draft.photo.mediaId,
    );
    expect((await marker.get()).data()).toEqual({
      state: 'cancelled',
      cleanupAfter: expect.any(String),
    });
    await marker.update({ cleanupAfter: new Date(0).toISOString() });
    await cleanupVisitPhotoUploads();
    expect((await marker.get()).exists).toBe(false);
  });

  it('keeps cancellation effective through a storage failure and retries deletion', async () => {
    const draft = await capture();
    await draft.upload().expect(200);
    const remove = vi
      .spyOn(visitPhotoStore, 'remove')
      .mockRejectedValueOnce(new CommandError(503, 'Storage unavailable'));
    await draft.cancel().expect(503);
    await draft.start().expect(409);
    expect((await draft.ref.get()).get('state')).toBe('deleting');
    await draft.ref.update({ cleanupAfter: new Date(0).toISOString() });
    await cleanupVisitPhotoUploads();
    expect(remove).toHaveBeenCalledTimes(2);
    expect((await draft.ref.get()).exists).toBe(false);
    await draft.cancel().expect(204);
  });

  it('cancels a pending write without letting its late acknowledgement resurrect the draft', async () => {
    const draft = await capture();
    const put = visitPhotoStore.put;
    vi.spyOn(visitPhotoStore, 'put').mockImplementationOnce(
      async (key, data) => {
        await draft.cancel().expect(204);
        await put(key, data);
      },
    );
    await draft.upload().expect(409);
    await draft.start().expect(409);
    await draft.ref.update({ cleanupAfter: new Date(0).toISOString() });
    await cleanupVisitPhotoUploads();
    expect((await draft.ref.get()).exists).toBe(false);
  });

  it('serializes cancellation with Visit attachment', async () => {
    const draft = await capture();
    await draft.upload().expect(200);
    const [start, cancel] = await Promise.all([draft.start(), draft.cancel()]);
    if (start.status === 201) {
      expect(cancel.status).toBe(409);
      await read(start.body.id, admin.cookie).expect(200);
    } else {
      expect([404, 409]).toContain(start.status);
      expect(cancel.status).toBe(204);
      expect((await draft.ref.get()).exists).toBe(false);
    }
  });

  it('cleans up a slow write even after the retry was acknowledged and cancelled', async () => {
    const draft = await capture();
    const put = visitPhotoStore.put;
    const write = vi
      .spyOn(visitPhotoStore, 'put')
      .mockImplementationOnce(async (key, data) => {
        await draft.upload().expect(200);
        await draft.cancel().expect(204);
        await put(key, data);
      });
    await draft.upload().expect(409);
    expect((await draft.ref.get()).get('state')).toBe('deleting');
    await draft.ref.update({ cleanupAfter: new Date(0).toISOString() });
    await cleanupVisitPhotoUploads();
    expect((await draft.ref.get()).exists).toBe(false);
    await expect(visitPhotoStore.get(write.mock.calls[0][0])).rejects.toThrow();
  });

  it('requires final resolution plus a year and no holds, then records removal only after storage confirms it', async () => {
    const draft = await capture();
    await draft.upload().expect(200);
    const { body: visit } = await draft.start().expect(201);
    const ref = visitRef(visit.id);
    const purge = () =>
      purgeVisitEvidence(
        admin.tenantId,
        visit.id,
        new Date().toISOString(),
        false,
      );
    const remove = vi.spyOn(visitPhotoStore, 'remove');
    const old = '2024-02-01T12:34:56.000Z';
    expect(visitEvidencePurgeAfter(old)).toBe('2025-02-01T12:34:56.000Z');
    await ref.update({ resolvedAt: old });
    await purge();
    await ref.update({
      reviewStatus: 'admin_accepted',
      resolvedAt: new Date().toISOString(),
    });
    await purge();
    await ref.update({ resolvedAt: old, disputeOpen: true });
    await purge();
    await ref.update({ disputeOpen: false, legalHold: true });
    await purge();
    expect(remove).not.toHaveBeenCalled();
    await read(visit.id, admin.cookie).expect(200);
    await ref.update({ legalHold: false });
    remove.mockRejectedValueOnce(
      new CommandError(503, 'Unable to confirm removal'),
    );
    await expect(purge()).rejects.toThrow('Unable to confirm removal');
    expect((await draft.ref.get()).get('state')).toBe('purging');
    expect((await ref.get()).data()).not.toHaveProperty('photoPurgedAt');
    await read(visit.id, admin.cookie).expect(404);
    await purge();
    await purge();
    expect(remove).toHaveBeenCalledTimes(2);
    expect((await draft.ref.get()).exists).toBe(false);
    const receipt = (await ref.get()).data()!;
    expect(receipt).toMatchObject({
      hadLivePhoto: true,
      photoPurgedAt: expect.any(String),
      photoId: null,
      reviewStatus: 'admin_accepted',
    });
    expect(JSON.stringify(receipt)).not.toContain(draft.photo.mediaId);
    await expect(
      visitPhotoStore.get(remove.mock.calls[0][0]),
    ).rejects.toThrow();
  });
});
