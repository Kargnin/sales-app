import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {
  registerBusinessSchema,
  loginSchema,
  loginResponseSchema,
  logoutResponseSchema,
  refreshSchema,
  tokenPairSchema,
  verifyInviteSchema,
  verifiedInviteSchema,
  registerSalesmanSchema,
  type AuthPayload,
} from '@sales-app/shared';
import { db } from '../db/connection.js';
import { CommandError } from '../db/errors.js';
import {
  activeTenant,
  membershipRef,
  tenantRef,
  type Membership,
} from '../db/schema.js';
import { rateLimiter, validate } from '../middleware/index.js';
import { config } from '../config.js';
import {
  emailRef,
  inviteTenant,
  profile,
  registerMembership,
  usernameRef,
} from '../services/membership.service.js';

const router = Router();
router.use(
  rateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 100,
    message:
      'Too many authentication attempts from this IP, please try again later.',
  }),
);

function claims(user: Membership): AuthPayload {
  return {
    sub: user.id,
    tenantId: user.tenantId,
    role: user.role,
    tokenVersion: user.tokenVersion,
  };
}

function tokens(user: Membership) {
  const payload = claims(user);
  return {
    accessToken: jwt.sign(payload, config.JWT_SECRET, { expiresIn: '15m' }),
    refreshToken: jwt.sign(payload, config.JWT_REFRESH_SECRET, {
      expiresIn: '7d',
    }),
  };
}

function session(user: Membership, tenantName: string) {
  return loginResponseSchema.parse({
    ...tokens(user),
    user: { ...profile(user), tenantName },
  });
}

router.post('/register', validate(registerBusinessSchema), async (req, res) => {
  const { user, tenantName } = await registerMembership(req.body, {
    businessName: req.body.businessName,
  });
  res.status(201).json(session(user, tenantName));
});

router.post('/login', validate(loginSchema), async (req, res) => {
  const { username, password } = req.body;
  const ref = username.includes('@')
    ? emailRef(username)
    : usernameRef(username);
  const id = (await ref.get()).data()?.userId;
  const user = id ? (await membershipRef(id).get()).data() : undefined;
  if (
    !user ||
    user.id !== id ||
    user.status !== 'active' ||
    !(await bcrypt.compare(password, user.passwordHash))
  )
    throw new CommandError(401, 'Invalid credentials');
  const tenant = (await tenantRef(user.tenantId).get()).data();
  const current = activeTenant(claims(user), user, tenant);
  res.json(session(user, current.name));
});

router.post('/refresh', validate(refreshSchema), async (req, res) => {
  const { refreshToken } = req.body;
  try {
    const decoded = jwt.verify(
      refreshToken,
      config.JWT_REFRESH_SECRET,
    ) as AuthPayload;
    const user = (await membershipRef(decoded.sub).get()).data();
    if (!user || user.status !== 'active')
      throw new CommandError(401, 'User is inactive or no longer exists');
    if (decoded.tokenVersion !== user.tokenVersion)
      throw new CommandError(401, 'Refresh token has been revoked');
    const tenant = (await tenantRef(user.tenantId).get()).data();
    activeTenant(decoded, user, tenant);
    res.json(tokenPairSchema.parse(tokens(user)));
  } catch (error) {
    if (!(error instanceof jwt.JsonWebTokenError)) throw error;
    res.status(401).json({ error: 'Invalid or expired refresh token' });
  }
});

router.post('/logout', validate(refreshSchema), async (req, res) => {
  const { refreshToken } = req.body;
  try {
    const decoded = jwt.verify(
      refreshToken,
      config.JWT_REFRESH_SECRET,
    ) as AuthPayload;
    const ref = membershipRef(decoded.sub);
    await db.runTransaction(async (tx) => {
      const user = (await tx.get(ref)).data();
      if (user?.tokenVersion === decoded.tokenVersion)
        tx.update(ref, { tokenVersion: user.tokenVersion + 1 });
    });
  } catch (error) {
    if (!(error instanceof jwt.JsonWebTokenError)) throw error;
  }
  res.json(logoutResponseSchema.parse({ message: 'Logged out successfully' }));
});

router.post(
  '/verify-invite',
  validate(verifyInviteSchema),
  async (req, res) => {
    const tenantId = inviteTenant(req.body.token);
    const tenant = (await tenantRef(tenantId).get()).data();
    if (tenant?.status !== 'active' || tenant.id !== tenantId)
      throw new CommandError(404, 'Tenant not found');
    res.json(
      verifiedInviteSchema.parse({
        tenantId: tenant.id,
        tenantName: tenant.name,
        role: 'salesman',
      }),
    );
  },
);

router.post(
  '/register-salesman',
  validate(registerSalesmanSchema),
  async (req, res) => {
    const { user, tenantName } = await registerMembership(req.body, {
      inviteToken: req.body.token,
    });
    res.status(201).json(session(user, tenantName));
  },
);

export default router;
