import { once } from 'node:events';
import { createServer } from 'node:http';
import { afterAll, beforeAll } from 'vitest';
import { app as expressApp } from '../../app.js';

// Give Supertest one loopback listener per suite. Passing Express directly
// would open a new wildcard listener on an ephemeral port for every request.
export const app = createServer(expressApp);

beforeAll(async () => {
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
});

afterAll(() => app[Symbol.asyncDispose]());
