import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { S3 } from '@aws-sdk/client-s3';
import sharp from 'sharp';
import { s3VisitPhotos } from '../../services/s3-visit-photos.js';
import { testEnvironment } from './environment.js';

const docker = (...args: string[]) =>
  execFileSync('docker', args, { encoding: 'utf8' }).trim();
const bucket = testEnvironment.VISIT_S3_BUCKET;
const container = docker(
  'run',
  '--detach',
  '--rm',
  '--publish',
  '127.0.0.1::9090',
  '--volume',
  '/s3mockroot',
  '--env',
  'COM_ADOBE_TESTING_S3MOCK_STORE_ROOT=/s3mockroot',
  '--env',
  'COM_ADOBE_TESTING_S3MOCK_STORE_RETAIN_FILES_ON_EXIT=true',
  '--env',
  `COM_ADOBE_TESTING_S3MOCK_STORE_INITIAL_BUCKETS=${bucket}`,
  'adobe/s3mock:5.2.3@sha256:ab01a6946750f451ca215a47e91030695b260e4003b8a5a6201d25029b8fca92',
);

async function connect() {
  const address = docker('port', container, '9090/tcp');
  assert.match(address, /^127\.0\.0\.1:\d+$/);
  const endpoint = `http://${address}`;
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    const ready = await fetch(`${endpoint}/favicon.ico`, {
      signal: AbortSignal.timeout(1000),
    }).catch(() => undefined);
    if (ready?.ok)
      return {
        endpoint,
        region: testEnvironment.VISIT_S3_REGION,
        bucket,
        credentials: {
          accessKeyId: testEnvironment.VISIT_S3_ACCESS_KEY_ID,
          secretAccessKey: testEnvironment.VISIT_S3_SECRET_ACCESS_KEY,
        },
      };
    await setTimeout(250);
  }
  throw new Error('Loopback S3Mock did not become ready');
}

try {
  const key = `visit-photos/${randomUUID()}/${randomUUID()}`;
  const jpeg = await sharp({
    create: { width: 640, height: 480, channels: 3, background: 'orange' },
  })
    .jpeg()
    .toBuffer();
  const first = s3VisitPhotos(await connect());
  await first.put(key, jpeg);
  await first.put(key, jpeg);
  await assert.rejects(first.put(key, Buffer.from('different')), {
    status: 409,
  });

  docker('restart', container);
  const options = await connect();
  const second = s3VisitPhotos(options);
  assert.deepEqual(await second.get(key), jpeg);
  await second.remove(key);
  await second.remove(key);
  await assert.rejects(second.get(key), { status: 503 });

  const s3 = new S3({ ...options, forcePathStyle: true });
  await s3.putBucketVersioning({
    Bucket: bucket,
    VersioningConfiguration: { Status: 'Enabled' },
  });
  await assert.rejects(second.put(key, jpeg), { status: 503 });
  await assert.rejects(second.remove(key), { status: 503 });
  console.log(
    'Visit photo storage passed retry, restart, deletion and versioning checks.',
  );
} finally {
  docker('stop', container);
}
