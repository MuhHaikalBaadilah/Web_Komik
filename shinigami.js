// =============================================
// KomikuNow - Shinigami Direct Client
// Memanggil API Shinigami (https://api.shngm.io/v1) LANGSUNG dari browser.
//
// Alasan: server API kita (openpouch) di-host di IP cloud yang kena blokir
//   Cloudflare untuk Shinigami (challenge page -> PARSE_ERROR), sedangkan
//   browser pengguna (IP rumahan) mendapat respons JSON normal + header
//   `access-control-allow-origin: *` dari api.shngm.io, jadi aman dipanggil
//   langsung tanpa perantara server.
//
// Bentuk data yang dikembalikan DISAMAKAN dengan respons API kita
// (/terbaru, /search, /popular, /recommended, /detail/:id, /read/:id)
// supaya app.js cukup menukar pemanggilan fetch-nya saja.
// =============================================
(function (global) {
    'use strict';

    var API_BASE = 'https://api.shinigami.io/v1';
    var BASE_URL = 'https://s1.shinigami.mx';

    // Samakan dengan sanitizeString() di server (anti-XSS untuk sisipan HTML).
    function sanitize(str) {
        if (typeof str !== 'string') return '';
        return str.replace(/[<>]/g, '').trim();
    }

    // Samakan dengan normalizeRating() di server: angka 0-10.
    function normalizeRating(rating) {
        if (!rating) return 0;
        var num = parseFloat(String(rating).trim().replace(/[^\d.]/g, ''));
        if (isNaN(num)) return 0;
        return Math.max(0, Math.min(10, num));
    }

    // Samakan dengan normalizeUrl() di server: relatif terhadap BASE_URL.
    function normalizeUrl(url) {
        if (!url) return '';
        var u = String(url).trim();
        if (u.indexOf(BASE_URL) !== -1) u = u.replace(BASE_URL, '');
        u = u.replace(/^\/+|\/+$/g, '');
        return u ? '/' + u : '';
    }

    function taxName(taxonomy, key) {
        var arr = taxonomy && taxonomy[key];
        return (arr && arr[0] && arr[0].name) || '';
    }

    async function getJSON(path) {
        var ctrl = new AbortController();
        var timer = setTimeout(function () { ctrl.abort(); }, 20000);
        try {
            var url = API_BASE + path;
            var res = await fetch(url, {
                signal: ctrl.signal,
                headers: { 'Accept': 'application/json' }
            });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            var json = await res.json();
            if (json.retcode !== 0) throw new Error('API retcode ' + json.retcode);
            return json;
        } finally {
            clearTimeout(timer);
        }
    }

    // Samakan dengan normalizeComicItem() di server.
    function mapItem(item) {
        return {
            title: sanitize(item.title || ''),
            href: normalizeUrl('/series/' + item.manga_id),
            thumbnail: item.cover_image_url || item.cover_portrait_url || '',
            // Varian potret: dipakai kartu 2:3 lebih dulu (thumbnail penuh jadi cadangan).
            coverThumb: item.cover_portrait_url || '',
            type: sanitize(taxName(item.taxonomy, 'Format')),
            chapter: item.latest_chapter_number ? 'Chapter ' + item.latest_chapter_number : '',
            rating: normalizeRating(item.user_rate || item.rank || ''),
            genre: (item.taxonomy && item.taxonomy.Genre ? item.taxonomy.Genre : [])
                .map(function (g) { return g.name; }).join(', '),
            year: item.release_year || '',
            status: item.status === 1 ? 'Ongoing' : 'Completed',
            author: sanitize(taxName(item.taxonomy, 'Author')),
            released: item.release_year || '',
            description: sanitize(item.description || ''),
            // Waktu update terakhir: nama field API belum terverifikasi, jadi coba beberapa kandidat.
            // Kosong = badge waktu tidak ditampilkan.
            updatedAt: item.latest_chapter_time || item.latest_chapter_updated_at || item.updated_at || item.last_updated || ''
        };
    }

    var Shinigami = {
        // latest() mengembalikan objek paginasi persis seperti GET /terbaru.
        async latest(page) {
            var p = page || 1;
            var lim = 24;
            var offset = (p - 1) * lim;
            var json = await getJSON('/manga/list?offset=' + offset + '&limit=' + lim + '&sort=latest&sort_order=desc');
            var meta = json.meta || {};
            var hasNext = meta.has_next != null ? !!meta.has_next : false;
            var total = hasNext ? p + 1 : p;
            return {
                current_page: p,
                length_page: total,
                has_next: hasNext,
                has_prev: p > 1,
                data: (json.data || []).map(mapItem)
            };
        },

        async list(query) {
            var json = await getJSON('/manga/list?' + query);
            return (json.data || []).map(mapItem);
        },

        // Ambil seluruh judul Shinigami (batch 100 per offset sampai habis / maks 2000).
        async all(sortMode) {
            var sort = sortMode || 'latest';
            var order = sort === 'rank' ? 'asc' : 'desc';
            var out = [];
            var seen = {};
            var batchOffsets = [0, 100, 200, 300, 400];
            var firstWave = await Promise.all(batchOffsets.map(function (off) {
                return getJSON('/manga/list?offset=' + off + '&limit=100&sort=' + sort + '&sort_order=' + order)
                    .catch(function () { return null; });
            }));
            var moreNeeded = false;
            for (var i = 0; i < firstWave.length; i++) {
                var res = firstWave[i];
                if (!res || !Array.isArray(res.data)) continue;
                for (var j = 0; j < res.data.length; j++) {
                    var item = mapItem(res.data[j]);
                    var k = item.href || item.title;
                    if (k && !seen[k]) { seen[k] = true; out.push(item); }
                }
                if (i === firstWave.length - 1 && res.meta && res.meta.has_next) moreNeeded = true;
            }
            if (moreNeeded) {
                var nextOffsets = [500, 600, 700, 800, 900];
                var secondWave = await Promise.all(nextOffsets.map(function (off) {
                    return getJSON('/manga/list?offset=' + off + '&limit=100&sort=' + sort + '&sort_order=' + order)
                        .catch(function () { return null; });
                }));
                var tailOffset = 1000;
                var keepGoing = false;
                for (var s = 0; s < secondWave.length; s++) {
                    var sres = secondWave[s];
                    if (!sres || !Array.isArray(sres.data)) continue;
                    for (var sj = 0; sj < sres.data.length; sj++) {
                        var sitem = mapItem(sres.data[sj]);
                        var sk = sitem.href || sitem.title;
                        if (sk && !seen[sk]) { seen[sk] = true; out.push(sitem); }
                    }
                    if (s === secondWave.length - 1 && sres.meta && sres.meta.has_next) keepGoing = true;
                }
                while (keepGoing && tailOffset < 2000) {
                    var tres = await getJSON('/manga/list?offset=' + tailOffset + '&limit=100&sort=' + sort + '&sort_order=' + order).catch(function () { return null; });
                    if (!tres || !Array.isArray(tres.data) || !tres.data.length) break;
                    for (var tj = 0; tj < tres.data.length; tj++) {
                        var titem = mapItem(tres.data[tj]);
                        var tk = titem.href || titem.title;
                        if (tk && !seen[tk]) { seen[tk] = true; out.push(titem); }
                    }
                    keepGoing = !!(tres.meta && tres.meta.has_next);
                    tailOffset += tres.data.length;
                }
            }
            return out;
        },

        popular: function () {
            return this.list('offset=0&limit=50&sort=rank&sort_order=asc');
        },

        recommended: function () {
            return this.list('offset=0&limit=50&sort=rating&sort_order=desc');
        },

        // Slide hero beranda: hanya 8 judul rekomendasi (payload kecil -> LCP lebih cepat).
        // URL ini harus sama dengan <link rel="preload"> di index.html.
        hero: function () {
            return this.list('offset=0&limit=8&is_recommended=true');
        },

        // Ambil beberapa judul sekaligus lewat id (dipakai tab "Pilihan Admin", lihat ADMIN_PICKS di config.js).
        byIds: async function (ids) {
            var out = await Promise.all((ids || []).slice(0, 12).map(async function (raw) {
                var id = String(raw || '').trim().replace(/\/+$/, '').split('/').pop();
                if (!id) return null;
                try {
                    var json = await getJSON('/manga/detail/' + encodeURIComponent(id));
                    var item = json.data || {};
                    if (!item.manga_id) item.manga_id = id;
                    return mapItem(item);
                } catch (e) {
                    return null;
                }
            }));
            return out.filter(Boolean);
        },

        search: function (keyword) {
            return this.list('offset=0&limit=50&q=' + encodeURIComponent(keyword));
        },

        // detail() mengembalikan objek persis seperti GET /detail/:id (data).
        async detail(mangaId) {
            var id = String(mangaId || '').split('/').pop().replace(/\/$/, '');
            var json = await getJSON('/manga/detail/' + id);
            var item = json.data || {};

            var chapters = [];
            try {
                var rawChapters = [];
                var seenCh = {};
                var cursor = '';
                for (var step = 0; step < 30; step++) {
                    var q = '/chapter/' + id + '/list?limit=100&sort_by=chapter_number&sort_order=desc' +
                        (cursor ? '&cursor=' + encodeURIComponent(cursor) : '');
                    var cj = await getJSON(q);
                    var batch = Array.isArray(cj.data) ? cj.data : [];
                    for (var bi = 0; bi < batch.length; bi++) {
                        var chObj = batch[bi];
                        if (!chObj || !chObj.chapter_id || seenCh[chObj.chapter_id]) continue;
                        seenCh[chObj.chapter_id] = true;
                        rawChapters.push(chObj);
                    }
                    var meta = cj.meta || {};
                    if (!meta.has_next || !meta.next_cursor || meta.next_cursor === cursor) break;
                    cursor = meta.next_cursor;
                }
                chapters = rawChapters.map(function (ch) {
                    var raw = ch.chapter_title || ('Chapter ' + ch.chapter_number);
                    var title = String(raw).replace(/^Chapter\s*/i, '').trim();
                    var num = parseFloat(ch.chapter_number);
                    return {
                        title: title || String(raw),
                        number: isNaN(num) ? 0 : num,
                        href: normalizeUrl('/chapter/' + ch.chapter_id),
                        date: ch.release_date || ''
                    };
                });
            } catch (e) {
                console.warn('[Shinigami] daftar chapter gagal dimuat:', e && e.message);
            }

            return {
                title: item.title || '',
                rating: normalizeRating(item.user_rate || item.rank || '0'),
                status: item.status === 1 ? 'Ongoing' : 'Completed',
                type: taxName(item.taxonomy, 'Format'),
                released: item.release_year || '',
                author: taxName(item.taxonomy, 'Author'),
                genre: (item.taxonomy && item.taxonomy.Genre ? item.taxonomy.Genre : [])
                    .map(function (g) { return { title: g.name || '', href: '' }; }),
                description: item.description || '',
                thumbnail: item.cover_image_url || item.cover_portrait_url || '',
                chapter: chapters
            };
        },

        // read() mengembalikan {title, panel:[...]} persis seperti GET /read/:id.
        async read(chapterId) {
            var id = String(chapterId || '').split('/').pop().replace(/\/$/, '');
            var json = await getJSON('/chapter/detail/' + id);
            var item = json.data || {};
            var panels = [];
            if (item.chapter && Array.isArray(item.chapter.data)) {
                var base = item.base_url || 'https://cdn.shinigami.gg';
                var path = item.chapter.path || '';
                panels = item.chapter.data.map(function (f) { return base + path + f; });
            }
            return {
                title: item.chapter_title || ('Chapter ' + (item.chapter_number || '')),
                panel: panels
            };
        }
    };

    global.SHINIGAMI = Shinigami;
})(typeof window !== 'undefined' ? window : globalThis);


