import { createHash, randomUUID } from 'node:crypto';
import { json, type RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import {
  telemetryRequestSchema,
  type TelemetryRequest,
} from '@sales-app/shared';
import { config } from '../config.js';

// Umami has distinct event and error envelopes. Build both from scratch.
// No request URL, SDK metadata, inbound headers or raw stack can cross here.
function umamiPayload(
  website: string,
  { report, platform, salt }: TelemetryRequest,
) {
  const common = {
    website,
    url: '/',
    salt: createHash('sha256').update(salt).digest('hex'),
  };
  if (report.event !== 'app_error') {
    return {
      type: 'event' as const,
      payload: {
        ...common,
        hostname: new URL(config.PUBLIC_APP_ORIGIN).hostname,
        name: report.event,
        data: { platform, outcome: report.outcome },
      },
    };
  }
  const frames = report.kind.startsWith('Android') ? undefined : report.frames;
  return {
    type: 'error' as const,
    payload: {
      ...common,
      version: 1,
      eventId: randomUUID(),
      timestamp: Date.now(),
      name: report.kind,
      message: report.event,
      handled: report.kind === 'RenderError',
      release: report.release,
      tags: {
        platform,
        component: report.component,
        category: report.category,
      },
      stack: frames
        ?.map(({ line, column }) => `at /${platform}.bundle:${line}:${column}`)
        .join('\n'),
    },
  };
}

// Bot filtering can return HTTP 200 without accepting the report.
const receipts = {
  event: z.object({
    cache: z.string().min(1),
    sessionId: z.string().uuid(),
    visitId: z.string().uuid(),
  }),
  error: z.object({ ok: z.literal(true) }),
};

export const telemetry: RequestHandler[] = [
  rateLimit({
    windowMs: 60_000,
    limit: 60,
    // Use only the direct peer. Never trust or log forwarded IP headers.
    keyGenerator: (req) => ipKeyGenerator(req.socket.remoteAddress!),
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many reports' },
  }),
  json({ limit: '2kb' }),
  async (req, res) => {
    const input = telemetryRequestSchema.safeParse(req.body);
    if (!input.success) {
      res.status(400).end();
      return;
    }
    const website = config.UMAMI_WEBSITE_ID;
    if (website) {
      try {
        const body = umamiPayload(website, input.data);
        const response = await fetch('https://gateway.umami.is/api/send', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'Mozilla/5.0 (Sales App)',
          },
          body: JSON.stringify(body),
          redirect: 'error',
          signal: AbortSignal.timeout(3_000),
        });
        const receipt = receipts[body.type].safeParse(await response.json());
        if (response.ok && receipt.success) {
          res.status(204).end();
          return;
        }
      } catch {
        // Discard provider errors, credentials and diagnostics.
      }
    }
    res.status(503).end();
  },
];
