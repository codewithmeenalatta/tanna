import os from 'node:os';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/__tests__/**/*.test.ts'],
    // The first run may download a MongoDB binary for mongodb-memory-server.
    hookTimeout: 180_000,
    testTimeout: 60_000,
    fileParallelism: false,
    env: {
      NODE_ENV: 'test',
      // Tests connect to an in-memory MongoDB; this placeholder only satisfies the env check.
      MONGODB_URI: 'mongodb://127.0.0.1:27017/placeholder',
      MONGODB_DB_NAME: 'taana-test',
      JWT_SECRET: 'test-only-secret-change-me-0123456789',
      CLIENT_URL: 'http://localhost:5173',
      // Empty values win over a developer's .env, so tests never call paid AI engines.
      FASHN_API_KEY: '',
      REPLICATE_API_TOKEN: '',
      TRYON_PROVIDER: '',
      TRYON_API_KEY: '',
      HF_TOKEN: '',
      HF_SPACE: 'yisol/IDM-VTON',
      HF_BACKUP_SPACES: 'jallenjia/Change-Clothes-AI,franciszzj/Leffa,levihsu/OOTDiffusion',
      UPLOAD_DIR: path.join(os.tmpdir(), 'taana-test-uploads'),
      // The same for payments, email and the seller: tests never charge, email or depend on real details.
      RAZORPAY_KEY_ID: '',
      RAZORPAY_KEY_SECRET: '',
      RAZORPAY_WEBHOOK_SECRET: '',
      SMTP_HOST: '',
      SMTP_USER: '',
      SMTP_PASS: '',
      SMTP_FROM: '',
      BREVO_API_KEY: '',
      BREVO_SENDER_EMAIL: '',
      BREVO_SENDER_NAME: '',
      SELLER_ADDRESS: '',
      SELLER_STATE: '',
      SELLER_GSTIN: '',
    },
  },
});
