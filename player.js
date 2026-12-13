// HuV iPad-Web-App – Player: rendert Seiten aus einem SiteKiosk-Online-Export (content.original.json)
// Web-Fassung des Players der HuV-Kiosk-App (Electron). Läuft in Safari auf dem iPad, als Home-Bildschirm-App.
'use strict';

window.HUV_WEBAPP = true;   // die Zähler-Seiten (zaehler-*.html) melden sich damit als Quelle "iPad"
const stage = document.getElementById('stage');
let P = null;            // { content, project, config, displayNameMap, whitelist }
let pages = {};          // name -> page element (JSON)
let startPage = null, screensaverPage = null, currentPage = null;
let W = 1920, H = 1080;
let lastActivity = Date.now();
let popup = null;
const timers = new Set(); // Timer der aktuellen Seite (werden beim Seitenwechsel gelöscht)

// Einstellungen (entsprechen der config.json der Kiosk-App)
const CONFIG = {
  screensaverAfterSeconds: null,   // null = aus dem SiteKiosk-Export, sonst 90
  resetToStartAfterSeconds: null,  // null = aus dem Export, sonst 300
  popupTimeoutSeconds: 90,         // Webseiten/PDF-Popups schließen nach so viel Leerlauf
  useWhitelist: true               // URL-Freigabeliste aus dem Export anwenden
};
// Diese Seiten lassen sich nicht einbetten (X-Frame-Options / frame-ancestors) und öffnen deshalb
// im Safari-Fenster der App (oben links "Fertig" führt zurück). http-Seiten ebenso.
const NO_FRAME_HOSTS = ['maps.app.goo.gl', 'www.google.com', 'google.com', 'metallbauer.io', 'speisekarte.menu',
  'www.dasoertliche.de', 'mobil.dasoertliche.de', 'www.fresha.com'];

// ------------------------------------------------------------ Hilfsfunktionen
const px = (v) => v === undefined || v === null || v === '' ? null : (typeof v === 'number' ? v + 'px' : String(v));
function fileUrl(src) {
  if (!src) return null;
  if (typeof src === 'object') return src.fileName ? 'content/' + encodeURIComponent(src.fileName) : null;
  if (src.startsWith('content://')) {
    let rest = src.slice(10), hash = '';
    const i = rest.search(/[#?]/); if (i >= 0) { hash = rest.slice(i); rest = rest.slice(0, i); }
    const name = decodeURIComponent(rest);
    return 'content/' + encodeURIComponent(P.displayNameMap[name] || name) + hash;
  }
  return src;
}
function pageTimeout(fn, ms) { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; }
function pageInterval(fn, ms) { const t = setInterval(fn, ms); timers.add(t); return t; }
function clearPageTimers() { timers.forEach(t => { clearTimeout(t); clearInterval(t); }); timers.clear(); }
function toast(msg, ms = 3000) {
  const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}
function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function escapeHtml(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function isAllowedUrl(url) {
  if (!CONFIG.useWhitelist) return true;
  let u; try { u = new URL(url, location.href); } catch (_) { return false; }
  if (u.origin === location.origin || ['about:', 'data:', 'blob:'].includes(u.protocol)) return true;
  const scheme = u.protocol.replace(':', '');
  return P.whitelist.some(r => r.scheme === scheme && r.re.test(u.host) && r.path.test(u.pathname || '/'));
}
function canFrame(url) {
  try { const u = new URL(url, location.href); return u.origin === location.origin || (u.protocol === 'https:' && !NO_FRAME_HOSTS.includes(u.host)); }
  catch (_) { return false; }
}

// Größe/Position aus Bedingungen ("size"-Fallback) übernehmen
function effective(e) {
  const c = e.conditionals && e.conditionals.size;
  if (Array.isArray(c)) {
    const fb = c.find(x => x.isFallback) || c[0];
    if (fb && fb.properties) {
      const r = { ...e };
      for (const k of ['left', 'top', 'width', 'height', 'stretchWidth', 'stretchHeight', 'rotation'])
        if (r[k] === undefined && fb.properties[k] !== undefined) r[k] = fb.properties[k];
      return r;
    }
  }
  return e;
}

function applyBox(div, e) {
  const s = div.style;
  if (e.stretchWidth) { s.left = '0'; s.width = '100%'; } else { s.left = px(e.left) || '0'; if (px(e.width)) s.width = px(e.width); }
  if (e.stretchHeight) { s.top = '0'; s.height = '100%'; } else { s.top = px(e.top) || '0'; if (px(e.height)) s.height = px(e.height); }
  if (e.rotation && e.rotation !== '0') s.transform = `rotate(${parseFloat(e.rotation)}deg)`;
  if (e.backgroundColor) s.backgroundColor = e.backgroundColor;
  const bg = fileUrl(e.backgroundImage);
  if (bg) { s.backgroundImage = `url("${bg}")`; s.backgroundSize = e.backgroundSize || 'cover';
    s.backgroundRepeat = e.backgroundRepeat || 'no-repeat'; s.backgroundPosition = 'center'; }
  for (const k of ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft']) if (e[k]) s[k] = px(e[k]);
  for (const k of ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius']) if (e[k]) s[k] = px(e[k]);
  const hasBorder = e.borderActive !== false && ['Top', 'Right', 'Bottom', 'Left'].some(d => e['border' + d + 'Width'] && parseFloat(e['border' + d + 'Width']) > 0);
  if (hasBorder && (e.borderActive || e.borderColor)) {
    for (const d of ['Top', 'Right', 'Bottom', 'Left']) {
      s['border' + d + 'Width'] = px(e['border' + d + 'Width']) || '0';
      s['border' + d + 'Style'] = 'solid';
      s['border' + d + 'Color'] = e.borderColor || 'rgba(0,0,0,1)';
    }
  }
  if (e.shadowActive) s.boxShadow = `${px(e.shadowOffsetX) || 0} ${px(e.shadowOffsetY) || 0} ${px(e.shadowBlurRadius) || 0} ${px(e.shadowSpreadRadius) || 0} ${e.shadowColor || 'rgba(0,0,0,.35)'}`;
  if (e.opacity !== undefined) s.opacity = e.opacity;
}
function applyTextStyles(div, ts) {
  if (!ts) return;
  for (const k of ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'textDecoration', 'textAlign', 'lineHeight', 'color']) {
    if (ts[k] !== undefined && ts[k] !== '') div.style[k] = k === 'fontFamily' ? `"${ts[k]}", -apple-system, "Helvetica Neue", sans-serif` : ts[k];
  }
}

// ------------------------------------------------------------ Klick-Aktionen
function bindActions(div, e) {
  const actions = (Array.isArray(e.actions) ? e.actions : []).filter(a => a && a.enabled !== false);
  const link = e.linkActive && e.additionalLink;
  if (!actions.length && !(link && link.type)) return;
  div.classList.add('clickable');
  if (e.animations && e.animations.interaction && e.animations.interaction.active) div.classList.add('pressable');
  div.addEventListener('click', (ev) => {
    ev.stopPropagation();
    for (const a of actions) runAction(a);
    if (link) openPopup(link, e.title);
  });
}
function runAction(a) {
  switch (a.actionType) {
    case 'navigate': if (pages[a.targetName]) showPage(a.targetName); else toast('Seite nicht gefunden'); break;
    default: console.warn('Aktion nicht unterstützt:', a.actionType, a);
  }
}

// ------------------------------------------------------------ Element-Renderer
function render(e, parent) {
  e = effective(e);
  const fn = RENDER[e.type];
  if (!fn) { console.warn('Elementtyp nicht unterstützt:', e.type); return null; }
  const div = document.createElement('div');
  div.className = 'el el-' + e.type.replace('content-', '');
  div.dataset.name = e.name;
  applyBox(div, e);
  fn(div, e);
  bindActions(div, e);
  parent.appendChild(div);
  return div;
}

const RENDER = {
  'content-container'(div, e) {
    if (e.scroll) { div.style.overflow = 'auto'; div.style.webkitOverflowScrolling = 'touch'; }
    for (const c of e.elements || []) render(c, div);
  },
  'content-image'(div, e) {
    if (e.size === 'cover') div.classList.add('cover');
    const url = fileUrl(e.src);
    if (url) { const img = document.createElement('img'); img.src = url; img.decoding = 'async'; img.alt = ''; div.appendChild(img); }
  },
  'content-text'(div, e) {
    div.classList.add('el-text');
    applyTextStyles(div, e.textStyles);
    div.innerHTML = e.text || '';
  },
  'content-newsitem'(div, e, data) {
    div.classList.add('el-news');
    applyTextStyles(div, e.textStyles);
    const body = document.createElement('div'); body.className = 'news-body';
    const align = { top: 'flex-start', center: 'center', bottom: 'flex-end' }[e.textBlockAlign] || 'center';
    body.style.justifyContent = align;
    const header = data ? data.header : e.headerText;
    if ((e.headerActive || data) && header) {
      const h = document.createElement('div'); applyTextStyles(h, e.headerTextStyles);
      if (data) { h.textContent = header; h.style.fontWeight = '700'; } else h.innerHTML = header;
      body.appendChild(h);
    }
    const text = data ? data.text : e.text;
    if (e.textActive !== false && text) {
      const t = document.createElement('div');
      if (e.textMargin) t.style.margin = e.textMargin;
      if (data) t.textContent = text; else t.innerHTML = text;
      body.appendChild(t);
    }
    const imgUrl = e.showImage && fileUrl(e.image);
    if (imgUrl) {
      const img = document.createElement('img'); img.className = 'news-img'; img.src = imgUrl; img.alt = '';
      if (e.imageWidth) img.style.width = px(e.imageWidth);
      if (e.imageHeight) img.style.height = px(e.imageHeight);
      if (e.imageMargin) img.style.margin = e.imageMargin;
      div.style.alignItems = e.alignImageContainer || 'center';
      if (e.imageSide === 'right') { div.appendChild(body); div.appendChild(img); }
      else if (e.imageSide === 'top') { div.style.flexDirection = 'column'; div.appendChild(img); div.appendChild(body); }
      else { div.appendChild(img); div.appendChild(body); }
    } else div.appendChild(body);
  },
  'content-clock'(div, e) {
    const inner = document.createElement('span'); applyTextStyles(inner, e.dateTextStyles); div.appendChild(inner);
    const tick = () => { inner.textContent = formatDate(new Date(), e.dateFormat || 'LTS', e.dateLocale || 'de'); };
    tick(); pageInterval(tick, 1000);
  },
  'content-weather'(div, e) { renderWeather(div, e); },
  'content-webpage'(div, e) {
    const url = fileUrl(e.src);
    if (!url) return;
    div.appendChild(makeFrame(url));
  },
  'content-video'(div, e) { div.appendChild(makeVideo(fileUrl(e.src), true)); },
  'content-sequence'(div, e) { renderSequence(div, e); },
  'content-presenter'() { /* leerer Platzhalter im Export */ }
};

function makeVideo(url, loop) {
  // iPad: automatisches Abspielen nur stumm – Ton über die Lautsprecher-Taste in der Videoleiste
  const v = document.createElement('video');
  v.muted = true; v.setAttribute('muted', ''); v.autoplay = true; v.loop = !!loop; v.controls = true;
  v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', '');
  v.preload = 'auto'; v.disablePictureInPicture = true;
  v.setAttribute('controlsList', 'nodownload noplaybackrate nofullscreen');
  v.src = url;
  v.play().catch(() => {});
  return v;
}

function makeFrame(url) {
  const f = document.createElement('iframe');
  f.setAttribute('allow', 'autoplay; fullscreen; geolocation \'none\'');
  f.setAttribute('referrerpolicy', 'no-referrer-when-downgrade');
  f.src = url;
  // Berührungen in eigenen Seiten (content/*.html) zählen als Aktivität
  f.addEventListener('load', () => watchFrame(f));
  return f;
}
function watchFrame(f) {
  try {
    const d = f.contentDocument; if (!d) return;
    ['pointerdown', 'touchstart', 'keydown', 'wheel', 'scroll'].forEach(ev => d.addEventListener(ev, markActivity, { capture: true, passive: true }));
    d.querySelectorAll('iframe').forEach(inner => { inner.addEventListener('load', () => watchFrame(inner)); watchFrame(inner); });
  } catch (_) { /* fremde Seite: nicht erreichbar */ }
}

// ------------------------------------------------------------ Sequenzen (Diashow / RSS)
async function renderSequence(div, e) {
  let items = (e.elements || []).map(c => ({ el: c, dur: c.sequenceDuration || e.sequenceItemDuration || 10000 }));
  const bind = typeof e['@elements'] === 'string' && e['@elements'].match(/^content:rssFeed_(.+?)::/);
  if (bind && e.elements && e.elements[0]) {
    const feed = await loadFeed(bind[1]);
    const tpl = e.elements[0];
    items = feed.slice(0, e.maxChildren || 20).map(it => ({ el: tpl, data: it, dur: tpl.sequenceDuration || e.sequenceItemDuration || 10000 }));
    if (!items.length) { div.innerHTML = '<div class="seq-rss"><div>Keine Meldungen verfügbar.</div></div>'; return; }
  }
  const nodes = items.map(it => {
    const wrap = document.createElement('div'); wrap.className = 'seq-item';
    if (it.data) {
      const c = { ...it.el };
      const d = document.createElement('div'); d.className = 'el el-newsitem'; applyBox(d, c);
      RENDER['content-newsitem'](d, c, it.data); wrap.appendChild(d);
    } else {
      render({ ...it.el, left: 0, top: 0, stretchWidth: true, stretchHeight: true }, wrap);
    }
    div.appendChild(wrap); return wrap;
  });
  let i = 0;
  const show = () => {
    nodes.forEach((n, k) => n.classList.toggle('active', k === i));
    if (nodes.length > 1) pageTimeout(() => { i = (i + 1) % nodes.length; show(); }, items[i].dur);
  };
  show();
}

// RSS im Browser: Blogger-Feeds über JSONP (kein CORS nötig), andere Feeds direkt versuchen.
// Letzter erfolgreicher Stand wird gespeichert und offline angezeigt.
const feedCache = {};
async function loadFeed(name) {
  const ds = (P.content.settings.dataSources || []).find(d => d.name === name);
  if (!ds) return [];
  const uri = ds.source.uri;
  if (feedCache[uri] && Date.now() - feedCache[uri].t < 10 * 60e3) return feedCache[uri].items;
  let items = null;
  try {
    const u = new URL(uri);
    if (/\.blogspot\.com$|blogger\.com$/.test(u.host)) items = await bloggerJsonp(u);
    else {
      const r = await fetch(uri); const xml = await r.text();
      items = parseRss(xml);
    }
  } catch (_) { items = null; }
  const key = 'huv_feed_' + uri;
  if (items && items.length) { try { localStorage.setItem(key, JSON.stringify(items)); } catch (_) {} }
  else { try { items = JSON.parse(localStorage.getItem(key) || '[]'); } catch (_) { items = []; } }
  feedCache[uri] = { t: Date.now(), items };
  return items;
}
const stripHtml = (h) => { const t = document.createElement('div'); t.innerHTML = h || ''; return (t.textContent || '').replace(/\s+/g, ' ').trim(); };
function parseRss(xml) {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  return [...doc.querySelectorAll('item, entry')].map(it => ({
    header: stripHtml((it.querySelector('title') || {}).textContent),
    text: stripHtml(((it.querySelector('description, summary, content') || {}).textContent || '')).slice(0, 400)
  }));
}
function bloggerJsonp(u) {
  return new Promise((resolve, reject) => {
    const cb = 'huvFeed' + Math.random().toString(36).slice(2);
    const s = document.createElement('script');
    const done = (v, err) => { delete window[cb]; s.remove(); clearTimeout(t); err ? reject(err) : resolve(v); };
    const t = setTimeout(() => done(null, new Error('timeout')), 10000);
    window[cb] = (data) => done(((data.feed && data.feed.entry) || []).map(en => ({
      header: stripHtml(en.title && en.title.$t),
      text: stripHtml((en.content || en.summary || {}).$t).slice(0, 400)
    })));
    s.onerror = () => done(null, new Error('load'));
    s.src = `${u.origin}/feeds/posts/default?alt=json-in-script&max-results=25&callback=${cb}`;
    document.head.appendChild(s);
  });
}

// ------------------------------------------------------------ Wetter (Open-Meteo, ohne API-Schlüssel)
const WMO = { 0: ['☀️', 'Klar'], 1: ['🌤️', 'Überwiegend klar'], 2: ['⛅', 'Teilweise bewölkt'], 3: ['☁️', 'Bewölkt'],
  45: ['🌫️', 'Nebel'], 48: ['🌫️', 'Nebel'], 51: ['🌦️', 'Nieselregen'], 53: ['🌦️', 'Nieselregen'], 55: ['🌧️', 'Nieselregen'],
  61: ['🌧️', 'Leichter Regen'], 63: ['🌧️', 'Regen'], 65: ['🌧️', 'Starker Regen'], 66: ['🌧️', 'Gefrierender Regen'], 67: ['🌧️', 'Gefrierender Regen'],
  71: ['🌨️', 'Leichter Schnee'], 73: ['🌨️', 'Schnee'], 75: ['❄️', 'Starker Schnee'], 77: ['🌨️', 'Schneegriesel'],
  80: ['🌦️', 'Regenschauer'], 81: ['🌧️', 'Regenschauer'], 82: ['⛈️', 'Starke Schauer'], 85: ['🌨️', 'Schneeschauer'], 86: ['🌨️', 'Schneeschauer'],
  95: ['⛈️', 'Gewitter'], 96: ['⛈️', 'Gewitter'], 99: ['⛈️', 'Gewitter'] };
let weatherCache = null;
async function renderWeather(div, e) {
  div.style.color = e.color || '#000';
  if (e.fontWeight) div.style.fontWeight = e.fontWeight;
  const { latitude, longitude } = e.coords || { latitude: 51.55, longitude: 8.56 };
  const update = async () => {
    try {
      if (!weatherCache || Date.now() - weatherCache.t > 15 * 60e3) {
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=Europe%2FBerlin&forecast_days=4`;
        const r = await fetch(url); weatherCache = { t: Date.now(), d: await r.json() };
      }
      const d = weatherCache.d, [ic, txt] = WMO[d.current.weather_code] || ['🌡️', ''];
      const days = d.daily.time.slice(1, 4).map((t, k) => {
        const wd = new Date(t).toLocaleDateString('de-DE', { weekday: 'short' });
        return `<div>${wd}<br>${(WMO[d.daily.weather_code[k + 1]] || ['🌡️'])[0]}<br>${Math.round(d.daily.temperature_2m_max[k + 1])}° / ${Math.round(d.daily.temperature_2m_min[k + 1])}°</div>`;
      }).join('');
      div.innerHTML = `<div class="w-head"><div class="w-icon">${ic}</div><div><div class="w-name">${escapeHtml(e.forcedName || '')}</div>
        <div class="w-temp">${Math.round(d.current.temperature_2m)}°C</div><div class="w-desc">${txt}</div></div></div><div class="w-days">${days}</div>`;
    } catch (_) {
      div.innerHTML = `<div class="w-name">${escapeHtml(e.forcedName || '')}</div><div class="w-desc">Wetterdaten nicht verfügbar</div>`;
    }
  };
  update(); pageInterval(update, 15 * 60e3);
}

// ------------------------------------------------------------ Datumsformat (moment.js-Teilmenge)
function formatDate(d, fmt, locale) {
  const L = locale === 'de' ? 'de-DE' : locale;
  const pad = (n) => String(n).padStart(2, '0');
  const macro = {
    LTS: () => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`,
    LT: () => `${pad(d.getHours())}:${pad(d.getMinutes())}`,
    LLLL: () => d.toLocaleDateString(L, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + ' ' + macro.LT(),
    LLL: () => d.toLocaleDateString(L, { day: 'numeric', month: 'long', year: 'numeric' }) + ' ' + macro.LT(),
    LL: () => d.toLocaleDateString(L, { day: 'numeric', month: 'long', year: 'numeric' }),
    L: () => `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`,
    dddd: () => d.toLocaleDateString(L, { weekday: 'long' }), ddd: () => d.toLocaleDateString(L, { weekday: 'short' }),
    MMMM: () => d.toLocaleDateString(L, { month: 'long' }), MMM: () => d.toLocaleDateString(L, { month: 'short' }),
    YYYY: () => String(d.getFullYear()), YY: () => String(d.getFullYear()).slice(2),
    MM: () => pad(d.getMonth() + 1), DD: () => pad(d.getDate()), D: () => String(d.getDate()),
    HH: () => pad(d.getHours()), H: () => String(d.getHours()), mm: () => pad(d.getMinutes()), ss: () => pad(d.getSeconds())
  };
  return fmt.replace(/\[([^\]]*)\]|LTS|LLLL|LLL|LL|LT|L|dddd|ddd|MMMM|MMM|YYYY|YY|MM|DD|D|HH|H|mm|ss/g,
    (m, lit) => lit !== undefined ? lit : macro[m]());
}

// ------------------------------------------------------------ Seiten
function stopMedia(root) {
  root.querySelectorAll('video').forEach(v => { v.pause(); v.removeAttribute('src'); v.load(); });
  root.querySelectorAll('iframe').forEach(f => { f.src = 'about:blank'; });
}
function showPage(name) {
  const pg = pages[name]; if (!pg) return;
  closePopup();
  clearPageTimers();
  stopMedia(stage);
  stage.innerHTML = '';
  const e = effective(pg);
  const div = document.createElement('div');
  div.className = 'page fade-in' + (e.scroll ? ' scroll' : '');
  div.style.backgroundColor = e.backgroundColor || '#fff';
  const bg = fileUrl(e.backgroundImage);
  if (bg) { div.style.backgroundImage = `url("${bg}")`; div.style.backgroundSize = e.backgroundSize || 'cover'; }
  for (const c of e.elements || []) render(c, div);
  stage.appendChild(div);
  currentPage = name;
}

// ------------------------------------------------------------ Popups
function openPopup(link, title) {
  let url = null;
  if (link.type === 'webpage') url = link.webpage;
  else if (['pdf', 'image', 'video', 'html'].includes(link.type)) url = fileUrl(link.src) || (link.html && fileUrl(link.html));
  else if (link.type === 'template' && link.template && pages[link.template]) return showPage(link.template);
  if (!url) return;
  if (!isAllowedUrl(url)) return toast('Diese Seite ist nicht freigegeben.');
  if (!navigator.onLine && link.type === 'webpage') return toast('Keine Internetverbindung – Webseiten sind gerade nicht erreichbar.', 4000);
  if (link.type === 'webpage' && !canFrame(url)) {
    // Seite verbietet das Einbetten: im Safari-Fenster der App öffnen
    const w = window.open(url, '_blank', 'noopener');
    if (!w) location.href = url;
    return;
  }
  closePopup();
  const back = document.createElement('div'); back.className = 'popup-backdrop';
  const box = document.createElement('div'); box.className = 'popup';
  if (link.fullScreen !== false) { box.style.width = '100%'; box.style.height = '100%'; }
  else { box.style.width = px(link.width) || '1400px'; box.style.height = px(link.height) || '900px'; }
  const bar = document.createElement('div'); bar.className = 'popup-bar';
  const body = document.createElement('div'); body.className = 'popup-body';
  let content;
  if (link.type === 'image') { content = document.createElement('img'); content.src = url; content.style.cssText = 'width:100%;height:100%;object-fit:contain;background:#000'; }
  else if (link.type === 'video') { content = makeVideo(url, false); content.style.cssText = 'width:100%;height:100%;background:#000'; }
  else {
    content = makeFrame(url);
    const hint = document.createElement('div'); hint.className = 'popup-hint'; hint.textContent = 'Wird geladen …'; body.appendChild(hint);
  }
  const btn = (label, fn, cls) => { const b = document.createElement('button'); b.textContent = label; if (cls) b.className = cls; b.onclick = (ev) => { ev.stopPropagation(); fn(); }; return b; };
  if (content.tagName === 'IFRAME' && link.type === 'webpage') {
    bar.appendChild(btn('⟳', () => { content.src = url; }));
  }
  const t = document.createElement('div'); t.className = 'title'; t.textContent = title || ''; bar.appendChild(t);
  bar.appendChild(btn('✕  Schließen', closePopup, 'close'));
  body.appendChild(content); box.append(bar, body); back.appendChild(box);
  back.addEventListener('click', (ev) => { if (ev.target === back) closePopup(); });
  stage.appendChild(back);
  popup = { el: back, timeout: (link.timeout || CONFIG.popupTimeoutSeconds || 90) * 1000 };
}
function closePopup() { if (popup) { stopMedia(popup.el); popup.el.remove(); popup = null; } }

// ------------------------------------------------------------ Leerlauf / Bildschirmschoner
function markActivity() {
  lastActivity = Date.now();
  if (currentPage && currentPage === screensaverPage) showPage(startPage);
}
['pointerdown', 'touchstart', 'keydown', 'wheel'].forEach(ev => document.addEventListener(ev, markActivity, { capture: true, passive: true }));
// Tippen in eine fremde eingebettete Webseite: das Hauptfenster verliert den Fokus
window.addEventListener('blur', () => { lastActivity = Date.now(); });
// Kein Zoomen per Zwei-Finger-Geste auf der Oberfläche
['gesturestart', 'gesturechange'].forEach(ev => document.addEventListener(ev, (e) => e.preventDefault(), { passive: false }));
document.addEventListener('contextmenu', (e) => e.preventDefault());

function idleLoop() {
  // Laufende Videos zählen als Aktivität (kein Schoner mitten im Film) – außer stumm automatisch gestartete
  const playing = [...stage.querySelectorAll('video')].some(v => !v.paused && !v.ended && !v.muted);
  if (playing) lastActivity = Date.now();
  if (document.activeElement && document.activeElement.tagName === 'IFRAME' && popup) lastActivity = Math.max(lastActivity, Date.now() - 1000 * 20);
  const idle = (Date.now() - lastActivity) / 1000, cfg = P.config;
  if (popup && idle >= popup.timeout / 1000) closePopup();
  if (screensaverPage && currentPage !== screensaverPage && idle >= (cfg.screensaverAfterSeconds || 90)) showPage(screensaverPage);
  else if (!screensaverPage && currentPage !== startPage && idle >= (cfg.resetToStartAfterSeconds || 300)) showPage(startPage);
}

// ------------------------------------------------------------ Skalierung 1920x1080 -> iPad (Letterbox)
function fit() {
  const vw = window.visualViewport ? window.visualViewport.width : window.innerWidth;
  const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  const s = Math.min(vw / W, vh / H);
  stage.style.width = W + 'px'; stage.style.height = H + 'px';
  stage.style.transform = `scale(${s})`;
  document.body.classList.toggle('portrait', vh > vw);
}
window.addEventListener('resize', fit);
window.addEventListener('orientationchange', () => setTimeout(fit, 300));

// Nach dem Aufwachen des iPads / Zurückkehren in die App: Startzustand prüfen
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { fit(); lastActivity = Date.now(); checkForUpdate(); }
});

// ------------------------------------------------------------ Offline-Speicher (Service Worker)
const badge = document.getElementById('offline-badge');
let offlineState = { done: 0, total: 0, finished: false, errors: 0, quota: false };
const MB = (b) => (b / 1e6).toFixed(0) + ' MB';
let filesInfo = null;

async function setupOffline() {
  try { filesInfo = await (await fetch('content/files.json', { cache: 'no-cache' })).json(); } catch (_) {}
  if (!('serviceWorker' in navigator)) return;
  try {
    await navigator.serviceWorker.register('sw.js');
    navigator.serviceWorker.addEventListener('message', (ev) => {
      const m = ev.data || {};
      if (m.type === 'progress') {
        Object.assign(offlineState, m);
        if (m.finished) { badge.hidden = true; if (m.errors) console.warn('Offline-Speicherung: Fehler bei', m.errors, 'Dateien'); }
        else { badge.hidden = false; badge.textContent = `Offline-Speicherung ${Math.floor(100 * m.done / Math.max(1, m.total))} % (${MB(m.done)} von ${MB(m.total)})`; }
      }
      if (m.type === 'quota') { offlineState.quota = true; badge.hidden = false; badge.textContent = 'Speicher voll – nicht alle Inhalte offline verfügbar'; }
      if (m.type === 'reset-done') location.reload();
    });
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    const reg = await navigator.serviceWorker.ready;
    startPrecache(reg);
  } catch (e) { console.warn('Service Worker:', e); }
}
async function startPrecache(reg) {
  try {
    if (!filesInfo) return;
    (reg.active || navigator.serviceWorker.controller).postMessage({ type: 'precache', files: filesInfo.files });
  } catch (_) {}
}
// Neue Inhalte? (Versionsnummer in files.json) -> App neu laden, wenn gerade niemand sie benutzt
let lastUpdateCheck = 0;
async function checkForUpdate() {
  if (!filesInfo || !navigator.onLine || Date.now() - lastUpdateCheck < 10 * 60e3) return;
  lastUpdateCheck = Date.now();
  try {
    const f = await (await fetch('content/files.json', { cache: 'no-cache' })).json();
    if (f.version !== filesInfo.version) {
      const waitIdle = setInterval(() => {
        if (currentPage === screensaverPage || Date.now() - lastActivity > 120e3) { clearInterval(waitIdle); location.reload(); }
      }, 5000);
    }
  } catch (_) {}
}

// ------------------------------------------------------------ Verwaltung: 5x in die linke obere Ecke tippen
(() => {
  let taps = [];
  document.getElementById('admin-corner').addEventListener('pointerdown', (ev) => {
    ev.stopPropagation();
    const now = Date.now(); taps = taps.filter(t => now - t < 3000); taps.push(now);
    if (taps.length >= 5) { taps = []; showAdmin(); }
  });
})();
async function showAdmin() {
  if (document.querySelector('.admin-dialog')) return;
  let est = null; try { est = navigator.storage && await navigator.storage.estimate(); } catch (_) {}
  const standalone = window.navigator.standalone || matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
  const off = offlineState.total ? (offlineState.finished ? (offlineState.errors ? `unvollständig (${offlineState.errors} Fehler)` : 'vollständig') : `${Math.floor(100 * offlineState.done / offlineState.total)} %`) : 'unbekannt';
  const rows = [
    ['Inhaltsversion', filesInfo ? filesInfo.version : '–'],
    ['Gestartet als App vom Home-Bildschirm', standalone ? 'ja' : 'nein (Safari)'],
    ['Offline gespeichert', off + (offlineState.quota ? ' – Speicher voll' : '')],
    ['Belegter Speicher', est ? `${MB(est.usage || 0)} von ca. ${MB(est.quota || 0)}` : '–'],
    ['Internet', navigator.onLine ? 'verbunden' : 'offline'],
    ['Leerlauf bis Bildschirmschoner', `${P.config.screensaverAfterSeconds || 90} s`]
  ];
  const d = document.createElement('div'); d.className = 'admin-dialog';
  d.innerHTML = `<div class="admin-box"><h2>Aushangkasten – Verwaltung</h2>
    ${rows.map(r => `<div class="row"><span>${r[0]}</span><span>${escapeHtml(r[1])}</span></div>`).join('')}
    <div class="admin-actions">
      <button class="secondary" data-a="reset">Offline-Speicher leeren</button>
      <button class="secondary" data-a="reload">Neu laden</button>
      <button data-a="close">Schließen</button></div></div>`;
  const close = () => { clearTimeout(t); d.remove(); };
  const t = setTimeout(close, 60000);
  d.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  d.querySelector('[data-a=close]').onclick = close;
  d.querySelector('[data-a=reload]').onclick = () => location.reload();
  d.querySelector('[data-a=reset]').onclick = () => {
    if (!confirm('Alle offline gespeicherten Inhalte löschen und neu herunterladen?')) return;
    const c = navigator.serviceWorker && navigator.serviceWorker.controller;
    if (c) c.postMessage({ type: 'reset' }); else location.reload();
  };
  document.body.appendChild(d);
}

// ------------------------------------------------------------ Start
async function loadProject() {
  const content = await (await fetch('content/content.original.json', { cache: 'no-cache' })).json();
  let project = {};
  try { project = await (await fetch('content/project.json', { cache: 'no-cache' })).json(); } catch (_) {}
  const displayNameMap = {};
  const collect = (o) => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) return o.forEach(collect);
    if (o.fileName && o.displayName && !(o.displayName in displayNameMap)) displayNameMap[o.displayName] = o.fileName;
    for (const k in o) if (typeof o[k] === 'object') collect(o[k]);
  };
  collect(content.files); collect(content.templates);
  const cc = Array.isArray(content.clientConfig) ? content.clientConfig[0] : content.clientConfig;
  const s = (cc && cc.settings) || {};
  const config = { ...CONFIG };
  if (config.screensaverAfterSeconds == null && s['activityTracker/activityTimeoutInSeconds']) config.screensaverAfterSeconds = s['activityTracker/activityTimeoutInSeconds'];
  if (config.resetToStartAfterSeconds == null && content.settings && content.settings.webPlayerIdleTimeout) config.resetToStartAfterSeconds = content.settings.webPlayerIdleTimeout;
  const whitelist = (s['webFilter/urlFilter/grantedUrls'] || []).map(r => ({
    scheme: r.scheme, re: new RegExp('^' + r.authority.split('*').map(escapeRe).join('[^/]*') + '$', 'i'),
    path: new RegExp('^' + r.path.split('*').map(escapeRe).join('.*') + '$', 'i')
  }));
  return { content, project, config, displayNameMap, whitelist };
}

async function init() {
  try { P = await loadProject(); }
  catch (e) {
    document.body.innerHTML = `<div class="setup"><h1>Aushangkasten Brenken</h1>
      <div>Die Inhalte konnten nicht geladen werden.<br>Bitte einmal mit Internetverbindung öffnen.</div></div>`;
    setTimeout(() => location.reload(), 30000);
    return;
  }
  const res = P.project._editor_resolutionSettings || {};
  W = res.width || 1920; H = res.height || 1080; fit();
  const main = P.content.templates.main;
  const container = (main.elements || []).find(x => x.name === 'mainPagesContainer') || main;
  const list = (container.elements || []).filter(x => x.isPage);
  list.forEach(p => { pages[p.name] = p; });
  const isIdlePage = (p) => p.displayConditions && p.displayConditions.userIdleOrActiveActive && p.displayConditions.userIdleOrActive === 'idle';
  screensaverPage = (list.find(p => isIdlePage(p) && p.published !== false) || list.find(isIdlePage) || {}).name || null;
  startPage = (list.find(p => !isIdlePage(p) && p.published !== false) || list[0]).name;
  showPage(startPage);
  setInterval(idleLoop, 1000);
  setInterval(checkForUpdate, 15 * 60e3);
  setupOffline();
}
init();
