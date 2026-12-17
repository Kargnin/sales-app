import { once } from 'node:events';
import { createServer, get, type ServerResponse } from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import { createShutdown } from '../shutdown.js';

describe('Server shutdown', () => {
  it('stops new work, drains the current request and closes resources once', async () => {
    const server = createServer();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string')
      throw new Error('Missing server address');

    const incoming = once(server, 'request');
    const request = get(`http://127.0.0.1:${address.port}/`, { agent: false });
    const completed = once(request, 'close');
    const [, response] = (await incoming) as [unknown, ServerResponse];
    const closeResources = vi.fn(async () => {});
    const shutdown = createShutdown(server, closeResources);
    const first = shutdown();
    expect(server.listening).toBe(false);
    expect(shutdown()).toBe(first);
    expect(closeResources).not.toHaveBeenCalled();

    response.end('ok');
    await Promise.all([first, completed]);
    await shutdown();
    expect(closeResources).toHaveBeenCalledTimes(1);
  });

  it('closes resources if the listener failed to start', async () => {
    const closeResources = vi.fn(async () => {});
    await createShutdown(createServer(), closeResources)();
    expect(closeResources).toHaveBeenCalledTimes(1);
  });

  it('reports cleanup failure without closing resources twice', async () => {
    const closeResources = vi
      .fn()
      .mockRejectedValue(new Error('cleanup failed'));
    const shutdown = createShutdown(createServer(), closeResources);
    await expect(shutdown()).rejects.toThrow('cleanup failed');
    await expect(shutdown()).rejects.toThrow('cleanup failed');
    expect(closeResources).toHaveBeenCalledTimes(1);
  });
});
