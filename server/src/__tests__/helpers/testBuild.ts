import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { testEnvironment } from './environment.js';

assert.equal(process.env.GCLOUD_PROJECT, 'demo-sales-app');
const env = {
  ...process.env,
  ...testEnvironment,
  PORT: '0',
};

// A marked restore must never bind HTTP. Only the standalone replay command
// can clear the marker after verifying the freshly staged emulator ledger.
assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^127\.0\.0\.1:\d+$/);
const app = initializeApp({ projectId: process.env.GCLOUD_PROJECT });
const db = getFirestore(app);
try {
  const marker = db.doc('retentionControl/restore');
  await marker.create({
    snapshotAt: new Date().toISOString(),
    receiptCount: 1,
    sealCount: 0,
  });
  const run = (file: string) =>
    promisify(execFile)(process.execPath, [file], { env, timeout: 15_000 });
  await assert.rejects(run('dist/replay-retention.js'), { code: 1 });
  await assert.rejects(run('dist/index.js'), { code: 1, stdout: '' });
  await marker.update({ receiptCount: 0 });
  await run('dist/replay-retention.js');
  assert.equal((await marker.get()).exists, false);
  console.log('Compiled server refused startup until retention replay passed.');
} finally {
  await db.terminate();
  await deleteApp(app);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  const server = spawn(process.execPath, ['dist/index.js'], {
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
    timeout: 15_000,
    killSignal: 'SIGKILL',
  });
  const exited = once(server, 'exit');
  try {
    const lines = createInterface({ input: server.stdout });
    const first = await lines[Symbol.asyncIterator]().next();
    assert.ok(first.value, 'Server exited before reporting readiness.');
    const { health } = JSON.parse(first.value);
    const response = await fetch(health, { signal: AbortSignal.timeout(5000) });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, 'ok');
    server.kill(signal);
    assert.deepEqual(await exited, [0, null]);
    console.log(`Compiled server passed health and ${signal} shutdown.`);
  } finally {
    if (server.exitCode === null && !server.signalCode) server.kill('SIGKILL');
  }
}
