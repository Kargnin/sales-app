import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';

assert.equal(process.env.GCLOUD_PROJECT, 'demo-sales-app');
const env = {
  ...process.env,
  NODE_ENV: 'test',
  PUBLIC_APP_ORIGIN: 'http://localhost:8081',
  ORDER_LINK_SECRET: 'local-test-only-link-key-123456789',
  JWT_SECRET: 'test-access-only',
  JWT_REFRESH_SECRET: 'test-refresh-only',
  REDIS_URL: '',
  PORT: '0',
};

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
