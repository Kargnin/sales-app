import { Server } from 'node:http';
import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';

describe('Health Check', () => {
  it('imports without opening a port and serves the health endpoint', async () => {
    const listen = vi.spyOn(Server.prototype, 'listen');
    const { app } = await import('../app.js');
    expect(listen).not.toHaveBeenCalled();
    listen.mockRestore();

    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.version).toBe('0.1.0');
    expect(res.body.timestamp).toBeDefined();
  });
});
