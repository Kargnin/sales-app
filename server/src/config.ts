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

export const config = {
  JWT_SECRET: requireEnv('JWT_SECRET'),
  JWT_REFRESH_SECRET: requireEnv('JWT_REFRESH_SECRET'),
  PORT: parseInt(process.env.PORT || '3001', 10),
  GCLOUD_PROJECT: firebaseProject(process.env),
  REDIS_URL: process.env.REDIS_URL,
  CORS_ORIGIN: process.env.CORS_ORIGIN || 'http://localhost:5173',
} as const;
