import { z } from 'zod';

// Explicitly project a finite set of values. Never forward a raw exception,
// URL, user identifier, form value or arbitrary analytics property to PostHog.
export const telemetryEventSchema = z.discriminatedUnion('event', [
  z.object({
    event: z.enum([
      'sign_in',
      'shop_review',
      'visit_submission',
      'order_submission',
    ]),
    outcome: z.enum(['success', 'rejected', 'connection_error', 'error']),
  }),
  z.object({
    event: z.literal('app_error'),
    component: z.enum([
      'app',
      'auth',
      'shops',
      'visits',
      'orders',
      'team',
      'dashboard',
    ]),
    category: z.enum(['network', 'contract', 'render', 'unexpected']),
  }),
]);
export type TelemetryEvent = z.infer<typeof telemetryEventSchema>;

export function sanitizeTelemetry(input: unknown): TelemetryEvent | null {
  const result = telemetryEventSchema.safeParse(input);
  return result.success ? result.data : null;
}
