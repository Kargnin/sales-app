import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { toNodeHandler } from 'better-auth/node';
import { getAuth } from 'firebase-admin/auth';
import { z } from 'zod';
import { apiErrorSchema, firebaseTokenSchema } from '@sales-app/shared';
import { auth } from './auth.js';
import { db, firebaseApp } from './db/connection.js';
import { checkActor } from './db/schema.js';
import { authenticate, identify } from './middleware/authenticate.js';
import { InvalidInput, validate } from './middleware/validate.js';
import { requestError } from './db/errors.js';
import { config } from './config.js';
import { requestId } from './middleware/requestId.js';
import { requestLogger } from './middleware/requestLogger.js';
import authRouter from './routes/auth.routes.js';
import usersRouter from './routes/users.routes.js';
import tenantRouter from './routes/tenant.routes.js';
import shopsRouter from './routes/shops.routes.js';
import visitsRouter from './routes/visits.routes.js';
import ordersRouter from './routes/orders.routes.js';
import productsRouter from './routes/products.routes.js';
import { notificationsRouter } from './routes/notifications.routes.js';
import dashboardRouter from './routes/dashboard.routes.js';
import { telemetry } from './routes/telemetry.routes.js';

export const app = express();

// ─── Global Middleware ───────────────────────────────
app.use(helmet());
app.use(cors({ origin: config.PUBLIC_APP_ORIGIN, credentials: true }));
app.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

// CORS alone cannot stop a browser submitting a cookie-bearing form.
const trustedOrigin: express.RequestHandler = (req, res, next) => {
  if (req.headers.origin && req.headers.origin !== config.PUBLIC_APP_ORIGIN) {
    res.status(403).json({ error: 'Untrusted request origin' });
    return;
  }
  next();
};

// Reports have a smaller body limit and never enter the request logger.
app.post('/api/telemetry', trustedOrigin, telemetry);
app.use(requestId);
app.use(requestLogger);

// Better Auth consumes the raw request, including Apple's form POST.
// Publish only the provider, session and Expo browser endpoints we use.
const handleAuth = toNodeHandler(auth);
for (const path of [
  '/api/auth/sign-in/social',
  ...Object.keys(config.AUTH_PROVIDERS).map(
    (provider) => `/api/auth/callback/${provider}`,
  ),
  '/api/auth/expo-authorization-proxy',
])
  app.all(path, handleAuth);

// Refuse a stale tab before Better Auth can revoke or replace the new cookie.
app.all(
  ['/api/auth/get-session', '/api/auth/sign-out'],
  (req, res, next) =>
    req.get('X-Expected-User') === undefined
      ? next()
      : identify(req, res, next),
  handleAuth,
);

app.use(trustedOrigin);
app.use(express.json({ limit: '1mb' }));

// ─── Routes ──────────────────────────────────────────
app.post(
  '/auth/firebase-token',
  authenticate,
  validate(z.object({}).strict().optional()),
  async (req, res) => {
    const actor = req.user!;
    await db.runTransaction((tx) => checkActor(tx, actor), { readOnly: true });
    const { sub, sid, tenantId, role, tokenVersion } = actor;
    const token = await getAuth(firebaseApp).createCustomToken(sub, {
      sid,
      tenantId,
      role,
      tokenVersion,
    });
    res.json(firebaseTokenSchema.parse({ token }));
  },
);
app.use('/auth', authRouter);
app.use('/api/users', usersRouter);
app.use('/api/tenant', tenantRouter);
app.use('/api/shops', shopsRouter);
app.use('/api/visits', visitsRouter);
app.use('/api/orders', ordersRouter);
app.use('/api/products', productsRouter);
app.use('/api/notifications', notificationsRouter);
app.use('/api/dashboard', dashboardRouter);

// ─── Health Check ────────────────────────────────────
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    version: '0.1.0',
  });
});

// ─── 404 Handler ─────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// ─── Global Error Handler ────────────────────────────
app.use(
  (
    err: unknown,
    req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    if (err instanceof InvalidInput) {
      res.status(400).json(err.response());
      return;
    }
    if (err && typeof err === 'object' && 'type' in err) {
      if (err.type === 'entity.parse.failed') {
        res.status(400).json({ error: 'Invalid JSON' });
        return;
      }
      if (err.type === 'entity.too.large') {
        res.status(413).json({ error: 'Request body too large' });
        return;
      }
    }
    const failure = requestError(err);
    if (failure) {
      res.status(failure.status).json(apiErrorSchema.parse(failure.body));
      return;
    }
    // Keep credentials, document contents and SDK diagnostics out of responses and logs.
    console.error(
      JSON.stringify({
        level: 'error',
        requestId: req.requestId,
        message: 'Unhandled request error',
        timestamp: new Date().toISOString(),
      }),
    );
    res.status(500).json({ error: 'Internal server error' });
  },
);
