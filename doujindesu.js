// =============================================
// KomikuNow - DoujinDesu Direct Client
// Memanggil API DoujinDesu (https://doujin.desu.xxx/api) LANGSUNG dari browser.
//
// Alasan: doujin.desu.xxx/api mengirim header CORS `access-control-allow-origin: *`
//   serta mengizinkan header `X-App-Secret`, sehingga tidak memerlukan proxy/server.
//   Respons API terenkripsi dalam field `_enc_resp_` yang didekode dengan algoritma
//   yang sama seperti web resminya.
//
// Bentuk data yang dikembalikan DISAMAKAN dengan SHINIGAMI / API KomikuNow
// (/terbaru, /search, /popular, /recommended, /detail/:id, /read/:id)
// supaya app.js dapat menampilkan daftar, detail, dan membaca chapter di reader bawaan.
// =============================================
(function (global) {
    'use strict';

    var API_BASE = 'https://doujin.desu.xxx/api';
    var SITE_BASE = 'https://doujin.desu.xxx';
    var APP_SECRET = 'dfdf72051dbfdc7d76889ebd31324e74';
    var ENC_SALT = 'doujindesu-scrapers-cannot-read-this-super-secret-salt-2026-v2';
    var BUCKET_MS = 36e5;

    function sanitize(str) {
        if (typeof str !== 'string') return '';
        return str.replace(/[<>]/g, '').trim();
    }

    function normalizeRating(rating) {
        if (!rating) return 0;
        var num = parseFloat(String(rating).trim().replace(/[^\d.]/g, ''));
        if (isNaN(num)) return 0;
        return Math.max(0, Math.min(10, num));
    }

    function formatType(raw) {
        var t = String(raw || '').trim().toLowerCase();
        if (t === 'doujinshi') return 'Doujinshi';
        if (t === 'manhwa') return 'Manhwa';
        if (t === 'manhua') return 'Manhua';
        if (t === 'manga') return 'Manga';
        return t ? t.charAt(0).toUpperCase() + t.slice(1) : 'Manga';
    }

    function formatStatus(raw) {
        var s = String(raw || '').trim().toLowerCase();
        if (s === 'completed' || s === 'finished' || s === 'tamat') return 'Completed';
        return 'Ongoing';
    }

    function deriveKey(bucket) {
        var seed = ENC_SALT + '_' + bucket;
        var hash = 0;
        for (var i = 0; i < seed.length; i++) {
            hash = (hash << 5) - hash + seed.charCodeAt(i);
            hash |= 0;
        }
        var key = '';
        var state = Math.abs(hash) || 123456789;
        for (var j = 0; j < 32; j++) {
            state = (state * 1664525 + 1013904223) % 4294967296;
            key += String.fromCharCode(33 + (state % 93));
        }
        return key;
    }

    function decryptHex(hex, key) {
        var bytes = [];
        for (var i = 0; i < hex.length; i += 2) {
            var part = hex.substring(i, i + 2);
            if (!part) break;
            bytes.push(parseInt(part, 16));
        }
        var out = [];
        var keyLen = key.length;
        var prev = 42;
        for (var x = 0; x < bytes.length; x++) {
            var b = bytes[x];
            var k = key.charCodeAt(x % keyLen);
            var ch = b ^ k ^ (x * 13) ^ prev;
            out.push(String.fromCharCode(ch & 255));
            prev = (prev + b) % 256;
        }
        return out.join('');
    }

    function decodePayload(data) {
        if (!data || typeof data !== 'object' || !data._enc_resp_) return data;
        var bucket = Math.floor(Date.now() / BUCKET_MS);
        var candidates = [deriveKey(bucket), deriveKey(bucket - 1), deriveKey(bucket + 1)];
        for (var i = 0; i < candidates.length; i++) {
            try {
                var plain = decryptHex(data._enc_resp_, candidates[i]);
                return JSON.parse(decodeURIComponent(plain));
            } catch (e) { /* coba bucket berikutnya */ }
        }
        throw new Error('Gagal mendekode respons DoujinDesu');
    }

    async function fetchApi(path) {
        var ctrl = new AbortController();
        var timer = setTimeout(function () { ctrl.abort(); }, 20000);
        try {
            var res = await fetch(API_BASE + path, {
                signal: ctrl.signal,
                headers: {
                    'Accept': 'application/json',
                    'X-App-Secret': APP_SECRET,
                    'x-app-secret': APP_SECRET
                }
            });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            var json = await res.json();
            var total = parseInt(res.headers.get('x-total-count') || '0', 10) || 0;
            return {
                data: decodePayload(json),
                totalCount: total
            };
        } finally {
            clearTimeout(timer);
        }
    }

    function extractTerm(termList, typeName) {
        if (!termList || typeof termList !== 'string') return '';
        var parts = termList.split('|');
        for (var i = 0; i < parts.length; i++) {
            var seg = parts[i].split(':');
            if (seg[1] === typeName && seg[0] && seg[0] !== 'N/A') {
                return sanitize(seg[0]);
            }
        }
        return '';
    }

    function mapItem(item) {
        var chapters = Array.isArray(item.chapters) ? item.chapters : [];
        var latestCh = chapters[0];
        var chLabel = '';
        if (latestCh && latestCh.chapter_number != null) {
            chLabel = 'Chapter ' + latestCh.chapter_number;
        } else if (item.chapter_count) {
            chLabel = item.chapter_count + ' Chapter';
        }

        var genres = Array.isArray(item.manga_genres)
            ? item.manga_genres.map(function (g) { return g && g.genres && g.genres.name; }).filter(Boolean).join(', ')
            : '';

        return {
            source: 'doujindesu',
            title: sanitize(item.title || 'Untitled'),
            href: item.slug ? '/manga/' + item.slug : '',
            thumbnail: item.cover_url || '',
            coverThumb: item.cover_url || '',
            type: formatType(item.type),
            chapter: chLabel,
            rating: normalizeRating(item.rating),
            genre: genres || 'General',
            year: item.created_at ? String(item.created_at).slice(0, 4) : '',
            status: formatStatus(item.status),
            author: sanitize(item.author || ''),
            released: item.created_at ? String(item.created_at).slice(0, 4) : '',
            description: sanitize(item.description || ''),
            updatedAt: item.updated_at || item.created_at || ''
        };
    }

    var DoujinDesu = {
        async latest(page, limit) {
            var p = page || 1;
            var lim = limit || 24;
            var res = await fetchApi('/manga?page=' + p + '&limit=' + lim + '&sort=latest_chapter');
            var list = Array.isArray(res.data) ? res.data : [];
            var totalPages = res.totalCount ? Math.max(1, Math.ceil(res.totalCount / lim)) : (list.length >= lim ? p + 1 : p);
            return {
                current_page: p,
                length_page: totalPages,
                has_next: p < totalPages,
                has_prev: p > 1,
                data: list.map(mapItem)
            };
        },

        async popular(limit) {
            var lim = limit || 24;
            var res = await fetchApi('/manga?page=1&limit=' + lim + '&sort=views');
            var list = Array.isArray(res.data) ? res.data : [];
            return list.map(mapItem);
        },

        recommended: function (limit) {
            return this.popular(limit);
        },

        async search(keyword, page, limit) {
            var p = page || 1;
            var lim = limit || 24;
            var res = await fetchApi('/manga?page=' + p + '&limit=' + lim + '&q=' + encodeURIComponent(keyword || ''));
            var list = Array.isArray(res.data) ? res.data : [];
            return list.map(mapItem);
        },

        async detail(mangaSlug) {
            var slug = String(mangaSlug || '').replace(/^https?:\/\/[^/]+/i, '').replace(/^\/?manga\//i, '').replace(/^\/+|\/+$/g, '');
            if (!slug) throw new Error('Slug manga tidak valid.');
            var res = await fetchApi('/manga/' + encodeURIComponent(slug));
            var item = res.data || {};
            var rawChapters = Array.isArray(item.chapters) ? item.chapters.slice() : [];
            rawChapters.sort(function (a, b) {
                return (parseFloat(b.chapter_number) || 0) - (parseFloat(a.chapter_number) || 0);
            });

            var chapters = rawChapters.map(function (ch) {
                var num = parseFloat(ch.chapter_number);
                var rawTitle = ch.title || ('Chapter ' + (ch.chapter_number != null ? ch.chapter_number : ''));
                return {
                    title: sanitize(rawTitle),
                    number: isNaN(num) ? 0 : num,
                    href: '/chapter/' + ch.id,
                    date: ch.created_at || ''
                };
            });

            var genres = Array.isArray(item.manga_genres)
                ? item.manga_genres.map(function (g) {
                    var name = g && g.genres && g.genres.name;
                    return name ? { title: name, href: '' } : null;
                }).filter(Boolean)
                : [];

            var author = sanitize(item.author || '') || extractTerm(item.term_list, 'author') || sanitize(item.artist || '');

            return {
                title: sanitize(item.title || ''),
                rating: normalizeRating(item.rating),
                status: formatStatus(item.status),
                type: formatType(item.type),
                released: item.created_at ? String(item.created_at).slice(0, 4) : '',
                author: author,
                genre: genres,
                description: sanitize(item.description || ''),
                thumbnail: item.cover_url || '',
                chapter: chapters
            };
        },

        async read(chapterId) {
            var id = String(chapterId || '').split('/').pop().replace(/\/$/, '');
            if (!id) throw new Error('ID chapter tidak valid.');
            var res = await fetchApi('/chapters/' + encodeURIComponent(id));
            var item = res.data || {};
            var rawUrls = Array.isArray(item.content_urls) ? item.content_urls : [];
            // amz-ch.desu.pics menolak request tanpa Referer doujin.desu.xxx (403),
            // jadi lewatkan ke /api/proxy-image milik doujin.desu.xxx (CORS *).
            var panels = rawUrls.map(function (u) {
                if (!u) return '';
                if (u.indexOf('/api/proxy-image') !== -1) return u;
                return SITE_BASE + '/api/proxy-image?url=' + encodeURIComponent(u);
            }).filter(Boolean);

            return {
                title: sanitize(item.title || ('Chapter ' + (item.chapter_number || ''))),
                panel: panels
            };
        }
    };

    global.DOUJINDESU = DoujinDesu;
})(typeof window !== 'undefined' ? window : globalThis);
