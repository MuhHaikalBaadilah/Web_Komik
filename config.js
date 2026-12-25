// =============================================
// KomikuNow - Runtime Configuration
// Menentukan URL API secara otomatis:
//   - Local (localhost / 127.0.0.1) -> http://localhost:3000
//   - Production (di-host online)   -> PRODUCTION_API_BASE di bawah
//
// Bisa dioverride lewat query string:  ?api=https://xxx.vercel.app
// Nilai override akan disimpan di localStorage browser.
// =============================================
(function () {
    'use strict';

    // -----------------------------------------------------------------
    //  URL API produksi (hasil deploy).
    //  Kosongkan ('') bila frontend & API berada di domain yang sama.
    //
    //  ⚠️ Deployment saat ini memakai openpouch (preview gratis 72 jam).
    //     Setiap kali API di-redeploy, URL-nya berubah -> perbarui nilai ini.
    // -----------------------------------------------------------------
    var PRODUCTION_API_BASE = 'https://komikunow-api.vercel.app';

    var STORAGE_KEY = 'komiku_api_v3';

    // Hapus SEMUA simpanan URL API versi lama supaya tidak ada URL basi yang dipakai.
    // (Fitur "ingat override ?api=" dihapus sengaja: URL API preview bisa berubah,
    //  nilai basi yang tersimpan justru bikin komik tidak muncul.)
    try {
        var obsolete = ['komikunow_api_base', 'komikunow_api_base_v2', STORAGE_KEY];
        for (var i = 0; i < obsolete.length; i++) localStorage.removeItem(obsolete[i]);
    } catch (e) { /* ignore */ }

    var params = new URLSearchParams(window.location.search);
    var override = params.get('api');

    var isNativeApp = false;
    try {
        isNativeApp = Boolean(
            window.Capacitor
            && typeof window.Capacitor.isNativePlatform === 'function'
            && window.Capacitor.isNativePlatform()
        );
    } catch (e) { isNativeApp = false; }

    var isLocalDev = !isNativeApp
        && ['localhost', '127.0.0.1', ''].indexOf(window.location.hostname) !== -1
        && window.location.protocol !== 'capacitor:'
        && !(window.location.hostname === 'localhost' && window.location.port === '');

    var fallback = isLocalDev
        ? 'http://localhost:3000'
        : (PRODUCTION_API_BASE || window.location.origin);

    // Prioritas: default produksi DULU, override hanya bila eksplisit di URL.
    var apiBase = ((override || fallback) + '').replace(/\/+$/, '');

    if (!isLocalDev && !PRODUCTION_API_BASE && !override) {
        try {
            console.warn(
                '[KomikuNow] PRODUCTION_API_BASE belum diisi di config.js. ' +
                'Menggunakan same-origin (' + apiBase + ').'
            );
        } catch (e) { /* ignore */ }
    }

    // -----------------------------------------------------------------
    //  Proxy resize gambar (WebP + ukuran sesuai tampilan) untuk cover.
    //  Cover asli dari API berukuran besar (beberapa MB total) dan bukan
    //  file milik kita, jadi tidak bisa dikompres di repo. Bila proxy gagal,
    //  gambar otomatis jatuh ke URL asli. Kosongkan ('') untuk mematikan.
    // -----------------------------------------------------------------
    var IMG_PROXY = 'https://wsrv.nl/';

    // -----------------------------------------------------------------
    //  Tab "Pilihan Admin" di carousel beranda. Isi dengan id komik pilihan Anda
    //  (UUID di URL seri, mis. .../series/724e04ff-14cd-4172-9ebf-980eaf6b8510/
    //  -> '724e04ff-14cd-4172-9ebf-980eaf6b8510'), maksimal 8.
    //  Selama kosong, tab ini menampilkan komik terpopuler.
    // -----------------------------------------------------------------
    var ADMIN_PICKS = [];

    // Proxy CORS untuk voratoon.js. Awalan URL; alamat target ditambahkan (di-encode) di belakangnya.
    // Contoh: 'https://nama-worker.akun.workers.dev/?url='. Kosong = Voratoon nonaktif.
    var VORATOON_PROXY = 'https://komikunow-proxy.haikalcoy137.workers.dev/?url=';

    // URL server autentikasi Better Auth (folder auth-server/).
    // Saat lokal otomatis memakai http://localhost:3100.
    // Isi PRODUCTION_AUTH_BASE setelah auth-server di-deploy online (mis. Railway/Render/VPS).
    var PRODUCTION_AUTH_BASE = 'https://web-komik-delta.vercel.app';
    var authOverride = params.get('auth');
    var authBase = ((authOverride || (isLocalDev ? 'http://localhost:3100' : PRODUCTION_AUTH_BASE)) + '').replace(/\/+$/, '');

    // Google OAuth 2.0 Client ID untuk Login Google sekali klik (Google Identity Services).
    // Buat di Google Cloud Console -> Credentials -> OAuth Client ID (Web application),
    // lalu masukkan origin: http://localhost:8000 dan https://muhhaikalbaadilah.github.io
    var GOOGLE_CLIENT_ID = '687938490743-5941pkqfu31t71eb209tns383pvspllg.apps.googleusercontent.com';

    window.KOMIKUNOW_CONFIG = {
        AUTH_API_BASE: authBase,
        VORATOON_PROXY: VORATOON_PROXY,
        GOOGLE_CLIENT_ID: GOOGLE_CLIENT_ID,
        ADMIN_PICKS: ADMIN_PICKS,
        IMG_PROXY: IMG_PROXY,
        API_BASE: apiBase,
        DEFAULT_API_BASE: (fallback + '').replace(/\/+$/, ''),
        // Provider default: shinigami (cover lengkap, komik Indonesia).
        // Bisa dioverride lewat query string: ?api=https://xxx.vercel.app
        DEFAULT_PROVIDER: 'shinigami'
    };
    try { console.info('[KomikuNow] API_BASE =', apiBase); } catch (e) { /* ignore */ }
})();
