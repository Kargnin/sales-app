import { z } from 'zod';

// Keep only numeric bundle positions. Stack text, paths and symbols may
// contain private data, including the current URL on web.
const position = z.number().int().min(0).max(99_999_999);
export const telemetryFrameSchema = z.object({
  line: position,
  column: position,
});

// Both client and relay project onto this allowlist before transmission.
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
    release: z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/),
    kind: z.enum([
      'RenderError',
      'UnhandledError',
      'UnhandledRejection',
      'AndroidRuntimeCrash',
      'AndroidNativeCrash',
    ]),
    frames: z.array(telemetryFrameSchema).max(24).optional(),
  }),
]);
export type TelemetryEvent = z.infer<typeof telemetryEventSchema>;

export const telemetryRequestSchema = z.object({
  // A freshly random UUIDv4, rotated when private session state is cleared.
  salt: z
    .string()
    .regex(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    ),
  platform: z.enum(['android', 'ios', 'web']),
  report: telemetryEventSchema,
});
export type TelemetryRequest = z.infer<typeof telemetryRequestSchema>;

export function sanitizeTelemetry(input: unknown): TelemetryEvent | null {
  const result = telemetryEventSchema.safeParse(input);
  return result.success ? result.data : null;
}
