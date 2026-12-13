// HuV iPad-Web-App – Service Worker: Offline-Betrieb
// * App-Dateien und content.original.json: erst Netzwerk (damit Änderungen ankommen), sonst aus dem Speicher
// * Bilder, Videos, HTML-Seiten im Ordner content/: aus dem Speicher, sonst Netzwerk
// * Auf Wunsch der Seite (Nachricht "precache") werden alle Inhalte nacheinander offline gespeichert
'use strict';
const SHELL = 'huv-shell-v1';
const CONTENT = 'huv-content';
const SHELL_FILES = ['./', 'index.html', 'player.js', 'player.css', 'manifest.webmanifest',
  'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'content/content.original.json', 'content/project.json', 'content/files.json'];
const DYNAMIC = /\/content\/(content\.original|project|files)\.json$/;

self.addEventListener('install', (ev) => {
  ev.waitUntil(caches.open(SHELL).then(c => c.addAll(SHELL_FILES.map(u => new Request(u, { cache: 'reload' })))).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener('activate', (ev) => {
  ev.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== SHELL && k !== CONTENT) await caches.delete(k);
    await self.clients.claim();
  })());
});

const scopePath = new URL(self.registration.scope).pathname;
const isShell = (url) => url.origin === location.origin && !url.pathname.startsWith(scopePath + 'content/') || DYNAMIC.test(url.pathname);

self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;            // fremde Seiten (Wetter, Google, Webseiten) normal laden
  if (isShell(url)) ev.respondWith(networkFirst(req));
  else ev.respondWith(cacheFirst(req));
});

async function networkFirst(req) {
  const cache = await caches.open(SHELL);
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 6000);
    const res = await fetch(req, { cache: 'no-cache', signal: ctl.signal }); clearTimeout(t);
    if (res.ok) cache.put(stripUrl(req.url), res.clone());
    return res;
  } catch (_) {
    const hit = await cache.match(stripUrl(req.url), { ignoreSearch: true }) || await cache.match('index.html');
    return hit || new Response('offline', { status: 503 });
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(CONTENT);
  const key = stripUrl(req.url);
  const hit = await cache.match(key);
  const range = req.headers.get('range');
  if (hit) return range ? rangeResponse(range, hit) : hit;
  if (range) return fetch(req);                           // Video noch nicht gespeichert: direkt streamen
  try {
    const res = await fetch(req);
    if (res.ok && res.status === 200 && res.type === 'basic') cache.put(key, res.clone()).catch(() => {});
    return res;
  } catch (_) { return new Response('offline', { status: 503 }); }
}

// Safari spielt Videos nur mit Teil-Antworten (HTTP 206) ab – aus dem Speicher nachbilden
async function rangeResponse(range, res) {
  const blob = await res.blob();
  const m = /bytes=(\d*)-(\d*)/.exec(range) || [];
  let start, end;
  if (m[1] === '' && m[2]) { start = Math.max(0, blob.size - Number(m[2])); end = blob.size - 1; }
  else { start = Number(m[1] || 0); end = m[2] ? Math.min(Number(m[2]), blob.size - 1) : blob.size - 1; }
  if (start >= blob.size) return new Response('', { status: 416, headers: { 'Content-Range': `bytes */${blob.size}` } });
  return new Response(blob.slice(start, end + 1), { status: 206, statusText: 'Partial Content', headers: {
    'Content-Type': res.headers.get('Content-Type') || 'video/mp4', 'Content-Range': `bytes ${start}-${end}/${blob.size}`,
    'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes' } });
}

function stripUrl(u) { const x = new URL(u); x.hash = ''; x.search = ''; return x.toString(); }

// ---------------------------------------------------------------- Alle Inhalte offline speichern
let running = null;
self.addEventListener('message', (ev) => {
  if (!ev.data) return;
  if (ev.data.type === 'precache') { if (!running) running = precache(ev.data.files || []).finally(() => { running = null; }); }
  if (ev.data.type === 'reset') ev.waitUntil((async () => { await caches.delete(CONTENT); await caches.delete(SHELL); broadcast({ type: 'reset-done' }); })());
});

async function broadcast(msg) { for (const c of await self.clients.matchAll({ includeUncontrolled: true })) c.postMessage(msg); }

async function precache(files) {
  const cache = await caches.open(CONTENT);
  const base = new URL('content/', self.registration.scope);
  const wanted = new Map(files.map(f => [new URL(encodeURIComponent(f.n), base).toString(), f.s]));
  // nicht mehr benutzte Dateien entfernen
  for (const req of await cache.keys()) if (!wanted.has(stripUrl(req.url))) await cache.delete(req);
  const total = [...wanted.values()].reduce((a, b) => a + b, 0);
  let done = 0, errors = 0, n = 0;
  for (const [url, size] of wanted) {
    n++;
    const hit = await cache.match(url);
    const len = hit && Number(hit.headers.get('Content-Length'));
    if (hit && (!len || len === size)) { done += size; continue; }
    broadcast({ type: 'progress', done, total, n, count: wanted.size });
    try {
      const res = await fetch(url, { cache: 'reload' });
      if (!res.ok) throw new Error(res.status);
      await cache.put(url, res);
      done += size;
    } catch (e) { errors++; if (e && e.name === 'QuotaExceededError') { broadcast({ type: 'quota' }); break; } }
  }
  broadcast({ type: 'progress', done, total, n: wanted.size, count: wanted.size, finished: true, errors });
}
