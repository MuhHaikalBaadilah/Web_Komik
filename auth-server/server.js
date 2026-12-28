import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { fromNodeHeaders, toNodeHandler } from 'better-auth/node';
import { auth, initAuthDatabase, trustedOrigins, isVercel, hasGoogle } from './auth.js';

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

app.get(['/', '/health'], (req, res) => {
  const errCode = typeof req.query.error === 'string' ? req.query.error : '';
  if (errCode) {
    const desc = typeof req.query.error_description === 'string' ? req.query.error_description : '';
    return res
      .status(400)
      .type('html')
      .send(
        renderAuthResultHtml({
          title: 'Login Google Gagal',
          message: desc ? `${errCode}: ${desc}` : `Terjadi kendala saat login (${errCode}). Silakan coba lagi.`,
          deepLink: `id.komikunow.app://auth?error=${encodeURIComponent(errCode)}`,
          buttonLabel: 'Kembali ke KomikuNow',
        }),
      );
  }
  res.json({
    ok: true,
    service: 'komikunow-auth-server',
    auth: 'better-auth',
    database: process.env.DATABASE_URL ? 'postgres' : 'sqlite',
    googleEnabled: hasGoogle,
  });
});

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getPublicBaseUrl(req) {
  const configured = (process.env.BETTER_AUTH_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
  return `${proto}://${host}`;
}

function renderAuthResultHtml({ title, message, deepLink = '', buttonLabel = 'Buka Aplikasi KomikuNow' }) {
  const safeTitle = escapeHtml(title);
  const safeMessage = escapeHtml(message);
  const safeLink = escapeHtml(deepLink);
  const safeButton = escapeHtml(buttonLabel);
  const redirectBlock = deepLink
    ? `<script>setTimeout(function(){ window.location.href = ${JSON.stringify(deepLink)}; }, 120);</script>`
    : '';
  const buttonBlock = deepLink
    ? `<a class="btn" href="${safeLink}">${safeButton}</a>`
    : '';
  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${safeTitle} - KomikuNow</title>
  <style>
    body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0c10;color:#f5f6fa;font-family:system-ui,-apple-system,sans-serif;padding:24px;box-sizing:border-box}
    .card{max-width:400px;width:100%;background:#141720;border:1px solid #262b3a;border-radius:16px;padding:24px;text-align:center}
    h1{margin:0 0 10px;font-size:20px}
    p{margin:0 0 18px;color:#b4bccf;font-size:14px;line-height:1.5}
    .btn{display:inline-block;padding:12px 18px;border-radius:10px;background:#ef4444;color:#fff;text-decoration:none;font-weight:600;font-size:14px}
  </style>
</head>
<body>
  <div class="card">
    <h1>${safeTitle}</h1>
    <p>${safeMessage}</p>
    ${buttonBlock}
  </div>
  ${redirectBlock}
</body>
</html>`;
}

function forwardSetCookies(sourceHeaders, res) {
  if (typeof sourceHeaders.getSetCookie === 'function') {
    const cookies = sourceHeaders.getSetCookie();
    if (cookies.length > 0) res.setHeader('Set-Cookie', cookies);
    return;
  }
  const single = sourceHeaders.get('set-cookie');
  if (single) res.setHeader('Set-Cookie', single);
}

app.get('/auth/google-start', async (req, res) => {
  if (!hasGoogle) {
    return res
      .status(503)
      .type('html')
      .send(
        renderAuthResultHtml({
          title: 'Login Google Belum Aktif',
          message: 'GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET belum diisi di environment variable server auth (Vercel).',
          deepLink: 'id.komikunow.app://auth?error=google_not_configured',
          buttonLabel: 'Kembali ke KomikuNow',
        }),
      );
  }
  try {
    await initAuthDatabase();
    const baseUrl = getPublicBaseUrl(req);
    const callbackURL = `${baseUrl}/auth/mobile-callback`;
    const response = await auth.api.signInSocial({
      body: {
        provider: 'google',
        callbackURL,
        errorCallbackURL: callbackURL,
      },
      headers: fromNodeHeaders(req.headers),
      asResponse: true,
    });
    forwardSetCookies(response.headers, res);
    const location = response.headers.get('location');
    if (location) {
      return res.redirect(302, location);
    }
    const data = await response.json().catch(() => null);
    if (data && data.url) {
      return res.redirect(302, data.url);
    }
    return res
      .status(502)
      .type('html')
      .send(
        renderAuthResultHtml({
          title: 'Gagal Memulai Login Google',
          message: (data && data.message) || 'Server tidak menerima tautan redirect dari Google.',
          deepLink: 'id.komikunow.app://auth?error=google_start_failed',
          buttonLabel: 'Kembali ke KomikuNow',
        }),
      );
  } catch (err) {
    console.error('[BetterAuth] /auth/google-start error:', err);
    return res
      .status(500)
      .type('html')
      .send(
        renderAuthResultHtml({
          title: 'Terjadi Kesalahan',
          message: 'Gagal menghubungkan ke Google OAuth. Silakan coba lagi.',
          deepLink: 'id.komikunow.app://auth?error=google_start_error',
          buttonLabel: 'Kembali ke KomikuNow',
        }),
      );
  }
});

app.get('/auth/mobile-callback', async (req, res) => {
  const errParam = typeof req.query.error === 'string' ? req.query.error : '';
  if (errParam) {
    return res
      .status(400)
      .type('html')
      .send(
        renderAuthResultHtml({
          title: 'Login Google Dibatalkan',
          message: `Proses login tidak selesai (${errParam}).`,
          deepLink: `id.komikunow.app://auth?error=${encodeURIComponent(errParam)}`,
          buttonLabel: 'Kembali ke KomikuNow',
        }),
      );
  }
  try {
    await initAuthDatabase();
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });
    const token = session && session.session && session.session.token;
    if (!token) {
      return res
        .status(401)
        .type('html')
        .send(
          renderAuthResultHtml({
            title: 'Sesi Tidak Ditemukan',
            message: 'Login Google selesai, tetapi sesi tidak terbaca. Silakan coba login ulang dari aplikasi.',
            deepLink: 'id.komikunow.app://auth?error=missing_session',
            buttonLabel: 'Kembali ke KomikuNow',
          }),
        );
    }
    const deepLink = `id.komikunow.app://auth?token=${encodeURIComponent(token)}`;
    return res
      .status(200)
      .type('html')
      .send(
        renderAuthResultHtml({
          title: 'Login Berhasil',
          message: 'Mengembalikan Anda ke aplikasi KomikuNow...',
          deepLink,
          buttonLabel: 'Buka Aplikasi KomikuNow',
        }),
      );
  } catch (err) {
    console.error('[BetterAuth] /auth/mobile-callback error:', err);
    return res
      .status(500)
      .type('html')
      .send(
        renderAuthResultHtml({
          title: 'Terjadi Kesalahan',
          message: 'Gagal menyelesaikan login Google. Silakan coba lagi.',
          deepLink: 'id.komikunow.app://auth?error=callback_error',
          buttonLabel: 'Kembali ke KomikuNow',
        }),
      );
  }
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
