import { randomBytes } from 'node:crypto';

if (process.env.NODE_ENV && process.env.NODE_ENV !== 'development')
  throw new Error('The google-local launcher is for development only.');

// Use the dedicated Google client file through the normal dotenv loader.
// Never inherit another project's OAuth client or load the developer's .env.
delete process.env.GOOGLE_CLIENT_ID;
delete process.env.GOOGLE_CLIENT_SECRET;
Object.assign(process.env, {
  NODE_ENV: 'development',
  AUTH_PROFILE: 'google-local',
  DOTENV_CONFIG_PATH: '.env.google-dev.local',
  PORT: '3001',
  BETTER_AUTH_URL: 'http://localhost:3001',
  PUBLIC_APP_ORIGIN: 'http://localhost:8081',
  BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
  ORDER_LINK_SECRET: randomBytes(32).toString('hex'),
  GCLOUD_PROJECT: 'demo-sales-app',
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:18180',
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:19089',
  REDIS_URL: '',
  VISIT_S3_ENDPOINT: 'http://127.0.0.1:19090',
  VISIT_S3_REGION: 'us-east-1',
  VISIT_S3_BUCKET: 'demo-visit-photos',
  VISIT_S3_ACCESS_KEY_ID: 'demo',
  VISIT_S3_SECRET_ACCESS_KEY: 'demo',
});

await import('./index.js');
