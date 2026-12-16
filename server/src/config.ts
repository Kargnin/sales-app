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

export function publicAppOrigin(
  value: string,
  production: boolean,
  key = 'PUBLIC_APP_ORIGIN',
): string {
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
    throw new Error(`${key} must be a web origin and use HTTPS in production.`);
  }
  return url.origin;
}

function secret(key: string) {
  const value = requireEnv(key);
  if (value.length < 32)
    throw new Error(`${key} must be at least 32 characters.`);
  return value;
}

const production = process.env.NODE_ENV === 'production';
export const config = {
  PUBLIC_APP_ORIGIN: publicAppOrigin(
    requireEnv('PUBLIC_APP_ORIGIN'),
    production,
  ),
  BETTER_AUTH_URL: publicAppOrigin(
    requireEnv('BETTER_AUTH_URL'),
    production,
    'BETTER_AUTH_URL',
  ),
  BETTER_AUTH_SECRET: secret('BETTER_AUTH_SECRET'),
  GOOGLE_CLIENT_ID: requireEnv('GOOGLE_CLIENT_ID'),
  GOOGLE_CLIENT_SECRET: requireEnv('GOOGLE_CLIENT_SECRET'),
  APPLE_CLIENT_ID: requireEnv('APPLE_CLIENT_ID'),
  APPLE_CLIENT_SECRET: requireEnv('APPLE_CLIENT_SECRET'),
  ORDER_LINK_SECRET: secret('ORDER_LINK_SECRET'),
  PORT: parseInt(process.env.PORT || '3001', 10),
  GCLOUD_PROJECT: firebaseProject(process.env),
  REDIS_URL: process.env.REDIS_URL,
} as const;
