import 'dotenv/config';
import { z } from 'zod';
import { isGoogleLocalProfile } from '@sales-app/shared';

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

export function visitS3Endpoint(value: string, project: string) {
  const demo = project.startsWith('demo-');
  const origin = publicAppOrigin(value, !demo, 'VISIT_S3_ENDPOINT');
  if (demo && new URL(origin).hostname !== '127.0.0.1') {
    throw new Error('Demo Visit storage must be on loopback.');
  }
  return origin;
}

export function umamiSettings(env: NodeJS.ProcessEnv) {
  if (
    env.NODE_ENV !== 'production' ||
    !env.GCLOUD_PROJECT ||
    env.GCLOUD_PROJECT.trim().startsWith('demo-') ||
    env.FIRESTORE_EMULATOR_HOST ||
    env.FIREBASE_AUTH_EMULATOR_HOST
  )
    return undefined;
  const website = z.string().uuid().safeParse(env.UMAMI_WEBSITE_ID?.trim());
  return website.success ? website.data : undefined;
}

const production = process.env.NODE_ENV === 'production';
const project = firebaseProject(process.env);
const port = parseInt(process.env.PORT || '3001', 10);
const webOrigin = publicAppOrigin(requireEnv('PUBLIC_APP_ORIGIN'), production);
const apiUrl = publicAppOrigin(
  requireEnv('BETTER_AUTH_URL'),
  production,
  'BETTER_AUTH_URL',
);
const googleLocal = isGoogleLocalProfile({
  profile: process.env.AUTH_PROFILE,
  development: process.env.NODE_ENV === 'development',
  apiUrl,
  projectId: project,
  authHost: process.env.FIREBASE_AUTH_EMULATOR_HOST,
  dbHost: process.env.FIRESTORE_EMULATOR_HOST,
});
if (googleLocal && (port !== 3001 || webOrigin !== 'http://localhost:8081'))
  throw new Error(
    'The google-local profile requires port 3001 and web origin http://localhost:8081.',
  );

export const config = {
  PUBLIC_APP_ORIGIN: webOrigin,
  UMAMI_WEBSITE_ID: umamiSettings(process.env),
  BETTER_AUTH_URL: apiUrl,
  BETTER_AUTH_SECRET: secret('BETTER_AUTH_SECRET'),
  AUTH_PROVIDERS: {
    google: {
      clientId: requireEnv('GOOGLE_CLIENT_ID'),
      clientSecret: requireEnv('GOOGLE_CLIENT_SECRET'),
    },
    ...(!googleLocal && {
      apple: {
        clientId: requireEnv('APPLE_CLIENT_ID'),
        clientSecret: requireEnv('APPLE_CLIENT_SECRET'),
      },
    }),
  },
  HOST: googleLocal ? '127.0.0.1' : undefined,
  ORDER_LINK_SECRET: secret('ORDER_LINK_SECRET'),
  // Emulator fixtures must never reach a hosted signature provider.
  DOCUMENSO_API_KEY: project.startsWith('demo-')
    ? undefined
    : process.env.DOCUMENSO_API_KEY?.trim(),
  PORT: port,
  GCLOUD_PROJECT: project,
  VISIT_S3: {
    endpoint: visitS3Endpoint(requireEnv('VISIT_S3_ENDPOINT'), project),
    region: requireEnv('VISIT_S3_REGION'),
    bucket: requireEnv('VISIT_S3_BUCKET'),
    credentials: {
      accessKeyId: requireEnv('VISIT_S3_ACCESS_KEY_ID'),
      secretAccessKey: requireEnv('VISIT_S3_SECRET_ACCESS_KEY'),
    },
  },
} as const;
