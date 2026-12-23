'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const WWW = path.resolve(__dirname, 'www');

const FILES = [
  'index.html',
  'style.css',
  'app.js',
  'config.js',
  'shinigami.js',
  'voratoon.js',
  'doujindesu.js',
  'manifest.webmanifest',
  'sw.js',
];

fs.rmSync(WWW, { recursive: true, force: true });
fs.mkdirSync(WWW, { recursive: true });

for (const file of FILES) {
  const src = path.join(ROOT, file);
  if (!fs.existsSync(src)) {
    throw new Error(`Missing frontend file: ${src}`);
  }
  fs.copyFileSync(src, path.join(WWW, file));
}

const iconsSrc = path.join(ROOT, 'icons');
if (fs.existsSync(iconsSrc)) {
  fs.cpSync(iconsSrc, path.join(WWW, 'icons'), { recursive: true });
}

// Hapus registrasi preload lintas-origin tidak dibutuhkan atau biarkan?
// Preload API tetap bagus untuk kecepatan awal di WebView.
console.log(`Synced ${FILES.length} files + icons/ to ${WWW}`);
