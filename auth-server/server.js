import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { toNodeHandler } from 'better-auth/node';
import { auth, initAuthDatabase, trustedOrigins } from './auth.js';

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

// Wajib dipasang SEBELUM express.json() agar stream request Better Auth tidak habis duluan.
app.all('/api/auth/*splat', toNodeHandler(auth));

app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'komikunow-auth-server',
    auth: 'better-auth',
  });
});

async function start() {
  await initAuthDatabase();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[BetterAuth] KomikuNow Auth Server aktif di http://localhost:${PORT}`);
    console.log(`[BetterAuth] Trusted origins:`, trustedOrigins.join(', '));
  });
}

start().catch((err) => {
  console.error('[BetterAuth] Gagal menjalankan server:', err);
  process.exit(1);
});
