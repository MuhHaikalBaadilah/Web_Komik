// =============================================
// KomikuNow - Voratoon Client (versi browser)
// Port dari scraper Node.js "voratoon.js" (Claidex / Alfi) ke JavaScript browser:
// tanpa import / node-fetch, memakai fetch() bawaan browser.
//
// PENTING: voratoon.com tidak mengirim header CORS, jadi browser tidak bisa
// mengambilnya langsung. Isi VORATOON_PROXY di config.js dengan awalan URL proxy
// (mis. Cloudflare Worker milik sendiri) yang menerima ?url=<alamat-target> dan
// mengembalikan HTML-nya + header access-control-allow-origin. Kosong = fitur nonaktif.
//
// Bentuk item disamakan dengan SHINIGAMI.mapItem (title, href, thumbnail, type,
// chapter, rating, genre, status, description, updatedAt) supaya kartu yang sama bisa dipakai.
// =============================================
(function (global) {
    'use strict';

    var BASE = 'https://v1.voratoon.com';
    // Alamat sebenarnya setelah pengalihan (dilaporkan Worker lewat header x-final-url).
    var resolvedBase = '';

    function siteBase() { return resolvedBase || BASE; }

    function proxyBase() {
        var c = global.KOMIKUNOW_CONFIG || {};
        return String(c.VORATOON_PROXY || '').trim();
    }

    function sanitize(str) {
        if (typeof str !== 'string') return '';
        return str.replace(/[<>]/g, '').trim();
    }

    // Slug hanya boleh huruf/angka/tanda hubung/garis bawah (mencegah path aneh ke proxy).
    function cleanSlug(slug) {
        var s = String(slug || '').replace(/^https?:\/\/[^/]+\/series\//i, '').replace(/^\/+|\/+$/g, '');
        if (!/^[A-Za-z0-9._-]+$/.test(s)) throw new Error('Slug tidak valid.');
        return s;
    }

    async function fetchHtml(url) {
        var proxy = proxyBase();
        if (!proxy) throw new Error('VORATOON_PROXY belum diisi di config.js');
        var ctrl = new AbortController();
        var timer = setTimeout(function () { ctrl.abort(); }, 15000);
        try {
            var res = await fetch(proxy + encodeURIComponent(url), { signal: ctrl.signal });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            try {
                var fin = new URL(res.headers.get('x-final-url') || '');
                if (fin.protocol === 'https:' && (fin.hostname === 'voratoon.com' || /\.voratoon\.com$/.test(fin.hostname))) resolvedBase = fin.origin;
            } catch (e) { /* header tidak ada: pakai BASE */ }
            return await res.text();
        } finally {
            clearTimeout(timer);
        }
    }

    // Ambil blok seimbang mulai dari `start` (karakter pembuka `open`), dengan MENGABAIKAN
    // kurung yang ada di dalam teks bertanda kutip (judul/sinopsis boleh berisi [ ] { }).
    function balanced(raw, start, open, close) {
        var depth = 0, inStr = false;
        for (var i = start; i < raw.length; i++) {
            var ch = raw[i];
            if (inStr) {
                if (ch === '\\') i++;
                else if (ch === '"') inStr = false;
                continue;
            }
            if (ch === '"') inStr = true;
            else if (ch === open) depth++;
            else if (ch === close) {
                depth--;
                if (depth === 0) return raw.slice(start, i + 1);
            }
        }
        return null;
    }

    // Kumpulkan teks dari semua self.__next_f.push([1,"..."]) yang berisi marker.
    // Literal string di-decode dengan JSON.parse (benar untuk semua escape), bukan replace manual.
    function rscTexts(html, marker) {
        var out = [];
        var key = marker || 'initialData';
        var re = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g, m;
        while ((m = re.exec(html)) !== null) {
            if (m[1].indexOf(key) === -1) continue;
            try { out.push(JSON.parse('"' + m[1] + '"')); } catch (err) { /* lewati chunk rusak */ }
        }
        return out;
    }

    // Ekstrak data gambar panel dari payload RSC halaman chapter Voratoon.
    function parseChapterRSC(html) {
        var texts = rscTexts(html, 'images');
        for (var t = 0; t < texts.length; t++) {
            var raw = texts[t];
            var chIdx = raw.indexOf('"chapter":{');
            if (chIdx !== -1) {
                var objText = balanced(raw, chIdx + '"chapter":'.length, '{', '}');
                if (objText) {
                    try {
                        var ch = JSON.parse(objText);
                        if (ch && ch.data && Array.isArray(ch.data.images)) {
                            return ch;
                        }
                    } catch (err) { /* lanjut chunk berikutnya */ }
                }
            }
        }
        return null;
    }

    // Ekstrak objek initialData dari /browse (series[], seriesMeta, genres[]).
    function parseBrowseRSC(html) {
        var texts = rscTexts(html);
        for (var t = 0; t < texts.length; t++) {
            var raw = texts[t];
            var objIdx = raw.indexOf('"initialData":{');
            if (objIdx !== -1) {
                var objText = balanced(raw, objIdx + '"initialData":'.length, '{', '}');
                if (objText) {
                    try {
                        var obj = JSON.parse(objText);
                        if (obj && Array.isArray(obj.series) && obj.seriesMeta) {
                            return {
                                items: obj.series.map(mapItem),
                                meta: obj.seriesMeta || { total: obj.series.length, page: 1, lastPage: 1 },
                                genres: (obj.genres || []).map(function (g) {
                                    return (g && g.data && g.data.name) || g.name || '';
                                }).filter(Boolean)
                            };
                        }
                    } catch (err) { /* lanjut chunk */ }
                }
            }
        }
        return { items: [], meta: { total: 0, page: 1, lastPage: 1 }, genres: [] };
    }

    // Ekstrak payload RSC Next.js -> [objek detail] ATAU array daftar.
    function parseRSC(html) {
        var texts = rscTexts(html);
        for (var t = 0; t < texts.length; t++) {
            var raw = texts[t];

            // initialData berbentuk objek (halaman detail seri / browse)
            var objIdx = raw.indexOf('"initialData":{');
            if (objIdx !== -1) {
                var objText = balanced(raw, objIdx + '"initialData":'.length, '{', '}');
                if (objText) {
                    try {
                        var obj = JSON.parse(objText);
                        if (Array.isArray(obj.series) && obj.series.length) {
                            if (Array.isArray(obj.chapters) || (obj.series.length === 1 && !obj.seriesMeta)) {
                                var first = obj.series[0];
                                var chapters = (obj.chapters || []).map(function (ch) {
                                    return { chapterIndex: (ch.data && ch.data.index) || ch.chapterIndex, id: ch.id, data: ch.data };
                                });
                                return [{ id: first.id, data: first.data, chapters: chapters, updatedAt: first.updatedAt }];
                            }
                            return obj.series;
                        }
                    } catch (err) { /* lanjut coba bentuk array */ }
                }
            }

            // initialData berbentuk array (halaman updates / search)
            var arrIdx = raw.indexOf('"initialData":[');
            if (arrIdx !== -1) {
                var arrText = balanced(raw, arrIdx + '"initialData":'.length, '[', ']');
                if (arrText) {
                    try { return JSON.parse(arrText); } catch (err) { /* coba chunk berikutnya */ }
                }
            }
        }
        return [];
    }

    function chapterIndex(ch) {
        return ch.chapterIndex || (ch.data && ch.data.index) || '';
    }

    function mapItem(item) {
        var d = item.data || {};
        var chapters = item.chapters || [];
        var latest = chapters[0];
        var latestIdx = latest ? chapterIndex(latest) : '';
        var slug = d.slug || '';
        var genres = (d.genres || []).map(function (g) { return (g.data && g.data.name) || g.name; })
            .filter(Boolean).join(', ');
        var fmt = String(d.format || 'manga').toLowerCase();
        return {
            source: 'voratoon',
            title: sanitize(d.title || 'Untitled'),
            href: slug ? '/series/' + slug : '',
            thumbnail: d.coverImage || d.backgroundImage || '',
            coverThumb: d.coverImage || '',
            type: fmt === 'manhwa' ? 'Manhwa' : fmt === 'manhua' ? 'Manhua' : 'Manga',
            chapter: latestIdx ? 'Chapter ' + latestIdx : (d.totalChapters ? 'Chapter ' + d.totalChapters : ''),
            rating: parseFloat(d.rating) || 0,
            genre: genres || 'General',
            year: '',
            status: String(d.status || 'ongoing').toLowerCase() === 'completed' ? 'Completed' : 'Ongoing',
            author: sanitize(d.author || ''),
            released: '',
            description: sanitize(d.synopsis ? String(d.synopsis).replace(/\r\n/g, '\n') : ''),
            updatedAt: item.updatedAt || '',
            // Hanya ada di detail:
            chapters: chapters.map(function (ch) {
                var idx = chapterIndex(ch);
                return { index: idx, id: ch.id, title: 'Chapter ' + idx, url: siteBase() + '/series/' + encodeURIComponent(slug) + '/chapter/' + encodeURIComponent(idx) };
            }),
            nativeTitle: sanitize(d.nativeTitle || '')
        };
    }

    var Voratoon = {
        enabled: function () { return !!proxyBase(); },

        // opts: { page: 1 } | { pages: [1,2] } | { all: true } (maks 10 halaman)
        async updates(opts) {
            opts = opts || {};
            var pages = opts.all ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] : (opts.pages || [opts.page || 1]);
            var all = [];
            for (var i = 0; i < pages.length; i++) {
                var p = pages[i];
                var items = parseRSC(await fetchHtml(p === 1 ? BASE + '/updates' : BASE + '/updates?page=' + encodeURIComponent(p)));
                if (!items.length) break;
                all = all.concat(items);
                if (pages.length > 1) await new Promise(function (r) { setTimeout(r, 300); });
            }
            var seen = {};
            return all.filter(function (it) {
                var slug = it.data && it.data.slug;
                if (!slug || seen[slug]) return false;
                seen[slug] = true;
                return true;
            }).map(mapItem);
        },

        async browse(opts) {
            opts = opts || {};
            var params = [];
            if (opts.q) params.push('q=' + encodeURIComponent(opts.q));
            if (opts.genre) params.push('genre=' + encodeURIComponent(String(opts.genre).toLowerCase().replace(/\s+/g, '-')));
            if (opts.format) params.push('format=' + encodeURIComponent(String(opts.format).toLowerCase()));
            if (opts.status) params.push('status=' + encodeURIComponent(String(opts.status).toLowerCase()));
            if (opts.sort) params.push('sort=' + encodeURIComponent(opts.sort));
            if (opts.minimum) params.push('minimum=' + encodeURIComponent(opts.minimum));
            params.push('page=' + encodeURIComponent(opts.page || 1));
            var url = siteBase() + '/browse?' + params.join('&');
            return parseBrowseRSC(await fetchHtml(url));
        },

        // Ambil 1000+ judul Voratoon sekaligus lewat gelombang paralel /browse.
        async all(maxPages) {
            var targetPages = maxPages || 34; // 34 * 30 = 1020 judul
            var first = await this.browse({ page: 1, sort: 'new' });
            var lastPage = Math.min(targetPages, (first.meta && first.meta.lastPage) || 1);
            var out = (first.items || []).slice();
            var seen = {};
            for (var fi = 0; fi < out.length; fi++) {
                var fk = out[fi].href || out[fi].title;
                if (fk) seen[fk] = true;
            }
            var waveSize = 11;
            for (var start = 2; start <= lastPage; start += waveSize) {
                var batch = [];
                for (var p = start; p < start + waveSize && p <= lastPage; p++) {
                    batch.push(this.browse({ page: p, sort: 'new' }).catch(function () { return { items: [] }; }));
                }
                var results = await Promise.all(batch);
                for (var r = 0; r < results.length; r++) {
                    var items = (results[r] && results[r].items) || [];
                    for (var j = 0; j < items.length; j++) {
                        var k = items[j].href || items[j].title;
                        if (k && !seen[k]) { seen[k] = true; out.push(items[j]); }
                    }
                }
            }
            return {
                items: out,
                meta: {
                    total: (first.meta && first.meta.total) || out.length,
                    page: lastPage,
                    lastPage: (first.meta && first.meta.lastPage) || lastPage
                },
                genres: first.genres || []
            };
        },

        async search(keyword, page) {
            var res = await this.browse({ q: keyword || '', page: page || 1 });
            return res.items || [];
        },

        async popular() {
            var p1 = await this.browse({ sort: 'popular', page: 1 });
            var p2 = await this.browse({ sort: 'popular', page: 2 }).catch(function () { return { items: [] }; });
            var seen = {};
            return (p1.items || []).concat(p2.items || []).filter(function (it) {
                var k = it.href || it.title;
                if (!k || seen[k]) return false;
                seen[k] = true;
                return true;
            });
        },

        async detail(slug) {
            var s = cleanSlug(slug);
            var items = parseRSC(await fetchHtml(siteBase() + '/series/' + s));
            if (!items.length) throw new Error('Manga "' + s + '" tidak ditemukan.');
            return mapItem(items[0]);
        },

        async read(chapterRef) {
            var raw = String(chapterRef || '').trim();
            if (!/^https?:\/\//i.test(raw) && raw.indexOf('%') !== -1) {
                try { raw = decodeURIComponent(raw); } catch (e) { /* biarkan apa adanya */ }
            }
            var url;
            if (/^https?:\/\//i.test(raw)) {
                url = raw;
            } else {
                var cleanPath = raw.replace(/^\/+/, '').replace(/^voratoon\//i, '').replace(/^series\//i, '');
                var parts = cleanPath.split('/');
                var slug = cleanSlug(parts[0] || '');
                var chIdx = parts[2] || parts[1] || '';
                if (!/^[A-Za-z0-9._-]+$/.test(chIdx)) throw new Error('Chapter tidak valid.');
                url = siteBase() + '/series/' + encodeURIComponent(slug) + '/chapter/' + encodeURIComponent(chIdx);
            }
            var html = await fetchHtml(url);
            var ch = parseChapterRSC(html);
            var images = (ch && ch.data && Array.isArray(ch.data.images)) ? ch.data.images : [];
            var proxy = proxyBase();
            var refParam = '&ref=' + encodeURIComponent(siteBase() + '/');
            var panels = images.map(function (imgUrl) {
                if (!imgUrl) return '';
                return proxy ? (proxy + encodeURIComponent(imgUrl) + refParam) : imgUrl;
            }).filter(Boolean);

            var num = ch && (ch.chapterIndex != null ? ch.chapterIndex : '');
            var title = (ch && ch.data && ch.data.title) || (num !== '' ? 'Chapter ' + num : 'Chapter');
            return {
                title: sanitize(title),
                panel: panels
            };
        },

        // Terbuka untuk pengujian.
        _parseRSC: parseRSC,
        _parseChapterRSC: parseChapterRSC
    };

    global.VORATOON = Voratoon;
})(typeof window !== 'undefined' ? window : globalThis);
