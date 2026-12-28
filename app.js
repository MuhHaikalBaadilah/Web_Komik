// =============================================
// KomikuNow - Manga Scraper Application
// Menggunakan API KanekiCraynet/api-manga
// Desain berdasarkan DESCRIPTION.md
// =============================================

// Konfigurasi API
// Diambil dari config.js (otomatis menyesuaikan local vs production).
// Fallback ke localhost bila config.js tidak dimuat.
const API_BASE = (window.KOMIKUNOW_CONFIG && window.KOMIKUNOW_CONFIG.API_BASE)
    ? window.KOMIKUNOW_CONFIG.API_BASE
    : 'http://localhost:3000';
const DEFAULT_PROVIDER = (window.KOMIKUNOW_CONFIG && window.KOMIKUNOW_CONFIG.DEFAULT_PROVIDER)
    ? window.KOMIKUNOW_CONFIG.DEFAULT_PROVIDER
    : 'shinigami';
const BOOKMARK_STORAGE_KEY = 'komikunow_bookmarks';
const READING_HISTORY_KEY = 'komikunow_history';

// State Aplikasi
const state = {
    latestPage: 1,
    latestTotalPages: 1,
    latestView: 'latest',
    searchResults: [],
    popularResults: [],
    recommendedResults: [],
    currentDetail: null,
    currentChapters: [],
    currentChapterIndex: 0,
    currentMangaUrl: null,
    currentProvider: DEFAULT_PROVIDER,
    detailProvider: null,
    currentSection: 'home',
    isReaderOpen: false,
    heroIndex: 0,
    heroData: [],
    heroInterval: null,
    heroPrefetchTimer: null,
    homeSource: 'shinigami',
    homeLatest: null,
    heroTab: 'rec',
    heroSets: {},
    heroPaused: false,
    heroLoadToken: 0,
    popularSource: 'shinigami',
    libraryTab: 'bookmarks',
    fetchCache: {},
    lastScrollY: 0
};

// Toast controls
let toastTimeout = null;
let errorToastTimeout = null;

// =============================================
// Bookmark & History Functions
// =============================================

function getBookmarks() {
    try {
        return JSON.parse(localStorage.getItem(BOOKMARK_STORAGE_KEY)) || [];
    } catch (e) {
        console.error('Error loading bookmarks:', e);
        return [];
    }
}

function saveBookmarks(bookmarks) {
    try {
        localStorage.setItem(BOOKMARK_STORAGE_KEY, JSON.stringify(bookmarks));
    } catch (e) {
        console.error('Error saving bookmarks:', e);
    }
}

function isBookmarked(mangaId) {
    return getBookmarks().some(b => b.mangaId === mangaId);
}

function addBookmark(manga) {
    const bookmarks = getBookmarks();
    if (bookmarks.some(b => b.mangaId === manga.mangaId)) return false;

    const newBookmark = {
        mangaId: manga.mangaId,
        provider: manga.provider || 'shinigami',
        title: manga.title,
        thumbnail: manga.thumbnail || '',
        type: manga.type || 'Manga',
        status: manga.status || '',
        addedAt: Date.now(),
        lastChapterIndex: 0,
        lastChapterTitle: '',
        lastChapterId: '',
        totalChapters: 0,
        updatedAt: Date.now()
    };

    bookmarks.unshift(newBookmark);
    saveBookmarks(bookmarks);
    updateBookmarkBadge();
    renderBookmarks();
    return true;
}

function removeBookmark(mangaId) {
    const bookmarks = getBookmarks().filter(b => b.mangaId !== mangaId);
    saveBookmarks(bookmarks);
    updateBookmarkBadge();
    if (state.currentSection === 'bookmarksSection') renderBookmarks();
}

function toggleBookmark() {
    if (!state.currentDetail || !state.currentMangaUrl) return;

    if (isBookmarked(state.currentMangaUrl)) {
        removeBookmark(state.currentMangaUrl);
        showToast('Komik dihapus dari bookmark.');
    } else {
        const mangaInfo = {
            mangaId: state.currentMangaUrl,
            provider: state.detailProvider || state.currentProvider || 'shinigami',
            title: state.currentDetail.title,
            thumbnail: state.currentDetail.thumbnail,
            type: state.currentDetail.type,
            status: state.currentDetail.status
        };
        addBookmark(mangaInfo);
        showToast('Komik disimpan ke bookmark!');
    }
    updateBookmarkButton();
}

function updateBookmarkButton() {
    const btn = document.getElementById('detailBookmarkBtn');
    if (!btn) return;
    const isSaved = state.currentMangaUrl && isBookmarked(state.currentMangaUrl);
    btn.classList.toggle('active', isSaved);
    btn.innerHTML = isSaved
        ? '<i class="fas fa-bookmark"></i> Di Bookmark'
        : '<i class="fas fa-bookmark"></i> Bookmark';
}

function recordReadingHistory(mangaId, chapterIndex, chapter) {
    if (!mangaId || chapterIndex < 0) return;
    const detail = state.currentDetail || {};
    const bookmark = getBookmarkById(mangaId);
    const title = (bookmark && bookmark.title) || detail.title || mangaId;
    const thumbnail = (bookmark && bookmark.thumbnail) || detail.thumbnail || '';
    const chapterTitle = (chapter && chapter.title) || `Chapter ${chapterIndex + 1}`;
    const chapterId = (chapter && chapter.href) ? getMangaIdFromHref(chapter.href) : '';
    const provider = state.detailProvider || state.currentProvider || 'shinigami';

    const history = getReadingHistory();
    const existing = history.findIndex(h => h.mangaId === mangaId);
    const historyEntry = {
        mangaId,
        provider,
        title,
        thumbnail,
        chapterIndex,
        chapterTitle,
        chapterId,
        updatedAt: Date.now()
    };
    if (existing >= 0) history.splice(existing, 1);
    history.unshift(historyEntry);
    try {
        localStorage.setItem(READING_HISTORY_KEY, JSON.stringify(history.slice(0, 20)));
    } catch (e) { /* ignore */ }
}

function updateBookmarkProgress(mangaId, chapterIndex, chapter) {
    if (!mangaId || chapterIndex < 0) return;
    recordReadingHistory(mangaId, chapterIndex, chapter);
    const bookmarks = getBookmarks();
    const bookmark = bookmarks.find(b => b.mangaId === mangaId);
    if (!bookmark) return;

    bookmark.lastChapterIndex = chapterIndex;
    bookmark.lastChapterTitle = chapter?.title || `Chapter ${chapterIndex + 1}`;
    bookmark.lastChapterId = chapter?.href ? getMangaIdFromHref(chapter.href) : '';
    bookmark.totalChapters = state.currentChapters?.length || bookmark.totalChapters;
    bookmark.updatedAt = Date.now();

    saveBookmarks(bookmarks);
    if (state.currentSection === 'bookmarksSection') renderBookmarks();
}

function getReadingHistory() {
    try {
        return JSON.parse(localStorage.getItem(READING_HISTORY_KEY)) || [];
    } catch (e) {
        return [];
    }
}

function getBookmarkById(mangaId) {
    return getBookmarks().find(b => b.mangaId === mangaId) || null;
}

// =============================================
// Bookmark UI
// =============================================

function updateBookmarkBadge() {
    const count = getBookmarks().length;
    const el = document.getElementById('bookmarkCount');
    if (el) el.textContent = count;
    const mobileEl = document.getElementById('mobileBookmarkCount');
    if (mobileEl) {
        mobileEl.textContent = count > 99 ? '99+' : String(count);
        mobileEl.classList.toggle('is-empty', count === 0);
    }
}

function renderBookmarks() {
    const container = document.getElementById('bookmarksGrid');
    const bookmarks = getBookmarks();
    const clearBtn = document.getElementById('clearBookmarksBtn');

    if (clearBtn) clearBtn.style.display = bookmarks.length > 0 ? 'inline-flex' : 'none';
    if (!container) return;

    if (bookmarks.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-bookmark"></i>
                <p>Belum ada komik yang di-bookmark.</p>
                <p style="font-size:0.8rem; margin-top:0.4rem; color:var(--text-secondary);">
                    Klik tombol bookmark di halaman detail komik.
                </p>
            </div>`;
        return;
    }

    container.innerHTML = bookmarks.map((b, i) => {
        const progress = b.totalChapters > 0
            ? Math.min(100, Math.round(((b.lastChapterIndex + 1) / b.totalChapters) * 100))
            : 0;
        const safeId = escapeHtml(b.mangaId || '');
        const safeIdArg = encodeURIComponent(b.mangaId || '');
        const safeTitle = escapeHtml(b.title || 'Komik');
        const safeType = escapeHtml(b.type || 'Manga');
        const safeStatus = escapeHtml(b.status || 'Unknown');
        const safeLastCh = escapeHtml(b.lastChapterTitle || 'Belum dibaca');
        const safeThumb = escapeHtml(b.thumbnail || '');
        const openHandler = b.provider === 'voratoon'
            ? `openVoratoonDetail('${safeIdArg}')`
            : `openDetail('/manga/${safeIdArg}')`;

        return `
            <div class="manga-card" style="animation-delay: ${i * 0.05}s">
                <div class="manga-cover" onclick="${openHandler}">
                    <span class="type-badge">${safeType}</span>
                    <div class="bookmark-actions">
                        <button class="btn-card-action btn-card-resume" onclick="event.stopPropagation(); resumeBookmark(decodeURIComponent('${safeIdArg}'))" title="Lanjut baca" aria-label="Lanjut baca ${safeTitle}">
                            <i class="fas fa-play" aria-hidden="true"></i>
                        </button>
                        <button class="btn-card-action btn-card-remove" onclick="event.stopPropagation(); removeBookmark(decodeURIComponent('${safeIdArg}'))" title="Hapus" aria-label="Hapus bookmark ${safeTitle}">
                            <i class="fas fa-times" aria-hidden="true"></i>
                        </button>
                    </div>
                    ${b.thumbnail
                        ? `<img src="${safeThumb}" alt="${safeTitle}" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentElement.innerHTML='<div class=\\'no-image\\'><i class=\\'fas fa-book-open\\'></i></div>'">`
                        : `<div class="no-image"><i class="fas fa-book-open" aria-hidden="true"></i></div>`}
                    ${progress > 0 ? `
                        <div class="bookmark-progress">
                            <i class="fas fa-book-open" aria-hidden="true"></i>
                            <div class="progress-bar"><div class="progress-bar-fill" style="width:${progress}%"></div></div>
                        </div>` : ''}
                </div>
                <div class="manga-info">
                    <div class="manga-title" onclick="${openHandler}">${safeTitle}</div>
                    <div class="manga-meta">
                        <span class="manga-status ${getStatusClass(b.status)}">${safeStatus}</span>
                        <span>${safeLastCh}</span>
                    </div>
                    <div class="bookmark-continue-btn" onclick="resumeBookmark(decodeURIComponent('${safeIdArg}'))">
                        <i class="fas fa-play" aria-hidden="true"></i> Lanjut Baca
                    </div>
                </div>
            </div>`;
    }).join('');
}

function renderHistoryGrid() {
    const container = document.getElementById('historyGrid');
    const clearBtn = document.getElementById('clearBookmarksBtn');
    const list = getReadingHistory();
    if (state.libraryTab === 'history' && clearBtn) {
        clearBtn.style.display = list.length > 0 ? 'inline-flex' : 'none';
    }
    if (!container) return;

    if (!list.length) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-clock-rotate-left" aria-hidden="true"></i>
                <p>Belum ada riwayat baca.</p>
                <p style="font-size:0.8rem; margin-top:0.4rem; color:var(--text-secondary);">
                    Riwayat otomatis tersimpan setiap Anda membaca chapter komik.
                </p>
            </div>`;
        return;
    }

    container.innerHTML = list.map((h, i) => {
        const title = safeText(h.title, 'Komik');
        const chTitle = safeText(h.chapterTitle, 'Chapter');
        const prov = h.provider || 'shinigami';
        const srcLabel = formatSourceLabel(prov) || 'Shinigami';
        const ago = h.updatedAt ? timeAgo(new Date(h.updatedAt).toISOString()) : '';
        const href = prov === 'voratoon' ? '/series/' + encodeURIComponent(h.mangaId || '') : '/manga/' + encodeURIComponent(h.mangaId || '');
        const clickHandler = prov === 'voratoon'
            ? `openVoratoonDetail('${encodeURIComponent(h.mangaId || '')}')`
            : `openDetail('${encodeURIComponent(href)}', '${escapeHtml(prov)}')`;

        return `
            <div class="manga-card" role="button" tabindex="0" aria-label="${escapeHtml(title)}" onclick="${clickHandler}" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click();}" style="animation-delay: ${i * 0.03}s">
                <div class="manga-cover">
                    <span class="source-badge source-${escapeHtml(prov)}">${escapeHtml(srcLabel)}</span>
                    ${ago ? `<span class="time-badge">${ago}</span>` : ''}
                    ${h.thumbnail
                        ? `<img src="${escapeHtml(h.thumbnail)}" alt="${escapeHtml(title)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentElement.innerHTML='<div class=\\'no-image\\'><i class=\\'fas fa-book-open\\'></i></div>'">`
                        : `<div class="no-image"><i class="fas fa-book-open" aria-hidden="true"></i></div>`}
                </div>
                <div class="manga-info">
                    <div class="manga-title">${escapeHtml(title)}</div>
                    <div class="manga-meta">
                        <span class="manga-meta-left"><span class="manga-source-tag">${escapeHtml(srcLabel)}</span></span>
                        <span>${escapeHtml(chTitle)}</span>
                    </div>
                </div>
            </div>`;
    }).join('');
}

function updateLibraryUI() {
    const isHistory = state.libraryTab === 'history';
    const heading = document.getElementById('libraryHeading');
    const bmTab = document.getElementById('tabLibraryBookmarks');
    const histTab = document.getElementById('tabLibraryHistory');
    const bmGrid = document.getElementById('bookmarksGrid');
    const histGrid = document.getElementById('historyGrid');

    if (heading) {
        heading.innerHTML = isHistory
            ? '<i class="fas fa-clock-rotate-left" aria-hidden="true"></i> Riwayat Baca'
            : '<i class="fas fa-bookmark" aria-hidden="true"></i> Bookmark Saya';
    }
    if (bmTab) bmTab.setAttribute('aria-selected', isHistory ? 'false' : 'true');
    if (histTab) histTab.setAttribute('aria-selected', isHistory ? 'true' : 'false');
    if (bmGrid) bmGrid.hidden = isHistory;
    if (histGrid) histGrid.hidden = !isHistory;

    if (isHistory) renderHistoryGrid();
    else renderBookmarks();
    syncActiveNavUI(state.currentSection);
}

function switchLibraryTab(tab) {
    state.libraryTab = tab === 'history' ? 'history' : 'bookmarks';
    showSection('bookmarksSection');
    updateLibraryUI();
}

function showBookmarks(tab) {
    state.libraryTab = tab === 'history' ? 'history' : 'bookmarks';
    showSection('bookmarksSection');
    updateLibraryUI();
    updateBookmarkBadge();
}

function showHistorySection() {
    showBookmarks('history');
}

function clearAllBookmarks() {
    if (getBookmarks().length === 0) return;
    if (!confirm('Hapus semua bookmark?')) return;
    localStorage.removeItem(BOOKMARK_STORAGE_KEY);
    updateBookmarkBadge();
    renderBookmarks();
    showToast('Semua bookmark dihapus.');
}

function clearAllHistory() {
    if (getReadingHistory().length === 0) return;
    if (!confirm('Hapus semua riwayat baca?')) return;
    localStorage.removeItem(READING_HISTORY_KEY);
    renderHistoryGrid();
    showToast('Semua riwayat baca dihapus.');
}

function clearActiveLibrary() {
    if (state.libraryTab === 'history') clearAllHistory();
    else clearAllBookmarks();
}

async function resumeBookmark(mangaId) {
    const bookmark = getBookmarkById(mangaId);
    if (!bookmark) return;

    const prov = bookmark.provider || state.currentProvider || 'shinigami';
    showLoading(true);
    try {
        const detail = prov === 'voratoon' && typeof window.VORATOON !== 'undefined'
            ? await VORATOON.detail(mangaId)
            : await fetchDetail(mangaId, prov);
        if (!detail || Object.keys(detail).length === 0) {
            showToast('Gagal memuat data komik.', true);
            return;
        }

        state.currentDetail = detail;
        state.currentMangaUrl = mangaId;
        state.detailProvider = prov;
        state.currentChapters = detail.chapter || detail.chapters || [];

        let resumeIndex = bookmark.lastChapterIndex;
        if (resumeIndex < 0 || resumeIndex >= state.currentChapters.length) {
            const lastId = bookmark.lastChapterId;
            const found = state.currentChapters.findIndex(ch => getMangaIdFromHref(ch.href) === lastId);
            resumeIndex = found >= 0 ? found : 0;
        }
        state.currentChapterIndex = resumeIndex;

        const chapter = state.currentChapters[resumeIndex];
        const chapterId = chapter?.href ? getMangaIdFromHref(chapter.href) : '';
        if (chapterId) {
            showModal('readerModal');
            state.isReaderOpen = true;
            const result = await fetchChapter(chapterId, state.currentProvider);
            renderReaderChapter(result);
            updateReaderNavButtons();
            updateReaderProgress();
            showToast(`Melanjutkan: ${result.title || chapter.title}`);
        } else {
            renderDetailModal(detail);
            showModal('detailModal');
        }
    } catch (err) {
        console.error('Resume error:', err);
        showToast('Gagal melanjutkan baca.', true);
    } finally {
        showLoading(false);
    }
}

// =============================================
// Utility
// =============================================

function showToast(message, isError = false) {
    const el = document.getElementById(isError ? 'errorToast' : 'toast');
    el.textContent = message;
    el.style.display = 'block';
    clearTimeout(isError ? toastTimeout : errorToastTimeout);
    const t = setTimeout(() => el.style.display = 'none', 3000);
    isError ? (errorToastTimeout = t) : (toastTimeout = t);
}

function showLoading(show) {
    document.getElementById('loadingSpinner').style.display = show ? 'flex' : 'none';
}

function safeText(text, fallback = '-') {
    if (!text) return fallback;
    return String(text);
}

// Escape untuk disisipkan ke HTML (teks maupun atribut).
function escapeHtml(text) {
    return String(text == null ? '' : text).replace(/[&<>"']/g, c =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Satu permintaan per kunci (hasilnya dipakai ulang oleh hero & grid beranda).
function once(key, fn) {
    if (!state.fetchCache[key]) {
        state.fetchCache[key] = fn().catch(err => {
            delete state.fetchCache[key];
            throw err;
        });
    }
    return state.fetchCache[key];
}

function formatDate(dateStr) {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

function getStatusClass(status) {
    const s = String(status || '').toLowerCase();
    if (s.includes('ongoing') || s.includes('on going')) return 'ongoing';
    if (s.includes('completed')) return 'completed';
    return '';
}

function getMangaIdFromHref(href) {
    if (!href) return '';
    const parts = String(href).split('/');
    return parts[parts.length - 1];
}

// =============================================
// API
// =============================================

async function apiFetch(endpoint) {
    const cfg = window.KOMIKUNOW_CONFIG || {};
    const base = cfg.API_BASE || API_BASE;
    const res = await fetch(`${base}${endpoint}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
}

// Provider shinigami dipanggil LANGSUNG dari browser oleh shinigami.js
// (api.shngm.io memberi CORS `access-control-allow-origin: *`).
// Server API kita kena blokir Cloudflare utk shinigami dari IP cloud,
// jadi jangan lewat server utk provider ini.
function useShinigami(provider) {
    return (provider || state.currentProvider) === 'shinigami'
        && typeof window.SHINIGAMI !== 'undefined';
}

function useVoratoon(provider) {
    return (provider || state.currentProvider) === 'voratoon'
        && typeof window.VORATOON !== 'undefined';
}

async function fetchLatest(page = 1) {
    if (useShinigami()) {
        const data = await SHINIGAMI.latest(page);
        if (data && Array.isArray(data.data)) {
            state.latestTotalPages = data.length_page || 1;
            return data.data;
        }
        return [];
    }
    const data = await apiFetch(`/terbaru?page=${page}&provider=${state.currentProvider}`);
    // /terbaru mengembalikan objek paginasi {current_page, length_page, data:[...]}
    // agar konsisten dengan fetch lain, kembalikan array + simpan info halaman.
    if (data && Array.isArray(data.data)) {
        state.latestTotalPages = data.length_page || 1;
        return data.data;
    }
    return data?.data || [];
}

async function searchManga(keyword) {
    if (state.homeSource === 'voratoon' && useVoratoon('voratoon')) return VORATOON.search(keyword);
    if (useShinigami()) return SHINIGAMI.search(keyword);
    const data = await apiFetch(`/search?keyword=${encodeURIComponent(keyword)}&provider=${state.currentProvider}`);
    const d = data?.data;
    // /search bisa mengembalikan {data:[...]} atau {data:{data:[...]}}
    if (d && Array.isArray(d.data)) return d.data;
    return d || [];
}

async function fetchPopular() {
    if (useShinigami()) return SHINIGAMI.popular();
    const data = await apiFetch(`/popular?provider=${state.currentProvider}`);
    const d = data?.data;
    if (d && Array.isArray(d.data)) return d.data;
    return d || [];
}

async function fetchRecommended() {
    if (useShinigami()) return SHINIGAMI.recommended();
    const data = await apiFetch(`/recommended?provider=${state.currentProvider}`);
    const d = data?.data;
    if (d && Array.isArray(d.data)) return d.data;
    return d || [];
}

async function fetchDetail(mangaUrl, provider) {
    if (useShinigami(provider)) return SHINIGAMI.detail(mangaUrl);
    const data = await apiFetch(`/detail/${encodeURIComponent(mangaUrl)}?provider=${provider || state.currentProvider}`);
    return data?.data || {};
}

async function fetchChapter(chapterUrl, provider) {
    if (useShinigami(provider)) return SHINIGAMI.read(chapterUrl);
    if (useVoratoon(provider)) return VORATOON.read(chapterUrl);
    const data = await apiFetch(`/read/${encodeURIComponent(chapterUrl)}?provider=${provider || state.currentProvider}`);
    const chapters = data?.data || [];
    return chapters[0] || { title: '', panel: [] };
}

// =============================================
// Rendering
// =============================================

function coverCandidates(manga, detail) {
    const src = detail || manga || {};
    // thumbnail (penuh) DULU — paling sering valid; varian kecil hanya cadangan.
    const list = [
        src.thumbnail,
        src.cover,
        manga && manga.thumbnail,
        detail && detail.thumbnail,
        src.coverThumb,
        src.cover_thumb,
        manga && manga.coverThumb,
        detail && detail.coverThumb,
    ].filter(u => typeof u === 'string' && u && !u.includes('nopicture'));
    // Tambah varian ukuran resmi MangaDex (.256.jpg): ganti ekstensi,
    // BUKAN ditempel (format "...png.256.jpg" salah dan 404 untuk sebagian file).
    const extra = [];
    for (const u of list) {
        if (u.includes('uploads.mangadex.org/covers/') && !u.endsWith('.256.jpg')) {
            extra.push(u.replace(/\.(jpe?g|png|gif|webp)$/i, '.256.jpg'));
        }
    }
    const seen = new Set();
    return list.concat(extra).filter(u => !seen.has(u) && seen.add(u));
}

// Bungkus URL cover lewat proxy resize (WebP, lebar w). URL asli tetap dipakai
// sebagai cadangan di rantai onerror bila proxy gagal / dimatikan.
function proxiedCover(url, w) {
    const base = (window.KOMIKUNOW_CONFIG && window.KOMIKUNOW_CONFIG.IMG_PROXY) || '';
    if (!base || !w || !/^https?:\/\//i.test(url) || url.indexOf(base) === 0) return url;
    return `${base}?url=${encodeURIComponent(url)}&w=${w}&output=webp&q=72&we=1`;
}

// Lebar gambar hero mengikuti layar: slide aktif ~88% lebar layar
// (dibulatkan ke kelipatan 160, maks 1280).
function heroImageWidth() {
    const px = Math.min(1280, (window.innerWidth || 412) * 0.88 * Math.min(window.devicePixelRatio || 1, 2));
    return Math.ceil(px / 160) * 160;
}

// opts.priority: 'high'  -> gambar LCP (jangan lazy, fetchpriority=high)
//                'defer' -> jangan diunduh dulu (src diisi nanti lewat hydrateHeroSlide)
//                (kosong) -> lazy loading biasa
// opts.portrait: true    -> utamakan varian potret (lebih cocok utk kartu 2:3)
// opts.w:        lebar (px) gambar yang diminta ke proxy resize
function coverImgTag(manga, detail, title, cls, extraAttrs, opts) {
    opts = opts || {};
    let cands = coverCandidates(manga, detail);
    const t = safeText(title, 'Unknown');
    if (!cands.length) return `<div class="no-image${cls ? ' ' + cls : ''}"><i class="fas fa-book-open"></i></div>`;
    if (opts.portrait) {
        const s0 = detail || manga || {};
        const portrait = [s0.coverThumb, s0.cover_thumb, manga && manga.coverThumb]
            .filter(u => typeof u === 'string' && u && !u.includes('nopicture'));
        if (portrait.length) {
            const seenP = new Set();
            cands = portrait.concat(cands).filter(u => !seenP.has(u) && seenP.add(u));
        }
    }
    if (opts.w) {
        const first = proxiedCover(cands[0], opts.w);
        if (first !== cands[0]) cands = [first].concat(cands);
    }
    const chain = JSON.stringify(cands).replace(/"/g, '&quot;');
    let loadAttrs;
    if (opts.priority === 'high') loadAttrs = `src="${cands[0]}" fetchpriority="high" decoding="async"`;
    else if (opts.priority === 'defer') loadAttrs = `data-src="${cands[0]}" decoding="async"`;
    else loadAttrs = `src="${cands[0]}" loading="lazy" decoding="async"`;
    return `<img ${loadAttrs} alt="${escapeHtml(t)}" referrerpolicy="no-referrer" data-cands="${chain}" data-idx="0"${extraAttrs ? ' ' + extraAttrs : ''} onerror="coverImgFail(this)">`;
}

// Isi src untuk gambar hero yang sengaja ditunda (hanya saat slide itu akan dilihat).
function hydrateHeroSlide(index) {
    const slide = document.querySelectorAll('#heroTrack .hero-slide')[index];
    const img = slide && slide.querySelector('img[data-src]');
    if (img) {
        img.src = img.getAttribute('data-src');
        img.removeAttribute('data-src');
    }
}

// Dipanggil saat <img> cover gagal dimuat: coba URL cadangan berikutnya,
// terakhir tampilkan placeholder bila semua gagal.
function coverImgFail(img) {
    try {
        const cands = JSON.parse((img.getAttribute('data-cands') || '').replace(/&quot;/g, '"') || '[]');
        const idx = parseInt(img.getAttribute('data-idx') || '0', 10) + 1;
        if (idx < cands.length) {
            img.setAttribute('data-idx', String(idx));
            img.src = cands[idx];
            return;
        }
    } catch (e) { /* abaikan, tampilkan placeholder */ }
    const cls = img.getAttribute('data-noimg-cls') || 'no-image';
    img.parentElement.innerHTML = `<div class="${cls}"><i class="fas fa-book-open"></i></div>`;
}
// Bendera inline SVG (emoji bendera tidak tampil di Windows). Dipilih dari tipe komik.
const FLAG_SVG = {
    kr: '<svg class="flag" viewBox="0 0 18 12" aria-hidden="true"><rect width="18" height="12" fill="#fff"/><path d="M6.6 6a2.4 2.4 0 0 1 4.8 0z" fill="#CD2E3A"/><path d="M6.6 6a2.4 2.4 0 0 0 4.8 0z" fill="#0047A0"/><path d="M2 2l2 1M2 3.2l2 1M14 8.8l2 1M14 10l2 1" stroke="#111" stroke-width=".7"/></svg>',
    cn: '<svg class="flag" viewBox="0 0 18 12" aria-hidden="true"><rect width="18" height="12" fill="#DE2910"/><path d="M4 1.6l.7 2h2.1l-1.7 1.2.6 2L4 5.6 2.3 6.8l.6-2L1.2 3.6h2.1z" fill="#FFDE00"/></svg>',
    jp: '<svg class="flag" viewBox="0 0 18 12" aria-hidden="true"><rect width="18" height="12" fill="#fff"/><circle cx="9" cy="6" r="3.2" fill="#BC002D"/></svg>'
};

function flagHtml(type) {
    const t = String(type || '').toLowerCase();
    if (t.includes('manhwa')) return FLAG_SVG.kr;
    if (t.includes('manhua')) return FLAG_SVG.cn;
    if (t.includes('manga')) return FLAG_SVG.jp;
    return '';
}

// "5 mnt" / "3 jam" / "2 hr"; kosong jika tanggal tidak valid atau lebih dari 30 hari.
function timeAgo(value) {
    if (!value) return '';
    const ms = Date.now() - new Date(value).getTime();
    if (!isFinite(ms) || ms < 0) return '';
    const m = Math.floor(ms / 60000);
    if (m < 1) return 'Baru';
    if (m < 60) return m + ' mnt';
    const h = Math.floor(m / 60);
    if (h < 24) return h + ' jam';
    const d = Math.floor(h / 24);
    return d <= 30 ? d + ' hr' : '';
}

function formatSourceLabel(src) {
    if (src === 'voratoon') return 'Voratoon';
    if (src === 'shinigami') return 'Shinigami';
    return '';
}

function createMangaCard(manga, index, showHot = false, showSource = false) {
    const title = safeText(manga.title, 'Unknown');
    const type = safeText(manga.type, 'Manga');
    const chapter = safeText(manga.chapter, '');
    const rating = manga.rating ? parseFloat(manga.rating).toFixed(1) : null;
    const status = safeText(manga.status, '');
    const href = manga.href || '';
    const year = manga.year || manga.released || '';
    const sourceKey = manga.source || (showSource ? 'shinigami' : '');
    const sourceLabel = showSource ? formatSourceLabel(sourceKey) : '';

    const statusClass = getStatusClass(status);
    const ago = timeAgo(manga.updatedAt);

    // Fallback berlapis: thumbnail -> coverThumb -> varian .256 MangaDex.
    const coverHtml = coverImgTag(manga, null, title, '', '', { portrait: true, w: 400 });

    const cardClick = manga.source === 'voratoon'
        ? `openVoratoonDetail('${encodeURIComponent(getMangaIdFromHref(href))}')`
        : `openDetail('${encodeURIComponent(href)}')`;

    return `
        <div class="manga-card" role="button" tabindex="0" aria-label="${title}" onclick="${cardClick}" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click();}" style="animation-delay: ${index * 0.03}s">
            <div class="manga-cover">
                ${showHot ? '<span class="hot-badge">Hot</span>' : ''}
                ${!showHot && sourceLabel ? `<span class="source-badge source-${sourceKey}">${sourceLabel}</span>` : ''}
                ${flagHtml(type) ? `<span class="type-badge">${flagHtml(type)}${type !== 'Manga' ? type : ''}</span>` : (type ? `<span class="type-badge">${type}</span>` : '')}
                ${ago ? `<span class="time-badge">${ago}</span>` : ''}
                ${rating ? `<span class="rating-badge"><i class="fas fa-star" aria-hidden="true"></i> ${rating}</span>` : ''}
                ${coverHtml}
            </div>
            <div class="manga-info">
                <div class="manga-title">${title}</div>
                <div class="manga-meta">
                    <span class="manga-meta-left">
                        ${statusClass ? `<span class="manga-status ${statusClass}">${status}</span>` : ''}
                        ${sourceLabel ? `<span class="manga-source-tag">${sourceLabel}</span>` : ''}
                    </span>
                    <span>${chapter || year || type}</span>
                </div>
            </div>
        </div>`;
}

function renderMangaGrid(containerId, items, showHot = false, showSource = false) {
    const container = document.getElementById(containerId);
    if (!container) return;

    if (!items || items.length === 0) {
        container.innerHTML = `<div class="empty-state"><i class="fas fa-book-open" aria-hidden="true"></i><p>Belum ada komik yang tersedia di daftar ini.</p><button type="button" class="btn-secondary" style="margin-top:0.75rem" onclick="showHome()">Kembali ke Beranda</button></div>`;
        return;
    }
    container.innerHTML = items.map((item, i) => createMangaCard(item, i, showHot, showSource)).join('');
}

// =============================================
// Hero Carousel
// =============================================
// Slide aktif di tengah, slide kiri/kanan mengintip (diredupkan). Posisi dihitung
// melingkar lewat variabel CSS --off (-2..2), jadi tetangga selalu ada di kedua sisi,
// termasuk saat berputar dari slide terakhir ke pertama.

const HERO_MAX = 8;
const HERO_AUTOPLAY_MS = 6000;
const NOTICE_KEY = 'komikunow_notice_v1';

function heroOffset(i, active, n) {
    const half = Math.floor(n / 2);
    return ((i - active + n + half) % n) - half;
}

function heroTagsHtml(manga) {
    const list = String(manga.genre || '').split(',').map(g => g.trim()).filter(Boolean);
    if (!list.length && manga.type) list.push(manga.type);
    return list.slice(0, 3)
        .map((g, i) => `<span class="hero-tag hero-tag-${i % 4}">${escapeHtml(g)}</span>`)
        .join('');
}

function renderHeroSlides() {
    const track = document.getElementById('heroTrack');
    const dots = document.getElementById('heroDots');
    if (!track || !dots) return;
    const data = state.heroData;
    const n = data.length;
    if (!n) {
        track.textContent = '';
        dots.textContent = '';
        return;
    }
    if (state.heroIndex >= n) state.heroIndex = 0;
    const imgW = heroImageWidth();

    track.innerHTML = data.map((manga, i) => {
        const title = safeText(manga.title, 'Unknown');
        const desc = safeText(manga.description, '').trim();
        const off = heroOffset(i, state.heroIndex, n);
        const active = off === 0;
        const cls = active ? 'is-active' : (Math.abs(off) === 1 ? 'is-near' : 'is-far');
        const img = coverImgTag(manga, null, title, '', '', { priority: active ? 'high' : 'defer', w: imgW });
        return `
            <div class="hero-slide ${cls}" style="--off:${off}" role="group" aria-roledescription="slide" aria-label="${i + 1} dari ${n}"${active ? '' : ' aria-hidden="true"'} onclick="heroSlideClick(${i})">
                ${img}
                <div class="hero-slide-content">
                    <h2 class="hero-slide-title"><a href="#" class="hero-slide-link"${active ? '' : ' tabindex="-1"'} onclick="event.preventDefault(); event.stopPropagation(); heroSlideClick(${i})">${escapeHtml(title)}</a></h2>
                    ${desc ? `<p class="hero-slide-desc">${escapeHtml(desc)}</p>` : ''}
                    <div class="hero-tags">${heroTagsHtml(manga)}</div>
                </div>
            </div>`;
    }).join('');

    dots.innerHTML = data.map((_, i) =>
        `<button type="button" class="hero-dot${i === state.heroIndex ? ' active' : ''}" onclick="gotoHeroSlide(${i})" aria-label="Slide ${i + 1}"${i === state.heroIndex ? ' aria-current="true"' : ''}></button>`
    ).join('');

    // fade-in halus saat isi carousel diganti (ganti tab / data baru tiba)
    track.classList.remove('is-entering');
    void track.offsetWidth;
    track.classList.add('is-entering');

    hydrateHeroNeighbors();
}

// Slide tetangga ikut terlihat (mengintip), jadi gambarnya dimuat juga, tetapi baru
// setelah gambar slide aktif (LCP) selesai agar tidak berebut bandwidth.
function hydrateHeroNeighbors() {
    clearTimeout(state.heroPrefetchTimer);
    const n = state.heroData.length;
    if (n < 2) return;
    const run = () => {
        state.heroPrefetchTimer = setTimeout(() => {
            hydrateHeroSlide((state.heroIndex + 1) % n);
            hydrateHeroSlide((state.heroIndex - 1 + n) % n);
        }, 150);
    };
    const active = document.querySelectorAll('#heroTrack .hero-slide')[state.heroIndex];
    const img = active && active.querySelector('img');
    if (!img || img.complete) { run(); return; }
    let done = false;
    const go = () => { if (!done) { done = true; run(); } };
    img.addEventListener('load', go, { once: true });
    img.addEventListener('error', go, { once: true });
    state.heroPrefetchTimer = setTimeout(go, 2500);
}

function updateHeroPosition() {
    const slides = document.querySelectorAll('#heroTrack .hero-slide');
    const n = slides.length;
    if (!n) return;
    slides.forEach((el, i) => {
        const off = heroOffset(i, state.heroIndex, n);
        const active = off === 0;
        el.style.setProperty('--off', off);
        el.classList.toggle('is-active', active);
        el.classList.toggle('is-near', Math.abs(off) === 1);
        el.classList.toggle('is-far', Math.abs(off) > 1);
        if (active) el.removeAttribute('aria-hidden'); else el.setAttribute('aria-hidden', 'true');
        const link = el.querySelector('.hero-slide-link');
        if (link) link.tabIndex = active ? 0 : -1;
    });
    hydrateHeroSlide(state.heroIndex);
    hydrateHeroNeighbors();
    document.querySelectorAll('.hero-dot').forEach((d, i) => {
        const on = i === state.heroIndex;
        d.classList.toggle('active', on);
        if (on) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current');
    });
}

function heroSlide(direction, auto) {
    const n = state.heroData.length;
    if (!n) return;
    state.heroIndex = (state.heroIndex + direction + n) % n;
    updateHeroPosition();
    if (!auto) startHeroAutoPlay();   // interaksi manual -> mulai hitung ulang
}

function gotoHeroSlide(index) {
    if (index < 0 || index >= state.heroData.length) return;
    state.heroIndex = index;
    updateHeroPosition();
    startHeroAutoPlay();
}

// Klik slide: slide samping -> jadikan aktif; slide aktif -> buka detail komik.
function heroSlideClick(index) {
    const manga = state.heroData[index];
    if (!manga) return;
    if (index !== state.heroIndex) { gotoHeroSlide(index); return; }
    openDetail(encodeURIComponent(manga.href || ''));
}

function heroHomeVisible() {
    const el = document.getElementById('homeSection');
    return !!el && el.style.display !== 'none';
}

function startHeroAutoPlay() {
    if (state.heroInterval) clearInterval(state.heroInterval);
    state.heroInterval = null;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    state.heroInterval = setInterval(() => {
        if (state.heroPaused || document.hidden || !heroHomeVisible()) return;
        heroSlide(1, true);
    }, HERO_AUTOPLAY_MS);
}

// ----- Tab Rekomendasi / Pilihan Admin -----

function updateHeroTabsUI() {
    document.querySelectorAll('.hero-tab').forEach(btn => {
        const on = btn.getAttribute('data-tab') === state.heroTab;
        btn.setAttribute('aria-selected', on ? 'true' : 'false');
        btn.tabIndex = on ? 0 : -1;
        if (on) {
            const panel = document.getElementById('heroPanel');
            if (panel) panel.setAttribute('aria-labelledby', btn.id);
        }
    });
}

async function loadHeroSet(tab) {
    if (state.heroSets[tab] && state.heroSets[tab].length) return state.heroSets[tab];
    const provider = state.currentProvider;
    let items = [];
    if (tab === 'rec') {
        items = useShinigami()
            ? await once('hero:' + provider, () => SHINIGAMI.hero())
            : await once('recommended:' + provider, fetchRecommended);
    } else {
        const picks = ((window.KOMIKUNOW_CONFIG || {}).ADMIN_PICKS) || [];
        if (picks.length && useShinigami()) {
            try { items = await SHINIGAMI.byIds(picks); } catch (e) { items = []; }
        }
        if (!items.length) items = await once('popular:' + provider, fetchPopular);
    }
    items = (items || []).filter(m => m && m.title).slice(0, HERO_MAX);
    if (items.length) state.heroSets[tab] = items;
    return items;
}

async function setHeroTab(tab) {
    if (tab === state.heroTab) return;
    const previous = state.heroTab;
    const token = ++state.heroLoadToken;
    state.heroTab = tab;
    updateHeroTabsUI();
    let items = [];
    try { items = await loadHeroSet(tab); } catch (e) { console.warn('[KomikuNow] hero tab gagal:', e && e.message); }
    if (token !== state.heroLoadToken) return;      // pengguna sudah pindah tab lagi
    if (!items.length) {
        state.heroTab = previous;
        updateHeroTabsUI();
        showToast('Gagal memuat daftar komik.', true);
        return;
    }
    state.heroData = items;
    state.heroIndex = 0;
    renderHeroSlides();
    startHeroAutoPlay();
}

// ----- Inisialisasi (tab, jeda saat disentuh/diarahkan, swipe, bar pengumuman) -----

function initHero() {
    const tabs = Array.from(document.querySelectorAll('.hero-tab'));
    tabs.forEach((btn, idx) => {
        btn.addEventListener('click', () => setHeroTab(btn.getAttribute('data-tab')));
        btn.addEventListener('keydown', e => {
            if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
            e.preventDefault();
            const next = tabs[(idx + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
            next.focus();
            setHeroTab(next.getAttribute('data-tab'));
        });
    });

    const box = document.getElementById('heroCarousel');
    if (box) {
        const pause = () => { state.heroPaused = true; };
        const resume = () => { state.heroPaused = false; };
        box.addEventListener('mouseenter', pause);
        box.addEventListener('mouseleave', resume);
        box.addEventListener('focusin', pause);
        box.addEventListener('focusout', resume);

        let sx = 0, sy = 0, tracking = false;
        box.addEventListener('touchstart', e => {
            const t = e.touches[0];
            sx = t.clientX; sy = t.clientY; tracking = true;
            pause();
        }, { passive: true });
        box.addEventListener('touchend', e => {
            resume();
            if (!tracking) return;
            tracking = false;
            const t = e.changedTouches[0];
            const dx = t.clientX - sx, dy = t.clientY - sy;
            if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) heroSlide(dx < 0 ? 1 : -1);
        }, { passive: true });
        box.addEventListener('touchcancel', () => { tracking = false; resume(); }, { passive: true });
        box.addEventListener('keydown', e => {
            if (e.key === 'ArrowLeft') heroSlide(-1);
            else if (e.key === 'ArrowRight') heroSlide(1);
        });
    }

    const bar = document.getElementById('noticeBar');
    const close = document.getElementById('noticeClose');
    if (bar && close) {
        close.addEventListener('click', () => {
            bar.hidden = true;
            try { localStorage.setItem(NOTICE_KEY, '1'); } catch (e) { /* ignore */ }
        });
    }
}

document.addEventListener('DOMContentLoaded', initHero);

// =============================================
// Navigation
// =============================================

function syncActiveNavUI(sectionName) {
    document.querySelectorAll('.nav-links a').forEach(link => link.classList.remove('active'));
    const navMap = {
        homeSection: 0,
        latestSection: state.latestView === 'popular' ? 2 : 1,
        filterSection: 3,
        bookmarksSection: 4
    };
    const idx = navMap[sectionName];
    if (idx !== undefined) {
        document.querySelectorAll('.nav-links a')[idx]?.classList.add('active');
    }

    const activeMobileKey = sectionName === 'homeSection'
        ? 'home'
        : sectionName === 'latestSection'
            ? 'latest'
            : sectionName === 'filterSection'
                ? 'filter'
                : sectionName === 'bookmarksSection'
                    ? (state.libraryTab === 'history' ? 'history' : 'bookmarks')
                    : '';

    document.querySelectorAll('.mobile-bottom-nav .mobile-nav-item').forEach(btn => {
        const isActive = btn.dataset.nav === activeMobileKey;
        btn.classList.toggle('active', isActive);
        if (isActive) btn.setAttribute('aria-current', 'page');
        else btn.removeAttribute('aria-current');
    });
}

function showSection(sectionName) {
    const sections = ['homeSection', 'latestSection', 'searchSection', 'recommendedSection', 'filterSection', 'bookmarksSection', 'profileSection'];
    sections.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
    });

    const target = document.getElementById(sectionName);
    if (target) target.style.display = 'block';

    syncActiveNavUI(sectionName);

    state.currentSection = sectionName;

    // Keluar dari halaman filter -> bersihkan hash #filter dari URL.
    if (sectionName !== 'filterSection' && /^#filter/.test(location.hash)) {
        try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ }
    }
}

function showHome() {
    showSection('homeSection');
    document.getElementById('searchInput').value = '';
    syncSearchClearButton('searchInput');
    if (state.heroInterval) clearInterval(state.heroInterval);
    startHeroAutoPlay();
}

function updateLatestViewUI() {
    const isPopular = state.latestView === 'popular';
    const heading = document.getElementById('latestSectionHeading');
    const tabLatest = document.getElementById('tabLatestUpdates');
    const tabPopular = document.getElementById('tabLatestPopular');
    const latestPanel = document.getElementById('latestUpdatesPanel');
    const popularPanel = document.getElementById('latestPopularPanel');
    const pageControls = document.getElementById('latestPageControls');

    if (heading) {
        heading.innerHTML = isPopular
            ? '<i class="fas fa-chart-line" aria-hidden="true"></i> Komik Populer'
            : '<i class="fas fa-fire" aria-hidden="true"></i> Update Terbaru';
    }
    if (tabLatest) tabLatest.setAttribute('aria-selected', isPopular ? 'false' : 'true');
    if (tabPopular) tabPopular.setAttribute('aria-selected', isPopular ? 'true' : 'false');
    if (latestPanel) latestPanel.hidden = isPopular;
    if (popularPanel) popularPanel.hidden = !isPopular;
    if (pageControls) pageControls.hidden = isPopular;
    syncActiveNavUI(state.currentSection);
}

function switchLatestView(view) {
    state.latestView = view === 'popular' ? 'popular' : 'latest';
    showSection('latestSection');
    updateLatestViewUI();
    if (state.latestView === 'popular') loadPopularGrid();
    else loadLatestGrid();
}

function showLatest(view) {
    switchLatestView(view === 'popular' ? 'popular' : 'latest');
}

function showPopular() {
    switchLatestView('popular');
}

function showRecommended() {
    showSection('recommendedSection');
    loadRecommendedGrid();
}

// =============================================
// Data Loading
// =============================================

async function loadHome() {
    showLoading(true);
    try {
        // Hero (rekomendasi, payload kecil) dan "Update Terbaru" diminta bersamaan.
        // Provider default: shinigami dipanggil LANGSUNG dari browser lewat shinigami.js,
        // tanpa lewat server API kita yang kena blokir Cloudflare.
        const latestP = fetchLatest(1).catch(e => {
            console.warn('[KomikuNow] fetchLatest gagal:', e?.message);
            return [];
        });
        let heroItems = await loadHeroSet('rec').catch(e => {
            console.warn('[KomikuNow] hero gagal:', e?.message);
            return [];
        });
        if (!heroItems.length) {
            // Cadangan: 5 judul terbaru, supaya carousel tidak pernah kosong.
            heroItems = (await latestP).slice(0, 5);
            if (heroItems.length) state.heroSets.rec = heroItems;
        }
        if (heroItems.length) {
            state.heroData = heroItems;
            renderHeroSlides();
            startHeroAutoPlay();
        }

        const items = await latestP;
        if (!items.length && !heroItems.length) {
            try { console.error('[KomikuNow] API_BASE yang dipakai =', (window.KOMIKUNOW_CONFIG && window.KOMIKUNOW_CONFIG.API_BASE)); } catch (e) {}
            if (state.homeSource === 'shinigami') {
                const latestGrid = document.getElementById('latestGrid');
                if (latestGrid) {
                    latestGrid.innerHTML = '<div class="empty-state"><p>Gagal memuat Shinigami saat ini. Coba sumber Voratoon di atas.</p><button type="button" class="btn-secondary" style="margin-top:0.75rem" onclick="loadHome()">Coba Lagi</button></div>';
                }
            }
        } else {
            state.homeLatest = items.slice(0, 12);
            if (state.homeSource === 'shinigami') renderMangaGrid('latestGrid', state.homeLatest);
        }

        const provider = state.currentProvider;
        const [, recommended] = await Promise.all([
            setPopularSource(state.popularSource, { force: true }),
            once('recommended:' + provider, fetchRecommended).catch(e => { console.warn('[KomikuNow] recommended gagal:', e?.message); return []; })
        ]);
        renderMangaGrid('recommendedGrid', recommended.slice(0, 12));
    } catch (err) {
        console.error('Home load error:', err);
        console.error('[KomikuNow] API_BASE yang dipakai =', (window.KOMIKUNOW_CONFIG && window.KOMIKUNOW_CONFIG.API_BASE));
        showToast('Gagal memuat data home.', true);
    } finally {
        showLoading(false);
    }
}

async function fetchCombinedLatest(page = 1) {
    const tasks = [];
    if (typeof window.SHINIGAMI !== 'undefined') {
        tasks.push(
            SHINIGAMI.latest(page).then(res => ({
                items: (res && Array.isArray(res.data) ? res.data : []).map(m => Object.assign({ source: 'shinigami' }, m)),
                totalPages: (res && res.length_page) || 1
            }))
        );
    }
    if (typeof window.VORATOON !== 'undefined' && VORATOON.enabled()) {
        tasks.push(
            VORATOON.updates({ page }).then(items => ({
                items: Array.isArray(items) ? items : [],
                totalPages: Array.isArray(items) && items.length > 0 ? page + 1 : page
            }))
        );
    }

    if (!tasks.length) {
        const items = await fetchLatest(page);
        return { items, totalPages: state.latestTotalPages || 1 };
    }

    const settled = await Promise.allSettled(tasks);
    const merged = [];
    let maxPages = 1;
    settled.forEach(r => {
        if (r.status !== 'fulfilled' || !r.value) return;
        if (r.value.totalPages > maxPages) maxPages = r.value.totalPages;
        r.value.items.forEach(item => merged.push(item));
    });

    merged.sort((a, b) => {
        const ta = a && a.updatedAt ? Date.parse(a.updatedAt) : 0;
        const tb = b && b.updatedAt ? Date.parse(b.updatedAt) : 0;
        return (isNaN(tb) ? 0 : tb) - (isNaN(ta) ? 0 : ta);
    });

    return { items: merged, totalPages: maxPages };
}

async function loadLatestGrid() {
    showLoading(true);
    try {
        const { items, totalPages } = await fetchCombinedLatest(state.latestPage);
        state.latestTotalPages = totalPages || 1;

        document.getElementById('pageInfo').textContent = `Hal ${state.latestPage} / ${state.latestTotalPages}`;
        document.getElementById('prevPage').disabled = state.latestPage <= 1;
        document.getElementById('nextPage').disabled = state.latestPage >= state.latestTotalPages;

        renderMangaGrid('latestFullGrid', items, false, true);
    } catch (err) {
        console.error('Latest load error:', err);
        renderMangaGrid('latestFullGrid', []);
        showToast('Gagal memuat daftar terbaru.', true);
    } finally {
        showLoading(false);
    }
}

function changeLatestPage(direction) {
    const newPage = state.latestPage + direction;
    if (newPage < 1 || newPage > state.latestTotalPages) return;
    state.latestPage = newPage;
    loadLatestGrid();
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function handleSearch(event) {
    event.preventDefault();
    const keyword = document.getElementById('searchInput').value.trim();
    if (!keyword) {
        showToast('Masukkan kata kunci pencarian.', true);
        return;
    }

    showLoading(true);
    try {
        const results = await searchManga(keyword);
        state.searchResults = results;
        document.getElementById('searchQueryLabel').textContent = `"${keyword}"`;
        showSection('searchSection');
        renderMangaGrid('searchGrid', results);

        if (results.length === 0) {
            showToast('Tidak ada hasil ditemukan.', true);
        } else {
            showToast(`${results.length} hasil untuk "${keyword}"`);
        }
    } catch (err) {
        console.error('Search error:', err);
        renderMangaGrid('searchGrid', []);
        showToast('Gagal melakukan pencarian.', true);
    } finally {
        showLoading(false);
    }
}

async function loadPopularGrid() {
    await setPopularSource(state.popularSource, { force: true });
}

async function loadRecommendedGrid() {
    showLoading(true);
    try {
        const results = await fetchRecommended();
        renderMangaGrid('recommendedFullGrid', results);
    } catch (err) {
        console.error('Recommended load error:', err);
        renderMangaGrid('recommendedFullGrid', []);
        showToast('Gagal memuat komik rekomendasi.', true);
    } finally {
        showLoading(false);
    }
}

// =============================================
// Filter Genre
// =============================================
// Penyaringan dilakukan di browser dari "kolam" judul yang dimuat sekali
// (terbaru + terpopuler, sekitar 250 judul), sehingga tidak bergantung pada
// parameter filter API yang tidak terdokumentasi. Pilihan filter disimpan di
// hash URL (#filter?genre=Action,Romance&type=Manhwa) agar bisa dibagikan.

const FILTER_PAGE_SIZE = 24;
const FILTER_VISIBLE_CHIPS = 12;
const FILTER_DEFAULT_GENRES = ['Action', 'Romance', 'Comedy', 'Fantasy', 'Drama', 'Adventure',
    'Horror', 'Martial Arts', 'School Life', 'Sci-Fi', 'Mystery', 'Sports'];
const FILTER_DEFAULT_TYPES = ['Manhwa', 'Manga', 'Manhua'];
const FILTER_SORTS = ['latest', 'popular', 'rating'];
const FILTER_FAR = 1e9; // urutan "tidak ada" (taruh paling akhir)

const filterState = {
    source: 'shinigami',
    titleQuery: '',
    genreQuery: '',
    genres: [],
    type: '',
    status: '',
    minChapters: 0,
    sort: 'latest',
    mode: 'all',
    panelOpen: true,
    shown: FILTER_PAGE_SIZE,
    showAllChips: false,
    pool: null,
    pools: {},
    poolPromises: {},
    voratoonBrowse: { key: '', items: [], total: 0, page: 1, lastPage: 1, genres: [], cache: {} },
    uiReady: false
};

function itemChapterNum(m) {
    const raw = String((m && m.chapter) || '');
    const mNum = raw.match(/\d+(?:\.\d+)?/);
    return mNum ? parseFloat(mNum[0]) : 0;
}

function normKey(s) {
    return String(s || '').trim().toLowerCase();
}

function itemGenres(m) {
    const g = m && m.genre;
    const arr = Array.isArray(g)
        ? g.map(x => typeof x === 'string' ? x : ((x && (x.title || x.name)) || ''))
        : String(g || '').split(',');
    return arr.map(x => x.trim()).filter(Boolean);
}

async function loadFilterPool(sourceOverride) {
    const src = sourceOverride || filterState.source || 'shinigami';
    if (filterState.pools[src]) {
        if (filterState.source === src) filterState.pool = filterState.pools[src];
        return filterState.pools[src];
    }
    if (!filterState.poolPromises[src]) {
        filterState.poolPromises[src] = (async () => {
            const jobs = [];
            if (src === 'voratoon' && typeof window.VORATOON !== 'undefined' && VORATOON.enabled()) {
                const res = await VORATOON.all(34); // ~1.020 judul awal (total 10.905 di server)
                const vb = filterState.voratoonBrowse;
                vb.genres = res.genres || [];
                vb.total = (res.meta && res.meta.total) || (res.items ? res.items.length : 0);
                vb.page = (res.meta && res.meta.page) || 34;
                vb.lastPage = (res.meta && res.meta.lastPage) || vb.page;
                vb.items = res.items || [];
                vb.key = voratoonFilterKey();
                vb.cache[vb.key] = { items: vb.items.slice(), total: vb.total, page: vb.page, lastPage: vb.lastPage };
                const pool = vb.items.map((m, i) => Object.assign({}, m, { _l: i, _p: i }));
                if (!pool.length) throw new Error('Kolam judul kosong');
                filterState.pools[src] = pool;
                if (filterState.source === src) filterState.pool = pool;
                return pool;
            } else if (useShinigami('shinigami')) {
                jobs.push({ kind: 'l', page: 1, stride: 1000, req: SHINIGAMI.all('latest') });
                jobs.push({ kind: 'p', page: 1, stride: 100, req: SHINIGAMI.list('offset=0&limit=100&sort=rank&sort_order=asc') });
            } else {
                jobs.push({ kind: 'l', page: 1, stride: 24, req: fetchLatest(1) });
                jobs.push({ kind: 'p', page: 1, stride: 24, req: fetchPopular() });
            }
            const results = await Promise.all(jobs.map(j => j.req.then(r => r, () => null)));

            const map = new Map();
            results.forEach((list, k) => {
                if (!Array.isArray(list)) return;
                const job = jobs[k];
                const base = (job.page - 1) * (job.stride || 24);
                list.forEach((m, i) => {
                    const key = m.href || m.title;
                    if (!key) return;
                    let cur = map.get(key);
                    if (!cur) {
                        cur = Object.assign({}, m, { _l: FILTER_FAR, _p: FILTER_FAR });
                        map.set(key, cur);
                    }
                    const idx = base + i;
                    if (job.kind === 'l') cur._l = Math.min(cur._l, idx);
                    else cur._p = Math.min(cur._p, idx);
                });
            });
            if (map.size === 0) throw new Error('Kolam judul kosong');
            const pool = Array.from(map.values());
            filterState.pools[src] = pool;
            if (filterState.source === src) filterState.pool = pool;
            return pool;
        })().catch(err => {
            delete filterState.poolPromises[src]; // izinkan coba lagi
            throw err;
        });
    }
    return filterState.poolPromises[src];
}

function getFilterFacets() {
    const pool = filterState.pool || [];
    const genreMap = new Map();
    const typeMap = new Map(FILTER_DEFAULT_TYPES.map(t => [normKey(t), t]));
    if (filterState.source === 'voratoon' && filterState.voratoonBrowse.genres.length) {
        filterState.voratoonBrowse.genres.forEach(name => {
            const k = normKey(name);
            if (!genreMap.has(k)) genreMap.set(k, { name, count: 0 });
        });
    }
    pool.forEach(m => {
        itemGenres(m).forEach(name => {
            const k = normKey(name);
            const e = genreMap.get(k);
            if (e) e.count++;
            else genreMap.set(k, { name, count: 1 });
        });
        if (m.type && !typeMap.has(normKey(m.type))) {
            typeMap.set(normKey(m.type), m.type);
        }
    });
    let genres = Array.from(genreMap.values())
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    if (!genres.length) genres = FILTER_DEFAULT_GENRES.map(name => ({ name, count: 0 }));
    return { genres, types: Array.from(typeMap.values()) };
}

function voratoonFilterKey() {
    const f = filterState;
    return JSON.stringify({
        q: f.titleQuery || '',
        g: f.genres[0] || '',
        t: f.type || '',
        s: f.status || '',
        m: f.minChapters || 0,
        o: f.sort || 'latest'
    });
}

async function fetchVoratoonBrowse(page, append) {
    const f = filterState;
    const vb = f.voratoonBrowse;
    const key = voratoonFilterKey();
    if (!append && vb.cache[key]) {
        const c = vb.cache[key];
        vb.key = key;
        vb.items = c.items.slice();
        vb.total = c.total;
        vb.page = c.page;
        vb.lastPage = c.lastPage;
        renderFilterResults(false);
        return;
    }
    if (!append) renderFilterStatus('loading');
    const moreBtn = document.getElementById('filterLoadMore');
    if (append && moreBtn) { moreBtn.disabled = true; moreBtn.textContent = 'Memuat halaman berikutnya...'; }

    try {
        const res = await VORATOON.browse({
            q: f.titleQuery,
            genre: f.genres[0] || '',
            format: f.type,
            status: f.status,
            minimum: f.minChapters || 0,
            sort: f.sort === 'latest' ? 'new' : f.sort,
            page: page || 1
        });
        if (f.source !== 'voratoon' || voratoonFilterKey() !== key) return;
        if (res.genres && res.genres.length && !vb.genres.length) vb.genres = res.genres;
        const incoming = res.items || [];
        if (append) {
            const seen = new Set(vb.items.map(x => x.href || x.title));
            incoming.forEach(it => {
                const k = it.href || it.title;
                if (k && !seen.has(k)) { seen.add(k); vb.items.push(it); }
            });
        } else {
            vb.items = incoming;
        }
        vb.key = key;
        vb.total = (res.meta && res.meta.total) || vb.items.length;
        vb.page = (res.meta && res.meta.page) || page || 1;
        vb.lastPage = (res.meta && res.meta.lastPage) || vb.page;
        vb.cache[key] = { items: vb.items.slice(), total: vb.total, page: vb.page, lastPage: vb.lastPage };
        renderFilterChips();
        renderFilterResults(append);
    } catch (err) {
        console.error('Voratoon browse error:', err);
        if (f.source === 'voratoon' && !append) renderFilterStatus('error');
        else showToast('Gagal memuat halaman berikutnya dari Voratoon.', true);
    } finally {
        if (moreBtn) moreBtn.disabled = false;
    }
}

function getFilteredItems() {
    const f = filterState;
    const sel = f.genres.map(normKey);
    const tq = normKey(f.titleQuery);
    const minCh = Number(f.minChapters) || 0;
    const items = (f.pool || []).filter(m => {
        if (tq && !normKey(m.title).includes(tq)) return false;
        if (sel.length) {
            const have = itemGenres(m).map(normKey);
            const ok = f.mode === 'any'
                ? sel.some(s => have.includes(s))
                : sel.every(s => have.includes(s));
            if (!ok) return false;
        }
        if (f.type && normKey(m.type) !== normKey(f.type)) return false;
        if (f.status && !normKey(m.status).includes(normKey(f.status))) return false;
        if (minCh > 0 && itemChapterNum(m) < minCh) return false;
        return true;
    });
    if (f.sort === 'rating') {
        items.sort((a, b) => (b.rating || 0) - (a.rating || 0) || a._l - b._l);
    } else if (f.sort === 'popular') {
        items.sort((a, b) => a._p - b._p || a._l - b._l);
    } else {
        items.sort((a, b) => a._l - b._l || a._p - b._p);
    }
    return items;
}

// ----- URL hash -----

function filterToHash() {
    const f = filterState;
    const p = new URLSearchParams();
    if (f.source && f.source !== 'shinigami') p.set('source', f.source);
    if (f.titleQuery) p.set('q', f.titleQuery);
    if (f.genres.length) p.set('genre', f.genres.join(','));
    if (f.type) p.set('type', f.type);
    if (f.status) p.set('status', f.status);
    if (f.minChapters > 0) p.set('minCh', String(f.minChapters));
    if (f.sort !== 'latest') p.set('sort', f.sort);
    if (f.mode !== 'all') p.set('mode', f.mode);
    const qs = p.toString();
    return '#filter' + (qs ? '?' + qs : '');
}

function syncFilterHash() {
    if (state.currentSection !== 'filterSection') return;
    try { history.replaceState(null, '', location.pathname + location.search + filterToHash()); } catch (e) { /* ignore */ }
}

function applyFilterHash(hash) {
    if (!/^#filter/.test(hash || '')) return false;
    const p = new URLSearchParams((hash.split('?')[1]) || '');
    const f = filterState;
    const src = p.get('source');
    f.source = ['shinigami', 'voratoon'].includes(src) ? src : 'shinigami';
    f.pool = f.pools[f.source] || null;
    f.titleQuery = (p.get('q') || '').slice(0, 80);
    f.genres = (p.get('genre') || '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 8);
    f.type = (p.get('type') || '').slice(0, 30);
    f.status = ['ongoing', 'completed'].includes(p.get('status')) ? p.get('status') : '';
    f.minChapters = parseInt(p.get('minCh') || '0', 10) || 0;
    f.sort = FILTER_SORTS.includes(p.get('sort')) ? p.get('sort') : 'latest';
    f.mode = p.get('mode') === 'any' ? 'any' : 'all';
    return true;
}

// ----- Render -----

function renderFilterChips() {
    const box = document.getElementById('filterChips');
    if (!box) return;
    const { genres } = getFilterFacets();
    let list = genres.slice();
    filterState.genres.forEach(n => {
        if (!list.some(g => normKey(g.name) === normKey(n))) list.push({ name: n, count: 0 });
    });
    const gq = normKey(filterState.genreQuery);
    if (gq) {
        list = list.filter(g => normKey(g.name).includes(gq));
    }
    const selected = new Set(filterState.genres.map(normKey));
    const visible = (filterState.showAllChips || gq)
        ? list
        : list.filter((g, i) => i < FILTER_VISIBLE_CHIPS || selected.has(normKey(g.name)));

    box.textContent = '';
    if (!visible.length) {
        const empty = document.createElement('span');
        empty.style.fontSize = '0.8rem';
        empty.style.color = 'var(--text-secondary)';
        empty.textContent = 'Genre tidak ditemukan.';
        box.appendChild(empty);
    }
    visible.forEach(g => {
        const on = selected.has(normKey(g.name));
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'filter-chip' + (on ? ' active' : '');
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.setAttribute('data-genre', g.name);
        b.appendChild(document.createTextNode(g.name));
        if (g.count) {
            const c = document.createElement('span');
            c.className = 'filter-chip-count';
            c.textContent = g.count;
            b.appendChild(c);
        }
        box.appendChild(b);
    });

    const more = document.getElementById('filterMore');
    if (more) {
        const hidden = list.length - visible.length;
        more.hidden = !!gq || !(filterState.showAllChips || hidden > 0);
        more.textContent = filterState.showAllChips ? 'Tampilkan lebih sedikit' : `+${hidden} lainnya`;
        more.setAttribute('aria-expanded', filterState.showAllChips ? 'true' : 'false');
    }
}

function syncFilterControls() {
    const f = filterState;
    const typeBox = document.getElementById('filterTypeButtons');
    if (typeBox) {
        const { types } = getFilterFacets();
        const opts = types.slice();
        if (f.type && !opts.some(t => normKey(t) === normKey(f.type))) opts.push(f.type);
        typeBox.textContent = '';
        const makeBtn = (label, val) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'filter-opt-btn' + (normKey(f.type) === normKey(val) ? ' active' : '');
            b.dataset.value = val;
            b.textContent = label;
            return b;
        };
        typeBox.appendChild(makeBtn('Semua', ''));
        opts.forEach(t => typeBox.appendChild(makeBtn(t, t)));
    }

    const syncGroup = (id, curVal) => {
        const grp = document.getElementById(id);
        if (!grp) return;
        grp.querySelectorAll('.filter-opt-btn').forEach(btn => {
            const active = String(btn.dataset.value || '') === String(curVal || '');
            btn.classList.toggle('active', active);
            if (id === 'filterModeButtons') btn.disabled = f.genres.length < 2;
        });
    };
    syncGroup('filterStatusButtons', f.status);
    syncGroup('filterMinChButtons', String(f.minChapters || 0));
    syncGroup('filterModeButtons', f.mode);

    const sortEl = document.getElementById('filterSort');
    if (sortEl) sortEl.value = f.sort;
    const titleInput = document.getElementById('filterTitleInput');
    if (titleInput && titleInput.value !== f.titleQuery) titleInput.value = f.titleQuery;
    const genreInput = document.getElementById('filterGenreSearch');
    if (genreInput && genreInput.value !== f.genreQuery) genreInput.value = f.genreQuery;
    syncSearchClearButton('filterTitleInput');
    syncSearchClearButton('filterGenreSearch');

    const panel = document.getElementById('filterPanel');
    const toggleBtn = document.getElementById('filterToggleBtn');
    if (panel) panel.hidden = !f.panelOpen;
    if (toggleBtn) {
        toggleBtn.classList.toggle('is-open', !!f.panelOpen);
        toggleBtn.setAttribute('aria-expanded', f.panelOpen ? 'true' : 'false');
    }

    const reset = document.getElementById('filterReset');
    if (reset) {
        reset.hidden = !(f.titleQuery || f.genreQuery || f.genres.length || f.type || f.status || f.minChapters > 0 || f.sort !== 'latest' || f.mode !== 'all');
    }
}

function createFilterRowCard(manga, index) {
    const title = safeText(manga.title, 'Unknown');
    const type = safeText(manga.type, 'Manga');
    const status = safeText(manga.status, 'Ongoing');
    const chapter = safeText(manga.chapter, '');
    const rating = manga.rating ? parseFloat(manga.rating).toFixed(1) : '0.0';
    const desc = safeText(manga.description, 'Belum ada sinopsis.');
    const ago = timeAgo(manga.updatedAt);
    const href = manga.href || '';
    const srcKey = manga.source || filterState.source || 'shinigami';
    const srcLabel = formatSourceLabel(srcKey) || 'Shinigami';
    const coverHtml = coverImgTag(manga, null, title, '', '', { portrait: true, w: 260 });

    const cardClick = srcKey === 'voratoon'
        ? `openVoratoonDetail('${encodeURIComponent(getMangaIdFromHref(href))}')`
        : `openDetail('${encodeURIComponent(href)}')`;

    return `
        <div class="filter-card-row" role="button" tabindex="0" aria-label="${escapeHtml(title)}" onclick="${cardClick}" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click();}" style="animation-delay:${index * 0.02}s">
            <div class="filter-card-cover">${coverHtml}</div>
            <div class="filter-card-body">
                <div>
                    <div class="filter-card-title">${escapeHtml(title)}</div>
                    <div class="filter-card-meta">${escapeHtml(type)} · ${escapeHtml(status)}</div>
                    <div class="filter-card-stats">
                        <span class="filter-card-rating"><i class="fas fa-star" aria-hidden="true"></i> ${rating}</span>
                        <span class="manga-source-tag">${escapeHtml(srcLabel)}</span>
                    </div>
                </div>
                <p class="filter-card-desc">${escapeHtml(desc)}</p>
                <div class="filter-card-bottom">
                    <span>${escapeHtml(chapter || type)}</span>
                    ${ago ? `<span class="filter-card-time">· ${escapeHtml(ago)}</span>` : ''}
                </div>
            </div>
        </div>`;
}

function renderFilterResults(append) {
    const grid = document.getElementById('filterGrid');
    const summary = document.getElementById('filterSummary');
    const note = document.getElementById('filterNote');
    const moreBtn = document.getElementById('filterLoadMore');
    if (!grid) return;

    const isVoratoonBrowse = filterState.source === 'voratoon' && typeof window.VORATOON !== 'undefined' && VORATOON.enabled();
    const f = filterState;
    const vb = f.voratoonBrowse;
    let items;
    if (isVoratoonBrowse) {
        const extraGenres = f.genres.slice(1).map(normKey);
        items = extraGenres.length
            ? (vb.items || []).filter(m => {
                const have = itemGenres(m).map(normKey);
                return f.mode === 'any'
                    ? f.genres.map(normKey).some(s => have.includes(s))
                    : extraGenres.every(s => have.includes(s));
            })
            : (vb.items || []);
    } else {
        items = getFilteredItems();
    }

    if (summary) {
        const parts = [];
        if (f.genres.length) parts.push(f.genres.join(f.mode === 'any' ? ' atau ' : ' + '));
        if (f.type) parts.push(f.type);
        if (f.status) parts.push(f.status === 'ongoing' ? 'Ongoing' : 'Completed');
        const totalLabel = isVoratoonBrowse ? (vb.total || items.length).toLocaleString('id-ID') : items.length.toLocaleString('id-ID');
        summary.textContent = `${totalLabel} judul ditemukan` + (parts.length ? ` untuk ${parts.join(' · ')}` : '');
    }
    if (note) {
        if (isVoratoonBrowse) {
            note.textContent = `Menampilkan ${items.length} dari ${(vb.total || items.length).toLocaleString('id-ID')} judul Voratoon (halaman ${vb.page} / ${vb.lastPage}).`;
        } else {
            const n = (f.pool || []).length;
            note.textContent = `Disaring dari ${n.toLocaleString('id-ID')} judul yang dimuat. Tidak menemukan yang dicari? Pakai kolom pencarian di atas.`;
        }
    }

    if (!items.length) {
        grid.textContent = '';
        const box = document.createElement('div');
        box.className = 'empty-state';
        box.innerHTML = '<i class="fas fa-filter-circle-xmark"></i>';
        const p = document.createElement('p');
        p.textContent = 'Tidak ada judul yang cocok dengan kombinasi filter ini.';
        box.appendChild(p);
        if (f.genres.length) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn-secondary filter-empty-btn';
            btn.textContent = `Cari "${f.genres.join(' ')}" dengan kata kunci`;
            btn.addEventListener('click', searchFromFilter);
            box.appendChild(btn);
        }
        grid.appendChild(box);
        if (moreBtn) moreBtn.hidden = true;
        return;
    }

    const isCompact = getGridCols() === '3' || getGridCols() === '4';
    grid.classList.toggle('is-compact-grid', isCompact);
    const renderItem = (m, i) => isCompact
        ? createMangaCard(m, i, false, filterState.source === 'all')
        : createFilterRowCard(m, i);

    const shown = isVoratoonBrowse ? items.length : Math.min(f.shown, items.length);
    if (append) {
        const from = grid.querySelectorAll('.filter-card-row, .manga-card').length;
        grid.insertAdjacentHTML('beforeend',
            items.slice(from, shown).map((m, i) => renderItem(m, i)).join(''));
    } else {
        grid.innerHTML = items.slice(0, shown).map((m, i) => renderItem(m, i % FILTER_PAGE_SIZE)).join('');
    }
    if (moreBtn) {
        if (isVoratoonBrowse) {
            const hasMore = vb.page < vb.lastPage;
            moreBtn.hidden = !hasMore;
            if (hasMore) {
                const rem = Math.max(0, (vb.total || 0) - items.length);
                moreBtn.textContent = `Muat lebih banyak (${rem.toLocaleString('id-ID')} lagi · Hal ${vb.page + 1}/${vb.lastPage})`;
            }
        } else {
            const left = items.length - shown;
            moreBtn.hidden = left <= 0;
            moreBtn.textContent = `Muat lebih banyak (${left} lagi)`;
        }
    }
}

function renderFilterStatus(kind) {
    const grid = document.getElementById('filterGrid');
    const summary = document.getElementById('filterSummary');
    const moreBtn = document.getElementById('filterLoadMore');
    if (moreBtn) moreBtn.hidden = true;
    if (summary) summary.textContent = '';
    if (!grid) return;
    if (kind === 'loading') {
        grid.innerHTML = '<div class="empty-state"><i class="fas fa-spinner fa-spin"></i><p>Memuat daftar judul…</p></div>';
    } else {
        grid.textContent = '';
        const box = document.createElement('div');
        box.className = 'empty-state';
        box.innerHTML = '<i class="fas fa-triangle-exclamation"></i>';
        const p = document.createElement('p');
        p.textContent = 'Gagal memuat daftar judul. Periksa koneksi lalu coba lagi.';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-secondary filter-empty-btn';
        btn.textContent = 'Coba lagi';
        btn.addEventListener('click', showFilter);
        box.appendChild(p);
        box.appendChild(btn);
        grid.appendChild(box);
    }
}

function applyFilter(opts) {
    opts = opts || {};
    if (!opts.keepShown) filterState.shown = FILTER_PAGE_SIZE;
    syncFilterHash();
    renderFilterChips();
    syncFilterControls();
    if (filterState.source === 'voratoon' && typeof window.VORATOON !== 'undefined' && VORATOON.enabled()) {
        fetchVoratoonBrowse(1, false);
        return;
    }
    renderFilterResults(false);
}

// ----- Aksi -----

const SEARCH_CLEAR_MAP = {
    searchInput: 'navSearchClear',
    filterTitleInput: 'filterTitleClear',
    filterGenreSearch: 'filterGenreClear',
};

/** Sinkronkan visibilitas tombol hapus pencarian dengan isi input. */
function syncSearchClearButton(inputId) {
    const inp = document.getElementById(inputId);
    const btn = document.getElementById(SEARCH_CLEAR_MAP[inputId]);
    if (inp && btn) btn.hidden = inp.value.length === 0;
}

/** Hubungkan input pencarian dengan tombol X di sisi kanannya. */
function bindSearchClear(inputId, onClear) {
    const inp = document.getElementById(inputId);
    const btn = document.getElementById(SEARCH_CLEAR_MAP[inputId]);
    if (!inp || !btn) return;
    syncSearchClearButton(inputId);
    inp.addEventListener('input', () => syncSearchClearButton(inputId));
    btn.addEventListener('click', () => {
        inp.value = '';
        syncSearchClearButton(inputId);
        if (typeof onClear === 'function') onClear();
        inp.focus();
    });
}

function initFilterUI() {
    if (filterState.uiReady) return;
    filterState.uiReady = true;

    const chips = document.getElementById('filterChips');
    if (chips) {
        chips.addEventListener('click', e => {
            const btn = e.target.closest('.filter-chip');
            if (!btn) return;
            const name = btn.getAttribute('data-genre');
            const idx = filterState.genres.findIndex(g => normKey(g) === normKey(name));
            if (idx >= 0) filterState.genres.splice(idx, 1);
            else filterState.genres.push(name);
            applyFilter();
            // pertahankan fokus pada chip yang sama setelah dirender ulang
            const again = Array.from(chips.querySelectorAll('.filter-chip'))
                .find(b => normKey(b.getAttribute('data-genre')) === normKey(name));
            if (again) again.focus({ preventScroll: true });
        });
    }

    const bindOptGroup = (id, key, isNum) => {
        const box = document.getElementById(id);
        if (!box) return;
        box.addEventListener('click', e => {
            const btn = e.target.closest('.filter-opt-btn');
            if (!btn || btn.disabled) return;
            const val = btn.dataset.value != null ? btn.dataset.value : '';
            filterState[key] = isNum ? (parseInt(val, 10) || 0) : val;
            applyFilter();
        });
    };
    bindOptGroup('filterTypeButtons', 'type', false);
    bindOptGroup('filterStatusButtons', 'status', false);
    bindOptGroup('filterMinChButtons', 'minChapters', true);
    bindOptGroup('filterModeButtons', 'mode', false);

    const sortSel = document.getElementById('filterSort');
    if (sortSel) sortSel.addEventListener('change', () => { filterState.sort = sortSel.value; applyFilter(); });

    const titleInp = document.getElementById('filterTitleInput');
    let tTimer;
    if (titleInp) {
        titleInp.addEventListener('input', () => {
            clearTimeout(tTimer);
            tTimer = setTimeout(() => {
                filterState.titleQuery = titleInp.value.trim();
                applyFilter();
            }, 150);
        });
    }
    bindSearchClear('filterTitleInput', () => {
        clearTimeout(tTimer);
        filterState.titleQuery = '';
        applyFilter();
    });

    const genreInp = document.getElementById('filterGenreSearch');
    if (genreInp) genreInp.addEventListener('input', () => {
        filterState.genreQuery = genreInp.value.trim();
        renderFilterChips();
    });
    bindSearchClear('filterGenreSearch', () => {
        filterState.genreQuery = '';
        renderFilterChips();
    });

    const toggleBtn = document.getElementById('filterToggleBtn');
    if (toggleBtn) toggleBtn.addEventListener('click', () => {
        filterState.panelOpen = !filterState.panelOpen;
        syncFilterControls();
    });

    const more = document.getElementById('filterMore');
    if (more) more.addEventListener('click', () => {
        filterState.showAllChips = !filterState.showAllChips;
        renderFilterChips();
    });

    const loadMore = document.getElementById('filterLoadMore');
    if (loadMore) loadMore.addEventListener('click', () => {
        if (filterState.source === 'voratoon' && typeof window.VORATOON !== 'undefined' && VORATOON.enabled()) {
            const vb = filterState.voratoonBrowse;
            if (vb.page < vb.lastPage) fetchVoratoonBrowse(vb.page + 1, true);
            return;
        }
        filterState.shown += FILTER_PAGE_SIZE;
        renderFilterResults(true);
    });

    const reset = document.getElementById('filterReset');
    if (reset) reset.addEventListener('click', resetFilter);
}

function resetFilter() {
    Object.assign(filterState, {
        titleQuery: '',
        genreQuery: '',
        genres: [],
        type: '',
        status: '',
        minChapters: 0,
        sort: 'latest',
        mode: 'all',
        shown: FILTER_PAGE_SIZE
    });
    applyFilter();
}

function updateFilterSourceTabsUI() {
    document.querySelectorAll('#filterSourceTabs .source-tab').forEach(btn => {
        btn.setAttribute('aria-selected', btn.dataset.src === filterState.source ? 'true' : 'false');
    });
}

async function setFilterSource(src) {
    if (!['shinigami', 'voratoon'].includes(src)) return;
    if (src === filterState.source && filterState.pools[src]) return;
    filterState.source = src;
    filterState.genres = [];
    filterState.type = '';
    filterState.shown = FILTER_PAGE_SIZE;
    filterState.showAllChips = false;
    filterState.pool = filterState.pools[src] || null;
    updateFilterSourceTabsUI();
    syncFilterHash();
    syncFilterControls();
    if (!filterState.pool) {
        renderFilterChips();
        renderFilterStatus('loading');
        try {
            await loadFilterPool(src);
        } catch (err) {
            console.error('Filter pool error (' + src + '):', err);
            if (filterState.source === src) renderFilterStatus('error');
            return;
        }
    }
    if (filterState.source === src) applyFilter({ keepShown: true });
}

async function showFilter(e) {
    // Dipanggil dari <a href="#" onclick="showFilter()">: cegah lompat ke atas / hash "#".
    const ev = e || window.event;
    if (ev && ev.preventDefault) ev.preventDefault();
    initFilterUI();
    showSection('filterSection');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    updateFilterSourceTabsUI();
    syncFilterHash();
    syncFilterControls();
    filterState.pool = filterState.pools[filterState.source] || null;
    if (!filterState.pool) {
        renderFilterChips();
        renderFilterStatus('loading');
        try {
            await loadFilterPool(filterState.source);
        } catch (err) {
            console.error('Filter pool error:', err);
            renderFilterStatus('error');
            return;
        }
    }
    applyFilter({ keepShown: true });
}

function searchFromFilter() {
    const keyword = filterState.genres.join(' ').trim();
    if (!keyword) return;
    document.getElementById('searchInput').value = keyword;
    syncSearchClearButton('searchInput');
    handleSearch({ preventDefault: () => {} });
}

// Genre pill / tag genre di detail komik sekarang membuka filter genre sungguhan
// (bukan lagi sekadar pencarian kata kunci).
function searchByGenre(genre) {
    const src = (document.getElementById('detailModal')?.style.display !== 'none' && state.detailProvider)
        ? state.detailProvider
        : (state.homeSource || 'shinigami');
    closeModal('detailModal');
    Object.assign(filterState, {
        source: ['shinigami', 'voratoon'].includes(src) ? src : 'shinigami',
        genres: [genre],
        type: '',
        status: '',
        shown: FILTER_PAGE_SIZE,
        showAllChips: false
    });
    showFilter();
}

// =============================================
// PWA (Install App & Service Worker)
// =============================================
const PWA_DISMISS_KEY = 'komikunow_pwa_dismiss_v1';
const PWA_DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
let deferredInstallPrompt = null;

function isStandaloneApp() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

function isIOSDevice() {
    const ua = window.navigator.userAgent || '';
    const isAppleTouch = /iPhone|iPad|iPod/i.test(ua) || (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
    return isAppleTouch && !window.MSStream;
}

function isInstallDismissedRecently() {
    try {
        const ts = parseInt(localStorage.getItem(PWA_DISMISS_KEY) || '0', 10);
        return ts > 0 && (Date.now() - ts) < PWA_DISMISS_TTL_MS;
    } catch (e) {
        return false;
    }
}

function updateInstallUI(showBanner) {
    const standalone = isStandaloneApp();
    const menuBtn = document.getElementById('installAppMenuItem');
    const banner = document.getElementById('pwaInstallBanner');
    const canOfferInstall = !standalone && (Boolean(deferredInstallPrompt) || isIOSDevice());

    if (menuBtn) menuBtn.hidden = !canOfferInstall;
    if (banner) banner.hidden = !(canOfferInstall && showBanner && !isInstallDismissedRecently());
}

function dismissInstallBanner() {
    try { localStorage.setItem(PWA_DISMISS_KEY, String(Date.now())); } catch (e) { /* ignore */ }
    const banner = document.getElementById('pwaInstallBanner');
    if (banner) banner.hidden = true;
}

async function promptInstallApp() {
    if (isStandaloneApp()) {
        showToast('KomikuNow sudah terpasang sebagai aplikasi.');
        return;
    }
    if (deferredInstallPrompt) {
        try {
            deferredInstallPrompt.prompt();
            const choice = await deferredInstallPrompt.userChoice;
            if (choice && choice.outcome === 'accepted') {
                showToast('KomikuNow berhasil dipasang ke layar utama.');
            }
        } catch (err) {
            console.warn('[PWA] Prompt error:', err);
        } finally {
            deferredInstallPrompt = null;
            updateInstallUI(false);
        }
        return;
    }
    if (isIOSDevice()) {
        const modal = document.getElementById('iosInstallModal');
        if (modal) modal.style.display = 'flex';
        return;
    }
    showToast('Buka menu browser lalu pilih "Install app" atau "Tambahkan ke layar utama".');
}

function isCapacitorNative() {
    try {
        return Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
    } catch (e) {
        return false;
    }
}

function initNativeApp() {
    if (!isCapacitorNative()) return;
    document.documentElement.classList.add('is-native-app');

    const plugins = window.Capacitor && window.Capacitor.Plugins ? window.Capacitor.Plugins : {};
    if (plugins.StatusBar) {
        plugins.StatusBar.setStyle({ style: 'DARK' }).catch(() => {});
        plugins.StatusBar.setBackgroundColor({ color: '#0B0C10' }).catch(() => {});
    }
    if (plugins.SplashScreen) {
        setTimeout(() => {
            plugins.SplashScreen.hide().catch(() => {});
        }, 250);
    }

    if (plugins.App && typeof plugins.App.addListener === 'function') {
        let lastBackTs = 0;
        plugins.App.addListener('backButton', () => {
            const popover = document.getElementById('userMenuPopover');
            if (popover && !popover.hidden && typeof closeUserMenu === 'function') {
                closeUserMenu();
                return;
            }
            const modalOrder = ['iosInstallModal', 'guideModal', 'onboardingModal', 'accountModal', 'authModal', 'readerModal', 'detailModal'];
            for (const id of modalOrder) {
                const el = document.getElementById(id);
                if (el && el.style.display === 'flex') {
                    closeModal(id);
                    return;
                }
            }
            if (state.currentSection && state.currentSection !== 'homeSection') {
                showHome();
                window.scrollTo({ top: 0, behavior: 'auto' });
                return;
            }
            const now = Date.now();
            if (now - lastBackTs < 2000) {
                plugins.App.exitApp();
            } else {
                lastBackTs = now;
                showToast('Tekan kembali sekali lagi untuk keluar');
            }
        });

        plugins.App.addListener('appUrlOpen', async (event) => {
            const rawUrl = event && event.url ? String(event.url) : '';
            if (!rawUrl.startsWith('id.komikunow.app://auth')) return;
            try {
                const parsed = new URL(rawUrl);
                const errCode = parsed.searchParams.get('error');
                const token = parsed.searchParams.get('token');
                if (errCode) {
                    const messages = {
                        google_not_configured: 'Login Google belum diaktifkan di server.',
                        missing_session: 'Sesi Google tidak terbaca. Coba login lagi.',
                    };
                    showToast(messages[errCode] || `Login Google gagal (${errCode}).`);
                    return;
                }
                if (!token) return;
                setAuthToken(token);
                await syncBetterAuthSession();
                const user = getSavedUser();
                if (user) {
                    closeModal('authModal');
                    showToast(`Selamat datang, ${user.name || user.given_name || 'Pembaca'}!`);
                } else {
                    showToast('Gagal memuat sesi Google. Coba lagi.');
                }
            } catch (err) {
                console.warn('[Auth] Gagal memproses deep-link:', err);
                showToast('Gagal memproses login Google.');
            }
        });
    }
}

function initPWA() {
    if (isCapacitorNative()) {
        // Di dalam aplikasi native APK, aset sudah dibundel lokal & tidak perlu banner install.
        updateInstallUI(false);
        return;
    }

    if ('serviceWorker' in navigator) {
        const host = window.location.hostname;
        const canRegister = window.location.protocol === 'https:' || host === 'localhost' || host === '127.0.0.1';
        if (canRegister) {
            window.addEventListener('load', () => {
                navigator.serviceWorker.register('./sw.js?v=20261228-03').catch((err) => {
                    console.warn('[PWA] Gagal daftar service worker:', err);
                });
            });
        }
    }

    window.addEventListener('beforeinstallprompt', (event) => {
        event.preventDefault();
        deferredInstallPrompt = event;
        updateInstallUI(true);
    });

    window.addEventListener('appinstalled', () => {
        deferredInstallPrompt = null;
        updateInstallUI(false);
        showToast('KomikuNow siap dibuka dari layar utama.');
    });

    // Tampilkan petunjuk install di iOS Safari jika belum standalone
    if (isIOSDevice() && !isStandaloneApp()) {
        updateInstallUI(true);
    } else {
        updateInstallUI(false);
    }
}

// =============================================
// Grid Layout Switcher (2x2 / 3x3 / 4x4)
// =============================================
const GRID_COLS_KEY = 'komikunow_grid_cols';

function getGridCols() {
    const attr = document.documentElement.getAttribute('data-grid-cols');
    if (attr === '2' || attr === '3' || attr === '4') return attr;
    try {
        const saved = localStorage.getItem(GRID_COLS_KEY);
        if (saved === '2' || saved === '3' || saved === '4') return saved;
    } catch (e) { /* ignore */ }
    return '2';
}

const GRID_COLS_ORDER = ['2', '3', '4'];

function syncGridSwitchers(cols) {
    const idx = GRID_COLS_ORDER.indexOf(cols);
    const next = GRID_COLS_ORDER[(idx + 1) % GRID_COLS_ORDER.length];
    const label = `Susunan ${cols}x${cols}. Ketuk untuk ubah ke ${next}x${next}`;
    document.querySelectorAll('[data-grid-cycle]').forEach(btn => {
        btn.setAttribute('aria-label', label);
        btn.setAttribute('title', `Grid ${cols}x${cols} (klik untuk ${next}x${next})`);
        btn.dataset.gridCurrent = cols;
    });
}

function cycleGridCols() {
    const cur = getGridCols();
    const idx = GRID_COLS_ORDER.indexOf(cur);
    const next = GRID_COLS_ORDER[(idx + 1) % GRID_COLS_ORDER.length];
    setGridCols(next);
}

function setGridCols(cols) {
    const valid = (cols === '3' || cols === '4') ? cols : '2';
    document.documentElement.setAttribute('data-grid-cols', valid);
    try { localStorage.setItem(GRID_COLS_KEY, valid); } catch (e) { /* ignore */ }
    syncGridSwitchers(valid);
    if (state.currentSection === 'filterSection' && typeof renderFilterResults === 'function') {
        renderFilterResults(false);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    syncGridSwitchers(getGridCols());
    bindSearchClear('searchInput');
    initNativeApp();
    initPWA();
    const readerPanels = document.getElementById('readerPanels');
    if (readerPanels) {
        readerPanels.addEventListener('click', (e) => {
            if (e.target.closest('button, a')) return;
            const rm = document.getElementById('readerModal');
            if (rm) rm.classList.toggle('reader-chrome-hidden');
        });
    }
    // Shortcut dari manifest / tautan langsung
    if (applyFilterHash(location.hash)) showFilter();
    else if (location.hash === '#latest') showLatest();
    else if (location.hash === '#popular') showPopular();
    else if (location.hash === '#bookmarks') showBookmarks();
});

// Hash diubah manual / tombol back-forward saat halaman sudah terbuka.
window.addEventListener('hashchange', () => {
    if (!/^#filter/.test(location.hash)) return;
    if (location.hash === filterToHash() && state.currentSection === 'filterSection') return;
    if (applyFilterHash(location.hash)) showFilter();
});

// =============================================
// Sumber Voratoon (lihat voratoon.js + worker/)
// =============================================

function updateSourceTabsUI() {
    document.querySelectorAll('#sourceTabs .source-tab').forEach(btn => {
        btn.setAttribute('aria-selected', btn.dataset.src === state.homeSource ? 'true' : 'false');
    });
}

function updatePopularSourceTabsUI() {
    document.querySelectorAll('#popularSourceTabs .source-tab, #popularFullSourceTabs .source-tab').forEach(btn => {
        btn.setAttribute('aria-selected', btn.dataset.src === state.popularSource ? 'true' : 'false');
    });
}

async function fetchPopularBySource(src) {
    if (src === 'voratoon') return VORATOON.popular();
    return fetchPopular();
}

async function setPopularSource(src, opts = {}) {
    if (!opts.force && src === state.popularSource) return;
    state.popularSource = src;
    updatePopularSourceTabsUI();

    const homeGrid = document.getElementById('popularGrid');
    const fullGrid = document.getElementById('popularFullGrid');
    const loadingHtml = `<div class="empty-state"><p>Memuat komik populer dari ${escapeHtml(src)}...</p></div>`;
    if (homeGrid) homeGrid.innerHTML = loadingHtml;
    if (fullGrid) fullGrid.innerHTML = loadingHtml;

    try {
        const items = await once('popular:' + src, () => fetchPopularBySource(src));
        if (state.popularSource !== src) return;
        if (!Array.isArray(items) || !items.length) throw new Error('kosong');
        if (homeGrid) renderMangaGrid('popularGrid', items.slice(0, 12), true);
        if (fullGrid) renderMangaGrid('popularFullGrid', items, true);
    } catch (err) {
        console.error('Popular source error (' + src + '):', err);
        delete state.fetchCache['popular:' + src];
        if (state.popularSource !== src) return;
        const label = src === 'voratoon' ? 'Voratoon' : 'Shinigami';
        const errHtml = `<div class="empty-state"><p>Gagal memuat komik populer dari ${label}. Coba sumber lain atau muat ulang.</p><button type="button" class="btn-secondary" style="margin-top:0.75rem" onclick="setPopularSource('${src}', { force: true })">Coba Lagi</button></div>`;
        if (homeGrid) homeGrid.innerHTML = errHtml;
        if (fullGrid) fullGrid.innerHTML = errHtml;
    }
}

async function setHomeSource(src) {
    if (src === state.homeSource) return;
    state.homeSource = src;
    updateSourceTabsUI();
    const grid = document.getElementById('latestGrid');
    if (src === 'shinigami') {
        if (state.homeLatest) renderMangaGrid('latestGrid', state.homeLatest);
        return;
    }
    if (src === 'all') {
        grid.innerHTML = '<div class="empty-state"><p>Memuat gabungan komik terbaru dari semua sumber...</p></div>';
        try {
            const res = await once('all:latest', () => fetchCombinedLatest(1));
            const items = ((res && res.items) || []).slice(0, 12);
            if (state.homeSource !== 'all') return;
            if (!items.length) throw new Error('kosong');
            renderMangaGrid('latestGrid', items, false, true);
        } catch (err) {
            console.error('Combined latest error:', err);
            if (state.homeSource !== 'all') return;
            grid.innerHTML = '<div class="empty-state"><p>Gagal memuat gabungan komik terbaru.</p><button type="button" class="btn-secondary" style="margin-top:0.75rem" onclick="state.homeSource=\'\';setHomeSource(\'all\')">Coba Lagi</button></div>';
        }
        return;
    }
    grid.innerHTML = '<div class="empty-state"><p>Memuat daftar komik terbaru dari Voratoon...</p></div>';
    try {
        const items = (await once('voratoon:updates', () => VORATOON.updates())).slice(0, 12);
        if (state.homeSource !== 'voratoon') return; // pengguna sudah pindah tab
        if (!items.length) throw new Error('kosong');
        renderMangaGrid('latestGrid', items);
    } catch (err) {
        console.error('Voratoon error:', err);
        if (state.homeSource !== 'voratoon') return;
        grid.innerHTML = '<div class="empty-state"><p>Gagal memuat daftar dari Voratoon.</p><button type="button" class="btn-secondary" style="margin-top:0.75rem" onclick="state.homeSource=\'\';setHomeSource(\'voratoon\')">Coba Lagi</button></div>';
    }
}

function initSourceTabGroup(wrapId, voratoonBtnId, onSelect) {
    const wrap = document.getElementById(wrapId);
    if (!wrap) return;
    const hasVoratoon = !!(window.VORATOON && VORATOON.enabled());
    if (!hasVoratoon) return;

    const btnVoratoon = document.getElementById(voratoonBtnId);
    if (btnVoratoon) btnVoratoon.hidden = !hasVoratoon;

    wrap.hidden = false;
    wrap.querySelectorAll('.source-tab').forEach(btn => {
        btn.addEventListener('click', () => onSelect(btn.dataset.src));
    });
}

function initSourceTabs() {
    initSourceTabGroup('sourceTabs', 'srcVoratoon', setHomeSource);
    initSourceTabGroup('popularSourceTabs', 'popSrcVoratoon', setPopularSource);
    initSourceTabGroup('popularFullSourceTabs', 'popFullSrcVoratoon', setPopularSource);
    initSourceTabGroup('filterSourceTabs', 'fltSrcVoratoon', setFilterSource);
}
document.addEventListener('DOMContentLoaded', initSourceTabs);

// Detail Voratoon: daftar chapter membuka reader bawaan (VORATOON.read).
async function openVoratoonDetail(encodedSlug) {
    const slug = decodeURIComponent(encodedSlug);
    showLoading(true);
    try {
        const d = await VORATOON.detail(slug);
        const title = safeText(d.title, 'Unknown');
        const genres = d.genre ? d.genre.split(',').map(g => g.trim()).filter(Boolean) : [];
        const chapters = (d.chapters || []).map(ch => ({
            title: ch.title || ('Chapter ' + ch.index),
            number: ch.index,
            href: slug + '/chapter/' + ch.index,
            date: ''
        }));

        state.currentDetail = d;
        state.currentMangaUrl = slug;
        state.detailProvider = 'voratoon';
        state.currentChapters = chapters;
        state.currentChapterIndex = chapters.length > 0 ? 0 : -1;

        const coverHtml = coverImgTag(d, null, title, 'detail-no-image', '', { portrait: true, w: 400 });
        document.getElementById('detailContent').innerHTML = `
            <div class="detail-header">
                <div class="detail-cover">${coverHtml}</div>
                <div class="detail-info">
                    <h2>${escapeHtml(title)}</h2>
                    <button type="button" class="btn-bookmark" id="detailBookmarkBtn" onclick="toggleBookmark()">
                        <i class="fas fa-bookmark" aria-hidden="true"></i> Bookmark
                    </button>
                    <div class="detail-badges">
                        <span class="detail-badge primary">${escapeHtml(d.type)}</span>
                        <span class="detail-badge">${escapeHtml(d.status)}</span>
                        ${d.rating ? `<span class="detail-badge warning"><i class="fas fa-star" aria-hidden="true"></i> ${parseFloat(d.rating).toFixed(1)}</span>` : ''}
                        ${d.author ? `<span class="detail-badge"><i class="fas fa-pen-nib" aria-hidden="true"></i> ${escapeHtml(d.author)}</span>` : ''}
                    </div>
                    ${genres.length ? `<div class="detail-genres">${genres.map(g => `<button type="button" class="genre-tag" onclick="searchByGenre(decodeURIComponent('${encodeURIComponent(g)}'))">${escapeHtml(g)}</button>`).join('')}</div>` : ''}
                    <div class="detail-description">${escapeHtml(safeText(d.description, 'Tidak ada deskripsi.'))}</div>
                </div>
            </div>
            <div class="chapter-section">
                <h3><i class="fas fa-list"></i> Daftar Chapter (${chapters.length})</h3>
                <div class="chapter-list">
                    ${chapters.map((ch, idx) => `
                        <div class="chapter-item" role="button" tabindex="0" onclick="openReader('${encodeURIComponent(ch.href)}', ${idx})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click();}">
                            <div class="chapter-info"><span class="chapter-number">#${escapeHtml(String(ch.number))}</span><span class="chapter-title">${escapeHtml(ch.title)}</span></div>
                            <span class="chapter-date"><i class="fas fa-book-open" aria-hidden="true"></i></span>
                        </div>`).join('') || '<div class="empty-state"><p>Belum ada chapter.</p></div>'}
                </div>
            </div>`;
        updateBookmarkButton();
        showModal('detailModal');
    } catch (err) {
        console.error('Voratoon detail error:', err);
        showToast('Gagal memuat detail dari Voratoon.', true);
    } finally {
        showLoading(false);
    }
}

// =============================================
// Detail Modal
// =============================================

async function openDetail(encodedHref, provider) {
    const href = decodeURIComponent(encodedHref);
    const mangaId = getMangaIdFromHref(href);
    if (!mangaId) {
        showToast('ID manga tidak valid.', true);
        return;
    }

    const activeProvider = provider || state.currentProvider;
    state.detailProvider = activeProvider;

    showLoading(true);
    try {
        const detail = await fetchDetail(mangaId, activeProvider);
        if (!detail || Object.keys(detail).length === 0) {
            showToast('Detail komik tidak ditemukan.', true);
            return;
        }

        state.currentDetail = detail;
        state.currentMangaUrl = mangaId;
        state.currentChapters = detail.chapter || [];
        state.currentChapterIndex = state.currentChapters.length > 0 ? 0 : -1;

        renderDetailModal(detail);
        showModal('detailModal');
    } catch (err) {
        console.error('Detail load error:', err);
        showToast('Gagal memuat detail komik.', true);
    } finally {
        showLoading(false);
    }
}

function renderDetailModal(detail) {
    const container = document.getElementById('detailContent');
    const title = safeText(detail.title, 'Unknown');
    const type = safeText(detail.type, '');
    const status = safeText(detail.status, '');
    const rating = detail.rating ? parseFloat(detail.rating).toFixed(1) : null;
    const author = safeText(detail.author, '');
    const released = safeText(detail.released, '');
    const description = safeText(detail.description, 'Tidak ada deskripsi.');
    const chapters = Array.isArray(detail.chapter) ? detail.chapter : [];

    const genres = Array.isArray(detail.genre) && detail.genre.length > 0
        ? detail.genre.map(g => typeof g === 'string' ? g : (g.title || '')).filter(Boolean)
        : [];

    const statusClass = getStatusClass(status);
    const statusBadge = statusClass
        ? `<span class="detail-badge ${statusClass}">${escapeHtml(status)}</span>`
        : status ? `<span class="detail-badge">${escapeHtml(status)}</span>` : '';

    const badges = `
        ${type ? `<span class="detail-badge primary">${escapeHtml(type)}</span>` : ''}
        ${statusBadge}
        ${rating ? `<span class="detail-badge warning"><i class="fas fa-star" aria-hidden="true"></i> ${rating}</span>` : ''}
        ${author ? `<span class="detail-badge"><i class="fas fa-pen-nib" aria-hidden="true"></i> ${escapeHtml(author)}</span>` : ''}
        ${released ? `<span class="detail-badge"><i class="fas fa-calendar" aria-hidden="true"></i> ${escapeHtml(released)}</span>` : ''}
    `;

    const genreTags = genres.length > 0 ? `
        <div class="detail-genres">
            ${genres.map(g => `<button class="genre-tag" onclick="searchByGenre(decodeURIComponent('${encodeURIComponent(g)}'))">${escapeHtml(g)}</button>`).join('')}
        </div>` : '';

    const chapterList = chapters.length > 0 ? `
        <div class="chapter-section">
            <h3><i class="fas fa-list"></i> Daftar Chapter (${chapters.length})</h3>
            <div class="chapter-list">
                ${chapters.map((ch, idx) => `
                    <div class="chapter-item" role="button" tabindex="0" onclick="openReader('${encodeURIComponent(getMangaIdFromHref(ch.href))}', ${idx})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click();}">
                        <div class="chapter-info">
                            <span class="chapter-number">${ch.number != null ? `#${escapeHtml(String(ch.number))}` : `Ch. ${idx + 1}`}</span>
                            <span class="chapter-title">${escapeHtml(safeText(ch.title, ''))}</span>
                        </div>
                        <span class="chapter-date">${escapeHtml(formatDate(ch.date))}</span>
                    </div>`).join('')}
            </div>
        </div>` : `<div class="empty-state"><p>Belum ada chapter.</p></div>`;

    let coverHtml = coverImgTag(state.currentDetail || null, detail, title, 'detail-no-image');
    coverHtml = coverHtml.replace('data-idx="0"', 'data-idx="0" data-noimg-cls="no-image detail-no-image"');

    container.innerHTML = `
        <div class="detail-header">
            <div class="detail-cover">${coverHtml}</div>
            <div class="detail-info">
                <h2>${escapeHtml(title)}</h2>
                <button class="btn-bookmark" id="detailBookmarkBtn" onclick="toggleBookmark()">
                    <i class="fas fa-bookmark"></i> Bookmark
                </button>
                <div class="detail-badges">${badges}</div>
                ${genreTags}
                <div class="detail-description">${escapeHtml(description)}</div>
            </div>
        </div>
        ${chapterList}
    `;

    updateBookmarkButton();
}

// =============================================
// Reader
// =============================================

async function openReader(chapterId, chapterIndex) {
    if (chapterIndex >= 0) state.currentChapterIndex = chapterIndex;
    if (!chapterId) {
        showToast('ID chapter tidak valid.', true);
        return;
    }
    try { chapterId = decodeURIComponent(chapterId); } catch (e) { /* biarkan apa adanya */ }

    state.isReaderOpen = true;
    showModal('readerModal');
    showLoading(true);

    try {
        const chapter = await fetchChapter(chapterId, state.detailProvider || state.currentProvider);
        renderReaderChapter(chapter);
        updateReaderNavButtons();
        updateReaderProgress();

        // Auto-save bookmark & history
        const mangaId = state.currentMangaUrl;
        if (mangaId) {
            if (isBookmarked(mangaId)) updateBookmarkProgress(mangaId, state.currentChapterIndex, chapter);
            else recordReadingHistory(mangaId, state.currentChapterIndex, chapter);
        }
    } catch (err) {
        console.error('Reader error:', err);
        showToast('Gagal memuat chapter.', true);
    } finally {
        showLoading(false);
    }
}

function renderReaderChapter(chapter) {
    const title = safeText(chapter.title, 'Chapter');
    const panels = Array.isArray(chapter.panel) ? chapter.panel : [];

    document.getElementById('readerTitle').textContent = title;
    
    const label = document.getElementById('readerChapterLabel');
    if (label) {
        label.textContent = state.currentChapters[state.currentChapterIndex]?.number != null
            ? `Ch. ${state.currentChapters[state.currentChapterIndex].number}`
            : `Ch. ${state.currentChapterIndex + 1}`;
    }

    const panelContainer = document.getElementById('readerPanels');

    if (panels.length === 0) {
        panelContainer.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-image"></i>
                <p>Gambar tidak tersedia untuk chapter ini.</p>
                <p style="font-size:0.78rem; margin-top:0.4rem; color:var(--text-secondary);">
                    Coba provider lain atau refresh halaman.
                </p>
            </div>`;
        return;
    }

    const vProxy = (window.KOMIKUNOW_CONFIG && window.KOMIKUNOW_CONFIG.VORATOON_PROXY) || '';
    panelContainer.innerHTML = panels.map((url, i) => {
        const needsCors = Boolean(vProxy && url.indexOf(vProxy) === 0);
        const corsAttr = needsCors ? ' crossorigin="anonymous"' : '';
        return `<img src="${url}" alt="Page ${i + 1}" loading="lazy" decoding="async" referrerpolicy="no-referrer"${corsAttr} onerror="this.style.display='none'">`;
    }).join('');

    const reader = document.querySelector('.reader-content');
    if (reader) reader.scrollTo({ top: 0 });

    resetReaderProgress();
}

function updateReaderNavButtons() {
    const buttons = document.querySelectorAll('.reader-footer .btn-secondary');
    const exitBtn = document.getElementById('readerBtnExit');
    const nextBtn = document.getElementById('readerBtnNext');

    // Chapters diurutkan descending (index 0 = chapter tertinggi).
    // Tombol "Sebelumnya" (index++) berarti menuju chapter nomor lebih rendah.
    if (buttons[0]) buttons[0].disabled = state.currentChapterIndex >= state.currentChapters.length - 1;
    if (buttons[1]) buttons[1].disabled = state.currentChapterIndex <= 0;

    // Tombol "Keluar Baca" muncul saat berada di chapter terakhir (index 0 = chapter tertinggi)
    if (exitBtn && nextBtn) {
        const isLast = state.currentChapterIndex <= 0;
        if (isLast) {
            nextBtn.style.display = 'none';
            exitBtn.style.display = 'inline-block';
            exitBtn.disabled = false;
        } else {
            nextBtn.style.display = 'inline-block';
            exitBtn.style.display = 'none';
        }
    }
}

function resetReaderProgress() {
    const fill = document.getElementById('readerProgressFill');
    if (fill) fill.style.width = '0%';
}

function updateReaderProgress() {
    const reader = document.querySelector('.reader-content');
    const fill = document.getElementById('readerProgressFill');
    if (!reader || !fill) return;

    const max = reader.scrollHeight - reader.clientHeight;
    if (max <= 0) return;
    const percent = Math.min(100, (reader.scrollTop / max) * 100);
    fill.style.width = `${percent}%`;
}

function changeChapter(direction) {
    if (!state.currentChapters?.length) {
        showToast('Tidak ada chapter.', true);
        return;
    }

    const newIndex = state.currentChapterIndex + direction;
    if (newIndex < 0 || newIndex >= state.currentChapters.length) {
        showToast(direction > 0 ? 'Ini chapter pertama.' : 'Ini chapter terakhir.', true);
        return;
    }

    state.currentChapterIndex = newIndex;
    const chapter = state.currentChapters[newIndex];
    const activeProv = state.detailProvider || state.currentProvider;
    const chapterId = activeProv === 'voratoon' ? chapter.href : getMangaIdFromHref(chapter.href);
    if (!chapterId) {
        showToast('ID chapter tidak valid.', true);
        return;
    }

    showLoading(true);
    fetchChapter(chapterId, state.detailProvider || state.currentProvider)
        .then(ch => {
            renderReaderChapter(ch);
            updateReaderNavButtons();
            resetReaderProgress();

            const mangaId = state.currentMangaUrl;
            if (mangaId) {
                if (isBookmarked(mangaId)) updateBookmarkProgress(mangaId, state.currentChapterIndex, ch);
                else recordReadingHistory(mangaId, state.currentChapterIndex, ch);
            }
        })
        .catch(err => {
            console.error('Chapter change error:', err);
            showToast('Gagal memuat chapter.', true);
        })
        .finally(() => showLoading(false));
}

function exitReader() {
    closeModal('readerModal');
    showToast('Terima kasih telah membaca!');
}

// =============================================
// Modal
// =============================================

function showModal(modalId) {
    const el = document.getElementById(modalId);
    if (!el) return;
    if (modalId === 'readerModal') el.classList.remove('reader-chrome-hidden');
    el.style.display = 'flex';
    document.body.style.overflow = 'hidden';
}

function closeModal(modalId) {
    const el = document.getElementById(modalId);
    if (!el) return;
    el.style.display = 'none';
    if (modalId === 'readerModal') {
        state.isReaderOpen = false;
        el.classList.remove('reader-chrome-hidden');
    }
    if (!document.querySelector('.modal-overlay[style*="flex"]')) {
        document.body.style.overflow = '';
    }
}

// =============================================
// Init
// =============================================

document.addEventListener('DOMContentLoaded', () => {
    // Modal clicks
    document.querySelectorAll('.modal-overlay').forEach(overlay => {
        overlay.addEventListener('click', e => {
            if (e.target === overlay) closeModal(overlay.id);
        });
    });

    // Esc key
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
            document.querySelectorAll('.modal-overlay[style*="flex"]').forEach(o => closeModal(o.id));
        }
    });

    // Reader scroll progress
    document.querySelector('.reader-content')?.addEventListener('scroll', () => {
        updateReaderProgress();
        // Auto-hide header on scroll down
        const header = document.getElementById('readerHeader');
        const footer = document.querySelector('.reader-footer');
        const reader = document.querySelector('.reader-content');
        if (header && reader) {
            if (reader.scrollTop > 150 && reader.scrollTop > state.lastScrollY) {
                header.classList.add('hidden');
                if (footer) footer.style.transform = 'translateY(100%)';
            } else {
                header.classList.remove('hidden');
                if (footer) footer.style.transform = '';
            }
            state.lastScrollY = reader.scrollTop;
        }
    });

    // Load home
    loadHome();
    updateBookmarkBadge();
    initGoogleAuth();
});

// =============================================
// Google One-Click Login (Google Identity Services)
// =============================================

const AUTH_STORAGE_KEY = 'komikunow_user_v1';
const AVATAR_STORAGE_PREFIX = 'komikunow_avatar_v1_';
const PROFILE_STORAGE_PREFIX = 'komikunow_profile_v1_';
const ONBOARDING_GENRES = [
    'Action', 'Adventure', 'Comedy', 'Crime', 'Drama', 'Ecchi', 'Fantasy',
    'Game', 'Harem', 'Historical', 'Horror', 'Isekai', 'Josei', 'Martial Arts',
    'Mature', 'Mystery', 'Psychological', 'Romance', 'School Life', 'Sci-Fi',
    'Seinen', 'Shoujo', 'Shounen', 'Slice of Life', 'Sports', 'Supernatural',
    'Thriller', 'Wuxia'
];
let activeProfileTab = 'bookmarks';
let onboardingStep = 'profile';
let onboardingDraftTastes = [];

function getSavedUser() {
    try {
        const raw = localStorage.getItem(AUTH_STORAGE_KEY);
        return raw ? JSON.parse(raw) : null;
    } catch (e) {
        return null;
    }
}

function getUserIdKey(user) {
    return (user && (user.sub || user.email)) || '';
}

function getAvatarStorageKey(user) {
    const id = getUserIdKey(user);
    return id ? AVATAR_STORAGE_PREFIX + id : '';
}

function getProfileStorageKey(user) {
    const id = getUserIdKey(user);
    return id ? PROFILE_STORAGE_PREFIX + id : '';
}

function defaultUsernameFor(user) {
    const raw = (user && (user.email ? user.email.split('@')[0] : user.name)) || 'pembaca';
    return String(raw).toLowerCase().replace(/[^a-z0-9_]/g, '') || 'pembaca';
}

function getUserProfile(user) {
    const u = user || getSavedUser();
    if (!u) return { displayName: 'Akun Google', username: 'akun', banner: '', tastes: [], joinedAt: '', onboarded: false };
    const key = getProfileStorageKey(u);
    let saved = {};
    if (key) {
        try { saved = JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch (e) { saved = {}; }
    }
    return {
        displayName: saved.displayName || u.name || u.given_name || 'Pembaca',
        username: saved.username || defaultUsernameFor(u),
        banner: saved.banner || '',
        tastes: Array.isArray(saved.tastes) ? saved.tastes : [],
        joinedAt: saved.joinedAt || new Date().toISOString(),
        onboarded: !!saved.onboarded
    };
}

function saveUserProfile(user, patch) {
    const u = user || getSavedUser();
    const key = getProfileStorageKey(u);
    if (!u || !key) return null;
    const cur = getUserProfile(u);
    const next = Object.assign({}, cur, patch);
    try {
        localStorage.setItem(key, JSON.stringify(next));
    } catch (err) {
        console.error('Profile save error:', err);
        showToast('Gagal menyimpan profil (penyimpanan penuh).', true);
    }
    return next;
}

function applyAvatarElement(imgEl, initialEl, user) {
    const profile = getUserProfile(user);
    const letter = (profile.displayName || (user && user.name) || 'K').charAt(0).toUpperCase();
    const pic = getEffectiveAvatar(user);
    if (initialEl) initialEl.textContent = letter;
    if (!imgEl) {
        if (initialEl) initialEl.hidden = false;
        return;
    }
    if (!pic) {
        imgEl.src = '';
        imgEl.hidden = true;
        if (initialEl) initialEl.hidden = false;
        return;
    }
    imgEl.onload = function () {
        imgEl.hidden = false;
        if (initialEl) initialEl.hidden = true;
    };
    imgEl.onerror = function () {
        imgEl.hidden = true;
        if (initialEl) initialEl.hidden = false;
    };
    imgEl.src = pic;
    if (imgEl.complete && imgEl.naturalWidth > 0) {
        imgEl.hidden = false;
        if (initialEl) initialEl.hidden = true;
    } else if (imgEl.complete && imgEl.naturalWidth === 0) {
        imgEl.hidden = true;
        if (initialEl) initialEl.hidden = false;
    }
}

function getCustomAvatar(user) {
    const key = getAvatarStorageKey(user);
    if (!key) return '';
    try {
        return localStorage.getItem(key) || '';
    } catch (e) {
        return '';
    }
}

function getEffectiveAvatar(user) {
    if (!user) return '';
    return getCustomAvatar(user) || user.picture || '';
}

function decodeJwtPayload(token) {
    const parts = String(token || '').split('.');
    if (parts.length < 2) throw new Error('Token JWT tidak valid');
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const bin = atob(pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(bytes));
}

function getGoogleClientId() {
    const cfg = window.KOMIKUNOW_CONFIG || {};
    return String(cfg.GOOGLE_CLIENT_ID || '').trim();
}

function closeUserMenu() {
    const pop = document.getElementById('userMenuPopover');
    const btn = document.getElementById('userMenuBtn');
    if (pop) pop.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
}

function toggleUserMenu() {
    const pop = document.getElementById('userMenuPopover');
    const btn = document.getElementById('userMenuBtn');
    if (!pop || !btn) return;
    const willOpen = pop.hidden;
    pop.hidden = !willOpen;
    btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
}

function triggerGoogleSignInFromMenu() {
    closeUserMenu();
    openAuthModal();
}

function openGuideModal() {
    showModal('guideModal');
}

function updateAuthUI() {
    const user = getSavedUser();
    const avatar = document.getElementById('navUserAvatar');
    const navInitial = document.getElementById('navUserInitial');
    const userIcon = document.getElementById('navUserIcon');
    const guestBox = document.getElementById('userMenuGuest');
    const authedBox = document.getElementById('userMenuAuthed');
    const logoutBtn = document.getElementById('popoverLogoutBtn');
    const popAvatar = document.getElementById('popoverUserAvatar');
    const popInitial = document.getElementById('popoverUserInitial');
    const popName = document.getElementById('popoverUserName');
    const popHandle = document.getElementById('popoverUserHandle');

    if (user) {
        const profile = getUserProfile(user);
        if (userIcon) userIcon.hidden = true;
        applyAvatarElement(avatar, navInitial, user);
        applyAvatarElement(popAvatar, popInitial, user);
        if (guestBox) guestBox.hidden = true;
        if (authedBox) authedBox.hidden = false;
        if (logoutBtn) logoutBtn.hidden = false;
        if (popName) popName.textContent = profile.displayName;
        if (popHandle) popHandle.textContent = '@' + profile.username;

        const modalAvatar = document.getElementById('accountAvatarPreview');
        const modalInitial = document.getElementById('accountAvatarInitial');
        applyAvatarElement(modalAvatar, modalInitial, user);
        const resetBtn = document.getElementById('resetAvatarBtn');
        if (resetBtn) resetBtn.hidden = !getCustomAvatar(user);

        if (state.currentSection === 'profileSection') renderProfilePage();
        if (document.getElementById('onboardingModal')?.style.display === 'flex') syncOnboardingMedia();
    } else {
        if (avatar) {
            avatar.src = '';
            avatar.hidden = true;
        }
        if (navInitial) navInitial.hidden = true;
        if (userIcon) userIcon.hidden = false;
        if (guestBox) guestBox.hidden = false;
        if (authedBox) authedBox.hidden = true;
        if (logoutBtn) logoutBtn.hidden = true;
    }
}

function handleGoogleCredential(response) {
    try {
        const payload = decodeJwtPayload(response && response.credential);
        const user = {
            sub: payload.sub || '',
            name: payload.name || '',
            given_name: payload.given_name || '',
            email: payload.email || '',
            picture: payload.picture || ''
        };
        localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(user));
        const profile = getUserProfile(user);
        saveUserProfile(user, { joinedAt: profile.joinedAt });
        updateAuthUI();
        closeModal('authModal');
        showToast(`Selamat datang, ${profile.displayName}!`);
        if (!profile.onboarded) {
            openOnboarding('profile');
        }
    } catch (err) {
        console.error('Google login decode error:', err);
        showToast('Gagal memproses login Google.', true);
    }
}

const AUTH_TOKEN_KEY = 'komikunow_better_auth_token';

function getAuthApiBase() {
    const cfg = window.KOMIKUNOW_CONFIG || {};
    return String(cfg.AUTH_API_BASE || '').trim().replace(/\/+$/, '');
}

function getAuthToken() {
    try { return localStorage.getItem(AUTH_TOKEN_KEY) || ''; } catch (e) { return ''; }
}

function setAuthToken(token) {
    try {
        if (token) localStorage.setItem(AUTH_TOKEN_KEY, token);
        else localStorage.removeItem(AUTH_TOKEN_KEY);
    } catch (e) { /* ignore */ }
}

async function betterAuthFetch(path, opts = {}) {
    const base = getAuthApiBase();
    if (!base) throw new Error('Server Better Auth belum dikonfigurasi.');
    const headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
    const token = getAuthToken();
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(`${base}/api/auth${path}`, {
        method: opts.method || 'GET',
        headers,
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        credentials: 'include',
    });

    const newToken = res.headers.get('set-auth-token');
    if (newToken) setAuthToken(newToken);

    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok) {
        const msg = (data && (data.message || data.error)) || `Permintaan gagal (HTTP ${res.status}).`;
        throw new Error(msg);
    }
    if (data && data.token) setAuthToken(data.token);
    return data;
}

function normalizeBetterAuthUser(u) {
    if (!u || !u.email) return null;
    return {
        sub: 'ba_' + (u.id || u.email),
        name: u.name || u.email.split('@')[0],
        given_name: (u.name || u.email.split('@')[0]).split(' ')[0],
        email: u.email,
        picture: u.image || '',
        provider: 'better-auth',
    };
}

function switchAuthTab(tab) {
    const isSignUp = tab === 'signup';
    const tabIn = document.getElementById('authTabSignIn');
    const tabUp = document.getElementById('authTabSignUp');
    const formIn = document.getElementById('betterSignInForm');
    const formUp = document.getElementById('betterSignUpForm');
    const errIn = document.getElementById('authSignInError');
    const errUp = document.getElementById('authSignUpError');

    if (tabIn) tabIn.setAttribute('aria-selected', isSignUp ? 'false' : 'true');
    if (tabUp) tabUp.setAttribute('aria-selected', isSignUp ? 'true' : 'false');
    if (formIn) formIn.hidden = isSignUp;
    if (formUp) formUp.hidden = !isSignUp;
    if (errIn) errIn.hidden = true;
    if (errUp) errUp.hidden = true;
}

function togglePasswordVisibility(inputId, btn) {
    const input = document.getElementById(inputId);
    if (!input) return;
    const willShow = input.type === 'password';
    input.type = willShow ? 'text' : 'password';
    const icon = btn && btn.querySelector('i');
    if (icon) icon.className = willShow ? 'far fa-eye-slash' : 'far fa-eye';
    if (btn) btn.setAttribute('aria-label', willShow ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi');
}

function showAuthError(elId, msg) {
    const el = document.getElementById(elId);
    if (!el) return;
    el.textContent = msg;
    el.hidden = !msg;
}

async function handleBetterSignIn(event) {
    event.preventDefault();
    const email = (document.getElementById('authSignInEmail')?.value || '').trim();
    const password = document.getElementById('authSignInPassword')?.value || '';
    const btn = document.getElementById('authSignInSubmit');
    showAuthError('authSignInError', '');

    if (!email || !password) {
        showAuthError('authSignInError', 'Isi email dan kata sandi terlebih dahulu.');
        return;
    }

    if (btn) { btn.disabled = true; btn.textContent = 'Memproses...'; }
    try {
        const res = await betterAuthFetch('/sign-in/email', {
            method: 'POST',
            body: { email, password },
        });
        const user = normalizeBetterAuthUser(res && res.user);
        if (!user) throw new Error('Respons sesi tidak valid.');
        localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(user));
        const profile = getUserProfile(user);
        saveUserProfile(user, { joinedAt: profile.joinedAt });
        updateAuthUI();
        closeModal('authModal');
        showToast(`Selamat datang kembali, ${profile.displayName}!`);
        if (!profile.onboarded) openOnboarding('profile');
    } catch (err) {
        showAuthError('authSignInError', err.message || 'Email atau kata sandi salah.');
    } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'Masuk'; }
    }
}

async function handleBetterSignUp(event) {
    event.preventDefault();
    const name = (document.getElementById('authSignUpName')?.value || '').trim();
    const email = (document.getElementById('authSignUpEmail')?.value || '').trim();
    const password = document.getElementById('authSignUpPassword')?.value || '';
    const btn = document.getElementById('authSignUpSubmit');
    showAuthError('authSignUpError', '');

    if (!name || !email || password.length < 6) {
        showAuthError('authSignUpError', 'Lengkapi nama, email, dan kata sandi minimal 6 karakter.');
        return;
    }

    if (btn) { btn.disabled = true; btn.textContent = 'Mendaftarkan...'; }
    try {
        const res = await betterAuthFetch('/sign-up/email', {
            method: 'POST',
            body: { name, email, password },
        });
        const user = normalizeBetterAuthUser(res && res.user);
        if (!user) throw new Error('Akun dibuat, silakan masuk.');
        localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(user));
        const profile = getUserProfile(user);
        saveUserProfile(user, { joinedAt: profile.joinedAt });
        updateAuthUI();
        closeModal('authModal');
        showToast(`Akun berhasil dibuat! Selamat datang, ${profile.displayName}.`);
        openOnboarding('profile');
    } catch (err) {
        showAuthError('authSignUpError', err.message || 'Gagal membuat akun. Coba email lain.');
    } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'Buat Akun'; }
    }
}

async function syncBetterAuthSession() {
    if (!getAuthApiBase()) return;
    const saved = getSavedUser();
    if (!getAuthToken() && !(saved && saved.provider === 'better-auth')) return;
    try {
        const res = await betterAuthFetch('/get-session');
        const user = normalizeBetterAuthUser(res && res.user);
        if (user) {
            localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(user));
            updateAuthUI();
        } else if (saved && saved.provider === 'better-auth') {
            setAuthToken('');
            localStorage.removeItem(AUTH_STORAGE_KEY);
            updateAuthUI();
        }
    } catch (e) {
        // Server auth tidak sedang aktif: biarkan sesi lokal tetap terbaca.
    }
}

function startMobileGoogleLogin() {
    const authBase = getAuthApiBase();
    if (!authBase) {
        showToast('Server autentikasi belum dikonfigurasi.');
        return;
    }
    const url = `${authBase}/auth/google-start?mode=mobile`;
    const opened = window.open(url, '_system');
    if (!opened) {
        window.location.href = url;
    }
}

function openAuthModal() {
    switchAuthTab('signin');
    const authBase = getAuthApiBase();
    const isNative = isCapacitorNative();
    const clientId = getGoogleClientId();
    const setupNote = document.getElementById('authModalSetupNote');
    const gsiBox = document.getElementById('authModalGsiBtn');
    const apkBtn = document.getElementById('apkGoogleLoginBtn');
    const divider = document.getElementById('authGsiDivider');
    const gsiReady = !isNative && !!(window.google && google.accounts && google.accounts.id);

    if (setupNote) setupNote.hidden = !!authBase;
    if (apkBtn) apkBtn.hidden = !(isNative && !!authBase);
    if (divider) divider.hidden = isNative ? !authBase : !(clientId && gsiReady);
    if (gsiBox) {
        gsiBox.textContent = '';
        if (clientId && gsiReady) {
            google.accounts.id.renderButton(gsiBox, {
                theme: 'filled_black',
                size: 'large',
                text: 'signin_with',
                shape: 'rectangular',
                logo_alignment: 'left'
            });
        }
    }
    showModal('authModal');
}

function openAccountModal() {
    const user = getSavedUser();
    if (!user) {
        openAuthModal();
        return;
    }
    const avatarEl = document.getElementById('accountAvatarPreview');
    const nameEl = document.getElementById('accountUserName');
    const emailEl = document.getElementById('accountUserEmail');
    const bmEl = document.getElementById('accountBookmarkCount');
    const histEl = document.getElementById('accountHistoryCount');
    const resetBtn = document.getElementById('resetAvatarBtn');

    if (avatarEl) avatarEl.src = getEffectiveAvatar(user);
    if (nameEl) nameEl.textContent = user.name || user.given_name || 'Akun Google';
    if (emailEl) emailEl.textContent = user.email || '';
    if (bmEl) bmEl.textContent = String(getBookmarks().length);
    if (histEl) histEl.textContent = String(getReadingHistory().length);
    if (resetBtn) resetBtn.hidden = !getCustomAvatar(user);

    showModal('accountModal');
}

function handleAvatarUpload(event) {
    const file = event && event.target && event.target.files && event.target.files[0];
    if (event && event.target) event.target.value = '';
    if (!file) return;
    if (!/^image\//i.test(file.type || '')) {
        showToast('Pilih file gambar (JPG, PNG, atau WebP).', true);
        return;
    }
    const user = getSavedUser();
    const key = getAvatarStorageKey(user);
    if (!user || !key) return;

    const reader = new FileReader();
    reader.onload = function () {
        const img = new Image();
        img.onload = function () {
            const size = 256;
            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext('2d');
            const minSide = Math.min(img.width, img.height);
            const sx = (img.width - minSide) / 2;
            const sy = (img.height - minSide) / 2;
            ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

            let dataUrl = '';
            try {
                dataUrl = canvas.toDataURL('image/webp', 0.85);
            } catch (e) {
                dataUrl = canvas.toDataURL('image/jpeg', 0.85);
            }
            try {
                localStorage.setItem(key, dataUrl);
                updateAuthUI();
                showToast('Foto profil berhasil diperbarui.');
            } catch (err) {
                console.error('Avatar save error:', err);
                showToast('Gagal menyimpan foto profil (ukuran terlalu besar).', true);
            }
        };
        img.onerror = function () {
            showToast('File gambar tidak valid.', true);
        };
        img.src = reader.result;
    };
    reader.readAsDataURL(file);
}

function resetAvatarToGoogle() {
    const user = getSavedUser();
    const key = getAvatarStorageKey(user);
    if (!key) return;
    try { localStorage.removeItem(key); } catch (e) { /* ignore */ }
    updateAuthUI();
    showToast('Foto profil dikembalikan ke foto Google.');
}

function handleBannerUpload(event) {
    const file = event && event.target && event.target.files && event.target.files[0];
    if (event && event.target) event.target.value = '';
    if (!file) return;
    if (!/^image\//i.test(file.type || '')) {
        showToast('Pilih file gambar (JPG, PNG, atau WebP).', true);
        return;
    }
    const user = getSavedUser();
    if (!user) return;

    const reader = new FileReader();
    reader.onload = function () {
        const img = new Image();
        img.onload = function () {
            const w = 1200, h = 400;
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            const targetRatio = w / h;
            const imgRatio = img.width / img.height;
            let sx = 0, sy = 0, sw = img.width, sh = img.height;
            if (imgRatio > targetRatio) {
                sw = img.height * targetRatio;
                sx = (img.width - sw) / 2;
            } else {
                sh = img.width / targetRatio;
                sy = (img.height - sh) / 2;
            }
            ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);

            let dataUrl = '';
            try { dataUrl = canvas.toDataURL('image/webp', 0.85); }
            catch (e) { dataUrl = canvas.toDataURL('image/jpeg', 0.85); }

            saveUserProfile(user, { banner: dataUrl });
            updateAuthUI();
            showToast('Banner profil berhasil diperbarui.');
        };
        img.onerror = () => showToast('File banner tidak valid.', true);
        img.src = reader.result;
    };
    reader.readAsDataURL(file);
}

function editDisplayName() {
    const user = getSavedUser();
    if (!user) return;
    const profile = getUserProfile(user);
    const next = prompt('Masukkan nama tampilan baru:', profile.displayName);
    if (next === null) return;
    const clean = next.trim().slice(0, 40);
    if (!clean) {
        showToast('Nama tidak boleh kosong.', true);
        return;
    }
    saveUserProfile(user, { displayName: clean });
    updateAuthUI();
    showToast('Nama tampilan diperbarui.');
}

function editUsername() {
    const user = getSavedUser();
    if (!user) return;
    const profile = getUserProfile(user);
    const next = prompt('Masukkan username baru (huruf kecil, angka, garis bawah):', profile.username);
    if (next === null) return;
    const clean = next.trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 30);
    if (!clean) {
        showToast('Username tidak valid.', true);
        return;
    }
    saveUserProfile(user, { username: clean });
    updateAuthUI();
    showToast('Username diperbarui.');
}

function showProfileSection() {
    const user = getSavedUser();
    if (!user) {
        openAuthModal();
        return;
    }
    showSection('profileSection');
    renderProfilePage();
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderProfilePage() {
    const user = getSavedUser();
    if (!user) return;
    const profile = getUserProfile(user);
    const bookmarks = getBookmarks();
    const history = getReadingHistory();

    const bannerImg = document.getElementById('profileBannerImg');
    if (bannerImg) {
        if (profile.banner) {
            bannerImg.src = profile.banner;
            bannerImg.hidden = false;
        } else {
            bannerImg.src = '';
            bannerImg.hidden = true;
        }
    }
    applyAvatarElement(document.getElementById('profileAvatarImg'), document.getElementById('profileUserInitial'), user);

    const nameEl = document.getElementById('profileDisplayName');
    const handleEl = document.getElementById('profileUsername');
    const joinedEl = document.getElementById('profileJoinedDate');
    if (nameEl) nameEl.textContent = profile.displayName;
    if (handleEl) handleEl.textContent = '@' + profile.username;
    if (joinedEl) {
        const d = profile.joinedAt ? formatDate(profile.joinedAt) : '';
        joinedEl.textContent = d ? 'Gabung ' + d : '';
    }

    const stHist = document.getElementById('profileStatHistory');
    const stBm = document.getElementById('profileStatBookmarks');
    const stTaste = document.getElementById('profileStatTastes');
    if (stHist) stHist.textContent = String(history.length);
    if (stBm) stBm.textContent = String(bookmarks.length);
    if (stTaste) stTaste.textContent = String(profile.tastes.length);

    switchProfileTab(activeProfileTab);
}

function switchProfileTab(tab) {
    activeProfileTab = ['bookmarks', 'history', 'tastes'].includes(tab) ? tab : 'bookmarks';
    document.querySelectorAll('.profile-tab').forEach(btn => {
        btn.setAttribute('aria-selected', btn.dataset.tab === activeProfileTab ? 'true' : 'false');
    });

    const box = document.getElementById('profileTabContent');
    if (!box) return;

    if (activeProfileTab === 'tastes') {
        const profile = getUserProfile();
        if (!profile.tastes.length) {
            box.innerHTML = `<div class="empty-state"><i class="fas fa-sliders" aria-hidden="true"></i><p>Belum ada selera genre yang dipilih.</p><button type="button" class="btn-secondary" style="margin-top:0.75rem" onclick="openOnboarding('taste')">Pilih Selera Genre</button></div>`;
            return;
        }
        box.innerHTML = `<div class="genre-pills" style="margin-top:0.5rem">${profile.tastes.map(g =>
            `<button type="button" class="genre-pill" onclick="searchByGenre('${escapeHtml(g).replace(/'/g, "\\'")}')">${escapeHtml(g)}</button>`
        ).join('')}</div>`;
        return;
    }

    if (activeProfileTab === 'history') {
        const list = getReadingHistory();
        if (!list.length) {
            box.innerHTML = `<div class="empty-state"><i class="fas fa-clock-rotate-left" aria-hidden="true"></i><p>Belum ada riwayat baca.</p></div>`;
            return;
        }
        box.innerHTML = `<div class="manga-grid">${list.map((h, i) => {
            const title = safeText(h.title, 'Komik');
            const chTitle = safeText(h.chapterTitle, 'Chapter');
            const prov = h.provider || 'shinigami';
            const srcLabel = formatSourceLabel(prov) || 'Shinigami';
            const href = prov === 'voratoon' ? '/series/' + encodeURIComponent(h.mangaId || '') : '/manga/' + encodeURIComponent(h.mangaId || '');
            const clickHandler = prov === 'voratoon'
                ? `openVoratoonDetail('${encodeURIComponent(h.mangaId || '')}')`
                : `openDetail('${encodeURIComponent(href)}', '${escapeHtml(prov)}')`;
            return `<div class="manga-card" role="button" tabindex="0" onclick="${clickHandler}" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click();}" style="animation-delay:${i * 0.03}s">
                <div class="manga-cover">
                    <span class="source-badge source-${escapeHtml(prov)}">${escapeHtml(srcLabel)}</span>
                    ${h.thumbnail ? `<img src="${escapeHtml(h.thumbnail)}" alt="${escapeHtml(title)}" loading="lazy" referrerpolicy="no-referrer">` : `<div class="no-image"><i class="fas fa-book-open" aria-hidden="true"></i></div>`}
                </div>
                <div class="manga-info">
                    <div class="manga-title">${escapeHtml(title)}</div>
                    <div class="manga-meta"><span class="manga-meta-left"><span class="manga-source-tag">${escapeHtml(srcLabel)}</span></span><span>${escapeHtml(chTitle)}</span></div>
                </div>
            </div>`;
        }).join('')}</div>`;
        return;
    }

    const bookmarks = getBookmarks();
    if (!bookmarks.length) {
        box.innerHTML = `<div class="empty-state"><i class="fas fa-bookmark" aria-hidden="true"></i><p>Belum ada komik yang di-bookmark.</p></div>`;
        return;
    }
    box.innerHTML = `<div class="manga-grid">${bookmarks.map((b, i) => {
        const arg = encodeURIComponent(b.mangaId || '');
        const clickHandler = b.provider === 'voratoon'
            ? `openVoratoonDetail('${arg}')`
            : `openDetail('/manga/${arg}')`;
        return `
        <div class="manga-card" role="button" tabindex="0" onclick="${clickHandler}" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click();}" style="animation-delay:${i * 0.03}s">
            <div class="manga-cover">
                <span class="type-badge">${escapeHtml(b.type || 'Manga')}</span>
                ${b.thumbnail ? `<img src="${escapeHtml(b.thumbnail)}" alt="${escapeHtml(b.title)}" loading="lazy" referrerpolicy="no-referrer">` : `<div class="no-image"><i class="fas fa-book-open" aria-hidden="true"></i></div>`}
            </div>
            <div class="manga-info">
                <div class="manga-title">${escapeHtml(b.title)}</div>
                <div class="manga-meta"><span class="manga-status ${getStatusClass(b.status)}">${escapeHtml(b.status || 'Ongoing')}</span><span>${escapeHtml(b.lastChapterTitle || 'Belum dibaca')}</span></div>
            </div>
        </div>`;
    }).join('')}</div>`;
}

// =============================================
// Onboarding 3 Langkah (Shinigami-style)
// =============================================

function syncOnboardingMedia() {
    const user = getSavedUser();
    if (!user) return;
    const profile = getUserProfile(user);
    applyAvatarElement(document.getElementById('onbAvatarImg'), document.getElementById('onbAvatarInitial'), user);
    applyAvatarElement(document.getElementById('onbDoneAvatarImg'), document.getElementById('onbDoneInitial'), user);

    const bImg = document.getElementById('onbBannerImg');
    if (bImg) {
        if (profile.banner) {
            bImg.src = profile.banner;
            bImg.hidden = false;
        } else {
            bImg.src = '';
            bImg.hidden = true;
        }
    }
}

function renderOnboardingTastes() {
    const grid = document.getElementById('onbTasteGrid');
    const status = document.getElementById('onbTasteStatus');
    if (grid) {
        grid.innerHTML = ONBOARDING_GENRES.map(g => {
            const active = onboardingDraftTastes.includes(g);
            return `<button type="button" class="onboarding-taste-chip${active ? ' is-selected' : ''}" aria-pressed="${active ? 'true' : 'false'}" onclick="toggleTasteGenre('${g.replace(/'/g, "\\'")}')">${escapeHtml(g)}</button>`;
        }).join('');
    }
    if (status) {
        status.textContent = onboardingDraftTastes.length >= 3
            ? `${onboardingDraftTastes.length} genre dipilih. Sudah siap lanjut.`
            : `Pilih minimal 3 genre biar beranda sesuai selera kamu. (${onboardingDraftTastes.length}/3 dipilih)`;
    }
}

function toggleTasteGenre(genre) {
    const idx = onboardingDraftTastes.indexOf(genre);
    if (idx >= 0) onboardingDraftTastes.splice(idx, 1);
    else onboardingDraftTastes.push(genre);
    renderOnboardingTastes();
}

function showOnboardingStep(step) {
    onboardingStep = ['profile', 'taste', 'done'].includes(step) ? step : 'profile';
    const order = ['profile', 'taste', 'done'];
    const curIdx = order.indexOf(onboardingStep);

    document.querySelectorAll('#onboardingSteps .onboarding-step').forEach(el => {
        const sIdx = order.indexOf(el.dataset.step);
        el.classList.toggle('is-active', sIdx === curIdx);
        el.classList.toggle('is-done', sIdx < curIdx);
    });

    document.getElementById('onbStepProfile').hidden = onboardingStep !== 'profile';
    document.getElementById('onbStepTaste').hidden = onboardingStep !== 'taste';
    document.getElementById('onbStepDone').hidden = onboardingStep !== 'done';

    const user = getSavedUser();
    const profile = getUserProfile(user);
    const histCount = getReadingHistory().length;
    const bmCount = getBookmarks().length;

    if (onboardingStep === 'profile') {
        const input = document.getElementById('onbUsernameInput');
        if (input) input.value = profile.username;
        document.getElementById('onbStatHistory').textContent = String(histCount);
        document.getElementById('onbStatBookmarks').textContent = String(bmCount);
        document.getElementById('onbStatTastes').textContent = String(onboardingDraftTastes.length);
        syncOnboardingMedia();
    } else if (onboardingStep === 'taste') {
        renderOnboardingTastes();
    } else if (onboardingStep === 'done') {
        syncOnboardingMedia();
        document.getElementById('onbDoneHeading').textContent = `Kamu udah siap, ${profile.displayName}.`;
        document.getElementById('onbDoneName').textContent = profile.displayName;
        document.getElementById('onbDoneHandle').textContent = '@' + profile.username;
        document.getElementById('onbDoneHistory').textContent = String(histCount);
        document.getElementById('onbDoneBookmarks').textContent = String(bmCount);
        document.getElementById('onbDoneTasteCount').textContent = String(onboardingDraftTastes.length);
        const tags = document.getElementById('onbDoneTasteTags');
        if (tags) {
            tags.innerHTML = onboardingDraftTastes.length
                ? onboardingDraftTastes.map(g => `<span class="genre-tag">${escapeHtml(g)}</span>`).join('')
                : '<span class="genre-tag">Semua genre</span>';
        }
    }
}

function openOnboarding(step = 'profile') {
    const user = getSavedUser();
    if (!user) {
        openAuthModal();
        return;
    }
    const profile = getUserProfile(user);
    onboardingDraftTastes = profile.tastes.slice();
    showOnboardingStep(step);
    showModal('onboardingModal');
}

function saveOnboardingProfile() {
    const user = getSavedUser();
    if (!user) return;
    const input = document.getElementById('onbUsernameInput');
    const clean = String(input ? input.value : '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 30);
    if (!clean) {
        showToast('Isi username minimal 1 huruf/angka.', true);
        if (input) input.focus();
        return;
    }
    saveUserProfile(user, { username: clean });
    updateAuthUI();
    showOnboardingStep('taste');
}

function saveOnboardingTaste() {
    const user = getSavedUser();
    if (!user) return;
    saveUserProfile(user, { tastes: onboardingDraftTastes.slice() });
    updateAuthUI();
    showOnboardingStep('done');
}

function finishOnboarding() {
    const user = getSavedUser();
    if (user) {
        saveUserProfile(user, { tastes: onboardingDraftTastes.slice(), onboarded: true });
    }
    closeModal('onboardingModal');
    updateAuthUI();
    showProfileSection();
    showToast('Profil Anda siap digunakan!');
}

function logoutGoogle() {
    const saved = getSavedUser();
    if (saved && saved.provider === 'better-auth' && getAuthApiBase()) {
        betterAuthFetch('/sign-out', { method: 'POST' }).catch(() => {});
    }
    setAuthToken('');
    try {
        if (window.google && google.accounts && google.accounts.id) {
            google.accounts.id.disableAutoSelect();
        }
    } catch (e) { /* ignore */ }
    try { localStorage.removeItem(AUTH_STORAGE_KEY); } catch (e) { /* ignore */ }
    updateAuthUI();
    if (state.currentSection === 'profileSection') showHome();
    showToast('Anda telah keluar dari akun.');
}

function initGoogleAuth(attempt = 0) {
    updateAuthUI();
    if (attempt === 0) syncBetterAuthSession();
    if (isCapacitorNative()) return;
    const clientId = getGoogleClientId();
    if (!clientId) return;

    if (!(window.google && google.accounts && google.accounts.id)) {
        if (attempt < 20) setTimeout(() => initGoogleAuth(attempt + 1), 250);
        return;
    }

    google.accounts.id.initialize({
        client_id: clientId,
        callback: handleGoogleCredential,
        auto_select: true,
        cancel_on_tap_outside: true
    });

    updateAuthUI();
    if (!getSavedUser()) {
        try { google.accounts.id.prompt(); } catch (e) { /* ignore */ }
    }
}

document.addEventListener('click', e => {
    const wrap = document.getElementById('navAuthItem');
    const pop = document.getElementById('userMenuPopover');
    if (pop && !pop.hidden && wrap && !wrap.contains(e.target)) {
        closeUserMenu();
    }
});

document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeUserMenu();
});