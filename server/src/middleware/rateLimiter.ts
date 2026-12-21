import { MemoryStore, rateLimit } from 'express-rate-limit';

interface RateLimiterOptions {
  windowMs: number;
  max: number;
  message: string;
}

// Each limiter has a separate budget in this API process.
export function rateLimiter({ windowMs, max, message }: RateLimiterOptions) {
  return rateLimit({
    windowMs,
    limit: max,
    message: { error: message },
    standardHeaders: true,
    legacyHeaders: false,
    store: new MemoryStore(),
  });
}
