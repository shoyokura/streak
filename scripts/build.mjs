// Build: copy public/ → dist/, give JS/CSS content-hashed names so they can be
// cached forever, and write cache headers. No bundler, no dependencies.
import { createHash } from 'node:crypto';
import { cpSync, readFileSync, writeFileSync, rmSync, renameSync, readdirSync } from 'node:fs';

const DIST = 'dist';
rmSync(DIST, { recursive: true, force: true });
cpSync('public', DIST, { recursive: true });

const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 10);
const map = {};
const read = (p) => readFileSync(`${DIST}${p}`, 'utf8');
const replaceAll = (s) => Object.entries(map).reduce((acc, [a, b]) => acc.split(a).join(b), s);

// Leaf modules first, then the files that reference them.
for (const name of ['music.js', 'admin.js', 'app.css', 'app.js']) {
  const from = `/assets/${name}`;
  const src = replaceAll(read(from));
  const [base, ext] = name.split('.');
  const to = `/assets/${base}.${hash(src)}.${ext}`;
  writeFileSync(`${DIST}${from}`, src);
  renameSync(`${DIST}${from}`, `${DIST}${to}`);
  map[from] = to;
}

const fonts = readdirSync(`${DIST}/fonts`).map((f) => `/fonts/${f}`);
const precache = [...Object.values(map), ...fonts, '/manifest.webmanifest', '/icons/icon-192.png'];
const version = hash(JSON.stringify(map) + fonts.join());

writeFileSync(`${DIST}/index.html`, replaceAll(read('/index.html')).replace('__VERSION__', version));
writeFileSync(`${DIST}/sw.js`, read('/sw.js')
  .replace('__VERSION__', version)
  .replace('__PRECACHE__', JSON.stringify(precache)));

writeFileSync(`${DIST}/_headers`, `/assets/*
  Cache-Control: public, max-age=31536000, immutable
/fonts/*
  Cache-Control: public, max-age=31536000, immutable
/wallpapers/*
  Cache-Control: public, max-age=31536000, immutable
/music/*
  Cache-Control: public, max-age=31536000, immutable
/icons/*
  Cache-Control: public, max-age=604800
/sw.js
  Cache-Control: no-cache
/manifest.webmanifest
  Cache-Control: public, max-age=86400
`);
console.log('built', map);
