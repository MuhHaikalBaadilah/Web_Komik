import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { betterAuth } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import { bearer } from 'better-auth/plugins';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, 'data');
fs.mkdirSync(dataDir, { recursive: true });

const dbPath = process.env.AUTH_DB_PATH || path.join(dataDir, 'komikunow-auth.sqlite');
const db = new DatabaseSync(dbPath);

const trustedOrigins = (process.env.TRUSTED_ORIGINS || [
  'http://localhost:8000',
  'http://127.0.0.1:8000',
  'https://muhhaikalbaadilah.github.io',
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
].join(','))
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const hasGoogle = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

export const auth = betterAuth({
  appName: 'KomikuNow',
  baseURL: process.env.BETTER_AUTH_URL || 'http://localhost:3100',
  secret: process.env.BETTER_AUTH_SECRET || 'komikunow-dev-secret-change-in-production-32chars',
  database: db,
  trustedOrigins,
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 6,
    autoSignIn: true,
  },
  socialProviders: hasGoogle
    ? {
        google: {
          clientId: process.env.GOOGLE_CLIENT_ID,
          clientSecret: process.env.GOOGLE_CLIENT_SECRET,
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
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
      secure: process.env.NODE_ENV === 'production',
    },
  },
});

export async function initAuthDatabase() {
  const { toBeCreated, toBeAdded, runMigrations } = await getMigrations(auth.options);
  if (toBeCreated.length > 0 || toBeAdded.length > 0) {
    await runMigrations();
    console.log('[BetterAuth] Migrasi database selesai:', {
      created: toBeCreated.map((t) => t.table),
      added: toBeAdded.map((t) => t.table),
    });
  }
}

export { trustedOrigins, dbPath };
