import { describe, it, expect, vi } from 'vitest';
import { Request, Response, NextFunction } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { fieldGuard } from '../middleware/fieldGuard.js';
import { requestId } from '../middleware/requestId.js';
import { validate } from '../middleware/validate.js';
import { z } from 'zod';

function mockReq(overrides: Partial<Request> = {}): Request {
  return {
    headers: {},
    body: {},
    user: undefined,
    ...overrides,
  } as Request;
}

function mockRes(): Response {
  const res: any = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  res.setHeader = vi.fn().mockReturnValue(res);
  res.on = vi.fn().mockReturnValue(res);
  return res;
}

function mockNext(): NextFunction {
  return vi.fn();
}

describe('authorize middleware', () => {
  it('calls next() with the required permission', () => {
    const req = mockReq({
      user: { sub: 'u1', tenantId: 't1', role: 'admin', tokenVersion: 0 },
    });
    const res = mockRes();
    const next = mockNext();

    authorize('team:read')(req, res, next);

    expect(next).toHaveBeenCalled();
  });

  it('returns 401 when user is not authenticated', () => {
    const req = mockReq();
    const res = mockRes();
    const next = mockNext();

    authorize('team:read')(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.stringContaining('Unauthorized'),
      }),
    );
  });

  it('returns 403 without the required permission', () => {
    const req = mockReq({
      user: { sub: 'u1', tenantId: 't1', role: 'salesman', tokenVersion: 0 },
    });
    const res = mockRes();
    const next = mockNext();

    authorize('team:read')(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ error: expect.stringContaining('Forbidden') }),
    );
  });

  it('grants shared permissions across roles', () => {
    const req = mockReq({
      user: { sub: 'u1', tenantId: 't1', role: 'salesman', tokenVersion: 0 },
    });
    const res = mockRes();
    const next = mockNext();

    authorize('products:read')(req, res, next);

    expect(next).toHaveBeenCalled();
  });
});

describe('fieldGuard middleware', () => {
  it('strips forbidden fields from body', () => {
    const req = mockReq({
      user: { sub: 'u1', tenantId: 't1', role: 'admin', tokenVersion: 0 },
      body: { name: 'Test', tenantId: 'hacked-tenant' },
    });
    const res = mockRes();
    const next = mockNext();

    fieldGuard({ admin: { strip: ['tenantId'] } })(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(req.body.tenantId).toBeUndefined();
    expect(req.body.name).toBe('Test');
  });

  it('rejects request with forbidden fields', () => {
    const req = mockReq({
      user: { sub: 'u1', tenantId: 't1', role: 'salesman', tokenVersion: 0 },
      body: { name: 'Test', status: 'approved' },
    });
    const res = mockRes();
    const next = mockNext();

    fieldGuard({ salesman: { reject: ['status'] } })(req, res, next);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(next).not.toHaveBeenCalled();
  });

  it('calls next when user role has no rules', () => {
    const req = mockReq({
      user: { sub: 'u1', tenantId: 't1', role: 'admin', tokenVersion: 0 },
      body: { name: 'Test' },
    });
    const res = mockRes();
    const next = mockNext();

    fieldGuard({ salesman: { reject: ['status'] } })(req, res, next);

    expect(next).toHaveBeenCalled();
  });

  it('calls next when user is not authenticated', () => {
    const req = mockReq({ body: { status: 'bad' } });
    const res = mockRes();
    const next = mockNext();

    fieldGuard({ salesman: { reject: ['status'] } })(req, res, next);

    expect(next).toHaveBeenCalled();
  });

  it('does not reject when forbidden field is undefined in body', () => {
    const req = mockReq({
      user: { sub: 'u1', tenantId: 't1', role: 'salesman', tokenVersion: 0 },
      body: { name: 'Test' },
    });
    const res = mockRes();
    const next = mockNext();

    fieldGuard({ salesman: { reject: ['status'] } })(req, res, next);

    expect(next).toHaveBeenCalled();
  });
});

describe('requestId middleware', () => {
  it('generates a requestId when none is provided', () => {
    const req = mockReq();
    const res = mockRes();
    const next = mockNext();

    requestId(req, res, next);

    expect(req.requestId).toBeDefined();
    expect(req.requestId).toHaveLength(36); // UUID v4
    expect(res.setHeader).toHaveBeenCalledWith('X-Request-Id', req.requestId);
    expect(next).toHaveBeenCalled();
  });

  it('uses existing x-request-id header', () => {
    const existingId = 'my-custom-id';
    const req = mockReq({ headers: { 'x-request-id': existingId } });
    const res = mockRes();
    const next = mockNext();

    requestId(req, res, next);

    expect(req.requestId).toBe(existingId);
    expect(res.setHeader).toHaveBeenCalledWith('X-Request-Id', existingId);
  });
});

describe('validate middleware', () => {
  const testSchema = z.object({
    name: z.string().min(1),
    age: z.number().int().positive(),
  });

  it('calls next() when body is valid', () => {
    const req = mockReq({ body: { name: 'Test', age: 25 } });
    const res = mockRes();
    const next = mockNext();

    validate(testSchema)(req, res, next);

    expect(next).toHaveBeenCalled();
  });

  it('replaces req.body with parsed data', () => {
    const req = mockReq({
      body: { name: 'Test', age: 25, extraField: 'should-be-stripped' },
    });
    const res = mockRes();
    const next = mockNext();

    validate(testSchema)(req, res, next);

    expect(req.body).toEqual({ name: 'Test', age: 25 });
    expect((req.body as any).extraField).toBeUndefined();
  });

  it('returns 400 when body is invalid', () => {
    const req = mockReq({ body: { name: '', age: -5 } });
    const res = mockRes();
    const next = mockNext();

    validate(testSchema)(req, res, next);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ error: 'Validation failed' }),
    );
    expect(next).not.toHaveBeenCalled();
  });

  it('returns 400 when body is missing', () => {
    const req = mockReq({ body: {} });
    const res = mockRes();
    const next = mockNext();

    validate(testSchema)(req, res, next);

    expect(res.status).toHaveBeenCalledWith(400);
  });
});

describe('authenticate middleware', () => {
  it.each([undefined, 'Basic abc123'])(
    'rejects a missing or unsupported header %s',
    async (authorization) => {
      const req = mockReq({ headers: { authorization } });
      const res = mockRes();
      const next = mockNext();

      await authenticate(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(next).not.toHaveBeenCalled();
    },
  );
});
