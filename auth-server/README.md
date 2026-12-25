# KomikuNow Auth Server (Better Auth)

Server autentikasi berbasis **Better Auth** + **Express 5** + **SQLite bawaan Node.js (`node:sqlite`)** untuk web dan aplikasi Android KomikuNow.

## Fitur
- Daftar & Masuk dengan **Email + Kata Sandi** (`/api/auth/sign-up/email`, `/api/auth/sign-in/email`)
- Sesi otomatis **30 hari** dengan plugin `bearer()` (aman untuk GitHub Pages cross-origin & APK Android)
- Logout (`/api/auth/sign-out`) & cek sesi (`/api/auth/get-session`)
- Migrasi tabel SQLite otomatis saat server menyala
- Opsional: Google OAuth (`socialProviders.google`) bila `GOOGLE_CLIENT_SECRET` diisi di `.env`

## Menjalankan di Lokal
```powershell
cd c:\SCRAPER\auth-server
Copy-Item .env.example .env
npm start
```
Server berjalan di `http://localhost:3100`.
