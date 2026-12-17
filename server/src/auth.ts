import { expo } from '@better-auth/expo';
import { authProviderSchema, userSchema } from '@sales-app/shared';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { deleteSessionCookie } from 'better-auth/cookies';
import { firestoreAdapter } from 'better-auth-firestore';
import { config } from './config.js';
import { db } from './db/connection.js';
import { membershipRef, reserveUserId, tenantRef } from './db/schema.js';
import { recoverableClosure } from './services/identity-erasure.service.js';

const webCallback = config.PUBLIC_APP_ORIGIN + '/auth/callback';
const nativeCallback = 'bmstudiosales://auth/callback';

export const auth = betterAuth<BetterAuthOptions>({
  baseURL: config.BETTER_AUTH_URL,
  secret: config.BETTER_AUTH_SECRET,
  database: firestoreAdapter({ firestore: db, migrationChecks: false }),
  advanced: {
    database: { generateId: 'uuid' },
    // Keep Better Auth's origin checks enabled in the emulator suite too.
    disableOriginCheck: false,
  },
  plugins: [expo()],
  trustedOrigins: [
    config.PUBLIC_APP_ORIGIN,
    'bmstudiosales://',
    'https://appleid.apple.com',
  ],
  socialProviders: {
    google: {
      clientId: config.GOOGLE_CLIENT_ID,
      clientSecret: config.GOOGLE_CLIENT_SECRET,
    },
    apple: {
      clientId: config.APPLE_CLIENT_ID,
      clientSecret: config.APPLE_CLIENT_SECRET,
    },
  },
  account: {
    accountLinking: { enabled: false },
    updateAccountOnSignIn: false,
  },
  user: {
    async validateUserInfo({ user, source }, ctx) {
      const email = userSchema.shape.email.safeParse(user.email);
      if (
        source.method !== 'oauth' ||
        !authProviderSchema.safeParse(source.oauth?.providerId).success ||
        user.emailVerified !== true ||
        !email.success
      )
        return { error: 'email_not_verified' };

      // Returning sign-ins must still assert the originally verified address.
      if (source.action === 'sign-in') {
        const stored =
          user.id && (await ctx.context.internalAdapter.findUserById(user.id));
        if (!stored || stored.email !== email.data)
          return { error: 'account_mismatch' };
      }
    },
  },
  databaseHooks: {
    session: {
      create: {
        async before(session) {
          const member = (await membershipRef(session.userId).get()).data();
          if (!member) return;
          if (member.status === 'offboarding') return false;
          const tenant = (await tenantRef(member.tenantId).get()).data();
          if (
            tenant?.status !== 'active' &&
            !recoverableClosure(session.userId, member, tenant)
          )
            return false;
        },
      },
    },
    user: {
      create: {
        async before(user) {
          const email = userSchema.shape.email.parse(user.email);
          const id = await db.runTransaction((tx) => reserveUserId(tx, email));
          return { data: { ...user, id, email } };
        },
      },
    },
    // The app needs only the provider binding. It never calls provider APIs.
    account: {
      create: {
        async before(account) {
          return {
            data: {
              ...account,
              accessToken: null,
              refreshToken: null,
              idToken: null,
            },
          };
        },
      },
    },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path === '/sign-in/social') {
        const { callbackURL, errorCallbackURL, newUserCallbackURL, idToken } =
          ctx.body;
        if (
          ![webCallback, nativeCallback].includes(callbackURL) ||
          (errorCallbackURL && errorCallbackURL !== callbackURL) ||
          newUserCallbackURL ||
          idToken
        )
          throw new APIError('BAD_REQUEST', {
            message: 'Invalid sign-in request',
          });
      }
      if (ctx.path === '/sign-out') {
        // Better Auth's default sign-out acknowledges even a failed database
        // delete. Wait for revocation before clearing the cookie or acknowledging.
        const token = await ctx.getSignedCookie(
          ctx.context.authCookies.sessionToken.name,
          ctx.context.secret,
        );
        if (token) await ctx.context.internalAdapter.deleteSession(token);
        deleteSessionCookie(ctx);
        return ctx.json({ success: true });
      }
    }),
  },
  // Send unexpected errors to Express's redacted handler. Provider and SDK
  // diagnostics can include raw identities, state or credentials.
  onAPIError: { errorURL: webCallback, throw: true },
  logger: { disabled: true },
  telemetry: { enabled: false },
});
