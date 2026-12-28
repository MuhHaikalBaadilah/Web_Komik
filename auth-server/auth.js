import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { betterAuth } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import { bearer } from 'better-auth/plugins';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isVercel = process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);

async function createDatabase() {
  const dbUrl = (process.env.DATABASE_URL || '').trim();
  if (dbUrl) {
    return new Pool({
      connectionString: dbUrl,
      ssl: dbUrl.includes('localhost') || dbUrl.includes('127.0.0.1') ? false : { rejectUnauthorized: false },
    });
  }
  const { DatabaseSync } = await import('node:sqlite');
  const dataDir = isVercel ? '/tmp' : path.join(__dirname, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = process.env.AUTH_DB_PATH || path.join(dataDir, 'komikunow-auth.sqlite');
  return new DatabaseSync(dbPath);
}

const database = await createDatabase();

const trustedOrigins = (process.env.TRUSTED_ORIGINS || [
  'http://localhost:8000',
  'http://127.0.0.1:8000',
  'https://muhhaikalbaadilah.github.io',
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
  'id.komikunow.app://auth',
  'id.komikunow.app://',
].join(','))
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const googleClientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
const googleClientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
const hasGoogle = Boolean(googleClientId && googleClientSecret);
const isProd = process.env.NODE_ENV === 'production' || isVercel;
const authSecret = (process.env.BETTER_AUTH_SECRET || '').trim();
if (isProd && authSecret.length < 32) {
  throw new Error('BETTER_AUTH_SECRET wajib diisi minimal 32 karakter di produksi.');
}

export const auth = betterAuth({
  appName: 'KomikuNow',
  baseURL:
    process.env.BETTER_AUTH_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : process.env.VERCEL_URL
        ? `https://${process.env.VERCEL_URL}`
        : 'http://localhost:3100'),
  secret: authSecret || 'komikunow-dev-secret-local-only-not-for-prod',
  database,
  trustedOrigins,
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 6,
    autoSignIn: true,
  },
  account: {
    storeStateStrategy: 'cookie',
  },
  socialProviders: hasGoogle
    ? {
        google: {
          clientId: googleClientId,
          clientSecret: googleClientSecret,
        },
      }
    : {},
  plugins: [
    // Memungkinkan frontend cross-origin & APK Android memakai token Authorization: Bearer
    bearer(),
  ],
  session: {
    expiresIn: 60 * 60 * 24 * 30, // 30 hari
    updateAge: 60 * 60 * 24, // perbarui tiap 1 hari
  },
  advanced: {
    defaultCookieAttributes: {
      sameSite: isProd ? 'none' : 'lax',
      secure: isProd,
    },
  },
});

let migrationPromise = null;
export function initAuthDatabase() {
  if (!migrationPromise) {
    migrationPromise = (async () => {
      const { toBeCreated, toBeAdded, runMigrations } = await getMigrations(auth.options);
      if (toBeCreated.length > 0 || toBeAdded.length > 0) {
        await runMigrations();
        console.log('[BetterAuth] Migrasi database selesai:', {
          created: toBeCreated.map((t) => t.table),
          added: toBeAdded.map((t) => t.table),
        });
      }
    })().catch((err) => {
      migrationPromise = null;
      throw err;
    });
  }
  return migrationPromise;
}

export { trustedOrigins, isVercel, hasGoogle };
