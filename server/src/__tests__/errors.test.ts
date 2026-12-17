import { describe, expect, it } from 'vitest';
import { GrpcStatus } from 'firebase-admin/firestore';
import { requestError, CommandError } from '../db/errors.js';

describe('Firestore error responses', () => {
  it.each([
    [GrpcStatus.ALREADY_EXISTS, 409],
    [GrpcStatus.ABORTED, 409],
    [GrpcStatus.DEADLINE_EXCEEDED, 503],
    [GrpcStatus.UNAVAILABLE, 503],
    [GrpcStatus.RESOURCE_EXHAUSTED, 503],
  ])('maps %s without leaking document contents', (code, status) => {
    const failure = requestError(
      Object.assign(new Error('secret'), { code, details: 'secret' }),
    );
    expect(failure?.status).toBe(status);
    expect(JSON.stringify(failure)).not.toContain('secret');
  });

  it('returns a safe application conflict with the current record', () => {
    expect(
      requestError(new CommandError(409, 'Refresh', { version: 2 })),
    ).toEqual({
      status: 409,
      body: { error: 'Refresh', current: { version: 2 } },
    });
  });

  it('leaves unexpected failures to the generic server error handler', () => {
    expect(requestError(new Error('secret'))).toBeUndefined();
    expect(requestError({ code: GrpcStatus.INTERNAL })).toBeUndefined();
  });
});
