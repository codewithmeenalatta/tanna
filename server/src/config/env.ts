import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

// Load server/.env no matter which folder the process was started from.
// Values that already exist in process.env (e.g. set by the test runner) are never overridden.
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

/** Keys whose empty value is meaningful and must not be treated as "unset". */
const KEEP_EMPTY = new Set(['DNS_SERVERS', 'HF_BACKUP_SPACES']);

const KEYS = [
  'NODE_ENV',
  'PORT',
  'CLIENT_URL',
  'MONGODB_URI',
  'MONGODB_DB_NAME',
  'DNS_SERVERS',
  'JWT_SECRET',
  'JWT_EXPIRES_IN',
  'COOKIE_SAMESITE',
  'FASHN_API_KEY',
  'REPLICATE_API_TOKEN',
  'REPLICATE_MODEL_VERSION',
  'HF_TOKEN',
  'HF_SPACE',
  'HF_BACKUP_SPACES',
  'UPLOAD_DIR',
  'RAZORPAY_KEY_ID',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_USER',
  'SMTP_PASS',
  'SMTP_FROM',
  'BREVO_API_KEY',
  'BREVO_SENDER_EMAIL',
  'BREVO_SENDER_NAME',
  'SELLER_ADDRESS',
  'SELLER_STATE',
  'SELLER_GSTIN',
  // Legacy keys from the previous app: still understood so an old .env keeps working.
  'TRYON_PROVIDER',
  'TRYON_API_KEY',
] as const;

const optional = z.string().trim().optional();

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  CLIENT_URL: z.string().trim().default('http://localhost:5173'),
  MONGODB_URI: z
    .string({ required_error: 'MONGODB_URI is missing. Add your MongoDB Atlas connection string to server/.env.' })
    .trim()
    .regex(/^mongodb(\+srv)?:\/\//, 'MONGODB_URI must start with mongodb:// or mongodb+srv://'),
  MONGODB_DB_NAME: z.string().trim().min(1).default('taana'),
  DNS_SERVERS: z.string().optional(),
  JWT_SECRET: z
    .string({ required_error: 'JWT_SECRET is missing. Set a long random string in server/.env.' })
    .trim()
    .min(16, 'JWT_SECRET must be at least 16 characters (use 48+ random characters in production).'),
  JWT_EXPIRES_IN: z
    .string()
    .trim()
    .regex(/^\d+\s*[smhd]$/, 'JWT_EXPIRES_IN must look like 7d, 12h, 30m or 3600s')
    .default('7d'),
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  FASHN_API_KEY: optional,
  REPLICATE_API_TOKEN: optional,
  REPLICATE_MODEL_VERSION: optional,
  HF_TOKEN: optional,
  HF_SPACE: optional,
  HF_BACKUP_SPACES: optional,
  UPLOAD_DIR: optional,
  RAZORPAY_KEY_ID: optional,
  RAZORPAY_KEY_SECRET: optional,
  RAZORPAY_WEBHOOK_SECRET: optional,
  SMTP_HOST: optional,
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_USER: optional,
  SMTP_PASS: optional,
  SMTP_FROM: optional,
  BREVO_API_KEY: optional,
  BREVO_SENDER_EMAIL: optional,
  BREVO_SENDER_NAME: optional,
  SELLER_ADDRESS: optional,
  SELLER_STATE: optional,
  SELLER_GSTIN: optional,
  TRYON_PROVIDER: optional,
  TRYON_API_KEY: optional,
});

/** Hosting dashboards keep quotes that were pasted around a value, and a quoted key is a wrong key. */
const UNQUOTE = /^(RAZORPAY|BREVO)_/;
const unquote = (value: string) => value.trim().replace(/^(["'])([^"']*)\1$/, '$2');

function readRawEnv(): Record<string, string | undefined> {
  const raw: Record<string, string | undefined> = {};
  for (const key of KEYS) {
    const value = process.env[key];
    raw[key] = value === undefined || (value.trim() === '' && !KEEP_EMPTY.has(key)) ? undefined : UNQUOTE.test(key) ? unquote(value) : value;
  }
  return raw;
}

const parsed = schema.safeParse(readRawEnv());
if (!parsed.success) {
  const lines = parsed.error.issues.map((issue) => `  - ${issue.path.join('.') || 'env'}: ${issue.message}`);
  throw new Error(`Invalid server configuration (server/.env):\n${lines.join('\n')}`);
}
const e = parsed.data;

function durationToMs(value: string): number {
  const match = /^(\d+)\s*([smhd])$/.exec(value);
  if (!match) return 7 * 24 * 60 * 60 * 1000;
  const amount = Number(match[1]);
  const unit = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 }[match[2] as 's' | 'm' | 'h' | 'd'];
  return amount * unit;
}

function readDnsServers(value: string | undefined): string[] {
  if (value === undefined) return ['8.8.8.8', '1.1.1.1'];
  return value
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

// Legacy single-key setup: TRYON_PROVIDER=fashn|replicate + TRYON_API_KEY=...
const legacyProvider = (e.TRYON_PROVIDER ?? '').toLowerCase();
const legacyKey = e.TRYON_API_KEY ?? '';

const isProduction = e.NODE_ENV === 'production';

export const env = {
  nodeEnv: e.NODE_ENV,
  isProduction,
  isTest: e.NODE_ENV === 'test',
  port: e.PORT,
  clientOrigins: e.CLIENT_URL.split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter((o) => o.length > 0),
  mongo: {
    uri: e.MONGODB_URI,
    dbName: e.MONGODB_DB_NAME,
    dnsServers: readDnsServers(e.DNS_SERVERS),
  },
  jwt: {
    secret: e.JWT_SECRET,
    expiresIn: e.JWT_EXPIRES_IN,
  },
  cookie: {
    name: 'taana_session',
    sameSite: e.COOKIE_SAMESITE,
    // Browsers reject SameSite=None cookies that are not Secure.
    secure: isProduction || e.COOKIE_SAMESITE === 'none',
    // A cross-site API cookie counts as third-party; browsers that block those still keep a
    // partitioned (CHIPS) one, tied to the storefront it was set from.
    partitioned: e.COOKIE_SAMESITE === 'none',
    maxAgeMs: durationToMs(e.JWT_EXPIRES_IN),
  },
  tryOn: {
    fashnKey: e.FASHN_API_KEY ?? (legacyProvider === 'fashn' ? legacyKey : ''),
    replicateToken: e.REPLICATE_API_TOKEN ?? (legacyProvider === 'replicate' ? legacyKey : ''),
    replicateVersion: e.REPLICATE_MODEL_VERSION ?? '0513734a452173b8173e907e3a59d19a36266e55b48528559432bd21c7d7e985',
    hfToken: e.HF_TOKEN ?? '',
    hfSpace: e.HF_SPACE || 'yisol/IDM-VTON',
    /** Tried in order when the main Space is busy, asleep or cannot drape the garment. Empty = none. */
    hfBackupSpaces: (e.HF_BACKUP_SPACES ?? 'jallenjia/Change-Clothes-AI,franciszzj/Leffa,levihsu/OOTDiffusion')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    /** Longest wait for one Space (queue + render), and for the whole chain. */
    hfSpaceTimeoutMs: 50_000,
    hfBudgetMs: 95_000,
    timeoutMs: 120_000,
    pollIntervalMs: 2_000,
  },
  /** Razorpay (test or live keys). Without them, development and tests take simulated payments. */
  payments: {
    keyId: e.RAZORPAY_KEY_ID ?? '',
    keySecret: e.RAZORPAY_KEY_SECRET ?? '',
    webhookSecret: e.RAZORPAY_WEBHOOK_SECRET ?? '',
  },
  /**
   * Outgoing email: codes and order updates. Brevo's HTTPS API is used when its key is set, because
   * hosts such as Render's free plan block the SMTP ports; otherwise SMTP. With neither, development
   * prints codes to the console.
   */
  mail: {
    /** Longest wait for one email, so a blocked port fails with a clear message instead of hanging. */
    timeoutMs: 10_000,
  },
  brevo: {
    apiKey: e.BREVO_API_KEY ?? '',
    /** An address verified in Brevo, plain or as "Name <address>". */
    sender: e.BREVO_SENDER_EMAIL ?? e.SMTP_FROM ?? e.SMTP_USER ?? '',
    senderName: e.BREVO_SENDER_NAME ?? '',
  },
  smtp: {
    host: e.SMTP_HOST ?? '',
    port: e.SMTP_PORT,
    user: e.SMTP_USER ?? '',
    pass: e.SMTP_PASS ?? '',
    from: e.SMTP_FROM ?? '',
  },
  /** The business printed on GST invoices. The state decides CGST + SGST (same state) or IGST. */
  seller: {
    address: e.SELLER_ADDRESS ?? '',
    state: e.SELLER_STATE || 'Maharashtra',
    gstin: e.SELLER_GSTIN ?? '',
  },
  paths: {
    uploadDir: e.UPLOAD_DIR ? path.resolve(e.UPLOAD_DIR) : path.resolve(__dirname, '../../uploads'),
    clientDist: path.resolve(__dirname, '../../../client/dist'),
  },
  upload: {
    maxFileSizeBytes: 8 * 1024 * 1024,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'] as readonly string[],
  },
} as const;

export type Env = typeof env;

/** One start-up line saying which integrations are on. Names hosts, modes and the sender only, never keys. */
export function setupSummary(engine: string): string {
  const email = env.brevo.apiKey
    ? `Brevo HTTPS API (${env.brevo.sender ? `sender: ${env.brevo.sender}` : 'no sender, set BREVO_SENDER_EMAIL'})`
    : env.smtp.host
      ? `SMTP (${env.smtp.host}:${env.smtp.port})`
      : env.isProduction
        ? 'OFF, set BREVO_API_KEY or SMTP_HOST'
        : 'console (codes are printed here)';
  const { keyId, keySecret, webhookSecret } = env.payments;
  const razorpay =
    keyId && keySecret
      ? `${keyId.startsWith('rzp_live_') ? 'live' : 'test'} keys${webhookSecret ? ' + webhook' : ', no webhook secret'}`
      : env.isProduction
        ? 'OFF, cash on delivery only'
        : 'not set (UPI/card simulated)';
  const tryOn =
    engine === 'fashn' || engine === 'replicate'
      ? `${engine} (paid key)`
      : engine === 'huggingface'
        ? `huggingface (${env.tryOn.hfToken ? 'HF token set' : 'no HF token, shared free quota'})`
        : `${engine} (no AI key)`;
  return `[setup] Email: ${email} | Razorpay: ${razorpay} | Try-on: ${tryOn}`;
}
