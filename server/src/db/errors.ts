import { GrpcStatus } from 'firebase-admin/firestore';

// Throw inside runTransaction so an invalid command cannot commit partial writes.
export class CommandError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly current?: unknown,
  ) {
    super(message);
  }
}

export function requestError(error: unknown) {
  if (error instanceof CommandError) {
    return {
      status: error.status,
      body: { error: error.message, current: error.current },
    };
  }
  // Firestore diagnostics can include private values or internal paths.
  if (!error || typeof error !== 'object' || !('code' in error)) return;
  switch (error.code) {
    case GrpcStatus.ALREADY_EXISTS:
      return {
        status: 409,
        body: { error: 'A record with these details already exists' },
      };
    case GrpcStatus.ABORTED:
      return {
        status: 409,
        body: { error: 'The record has changed. Refresh and try again.' },
      };
    case GrpcStatus.DEADLINE_EXCEEDED:
    case GrpcStatus.RESOURCE_EXHAUSTED:
    case GrpcStatus.UNAVAILABLE:
      return {
        status: 503,
        body: { error: 'Database temporarily unavailable' },
      };
  }
}
