import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { toNodeHandler } from 'better-auth/node';
import { auth, initAuthDatabase, trustedOrigins, isVercel } from './auth.js';

const app = express();
const PORT = parseInt(process.env.PORT || '3100', 10);

app.use(
  cors({
    origin(origin, cb) {
      if (!origin) return cb(null, true);
      if (trustedOrigins.includes(origin)) return cb(null, true);
      return cb(null, false);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    exposedHeaders: ['set-auth-token'],
    credentials: true,
  }),
);

// Pastikan tabel Better Auth sudah siap sebelum memproses request autentikasi (cocok untuk cold start Vercel).
app.use('/api/auth', async (_req, res, next) => {
  try {
    await initAuthDatabase();
    next();
  } catch (err) {
    console.error('[BetterAuth] Migrasi gagal:', err);
    res.status(500).json({ error: 'Database belum siap' });
  }
});

// Wajib dipasang SEBELUM express.json() agar stream request Better Auth tidak habis duluan.
app.all('/api/auth/*splat', toNodeHandler(auth));

app.use(express.json());

app.get('/', (_req, res) => {
  res.json({
    ok: true,
    service: 'komikunow-auth-server',
    auth: 'better-auth',
    database: process.env.DATABASE_URL ? 'postgres' : 'sqlite',
  });
});

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'komikunow-auth-server',
    auth: 'better-auth',
    database: process.env.DATABASE_URL ? 'postgres' : 'sqlite',
  });
});

if (!isVercel) {
  initAuthDatabase()
    .then(() => {
      app.listen(PORT, '0.0.0.0', () => {
        console.log(`[BetterAuth] KomikuNow Auth Server aktif di http://localhost:${PORT}`);
        console.log('[BetterAuth] Trusted origins:', trustedOrigins.join(', '));
      });
    })
    .catch((err) => {
      console.error('[BetterAuth] Gagal menjalankan server:', err);
      process.exit(1);
    });
}

export default app;
