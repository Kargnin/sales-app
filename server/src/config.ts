import 'dotenv/config';

function requireEnv(key: string): string {
  const value = process.env[key]?.trim();
  if (!value)
    throw new Error(`Required environment variable ${key} is not set.`);
  return value;
}

export function firebaseProject(env: NodeJS.ProcessEnv): string {
  const project = env.GCLOUD_PROJECT?.trim();
  if (!project) throw new Error('GCLOUD_PROJECT is required.');

  // Auth emulators issue unsigned tokens. Never let a deployed process trust them.
  const { FIRESTORE_EMULATOR_HOST: store, FIREBASE_AUTH_EMULATOR_HOST: auth } =
    env;
  if (env.NODE_ENV === 'test' || project.startsWith('demo-') || store || auth) {
    const local = /^127\.0\.0\.1:\d+$/;
    if (
      env.NODE_ENV === 'production' ||
      !project.startsWith('demo-') ||
      !store ||
      !local.test(store) ||
      !auth ||
      !local.test(auth)
    ) {
      throw new Error(
        'A demo project requires both Firestore and Auth on loopback. Emulators are not allowed in production or on live projects.',
      );
    }
  }
  return project;
}

export function publicAppOrigin(value: string, production: boolean): string {
  const url = new URL(value);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    (production && url.protocol !== 'https:') ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      'PUBLIC_APP_ORIGIN must be a web origin and use HTTPS in production.',
    );
  }
  return url.origin;
}

const orderLinkSecret = requireEnv('ORDER_LINK_SECRET');
if (orderLinkSecret.length < 32) {
  throw new Error('ORDER_LINK_SECRET must be at least 32 characters.');
}

export const config = {
  PUBLIC_APP_ORIGIN: publicAppOrigin(
    requireEnv('PUBLIC_APP_ORIGIN'),
    process.env.NODE_ENV === 'production',
  ),
  ORDER_LINK_SECRET: orderLinkSecret,
  JWT_SECRET: requireEnv('JWT_SECRET'),
  JWT_REFRESH_SECRET: requireEnv('JWT_REFRESH_SECRET'),
  PORT: parseInt(process.env.PORT || '3001', 10),
  GCLOUD_PROJECT: firebaseProject(process.env),
  REDIS_URL: process.env.REDIS_URL,
  CORS_ORIGIN: process.env.CORS_ORIGIN || 'http://localhost:5173',
} as const;
