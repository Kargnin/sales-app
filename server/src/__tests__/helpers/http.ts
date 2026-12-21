import { once } from 'node:events';
import { createServer } from 'node:http';
import { afterAll, beforeAll } from 'vitest';
import { app as expressApp } from '../../app.js';
import { testEnvironment } from './environment.js';

// Give Supertest one loopback listener per suite. Passing Express directly
// would open a new wildcard listener on an ephemeral port for every request.
export const app = createServer(expressApp);

beforeAll(async () => {
  // A browser must reach the exact origin used for provider callbacks.
  const port =
    process.env.ADMIN_BROWSER === '1'
      ? Number(new URL(testEnvironment.BETTER_AUTH_URL).port)
      : 0;
  app.listen(port, '127.0.0.1');
  await once(app, 'listening');
});

afterAll(() => app[Symbol.asyncDispose]());
