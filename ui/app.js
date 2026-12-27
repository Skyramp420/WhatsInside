'use strict';
/* WhatsInside UI. Plain JS, no framework, no build step. */

const T = window.__TAURI__;
const invoke = T ? T.core.invoke : (cmd, args) => window.WIMock.invoke(cmd, args);
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sk = (n, d = 0) => n.toLocaleString(LOCALE, { maximumFractionDigits: d, minimumFractionDigits: d });

function bytes(b) {
  if (!b) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return `${sk(b, i === 0 || b >= 100 ? 0 : 1)} ${u[i]}`;
}
const rate = (bps) => (bps < 1024 ? '–' : `${bytes(bps)}/s`);
const plural = (n, one, few, many) => (n === 1 ? one : n >= 2 && n <= 4 ? few : many);
function age(days) {
  if (!days) return '';
  if (days < 1) return 'dnes';
  if (days < 31) return `pred ${days} ${plural(days, 'dňom', 'dňami', 'dňami')}`;
  const m = Math.round(days / 30.4);
  if (m < 12) return `pred ${m} ${plural(m, 'mesiacom', 'mesiacmi', 'mesiacmi')}`;
  const y = Math.floor(days / 365);
  return `pred ${y} ${plural(y, 'rokom', 'rokmi', 'rokmi')}`;
}
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

const ICON = {
  dir: '<svg viewBox="0 0 16 16"><path d="M1.8 4.2c0-.7.5-1.2 1.2-1.2h3l1.4 1.6H13c.7 0 1.2.5 1.2 1.2v6c0 .7-.5 1.2-1.2 1.2H3c-.7 0-1.2-.5-1.2-1.2z"/></svg>',
  file: '<svg viewBox="0 0 16 16"><path d="M4 1.8h5l3 3v8.4c0 .6-.4 1-1 1H4c-.6 0-1-.4-1-1V2.8c0-.6.4-1 1-1z"/><path d="M9 1.8v3h3"/></svg>',
  small: '<svg viewBox="0 0 16 16"><rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/></svg>',
  other: '<svg viewBox="0 0 16 16"><path d="M4 8h.01M8 8h.01M12 8h.01"/></svg>',
  reveal: '<svg viewBox="0 0 16 16"><path d="M9 2.5h4.5V7M13.5 2.5L7.5 8.5"/><path d="M12 9.5v3c0 .6-.4 1-1 1H3.5c-.6 0-1-.4-1-1V5c0-.6.4-1 1-1h3"/></svg>',
  drive: '<svg viewBox="0 0 16 16"><rect x="1.8" y="3" width="12.4" height="10" rx="2"/><path d="M1.8 9.5h12.4M11.2 11.3h.01"/></svg>',
  usb: '<svg viewBox="0 0 16 16"><rect x="4.5" y="1.8" width="7" height="5" rx="1"/><path d="M3.5 6.8h9v5.4c0 1.1-.9 2-2 2h-5c-1.1 0-2-.9-2-2z"/></svg>',
  check: '<svg viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-7"/></svg>',
  game: '<svg viewBox="0 0 16 16"><path d="M5 5h6a3.5 3.5 0 0 1 3.4 4.3l-.5 2a1.8 1.8 0 0 1-3.1.8L9.5 10.6h-3l-1.3 1.5a1.8 1.8 0 0 1-3.1-.8l-.5-2A3.5 3.5 0 0 1 5 5z"/><path d="M5 7.2v2M4 8.2h2M10.8 7.6h.01M12 8.8h.01"/></svg>',
  app: '<svg viewBox="0 0 16 16"><rect x="2" y="2" width="12" height="12" rx="3"/><path d="M5.5 8h5M8 5.5v5"/></svg>',
  clock: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.3 1.5"/></svg>',
  broom: '<svg viewBox="0 0 16 16"><path d="M10.5 1.8L7.2 7.5"/><path d="M5 7.2l4.4 2.5-1.6 4.5c-2-.4-4.3-1.7-5.6-3.4z"/></svg>',
  search: '<svg viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.6"/><path d="M10.5 10.5l3.5 3.5"/></svg>',
  x: '<svg viewBox="0 0 16 16"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg>',
  arrow: '<svg viewBox="0 0 16 16"><path d="M6 3.5L10.5 8 6 12.5"/></svg>',
  star: '<svg viewBox="0 0 16 16"><path d="M8 1.8l1.8 3.9 4.2.5-3.1 2.9.8 4.2L8 11.2l-3.7 2.1.8-4.2L2 6.2l4.2-.5z"/></svg>',
  bolt: '<svg viewBox="0 0 16 16"><path d="M9 1.5L3.5 9h4l-1 5.5L12.5 7h-4z"/></svg>',
  ram: '<svg viewBox="0 0 16 16"><path d="M1.5 5h13v5h-13zM4 10v2M7 10v2M10 10v2M13 10v2"/></svg>',
  rocket: '<svg viewBox="0 0 16 16"><path d="M8 1.8v5.4"/><path d="M4.4 4.1a5.3 5.3 0 1 0 7.2 0"/></svg>',
  gpu: '<svg viewBox="0 0 16 16"><rect x="1.5" y="4" width="13" height="7.5" rx="1.5"/><circle cx="5.2" cy="7.8" r="1.9"/><circle cx="10.8" cy="7.8" r="1.9"/><path d="M3 11.5v2"/></svg>',
  warn: '<svg viewBox="0 0 16 16"><path d="M8 2.2l6.2 11H1.8z"/><path d="M8 6.5v3M8 11.5h.01"/></svg>',
  cpu: '<svg viewBox="0 0 16 16"><rect x="4" y="4" width="8" height="8" rx="1.6"/><path d="M6.5 1.5V4M9.5 1.5V4M6.5 12v2.5M9.5 12v2.5M1.5 6.5H4M1.5 9.5H4M12 6.5h2.5M12 9.5h2.5"/></svg>',
  board: '<svg viewBox="0 0 16 16"><rect x="2" y="2" width="12" height="12" rx="1.6"/><rect x="5" y="5" width="4" height="4" rx=".6"/><path d="M11 5v2M11 9v2M5 11h4"/></svg>',
  os: '<svg viewBox="0 0 16 16"><path d="M2 3.5l5-.7v4.7H2zM8 2.7l6-.9v5.7H8zM2 8.5h5v4.7l-5-.7zM8 8.5h6v5.7l-6-.9z"/></svg>',
  menu: '<svg viewBox="0 0 16 16"><rect x="2.5" y="2" width="11" height="12" rx="2"/><path d="M5 5.5h6M5 8h6M5 10.5h4"/></svg>',
  pc: '<svg viewBox="0 0 16 16"><rect x="1.5" y="2.5" width="9" height="7" rx="1.4"/><path d="M4.5 12.5h3M6 9.5v3"/><rect x="11.5" y="2.5" width="3" height="10" rx="1"/></svg>',
  taskbar: '<svg viewBox="0 0 16 16"><rect x="1.5" y="2.5" width="13" height="11" rx="2"/><path d="M1.5 10.5h13M4 12h1.5M7 12h1.5"/></svg>',
  ad: '<svg viewBox="0 0 16 16"><rect x="1.5" y="3" width="13" height="10" rx="2"/><path d="M4.2 10.3L5.7 5.7l1.5 4.6M4.7 8.9h2M9.3 5.7v4.6h1.1c1.2 0 2-.9 2-2.3s-.8-2.3-2-2.3z"/></svg>',
  lock: '<svg viewBox="0 0 16 16"><rect x="3" y="7" width="10" height="7" rx="1.8"/><path d="M5.3 7V5.2a2.7 2.7 0 0 1 5.4 0V7"/></svg>',
  bell: '<svg viewBox="0 0 16 16"><path d="M4 10.5V7.3a4 4 0 0 1 8 0v3.2l1.2 1.6H2.8zM6.6 13.8a1.5 1.5 0 0 0 2.8 0"/></svg>',
  layers: '<svg viewBox="0 0 16 16"><path d="M8 2l6 3-6 3-6-3zM2 8l6 3 6-3M2 11l6 3 6-3"/></svg>',
  eye: '<svg viewBox="0 0 16 16"><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/></svg>',
  restart: '<svg viewBox="0 0 16 16"><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3"/></svg>',
  power: '<svg viewBox="0 0 16 16"><path d="M8 1.8v5.4"/><path d="M4.4 4.1a5.3 5.3 0 1 0 7.2 0"/></svg>',
  clipboard: '<svg viewBox="0 0 16 16"><rect x="3" y="3" width="10" height="11.5" rx="1.8"/><path d="M6 3V2h4v1M5.5 7h5M5.5 9.5h5M5.5 12h3"/></svg>',
  shield: '<svg viewBox="0 0 16 16"><path d="M8 1.6l5 2v4c0 3.2-2.1 5.7-5 6.8-2.9-1.1-5-3.6-5-6.8v-4z"/></svg>',
  mouse: '<svg viewBox="0 0 16 16"><path d="M8 1.5c2.5 0 4 1.8 4 4.5v4c0 2.5-1.6 4.5-4 4.5s-4-2-4-4.5V6c0-2.7 1.5-4.5 4-4.5z M8 4v2.5"/></svg>',
  globe: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.2"/><path d="M1.8 8h12.4M8 1.8c1.8 1.7 2.7 3.8 2.7 6.2S9.8 12.5 8 14.2C6.2 12.5 5.3 10.4 5.3 8S6.2 3.5 8 1.8z"/></svg>',
  window: '<svg viewBox="0 0 16 16"><rect x="1.8" y="2.5" width="12.4" height="11" rx="1.8"/><path d="M1.8 5.5h12.4M4 4h.01M5.8 4h.01"/></svg>',
  trash: '<svg viewBox="0 0 16 16"><path d="M2.5 4.5h11M6 4.5V3h4v1.5M4 4.5l.7 9a1 1 0 0 0 1 .9h4.6a1 1 0 0 0 1-.9l.7-9"/></svg>',
  sparkle: '<svg viewBox="0 0 16 16"><path d="M8 1.5Q8.6 7.4 14.5 8 8.6 8.6 8 14.5 7.4 8.6 1.5 8 7.4 7.4 8 1.5z"/></svg>',
  win: '<svg viewBox="0 0 16 16"><path d="M2 2.5h5.3v5.3H2zM8.7 2.5H14v5.3H8.7zM2 8.2h5.3v5.3H2zM8.7 8.2H14v5.3H8.7z"/></svg>',
  monitor: '<svg viewBox="0 0 16 16"><rect x="1.5" y="2.5" width="13" height="8.5" rx="1.5"/><path d="M6 14h4M8 11v3"/></svg>',
  video: '<svg viewBox="0 0 16 16"><rect x="1.5" y="3.5" width="9.5" height="9" rx="1.8"/><path d="M11 7l3.5-2v6L11 9"/></svg>',
  image: '<svg viewBox="0 0 16 16"><rect x="1.8" y="2.5" width="12.4" height="11" rx="1.8"/><circle cx="5.6" cy="6.2" r="1.2"/><path d="M2 12l3.8-3.5 2.6 2.3 2.4-2.1 3.4 3"/></svg>',
  audio: '<svg viewBox="0 0 16 16"><path d="M6 12.2V3.5l7-1.5v8.7"/><circle cx="4.3" cy="12.2" r="1.8"/><circle cx="11.3" cy="10.7" r="1.8"/></svg>',
  archive: '<svg viewBox="0 0 16 16"><rect x="2" y="2" width="12" height="12" rx="2"/><path d="M8 2v2M8 5v1.5M8 7.5V9"/><rect x="6.8" y="9.5" width="2.4" height="2.4" rx=".6"/></svg>',
  disc: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.2"/><circle cx="8" cy="8" r="1.6"/></svg>',
  exe: '<svg viewBox="0 0 16 16"><rect x="1.8" y="2.5" width="12.4" height="11" rx="1.8"/><path d="M1.8 5.5h12.4M4.5 8.5l2 1.5-2 1.5M8 11.5h3"/></svg>',
  gear: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.8M8 12.4v1.8M1.8 8h1.8M12.4 8h1.8M3.6 3.6l1.3 1.3M11.1 11.1l1.3 1.3M3.6 12.4l1.3-1.3M11.1 4.9l1.3-1.3"/></svg>',
  doc: '<svg viewBox="0 0 16 16"><path d="M4 1.8h5l3 3v8.4c0 .6-.4 1-1 1H4c-.6 0-1-.4-1-1V2.8c0-.6.4-1 1-1z"/><path d="M5.5 8h5M5.5 10.5h5M5.5 5.5h2"/></svg>',
  keyboard: '<svg viewBox="0 0 16 16"><rect x="1.5" y="4" width="13" height="8.5" rx="1.8"/><path d="M4 6.6h.01M6.6 6.6h.01M9.3 6.6h.01M12 6.6h.01M4 9.8h.01M12 9.8h.01M6.3 9.8h3.4"/></svg>',
  chev: '<svg viewBox="0 0 16 16"><path d="M4 6l4 4 4-4"/></svg>',
  user: '<svg viewBox="0 0 16 16"><circle cx="8" cy="5.5" r="2.8"/><path d="M2.8 14c.6-2.7 2.7-4.3 5.2-4.3s4.6 1.6 5.2 4.3"/></svg>',
};
const VERDICT = {
  rgb: { label: 'RGB appka', cls: 'rgb' },
  optional: { label: 'Dá sa vypnúť', cls: 'optional' },
  peripheral: { label: 'Periféria', cls: 'peripheral' },
  needed: { label: 'Potrebné', cls: 'needed' },
  system: { label: 'Windows', cls: 'system' },
  unknown: null,
};
const badge = (v) => (VERDICT[v] ? `<span class="badge ${VERDICT[v].cls}">${VERDICT[v].label}</span>` : '');
const TAG = {
  game: { cls: 'game', icon: 'game' },
  app: { cls: 'app', icon: 'app' },
  app_data: { cls: 'appdata', icon: null },
  system: { cls: 'system', icon: null },
  cache: { cls: 'cache', icon: 'broom' },
};
function tagPill(tag, withLabel = false) {
  if (!tag) return '';
  const t = TAG[tag.kind] || TAG.system;
  const text = {
    game: tag.source || 'Hra',
    app: 'Program',
    app_data: 'Dáta appky',
    system: 'Windows',
    cache: 'Dá sa uvoľniť',
  }[tag.kind];
  return `<span class="badge tag-${t.cls}">${t.icon ? ICON[t.icon] : ''}${esc(withLabel ? tag.label : text)}</span>`;
}

/* ---------------------------------------------------------- window */
if (T) {
  const w = T.window.getCurrentWindow();
  $('#wmin').onclick = () => w.minimize();
  $('#wmax').onclick = () => w.toggleMaximize();
  $('#wclose').onclick = () => w.close();
} else {
  $('.winbtns').style.visibility = 'hidden';
}
const setIdle = () => document.body.classList.toggle('idle', document.hidden || !document.hasFocus());
addEventListener('blur', setIdle);
addEventListener('focus', setIdle);
document.addEventListener('visibilitychange', () => { setIdle(); views[current]?.visible?.(!document.hidden); });

// Logo pupil follows the cursor a little.
const pupil = $('.logo .pupil');
addEventListener('mousemove', (e) => {
  const r = pupil.ownerSVGElement.getBoundingClientRect();
  const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
  const d = Math.hypot(dx, dy) || 1, k = Math.min(1.6, d / 60);
  pupil.style.transform = `translate(${(dx / d) * k}px, ${(dy / d) * k * 0.6}px)`;
}, { passive: true });

/* ---------------------------------------------------------- theme */
const themeOrder = ['auto', 'light', 'dark'];
const themeName = { auto: 'Téma: podľa systému', light: 'Téma: svetlá', dark: 'Téma: tmavá' };
let themeMode = (() => { try { return localStorage.getItem('scheme') || 'auto'; } catch { return 'auto'; } })();
function applyTheme() {
  const sys = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.scheme = themeMode === 'auto' ? sys : themeMode;
  $('#themeLabel').textContent = themeName[themeMode];
}
$('#theme').onclick = () => {
  themeMode = themeOrder[(themeOrder.indexOf(themeMode) + 1) % 3];
  try { themeMode === 'auto' ? localStorage.removeItem('scheme') : localStorage.setItem('scheme', themeMode); } catch {}
  applyTheme();
};
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
applyTheme();

/* ---------------------------------------------------------- language */
$('#lang').textContent = LANG === 'en' ? 'Slovenčina' : 'English';
$('#lang').onclick = () => {
  const l = LANG === 'en' ? 'sk' : 'en';
  try { localStorage.setItem('lang', l); } catch {}
  // The tray and notifications come from the backend, tell it too.
  invoke('store_set', { key: 'lang', value: l }).catch(() => {}).then(() => location.reload());
};
invoke('store_get', { key: 'lang' }).then((l) => { if (l !== LANG) return invoke('store_set', { key: 'lang', value: LANG }); }).catch(() => {});

/* ---------------------------------------------------------- small components */
function seg(el, onChange) {
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.classList.contains('on')) return;
    $$('button', el).forEach((x) => x.classList.toggle('on', x === b));
    placeSeg(el);
    onChange(b.dataset.k);
  });
  requestAnimationFrame(() => placeSeg(el));
}
function placeSeg(el) {
  if (typeof el === 'string') el = $(el);
  if (!el) return;
  const on = $('button.on', el), knob = $('.knob', el);
  if (on && knob) { knob.style.width = `${on.offsetWidth}px`; knob.style.transform = `translateX(${on.offsetLeft}px)`; }
}

const tip = $('#tip');
function showTip(html, x, y) {
  tip.innerHTML = html;
  tip.classList.add('on');
  const r = tip.getBoundingClientRect();
  tip.style.left = `${Math.min(x + 14, innerWidth - r.width - 10)}px`;
  tip.style.top = `${Math.min(y + 16, innerHeight - r.height - 10)}px`;
}
const hideTip = () => tip.classList.remove('on');

function toast(text, kind = 'ok') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = `<span class="dot ${kind === 'ok' ? 'mint' : 'rec'}"></span>${esc(text)}`;
  $('#toasts').appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 260); }, 3200);
}

function setStatus(title, text, dot = 'mint', progress = null) {
  $('#statusTitle').textContent = title;
  $('#statusText').textContent = text;
  const d = $('#status .dot');
  d.className = `dot ${dot}${dot === 'amber' ? ' pulse' : ''}`;
  const bar = $('#statusBar');
  bar.hidden = progress === null;
  if (progress !== null) $('i', bar).style.width = `${Math.round(progress * 100)}%`;
}
const idleStatus = () => (typeof tn !== 'undefined' && tn.sess
  ? setStatus('Strážim ladenie', 'Kým testuješ krok, ostávam v lište pri hodinách a sledujem chyby hardvéru. Inak nebeží nič.', 'amber')
  : typeof sf !== 'undefined' && sf.guard.on ? setStatus('Strážim procesy', 'Aj po zavretí okna ostanem v lište a ozvem sa len pri niečom rizikovom.')
  : setStatus('Pripravený', 'Nič nemením bez opýtania a všetko sa dá vrátiť. Keď ma zavrieš, nebeží nič.'));

/* ---------------------------------------------------------- navigation */
const views = {};
let current = null;
const navButtons = $$('#nav button');
function setView(name) {
  if (name === current) return;
  if (current) views[current]?.leave?.();
  current = name;
  navButtons.forEach((b, i) => {
    const on = b.dataset.view === name;
    b.classList.toggle('on', on);
    if (on) $('#nav .ind').style.transform = `translateY(${i * 34}px)`;
  });
  $$('.view').forEach((v) => v.classList.toggle('on', v.id === `v-${name}`));
  $('#main').scrollTop = 0;
  hideTip();
  views[name]?.enter?.();
}
navButtons.forEach((b) => (b.onclick = () => setView(b.dataset.view)));

/* ========================================================== STORAGE */
const st = {
  drives: [], status: null, listing: null, tab: 'dirs', top: [], caches: [], owners: null, old: [],
  sel: new Map(), dup: null, dupTimer: null, timer: null, drive: null, colors: new Map(), rects: new Map(), query: '', results: null, flash: null,
};
const PALETTE = ['var(--blue)', 'var(--mint)', 'var(--lilac)', 'var(--amber)', 'var(--accent)'];

async function loadDrives() {
  st.drives = await invoke('storage_drives');
}

function driveCard(d, i) {
  const used = d.total - d.free;
  const pct = d.total ? used / d.total : 0;
  const cls = pct > 0.9 ? 'rec' : pct > 0.75 ? 'amber' : '';
  const name = d.label ? `${d.label} (${d.root.replace(/\\$/, '')})` : `Disk ${d.root.replace(/\\$/, '')}`;
  return `<div class="card drive land" style="--i:${i}" data-root="${esc(d.root)}" tabindex="0">
    <div class="top">${d.removable ? ICON.usb : ICON.drive}<div><div class="name">${esc(name)}</div><div class="meta">${esc(d.fs || 'disk')}${d.removable ? ' · vymeniteľný' : ''}</div></div></div>
    <div class="bar ${cls}"><i style="width:${(pct * 100).toFixed(1)}%"></i></div>
    <div class="free"><span>Obsadené ${bytes(used)}</span><span>Voľné ${bytes(d.free)} z ${bytes(d.total)}</span></div>
  </div>`;
}

const TABS = [
  ['dirs', 'Obsah'],
  ['owners', 'Hry a programy'],
  ['files', 'Najväčšie súbory'],
  ['old', 'Staré súbory'],
  ['cache', 'Na uvoľnenie'],
  ['dupes', 'Duplikáty'],
  ['growth', 'Čo narástlo'],
];

function renderStorage() {
  const body = $('#storageBody'), actions = $('#storageActions');
  const s = st.status;
  if (!s || s.phase === 'idle' || s.phase === 'cancelled') {
    actions.innerHTML = '';
    body.innerHTML = `<h2 style="margin-top:0">Vyber disk, ktorý chceš prezrieť</h2>
      <div class="drives">${st.drives.map(driveCard).join('') || '<div class="card empty">Nenašiel som žiadny disk.</div>'}</div>
      <label class="card fastsw"><span class="ricon">${ICON.bolt}</span><div><b>Rýchly scan cez MFT</b><span>Disk s NTFS prečítam priamo z jeho tabuľky súborov, ako WizTree. Celý disk za pár sekúnd namiesto minút, vypýta si to povolenie správcu. Pri iných diskoch skenujem bežne.</span></div>
        <span class="switch"><input type="checkbox" id="fastScan" ${localStorageGet('fastScan') !== 'off' ? 'checked' : ''}><i></i></span></label>
      <div class="note">Skenovanie len číta. Mazať budeš len to, čo sám potvrdíš.</div>`;
    $('#fastScan').onchange = (e) => localStorageSet('fastScan', e.target.checked ? 'on' : 'off');
    $$('.drive', body).forEach((el) => {
      const go = () => startScan(el.dataset.root);
      el.onclick = go;
      el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') go(); };
    });
    return;
  }
  if (s.phase === 'scanning') {
    actions.innerHTML = '<button class="btn" id="scanCancel">Zrušiť</button>';
    $('#scanCancel').onclick = async () => { await invoke('storage_cancel'); pollScan(); };
    const used = st.drive ? st.drive.total - st.drive.free : 0;
    const p = used ? Math.min(0.99, s.bytes / used) : null;
    if (!$('#scanCard')) {
      body.innerHTML = `<div class="card scanning withart land" id="scanCard"><div class="artbox">${scanArt()}</div><div>
        <div class="title" id="scTitle">Skenujem ${esc(s.root)}</div>
        <div class="note" id="scNote" style="margin-top:4px">Prechádzam všetky priečinky a súbory. Na veľkom disku to chvíľu trvá.</div>
        <div class="nums"><div>Súbory<b id="scF">0</b></div><div>Priečinky<b id="scD">0</b></div><div>Veľkosť<b id="scB">0 B</b></div><div>Čas<b id="scT">0 s</b></div></div>
        <div class="bar" id="scBar"><i></i></div></div></div>`;
    }
    const mftWait = s.method === 'mft' && !s.files;
    $('#scTitle').textContent = s.method === 'mft' ? `Rýchly scan ${s.root}` : `Skenujem ${s.root}`;
    $('#scNote').textContent = mftWait ? 'Potvrď okno UAC. Potom prečítam tabuľku súborov disku, trvá to pár sekúnd.' : s.method === 'mft' ? 'Skladám strom priečinkov z tabuľky súborov.' : 'Prechádzam všetky priečinky a súbory. Na veľkom disku to chvíľu trvá.';
    $('#scF').textContent = sk(s.files);
    $('#scD').textContent = sk(s.dirs);
    $('#scB').textContent = bytes(s.bytes);
    $('#scT').textContent = `${sk(s.elapsed_ms / 1000, 0)} s`;
    const bar = $('#scBar');
    bar.classList.toggle('indet', p === null);
    if (p !== null) $('i', bar).style.width = `${(p * 100).toFixed(1)}%`;
    setStatus(`Skenujem ${s.root.replace(/\\$/, '')}`, `${sk(s.files)} súborov, ${bytes(s.bytes)}`, 'amber', p);
    return;
  }
  // done
  actions.innerHTML = `<button class="btn" id="scanOther">${ICON.drive}Iný disk</button><button class="btn primary" id="scanAgain">Skenovať znova</button>`;
  $('#scanOther').onclick = () => { st.status = { phase: 'idle' }; st.listing = null; idleStatus(); loadDrives().then(renderStorage); };
  $('#scanAgain').onclick = () => startScan(s.root);
  if (!$('#tmCard')) {
    const cacheTotal = st.caches.reduce((a, c) => a + c.size, 0);
    const oldTotal = st.old.reduce((a, c) => a + c.size, 0);
    const notes = [];
    if (s.errors) notes.push(`${sk(s.errors)} ${plural(s.errors, 'priečinok', 'priečinky', 'priečinkov')} som nemohol otvoriť (systémové, bez prístupu).`);
    if (s.cloud_bytes) notes.push(`${bytes(s.cloud_bytes)} v OneDrive je len online a na disku nezaberá miesto, preto to nerátam.`);
    body.innerHTML = `
      <div class="stats">
        <div class="card stat land" style="--i:0"><div class="k">Naskenované za ${sk(s.elapsed_ms / 1000, s.elapsed_ms < 10000 ? 1 : 0)} s${s.method === "mft" ? " · rýchly scan" : ""}</div><div class="v num">${bytes(s.bytes)}</div></div>
        <div class="card stat land click" style="--i:1" data-tab="owners"><div class="k">Hry</div><div class="v num">${bytes(st.owners?.games_total || 0)}<small>${st.owners?.games.length || 0} ${plural(st.owners?.games.length || 0, 'hra', 'hry', 'hier')}</small></div></div>
        <div class="card stat land click" style="--i:2" data-tab="cache"><div class="k">Môžeš uvoľniť</div><div class="v num">${bytes(cacheTotal)}</div></div>
        <div class="card stat land click" style="--i:3" data-tab="old"><div class="k">Staré a zabudnuté</div><div class="v num">${bytes(oldTotal)}</div></div>
      </div>
      <div class="toolbar">
        <div class="crumbs" id="crumbs"></div>
        <label class="search wide">${ICON.search}<input id="ssearch" placeholder="Hľadať súbor alebo priečinok" spellcheck="false" value="${esc(st.query)}"><button class="clear" id="sclear" hidden>${ICON.x}</button></label>
      </div>
      <div class="owner" id="ownerBar" hidden></div>
      <div class="card treemap land" id="tmCard" style="--i:4"></div>
      <div class="legend"><span style="--c:var(--lilac)">Hry</span><span style="--c:var(--blue)">Programy</span><span style="--c:var(--amber)">Dá sa uvoľniť</span><span style="--c:var(--faint)">Systém</span><span style="--c:var(--teal)">Ostatné priečinky</span><span style="--c:var(--muted)">Súbory</span></div>
      <div class="tabrow"><div class="seg" id="stab"><div class="knob"></div>${TABS.map(([k, l]) => `<button data-k="${k}" class="${st.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div><span id="resultsInfo"></span></div>
      <div class="card list" id="slist"></div>
      <div class="setupbar selbar" id="selBar" hidden></div>
      ${notes.length ? `<div class="note">${notes.map(esc).join('<br>')}</div>` : ''}
      <div class="note">Veľkosti sú logické. Priečinok Windows\\WinSxS môže vyzerať väčší, než naozaj je (pevné odkazy). Hľadám medzi priečinkami a súbormi nad 1 MB.</div>`;
    seg($('#stab'), (k) => { st.tab = k; clearSearch(false); renderList(true); });
    $$('.stat.click', body).forEach((c) => (c.onclick = () => selectTab(c.dataset.tab)));
    const input = $('#ssearch');
    input.addEventListener('input', debounce(() => runSearch(input.value), 180));
    input.addEventListener('keydown', (e) => { if (e.key === 'Escape') clearSearch(); });
    $('#sclear').onclick = () => clearSearch();
    let lastW = 0;
    new ResizeObserver(() => { const w = $('#tmCard')?.clientWidth; if (w && w !== lastW) { lastW = w; drawTreemap(); } }).observe($('#tmCard'));
  }
  setStatus('Sken hotový', `${s.root.replace(/\\$/, '')} · ${bytes(s.bytes)} za ${sk(s.elapsed_ms / 1000, 0)} s`, 'mint');
  renderCrumbs();
  drawTreemap();
  renderList();
}

function selectTab(k) {
  st.tab = k;
  clearSearch(false);
  $$('#stab button').forEach((b) => b.classList.toggle('on', b.dataset.k === k));
  placeSeg('#stab');
  renderList(true);
  $('#stab').scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' });
}

async function startScan(root) {
  st.drive = st.drives.find((d) => d.root === root) || null;
  st.listing = null;
  st.colors.clear();
  st.query = '';
  st.results = null;
  st.sel.clear();
  st.dup = null;
  clearTimeout(st.dupTimer);
  invoke('dupes_cancel').catch(() => {});
  try {
    const fast = localStorageGet('fastScan') !== 'off' && (st.drive?.fs || '').toUpperCase() === 'NTFS';
    await invoke('storage_start', { root, fast });
  } catch (e) {
    setStatus('Nepodarilo sa', String(e), 'rec');
    return;
  }
  $('#storageBody').innerHTML = '';
  pollScan();
}

async function pollScan() {
  clearTimeout(st.timer);
  st.status = await invoke('storage_status');
  if (st.status.phase === 'scanning') {
    renderStorage();
    st.timer = setTimeout(pollScan, document.hidden ? 1000 : 250);
  } else if (st.status.phase === 'done') {
    [st.top, st.caches, st.owners, st.old, st.growth] = await Promise.all([
      invoke('storage_top_files'), invoke('storage_caches'), invoke('storage_owners'), invoke('storage_old'), invoke('storage_growth').catch(() => null),
    ]);
    if (st.status.note && !st.noteShown) { st.noteShown = true; toast(`Rýchly scan nešiel (${st.status.note}), skenoval som bežne.`, 'err'); }
    $('#storageBody').innerHTML = '';
    await openNode(0, { first: true });
    helperDirty = true;
  } else {
    idleStatus();
    renderStorage();
  }
}

/** Opens a folder. `from` is the tile rect we zoom out of, so it looks like diving in. */
async function openNode(id, opts = {}) {
  const prev = st.listing;
  const l = await invoke('storage_node', { id });
  if (!l) return;
  st.listing = l;
  if (id === 0) (l.node.children || []).filter((c) => c.kind === 'dir').forEach((c, i) => st.colors.set(c.id, PALETTE[i % PALETTE.length]));
  if (opts.first || !$('#tmCard')) { renderStorage(); return; }

  // Which way are we going?
  let mode = null, rect = null;
  if (prev && !REDUCED) {
    const goingIn = l.crumbs.some((c) => c.id === prev.node.id) && l.node.id !== prev.node.id;
    const goingOut = prev.crumbs.some((c) => c.id === l.node.id) && l.node.id !== prev.node.id;
    if (goingIn) {
      // Tile of the direct child we entered (or its ancestor if we jumped deeper).
      const step = l.crumbs[l.crumbs.findIndex((c) => c.id === prev.node.id) + 1];
      rect = step && st.rects.get(step.id);
      mode = rect ? 'in' : 'fade';
    } else if (goingOut) {
      mode = 'out';
    } else {
      mode = 'fade';
    }
  }
  renderCrumbs();
  drawTreemap(mode, rect, prev);
  if (st.tab !== 'dirs' && !opts.keepTab) { st.tab = 'dirs'; $$('#stab button').forEach((b) => b.classList.toggle('on', b.dataset.k === 'dirs')); placeSeg('#stab'); }
  if (!opts.keepList) { clearSearch(false); renderList(true); }
}

function renderCrumbs() {
  const l = st.listing;
  if (!l) return;
  const c = $('#crumbs');
  c.innerHTML = l.crumbs
    .map((cr, i) => `${i ? '<span class="sep">›</span>' : ''}<button data-id="${cr.id}">${esc(cr.name || '\\')}</button>`)
    .join('') + `<button class="btn small ghost rv" id="revealCur" title="Otvoriť v Prieskumníkovi">${ICON.reveal}</button>`;
  $$('button[data-id]', c).forEach((b) => (b.onclick = () => openNode(+b.dataset.id)));
  $('#revealCur').onclick = () => reveal(l.path);
  const ob = $('#ownerBar');
  const o = l.owner;
  if (o && (o.kind === 'game' || o.kind === 'app' || o.kind === 'cache')) {
    const what = { game: `Patrí hre <b>${esc(o.label)}</b>${o.source ? ` (${esc(o.source)})` : ''}`, app: `Patrí programu <b>${esc(o.label)}</b>`, cache: `<b>${esc(o.label)}</b> – dá sa bezpečne uvoľniť` }[o.kind];
    ob.innerHTML = `${ICON[TAG[o.kind]?.icon] || ''}<span>${what}</span><span class="num">${bytes(l.node.size)} · ${sk(l.node.files)} ${plural(l.node.files, 'súbor', 'súbory', 'súborov')}</span>`;
    ob.className = `owner tag-${TAG[o.kind].cls}`;
    ob.hidden = false;
  } else {
    ob.hidden = true;
  }
}

function reveal(path) {
  invoke('storage_reveal', { path }).catch((e) => toast(String(e), 'err'));
}

/* squarified treemap: returns [x,y,w,h] per value (values sorted desc) */
function squarify(values, x, y, w, h) {
  const total = values.reduce((a, b) => a + b, 0);
  const out = new Array(values.length);
  if (total <= 0 || w <= 0 || h <= 0) return out.fill([x, y, 0, 0]);
  const area = values.map((v) => (v / total) * w * h);
  const worst = (row, side) => {
    const s = row.reduce((a, b) => a + b, 0), mx = Math.max(...row), mn = Math.min(...row);
    return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn));
  };
  let i = 0, row = [], start = 0;
  const flush = () => {
    const s = row.reduce((a, b) => a + b, 0);
    if (w >= h) {
      const cw = s / h; let yy = y;
      row.forEach((a, k) => { const hh = a / cw; out[start + k] = [x, yy, cw, hh]; yy += hh; });
      x += cw; w -= cw;
    } else {
      const rh = s / w; let xx = x;
      row.forEach((a, k) => { const ww = a / rh; out[start + k] = [xx, y, ww, rh]; xx += ww; });
      y += rh; h -= rh;
    }
    start += row.length; row = [];
  };
  while (i < area.length) {
    const side = Math.min(w, h);
    if (!row.length || worst(row, side) >= worst([...row, area[i]], side)) { row.push(area[i]); i++; }
    else flush();
  }
  if (row.length) flush();
  return out;
}

function tmTip(n, parentSize) {
  const pct = parentSize ? ` · ${sk((n.size / parentSize) * 100, 1)} %` : '';
  const files = n.kind === 'dir' ? ` · ${sk(n.files)} ${plural(n.files, 'súbor', 'súbory', 'súborov')}` : '';
  const when = n.age_days ? `<br><span>Zmenené ${age(n.age_days)}</span>` : '';
  const tag = n.tag && n.tag.kind !== 'system' && n.tag.kind !== 'app_data' ? `<div style="margin-top:5px">${tagPill(n.tag)}</div>` : '';
  const sys = n.kind === 'file' && SYSFILES[n.name.toLowerCase()] ? `<div class="tipsub">${esc(SYSFILES[n.name.toLowerCase()])}</div>` : '';
  const inside = n.kind === 'dir' ? subItems(n) : null;
  const top = inside ? inside.items.slice(0, 5) : [];
  const list = top.length ? `<div class="tiplist">${inside.path.length ? `<div class="tipsub">› ${esc(inside.path.join(' › '))}</div>` : ''}${top.map((c) => `<div><span>${esc(c.name)}</span><span class="num">${bytes(c.size)}</span></div>`).join('')}</div>` : '';
  return `<b>${esc(n.name)}</b><span class="num">${bytes(n.size)}${pct}${files}</span>${when}${tag}${sys}${list}`;
}

const EXT_ICON = [
  [/\.(mp4|mov|mkv|avi|webm|m4v|braw|r3d|mxf|prores|ts)$/i, 'video'],
  [/\.(jpe?g|png|gif|webp|heic|psd|tiff?|raw|cr2|cr3|nef|arw|dng|exr)$/i, 'image'],
  [/\.(wav|mp3|flac|aac|ogg|m4a|aiff?)$/i, 'audio'],
  [/\.(zip|rar|7z|tar|gz|bz2|xz)$/i, 'archive'],
  [/\.(iso|img|vhdx?|vmdk|qcow2|wim|esd)$/i, 'disc'],
  [/\.(exe|msi|msix|appx)$/i, 'exe'],
  [/\.(sys|dll|dmp|etl|log|db|dat|bin|pak|cab)$/i, 'gear'],
  [/\.(pdf|docx?|xlsx?|pptx?|txt|md|rtf|odt)$/i, 'doc'],
];
/** Icon for a tile: what it belongs to, else what kind of file it is. */
function tileIcon(n) {
  const t = n.tag?.kind;
  if (t === 'game') return 'game';
  if (t === 'cache') return 'broom';
  if (t === 'app') return 'app';
  if (n.kind === 'small' || n.kind === 'other') return 'small';
  if (n.kind === 'file') return (EXT_ICON.find(([re]) => re.test(n.name)) || [0, 'file'])[1];
  if (t === 'system' || /^(windows|program ?data|\$recycle\.bin|system volume information)$/i.test(n.name)) return 'gear';
  if (/^(users|používatelia)$/i.test(n.name)) return 'user';
  if (/^(videos?|videá|klipy|captures|footage|render)$/i.test(n.name)) return 'video';
  if (/^(pictures|obrázky|photos|fotky|screenshots)$/i.test(n.name)) return 'image';
  if (/^(music|hudba)$/i.test(n.name)) return 'audio';
  if (/^(downloads|stiahnuté)$/i.test(n.name)) return 'archive';
  if (/^(documents|dokumenty)$/i.test(n.name)) return 'doc';
  if (/^program files/i.test(n.name)) return 'app';
  return 'dir';
}

/** Merges specks into one "menších" tile so the map shows what matters. */
function foldSmall(items, total, minFrac) {
  const keep = [], small = [];
  items.forEach((c) => (c.size / total < minFrac || c.id == null ? small : keep).push(c));
  if (small.length > 1 || (small.length === 1 && small[0].id == null)) {
    keep.push({ id: null, kind: 'other', name: `${sk(small.length)} menších položiek`, size: small.reduce((a, c) => a + c.size, 0), files: 0, children: null });
  } else keep.push(...small);
  return keep;
}

/** Skips chains like Steam › steamapps › common that hold one big thing. */
function subItems(n) {
  if (n.via?.length) return { items: (n.children || []).filter((c) => c.size > 0), path: n.via };
  let cur = n;
  const path = [];
  for (let d = 0; d < 3; d++) {
    const ks = (cur.children || []).filter((c) => c.size > 0);
    const top = ks[0];
    if (!top || top.kind !== 'dir' || !top.children || top.size / cur.size < 0.8) break;
    path.push(top.name);
    cur = top;
  }
  return { items: (cur.children || []).filter((c) => c.size > 0), path };
}

const EASE = 'cubic-bezier(.2,.9,.25,1)';
function drawTreemap(mode = null, fromRect = null, prev = null) {
  const card = $('#tmCard'), l = st.listing;
  if (!card || !l) return;
  const W = card.clientWidth - 16, H = card.clientHeight - 16;
  // Only the layer currently on screen may animate out. Anything older (left over
  // from fast clicking) is dropped, otherwise a ghost folder stays behind.
  const old = st.layer && st.layer.isConnected ? st.layer : null;
  $$('.tmlayer', card).forEach((x) => { if (x !== old) x.remove(); });
  if (old) old.getAnimations().forEach((an) => an.cancel());
  const layer = document.createElement('div');
  st.layer = layer;
  layer.className = 'tmlayer';
  const kids = foldSmall((l.node.children || []).filter((c) => c.size > 0), l.node.size, 0.006);
  st.rects = new Map();
  if (!kids.length) {
    layer.innerHTML = `<div class="empty">${ICON.dir}Tento priečinok je prázdny.</div>`;
  } else {
    const KCOL = { game: 'var(--lilac)', app: 'var(--blue)', cache: 'var(--amber)', system: 'var(--faint)' };
    // Colors carry meaning (see the legend); everything else is one calm color.
    const color = (n) => (n.kind === 'file' ? 'var(--muted)' : n.kind !== 'dir' ? 'var(--faint)' : KCOL[n.tag?.kind] || 'var(--teal)');
    const rects = squarify(kids.map((k) => k.size), 0, 0, W, H);
    const G = 4;
    kids.forEach((n, i) => {
      let [x, y, w, h] = rects[i];
      x += G / 2; y += G / 2; w -= G; h -= G;
      if (w < 2 || h < 2) return;
      if (n.id != null) st.rects.set(n.id, [x, y, w, h]);
      const tier = w > 170 && h > 120 ? 'xl' : w > 100 && h > 62 ? 'lg' : w > 60 && h > 36 ? 'md' : w > 24 && h > 24 ? 'sm' : 'xs';
      const el = document.createElement('div');
      el.className = `tm ${n.kind} t-${tier}${n.tag?.kind === 'game' ? ' isgame' : ''}${n.tag?.kind === 'cache' ? ' iscache' : ''}${n.kind === 'dir' && n.id != null ? ' open' : ''}`;
      el.dataset.id = n.id ?? '';
      el.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px;--c:${color(n, i)}`;
      const pct = l.node.size ? (n.size / l.node.size) * 100 : 0;
      const pctTxt = pct >= 1 ? `${sk(pct, 0)} %` : '<1 %';
      const chip = `<span class="chip">${ICON[tileIcon(n)] || ICON.file}</span>`;
      const si = n.kind === 'dir' ? subItems(n) : { items: [], path: [] };
      let html = '';
      if (tier === 'xl' || tier === 'lg') {
        const via = si.path.length && tier === 'xl' ? `<span class="via">› ${esc(si.path.join(' › '))}</span>` : '';
        const prev = tier === 'xl' ? foldSmall(si.items, n.size, 0.03).filter((c) => c.id != null).slice(0, Math.max(0, Math.floor((h - 118) / 24))) : [];
        html = `<div class="tc">${chip}<span class="nm">${esc(n.name)}</span>${via}<span class="sz">${bytes(n.size)} <em>${pctTxt}</em></span>
          ${prev.length ? `<div class="pv">${prev.map((c) => `<a data-id="${c.id}" style="--w:${Math.max(4, (c.size / n.size) * 100)}%"><span>${esc(c.name)}</span><span class="num">${bytes(c.size)}</span></a>`).join('')}</div>` : ''}</div>`;
      } else if (tier === 'md') {
        html = `<div class="tc">${w > 110 ? chip : ''}<span class="nm">${esc(n.name)}</span><span class="sz">${bytes(n.size)}</span></div>`;
      } else if (tier === 'sm') {
        html = `<div class="tc">${chip}</div>`;
      }
      el.innerHTML = html;
      el.onmousemove = (e) => showTip(tmTip(n, l.node.size), e.clientX, e.clientY);
      el.onmouseleave = hideTip;
      if (n.kind === 'dir' && n.id != null) el.onclick = () => { hideTip(); openNode(n.id); };
      if (n.id != null && (n.kind === 'dir' || n.kind === 'file')) el.oncontextmenu = (e) => { e.preventDefault(); hideTip(); itemMenu(e, { path: `${l.path.replace(/\\$/, '')}\\${n.name}`, name: n.name, size: n.size, id: n.kind === 'dir' ? n.id : null }); };
      $$('.pv a', el).forEach((a) => (a.onclick = (e) => { e.stopPropagation(); hideTip(); openNode(+a.dataset.id); }));
      layer.appendChild(el);
    });
  }
  card.appendChild(layer);
  if (st.flash != null) {
    const f = $(`.tm[data-id="${st.flash}"]`, layer);
    if (f) { f.classList.add('flash'); setTimeout(() => f.classList.remove('flash'), 2400); }
    st.flash = null;
  }

  if (!old) return;
  if (!mode || !layer.animate) { old.remove(); return; }
  const opts = { duration: 520, easing: EASE, fill: 'both' };
  const fit = ([x, y, w, h]) => `translate(${x}px, ${y}px) scale(${w / W}, ${h / H})`;
  const zoom = ([x, y, w, h]) => `translate(${(-x * W) / w}px, ${(-y * H) / h}px) scale(${W / w}, ${H / h})`;
  layer.classList.add('morph');
  let a, b;
  if (mode === 'in') {
    a = layer.animate([{ transform: fit(fromRect), opacity: 0.35 }, { transform: 'none', opacity: 1 }], opts);
    b = old.animate([{ transform: 'none', opacity: 1 }, { transform: zoom(fromRect), opacity: 0 }], opts);
  } else if (mode === 'out') {
    // The folder we came from (or its ancestor) is a tile in the new layer.
    const back = prev?.crumbs.map((c) => st.rects.get(c.id)).find(Boolean);
    if (back) {
      a = layer.animate([{ transform: zoom(back), opacity: 0 }, { transform: 'none', opacity: 1 }], opts);
      b = old.animate([{ transform: 'none', opacity: 1 }, { transform: fit(back), opacity: 0 }], opts);
    }
  }
  if (!a) {
    a = layer.animate([{ opacity: 0, transform: 'scale(.985)' }, { opacity: 1, transform: 'none' }], { ...opts, duration: 320 });
    b = old.animate([{ opacity: 1 }, { opacity: 0 }], { ...opts, duration: 200 });
  }
  b.onfinish = () => old.remove();
  setTimeout(() => { if (old.isConnected && old !== st.layer) old.remove(); }, opts.duration + 150);
  a.onfinish = () => { a.cancel(); layer.classList.remove('morph'); };
}

const SYSFILES = {
  'pagefile.sys': 'Stránkovací súbor Windowsu. Nemaž ho.',
  'hiberfil.sys': 'Hibernácia. Ak ju nepoužívaš, vypneš ju vo Windows → Praktické funkcie.',
  'swapfile.sys': 'Súčasť Windowsu. Nemaž ho.',
  'memory.dmp': 'Výpis po páde systému. Dá sa zmazať.',
};

function splitPath(p) {
  const cut = p.lastIndexOf('\\');
  return [p.slice(cut + 1), p.slice(0, cut)];
}

/** Things the backend refuses to delete as a whole; no point in offering them. */
const isCore = (p) => /^[a-z]:\\(windows(\.old)?|program files( \(x86\))?|programdata|recovery|boot|efi|\$[^\\]*|system volume information)(\\|$)/i.test(p) || /^[a-z]:\\(users|documents and settings)(\\[^\\]+(\\appdata(\\[^\\]+)?)?)?$/i.test(p) || /^[a-z]:\\(pagefile|hiberfil|swapfile)\.sys$/i.test(p);
const pickBox = (path, size) => isCore(path) ? '<span class="pick0"></span>' : `<input type="checkbox" class="pick" data-size="${size}" ${st.sel.has(path) ? 'checked' : ''} title="Vybrať">`;
function fileRow(path, size, max, i, extra = '') {
  const [name, dir] = splitPath(path);
  const hint = SYSFILES[name.toLowerCase()];
  return `<div class="lrow path land" style="--i:${Math.min(i, 14)}" data-path="${esc(path)}">${pickBox(path, size)}<span class="ic">${ICON.file}</span>
    <span class="nm">${esc(name)} <span class="dim">${esc(hint || dir)}</span></span>
    <div class="bar"><i style="width:${((size / max) * 100).toFixed(1)}%;background:var(--blue)"></i></div>
    <span class="sz num">${bytes(size)}</span><span class="pct">${extra}</span>
    <span class="racts">${isCore(path) ? '' : `<button class="btn icon ghost trash" title="Presunúť do Koša">${ICON.trash}</button>`}<button class="btn icon ghost rev" title="Ukázať v Prieskumníkovi">${ICON.reveal}</button></span></div>`;
}

function bindTrash(box) {
  $$('.lrow[data-path] .trash', box).forEach((b) => (b.onclick = (e) => {
    e.stopPropagation();
    const row = b.closest('.lrow');
    trashItems([{ path: row.dataset.path, name: splitPath(row.dataset.path)[0], size: +($('.pick', row)?.dataset.size || 0) }]);
  }));
  bindPicks(box);
}

/* ---- selecting several things at once */
function bindPicks(box) {
  $$('.pick', box).forEach((c) => {
    c.onclick = (e) => e.stopPropagation();
    c.onchange = () => {
      const p = c.closest('[data-path]').dataset.path;
      c.checked ? st.sel.set(p, +c.dataset.size) : st.sel.delete(p);
      renderSel();
    };
  });
}
function renderSel() {
  const bar = $('#selBar');
  if (!bar) return;
  const n = st.sel.size;
  bar.hidden = !n;
  if (!n) return;
  const total = [...st.sel.values()].reduce((a, b) => a + b, 0);
  bar.innerHTML = `<div class="sbsum"><span>${ICON.check}<b class="num">${n}</b> ${plural(n, 'položka', 'položky', 'položiek')}</span><span><b class="num">${bytes(total)}</b></span><button class="btn small ghost" id="selNone">Zrušiť výber</button></div>
    <div class="selacts"><button class="btn" id="selMove">${ICON.dir}Presunúť…</button><button class="btn danger" id="selTrash">${ICON.trash}Do Koša</button></div>`;
  bar.classList.add('lit');
  const items = () => [...st.sel].map(([path, size]) => ({ path, size, name: splitPath(path)[0] }));
  $('#selNone').onclick = () => { st.sel.clear(); $$('#slist .pick').forEach((c) => (c.checked = false)); renderSel(); };
  $('#selMove').onclick = () => moveItems(items());
  $('#selTrash').onclick = () => trashItems(items());
}
const nameList = (items) => `<div class="mlist">${items.slice(0, 60).map((x) => `<div class="mrow"><span></span><div><b>${esc(x.name)}</b><span>${esc(x.path)}</span></div><span class="num">${x.size ? bytes(x.size) : ''}</span></div>`).join('')}${items.length > 60 ? `<p class="mp">… a ďalších ${items.length - 60}</p>` : ''}</div>`;

function trashItems(items) {
  const total = items.reduce((a, x) => a + (x.size || 0), 0);
  const m = modal(`<h3>${items.length > 1 ? `Presunúť do Koša ${items.length} ${plural(items.length, 'položku', 'položky', 'položiek')}?` : 'Presunúť do Koša?'}</h3>${nameList(items)}
    <p class="mp">Miesto${total ? ` (${bytes(total)})` : ''} sa uvoľní, až keď Kôš vysypeš. Dovtedy sa dá všetko obnoviť. Ak sa niečo do Koša nezmestí, najprv sa opýtam.</p>
    <div class="mact"><button class="btn" data-close>Zrušiť</button><button class="btn danger" id="trGo">Do Koša</button></div>`);
  $('#trGo', m).onclick = () => { closeModal(); cleanItems(items.map((x) => ({ kind: 'trash', path: x.path, label: x.name }))); };
}

async function moveItems(items) {
  const dest = await invoke('pick_folder', { title: 'Kam to presunúť?' }).catch(() => null);
  if (!dest) return;
  const m = modal(`<h3>Presunúť do ${esc(dest)}?</h3>${nameList(items)}
    <p class="mp">Pri inom disku sa súbory skopírujú a potom sa odtiaľto odstránia, priebeh ukáže Windows. Projekty v strihacom programe budú po presune súbory hľadať na novom mieste.</p>
    <div class="mact"><button class="btn" data-close>Zrušiť</button><button class="btn primary" id="mvGo">Presunúť</button></div>`);
  $('#mvGo', m).onclick = () => { closeModal(); cleanItems(items.map((x) => ({ kind: 'move', path: x.path, label: x.name, dest }))); };
}

/** Right-click menu of a tile or row. */
function itemMenu(e, it) {
  $$('.ctx').forEach((x) => x.remove());
  const el = document.createElement('div');
  el.className = 'ctx';
  const picked = st.sel.has(it.path);
  el.innerHTML = `<b>${esc(it.name)}</b>
    ${it.id != null ? `<button data-c="open">${ICON.dir}Otvoriť tu</button>` : ''}
    <button data-c="rev">${ICON.reveal}Ukázať v Prieskumníkovi</button>
    ${isCore(it.path) ? `<p>${/program/i.test(it.path) ? 'Patrí programom. Odinštaluješ ich v Programoch.' : 'Základný priečinok Windowsu, celý ho nemažem.'}</p>` : `<button data-c="pick">${ICON.check}${picked ? 'Zrušiť výber' : 'Pridať do výberu'}</button>
    <button data-c="move">${ICON.dir}Presunúť…</button>
    <button data-c="trash" class="dng">${ICON.trash}Do Koša</button>`}`;
  document.body.appendChild(el);
  const r = el.getBoundingClientRect();
  el.style.left = `${Math.min(e.clientX, innerWidth - r.width - 8)}px`;
  el.style.top = `${Math.min(e.clientY, innerHeight - r.height - 8)}px`;
  const close = () => { el.remove(); removeEventListener('pointerdown', out, true); removeEventListener('keydown', key, true); };
  const out = (x) => { if (!el.contains(x.target)) close(); };
  const key = (x) => { if (x.key === 'Escape') close(); };
  addEventListener('pointerdown', out, true);
  addEventListener('keydown', key, true);
  $$('button', el).forEach((b) => (b.onclick = () => {
    close();
    const c = b.dataset.c;
    if (c === 'open') openNode(it.id);
    else if (c === 'rev') reveal(it.path);
    else if (c === 'pick') { picked ? st.sel.delete(it.path) : st.sel.set(it.path, it.size); renderSel(); renderList(false); }
    else if (c === 'move') moveItems([it]);
    else trashItems([it]);
  }));
}

/** Runs cleaning, shows what it freed and refreshes the storage view. */
const NO_BIN = '[natrvalo]';
async function cleanItems(items) {
  let res;
  const long = items.some((i) => i.kind === 'windows_old' || i.kind === 'move');
  if (long) setStatus(items[0].kind === 'move' ? 'Presúvam súbory' : 'Odstraňujem starý Windows', 'Môže to trvať pár minút.', 'amber');
  try { res = await invoke('storage_clean', { items }); }
  catch (e) { toast(String(e), 'err'); if (long) idleStatus(); return; }
  if (long) idleStatus();
  const done = items.filter((_, i) => res[i].ok);
  const freed = res.filter((r) => r.ok).reduce((a, r) => a + (r.freed || 0), 0);
  const noBin = items.filter((_, i) => (res[i].error || '').startsWith(NO_BIN));
  const bad = res.find((r) => !r.ok && !(r.error || '').startsWith(NO_BIN));
  if (done.length) {
    toast(done.every((i) => i.kind === 'move') ? `Presunuté: ${done.length}`
      : done.every((i) => i.kind === 'trash' && !i.permanent) ? `Presunuté do Koša: ${bytes(freed)}` : `Uvoľnené ${bytes(freed)}`);
  }
  if (bad) toast(bad.error || 'Niečo sa nepodarilo.', 'err');
  done.forEach((i) => st.sel.delete(i.path));
  if (st.status?.phase === 'done') {
    [st.top, st.caches, st.old] = await Promise.all([invoke('storage_top_files'), invoke('storage_caches'), invoke('storage_old')]);
    if (st.dup?.phase === 'done') st.dup = await invoke('dupes_status').catch(() => null);
    if (st.listing) await openNode(st.listing.node.id, { keepTab: true, keepList: true });
    renderList(false);
  }
  helperDirty = true;
  // Things too big for the Recycle Bin: Windows would destroy them, so ask first.
  if (noBin.length) {
    const m = modal(`<h3>Toto sa do Koša nezmestí</h3>${nameList(noBin.map((i) => ({ path: i.path, name: i.label })))}
      <p class="mnote">${ICON.warn}Ak budeš pokračovať, zmaže sa to natrvalo a nepôjde to obnoviť.</p>
      <div class="mact"><button class="btn primary" data-close>Nechať tak</button><button class="btn danger" id="nbGo">Zmazať natrvalo</button></div>`);
    $('#nbGo', m).onclick = () => { closeModal(); cleanItems(noBin.map((i) => ({ ...i, permanent: true }))); };
  }
}

/* ---- duplicates */
async function startDupes() {
  try { await invoke('dupes_start'); } catch (e) { toast(String(e), 'err'); return; }
  st.dup = { phase: 'running', total: 0, read: 0, files: 0, groups: [] };
  renderList();
  pollDupes();
}
async function pollDupes() {
  clearTimeout(st.dupTimer);
  st.dup = await invoke('dupes_status').catch(() => null);
  if (st.tab === 'dupes' && !st.results) renderList(st.dup?.phase === 'done');
  if (st.dup?.phase === 'running') st.dupTimer = setTimeout(pollDupes, 400);
}
function renderDupes(box, animate) {
  const d = st.dup;
  if (!d || d.phase === 'idle') {
    box.innerHTML = `<div class="empty">${ICON.layers}<b>Nájdem súbory, ktoré máš viackrát</b><p>Porovnávam ich celý obsah, nie názov ani dátum. Programy, hry a systém vynechám, tie majú kópie zámerne. Pri veľkých videách to chvíľu trvá.</p><button class="btn primary" id="dupGo">Hľadať duplikáty</button></div>`;
    $('#dupGo').onclick = startDupes;
    return;
  }
  if (d.phase === 'running') {
    box.innerHTML = `<div class="empty">${ICON.layers}<b>Porovnávam súbory…</b><p>${d.total ? `Prečítané ${bytes(d.read)} z ${bytes(d.total)}` : `Kandidátov: ${sk(d.files)}`}</p><div class="bar ${d.total ? '' : 'indet'}" style="max-width:360px;margin:12px auto"><i style="width:${d.total ? (d.read / d.total) * 100 : 30}%"></i></div><button class="btn small" id="dupStop">Zastaviť</button></div>`;
    $('#dupStop').onclick = async () => { clearTimeout(st.dupTimer); await invoke('dupes_cancel'); st.dup = null; renderList(); };
    return;
  }
  if (!d.groups.length) { box.innerHTML = `<div class="empty">${ICON.check}Žiadne duplikáty som nenašiel.</div>`; return; }
  const shown = d.groups.slice(0, 200);
  box.innerHTML = `<div class="cache" style="padding-bottom:6px"><div><div class="t">Kópie navyše zaberajú ${bytes(d.extra)}</div><div class="h">V každej skupine nechávam jeden súbor, ostatné si môžeš vybrať. Pred zmazaním ti ukážem zoznam.</div></div><button class="btn primary" id="dupAll">${ICON.check}Vybrať kópie navyše</button></div>` +
    shown.map((g, i) => `<div class="dgroup${animate ? ' land' : ''}" style="--i:${Math.min(i, 14)}"><div class="lsec">${g.files.length}× ${bytes(g.size)}<span class="num">navyše ${bytes(g.size * (g.files.length - 1))}</span></div>` +
      g.files.map((f) => { const [n, dir] = splitPath(f.path); return `<div class="lrow path dup" data-path="${esc(f.path)}">${pickBox(f.path, g.size)}<span class="ic">${ICON[tileIcon({ kind: 'file', name: n })] || ICON.file}</span><span class="nm">${esc(n)} <span class="dim">${esc(dir)}</span></span><span class="pct">${age(f.age_days)}</span>${f.keep ? '<span class="badge needed">Nechať</span>' : '<span></span>'}<span class="racts"><button class="btn icon ghost rev" title="Ukázať v Prieskumníkovi">${ICON.reveal}</button></span></div>`; }).join('') + '</div>').join('') +
    (d.groups.length > shown.length ? `<div class="note" style="padding:0 16px 10px">Ukazujem 200 najväčších skupín z ${sk(d.groups.length)}.</div>` : '');
  bindReveal(box); bindPicks(box);
  $('#dupAll').onclick = () => { d.groups.forEach((g) => g.files.filter((f) => !f.keep).forEach((f) => st.sel.set(f.path, g.size))); renderList(false); };
}

function bindReveal(box) {
  $$('.lrow[data-path]', box).forEach((r) => { const b = $('.rev', r); if (b) b.onclick = (e) => { e.stopPropagation(); reveal(r.dataset.path); }; });
}

function renderList(animate = false) {
  const box = $('#slist'), l = st.listing;
  if (!box || !l) return;
  renderSel();
  const info = $('#resultsInfo');
  info.innerHTML = '';
  const land = (i) => (animate ? ` land" style="--i:${Math.min(i, 14)}` : '');

  if (st.results) {
    info.innerHTML = `<span class="muted">${st.results.length ? `${st.results.length >= 200 ? '200+' : st.results.length} ${plural(st.results.length, 'výsledok', 'výsledky', 'výsledkov')}` : ''}</span>`;
    if (!st.results.length) { box.innerHTML = `<div class="empty">${ICON.search}Nič som nenašiel. Hľadám medzi priečinkami a súbormi nad 1 MB.</div>`; return; }
    const max = st.results[0].size || 1;
    box.innerHTML = st.results.map((h, i) => {
      const [, dir] = splitPath(h.path);
      return `<div class="lrow path click${land(i)}" data-i="${i}" data-path="${esc(h.path)}"><span class="ic ${h.kind === 'dir' ? 'dir' : ''}">${ICON[h.kind] || ICON.file}</span>
        <span class="nm">${esc(h.name)} ${h.owner && h.owner !== h.name ? `<span class="badge tag-app sm">${esc(h.owner)}</span>` : ''}<span class="dim">${esc(dir)}</span></span>
        <div class="bar"><i style="width:${((h.size / max) * 100).toFixed(1)}%;background:${h.kind === 'dir' ? 'var(--accent)' : 'var(--blue)'}"></i></div>
        <span class="sz num">${bytes(h.size)}</span><span class="pct">${h.age_days ? age(h.age_days) : ''}</span>
        <span><button class="btn icon ghost rev" title="Ukázať v Prieskumníkovi">${ICON.reveal}</button></span></div>`;
    }).join('');
    $$('.lrow[data-i]', box).forEach((r) => (r.onclick = () => {
      const h = st.results[+r.dataset.i];
      if (h.kind === 'dir') openNode(h.id, { keepList: true });
      else { st.flash = h.id; openNode(h.parent, { keepList: true }); }
      $('#tmCard').scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'center' });
    }));
    bindReveal(box);
    return;
  }

  if (st.tab === 'dirs') {
    const kids = l.node.children || [];
    if (!kids.length) { box.innerHTML = `<div class="empty">${ICON.dir}Prázdny priečinok.</div>`; return; }
    box.innerHTML = kids.map((c, i) => {
      const share = l.node.size ? c.size / l.node.size : 0;
      const canReveal = c.kind === 'dir' || c.kind === 'file';
      const extra = c.kind === 'dir' ? `<small>${sk(c.files)} ${plural(c.files, 'súbor', 'súbory', 'súborov')}</small>` : '';
      const tag = c.tag && c.tag.kind !== 'app_data' && !(c.tag.kind === 'system' && l.node.id !== 0) ? tagPill(c.tag) : '';
      return `<div class="lrow ${c.kind === 'dir' && c.id != null ? 'click' : ''}${land(i)}" data-id="${c.id ?? ''}" data-kind="${c.kind}" data-name="${esc(c.name)}" data-size="${c.size}" ${canReveal ? `data-path="${esc(`${l.path.replace(/\\$/, '')}\\${c.name}`)}"` : ''}>
        ${canReveal ? pickBox(`${l.path.replace(/\\$/, '')}\\${c.name}`, c.size) : '<span></span>'}<span class="ic ${c.kind === 'dir' ? 'dir' : ''}">${ICON[c.kind] || ICON.file}</span>
        <span class="nm">${esc(c.name)}${tag}${extra}</span>
        <div class="bar"><i style="width:${(share * 100).toFixed(1)}%;background:${c.kind === 'dir' ? 'var(--accent)' : 'var(--faint)'}"></i></div>
        <span class="sz num">${bytes(c.size)}</span><span class="pct num">${sk(share * 100, share < 0.1 ? 1 : 0)} %</span>
        <span>${canReveal ? `<button class="btn icon ghost rev" title="Otvoriť v Prieskumníkovi">${ICON.reveal}</button>` : ''}</span></div>`;
    }).join('');
    bindPicks(box);
    $$('.lrow', box).forEach((r) => {
      if (r.dataset.path) r.oncontextmenu = (e) => { e.preventDefault(); itemMenu(e, { path: r.dataset.path, name: r.dataset.name, size: +r.dataset.size, id: r.dataset.kind === 'dir' ? +r.dataset.id : null }); };
      if (r.dataset.kind === 'dir' && r.dataset.id) r.onclick = () => openNode(+r.dataset.id);
      const b = $('.rev', r);
      if (b) b.onclick = (e) => { e.stopPropagation(); reveal(`${l.path.replace(/\\$/, '')}\\${r.dataset.name}`); };
    });
  } else if (st.tab === 'owners') {
    const o = st.owners || { games: [], apps: [] };
    const block = (title, items, icon, empty) => {
      if (!items.length) return `<div class="lsec">${title}</div><div class="empty small">${empty}</div>`;
      const max = items[0].size;
      return `<div class="lsec">${title}<span class="num">${bytes(items.reduce((a, x) => a + x.size, 0))}</span></div>` + items.map((g, i) => `
        <div class="lrow click${land(i)}" data-id="${g.id}" data-path="${esc(g.path)}"><span class="ic ${icon === 'game' ? 'game' : 'dir'}">${ICON[icon]}</span>
        <span class="nm">${esc(g.label)}${g.source ? `<small>${esc(g.source)}</small>` : ''}</span>
        <div class="bar"><i style="width:${((g.size / max) * 100).toFixed(1)}%;background:${icon === 'game' ? 'var(--lilac)' : 'var(--blue)'}"></i></div>
        <span class="sz num">${bytes(g.size)}</span><span class="pct">${g.age_days > 180 ? `<span class="badge off" title="Odvtedy sa nezmenil žiadny súbor">${age(g.age_days)}</span>` : ''}</span>
        <span><button class="btn icon ghost rev" title="Otvoriť v Prieskumníkovi">${ICON.reveal}</button></span></div>`).join('');
    };
    box.innerHTML = block('Hry', o.games, 'game', 'Na tomto disku som nenašiel hry zo Steamu, Epicu, Xboxu, GOG, Riotu, Ubisoftu ani EA.') +
      block('Programy', o.apps.slice(0, 30), 'app', 'Žiadne programy v Program Files.') +
      '<div class="note" style="padding:0 16px 10px">Hra, pri ktorej sa dlho nič nezmenilo, sa zrejme ani neaktualizovala, takže ju asi nehráš. Odinštaluješ ju v Programoch.</div>';
    $$('.lrow[data-id]', box).forEach((r) => (r.onclick = () => openNode(+r.dataset.id, { keepTab: false })));
    bindReveal(box);
  } else if (st.tab === 'files') {
    if (!st.top.length) { box.innerHTML = `<div class="empty">${ICON.file}Žiadne veľké súbory.</div>`; return; }
    box.innerHTML = st.top.map((f, i) => fileRow(f.path, f.size, st.top[0].size, animate ? i : 99)).join('');
    bindReveal(box); bindTrash(box);
  } else if (st.tab === 'old') {
    const inst = st.old.filter((o) => o.reason === 'installer'), old = st.old.filter((o) => o.reason === 'old');
    if (!st.old.length) { box.innerHTML = `<div class="empty">${ICON.check}Nenašiel som nič starého ani zabudnutého.</div>`; return; }
    const max = st.old[0].size;
    let i = 0;
    box.innerHTML =
      (inst.length ? `<div class="lsec">Inštalačky a archívy v Stiahnutých<span class="num">${bytes(inst.reduce((a, x) => a + x.size, 0))}</span></div>
        <div class="lhint">Program je už nainštalovaný, inštalačku väčšinou netreba. Archív skontroluj, či ho máš rozbalený.</div>` +
        inst.map((o) => fileRow(o.path, o.size, max, animate ? i++ : 99, age(o.age_days))).join('') : '') +
      (old.length ? `<div class="lsec">Veľké súbory, na ktoré si dlho nesiahol<span class="num">${bytes(old.reduce((a, x) => a + x.size, 0))}</span></div>
        <div class="lhint">Nezmenené viac ako rok. Neznamená to, že sú zbytočné: skontroluj, či ich ešte potrebuješ, prípadne ich presuň na iný disk.</div>` +
        old.map((o) => fileRow(o.path, o.size, max, animate ? i++ : 99, age(o.age_days))).join('') : '');
    bindReveal(box); bindTrash(box);
  } else if (st.tab === 'dupes') {
    renderDupes(box, animate);
  } else if (st.tab === 'growth') {
    const g = st.growth;
    if (!g || !g.since) { box.innerHTML = `<div class="empty">${ICON.clock}Toto je prvý sken tohto disku. Pri ďalšom skene ti ukážem, čo odvtedy narástlo.</div>`; return; }
    const d = g.total_after - g.total_before;
    const max = Math.max(1, ...g.items.map((x) => Math.abs(x.delta)));
    box.innerHTML = `<div class="cache"><div><div class="t">Od skenu ${new Date(g.since * 1000).toLocaleDateString(LOCALE, { day: 'numeric', month: 'long' })}: ${d >= 0 ? '+' : '−'}${bytes(Math.abs(d))}</div>
      <div class="h">Priečinky, ktoré sa zmenili aspoň o 256 MB. Ukazujem tie najhlbšie, ktoré zmenu vysvetľujú.</div></div></div>` +
      (g.items.length ? g.items.map((x, i) => `<div class="lrow path${land(i)}" data-path="${esc(x.path)}"><span class="ic ${x.delta > 0 ? 'grow' : 'shrink'}">${x.delta > 0 ? '▲' : '▼'}</span>
        <span class="nm">${esc(splitPath(x.path)[0])} <span class="dim">${esc(splitPath(x.path)[1])}</span></span>
        <div class="bar"><i style="width:${((Math.abs(x.delta) / max) * 100).toFixed(1)}%;background:${x.delta > 0 ? 'var(--amber)' : 'var(--mint)'}"></i></div>
        <span class="sz num ${x.delta > 0 ? 'up' : 'down'}">${x.delta > 0 ? '+' : '−'}${bytes(Math.abs(x.delta))}</span><span class="pct num">${bytes(x.after)}</span>
        <span><button class="btn icon ghost rev" title="Otvoriť v Prieskumníkovi">${ICON.reveal}</button></span></div>`).join('') : '<div class="empty">Nič výrazné sa nezmenilo.</div>');
    bindReveal(box);
  } else {
    if (!st.caches.length) { box.innerHTML = `<div class="empty">${ICON.check}Nenašiel som žiadnu známu cache, ktorá by sa oplatila mazať.</div>`; return; }
    const total = st.caches.reduce((a, c) => a + c.size, 0);
    const safe = st.caches.filter((c) => c.how === 'contents');
    const safeTotal = safe.reduce((a, c) => a + c.size, 0);
    const btn = (c, i) => c.how === 'contents' || c.how === 'careful' ? `<button class="btn small ${c.how === 'careful' ? '' : 'primary'} clean" data-i="${i}">Vyčistiť</button>`
      : c.how === 'bin' ? `<button class="btn small primary clean" data-i="${i}">Vysypať</button>` : `<button class="btn small clean" data-i="${i}">Odstrániť</button>`;
    box.innerHTML = `<div class="cache" style="padding-bottom:6px"><div><div class="t">Spolu sa dá uvoľniť ${bytes(total)}</div>
      <div class="h">Cache sa maže natrvalo, appky si ju vytvoria znova. Súbory, ktoré sa práve používajú, preskočím.</div></div>
      ${safe.length ? `<button class="btn primary" id="cleanAll">${ICON.broom}Vyčistiť bezpečné (${bytes(safeTotal)})</button>` : ''}</div>` +
      st.caches.map((c, i) => `<div class="cache${land(i)}" data-i="${i}"><div><div class="t">${esc(c.label)}${c.how === 'careful' || c.how === 'windows' ? '<span class="badge lv-amber">Zváž</span>' : ''}</div><div class="p">${esc(c.path)}</div><div class="h">${esc(c.hint)}</div></div>
        <span class="num">${bytes(c.size)}</span>${btn(c, i)}<button class="btn icon ghost rv" title="Otvoriť v Prieskumníkovi">${ICON.reveal}</button></div>`).join('');
    $$('.cache[data-i] .rv', box).forEach((b) => (b.onclick = () => reveal(st.caches[+b.closest('.cache').dataset.i].path)));
    const confirmClean = (list) => {
      const careful = list.filter((c) => c.how === 'careful' || c.how === 'windows');
      const m = modal(`<h3>Vyčistiť ${list.length > 1 ? `${list.length} položiek` : esc(list[0].label)}?</h3>
        <div class="mlist">${list.map((c) => `<div class="mrow"><span></span><div><b>${esc(c.label)}</b><span>${esc(c.path)}</span></div><span class="num">${bytes(c.size)}</span></div>`).join('')}</div>
        ${careful.length ? `<p class="mnote">${ICON.warn}${esc(careful[0].hint)}</p>` : '<p class="mp">Cache sa zmaže natrvalo, appky si ju vytvoria znova. Ak niektorá appka beží, jej súbory preskočím.</p>'}
        <div class="mact"><button class="btn" data-close>Zrušiť</button><button class="btn danger" id="clGo">Vyčistiť</button></div>`);
      $('#clGo', m).onclick = () => { closeModal(); cleanItems(list.map((c) => ({ kind: c.how === 'bin' ? 'bin' : c.how === 'windows' ? 'windows_old' : 'cache', path: c.path, label: c.label }))); };
    };
    $$('.cache[data-i] .clean', box).forEach((b) => (b.onclick = () => confirmClean([st.caches[+b.dataset.i]])));
    if ($('#cleanAll')) $('#cleanAll').onclick = () => confirmClean(safe);
  }
}

async function runSearch(q) {
  st.query = q.trim();
  $('#sclear').hidden = !st.query;
  if (!st.query) { st.results = null; renderList(true); return; }
  st.results = await invoke('storage_search', { query: st.query });
  renderList(true);
}
function clearSearch(rerender = true) {
  if (!st.results && !st.query) return;
  st.query = '';
  st.results = null;
  const i = $('#ssearch');
  if (i) i.value = '';
  if ($('#sclear')) $('#sclear').hidden = true;
  if (rerender) renderList(true);
}

views.storage = {
  async enter() {
    if (!st.status) {
      await loadDrives();
      st.status = await invoke('storage_status');
      if (st.status.phase === 'scanning' || st.status.phase === 'done') pollScan();
      else renderStorage();
    } else if (st.listing) {
      requestAnimationFrame(() => { placeSeg('#stab'); drawTreemap(); });
    }
  },
};

/* ========================================================== PROCESSES */
const pr = { snap: null, timer: null, sort: 'ram', filter: 'all', q: '', open: new Set() };
const FILTERS = [
  ['all', 'Všetko', () => true],
  ['rgb', 'Výrobcovské RGB', (g) => g.verdict === 'rgb'],
  ['optional', 'Dá sa vypnúť', (g) => g.verdict === 'optional'],
  ['peripheral', 'Periférie', (g) => g.verdict === 'peripheral'],
  ['system', 'Windows', (g) => g.verdict === 'system'],
];
seg($('#psort'), (k) => { pr.sort = k; renderProcs(); });
$('#psearch').addEventListener('input', (e) => { pr.q = e.target.value.trim().toLowerCase(); renderProcs(); });

async function pollProcs() {
  clearTimeout(pr.timer);
  try { pr.snap = await invoke('procs_snapshot'); } catch (e) { console.error(e); }
  renderProcs();
  if (current === 'procs' && !document.hidden && !idle.running) pr.timer = setTimeout(pollProcs, 2000);
}

function renderProcs() {
  const s = pr.snap;
  if (!s) return;
  const procCount = s.groups.reduce((a, g) => a + g.procs.length, 0);
  $('#sCpu').textContent = `${sk(s.cpu_total, 0)} %`;
  $('#sCpuBar').className = `bar ${s.cpu_total > 80 ? 'rec' : s.cpu_total > 50 ? 'amber' : 'mint'}`;
  $('#sCpuBar i').style.width = `${s.cpu_total}%`;
  const rp = s.ram_total ? s.ram_used / s.ram_total : 0;
  $('#sRam').innerHTML = `${bytes(s.ram_used)}<small>z ${bytes(s.ram_total)}</small>`;
  $('#sRamBar').className = `bar ${rp > 0.9 ? 'rec' : rp > 0.75 ? 'amber' : 'mint'}`;
  $('#sRamBar i').style.width = `${(rp * 100).toFixed(1)}%`;
  $('#sCount').textContent = sk(procCount);
  const rgb = s.groups.filter((g) => g.verdict === 'rgb');
  $('#sRgb').innerHTML = rgb.length ? `${bytes(rgb.reduce((a, g) => a + g.ram, 0))}<small>${rgb.length} ${plural(rgb.length, 'appka', 'appky', 'appiek')}</small>` : 'žiadne';

  $('#pchips').innerHTML = FILTERS.map(([k, label, f]) => {
    const n = s.groups.filter(f).length;
    return k !== 'all' && !n ? '' : `<button class="chip ${pr.filter === k ? 'on' : ''}" data-k="${k}">${label}<span class="n">${n}</span></button>`;
  }).join('');
  $$('#pchips .chip').forEach((c) => (c.onclick = () => { pr.filter = c.dataset.k; renderProcs(); }));

  const f = (FILTERS.find((x) => x[0] === pr.filter) || FILTERS[0])[2];
  const key = { ram: (g) => g.ram, cpu: (g) => g.cpu, io: (g) => g.io_bps }[pr.sort];
  const groups = s.groups
    .filter(f)
    .filter((g) => !pr.q || g.name.toLowerCase().includes(pr.q) || g.procs.some((p) => p.exe.toLowerCase().includes(pr.q)))
    .sort((a, b) => key(b) - key(a) || b.ram - a.ram);

  $('#plist').innerHTML = groups.map((g) => {
    const open = pr.open.has(g.key);
    const n = g.procs.length;
    const killable = g.verdict !== 'system' && g.key !== 'WhatsInside';
    const procs = g.procs.slice(0, 40).map((p) => `<div class="proc"><div><div>${esc(p.exe)} <span style="color:var(--faint)">· ${p.pid}</span>${killable ? `<button class="btn small ghost kill" data-pid="${p.pid}" data-exe="${esc(p.exe)}">Ukončiť</button>` : ''}</div>${p.path ? `<div class="path">${esc(p.path)}</div>` : ''}${netLine(p.pid)}${p.services?.length ? `<div class="svcs">Služby: ${p.services.map(esc).join(', ')}</div>` : ''}</div>
      <span class="r">${p.cpu >= 0.1 ? `${sk(p.cpu, 1)} %` : '–'}</span><span class="r">${p.ram ? bytes(p.ram) : '?'}</span><span class="r">${rate(p.io_bps)}</span></div>`).join('');
    const auto = autoOf(g);
    return `<div class="pgroup ${open ? 'open' : ''}" data-key="${esc(g.key)}">
      <div class="prow"><div class="who"><svg class="chev" viewBox="0 0 12 12"><path d="M4.5 2.5L8 6l-3.5 3.5"/></svg><span class="gicon v-${g.verdict}">${ICON[procIcon(g)]}</span><span class="nm">${esc(g.name)}</span>${g.verdict === 'system' ? '' : badge(g.verdict)}${riskBadge(g)}${auto ? `<span class="badge auto" data-tip="Spúšťa sa so systémom: ${esc(auto.when)} (${esc(auto.source)})">${ICON.rocket}So systémom</span>` : ''}${n > 1 ? `<span class="cnt">${n} ${plural(n, 'proces', 'procesy', 'procesov')}</span>` : ''}</div>
      <span></span><span class="r ${g.cpu >= 10 ? 'hot' : g.cpu < 0.1 ? 'dim' : ''}">${g.cpu >= 0.1 ? `${sk(g.cpu, 1)} %` : '–'}</span>
      <span class="r">${g.ram ? bytes(g.ram) : '?'}</span><span class="r ${g.io_bps < 1024 ? 'dim' : ''}">${rate(g.io_bps)}</span></div>
      <div class="pdetail">${g.about ? `<div class="about">${esc(g.about)}</div>` : ''}${killable || auto ? `<div class="gact">${killable ? `<button class="btn small killall">Ukončiť${n > 1 ? ` všetky (${n})` : ''}</button>` : ''}${auto ? '<button class="btn small ghost toauto">Vypnúť zo spúšťania…</button>' : ''}</div>` : ''}${procs}${n > 40 ? `<div class="proc">… a ďalších ${n - 40}</div>` : ''}</div></div>`;
  }).join('') || '<div class="empty">Nič také nebeží.</div>';
  $$('#plist .prow').forEach((r) => (r.onclick = () => {
    const g = r.parentElement, k = g.dataset.key;
    pr.open.has(k) ? pr.open.delete(k) : pr.open.add(k);
    g.classList.toggle('open');
  }));
  const groupOf = (el) => s.groups.find((g) => g.key === el.closest('.pgroup').dataset.key);
  $$('#plist .kill').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); killProcs([{ pid: +b.dataset.pid, exe: b.dataset.exe }], b.dataset.exe); }));
  $$('#plist .killall').forEach((b) => (b.onclick = () => { const g = groupOf(b); killProcs(g.procs.map((p) => ({ pid: p.pid, exe: p.exe })), g.name); }));
  $$('#plist .toauto').forEach((b) => (b.onclick = () => { const name = groupOf(b).name; su.q = name.toLowerCase(); su.kind = 'all'; $('#startupSearch').value = name; setView('startup'); }));
  bindTips($('#plist'));
}

/** Icon for a process group: Windows, game, lights, peripherals or app. */
function procIcon(g) {
  if (g.key === 'windows') return 'win';
  if (g.procs.some((p) => /\\(steamapps\\common|epic games|xboxgames|riot games|battle\.net|world of warcraft|call of duty)\\/i.test(p.path || ''))) return 'game';
  return { rgb: 'sparkle', peripheral: 'mouse', needed: 'shield', system: 'win' }[g.verdict] || 'app';
}

/** The enabled autostart entry a process group comes from, if any. */
function autoOf(g) {
  if (!startupItems) return null;
  const exes = new Set(g.procs.map((p) => p.exe.toLowerCase()));
  return startupItems.find((i) => i.enabled && i.verdict !== 'system' && ((i.exe && exes.has(i.exe)) || (i.app && i.app === g.name))) || null;
}

function killProcs(list, name) {
  const m = modal(`<h3>Ukončiť ${esc(name)}?</h3>
    <p class="mp">Neuložená práca v ${list.length > 1 ? 'týchto procesoch' : 'tomto procese'} sa stratí. Ak sa appka spúšťa so systémom, po reštarte sa znova zapne.</p>
    <div class="mact"><button class="btn" data-close>Zrušiť</button><button class="btn danger" id="killGo">Ukončiť</button></div>`);
  $('#killGo', m).onclick = async () => {
    closeModal();
    const res = await invoke('actions_apply', { restore: wantRestore(), actions: list.map((p) => ({ op: 'kill', pid: p.pid, exe: p.exe })) }).catch((e) => list.map(() => ({ ok: false, error: String(e) })));
    const ok = res.filter((r) => r.ok).length, bad = res.find((r) => !r.ok);
    if (ok) toast(`Ukončené: ${ok}`);
    if (bad) toast(bad.error || 'Nepodarilo sa.', 'err');
    pollProcs();
  };
}

$('#idleBtn').onclick = () => idleCheck(0.5);
$('#idleLong').onclick = () => idleCheck(5);
views.procs = {
  enter(filter) {
    if (filter) pr.filter = filter;
    placeSeg('#psort');
    safetyEnter();
    if (!startupItems) invoke('autostart_list').then((x) => { startupItems = x; renderProcs(); }).catch(() => {});
    pollProcs().then(() => { clearTimeout(pr.timer); pr.timer = setTimeout(pollProcs, 600); });
  },
  leave() { clearTimeout(pr.timer); },
  visible(v) { if (v && current === 'procs') pollProcs(); else clearTimeout(pr.timer); },
};

/* ========================================================== STARTUP */
const SECTIONS = [
  ['rgb', 'Výrobcovské RGB appky', 'Ak ich vypneš, svetlá sa môžu po reštarte vrátiť na predvolené farby. Doska si väčšinou pamätá posledný efekt, grafika a vetráky nie vždy.'],
  ['optional', 'Netreba spúšťať so systémom', 'Keď ich budeš potrebovať, jednoducho ich otvoríš.'],
  ['peripheral', 'Periférie', 'Ak má myš alebo klávesnica profil uložený v sebe, appka nemusí bežať stále.'],
  ['unknown', 'Ostatné', 'Tieto nepoznám. Pozri si cestu k programu, väčšinou prezradí, čo to je.'],
  ['needed', 'Potrebné', null],
  ['system', 'Súčasti Windowsu', null],
];
const KINDS = [
  ['all', 'Všetko', () => true],
  ['apps', 'Appky', (i) => i.kind === 'run' || i.kind === 'folder'],
  ['task', 'Naplánované úlohy', (i) => i.kind === 'task'],
  ['service', 'Služby', (i) => i.kind === 'service'],
  ['other', 'Iné', (i) => i.kind === 'runonce' || i.kind === 'winlogon'],
];
const su = { kind: 'all', showSystem: false, q: '', busy: new Set() };
let startupItems = null;
let changesLog = [];

async function loadStartup() {
  if (!startupItems) $('#startupBody').innerHTML = '<div class="card empty">Prechádzam register, naplánované úlohy a služby…</div>';
  [startupItems, changesLog] = await Promise.all([invoke('autostart_list'), invoke('changes_list').catch(() => [])]);
  renderStartup();
}

/** What we suggest to switch off: optional things, not Windows "maybe" ones. */
const recommended = (i) => i.enabled && i.toggle && i.verdict === 'optional' && (!i.advice || i.advice === 'off');

const SHIELD = '<svg class="shield" viewBox="0 0 16 16"><path d="M8 1.6l5 2v4c0 3.2-2.1 5.7-5 6.8-2.9-1.1-5-3.6-5-6.8v-4z"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 16 16"><path d="M2 2l12 12M6.6 6.7a2 2 0 0 0 2.7 2.7M4.3 4.5C2.9 5.4 1.9 6.7 1.5 8c1 2.9 3.6 4.8 6.5 4.8 1.2 0 2.4-.3 3.4-.9M7 3.3c.3 0 .7-.1 1-.1 2.9 0 5.5 1.9 6.5 4.8-.3.9-.8 1.7-1.4 2.4"/></svg>';

function startupRow(i) {
  const busy = su.busy.has(i.id);
  const adv = i.advice === 'maybe' ? '<span class="badge maybe">Záleží, čo používaš</span>' : i.advice === 'keep' ? '<span class="badge needed">Nechaj</span>' : '';
  const kindIcon = { run: 'rocket', folder: 'dir', task: 'clock', service: 'gear', runonce: 'restart', winlogon: 'warn' }[i.kind] || 'app';
  return `<div class="arow srow withicon v-${i.verdict} ${i.enabled ? '' : 'isoff'}" data-id="${esc(i.id)}">
    <span class="ricon" data-tip="${esc({ run: 'Run kľúč v registri', folder: 'Priečinok Po spustení', task: 'Naplánovaná úloha', service: 'Služba', runonce: 'RunOnce', winlogon: 'Winlogon' }[i.kind] || '')}">${ICON[kindIcon]}</span>
    <div style="min-width:0">
      <div class="t">${esc(i.app || i.name)}${i.app && i.app !== i.name ? `<span class="sub">${esc(i.name)}</span>` : ''}
        ${i.hidden ? `<span class="badge ghost" data-tip="Správca úloh túto položku v zozname Aplikácie pri spustení neukazuje.">${EYE_OFF}Skryté</span>` : ''}
        ${i.running === true ? '<span class="badge on">Beží</span>' : ''}${adv}
        ${recommended(i) ? '<span class="badge optional">Odporúčam vypnúť</span>' : ''}</div>
      ${i.about ? `<div class="a">${esc(i.about)}</div>` : ''}
      <div class="meta"><span>${esc(i.when)}</span><span>·</span><span>${esc(i.source)}</span></div>
      <div class="c" title="${esc(i.command)}">${esc(i.command)}</div>
    </div>
    <div class="sw">
      ${i.toggle ? `${i.needs_admin ? `<span data-tip="Zmena si vypýta povolenie správcu (UAC).">${SHIELD}</span>` : ''}
        <label class="switch ${busy ? 'busy' : ''}"><input type="checkbox" ${i.enabled ? 'checked' : ''} ${busy ? 'disabled' : ''}><i></i></label>`
        : '<span class="na" data-tip="Toto sa nedá vypnúť prepínačom.">–</span>'}
    </div></div>`;
}

function renderStartup() {
  const items = startupItems || [];
  const rec = items.filter(recommended);
  $('#startupCount').textContent = rec.length || '';
  const on = items.filter((i) => i.enabled);
  const hidden = on.filter((i) => i.hidden && i.verdict !== 'system');
  const pending = changesLog.filter((c) => !c.undone).length;
  $('#changesBtn').innerHTML = `${ICON.clock}Zmeny${pending ? `<span class="pill">${pending}</span>` : ''}`;

  const kf = (KINDS.find((k) => k[0] === su.kind) || KINDS[0])[2];
  const q = su.q;
  const shown = items.filter(kf).filter((i) => !q || `${i.app || ''} ${i.name} ${i.command} ${i.source}`.toLowerCase().includes(q));
  const sysCount = shown.filter((i) => i.verdict === 'system').length;

  $('#startupBody').innerHTML = `
    <div class="stats">
      <div class="card stat"><div class="k">Spúšťa sa so systémom</div><div class="v num">${sk(on.length)}</div></div>
      <div class="card stat"><div class="k">Nevidno v Správcovi úloh</div><div class="v num">${sk(hidden.length)}<small>bez Windowsu</small></div></div>
      <div class="card stat"><div class="k">Odporúčam vypnúť</div><div class="v num">${sk(rec.length)}</div></div>
      <div class="card stat"><div class="k">Vypnuté</div><div class="v num">${sk(items.length - on.length)}</div></div>
    </div>
    ${rec.length ? `<div class="card recbar"><div>${ICON.rocket}<div><b>${rec.length} ${plural(rec.length, 'vec sa spúšťa', 'veci sa spúšťajú', 'vecí sa spúšťa')} zbytočne.</b><span>Pozrieš si zoznam, vyberieš a vypneš naraz. Všetko sa dá vrátiť.</span></div></div>
      <button class="btn primary" id="recBtn">Vybrať a vypnúť</button></div>` : ''}
    <div class="chips">${KINDS.map(([k, l, f]) => { const n = items.filter(f).filter((i) => su.showSystem || i.verdict !== 'system').length; return k !== 'all' && !n ? '' : `<button class="chip ${su.kind === k ? 'on' : ''}" data-k="${k}">${l}<span class="n">${n}</span></button>`; }).join('')}
      <label class="swl"><span>Ukázať súčasti Windowsu (${sk(sysCount)})</span><label class="switch"><input type="checkbox" id="showSys" ${su.showSystem ? 'checked' : ''}><i></i></label></label></div>
    ${SECTIONS.map(([v, title, hint]) => {
      if (v === 'system' && !su.showSystem) return '';
      const list = shown.filter((i) => i.verdict === v);
      if (!list.length) return '';
      return `<h2>${title}<span class="hcount">${list.length}</span></h2>${hint ? `<div class="hint">${hint}</div>` : ''}<div class="card list">${list.map(startupRow).join('')}</div>`;
    }).join('') || '<div class="card empty">Nič také sa nespúšťa.</div>'}`;

  $$('#startupBody .chip').forEach((c) => (c.onclick = () => { su.kind = c.dataset.k; renderStartup(); }));
  $('#showSys').onchange = (e) => { su.showSystem = e.target.checked; renderStartup(); };
  if ($('#recBtn')) $('#recBtn').onclick = openRecommend;
  $$('#startupBody .srow').forEach((row) => {
    const cb = $('input[type=checkbox]', row);
    if (cb) cb.onchange = () => toggleItems([items.find((i) => i.id === row.dataset.id)], cb.checked);
  });
  bindTips($('#startupBody'));
}

/** Switches items on/off. One UAC prompt for everything that needs admin. */
async function toggleItems(list, enable) {
  list = list.filter((i) => i && i.toggle);
  if (!list.length) return;
  list.forEach((i) => su.busy.add(i.id));
  renderStartup();
  let res = [];
  try {
    res = await invoke('actions_apply', { restore: wantRestore(), actions: list.map((i) => ({ op: 'startup', id: i.id, name: i.app || i.name, toggle: i.toggle, enable })) });
  } catch (e) { res = list.map(() => ({ ok: false, error: String(e) })); }
  list.forEach((i) => su.busy.delete(i.id));
  const ok = res.filter((r) => r.ok).length, bad = res.filter((r) => !r.ok);
  if (ok) toast(enable ? `Zapnuté: ${ok}` : `Vypnuté: ${ok}. Prejaví sa pri ďalšom štarte.`);
  if (bad.length) toast(bad[0].error || 'Nepodarilo sa.', 'err');
  await loadStartup();
  helperDirty = true;
}

function openRecommend() {
  const rec = (startupItems || []).filter(recommended);
  const m = modal(`<h3>Vypnúť zo spúšťania</h3>
    <p class="mp">Nič sa nemaže. Položky sa len prestanú spúšťať so systémom a v Zmenách ich jedným klikom vrátiš.</p>
    <div class="mlist">${rec.map((i, k) => `<label class="mrow"><input type="checkbox" data-k="${k}" ${i.verdict === 'rgb' ? '' : 'checked'}>
      <div><b>${esc(i.app || i.name)}</b>${i.hidden ? ' <span class="badge ghost">Skryté</span>' : ''}<span>${esc(i.when)} · ${esc(i.source)}</span></div>${i.needs_admin ? SHIELD : ''}</label>`).join('')}</div>
    ${rec.some((i) => i.needs_admin) ? `<p class="mnote">${SHIELD}Pri službách a položkách pre všetkých používateľov sa raz objaví okno UAC.</p>` : ''}
    <div class="mact"><button class="btn" data-close>Zrušiť</button><button class="btn primary" id="recGo">Vypnúť vybrané</button></div>`);
  const count = () => { const n = $$('input:checked', m).length; $('#recGo', m).textContent = n ? `Vypnúť vybrané (${n})` : 'Vypnúť vybrané'; $('#recGo', m).disabled = !n; };
  $$('input', m).forEach((c) => (c.onchange = count));
  count();
  $('#recGo', m).onclick = () => {
    const pick = $$('input:checked', m).map((c) => rec[+c.dataset.k]);
    closeModal();
    toggleItems(pick, false);
  };
}

$('#startupRefresh').onclick = loadStartup;
$('#changesBtn').onclick = () => setView('history');
$('#startupSearch').addEventListener('input', debounce((e) => { su.q = e.target.value.trim().toLowerCase(); renderStartup(); }, 120));
views.startup = { enter() { loadStartup(); } };

/* ---------------------------------------------------------- modal + tips */
function modal(html) {
  closeModal();
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `<div class="modal" role="dialog">${html}</div>`;
  document.body.appendChild(back);
  back.onclick = (e) => { if (e.target === back || e.target.closest('[data-close]')) closeModal(); };
  return $('.modal', back);
}
function closeModal() { $$('.modal-back').forEach((b) => b.remove()); }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
function bindTips(root) {
  $$('[data-tip]', root).forEach((el) => {
    el.onmousemove = (e) => showTip(esc(el.dataset.tip), e.clientX, e.clientY);
    el.onmouseleave = hideTip;
  });
}

/* ========================================================== PERFORMANCE */
const DGPU = /nvidia|geforce|quadro|radeon\s*(rx|pro)|radeon\s*\d{3,4}|arc\s*a\d|arc\s*b\d/i;
const IGPU = /intel.*(uhd|iris|hd graphics)|radeon\(tm\)\s*graphics|^amd radeon graphics|radeon\s*\d{3}m|vega\s*\d+ graphics/i;
let displays = null, tweakStates = null;

function monthsSince(driverDate) {
  const m = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(driverDate || '');
  if (!m) return null;
  const d = new Date(+m[3], +m[1] - 1, +m[2]);
  return Math.floor((Date.now() - d) / (30.4 * 864e5));
}

/** Hardware checks that matter on any PC. Returns tips (helper format) and ok lines. */
function hwChecks(specs, displays, facts) {
  const tips = [], ok = [];
  if (!specs) return { tips, ok };
  const mods = specs.ram_modules || [];

  // RAM below its rated (XMP/EXPO) speed
  const slow = mods.filter((m) => m.rated_speed && m.configured_speed && m.configured_speed < m.rated_speed - 150);
  if (slow.length) {
    const m = slow[0];
    tips.push({ level: 'high', icon: 'ram', key: 'xmp', title: `RAM beží na ${sk(m.configured_speed)} MT/s, ale je predávaná ako ${sk(m.rated_speed)} MT/s`,
      text: 'Pamäť sa bez zapnutia profilu v BIOSe spustí na bezpečnej základnej rýchlosti. V hrách, kde brzdí procesor, býva rozdiel 5–15 %. Rýchlosť odhadujem z označenia modulu, ak si ju znížil zámerne kvôli stabilite, ignoruj to.',
      list: slow.map((x) => [`${x.slot || 'Modul'} · ${x.part}`, `${sk(x.configured_speed)} / ${sk(x.rated_speed)} MT/s`]),
      steps: ['Reštartuj PC a stláčaj Delete (alebo F2), otvorí sa BIOS.', 'Zapni profil pamäte: XMP (Intel), EXPO alebo DOCP (AMD). Býva v sekcii pamäte alebo pretaktovania, niektorí výrobcovia ho volajú inak (napr. A-XMP).', 'Ulož (F10). Prvý štart môže trvať dlhšie, pamäť sa „trénuje“.'] });
  } else if (mods.some((m) => m.rated_speed && m.configured_speed)) {
    ok.push(`RAM beží na plnej rýchlosti (${sk(mods[0].configured_speed)} MT/s)`);
  }

  // Single channel
  if (mods.length === 1) {
    tips.push({ level: 'mid', icon: 'ram', key: 'channel', title: 'Máš len jeden modul RAM, beží v jednom kanáli',
      text: 'Pamäť má polovičnú priepustnosť. Druhý rovnaký modul často pridá v hrách 10–20 %, pri integrovanej grafike aj viac. Pri notebooku s pamäťou napevno to ale nezmeníš.',
      steps: ['Dokúp rovnaký modul (rovnaké označenie, ' + (mods[0].part || 'pozri v Hardvéri') + ').', 'Podľa manuálu dosky ho daj do druhého kanála, väčšinou sloty A2 a B2.'] });
  } else if (mods.length >= 2) {
    const ch = mods.map((m) => m.channel);
    if (ch.every(Boolean) && new Set(ch).size === 1) {
      tips.push({ level: 'mid', icon: 'ram', key: 'channel', title: 'Moduly RAM sú v rovnakom kanáli',
        text: 'Podľa názvov slotov sú oba moduly v tom istom kanáli, takže pamäť beží len jednokanálovo.',
        list: mods.map((m) => [m.slot, `${sk(m.size_mb / 1024)} GB`]),
        steps: ['Pozri manuál dosky, ktoré sloty použiť pre dva moduly (väčšinou A2 a B2).'] });
    } else if (ch.every(Boolean)) ok.push('RAM beží vo viacerých kanáloch');
  }

  // Monitors
  for (const d of displays || []) {
    const name = `${d.width}×${d.height}`;
    if (d.max_hz > d.hz + 5) {
      tips.push({ level: 'high', icon: 'monitor', key: 'hz', title: `Monitor beží na ${d.hz} Hz, ale vie ${d.max_hz} Hz`,
        text: `Displej ${name} máš nastavený na nižšiu obnovovaciu frekvenciu, než zvláda. Obraz je trhanejší a myš má väčšie oneskorenie. Častá chyba pri novom monitore.`,
        steps: ['Nastavenia → Systém → Obrazovka → Rozšírené nastavenia obrazovky.', `Pri „Zvoliť obnovovaciu frekvenciu“ vyber ${d.max_hz} Hz.`, 'Ak tam vyššia nie je, použi DisplayPort alebo kvalitnejší HDMI kábel.'] });
    } else if (d.hz > 0) ok.push(`Monitor ${name} beží na plných ${d.hz} Hz`);
  }

  // Monitor plugged into the motherboard while a graphics card is installed (desktops only)
  const hasDgpu = (specs.gpus || []).some((g) => DGPU.test(g.name));
  const onIgpu = (displays || []).filter((d) => IGPU.test(d.adapter) && !DGPU.test(d.adapter));
  if (hasDgpu && onIgpu.length && !facts?.has_battery) {
    tips.push({ level: 'high', icon: 'gpu', key: 'cable', title: 'Monitor je zapojený do základnej dosky, nie do grafiky',
      text: `${onIgpu.length > 1 ? 'Niektoré monitory idú' : 'Monitor ide'} cez grafiku v procesore (${onIgpu[0].adapter}). Hry potom bežia pomalšie alebo s oneskorením, hoci máš výkonnú grafickú kartu.`,
      steps: ['Prepoj kábel monitora do portu na grafickej karte. Je nižšie na zadnej strane PC, porty sú v rade vodorovne.', 'Porty hore pri USB patria základnej doske, tie nepoužívaj.'] });
  } else if (hasDgpu && (displays || []).length) ok.push('Monitor je zapojený do grafickej karty');

  // Memory integrity (HVCI): costs more on CPUs without hardware support for it
  if (facts?.hvci) {
    const old = /ryzen\s*[3579]\s*[12]\d{3}|i[3579]-[2-6]\d{3}\b/i.test(specs.cpu || '');
    tips.push({ level: old ? 'high' : 'low', icon: 'warn', key: 'hvci', title: 'Integrita pamäte (HVCI) je zapnutá',
      text: old ? 'Tvoj procesor nemá hardvérovú podporu, ktorú táto funkcia využíva, takže ju Windows emuluje. V hrách to stojí viac ako na nových PC, často 10 % a viac. Je to bezpečnostná funkcia, takže vypnutie je výmena bezpečnosti za výkon.'
        : 'Bezpečnostná funkcia Windowsu, ktorá v hrách berie zhruba 5 % výkonu. Je to výmena bezpečnosti za výkon, rozhodni sa sám.',
      steps: ['Vypneš ju vo Výkone v Úpravách systému (Hry), alebo v Zabezpečení Windows → Zabezpečenie zariadenia → Izolácia jadra.', 'Prejaví sa po reštarte.'] });
  }

  // Graphics card overheating during the last FPS measurement
  const hotRun = [...(gm.runs || [])].reverse().find((r) => r.gpu);
  if (hotRun && (hotRun.gpu.thermal_share > 0.05 || hotRun.gpu.temp_max >= 87)) {
    tips.push({ level: 'high', icon: 'gpu', key: 'thermal', title: `Grafika sa v hre prehrieva (${sk(hotRun.gpu.temp_max, 0)} °C)`,
      text: `Pri meraní ${hotRun.exe} sa ${sk(hotRun.gpu.thermal_share * 100, 0)} % času spomaľovala kvôli teplote. To sú FPS, ktoré ti berie prach alebo stará pasta, nie výkon karty.`,
      steps: ['Vyčisti prach z chladiča grafiky, filtrov a ventilátorov skrinky.', 'Skontroluj, či sa točia všetky ventilátory.', 'Pri karte staršej ako 3–4 roky pomôže výmena teplovodivej pasty.'] });
  }

  // Old GPU driver
  for (const g of (specs.gpus || []).filter((g) => DGPU.test(g.name))) {
    const mo = monthsSince(g.driver_date);
    if (mo == null) continue;
    const where = /nvidia|geforce|quadro/i.test(g.name) ? 'NVIDIA app alebo nvidia.com/drivers' : /radeon/i.test(g.name) ? 'AMD Software: Adrenalin Edition' : 'Intel Graphics Software';
    if (mo >= 6) {
      tips.push({ level: 'low', icon: 'gpu', key: 'driver', title: `Ovládač grafiky je ${mo} ${plural(mo, 'mesiac', 'mesiace', 'mesiacov')} starý`,
        text: `${g.name}, verzia ${g.driver_version || '?'}. Nové ovládače často prinášajú opravy a vyšší výkon v nových hrách.`,
        steps: [`Aktualizuj cez ${where}.`] });
    } else ok.push(`Ovládač grafiky je aktuálny (${g.driver_date.replace(/-/g, '. ')})`);
  }
  if (facts?.pagefile_off) {
    tips.push({ level: 'high', icon: 'ram', key: 'pagefile', title: 'Stránkovací súbor je vypnutý',
      text: 'Niekto ho vypol ako „optimalizáciu“. Keď dôjde pamäť, hry a appky bez neho padajú alebo hlásia nedostatok pamäte, aj keď máš RAM dosť. Výkon tým nezískaš.',
      steps: ['Štart → napíš „rozšírené nastavenia systému“ → Výkon → Nastavenie → Spresnenie → Virtuálna pamäť → Zmeniť.', 'Zaškrtni „Automaticky spravovať veľkosť stránkovacieho súboru“.', 'Potvrď a reštartuj.'] });
  }
  return { tips, ok };
}

const TWEAK_CATS = [
  ['responsive', 'Odozva systému'],
  ['games', 'Hry'],
  ['background', 'Na pozadí'],
  ['looks', 'Pre slabšie PC'],
];
const TWEAK_ICONS = { responsive: 'bolt', games: 'game', background: 'layers', looks: 'sparkle' };
const RECOMMENDED_TWEAKS = ['startup_delay', 'menu_delay', 'game_mode', 'hags', 'tips', 'windowed_opt'];
const PLACEBO = [
  ['Vypnutie Nagleho algoritmu a TCP úpravy', 'Hry posielajú dáta po svojom (väčšinou cez UDP), na ping to nemá vplyv.'],
  ['SystemResponsiveness a NetworkThrottlingIndex', 'Týkajú sa len starej služby na prehrávanie médií. Hry z toho nič nemajú.'],
  ['Win32PrioritySeparation a priority procesov', 'Plánovač Windowsu 10 a 11 rieši priority sám, zmena nemá merateľný efekt.'],
  ['Vypnutie HPET a dynamic tick (bcdedit)', 'Na moderných PC môže odozvu skôr zhoršiť.'],
  ['Čističe RAM', 'Voľná RAM je nevyužitá RAM. Windows si ju po vyčistení znova naplní a appky sa načítavajú pomalšie.'],
  ['Vypnutie stránkovacieho súboru', 'Niektoré hry a appky padajú, keď chýba, aj keď máš RAM dosť.'],
  ['Vypnutie SysMain (Superfetch)', 'Na SSD skoro bez efektu, skôr spomalí spúšťanie appiek.'],
  ['Plán „Ultimate Performance“', 'Oproti Vysokému výkonu na stolnom PC nič nepridá.'],
];

async function loadPerf() {
  const body = $('#perfBody');
  if (!tweakStates) body.innerHTML = scanCard('Kontrolujem hardvér a nastavenia', 'Pamäť, monitory, grafiku a nastavenia Windowsu.');
  const [f, sp, ds, tw] = await Promise.all([
    invoke('system_facts'), specs ? Promise.resolve(specs) : invoke('pc_specs'),
    invoke('displays_list').catch(() => []), invoke('tweaks_list'),
  ]);
  specs = sp; displays = ds; tweakStates = tw; perfFacts = f;
  renderPerf();
}
let perfFacts = null;

function tipCards(tips, store, opts = {}) {
  const level = { high: ['rec', 'Dôležité'], mid: ['amber', 'Odporúčam'], low: ['blue', 'Tip'] };
  return `<div class="tips">${tips.map((t, i) => {
    if (t.action) store[i] = t.action.run;
    const more = !!(t.list || t.steps);
    return `<div class="card tipcard land lvl-${t.level}${more ? ' more' : ''}${more && opts.open ? ' open' : ''}" style="--i:${Math.min(i, 12)}">
      <div class="ti">${ICON[t.icon] || ICON.check}</div>
      <div class="tb">
        <div class="tt"><span>${esc(t.title)}</span><span class="badge lv-${level[t.level][0]}">${level[t.level][1]}</span></div>
        <div class="tx">${esc(t.text)}</div>
        ${more ? `<div class="tmore"><div>
          ${t.list ? `<div class="tl">${t.list.map(([a, b]) => `<div><span>${esc(a)}</span><span class="num">${esc(b)}</span></div>`).join('')}</div>` : ''}
          ${t.steps ? `<ol class="ts">${t.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
        </div></div>` : ''}
      </div>
      <div class="tside">${t.action ? `<button class="btn small" data-a="${i}">${esc(t.action.label)}${ICON.arrow}</button>` : ''}${more ? `<button class="btn icon ghost tchev" title="Ako na to" aria-expanded="${!!opts.open}">${ICON.chev}</button>` : ''}</div>
    </div>`;
  }).join('')}</div>`;
}
/** Cards with steps open and close when clicked anywhere but a button. */
function bindTipCards(root) {
  $$('.tipcard.more', root).forEach((c) => {
    c.onclick = (e) => {
      if (e.target.closest('button:not(.tchev)') || getSelection().toString()) return;
      const open = c.classList.toggle('open');
      $('.tchev', c)?.setAttribute('aria-expanded', open);
    };
  });
}

const tweakBusy = new Set();
function renderPerf() {
  const hw = hwChecks(specs, displays, perfFacts);
  const tw = (tweakStates || []).filter((t) => t.available);
  const off = tw.filter((t) => !t.on && RECOMMENDED_TWEAKS.includes(t.key));
  $('#perfCount').textContent = hw.tips.filter((t) => t.level === 'high').length || '';
  const actions = [];
  $('#perfBody').innerHTML = `
    <h2>Kontrola hardvéru</h2>
    <div class="hint">Najväčšie rozdiely vo výkone bývajú v nastavení hardvéru, nie vo Windowse.</div>
    ${hw.tips.length ? tipCards(hw.tips, actions) : `<div class="card empty">${ICON.check}Hardvér je nastavený správne.</div>`}
    ${hw.ok.length ? `<div class="card oklist" style="margin-top:12px">${hw.ok.map((o) => `<div>${ICON.check}<span>${esc(o)}</span></div>`).join('')}</div>` : ''}

    <div class="h2row"><h2>Úpravy systému</h2>${off.length ? `<button class="btn primary small" id="twRec">Zapnúť odporúčané (${off.length})</button>` : ''}</div>
    <div class="hint">Len úpravy, ktoré naozaj niečo robia. Každú vypneš rovnakým prepínačom a nájdeš ju v Histórii.</div>
    ${TWEAK_CATS.map(([cat, title]) => {
      const list = tw.filter((t) => t.category === cat);
      if (!list.length) return '';
      return `<h3 class="cat">${ICON[TWEAK_ICONS[cat]] || ''}${title}</h3><div class="card list">${list.map(tweakRow).join('')}</div>`;
    }).join('')}

    <details class="card placebo"><summary>${ICON.warn}<span><b>Čo zámerne nerobím</b><small>Obľúbené „optimalizácie“, ktoré na Windowse 10 a 11 nepomáhajú alebo škodia</small></span></summary>
      <div class="plist">${PLACEBO.map(([a, b]) => `<div><b>${esc(a)}</b><span>${esc(b)}</span></div>`).join('')}</div></details>`;

  $$('#perfBody [data-a]').forEach((b) => (b.onclick = () => actions[+b.dataset.a]?.()));
  bindTipCards($('#perfBody'));
  bindTweakRows($('#perfBody'));
  if ($('#twRec')) $('#twRec').onclick = () => {
    const m = modal(`<h3>Zapnúť odporúčané úpravy</h3>
      <p class="mp">Každú úpravu neskôr vypneš rovnakým prepínačom alebo ju vrátiš v Histórii.</p>
      <div class="mlist">${off.map((t, k) => `<label class="mrow"><input type="checkbox" data-k="${k}" checked><div><b>${esc(t.title)}</b><span>${esc(t.about)}</span></div>${t.admin ? SHIELD : ''}</label>`).join('')}</div>
      <div class="mact"><button class="btn" data-close>Zrušiť</button><button class="btn primary" id="twGo">Zapnúť</button></div>`);
    $('#twGo', m).onclick = () => { const pick = $$('input:checked', m).map((c) => off[+c.dataset.k]); closeModal(); applyTweaks(pick, true); };
  };
  bindTips($('#perfBody'));
}

function rerenderTweaks() { if (current === 'windows') renderWindows(); else if (current === 'perf') renderPerf(); }

async function applyTweaks(list, enable) {
  if (!list.length) return;
  list.forEach((t) => tweakBusy.add(t.key));
  rerenderTweaks();
  const res = await invoke('actions_apply', { restore: wantRestore(), actions: list.map((t) => ({ op: 'startup', id: `tweak:${t.key}`, name: t.title, toggle: { t: 'tweak', key: t.key }, enable })) })
    .catch((e) => list.map(() => ({ ok: false, error: String(e) })));
  list.forEach((t) => tweakBusy.delete(t.key));
  const ok = list.filter((_, i) => res[i]?.ok), bad = res.find((r) => !r.ok);
  if (ok.length) {
    const r = ok.find((t) => t.restart === 'reboot') ? ' Prejaví sa po reštarte.' : ok.find((t) => t.restart === 'logoff') ? ' Prejaví sa po odhlásení.' : '';
    toast(`${enable ? 'Zapnuté' : 'Vypnuté'}: ${ok.length}.${r}`);
    if (ok.some((t) => t.restart === 'explorer')) wn.needExplorer = true;
  }
  if (bad) toast(bad.error || 'Nepodarilo sa.', 'err');
  tweakStates = await invoke('tweaks_list');
  rerenderTweaks();
  helperDirty = true;
}

$('#perfRefresh').onclick = () => { tweakStates = null; loadPerf(); };
views.perf = { enter() { loadPerf(); } };

/* ========================================================== GAMES */
// What each game supports. Only things we're sure about; unknown = no claim.
const GAME_DB = [
  { m: /cyberpunk 2077/i, dlss: 1, fg: 1, fsr: 1, reflex: 1, tips: ['Hustota davu na Nízku uľaví procesoru, pomôže hlavne v meste.', 'Na RTX 2060 a 3060 ray tracing radšej vypni.'] },
  { m: /counter-strike 2/i, reflex: 1, cpu: 1, tips: ['FPS tu rozhoduje procesor a rýchlosť RAM, XMP má veľký vplyv.', 'FSR v CS2 radšej nechaj vypnuté, rozmazáva obraz.', 'Nižšie tiene a MSAA zlepšia 1 % lows.'] },
  { m: /^valorant$/i, reflex: 1, cpu: 1, tips: ['Hra je ľahká na grafiku, rozhoduje procesor a RAM.', 'Limit FPS nastav nad frekvenciu monitora alebo ho vypni.'] },
  { m: /league of legends/i, cpu: 1, tips: ['Nastav limit FPS na frekvenciu monitora, grafika sa zbytočne nezahrieva.'] },
  { m: /^fortnite$/i, dlss: 1, reflex: 1, tips: ['Na slabšom PC prepni Režim vykresľovania na Výkon (Performance), FPS stúpnu výrazne.', { t: 'Bez RTX karty použi TSR v nastaveniach rozlíšenia.', nortx: 1 }] },
  { m: /apex legends/i, reflex: 1, tips: ['Adaptívne rozlíšenie s cieľovým FPS drží plynulosť v boji.'] },
  { m: /call of duty|warzone/i, dlss: 1, fg: 1, fsr: 1, reflex: 1, tips: [] },
  { m: /baldur'?s gate 3/i, dlss: 1, fsr: 1, cpu: 1, tips: ['V 3. akte (mesto) brzdí procesor, tam pomôže skôr XMP ako DLSS.'] },
  { m: /elden ring/i, tips: ['Hra má pevný limit 60 FPS. Ak ich dosahuješ, ďalšie úpravy FPS nepridajú.'] },
  { m: /minecraft/i, cpu: 1, tips: ['Nainštaluj Sodium (Fabric) alebo Embeddium (Forge), FPS stúpnu niekoľkonásobne.', 'Dohľadnosť (render distance) najviac zaťažuje procesor.'] },
  { m: /red dead redemption 2/i, dlss: 1, fsr: 1, tips: ['Fyzika vody a volumetrické efekty sú najnáročnejšie, stiahni ich ako prvé.'] },
  { m: /hogwarts legacy/i, dlss: 1, fg: 1, fsr: 1, tips: [] },
  { m: /black myth/i, dlss: 1, fg: 1, fsr: 1, tips: [] },
  { m: /alan wake 2/i, dlss: 1, fg: 1, fsr: 1, tips: [] },
  { m: /forza horizon 5/i, dlss: 1, fsr: 1, tips: [] },
  { m: /diablo iv/i, dlss: 1, fg: 1, fsr: 1, tips: [] },
  { m: /marvel rivals/i, dlss: 1, fg: 1, fsr: 1, reflex: 1, tips: [] },
  { m: /witcher 3/i, dlss: 1, fg: 1, fsr: 1, tips: [] },
  { m: /starfield/i, dlss: 1, fg: 1, fsr: 1, cpu: 1, tips: ['V mestách brzdí procesor, pomôže XMP.'] },
  { m: /^the finals$/i, dlss: 1, fg: 1, reflex: 1, tips: [] },
  { m: /palworld/i, dlss: 1, fsr: 1, tips: [] },
  { m: /grand theft auto v enhanced/i, dlss: 1, fsr: 1, tips: [] },
  { m: /rainbow six/i, dlss: 1, reflex: 1, tips: [] },
  { m: /world of warcraft/i, cpu: 1, tips: ['V meste a v raide brzdí procesor. Pomôže XMP a nižšia dohľadnosť.', 'Render Scale pod 100 % uľaví grafike.'] },
  { m: /overwatch/i, reflex: 1, tips: [] },
  { m: /helldivers 2/i, cpu: 1, tips: ['Hra je náročná na procesor, pomôže XMP a menej appiek na pozadí.'] },
  { m: /escape from tarkov/i, dlss: 1, fsr: 1, cpu: 1, tips: ['Na veľkých mapách brzdí procesor, XMP tu robí veľký rozdiel.'] },
  { m: /dota 2/i, cpu: 1, tips: [] },
];

function gpuCaps() {
  const name = (specs?.gpus || []).map((g) => g.name).find((n) => DGPU.test(n)) || (specs?.gpus || [])[0]?.name || '';
  const rtx = /RTX\s*(\d{2})/i.exec(name);
  const gen = rtx ? +rtx[1] : 0;
  return { name, nvidia: /nvidia|geforce/i.test(name), rtx: !!rtx, fg: gen >= 40, amd: /radeon/i.test(name) };
}

function gameAdvice(g, caps) {
  const d = GAME_DB.find((x) => x.m.test(g.name));
  if (!d) return null;
  const chips = [], lines = [];
  if (d.dlss && caps.rtx) {
    chips.push(['DLSS', 'needed']);
    lines.push(`Zapni DLSS na Kvalitu alebo Vyvážené. Na ${caps.name.replace(/NVIDIA |GeForce /g, '')} to býva +30 až 50 % FPS.`);
    if (d.fg && caps.fg) { chips.push(['Frame Generation', 'needed']); lines.push('Tvoja karta zvládne aj Frame Generation, plynulosť ešte stúpne (oneskorenie trochu tiež).'); }
  } else if (d.fsr) {
    chips.push(['FSR', 'needed']);
    lines.push(caps.rtx ? 'Zapni FSR alebo XeSS na Kvalitu.' : 'Tvoja karta nemá DLSS, zapni FSR alebo XeSS na Kvalitu.');
  } else if (d.dlss && !caps.rtx) {
    lines.push('Hra má DLSS, ale tvoja karta ho nepodporuje (potrebuje RTX).');
  }
  if (d.reflex && caps.nvidia) { chips.push(['Reflex', 'peripheral']); lines.push('NVIDIA Reflex zapni (Zapnuté), zníži oneskorenie.'); }
  if (d.cpu) chips.push(['Náročná na procesor', 'optional']);
  lines.push(...d.tips.filter((t) => typeof t === 'string' || (t.nortx && !caps.rtx)).map((t) => (typeof t === 'string' ? t : t.t)));
  return { chips, lines };
}

const gm = { games: null, runs: [], status: null, timer: null, gpuTimer: null, gpu: null, caches: null, sel: [], seconds: 60 };

async function loadGames() {
  if (!specs) specs = await invoke('pc_specs').catch(() => null);
  const [games, runs, caches] = await Promise.all([invoke('games_list').catch(() => []), invoke('bench_list').catch(() => []), invoke('shader_caches').catch(() => [])]);
  gm.games = games; gm.runs = runs; gm.caches = caches;
  if (!pr.snap) pr.snap = await invoke('procs_snapshot').catch(() => null);
  renderGames();
  pollBench();
  pollGpu();
}

/** Running processes that look like games (installed game folders first). */
function gameCandidates() {
  const dirs = (gm.games || []).map((g) => g.dir.toLowerCase());
  const looks = /\\(steamapps\\common|epic games|xboxgames|riot games|gog galaxy\\games|ubisoft game launcher\\games|ea games|battle\.net|world of warcraft|call of duty|overwatch|diablo|minecraft)\\/i;
  const out = [];
  for (const g of pr.snap?.groups || []) {
    if (g.verdict === 'system') continue;
    for (const p of g.procs) {
      const path = (p.path || '').toLowerCase();
      const known = dirs.some((d) => d && path.startsWith(d)) || looks.test(path) || /javaw?\.exe$/i.test(p.exe) && /minecraft/i.test(path);
      out.push({ exe: p.exe, name: g.name, ram: p.ram || 0, game: known });
    }
  }
  const seen = new Set();
  return out.filter((c) => !seen.has(c.exe.toLowerCase()) && seen.add(c.exe.toLowerCase()))
    .sort((a, b) => b.game - a.game || b.ram - a.ram);
}

const BOUND = {
  gpu: ['Brzdí grafika', 'lv-blue', 'Grafika je vyťažená naplno. Pomôže DLSS/FSR, nižšie rozlíšenie alebo menej náročné tiene a efekty. Rýchlejšia RAM tu veľa nespraví.'],
  cpu: ['Brzdí procesor', 'lv-amber', 'Grafika čaká na procesor. Pomôže XMP/EXPO, menej appiek na pozadí (Idem hrať) a nižšia dohľadnosť či hustota davu. DLSS tu FPS nezdvihne.'],
  limit: ['Drží ho limit', 'lv-blue', 'Procesor aj grafika majú rezervu, FPS drží limit (V-Sync, limit v hre alebo v ovládači). Ak chceš viac, uvoľni limit.'],
  mixed: ['Vyvážené', 'lv-blue', 'Procesor aj grafika sú vyťažené podobne.'],
};

function runCard(r, base) {
  const d = (a, b) => (b ? `<span class="delta ${a >= b ? 'up' : 'down'}">${a >= b ? '+' : ''}${sk(((a - b) / b) * 100, 0)} %</span>` : '');
  const b = BOUND[r.bound];
  const g = r.gpu;
  const hot = g && (g.thermal_share > 0.05 || g.temp_max >= 87);
  return `<div class="card run land">
    <div class="rh"><div><b>${esc(r.label || r.exe)}</b><span>${esc(r.exe)} · ${new Date(r.id).toLocaleString(LOCALE, { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })} · ${r.seconds} s</span></div>${b ? `<span class="badge ${b[1]}">${b[0]}</span>` : ''}</div>
    <div class="nums">
      <div><span class="k">Priemer</span><span class="v num">${sk(r.avg_fps, 0)}<small>FPS</small></span>${base ? d(r.avg_fps, base.avg_fps) : ''}</div>
      <div><span class="k">1 % low</span><span class="v num">${sk(r.low1, 0)}<small>FPS</small></span>${base ? d(r.low1, base.low1) : ''}</div>
      <div><span class="k">0,1 % low</span><span class="v num">${sk(r.low01, 0)}<small>FPS</small></span>${base ? d(r.low01, base.low01) : ''}</div>
      <div><span class="k">Čas snímku</span><span class="v num">${sk(r.frametime, 1)}<small>ms</small></span></div>
    </div>
    ${b ? `<p class="why">${b[2]}</p>` : ''}
    ${g ? `<div class="gline ${hot ? 'hot' : ''}">${ICON.gpu}<span>${esc(g.name)}: max ${sk(g.temp_max, 0)} °C, priemer ${sk(g.clock_avg, 0)} MHz, záťaž ${sk(g.load_avg, 0)} %${g.thermal_share > 0.05 ? ` · <b>spomaľovala sa kvôli teplote ${sk(g.thermal_share * 100, 0)} % času</b>` : ''}</span></div>` : ''}
    ${hot ? '<p class="why warn">Grafika sa prehrieva a sama si znižuje takty. Vyčisti prach z chladiča a filtrov, skontroluj otáčky ventilátorov. Pri staršej karte pomôže aj výmena teplovodivej pasty.</p>' : ''}
  </div>`;
}

function renderGames() {
  const caps = gpuCaps();
  const cands = gameCandidates();
  const st = gm.status || { phase: 'idle' };
  const busy = st.phase === 'starting' || st.phase === 'running';
  const byExe = {};
  gm.runs.forEach((r) => (byExe[r.exe] = byExe[r.exe] || []).push(r));
  const latest = gm.runs.at(-1);
  const prevSame = latest ? (byExe[latest.exe] || []).slice(-2, -1)[0] : null;
  const matched = (gm.games || []).map((g) => ({ g, a: gameAdvice(g, caps) }));
  const known = matched.filter((x) => x.a), other = matched.filter((x) => !x.a);
  const nvCache = (gm.caches || []).filter((c) => c.label.startsWith('NVIDIA')).reduce((a, c) => a + c.size, 0);

  $('#gamesBody').innerHTML = `
    <h2>Zmerať FPS</h2>
    <div class="hint">Zmeraj hru, zmeň jednu vec a zmeraj znova na rovnakom mieste. Uvidíš reálny rozdiel, nie sľuby.</div>
    <div class="card bench">
      ${busy ? benchProgress(st) : `
      <div class="brow">
        <label class="field grow"><span>Hra (musí byť spustená)</span>
          <select id="bGame">${cands.length ? cands.map((c, i) => `<option value="${esc(c.exe)}" ${i === 0 ? 'selected' : ''}>${c.game ? '🎮 ' : ''}${esc(c.name)} · ${esc(c.exe)}</option>`).join('') : '<option value="">Nebeží žiadna appka</option>'}</select></label>
        <button class="btn icon" id="bReload" title="Obnoviť zoznam"><svg viewBox="0 0 16 16"><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3"/></svg></button>
        <label class="field"><span>Popis</span><input id="bLabel" value="${esc(localStorageGet('benchLabel') || 'Pred zmenou')}" maxlength="60"></label>
        <div class="field"><span>Dĺžka</span><div class="seg" id="bLen"><div class="knob"></div>${[30, 60, 90].map((s) => `<button data-k="${s}" class="${gm.seconds === s ? 'on' : ''}">${s} s</button>`).join('')}</div></div>
        <button class="btn primary" id="bGo" ${cands.length ? '' : 'disabled'}>Zmerať</button>
      </div>
      <p class="mnote">${SHIELD}Po kliknutí potvrď okno UAC. Potom máš 10 sekúnd na prepnutie do hry, hraj normálne, ja meriam. Meranie potrebuje admin práva, lebo číta údaje priamo z Windowsu.</p>
      ${st.phase === 'error' ? `<p class="why warn">${esc(st.error)}</p>` : ''}`}
    </div>
    ${latest ? `<h3 class="cat">Posledné meranie${prevSame ? ' v porovnaní s predchádzajúcim' : ''}</h3>${runCard(latest, prevSame)}` : ''}
    ${gm.runs.length > 1 ? `<details class="card runs"><summary>Všetky merania (${gm.runs.length})</summary><div class="rlist">${[...gm.runs].reverse().map((r) => `<div class="rrow"><b>${esc(r.label || r.exe)}</b><span>${esc(r.exe)}</span><span class="num">${sk(r.avg_fps, 0)} / ${sk(r.low1, 0)} FPS</span><span>${BOUND[r.bound]?.[0] || ''}</span><span>${new Date(r.id).toLocaleDateString(LOCALE)}</span><button class="btn icon small" data-del="${r.id}" title="Zmazať">${ICON.x}</button></div>`).join('')}</div></details>` : ''}

    <h2>Grafika naživo</h2>
    <div class="card gpulive" id="gpuLive">${gpuLive()}</div>

    <h2>Idem hrať</h2>
    <div class="hint">Pred hrou zavri, čo netreba. Pomôže hlavne 1 % lows a hrám, ktoré brzdí procesor. Po hre to jedným klikom spustíš späť.</div>
    <div class="card list" id="playList">${playList()}</div>

    <h2>Tvoje hry</h2>
    <div class="hint">Našiel som ${sk((gm.games || []).length)} ${plural((gm.games || []).length, 'hru', 'hry', 'hier')} (Steam, Epic, Riot, Battle.net, Minecraft). Odporúčania sú podľa tvojej grafiky${caps.name ? ` (${esc(caps.name)})` : ''}.</div>
    ${known.length ? `<div class="gamegrid">${known.map(({ g, a }, i) => `<div class="card game land" style="--i:${i}">
      <div class="gt">${ICON.game}<div><b>${esc(g.name)}</b><span>${esc(g.source)}${g.size ? ` · ${bytes(g.size)}` : ''}</span></div></div>
      <div class="chips2">${a.chips.map(([t, c]) => `<span class="badge ${c}">${t}</span>`).join('')}</div>
      <ul>${a.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul></div>`).join('')}</div>` : ''}
    ${other.length ? `<div class="card others"><b>Ďalšie hry</b><span>${other.map(({ g }) => esc(g.name)).join(', ')}</span><p>Pre tieto nemám konkrétne tipy. Všeobecne: ak hra má DLSS${caps.rtx ? '' : ' (tvoja karta nie)'}, FSR alebo XeSS, zapni ho na Kvalitu. A zmeraj, či hru brzdí procesor alebo grafika.</p></div>` : ''}
    ${!(gm.games || []).length ? `<div class="card empty">${ICON.game}Nenašiel som nainštalované hry.</div>` : ''}

    <h2>Shader cache</h2>
    <div class="card list">${(gm.caches || []).length ? gm.caches.map((c) => `<div class="cache"><div><div class="t">${esc(c.label)}</div><div class="h">${esc(c.path)}</div></div><span class="num">${bytes(c.size)}</span></div>`).join('') : '<div class="empty">Shader cache som nenašiel.</div>'}</div>
    ${nvCache > 3.5 * 2 ** 30 ? `<div class="card tipcard lvl-mid" style="margin-top:12px"><div class="ti">${ICON.gpu}</div><div class="tb"><div class="tt"><span>Shader cache NVIDIA je takmer plná</span></div>
      <div class="tx">Keď sa naplní, ovládač zahadzuje staré shadery a hra ich prekladá znova. To je trhanie pri načítaní nových miest. Pri mnohých ovládačoch je predvolený limit 4 GB.</div>
      <ol class="ts"><li>Pravý klik na plochu → NVIDIA Ovládací panel → Spravovať 3D nastavenia.</li><li>Veľkosť vyrovnávacej pamäte shaderov → 10 GB alebo Neobmedzené.</li></ol></div></div>` : nvCache ? '<div class="note">Shader cache NVIDIA má ešte miesto. Ak by sa blížila 4 GB, poradím, ako zvýšiť limit.</div>' : ''}
  `;

  if (!busy) {
    seg($('#bLen'), (k) => { gm.seconds = +k; });
    $('#bReload').onclick = async () => { pr.snap = await invoke('procs_snapshot'); gm.games = await invoke('games_list'); renderGames(); };
    $('#bGo').onclick = startBench;
    requestAnimationFrame(() => placeSeg('#bLen'));
  }
  $$('#gamesBody [data-del]').forEach((b) => (b.onclick = async (e) => { e.preventDefault(); await invoke('bench_delete', { id: +b.dataset.del }); gm.runs = await invoke('bench_list'); renderGames(); }));
  bindPlay();
}

function localStorageGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function localStorageSet(k, v) { try { localStorage.setItem(k, v); } catch {} }

function benchProgress(st) {
  if (st.phase === 'starting') return `<div class="bprog"><span class="dot amber pulse"></span><div><b>Potvrď okno UAC</b><span>Spúšťam meranie pre ${esc(st.exe)}.</span></div></div>`;
  const el = (Date.now() - st.started_ms) / 1000;
  const wait = Math.max(0, st.delay - el);
  const left = Math.max(0, st.delay + st.seconds - el);
  const pct = wait > 0 ? 0 : Math.min(100, ((el - st.delay) / st.seconds) * 100);
  const live = st.live ? ` · grafika ${sk(st.live.temp, 0)} °C, ${sk(st.live.load, 0)} %` : '';
  return `<div class="bprog"><span class="dot ${wait > 0 ? 'amber' : 'rec'} pulse"></span><div>
    <b>${wait > 0 ? `Prepni sa do hry, začínam o ${Math.ceil(wait)} s` : `Meriam ${esc(st.exe)}, ešte ${Math.ceil(left)} s`}</b>
    <span>Hraj normálne, ideálne stále rovnaký úsek, aby sa merania dali porovnať${live}.</span></div>
    <button class="btn small" id="bStop">Zastaviť</button></div><div class="bar"><i style="width:${pct}%"></i></div>`;
}

async function startBench() {
  const exe = $('#bGame').value;
  if (!exe) return;
  const label = $('#bLabel').value.trim() || 'Meranie';
  localStorageSet('benchLabel', label === 'Pred zmenou' ? 'Po zmene' : label);
  try { await invoke('bench_start', { exe, label, seconds: gm.seconds, delay: 10 }); }
  catch (e) { toast(String(e), 'err'); return; }
  pollBench();
}

async function pollBench() {
  clearTimeout(gm.timer);
  const prev = gm.status?.phase;
  gm.status = await invoke('bench_status').catch(() => null);
  const ph = gm.status?.phase;
  if (ph === 'done' && prev && prev !== 'done' && prev !== 'idle') {
    gm.runs = await invoke('bench_list');
    toast(`Hotovo: ${sk(gm.status.result.avg_fps, 0)} FPS v priemere`);
    renderGames();
  } else if (ph === 'starting' || ph === 'running') {
    const box = $('#gamesBody .bench');
    if (box && $('.bprog', box)) { box.innerHTML = benchProgress(gm.status); }
    else renderGames();
    const stop = $('#bStop');
    if (stop) stop.onclick = async () => { try { await invoke('bench_cancel'); } catch (e) { toast(String(e), 'err'); } };
  } else if (ph === 'error' && prev !== 'error' && prev) {
    renderGames();
  }
  if (current === 'games' && (ph === 'starting' || ph === 'running')) gm.timer = setTimeout(pollBench, 1000);
}

function gpuLive() {
  const g = gm.gpu;
  if (g === undefined || g === null && gm.gpuChecked !== true) return '<div class="empty">Čítam grafiku…</div>';
  if (!g) return `<div class="empty">${ICON.gpu}Teploty a takty grafiky zatiaľ viem čítať len pri kartách NVIDIA.</div>`;
  const bar = (v, max, cls = '') => `<div class="bar ${cls}"><i style="width:${Math.min(100, (v / max) * 100)}%"></i></div>`;
  const tCls = g.temp >= 85 ? 'rec' : g.temp >= 78 ? 'amber' : 'mint';
  return `<div class="gl-name"><b>${esc(g.name)}</b>${g.thermal ? '<span class="badge lv-rec">Spomaľuje kvôli teplote</span>' : ''}${g.power_cap ? '<span class="badge maybe">Na limite príkonu (pri záťaži normálne)</span>' : ''}</div>
    <div class="gl">
      <div><span class="k">Teplota</span><span class="v num">${sk(g.temp, 0)}<small>°C</small></span>${bar(g.temp, 100, tCls)}</div>
      <div><span class="k">Takt</span><span class="v num">${sk(g.clock, 0)}<small>/ ${sk(g.clock_max, 0)} MHz</small></span>${bar(g.clock, g.clock_max || 1)}</div>
      <div><span class="k">Záťaž</span><span class="v num">${sk(g.load, 0)}<small>%</small></span>${bar(g.load, 100)}</div>
      <div><span class="k">Príkon</span><span class="v num">${sk(g.power, 0)}<small>/ ${sk(g.power_limit, 0)} W</small></span>${bar(g.power, g.power_limit || 1)}</div>
      ${g.fan != null ? `<div><span class="k">Ventilátor</span><span class="v num">${sk(g.fan, 0)}<small>%</small></span>${bar(g.fan, 100)}</div>` : ''}
    </div>
    <p class="mnote">Bez hry je grafika v kľude, takže hodnoty sú nízke. Prehrievanie uvidíš počas hrania alebo v meraní FPS.</p>`;
}

async function pollGpu() {
  clearTimeout(gm.gpuTimer);
  gm.gpu = await invoke('gpu_sample').catch(() => null);
  gm.gpuChecked = true;
  const box = $('#gpuLive');
  if (box) box.innerHTML = gpuLive();
  if (current === 'games' && !document.hidden && gm.gpu) gm.gpuTimer = setTimeout(pollGpu, 2000);
}

/* ---- Idem hrať: close chosen background apps, start them again afterwards */
function playCandidates() {
  const games = new Set(gameCandidates().filter((c) => c.game).map((c) => c.exe.toLowerCase()));
  return (pr.snap?.groups || []).filter((g) => !g.procs.some((p) => games.has(p.exe.toLowerCase())))
    .filter((g) => (g.verdict === 'optional' || g.verdict === 'rgb' || g.verdict === 'unknown' || g.verdict === 'peripheral') && g.key !== 'WhatsInside' && g.ram > 30 * 2 ** 20)
    .sort((a, b) => b.ram - a.ram).slice(0, 14);
}
function playList() {
  const closed = JSON.parse(localStorageGet('playClosed') || '[]');
  const list = playCandidates();
  const saved = new Set(JSON.parse(localStorageGet('playSel') || '[]'));
  const first = !localStorageGet('playSel');
  return `${closed.length ? `<div class="recbar inner"><div>${ICON.game}<div><b>Hra skončila?</b><span>Zavrel som: ${closed.map((c) => esc(c.name)).join(', ')}.</span></div></div><button class="btn primary" id="playBack">Spustiť späť</button></div>` : ''}
    ${list.length ? list.map((g) => {
      const on = first ? g.verdict === 'optional' : saved.has(g.key);
      return `<label class="arow prow2"><input type="checkbox" data-k="${esc(g.key)}" ${on ? 'checked' : ''}>
        <div style="min-width:0"><div class="t">${esc(g.name)}${badge(g.verdict)}</div>${g.verdict === 'rgb' ? '<div class="a">Po zatvorení sa svetlá môžu prepnúť na predvolené.</div>' : ''}</div>
        <span class="num">${bytes(g.ram)}</span></label>`;
    }).join('') + `<div class="pact"><span id="playSum"></span><button class="btn primary" id="playGo">Zatvoriť vybrané</button></div>` : '<div class="empty">Na pozadí nebeží nič, čo by stálo za zatvorenie.</div>'}`;
}
function bindPlay() {
  const box = $('#playList');
  if (!box) return;
  const sum = () => {
    const sel = $$('input[type=checkbox]', box).filter((c) => c.checked).map((c) => c.dataset.k);
    const ram = playCandidates().filter((g) => sel.includes(g.key)).reduce((a, g) => a + g.ram, 0);
    if ($('#playSum')) $('#playSum').textContent = sel.length ? `Uvoľní ${bytes(ram)} RAM` : '';
    if ($('#playGo')) $('#playGo').disabled = !sel.length;
    localStorageSet('playSel', JSON.stringify(sel));
  };
  $$('input[type=checkbox]', box).forEach((c) => (c.onchange = sum));
  sum();
  if ($('#playGo')) $('#playGo').onclick = async () => {
    const sel = $$('input[type=checkbox]', box).filter((c) => c.checked).map((c) => c.dataset.k);
    const groups = playCandidates().filter((g) => sel.includes(g.key));
    const relaunch = groups.map((g) => ({ name: g.name, path: (g.procs.find((p) => p.path && /\.exe$/i.test(p.path)) || {}).path })).filter((x) => x.path);
    const res = await invoke('actions_apply', { restore: wantRestore(), actions: groups.flatMap((g) => g.procs.map((p) => ({ op: 'kill', pid: p.pid, exe: p.exe }))) }).catch(() => []);
    const ok = res.filter((r) => r.ok).length;
    localStorageSet('playClosed', JSON.stringify(relaunch));
    toast(ok ? `Zatvorené. Dobrú hru! 🎮` : 'Nepodarilo sa nič zatvoriť.', ok ? 'ok' : 'err');
    pr.snap = await invoke('procs_snapshot');
    box.innerHTML = playList(); bindPlay();
  };
  if ($('#playBack')) $('#playBack').onclick = async () => {
    const closed = JSON.parse(localStorageGet('playClosed') || '[]');
    const res = await invoke('actions_apply', { restore: wantRestore(), actions: closed.map((c) => ({ op: 'launch', path: c.path })) }).catch(() => []);
    const bad = res.filter((r) => !r.ok).length;
    toast(bad ? `Spustené, ${bad} sa nepodarilo.` : 'Spustené späť.', bad ? 'err' : 'ok');
    localStorageSet('playClosed', '[]');
    setTimeout(async () => { pr.snap = await invoke('procs_snapshot'); box.innerHTML = playList(); bindPlay(); }, 1500);
  };
}

$('#gamesRefresh').onclick = () => loadGames();
views.games = {
  enter() { loadGames(); },
  leave() { clearTimeout(gm.timer); clearTimeout(gm.gpuTimer); },
  visible(v) { if (v && current === 'games') { pollGpu(); pollBench(); } },
};

/* ========================================================== SCAN ART */
/** A little PC with a magnifying glass looking it over. Used while scanning. */
function scanArt() {
  const tiles = [];
  const order = [3, 9, 0, 6, 11, 2, 7, 4, 10, 1, 8, 5];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
    const i = r * 4 + c;
    tiles.push(`<rect class="sa-t" x="${40 + c * 27}" y="${40 + r * 20}" width="21" height="14" rx="3" style="animation-delay:${order[i] * 0.2}s"/>`);
  }
  const spark = (x, y, d, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})"><path class="sa-spark" style="animation-delay:${d}s" d="M0-7Q0 0 7 0Q0 0 0 7Q0 0-7 0Q0 0 0-7z"/></g>`;
  return `<svg class="scanart" viewBox="0 0 240 170" aria-hidden="true">
    <defs><radialGradient id="saLens" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="#fff" stop-opacity=".6"/><stop offset=".5" stop-color="#fff" stop-opacity=".12"/><stop offset="1" stop-color="#fff" stop-opacity=".04"/></radialGradient></defs>
    <ellipse class="sa-shadow" cx="122" cy="152" rx="96" ry="7"/>
    <rect class="sa-frame" x="24" y="24" width="132" height="88" rx="11"/>
    <rect class="sa-screen" x="32" y="32" width="116" height="70" rx="6"/>
    ${tiles.join('')}
    <path class="sa-frame" d="M82 112h16l4 16H78z"/>
    <rect class="sa-frame" x="64" y="128" width="52" height="7" rx="3.5"/>
    <rect class="sa-frame" x="170" y="34" width="44" height="101" rx="8"/>
    <path class="sa-line" d="M181 49h22M181 57h22M181 65h22"/>
    <rect class="sa-slot" x="181" y="82" width="22" height="5" rx="2.5"/>
    <circle class="sa-led" cx="192" cy="121" r="3"/>
    ${spark(162, 22, 0.4)}${spark(30, 120, 1.3, 0.8)}${spark(222, 96, 2.1, 0.9)}
    <g class="sa-mag"><g class="sa-tilt">
      <path class="sa-handle" d="M18 18l17 17"/>
      <circle class="sa-glass" r="24" fill="url(#saLens)"/>
      <circle class="sa-rim" r="24"/>
      <path class="sa-glint" d="M-15-7a17 17 0 0 1 9-10"/>
    </g></g>
  </svg>`;
}

/** Loading card with the art, a title and an optional checklist. */
let scanSeq = 0;
function scanCard(title, note, steps = []) {
  const id = `scan${++scanSeq}`;
  return `<div class="card scanning withart land" data-scan="${id}"><div class="artbox">${scanArt()}</div><div>
    <div class="title">${esc(title)}</div>${note ? `<div class="note" style="margin-top:6px">${esc(note)}</div>` : ''}
    ${steps.length ? `<ul class="checks">${steps.map((s, i) => `<li data-step="${i}"><span class="ck"></span>${esc(s)}</li>`).join('')}</ul>` : ''}
  </div></div>`;
}

/**
 * Ticks the checklist of the loading card inside `root`. Ticks are spaced
 * out a little, so even when several checks finish at the same moment you
 * still see them go one by one. `settle()` waits until the last tick shows.
 */
function checklist(root) {
  const card = $('[data-scan]', root);
  let last = 0;
  const pending = [];
  return {
    tick(i) {
      if (!card) return;
      const now = performance.now();
      const at = Math.max(now, last + 280);
      last = at;
      pending.push(new Promise((res) => setTimeout(() => { $(`.checks li[data-step="${i}"]`, card)?.classList.add('done'); res(); }, at - now)));
    },
    settle() {
      if (!card || !card.isConnected) return Promise.resolve();
      return Promise.all(pending).then(() => new Promise((r) => setTimeout(r, 350)));
    },
    step(i, p) { return p.then((x) => { this.tick(i); return x; }); },
  };
}

/* ========================================================== WINDOWS */
const WIN_CATS = [
  ['w_clean', 'Bez reklám a rušenia', 'ad'],
  ['w_explorer', 'Prieskumník a panel úloh', 'dir'],
  ['w_update', 'Aktualizácie a vypínanie', 'restart'],
  ['w_privacy', 'Súkromie', 'eye'],
  ['w_features', 'Užitočné funkcie', 'sparkle'],
];
const WIN_RECOMMENDED = ['classic_menu', 'file_ext', 'end_task', 'start_web', 'start_ads', 'lock_ads', 'setup_nags', 'explorer_ads', 'ad_id', 'clipboard_history', 'no_auto_restart'];
const wn = { apps: null, facts: null, needExplorer: false, busyApps: false };

async function loadWindows() {
  if (!tweakStates || !wn.facts) $('#winBody').innerHTML = scanCard('Pozerám sa na tvoj Windows', 'Nastavenia, priečinky a predinštalované appky.', ['Nastavenia', 'Priečinky a OneDrive', 'Predinštalované appky']);
  const cl = checklist($('#winBody'));
  const tw = cl.step(0, invoke('tweaks_list')).then((x) => (tweakStates = x));
  const f = cl.step(1, invoke('system_facts')).then((x) => (wn.facts = x));
  const sp = specs ? Promise.resolve(specs) : invoke('pc_specs').catch(() => null);
  const apps = wn.apps ? Promise.resolve(wn.apps) : cl.step(2, invoke('appx_list').catch(() => []));
  await Promise.all([tw, f, sp.then((x) => (specs = x))]);
  // Settings are ready; show them as soon as the app list is too, or after a moment.
  await Promise.race([apps, new Promise((r) => setTimeout(r, 1500))]);
  await cl.settle();
  renderWindows();
  if (!wn.apps) {
    wn.apps = await apps;
    renderWindows();
  }
}

function winChecks() {
  const tips = [];
  const od = wn.facts?.onedrive_folders || [];
  if (od.length) {
    tips.push({ level: 'mid', icon: 'dir', title: `OneDrive má tvoje priečinky: ${od.join(', ')}`,
      text: 'Windows 11 ich často presunie do OneDrive bez opýtania. Súbory sa potom nahrávajú do cloudu, zaberajú tvojich 5 GB zadarmo a pri plnom OneDrive začne Windows strašiť. Ak to tak chceš, nechaj to.',
      steps: ['Klikni na ikonu OneDrive (oblak) pri hodinách → Nastavenia → Synchronizácia a zálohovanie → Spravovať zálohovanie.', 'Vypni zálohovanie pre Plochu, Dokumenty a Obrázky.', 'Súbory ostanú v OneDrive, presuň si ich späť do priečinkov v C:\\Users\\tvoje meno.'] });
  }
  const dg = (specs?.gpus || []).some((g) => DGPU.test(g.name));
  const drv = (tweakStates || []).find((t) => t.key === 'no_driver_updates');
  if (dg && drv && !drv.on) {
    tips.push({ level: 'low', icon: 'gpu', title: 'Windows Update ti môže prepísať ovládač grafiky',
      text: 'Pri samostatnej grafike sa stáva, že Windows nainštaluje starší ovládač cez ten od NVIDIA alebo AMD. Hry potom bežia horšie alebo padajú.',
      action: { label: 'Zakázať nižšie', run: () => $('#winBody .srow[data-k="no_driver_updates"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }) } });
  }
  return tips;
}

function tweakRow(t) {
  const busy = tweakBusy.has(t.key);
  const restart = { explorer: 'Reštart Prieskumníka', logoff: 'Po odhlásení', reboot: 'Po reštarte' };
  const laptop = t.key === 'power_plan' && perfFacts?.has_battery;
  const rec = RECOMMENDED_TWEAKS.includes(t.key) || WIN_RECOMMENDED.includes(t.key);
  return `<div class="arow srow withicon ${t.on ? '' : 'isoff'}" data-k="${t.key}">
    <span class="ricon">${ICON[t.icon] || ICON.gear}</span>
    <div style="min-width:0"><div class="t">${esc(t.title)}
      <span class="badge ${t.effect === 'big' ? 'needed' : 'maybe'}">${t.effect === 'big' ? 'Citeľné' : 'Malý efekt'}</span>
      ${restart[t.restart] ? `<span class="badge maybe">${restart[t.restart]}</span>` : ''}
      ${rec && !t.on ? '<span class="badge optional">Odporúčam</span>' : ''}</div>
      <div class="a">${esc(t.about)}${laptop ? ' <b>Máš notebook, na batérii to neodporúčam.</b>' : ''}</div></div>
    <div class="sw">${t.admin ? `<span data-tip="Zmena si vypýta povolenie správcu (UAC).">${SHIELD}</span>` : ''}
      <label class="switch ${busy ? 'busy' : ''}"><input type="checkbox" ${t.on ? 'checked' : ''} ${busy ? 'disabled' : ''}><i></i></label></div></div>`;
}
function bindTweakRows(root) {
  $$('.srow[data-k]', root).forEach((row) => {
    const t = (tweakStates || []).find((x) => x.key === row.dataset.k);
    const cb = $('input', row);
    if (t && cb) cb.onchange = (e) => applyTweaks([t], e.target.checked);
  });
}

function renderWindows() {
  const tw = (tweakStates || []).filter((t) => t.available && t.category.startsWith('w_'));
  const dg = (specs?.gpus || []).some((g) => DGPU.test(g.name));
  const recKeys = dg ? [...WIN_RECOMMENDED, 'no_driver_updates'] : WIN_RECOMMENDED;
  const off = tw.filter((t) => !t.on && recKeys.includes(t.key));
  const checks = winChecks();
  const actions = [];
  const apps = wn.apps;
  $('#winCount').textContent = off.length || '';
  $('#winBody').innerHTML = `
    ${wn.needExplorer ? `<div class="card recbar"><div>${ICON.restart}<div><b>Niektoré zmeny sa ukážu až po reštarte Prieskumníka.</b><span>Panel úloh a okná Prieskumníka na sekundu zmiznú. Otvorené programy to nezatvorí.</span></div></div><button class="btn primary" id="rsExplorer">Reštartovať Prieskumník</button></div>` : ''}
    ${checks.length ? `<h2>Stojí za pozornosť</h2>${tipCards(checks, actions)}` : ''}
    <div class="h2row"><h2>Úpravy</h2>${off.length ? `<button class="btn primary small" id="winRec">Zapnúť odporúčané (${off.length})</button>` : ''}</div>
    <div class="hint">Každú úpravu vypneš rovnakým prepínačom a nájdeš ju v Histórii. Veľké aktualizácie Windowsu niektoré z nich vracajú, vtedy ich tu uvidíš znova vypnuté.</div>
    ${WIN_CATS.map(([cat, title, icon]) => {
      const list = tw.filter((t) => t.category === cat);
      if (!list.length) return '';
      return `<h3 class="cat">${ICON[icon] || ''}${title}</h3><div class="card list">${list.map(tweakRow).join('')}</div>`;
    }).join('')}
    <h2>Predinštalované appky</h2>
    <div class="hint">Appky, ktoré prišli s Windowsom a mnoho ľudí ich nikdy neotvorí. Ponúkam len tie, ktoré sa dajú bezpečne odstrániť. Všetky sa dajú nainštalovať späť z Microsoft Store.</div>
    <div class="card list" id="appxList">${apps == null ? `<div class="empty">${ICON.search}Hľadám predinštalované appky…</div>` : !apps.length ? `<div class="empty">${ICON.check}Žiadny balast som nenašiel.</div>` :
      apps.map((a, i) => `<label class="arow prow2 withicon"><input type="checkbox" data-i="${i}" ${a.junk ? 'checked' : ''}><div style="min-width:0"><div class="t">${esc(a.title)}${a.junk ? '' : '<span class="badge maybe">Možno používaš</span>'}</div><div class="a">${esc(a.about)}</div></div><span></span></label>`).join('') +
      `<div class="pact"><span id="appxSum"></span><button class="btn danger" id="appxGo">Odinštalovať vybrané</button></div>`}</div>`;

  $$('#winBody [data-a]').forEach((b) => (b.onclick = () => actions[+b.dataset.a]?.()));
  bindTipCards($('#winBody'));
  bindTweakRows($('#winBody'));
  bindTips($('#winBody'));
  if ($('#rsExplorer')) $('#rsExplorer').onclick = async () => {
    await invoke('actions_apply', { restore: wantRestore(), actions: [{ op: 'restart_explorer' }] }).catch(() => {});
    wn.needExplorer = false; toast('Prieskumník reštartovaný'); renderWindows();
  };
  if ($('#winRec')) $('#winRec').onclick = () => {
    const m = modal(`<h3>Zapnúť odporúčané úpravy Windowsu</h3>
      <p class="mp">Všetko sa dá vrátiť rovnakým prepínačom alebo v Histórii.</p>
      <div class="mlist">${off.map((t, k) => `<label class="mrow"><input type="checkbox" data-k="${k}" checked><div><b>${esc(t.title)}</b><span>${esc(t.about)}</span></div>${t.admin ? SHIELD : ''}</label>`).join('')}</div>
      ${off.some((t) => t.admin) ? `<p class="mnote">${SHIELD}Pri úpravách pre celý počítač sa raz objaví okno UAC.</p>` : ''}
      <div class="mact"><button class="btn" data-close>Zrušiť</button><button class="btn primary" id="wGo">Zapnúť</button></div>`);
    $('#wGo', m).onclick = () => { const pick = $$('input:checked', m).map((c) => off[+c.dataset.k]); closeModal(); applyTweaks(pick, true); };
  };
  const box = $('#appxList');
  if (apps?.length) {
    const sum = () => {
      const n = $$('input:checked', box).length;
      $('#appxSum').textContent = n ? `Vybrané: ${n}` : '';
      $('#appxGo').disabled = !n;
    };
    $$('input', box).forEach((c) => (c.onchange = sum));
    sum();
    $('#appxGo').onclick = () => {
      const pick = $$('input:checked', box).map((c) => apps[+c.dataset.i]);
      const m = modal(`<h3>Odinštalovať ${pick.length} ${plural(pick.length, 'appku', 'appky', 'appiek')}?</h3>
        <p class="mp">${pick.map((a) => esc(a.title)).join(', ')}.</p><p class="mp">Späť ich dostaneš z Microsoft Store. Zapíšem to do Histórie.</p>
        <div class="mact"><button class="btn" data-close>Zrušiť</button><button class="btn danger" id="aGo">Odinštalovať</button></div>`);
      $('#aGo', m).onclick = async () => {
        closeModal();
        $('#appxGo').disabled = true; $('#appxGo').textContent = 'Odinštalovávam…';
        const res = await invoke('actions_apply', { restore: wantRestore(), actions: pick.map((a) => ({ op: 'uninstall', full: a.full, name: a.title })) }).catch((e) => pick.map(() => ({ ok: false, error: String(e) })));
        const ok = res.filter((r) => r.ok).length, bad = res.find((r) => !r.ok);
        if (ok) toast(`Odinštalované: ${ok}`);
        if (bad) toast(bad.error || 'Niečo sa nepodarilo.', 'err');
        wn.apps = await invoke('appx_list').catch(() => []);
        renderWindows();
      };
    };
  }
}

$('#winRefresh').onclick = () => { tweakStates = null; wn.facts = null; wn.apps = null; loadWindows(); };
views.windows = { enter() { loadWindows(); } };

/* ========================================================== NEW WINDOWS (first setup) */
// Everything people do right after installing Windows, in one pass:
// a browser, the usual apps (winget), removing what came preinstalled and
// the settings that make Windows quieter. One button, one UAC prompt.
const SETUP_TWEAKS = ['start_ads', 'lock_ads', 'setup_nags', 'explorer_ads', 'start_web', 'ad_id', 'tips', 'file_ext', 'end_task', 'edge_boost', 'startup_delay', 'no_auto_restart', 'clipboard_history', 'classic_menu', 'widgets_off', 'recall_off'];
const SETUP_CATS = [['chat', 'Komunikácia', 'user'], ['games', 'Hry', 'game'], ['media', 'Hudba a video', 'video'], ['tools', 'Nástroje', 'gear']];
const BROWSER_HUE = { 'Google.Chrome': 'blue', 'Mozilla.Firefox': 'amber', 'Brave.Brave': 'rec', 'Opera.OperaGX': 'lilac' };
const nw = { st: null, apps: null, pick: new Set(), drop: new Set(), appx: new Set(), tw: new Set(), busy: false, result: null, touched: false };

async function loadSetup() {
  if (nw.busy) return;
  if (!nw.st) $('#setupBody').innerHTML = scanCard('Pozerám, čo už máš', 'Nainštalované appky, predinštalovaný balast a nastavenia.', ['Nainštalované appky (winget)', 'Predinštalované appky', 'Nastavenia Windowsu']);
  const cl = checklist($('#setupBody'));
  const [st, apps, tw] = await Promise.all([
    cl.step(0, invoke('setup_status').catch(() => null)),
    cl.step(1, wn.apps ? Promise.resolve(wn.apps) : invoke('appx_list').catch(() => [])),
    cl.step(2, tweakStates ? Promise.resolve(tweakStates) : invoke('tweaks_list').catch(() => [])),
  ]);
  await cl.settle();
  nw.st = st; nw.apps = wn.apps = apps; tweakStates = tw;
  if (!nw.touched) {
    // First visit: the safe defaults are pre-selected, apps are left to the user.
    nw.appx = new Set(apps.filter((a) => a.junk).map((a) => a.full));
    nw.tw = new Set(setupTweaks().map((t) => t.key));
    nw.drop = new Set();
    nw.pick = new Set();
  }
  renderSetup();
}

function setupTweaks() {
  return (tweakStates || []).filter((t) => t.available && !t.on && SETUP_TWEAKS.includes(t.key))
    .sort((a, b) => SETUP_TWEAKS.indexOf(a.key) - SETUP_TWEAKS.indexOf(b.key));
}

function appTile(a, i) {
  const on = nw.pick.has(a.id);
  const icon = a.cat === 'browser' ? 'globe' : (SETUP_CATS.find((c) => c[0] === a.cat) || [])[2] || 'app';
  return `<button class="stile land ${on ? 'on' : ''} ${a.installed ? 'have' : ''}" data-id="${a.id}" style="--i:${i}" ${a.installed ? 'disabled' : ''} aria-pressed="${on}">
    <span class="sic h-${BROWSER_HUE[a.id] || 'accent'}">${ICON[icon]}</span>
    <span class="stx"><b>${esc(a.name)}</b><span>${esc(a.about)}</span></span>
    <span class="sck">${a.installed ? '<em>Máš</em>' : `<svg viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-7"/></svg>`}</span></button>`;
}

function setupCounts() {
  return { inst: nw.pick.size, drop: nw.drop.size, appx: nw.appx.size, tw: nw.tw.size };
}

function renderSetup() {
  const st = nw.st, body = $('#setupBody');
  if (nw.result) return renderSetupResult();
  const browsers = st ? st.apps.filter((a) => a.cat === 'browser') : [];
  const edge = st?.remove.find((r) => r.id === 'Microsoft.Edge');
  const od = st?.remove.find((r) => r.id === 'Microsoft.OneDrive');
  const tws = setupTweaks();
  const apps = nw.apps || [];
  const step = (n, title, sub, extra = '') => `<div class="shead"><span class="snum">${n}</span><div><h2>${title}</h2><span>${sub}</span></div>${extra}</div>`;
  const row = (kind, key, title, about, on, opts = {}) => `<label class="arow srow2 ${opts.dis ? 'dis' : ''}"><input type="checkbox" data-kind="${kind}" data-key="${esc(key)}" ${on ? 'checked' : ''} ${opts.dis ? 'disabled' : ''}>
      <div style="min-width:0"><div class="t">${esc(title)}${opts.badge || ''}</div><div class="a">${esc(about)}</div></div>${opts.side || ''}</label>`;
  const restartNote = { explorer: 'Reštart Prieskumníka', logoff: 'Po odhlásení', reboot: 'Po reštarte' };
  body.innerHTML = `
    <div class="card sintro land"><div class="sintro-art">${ICON.win}</div><div>
      <b>Nový Windows za pár minút</b>
      <span>Vyber prehliadač a appky, ja ich stiahnem priamo od výrobcov cez winget (správcu balíkov vo Windowse). K tomu odstránim predinštalovaný balast a vypnem reklamy a otravné ponuky. Všetko naraz, s jedným oknom UAC a s bodom obnovenia, ak chceš.</span></div></div>
    ${st && !st.winget ? `<div class="card recbar warn"><div>${ICON.warn}<div><b>Chýba winget, bez neho appky nenainštalujem.</b><span>Je súčasťou „Inštalátora aplikácií“ z Microsoft Store. Na Windows 11 býva hneď, na staršom Windowse 10 ho treba doinštalovať.</span></div></div><button class="btn small" id="getWinget">Otvoriť Microsoft Store</button></div>` : ''}

    <section class="sstep">${step(1, 'Prehliadač', 'Ktorý chceš používať namiesto Edge?')}
      <div class="stiles b4">${browsers.map(appTile).join('')}</div>
      <div class="card list sopts">
        ${edge ? row('drop', edge.id, 'Odinštalovať Microsoft Edge', st.edge_removable ? edge.about : 'Microsoft to dovoľuje len v EÚ a niekoľkých ďalších krajinách Európy. Tvoja oblasť vo Windowse to neumožňuje, Edge môžeš len stlmiť nižšie (bez spúšťania na pozadí).', nw.drop.has(edge.id), { dis: !edge.installed || !st.edge_removable, badge: edge.installed ? '' : '<span class="badge maybe">Nie je nainštalovaný</span>' }) : ''}
        <div class="arow srow2 nob"><span class="ricon">${ICON.star}</span><div style="min-width:0"><div class="t">Predvolený prehliadač</div><div class="a">Windows nedovolí appkám nastaviť ho za teba. Po inštalácii klikni sem, vyber prehliadač a „Nastaviť ako predvolené“.</div></div><button class="btn small" id="setDefault">Otvoriť nastavenia</button></div>
      </div>
    </section>

    <section class="sstep">${step(2, 'Appky', 'Stiahnu sa najnovšie verzie, bez lišt a ponúk navyše.', `<span class="spill" id="pickN"></span>`)}
      ${SETUP_CATS.map(([cat, title, icon]) => { const list = st ? st.apps.filter((a) => a.cat === cat) : []; return list.length ? `<h3 class="cat">${ICON[icon]}${title}</h3><div class="stiles">${list.map(appTile).join('')}</div>` : ''; }).join('')}
    </section>

    <section class="sstep">${step(3, 'Odstrániť', 'Predinštalované appky, ktoré väčšina ľudí nikdy neotvorí. Všetky sa dajú vrátiť z Microsoft Store.', apps.length ? `<button class="btn small ghost" data-all="appx">${apps.every((a) => nw.appx.has(a.full)) ? 'Zrušiť výber' : 'Vybrať všetko'}</button>` : '')}
      <div class="card list">
        ${od?.installed ? row('drop', od.id, 'OneDrive', od.about, nw.drop.has(od.id), { badge: (wn.facts?.onedrive_folders || []).length ? `<span class="badge lv-amber">Zálohuje ${esc(wn.facts.onedrive_folders.join(', '))}</span>` : '' }) : ''}
        ${apps.length ? apps.map((a) => row('appx', a.full, a.title, a.about, nw.appx.has(a.full))).join('') : `<div class="empty">${ICON.check}Predinštalovaný balast už je preč.</div>`}
      </div>
    </section>

    <section class="sstep">${step(4, 'Nastavenia', 'Menej reklám a otravných ponúk, praktickejší Prieskumník. Každé sa dá vrátiť v Histórii.', tws.length ? `<button class="btn small ghost" data-all="tw">${tws.every((t) => nw.tw.has(t.key)) ? 'Zrušiť výber' : 'Vybrať všetko'}</button>` : '')}
      <div class="card list">${tws.length ? tws.map((t) => row('tw', t.key, t.title, t.about, nw.tw.has(t.key), { badge: restartNote[t.restart] ? `<span class="badge maybe">${restartNote[t.restart]}</span>` : '', side: t.admin ? `<span class="sadm" data-tip="Pre celý počítač, potrebuje povolenie správcu.">${SHIELD}</span>` : '' })).join('') : `<div class="empty">${ICON.check}Odporúčané nastavenia už máš.</div>`}</div>
    </section>

    <div class="setupbar" id="setupBar"><div class="sbsum" id="sbSum"></div><button class="btn primary" id="setupGo">${ICON.bolt}Spustiť</button></div>`;

  $$('.stile', body).forEach((b) => (b.onclick = () => {
    const id = b.dataset.id;
    nw.pick.has(id) ? nw.pick.delete(id) : nw.pick.add(id);
    nw.touched = true;
    b.classList.toggle('on', nw.pick.has(id));
    b.setAttribute('aria-pressed', nw.pick.has(id));
    setupSum();
  }));
  $$('input[data-kind]', body).forEach((c) => (c.onchange = () => {
    const set = { drop: nw.drop, appx: nw.appx, tw: nw.tw }[c.dataset.kind];
    c.checked ? set.add(c.dataset.key) : set.delete(c.dataset.key);
    nw.touched = true;
    setupSum();
  }));
  $$('[data-all]', body).forEach((b) => (b.onclick = () => {
    const all = b.dataset.all === 'appx' ? apps.map((a) => a.full) : tws.map((t) => t.key);
    const set = nw[b.dataset.all];
    const full = all.every((k) => set.has(k));
    all.forEach((k) => (full ? set.delete(k) : set.add(k)));
    nw.touched = true;
    renderSetup();
  }));
  $('#setDefault').onclick = () => invoke('open_system', { target: 'defaultapps' }).catch((e) => toast(String(e), 'err'));
  if ($('#getWinget')) $('#getWinget').onclick = () => invoke('open_system', { target: 'appinstaller' }).catch((e) => toast(String(e), 'err'));
  $('#setupGo').onclick = setupConfirm;
  bindTips(body);
  setupSum();
}

function setupSum() {
  const c = setupCounts();
  const parts = [
    [c.inst, 'appku nainštalovať', 'appky nainštalovať', 'appiek nainštalovať', 'app'],
    [c.drop + c.appx, 'appku odstrániť', 'appky odstrániť', 'appiek odstrániť', 'trash'],
    [c.tw, 'nastavenie', 'nastavenia', 'nastavení', 'gear'],
  ].filter(([n]) => n);
  $('#sbSum').innerHTML = parts.length ? parts.map(([n, a, b, cc, ic]) => `<span>${ICON[ic]}<b class="num">${n}</b> ${plural(n, a, b, cc)}</span>`).join('') : '<span class="dim">Vyber, čo chceš urobiť</span>';
  $('#setupGo').disabled = !parts.length || (c.inst && nw.st && !nw.st.winget && !c.drop && !c.appx && !c.tw);
  const pn = $('#pickN');
  if (pn) pn.textContent = c.inst ? `Vybrané: ${c.inst}` : '';
  $('#setupBar').classList.toggle('lit', parts.length > 0);
}

function setupActions() {
  const st = nw.st, list = [];
  const tws = setupTweaks().filter((t) => nw.tw.has(t.key));
  tws.forEach((t) => list.push({ a: { op: 'startup', id: `tweak:${t.key}`, name: t.title, toggle: { t: 'tweak', key: t.key }, enable: true }, kind: 'tw', label: t.title, icon: t.icon || 'gear', admin: t.admin }));
  (nw.apps || []).filter((a) => nw.appx.has(a.full)).forEach((a) => list.push({ a: { op: 'uninstall', full: a.full, name: a.title }, kind: 'appx', label: a.title, icon: 'trash' }));
  (st?.remove || []).filter((r) => nw.drop.has(r.id)).forEach((r) => list.push({ a: { op: 'winget', id: r.id, name: r.name, install: false }, kind: 'drop', label: r.name, icon: 'trash', admin: !r.user }));
  if (st?.winget) (st.apps || []).filter((a) => nw.pick.has(a.id) && !a.installed).forEach((a) => list.push({ a: { op: 'winget', id: a.id, name: a.name, install: true }, kind: 'inst', label: a.name, icon: a.cat === 'browser' ? 'globe' : 'app', admin: !a.user }));
  if (tws.some((t) => t.restart === 'explorer')) list.push({ a: { op: 'restart_explorer' }, kind: 'sys', label: 'Reštart Prieskumníka', icon: 'restart', quiet: true });
  return { list, tws };
}

function setupConfirm() {
  const { list, tws } = setupActions();
  if (!list.length) return;
  const admin = list.some((x) => x.admin || x.a.id === 'Microsoft.Edge') || tws.some((t) => t.admin);
  const n = (k) => list.filter((x) => x.kind === k).length;
  const m = modal(`<h3>Spustiť nastavenie Windowsu?</h3>
    <div class="mlist">
      ${n('inst') ? `<div class="mrow wrap"><span class="ricon s-mint">${ICON.app}</span><div><b>Nainštalovať ${n('inst')} ${plural(n('inst'), 'appku', 'appky', 'appiek')}</b><span>${esc(list.filter((x) => x.kind === 'inst').map((x) => x.label).join(', '))}</span></div></div>` : ''}
      ${n('drop') + n('appx') ? `<div class="mrow wrap"><span class="ricon s-rec">${ICON.trash}</span><div><b>Odstrániť ${n('drop') + n('appx')} ${plural(n('drop') + n('appx'), 'appku', 'appky', 'appiek')}</b><span>${esc(list.filter((x) => x.kind === 'drop' || x.kind === 'appx').map((x) => x.label).join(', '))}</span></div></div>` : ''}
      ${n('tw') ? `<div class="mrow wrap"><span class="ricon s-amber">${ICON.gear}</span><div><b>Zmeniť ${n('tw')} ${plural(n('tw'), 'nastavenie', 'nastavenia', 'nastavení')}</b><span>${esc(list.filter((x) => x.kind === 'tw').map((x) => x.label).join(', '))}</span></div></div>` : ''}
    </div>
    ${n('inst') ? '<p class="mp">Inštalácia trvá podľa rýchlosti internetu, väčšinou pár minút. Počas nej môžeš PC používať.</p>' : ''}
    ${admin ? `<p class="mnote">${SHIELD}Raz sa objaví okno UAC, potvrď ho. Ostatné ide samo.</p>` : ''}
    <div class="mact"><button class="btn" data-close>Zrušiť</button><button class="btn primary" id="sGo">Spustiť</button></div>`);
  $('#sGo', m).onclick = () => { closeModal(); setupRun(list); };
}

async function setupRun(list) {
  nw.busy = true;
  const body = $('#setupBody');
  const visible = list.filter((x) => !x.quiet);
  body.innerHTML = `<div class="card srun land">
      <div class="srun-top"><div class="srun-art"><svg viewBox="0 0 52 52"><circle class="rt" cx="26" cy="26" r="21"/><circle class="rv" id="srRing" cx="26" cy="26" r="21" stroke-dasharray="${2 * Math.PI * 21}" stroke-dashoffset="${2 * Math.PI * 21}"/></svg><span class="num" id="srPct">0 %</span></div>
        <div><b id="srNow">Pripravujem…</b><span id="srSub">${visible.length} ${plural(visible.length, 'krok', 'kroky', 'krokov')} · ak sa objaví okno UAC, potvrď ho</span></div></div>
      <div class="srun-list">${visible.map((x, i) => `<div class="sri" data-i="${i}"><span class="ck"></span>${ICON[x.icon] || ICON.gear}<span>${esc(x.label)}</span></div>`).join('')}</div>
    </div>`;
  setStatus('Nastavujem Windows', 'Inštalujem a upravujem, chvíľu to potrvá.', 'amber', 0);
  const C = 2 * Math.PI * 21;
  const order = visible.map((x, i) => [x.admin ? 1 : 0, i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, i]) => i);
  const show = (p) => {
    if (!p || !p.total) return;
    const f = Math.min(1, p.done / p.total);
    $('#srRing') && ($('#srRing').style.strokeDashoffset = C * (1 - f));
    $('#srPct') && ($('#srPct').textContent = `${Math.round(f * 100)} %`);
    if (p.current && $('#srNow')) {
      const x = visible.find((v) => v.label === p.current);
      $('#srNow').textContent = x?.kind === 'inst' ? `Inštalujem ${p.current}…` : x?.kind === 'drop' || x?.kind === 'appx' ? `Odstraňujem ${p.current}…` : p.current === 'Bod obnovenia systému' ? 'Vytváram bod obnovenia…' : `Mením: ${p.current}`;
      $$('.sri', body).forEach((r) => r.classList.toggle('cur', visible[+r.dataset.i]?.label === p.current));
    }
    // The backend does the user-level steps first, then the admin ones in one UAC prompt.
    const past = new Set(order.slice(0, Math.max(0, p.done - (p.total - list.length))));
    $$('.sri', body).forEach((r) => r.classList.toggle('past', past.has(+r.dataset.i) && !r.classList.contains('cur')));
    setStatus('Nastavujem Windows', p.current ? `${p.current}` : 'Pracujem…', 'amber', f);
  };
  let polling = true;
  (async () => { while (polling) { show(await invoke('actions_progress').catch(() => null)); await new Promise((r) => setTimeout(r, 500)); } })();
  const res = await invoke('actions_apply', { restore: wantRestore(), actions: list.map((x) => x.a) })
    .catch((e) => list.map(() => ({ ok: false, error: String(e) })));
  polling = false;
  nw.busy = false;
  nw.result = list.map((x, i) => ({ ...x, ok: !!res[i]?.ok, error: res[i]?.error })).filter((x) => !x.quiet);
  // Everything we changed needs a fresh look.
  nw.st = null; wn.apps = null; tweakStates = null; helperDirty = true; startupItems = null;
  nw.pick.clear(); nw.drop.clear(); nw.touched = false;
  idleStatus();
  renderSetupResult();
}

function renderSetupResult() {
  const r = nw.result, ok = r.filter((x) => x.ok), bad = r.filter((x) => !x.ok);
  const inst = ok.filter((x) => x.kind === 'inst');
  const browser = inst.find((x) => x.icon === 'globe');
  const restart = r.some((x) => x.ok && x.kind === 'tw' && (tweakStates || []).find((t) => t.title === x.label)?.restart === 'reboot');
  $('#setupBody').innerHTML = `<div class="card sdone land">
      <div class="sdone-top">${ring(1, bad.length && !ok.length ? 'bad' : 'ok')}
        <div><b>${bad.length ? (ok.length ? `Hotovo, ${bad.length} ${plural(bad.length, 'vec sa nepodarila', 'veci sa nepodarili', 'vecí sa nepodarilo')}` : 'Nepodarilo sa to') : 'Windows je nastavený'}</b>
        <span>${ok.length} ${plural(ok.length, 'krok', 'kroky', 'krokov')} hotových${inst.length ? ` · ${inst.length} ${plural(inst.length, 'nová appka', 'nové appky', 'nových appiek')}` : ''}. Všetko nájdeš v Histórii.</span></div></div>
      <div class="srun-list done">${r.map((x, i) => `<div class="sri ${x.ok ? 'ok' : 'bad'} land" style="--i:${Math.min(i, 20)}"><span class="ck">${x.ok ? ICON.check : ICON.x}</span>${ICON[x.icon] || ICON.gear}<span>${esc(x.label)}${x.error ? `<em>${esc(x.error)}</em>` : ''}</span></div>`).join('')}</div>
      ${browser ? `<div class="card recbar inset"><div>${ICON.star}<div><b>Nastav ${esc(browser.label)} ako predvolený prehliadač</b><span>Windows to appkám nedovolí urobiť samým. V nastaveniach vyber ${esc(browser.label)} a klikni „Nastaviť ako predvolené“.</span></div></div><button class="btn small primary" id="setDefault2">Otvoriť nastavenia</button></div>` : ''}
      ${restart ? `<p class="why">Niektoré zmeny sa prejavia až po reštarte PC.</p>` : ''}
      <div class="mact"><button class="btn" id="setupAgain">${ICON.restart}Späť na výber</button></div>
    </div>`;
  if ($('#setDefault2')) $('#setDefault2').onclick = () => invoke('open_system', { target: 'defaultapps' }).catch((e) => toast(String(e), 'err'));
  $('#setupAgain').onclick = () => { nw.result = null; loadSetup(); };
  if (ok.length) toast(bad.length ? `Hotovo, ale ${bad.length} ${plural(bad.length, 'vec sa nepodarila', 'veci sa nepodarili', 'vecí sa nepodarilo')}.` : 'Windows je nastavený', bad.length ? 'err' : 'ok');
}

$('#setupRefresh').onclick = () => { nw.st = null; nw.result = null; loadSetup(); };
views.setup = { enter() { if (nw.result || nw.busy) return; loadSetup(); } };

/* ========================================================== STABILITY */
const sb = { report: null, disks: null, deep: null, deepBusy: false };
const fmtDate = (unix) => new Date(unix * 1000).toLocaleString(LOCALE, { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

async function loadStability() {
  if (!startupItems) invoke('autostart_list').then((x) => { startupItems = x; }).catch(() => {});
  if (!sb.report) $('#stabBody').innerHTML = scanCard('Čítam denník Windowsu', 'Pády, modré obrazovky, hardvérové chyby a disky za posledných 30 dní.', ['Systémový denník', 'Pády appiek', 'Disky']);
  const cl = checklist($('#stabBody'));
  const r = invoke('stability_report').then((x) => { cl.tick(0); cl.tick(1); return x; });
  const d = cl.step(2, invoke('disks_list').catch(() => []));
  if (!specs) specs = await invoke('pc_specs').catch(() => null);
  [sb.report, sb.disks] = await Promise.all([r, d]);
  await cl.settle();
  renderStability();
}

/** Turns the report into plain-language findings. */
function stabilityTips(r) {
  const tips = [];
  if (!r) return tips;
  const intel1314 = /i[579]-1[34]\d{3}/i.test(specs?.cpu || '');
  const bs = r.blue_screens;
  if (bs.length) {
    const codes = {};
    bs.forEach((b) => (codes[b.code] = codes[b.code] || { ...b, n: 0 }).n++);
    const top = Object.values(codes).sort((a, b) => b.n - a.n);
    tips.push({ level: 'high', icon: 'warn', title: `${bs.length} ${plural(bs.length, 'modrá obrazovka', 'modré obrazovky', 'modrých obrazoviek')} za ${r.days} dní`,
      text: top[0].meaning || 'Presnú príčinu ukáže výpis pádu.',
      list: top.map((c) => [`${c.name || 'Neznámy kód'} (${c.code})`, `${c.n}×`]),
      steps: [r.whea_fatal || top.some((c) => /WHEA|CLOCK_WATCHDOG/.test(c.name)) ? 'Ak máš zapnuté pretaktovanie alebo undervolt, vráť ho na predvolené.' : 'Aktualizuj ovládač grafiky a čipovej sady od výrobcu.',
        'Ak to začalo po zapnutí XMP/EXPO, skús nižšiu rýchlosť RAM.', 'Presný ovládač, ktorý pád spôsobil, ukáže výpis (C:\\Windows\\Minidump) v appke WinDbg alebo BlueScreenView.'] });
  }
  if (r.whea_fatal || r.whea_corrected > 5) {
    tips.push({ level: r.whea_fatal ? 'high' : 'mid', icon: 'cpu', title: r.whea_fatal ? `Hardvérové chyby: ${r.whea_fatal}× neopraviteľná` : `Hardvér hlási opravené chyby (${r.whea_corrected}×)`,
      text: 'Windows zachytil chybu priamo z procesora, pamäte alebo PCIe zbernice (WHEA). Toto nie je problém softvéru: väčšinou nestabilné pretaktovanie, undervolt, XMP, alebo napätie procesora.' +
        (intel1314 ? ' Máš Intel 13. alebo 14. generácie, ktoré majú známy problém s nestabilitou. Intel ho opravil v BIOSe.' : ''),
      steps: [intel1314 ? 'Aktualizuj BIOS dosky na najnovšiu verziu, obsahuje opravu mikrokódu od Intelu. Potom nechaj nastavenia napájania na „Intel Default“.' : 'Vráť pretaktovanie a undervolt na predvolené.',
        'Ak to nepomôže, otestuj pamäť (MemTest86) a skús vypnúť XMP/EXPO.'] });
  }
  if (r.sudden_offs.length) {
    tips.push({ level: r.sudden_offs.length > 2 ? 'mid' : 'low', icon: 'power', title: `PC sa ${r.sudden_offs.length}× vyplo bez riadneho vypnutia`,
      text: 'Bez modrej obrazovky: výpadok prúdu, podržanie vypínača, alebo zamrznutie, po ktorom si ho reštartoval. Ak sa vypína samo počas hry, často to býva zdroj alebo prehrievanie.',
      list: r.sudden_offs.slice(-5).reverse().map((t) => [fmtDate(t), '']) });
  }
  if (r.gpu_resets.length) {
    tips.push({ level: r.gpu_resets.length > 2 ? 'mid' : 'low', icon: 'gpu', title: `Ovládač grafiky sa ${r.gpu_resets.length}× reštartoval`,
      text: `Obrazovka na chvíľu sčernela a ovládač${r.gpu_driver ? ` (${r.gpu_driver})` : ''} sa obnovil. Príčinou býva ovládač, pretaktovanie grafiky alebo prehrievanie.`,
      steps: ['Aktualizuj ovládač grafiky, ideálne čistou inštaláciou.', 'Ak máš grafiku pretaktovanú (MSI Afterburner a podobne), vráť ju na predvolené.', 'Zmeraj FPS v záložke Hry, uvidíš aj teplotu grafiky.'] });
  }
  if (r.disk_errors || r.disk_resets) {
    tips.push({ level: 'high', icon: 'drive', title: 'Disk hlási chyby',
      text: `${r.disk_errors ? `${r.disk_errors}× chyba čítania alebo zápisu` : ''}${r.disk_errors && r.disk_resets ? ', ' : ''}${r.disk_resets ? `${r.disk_resets}× reset radiča` : ''}. Zálohuj dôležité dáta a pozri zdravie diskov nižšie.`,
      steps: ['Spusti hĺbkovú kontrolu nižšie (opotrebenie, chyby, teplota).', 'Pri SATA diskoch skús iný kábel alebo port.', 'Aktualizuj firmvér SSD cez appku výrobcu.'] });
  }
  return tips;
}

function healthBadge(d, rel) {
  const bad = d.health && d.health !== 'Healthy';
  const worn = rel?.wear != null && rel.wear >= 80;
  const unc = (rel?.read_unc || 0) + (rel?.write_unc || 0);
  if (bad || unc > 0) return '<span class="badge lv-rec">Problém</span>';
  if (worn || (rel?.temp != null && rel.temp >= 70)) return '<span class="badge lv-amber">Pozor</span>';
  return '<span class="badge needed">V poriadku</span>';
}

function bootChart(boots) {
  const b = [...boots].filter((x) => x.boot > 0).sort((x, y) => x.at.localeCompare(y.at)).slice(-20);
  if (!b.length) return '<div class="empty">Windows nemá zaznamenané časy štartu.</div>';
  const max = Math.max(...b.map((x) => x.boot));
  const avg = b.reduce((a, x) => a + x.boot, 0) / b.length;
  const first = b.slice(0, Math.max(1, Math.floor(b.length / 3))), last = b.slice(-Math.max(1, Math.floor(b.length / 3)));
  const mean = (arr) => arr.reduce((a, x) => a + x.boot, 0) / arr.length;
  const trend = b.length >= 6 ? mean(last) / mean(first) : 1;
  const latest = b.at(-1);
  return `<div class="bootsum"><div><span class="k">Posledný štart</span><span class="v num">${sk(latest.boot / 1000, 0)}<small>s</small></span></div>
      <div><span class="k">Priemer</span><span class="v num">${sk(avg / 1000, 0)}<small>s</small></span></div>
      <div><span class="k">Po prihlásení</span><span class="v num">${sk(latest.post / 1000, 0)}<small>s</small></span></div></div>
    <div class="bars">${b.map((x) => `<div class="bcol" data-tip="${esc(new Date(x.at).toLocaleString(LOCALE))}: ${sk(x.boot / 1000, 1)} s (systém ${sk(x.main / 1000, 1)} s, po prihlásení ${sk(x.post / 1000, 1)} s)"><i class="m" style="height:${(x.main / max) * 100}%"></i><i class="p" style="height:${(x.post / max) * 100}%"></i></div>`).join('')}</div>
    <div class="blegend"><span class="m">Štart systému</span><span class="p">Po prihlásení (appky zo spúšťania)</span></div>
    ${trend > 1.3 ? `<p class="why warn">Štart sa za posledné týždne predĺžil o ${sk((trend - 1) * 100, 0)} %. Časť „po prihlásení“ rastie, keď pribúdajú appky v spúšťaní.</p>` : ''}
    ${latest.post > 30000 ? '<p class="why">Po prihlásení to trvá dlho. To sú appky, ktoré sa spúšťajú s Windowsom.</p><button class="btn small" id="toStartup">Pozrieť, čo sa spúšťa</button>' : ''}`;
}

/** Apps, services and drivers that delayed boots, as Windows logged them. */
function slowList(slow) {
  if (!slow.length) return '';
  const by = new Map();
  for (const x of slow) {
    if (!x.name) continue;
    const k = `${x.kind}:${x.name.toLowerCase()}`;
    const a = by.get(k) || { ...x, n: 0, sum: 0, max: 0 };
    a.n++; a.sum += x.extra; a.max = Math.max(a.max, x.extra);
    by.set(k, a);
  }
  const list = [...by.values()].map((a) => ({ ...a, avg: a.sum / a.n })).filter((a) => a.avg >= 300).sort((a, b) => b.avg * b.n - a.avg * a.n).slice(0, 10);
  if (!list.length) return '';
  const kind = { app: ['Appka', 'app'], service: ['Služba', 'gear'], driver: ['Ovládač', 'cpu'], device: ['Zariadenie', 'usb'], other: ['Systém', 'win'] };
  const auto = (name) => (startupItems || []).find((i) => i.enabled && (i.app || i.name).toLowerCase().includes(name.toLowerCase().replace(/\.exe$/, '')));
  return `<h3 class="cat">${ICON.clock}Čo zdržiava štart</h3><div class="card list">${list.map((a) => {
    const [label, ic] = kind[a.kind] || kind.other;
    const au = a.kind === 'app' || a.kind === 'service' ? auto(a.name) : null;
    return `<div class="arow withicon"><span class="ricon s-${a.avg > 3000 ? 'amber' : 'off'}">${ICON[ic]}</span>
      <div style="min-width:0"><div class="t">${esc(a.name)}<span class="badge maybe">${label}</span></div>
      <div class="a">Zdržala štart o ${sk(a.avg / 1000, 1)} s${a.n > 1 ? ` (${a.n}× za 60 dní, najviac ${sk(a.max / 1000, 1)} s)` : ''}</div></div>
      ${au ? `<button class="btn small toauto2" data-q="${esc(au.app || au.name)}">Vypnúť zo spúšťania…</button>` : '<span></span>'}</div>`;
  }).join('')}</div>
  <div class="note">Windows si pri každom štarte zapisuje, čo ho zdržalo dlhšie, než je obvyklé. Pri ovládačoch a službách Windowsu pomôže skôr aktualizácia ako vypnutie.</div>`;
}

function renderStability() {
  const r = sb.report;
  const tips = stabilityTips(r);
  const actions = [];
  const relById = new Map((sb.deep?.disks || []).map((x) => [x.id, x]));
  $('#stabCount').textContent = tips.filter((t) => t.level === 'high').length || '';
  const stat = (k, v, cls = '') => `<div class="card stat ${cls}"><div class="k">${k}</div><div class="v num">${v}</div></div>`;
  $('#stabBody').innerHTML = `
    ${r && !r.read_ok ? '<div class="card info"><p>Denník Windowsu sa nepodarilo prečítať celý. Výsledky môžu byť neúplné.</p></div>' : ''}
    <div class="stats">
      ${stat('Modré obrazovky', sk(r?.blue_screens.length || 0), r?.blue_screens.length ? 'bad' : '')}
      ${stat('Náhle vypnutia', sk(r?.sudden_offs.length || 0))}
      ${stat('Hardvérové chyby', sk((r?.whea_fatal || 0) + (r?.whea_corrected || 0)), r?.whea_fatal ? 'bad' : '')}
      ${stat('Pády appiek', sk((r?.apps || []).reduce((a, x) => a + x.count, 0)))}
    </div>
    <div class="hint">Za posledných ${r?.days || 30} dní, z denníka udalostí Windowsu.</div>
    ${tips.length ? tipCards(tips, actions, { open: true }) : `<div class="card empty">${ICON.check}Žiadne modré obrazovky, hardvérové chyby ani problémy s diskom. Systém je stabilný.</div>`}

    ${r?.apps.length ? `<h2>Pády a zamrznutia appiek</h2><div class="card list">${r.apps.map((a) => `<div class="arow withicon crow2"><span class="ricon s-${a.count > 2 ? 'rec' : 'amber'}">${ICON.x}</span>
      <div style="min-width:0"><div class="t">${esc(a.app)}${a.hint ? `<span class="badge maybe">${esc(a.hint)}</span>` : ''}</div>
      <div class="a">${a.count ? `${a.count}× pád` : ''}${a.count && a.hangs ? ', ' : ''}${a.hangs ? `${a.hangs}× nereagovala` : ''} · naposledy ${fmtDate(a.last)}${a.module ? ` · modul ${esc(a.module)}` : ''}</div></div><span></span></div>`).join('')}</div>
      <div class="note">Keď hra padá v module ovládača grafiky (nvwgf2umx, amdxx64…), býva to ovládač, pretaktovanie grafiky alebo nestabilný procesor, nie samotná hra.</div>` : ''}

    <div class="h2row"><h2>Disky</h2><button class="btn small" id="deepGo" ${sb.deepBusy ? 'disabled' : ''}>${SHIELD}${sb.deep ? 'Skontrolovať znova' : 'Hĺbková kontrola'}</button></div>
    <div class="hint">Hĺbková kontrola si vypýta povolenie správcu a prečíta opotrebenie SSD, teplotu a chyby. Zároveň zistí, ako dlho štartuje PC.</div>
    <div class="card list">${(sb.disks || []).length ? sb.disks.map((d) => {
      const rel = relById.get(d.id);
      return `<div class="arow withicon"><span class="ricon">${ICON.drive}</span>
        <div style="min-width:0"><div class="t">${esc(d.name)}${healthBadge(d, rel)}${d.system ? '<span class="badge maybe">Systémový</span>' : ''}</div>
        <div class="a">${esc(d.media === 'Unspecified' ? '' : d.media)} ${esc(d.bus)} · ${bytes(d.size)}${d.health && d.health !== 'Healthy' ? ` · stav: ${esc(d.health)}` : ''}</div>
        ${rel ? `<div class="drel">
          ${rel.wear != null ? `<span>Opotrebenie <b>${rel.wear} %</b></span>` : ''}${rel.temp != null ? `<span>Teplota <b>${rel.temp} °C</b>${rel.temp_max ? ` (max ${rel.temp_max} °C)` : ''}</span>` : ''}
          ${rel.hours != null ? `<span>Zapnutý <b>${sk(rel.hours)} h</b></span>` : ''}${(rel.read_unc || 0) + (rel.write_unc || 0) > 0 ? `<span class="bad">Neopravené chyby <b>${(rel.read_unc || 0) + (rel.write_unc || 0)}</b></span>` : ''}
        </div>` : ''}</div><span></span></div>`;
    }).join('') : '<div class="empty">Zoznam diskov sa nepodarilo načítať.</div>'}</div>
    ${(sb.disks || []).some((d) => d.system && d.media === 'HDD') ? `<div class="card tipcard lvl-high" style="margin-top:12px"><div class="ti">${ICON.drive}</div><div class="tb"><div class="tt"><span>Windows beží z klasického pevného disku</span></div><div class="tx">Toto je najväčšia brzda, akú PC môže mať. Aj lacný SSD zrýchli štart, appky aj hry niekoľkonásobne. Žiadna optimalizácia Windowsu sa tomu nevyrovná.</div></div></div>` : ''}
    ${(sb.deep?.disks || []).some((x) => x.wear != null && x.wear >= 80) ? `<div class="card tipcard lvl-high" style="margin-top:12px"><div class="ti">${ICON.warn}</div><div class="tb"><div class="tt"><span>SSD je takmer opotrebovaný</span></div><div class="tx">Pri opotrebení nad 80 % sa blíži koniec jeho garantovanej životnosti. Zálohuj si dáta a plánuj výmenu.</div></div></div>` : ''}

    ${sb.deep ? `<h2>Ako dlho štartuje PC</h2><div class="card boot">${bootChart(sb.deep.boots)}</div>${slowList(sb.deep.slow || [])}` : ''}
  `;
  $$('#stabBody [data-a]').forEach((b) => (b.onclick = () => actions[+b.dataset.a]?.()));
  bindTipCards($('#stabBody'));
  $('#deepGo').onclick = runDeep;
  $$('#stabBody .toauto2').forEach((b) => (b.onclick = () => { su.q = b.dataset.q.toLowerCase(); su.kind = 'all'; $('#startupSearch').value = b.dataset.q; setView('startup'); }));
  if ($('#toStartup')) $('#toStartup').onclick = () => setView('startup');
  bindTips($('#stabBody'));
}

async function runDeep() {
  sb.deepBusy = true;
  renderStability();
  toast('Potvrď okno UAC, hĺbková kontrola trvá pár sekúnd.');
  try { sb.deep = await invoke('deep_check'); }
  catch (e) { toast(String(e), 'err'); }
  sb.deepBusy = false;
  renderStability();
  if (current === 'history') renderHistory();
}

$('#stabRefresh').onclick = () => { sb.report = null; loadStability(); };
views.stability = { enter() { loadStability(); } };

/* ---------------------------------------------------------- restore points */
const wantRestore = () => localStorageGet('restorePoint') !== 'off';
let restoreInfo = null;
async function restoreCard() {
  restoreInfo = await invoke('restore_status').catch(() => null);
  const box = $('#restoreBox');
  if (!box) return;
  const r = restoreInfo;
  const on = wantRestore();
  const points = sb.deep?.restore || [];
  box.innerHTML = `<div class="arow withicon srow ${on ? '' : 'isoff'}"><span class="ricon">${ICON.shield}</span>
    <div style="min-width:0"><div class="t">Bod obnovenia pred zmenami${r?.protection === false ? '<span class="badge lv-amber">Ochrana systému je vypnutá</span>' : ''}</div>
    <div class="a">Pred prvými zmenami dňa vytvorím bod obnovenia systému. Ak by sa niečo pokazilo tak, že sa ani nespustím, vrátiš PC cez Obnovenie systému. Stojí to jedno okno UAC denne.
      ${r?.last ? `<br>Posledný bod obnovenia: ${fmtDate(r.last)}.` : ''}${r?.error ? `<br><span class="bad">Posledný pokus: ${esc(r.error)}</span>` : ''}</div>
    ${points.length ? `<div class="a">Body obnovenia v systéme: ${points.slice(-3).reverse().map((p) => `${esc(p.desc)} (${new Date(p.at).toLocaleDateString(LOCALE)})`).join(', ')}</div>` : ''}
    <div class="ract">${r?.protection === false ? `<button class="btn small" id="rpEnable">${SHIELD}Zapnúť ochranu systému</button>` : `<button class="btn small" id="rpNow">${SHIELD}Vytvoriť teraz</button>`}</div></div>
    <div class="sw"><label class="switch"><input type="checkbox" id="rpToggle" ${on ? 'checked' : ''}><i></i></label></div></div>`;
  $('#rpToggle').onchange = (e) => { localStorageSet('restorePoint', e.target.checked ? 'on' : 'off'); restoreCard(); };
  const run = async (op, msg) => {
    const res = await invoke('actions_apply', { actions: [{ op }] }).catch((e) => [{ ok: false, error: String(e) }]);
    toast(res[0]?.ok ? msg : res[0]?.error || 'Nepodarilo sa.', res[0]?.ok ? 'ok' : 'err');
    loadHistory();
  };
  if ($('#rpNow')) $('#rpNow').onclick = () => run('restore_point', 'Bod obnovenia vytvorený.');
  if ($('#rpEnable')) $('#rpEnable').onclick = () => run('enable_protection', 'Ochrana systému zapnutá.');
}

/* ========================================================== TUNING (OC assistant) */
// WhatsInside never sets clocks or voltages itself. It says what to change
// where, then checks the result: FPS before/after, temperatures, and
// whether WHEA errors, blue screens or driver resets showed up since.
const tn = { sess: null, log: [], live: [], loaded: false };

function cpuInfo(name = '') {
  const n = name.replace(/\((R|TM)\)/gi, '');
  const intel = /intel/i.test(n), amd = /amd|ryzen/i.test(n);
  const igen = /i[3579]-(\d{2})\d{2,3}([A-Z]*)/i.exec(n);
  const ultra = /core\s*ultra\s*\d\s*(\d)\d{2}([A-Z]*)/i.exec(n);
  const rz = /ryzen\s*\d\s*(\d)(\d{3})(X3D|X|G|GE)?/i.exec(n);
  return {
    name: n.replace(/\s+/g, ' ').trim(), intel, amd,
    intelGen: igen ? +igen[1] : 0, k: /\d{4,5}K/i.test(n),
    ultra: ultra ? +ultra[1] : 0,
    zen: rz ? { 1: 1, 2: 1.5, 3: 2, 4: 2, 5: 3, 7: 4, 8: 4, 9: 5 }[rz[1]] || 0 : 0,
    x3d: rz && /x3d/i.test(rz[3] || ''), series: rz ? +rz[1] * 1000 : 0,
  };
}

function tuneSteps() {
  const cpu = cpuInfo(specs?.cpu);
  const gpu = gpuCaps();
  const mods = specs?.ram_modules || [];
  const xmpOff = mods.some((m) => m.rated_speed && m.configured_speed && m.configured_speed < m.rated_speed - 150);
  const out = [];

  // RAM first: the safest real gain.
  out.push({ level: xmpOff ? 'high' : 'low', icon: 'ram', title: xmpOff ? 'Pamäť: zapni XMP/EXPO' : 'Pamäť beží na rýchlosti, na akú je predávaná',
    text: xmpOff ? `Moduly vedia ${sk(mods[0].rated_speed)} MT/s, bežia na ${sk(mods[0].configured_speed)} MT/s. Profil je overený výrobcom pamäte, je to najbezpečnejší zisk výkonu.`
      : (cpu.zen && cpu.zen <= 1.5 ? 'Na Ryzen 1000/2000 sa oplatí aj ladenie časovaní (Ryzen DRAM Calculator), procesor je na pamäť veľmi citlivý. To je ale pokročilé.' : 'Ďalšie ladenie časovaní pamäte dá pár percent a je časovo náročné. Neodporúčam, ak nemáš chuť testovať hodiny.'),
    steps: xmpOff ? ['V BIOSe zapni XMP (Intel) alebo EXPO/DOCP (AMD).', 'Po uložení sa prvý štart môže predĺžiť, to je normálne.'] : null });

  // CPU
  if (cpu.intel && cpu.intelGen >= 13 && cpu.intelGen <= 14) {
    out.push({ level: 'high', icon: 'cpu', title: 'Procesor: nepretaktovať, radšej poistiť',
      text: `${cpu.name} patrí do 13. a 14. generácie, ktorá sa pri vysokom napätí poškodzuje (problém „Vmin shift“). Intel to opravil mikrokódom v BIOSe. Pretaktovanie tu neodporúčam, mierny undervolt áno: nižšie teploty a menšie opotrebenie.`,
      steps: ['Aktualizuj BIOS dosky na najnovšiu verziu (obsahuje opravu mikrokódu).', 'V BIOSe vyber profil „Intel Default Settings“ (pri K procesoroch „Performance“).',
        'Voliteľne undervolt: znížiť AC Load Line (MSI: „CPU Lite Load“, ASUS: „AC Load Line“). Po každom kroku over stabilitu nižšie.'] });
  } else if (cpu.intel && cpu.ultra === 2) {
    out.push({ level: 'mid', icon: 'cpu', title: 'Procesor: profil Intel 200S Boost',
      text: 'Pre Core Ultra 200S má Intel oficiálny profil pretaktovania, ktorý nezruší záruku. Zrýchli hlavne pamäť a prepojenie v procesore.',
      steps: ['V BIOSe zapni „Intel 200S Boost“ (podľa výrobcu dosky môže byť v sekcii OC alebo Ai Tweaker).', 'Zapni XMP pre pamäť.'] });
  } else if (cpu.intel && cpu.k) {
    out.push({ level: 'low', icon: 'cpu', title: 'Procesor: pretaktovanie cez násobič',
      text: `${cpu.name} má odomknutý násobič. Zisk v hrách býva 3–8 %, za cenu vyšších teplôt. Rozumnejší je undervolt.`,
      steps: ['V BIOSe zvýš násobič všetkých jadier o 1 (100 MHz) a over stabilitu.', 'Sleduj teploty pod záťažou, drž ich pod 90 °C.'] });
  } else if (cpu.amd && cpu.zen >= 3) {
    out.push({ level: 'mid', icon: 'cpu', title: 'Procesor: PBO a Curve Optimizer',
      text: `${cpu.name} si takt riadi sám. Záporný Curve Optimizer mu dá nižšie napätie, takže bežne vyšší takt pri nižšej teplote. Typicky +2–5 % a o pár stupňov chladnejšie.` +
        (cpu.x3d && cpu.zen === 3 ? ' Pri 5800X3D BIOS Curve Optimizer väčšinou neponúka, použi nástroj PBO2 Tuner.' : ''),
      steps: ['BIOS → AMD Overclocking → Precision Boost Overdrive → Advanced.', 'Curve Optimizer → All Cores → Negative → začni s 10.', 'Over stabilitu nižšie, ak je stabilné, skús 15 až 20. Pri pádoch alebo WHEA chybách uber o 5.'] });
  } else if (cpu.amd && cpu.zen) {
    out.push({ level: 'low', icon: 'cpu', title: 'Procesor: zisk je hlavne v pamäti',
      text: `Pri ${cpu.name} dá pretaktovanie procesora málo. Rýchlejšia RAM v dvoch kanáloch a jej časovania pomôžu viac.`, steps: null });
  }

  // GPU
  if (gpu.nvidia) {
    const v = gpu.fg ? '0,950 V' : gpu.rtx ? '0,900 V' : '0,875 V';
    out.push({ level: 'mid', icon: 'gpu', title: 'Grafika: undervolt v MSI Afterburner',
      text: `Rovnaký alebo o trochu vyšší výkon pri nižšej spotrebe: ${gpu.name ? gpu.name.replace(/NVIDIA |GeForce /g, '') : 'karta'} býva o 50–100 W úspornejšia, chladnejšia a tichšia. Pretaktovanie navyše dá zvyčajne len 3–6 %.`,
      steps: ['Nainštaluj MSI Afterburner a otvor krivku napätia (Ctrl + F).', 'V záložke Hry pozri, na akom takte grafika beží počas hry (Grafika naživo).',
        `Nájdi bod okolo ${v} a vytiahni ho na tento takt. Všetky body vpravo od neho daj nižšie, aby krivka za ním bola rovná.`,
        'Apply, potom zmeraj FPS a hraj. Pri pádoch alebo resetoch ovládača pridaj 0,025 V.', 'Afterburner sa musí spúšťať so systémom, inak sa nastavenie po reštarte stratí.'] });
  } else if (gpu.amd) {
    out.push({ level: 'mid', icon: 'gpu', title: 'Grafika: undervolt v AMD Adrenalin',
      text: 'Nižšie napätie = nižšie teploty a vyšší takt, ktorý karta udrží. Adrenalin to vie sám, bez ďalších programov.',
      steps: ['AMD Software → Výkon → Ladenie → Undervolt GPU (predvoľba), alebo ručne zníž max. napätie o 50 mV.', 'Zmeraj FPS a hraj. Pri pádoch vráť o 25 mV späť.'] });
  }
  return out;
}

/* ---------------------------------------------------------- small stored documents */
async function storeGet(key, fallback) {
  try { const s = await invoke('store_get', { key }); return s ? JSON.parse(s) : fallback; } catch { return fallback; }
}
function storeSet(key, value) { return invoke('store_set', { key, value: JSON.stringify(value) }).catch(() => {}); }

/** Numbers that count up when they appear: <span data-n="12.5" data-d="1">. */
function countUp(root) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  $$('[data-n]', root).forEach((el) => {
    const to = +el.dataset.n, d = +(el.dataset.d || 0), t0 = performance.now(), dur = 650;
    if (calm || !isFinite(to)) { el.textContent = sk(to, d); return; }
    const step = (t) => {
      const p = Math.min(1, (t - t0) / dur), e = 1 - (1 - p) ** 3;
      el.textContent = sk(to * e, d);
      if (p < 1 && el.isConnected) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

/* ---------------------------------------------------------- tuning: session, live watch, journal */
const PARTS = { cpu: ['Procesor', 'cpu'], ram: ['Pamäť', 'ram'], gpu: ['Grafika', 'gpu'], other: ['Iné', 'gear'] };
const TUNE_DAYS = 2; // how long a step should hold before we call it stable
const nowSec = () => Math.floor(Date.now() / 1000);

function tuneSave() { storeSet('tune', { sess: tn.sess, log: tn.log }); }

/** Loaded once at startup, so an unfinished step keeps being watched after a restart. */
async function tuneInit() {
  const saved = await storeGet('tune', null);
  if (saved) { tn.sess = saved.sess || null; tn.log = saved.log || []; }
  else {
    // v0.9 kept the session in the webview's storage.
    try { const old = JSON.parse(localStorageGet('tuneSession') || 'null'); if (old?.at) { tn.sess = { id: old.at, part: 'other', ...old }; tuneSave(); } } catch {}
  }
  tn.loaded = true;
  if (tn.sess) invoke('tune_watch', { since: tn.sess.at }).catch(() => {});
  idleStatus();
  T?.event?.listen?.('tune-alert', async (e) => {
    tn.live = (tn.live || []).concat(e.payload || []);
    sb.report = await invoke('stability_report').catch(() => sb.report);
    toast('Windows práve zachytil chybu hardvéru. Pozri Ladenie.', 'err');
    if (current === 'tune') renderTune();
    $('#tuneCount').textContent = '!';
  });
}

function tuneCheck(sess, until = Infinity) {
  const r = sb.report;
  if (!sess || !r) return null;
  const t0 = sess.at;
  const inRange = (t) => t >= t0 && t <= until;
  const count = (arr) => (arr || []).filter(inRange).length;
  const bs = (r.blue_screens || []).filter((b) => inRange(b.time)).length;
  const whea = count(r.whea_times), tdr = count(r.gpu_resets), off = count(r.sudden_offs);
  const crashes = (r.apps || []).filter((a) => inRange(a.last) && a.hint && /grafiky|DirectX/.test(a.hint)).length;
  const days = Math.max(0, (Math.min(until, Date.now() / 1000) - t0) / 86400);
  const runs = gm.runs || [];
  const before = [...runs].reverse().find((x) => x.id / 1000 < t0);
  const afterRun = before ? [...runs].reverse().find((x) => inRange(x.id / 1000) && x.exe === before.exe) : null;
  return { bs, whea, tdr, off, crashes, days, before, afterRun, bad: bs + whea + tdr + crashes > 0 };
}

function tuneStart(part, note) {
  tn.sess = { id: Date.now(), at: nowSec(), part, note };
  tn.live = [];
  tuneSave();
  invoke('tune_watch', { since: tn.sess.at }).catch(() => {});
  idleStatus();
}

/** Closes the current step and writes its result into the journal. */
function tuneFinish() {
  const s = tn.sess;
  if (!s) return;
  const end = nowSec(), c = tuneCheck(s, end) || { bs: 0, whea: 0, tdr: 0, crashes: 0, off: 0, days: (end - s.at) / 86400 };
  tn.log.unshift({
    ...s, end, days: c.days, bs: c.bs, whea: c.whea, tdr: c.tdr, crashes: c.crashes,
    verdict: c.bad ? 'bad' : c.days >= TUNE_DAYS ? 'ok' : 'short',
    fps: c.before && c.afterRun ? { exe: c.before.exe, a: c.before.avg_fps, b: c.afterRun.avg_fps, ta: c.before.gpu?.temp_max ?? null, tb: c.afterRun.gpu?.temp_max ?? null } : null,
  });
  tn.log = tn.log.slice(0, 60);
  tn.sess = null;
  tn.live = [];
  tuneSave();
  invoke('tune_watch', { since: null }).catch(() => {});
  $('#tuneCount').textContent = '';
  idleStatus();
}

const dur = (days) => (days >= 1 ? `${sk(days, days < 10 ? 1 : 0)} ${plural(Math.round(days), 'deň', 'dni', 'dní')}` : days * 24 >= 1 ? `${sk(days * 24, 0)} h` : `${sk(Math.max(1, days * 1440), 0)} min`);
const pct = (a, b) => (b ? `${a >= b ? '+' : '−'}${sk(Math.abs(((a - b) / b) * 100), 1)} %` : '');

function journalRow(e, i) {
  const [label, ic] = PARTS[e.part] || PARTS.other;
  const v = { ok: ['mint', 'Stabilné', 'check'], bad: ['rec', 'Nestabilné', 'warn'], short: ['amber', 'Krátky test', 'clock'] }[e.verdict];
  const errs = [[e.bs, 'modrá obrazovka', 'modré obrazovky', 'modrých obrazoviek'], [e.whea, 'chyba hardvéru', 'chyby hardvéru', 'chýb hardvéru'], [e.tdr, 'reset grafiky', 'resety grafiky', 'resetov grafiky'], [e.crashes, 'pád hry', 'pády hier', 'pádov hier']]
    .filter(([n]) => n).map(([n, a, b, c]) => `${n} ${plural(n, a, b, c)}`);
  return `<div class="jrow land" style="--i:${i}">
    <span class="jdot j-${v[0]}">${ICON[v[2]]}</span>
    <div class="jmain"><div class="t">${esc(e.note || label)}<span class="badge maybe">${ICON[ic]}${label}</span><span class="badge lv-${v[0]}">${v[1]}</span></div>
      <div class="a">${fmtDate(e.at)} · test trval ${dur(e.days)}${errs.length ? ` · <b class="bad">${errs.join(', ')}</b>` : ' · bez chýb'}</div></div>
    <div class="jfps">${e.fps ? `<b class="${e.fps.b >= e.fps.a ? 'up' : 'down'}">${pct(e.fps.b, e.fps.a)} FPS</b><span>${sk(e.fps.a, 0)} → ${sk(e.fps.b, 0)}${e.fps.ta != null && e.fps.tb != null ? ` · ${sk(e.fps.ta, 0)} → ${sk(e.fps.tb, 0)} °C` : ''}</span>` : ''}</div>
    <button class="btn icon ghost jdel" data-id="${e.id}" title="Zmazať z denníka">${ICON.x}</button>
  </div>`;
}

async function loadTune() {
  if (!specs) specs = await invoke('pc_specs').catch(() => null);
  if (!sb.report) sb.report = await invoke('stability_report').catch(() => null);
  gm.runs = await invoke('bench_list').catch(() => gm.runs || []);
  renderTune();
}

function ring(p, state) {
  const C = 2 * Math.PI * 21;
  return `<svg class="ring r-${state}" viewBox="0 0 52 52"><circle class="rt" cx="26" cy="26" r="21"/><circle class="rv" cx="26" cy="26" r="21" stroke-dasharray="${C}" style="--from:${C};--to:${C * (1 - Math.min(1, p))}"/>
    ${state === 'bad' ? '<path class="rm" d="M26 17v11M26 33.5h.01"/>' : p >= 1 ? '<path class="rm draw" d="M18.5 26.5l5 5 10-11"/>' : ''}</svg>`;
}

function renderTune() {
  const cpu = cpuInfo(specs?.cpu), gpu = gpuCaps();
  const sess = tn.sess;
  const c = tuneCheck(sess);
  const actions = [];
  const steps = tuneSteps();
  const state = c?.bad ? 'bad' : c && c.days >= TUNE_DAYS ? 'ok' : 'run';
  const [plabel, picon] = PARTS[sess?.part] || PARTS.other;
  const cell = (k, n) => `<div class="${n ? 'bad' : ''}"><span class="k">${k}</span><span class="v num" data-n="${n || 0}">0</span></div>`;
  $('#tuneBody').innerHTML = `
    <div class="chips2 build">${cpu.name ? `<span class="badge maybe">${ICON.cpu}${esc(cpu.name)}</span>` : ''}${gpu.name ? `<span class="badge maybe">${ICON.gpu}${esc(gpu.name)}</span>` : ''}${(specs?.ram_modules || []).length ? `<span class="badge maybe">${ICON.ram}${sk(specs.ram_modules.reduce((a, m) => a + m.size_mb, 0) / 1024)} GB ${esc(specs.ram_modules[0].kind || '')} ${sk(specs.ram_modules[0].configured_speed || 0)} MT/s</span>` : ''}</div>

    ${sess ? `<div class="card tunesess s-${state} land">
        <div class="ts-head">${ring(state === 'bad' ? 1 : (c?.days || 0) / TUNE_DAYS, state)}
          <div><b>${state === 'bad' ? 'Tento krok nie je stabilný' : state === 'ok' ? `Stabilné ${dur(c.days)}` : `Testujem: ${dur(c?.days || 0)} bez chýb`}</b>
          <span>${ICON[picon]}${esc(sess.note || plabel)} · od ${fmtDate(sess.at)}</span></div>
          <span class="livepill" title="Raz za minútu sa pozriem do denníka Windowsu. Ostávam v lište pri hodinách, aj keď okno zavrieš."><i class="dot ${state === 'bad' ? 'rec' : 'mint'} pulse"></i>Strážim naživo</span></div>
        <div class="ts-grid">${cell('Modré obrazovky', c?.bs)}${cell('Chyby hardvéru', c?.whea)}${cell('Resety grafiky', c?.tdr)}${cell('Pády hier v ovládači', c?.crashes)}</div>
        ${state === 'bad' ? '<p class="why warn">Vráť posledný krok o stupeň späť (napätie vyššie, Curve Optimizer bližšie k nule, menej MHz, voľnejšie časovania) a začni nový krok.</p>'
          : state === 'run' ? `<p class="why">Hraj a pracuj ako bežne. Nestabilita sa často ukáže až pri rôznej záťaži, preto čakám ${TUNE_DAYS} dni. Keď Windows zachytí chybu, hneď ti dám vedieť, aj keď je okno zavreté.</p>`
            : '<p class="why">Bez modrých obrazoviek, chýb hardvéru a resetov grafiky. Môžeš krok uzavrieť a skúsiť ďalší.</p>'}
        ${c?.before ? `<div class="ts-fps">${ICON.game}<span>${esc(c.before.exe)}: pred ${sk(c.before.avg_fps, 0)} FPS${c.afterRun ? ` → po ${sk(c.afterRun.avg_fps, 0)} FPS <b class="${c.afterRun.avg_fps >= c.before.avg_fps ? 'up' : 'down'}">${pct(c.afterRun.avg_fps, c.before.avg_fps)}</b>${c.afterRun.gpu && c.before.gpu ? ` · grafika max ${sk(c.before.gpu.temp_max, 0)} → ${sk(c.afterRun.gpu.temp_max, 0)} °C` : ''}` : ' · zmeraj tú istú hru znova, porovnám'}</span></div>`
          : `<div class="ts-fps">${ICON.game}<span>Pred týmto krokom nemáš meranie FPS, takže neviem povedať, či niečo priniesol.</span></div>`}
        <div class="mact"><button class="btn small primary" id="tuneEnd">${ICON.check}Uzavrieť krok a zapísať</button><button class="btn small" id="tuneRefresh">${ICON.restart}Skontrolovať teraz</button><button class="btn small" id="tuneFps">${ICON.game}Zmerať FPS</button></div>
      </div>`
      : `<div class="card tunestart land">
        <div class="tsi">${ICON.shield}</div>
        <div class="tsb"><b>Mením jednu vec a chcem vedieť, či drží</b>
        <span>Vyber, čo ladíš, napíš si krok a zmeň ho v BIOSe alebo v nástroji výrobcu. Odvtedy strážim modré obrazovky, chyby hardvéru (WHEA) a resety grafiky a výsledok zapíšem do denníka. Takty ani napätia sám nemením.</span>
        <div class="ts-act"><div class="seg" id="tunePart"><div class="knob"></div>${Object.entries(PARTS).map(([k, [l]], i) => `<button data-k="${k}" class="${i === 0 ? 'on' : ''}">${l}</button>`).join('')}</div>
          <input id="tuneNote" placeholder="Čo meníš, napr. Curve Optimizer −15" maxlength="60"><button class="btn primary" id="tuneGo">Začínam ladiť</button></div></div></div>`}

    ${tn.log.length ? `<h2>Denník ladenia</h2><div class="card journal">${tn.log.map(journalRow).join('')}</div>` : ''}

    <h2>Čo sa oplatí nastaviť</h2>
    ${tipCards(steps, actions, { open: !tn.log.length && !sess })}
    <div class="note">Nič z toho nie je nutné. Najväčší rozdiel urobí XMP/EXPO, undervolt grafiky je hlavne o teplotách a hluku. Vždy meň jednu vec naraz.</div>`;
  const body = $('#tuneBody');
  $$('[data-a]', body).forEach((b) => (b.onclick = () => actions[+b.dataset.a]?.()));
  bindTipCards(body);
  countUp(body);
  if ($('#tunePart')) { let part = 'cpu'; seg($('#tunePart'), (v) => (part = v)); requestAnimationFrame(() => placeSeg($('#tunePart')));
    const go = () => { tuneStart(part, $('#tuneNote').value.trim()); renderTune(); toast('Strážim stabilitu. Zmeň nastavenie a používaj PC ako bežne.'); };
    $('#tuneGo').onclick = go;
    $('#tuneNote').onkeydown = (e) => { if (e.key === 'Enter') go(); };
  }
  if ($('#tuneEnd')) $('#tuneEnd').onclick = () => { tuneFinish(); renderTune(); toast('Zapísané do denníka'); };
  if ($('#tuneRefresh')) $('#tuneRefresh').onclick = async () => { sb.report = await invoke('stability_report').catch(() => sb.report); renderTune(); toast('Skontrolované'); };
  if ($('#tuneFps')) $('#tuneFps').onclick = () => setView('games');
  $$('.jdel', body).forEach((b) => (b.onclick = () => { tn.log = tn.log.filter((e) => String(e.id) !== b.dataset.id); tuneSave(); renderTune(); }));
}

$('#tuneReload').onclick = () => { sb.report = null; loadTune(); };
views.tune = { enter() { $('#tuneCount').textContent = ''; loadTune(); } };

/* ---------------------------------------------------------- idle sampling (shared) */
const idle = { running: false };
/** 30 s of samples while the user keeps their hands off. Returns averages. */
async function sampleIdle(onTick, N = 15) {
  idle.running = true;
  clearTimeout(pr.timer);
  const acc = new Map();
  let total = 0, ram = 0, ramTotal = 0, count = 0, got = 0;
  try {
    onTick(0, N);
    await invoke('procs_snapshot');
    for (let k = 1; k <= N; k++) {
      await new Promise((r) => setTimeout(r, window.MOCK_IDLE_MS ?? 2000));
      const s = await invoke('procs_snapshot').catch(() => null);
      if (s) {
        got++; total += s.cpu_total; ram += s.ram_used; ramTotal = s.ram_total;
        count += s.groups.reduce((a, g) => a + g.procs.length, 0);
        for (const g of s.groups) {
          const a = acc.get(g.key) || { g, cpu: 0, io: 0 };
          a.cpu += g.cpu; a.io += g.io_bps; a.g = g;
          acc.set(g.key, a);
        }
      }
      onTick(k, N);
    }
  } finally {
    idle.running = false;
    if (current === 'procs') pollProcs();
  }
  const n = Math.max(1, got);
  return { cpu: total / n, ram: ram / n, ramTotal, procs: Math.round(count / n), list: [...acc.values()].map((a) => ({ ...a, cpu: a.cpu / n, io: a.io / n })) };
}

async function idleCheck(minutes = 0.5) {
  if (idle.running) return;
  const box = $('#idleBox');
  const secs = Math.round(minutes * 60);
  const left = (s) => (s >= 90 ? `${Math.ceil(s / 60)} min` : `${s} s`);
  const r = await sampleIdle((k, N) => {
    box.innerHTML = `<div class="card idlecard"><div class="ih"><span class="dot amber pulse"></span><div><b>${secs > 60 ? 'Pokojne pracuj ďalej' : 'Nesiahaj na PC'}, meriam ${left((N - k) * 2)}</b><span>${secs > 60 ? 'Sledujem, ktoré appky na pozadí pracujú stále, aj keď ich nepoužívaš.' : 'Sledujem, čo pracuje, keď nič nerobíš.'}</span></div></div><div class="bar"><i style="width:${(k / N) * 100}%"></i></div></div>`;
  }, Math.max(15, Math.round(secs / 2)));
  const avg = r.cpu;
  const list = r.list.filter((a) => a.cpu >= 0.3 || a.io > 512 * 1024).sort((a, b) => b.cpu - a.cpu).slice(0, 10);
  box.innerHTML = `<div class="card idlecard land"><div class="ih"><span class="ricon s-${avg > 8 ? 'amber' : 'mint'}">${avg > 8 ? ICON.warn : ICON.check}</span><div>
      <b>${secs > 60 ? `Priemer za ${left(secs)}: procesor` : 'V pokoji procesor pracuje'} na <span data-n="${avg}" data-d="1">0</span> %</b><span>${secs > 60 ? 'Nižšie sú appky, ktoré pracovali najviac. Čo nepoznáš alebo nepotrebuješ, vypni v Po spustení.' : avg > 8 ? 'To je viac, než by malo byť. Nižšie je, kto za to môže.' : avg > 3 ? 'V norme, pár vecí ale pracuje stále.' : 'Výborné, na pozadí skoro nič nebeží.'}</span></div>
      <button class="btn icon ghost" id="idleClose" title="Zavrieť">${ICON.x}</button></div>
    ${list.length ? `<div class="ilist">${list.map((a, i) => { const au = autoOf(a.g); return `<div class="irow land" style="--i:${i}"><span class="gicon v-${a.g.verdict}">${ICON[procIcon(a.g)]}</span><span class="in"><b>${esc(a.g.name)}</b>${badge(a.g.verdict)}${au ? '<span class="badge auto">So systémom</span>' : ''}</span><span class="num">${sk(a.cpu, 1)} %</span><span class="num dim">${rate(a.io)}</span></div>`; }).join('')}</div>` : ''}
    <p class="why">${list.some((a) => a.g.key === 'windows') ? 'Windows občas indexuje, aktualizuje alebo kontroluje Defenderom, to je v poriadku. ' : ''}Appky, ktoré pracujú stále a nepotrebuješ ich, zavri alebo vypni v Po spustení.</p></div>`;
  countUp(box);
  $('#idleClose').onclick = () => (box.innerHTML = '');
}

/* ---------------------------------------------------------- system before / after */
// A measurement of the things tweaks are supposed to improve, taken the same
// way each time, so "it feels faster" can be checked against numbers.
const ms = { base: null, list: [], busy: false, loaded: false };
const METRICS = [
  ['cpu', 'Procesor v pokoji', 'cpu', (v) => sk(v, 1), '%', 0.5, 1],
  ['ram', 'Obsadená pamäť', 'ram', (v) => sk(v / 2 ** 30, 1), 'GB', 0.2 * 2 ** 30, 1],
  ['procs', 'Bežiace procesy', 'layers', (v) => sk(v), '', 3, 0],
  ['auto', 'Spúšťa sa s Windowsom', 'power', (v) => sk(v), '', 1, 0],
  ['boot', 'Štart PC', 'rocket', (v) => sk(v / 1000, 0), 's', 2000, 0],
];
const snapLabel = (s) => new Date(s.at * 1000).toLocaleString(LOCALE, { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

async function measureInit() {
  if (ms.loaded) return;
  const saved = await storeGet('measure', null);
  if (saved) { ms.base = saved.base || null; ms.list = saved.list || []; }
  ms.loaded = true;
}

function renderMeasure(progress = null) {
  const box = $('#measureBox');
  if (!box) return;
  if (progress) {
    box.innerHTML = `<div class="card mcard measuring"><div class="mhead"><span class="ricon s-amber">${ICON.clock}</span><div><b>Meriam, nesiahaj na PC ${progress.left} s</b><span>Počítam, koľko pracuje procesor a čo beží, keď nič nerobíš.</span></div></div><div class="bar"><i style="width:${progress.p * 100}%"></i></div></div>`;
    return;
  }
  const last = ms.list[0], base = ms.base;
  if (!last) {
    box.innerHTML = `<div class="card mcard mempty land"><span class="mill">${ICON.clock}</span><div><b>Zmeraj si PC skôr, než niečo zmeníš</b>
      <span>Za 30 sekúnd zistím, koľko pracuje procesor v pokoji, koľko je obsadenej pamäte a koľko vecí beží. Po úpravách to zmeriaš znova a uvidíš rozdiel v číslach, nie v pocitoch.</span></div>
      <button class="btn primary" id="measureGo">Zmerať teraz</button></div>`;
    $('#measureGo').onclick = measureRun;
    return;
  }
  const same = !base || base.at === last.at;
  const tiles = METRICS.filter(([k]) => last[k] != null).map(([k, label, ic, fmt, unit, eps, d], i) => {
    const b = same ? null : base[k];
    const diff = b == null ? 0 : last[k] - b;
    const cls = b == null || Math.abs(diff) < eps ? 'same' : diff < 0 ? 'good' : 'worse';
    const num = k === 'ram' ? last[k] / 2 ** 30 : k === 'boot' ? last[k] / 1000 : last[k];
    return `<div class="mtile ${cls} land" style="--i:${i}"><span class="k">${ICON[ic]}${label}</span>
      <span class="v num"><span data-n="${num}" data-d="${d}">0</span>${unit ? `<small>${unit}</small>` : ''}</span>
      ${b == null ? '<span class="d">východisko</span>' : `<span class="d"><i>${cls === 'same' ? '=' : diff < 0 ? '↓' : '↑'}</i>${cls === 'same' ? 'bez zmeny' : `${fmt(Math.abs(diff))}${unit ? ` ${unit}` : ''}`}<em>pred ${fmt(b)}${unit ? ` ${unit}` : ''}</em></span>`}</div>`;
  }).join('');
  const better = same ? 0 : METRICS.filter(([k, , , , , eps]) => last[k] != null && base[k] != null && base[k] - last[k] >= eps).length;
  const worse = same ? 0 : METRICS.filter(([k, , , , , eps]) => last[k] != null && base[k] != null && last[k] - base[k] >= eps).length;
  box.innerHTML = `<div class="card mcard land"><div class="mhead"><span class="ricon s-${same ? 'off' : worse > better ? 'amber' : 'mint'}">${ICON.clock}</span>
      <div><b>${same ? 'Východiskové meranie je hotové' : better && !worse ? 'Systém je na tom lepšie než pred úpravami' : worse > better ? 'Oproti východisku sa systém zhoršil' : better ? 'Niečo sa zlepšilo, niečo nie' : 'Oproti východisku bez väčšej zmeny'}</b>
      <span>${same ? `Zmerané ${snapLabel(last)}. Urob úpravy, reštartuj a zmeraj znova.` : `Pred: ${snapLabel(base)} · Teraz: ${snapLabel(last)}`}</span></div>
      <div class="mbtns"><button class="btn small" id="measureGo">${ICON.restart}Zmerať znova</button>${same ? '' : '<button class="btn small ghost" id="measureReset" title="Posledné meranie sa stane novým východiskom">Nové východisko</button>'}</div></div>
    <div class="mtiles">${tiles}</div>
    <p class="why">Meraj vždy v rovnakej situácii: pár minút po štarte a bez otvorených appiek, inak porovnávaš niečo iné.${last.boot == null ? ' Čas štartu pribudne po hĺbkovej kontrole v Stabilite.' : ''}</p></div>`;
  countUp(box);
  $('#measureGo').onclick = measureRun;
  if ($('#measureReset')) $('#measureReset').onclick = () => { ms.base = ms.list[0]; storeSet('measure', { base: ms.base, list: ms.list }); renderMeasure(); toast('Nové východisko nastavené'); };
}

async function measureRun() {
  if (ms.busy || idle.running) return;
  ms.busy = true;
  try {
    const r = await sampleIdle((k, N) => renderMeasure({ left: (N - k) * 2, p: k / N }));
    if (!startupItems) startupItems = await invoke('autostart_list').catch(() => null);
    const boots = (sb.deep?.boots || []).filter((x) => x.boot > 0).sort((a, b) => a.at.localeCompare(b.at));
    const snap = { at: nowSec(), cpu: r.cpu, ram: r.ram, procs: r.procs, auto: startupItems ? startupItems.filter((i) => i.enabled).length : null, boot: boots.length ? boots.at(-1).boot : null };
    ms.list.unshift(snap);
    ms.list = ms.list.slice(0, 30);
    if (!ms.base) ms.base = snap;
    storeSet('measure', { base: ms.base, list: ms.list });
  } finally { ms.busy = false; }
  renderMeasure();
}

/* ========================================================== HISTORY */
const hi = { filter: 'all' };
const HKINDS = [
  ['all', 'Všetko', () => true],
  ['startup', 'Spúšťanie', (c) => c.toggle && c.toggle.t !== 'tweak'],
  ['tweak', 'Úpravy', (c) => c.toggle?.t === 'tweak'],
  ['clean', 'Uvoľnené miesto', (c) => /^(clean|trash|bin)/.test(c.id)],
  ['apps', 'Appky', (c) => !c.toggle && /^(appx|winget|program|left):/.test(c.id)],
  ['care', 'Údržba', (c) => /^(care:|move:|restore)/.test(c.id)],
  ['kill', 'Ukončené procesy', (c) => c.id.startsWith('kill:')],
];
/** Bytes back out of "Uvoľnené 12,3 GB". */
function parseFreed(d) {
  const m = /([\d,]+)\s*(B|KB|MB|GB|TB)/.exec(d || '');
  if (!m) return 0;
  return parseFloat(m[1].replace(',', '.')) * 1024 ** ['B', 'KB', 'MB', 'GB', 'TB'].indexOf(m[2]);
}

function changeText(c) {
  const t = c.toggle;
  if (!t && c.id.startsWith('appx:')) return ['Odinštalované · späť z Microsoft Store', 'rec'];
  if (!t && c.id.startsWith('winget:')) return [c.detail || (c.enabled ? 'Nainštalované' : 'Odinštalované'), c.enabled ? 'mint' : 'rec'];
  if (!t && c.id.startsWith('program:')) return ['Odinštalované', 'rec'];
  if (!t && c.id.startsWith('left:')) return [c.detail || 'Zvyšok odstránený', 'rec'];
  if (!t && /^(care|move):/.test(c.id)) return [c.detail || 'Hotovo', 'mint'];
  if (!t && c.id === 'restore') return [c.detail || 'Bod obnovenia', 'mint'];
  if (!t && /^(clean|trash|bin)/.test(c.id)) return [c.detail || 'Vyčistené', 'mint'];
  if (!t) return ['Proces ukončený', 'rec'];
  if (t.t === 'tweak') return [c.enabled ? 'Úprava zapnutá' : 'Úprava vypnutá', c.enabled ? 'mint' : 'amber'];
  const where = { approved: 'zo spúšťania', task: 'naplánovaná úloha', service: 'služba' }[t.t] || '';
  if (t.t === 'service') return [c.enabled ? 'Služba sa znova spúšťa automaticky' : 'Služba prepnutá na ručné spúšťanie', c.enabled ? 'mint' : 'amber'];
  return [`${c.enabled ? 'Zapnuté' : 'Vypnuté'} · ${where}`, c.enabled ? 'mint' : 'amber'];
}
function dayLabel(d) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const x = new Date(d); x.setHours(0, 0, 0, 0);
  const diff = Math.round((today - x) / 864e5);
  if (diff === 0) return 'Dnes';
  if (diff === 1) return 'Včera';
  return x.toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', year: x.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}
async function loadHistory() {
  if (!tweakStates) tweakStates = await invoke('tweaks_list').catch(() => null);
  changesLog = await invoke('changes_list').catch(() => []);
  renderHistory();
}
function renderHistory() {
  const all = changesLog.map((c, i) => ({ ...c, i }));
  // Only the newest change of an item can be undone; older ones are history.
  const latest = new Map();
  all.forEach((c) => { if (c.toggle && !c.undone) latest.set(c.id, c.i); });
  const f = (HKINDS.find((k) => k[0] === hi.filter) || HKINDS[0])[2];
  const list = all.filter(f).reverse();
  const active = all.filter((c) => c.toggle && !c.undone && latest.get(c.id) === c.i);
  $('#historyBody').innerHTML = `
    <div class="stats">
      <div class="card stat"><div class="k">Zmien celkom</div><div class="v num">${sk(all.length)}</div></div>
      <div class="card stat"><div class="k">Platí teraz</div><div class="v num">${sk(active.length)}</div></div>
      <div class="card stat"><div class="k">Vrátené</div><div class="v num">${sk(all.filter((c) => c.undone).length)}</div></div>
      <div class="card stat"><div class="k">Uvoľnené miesto</div><div class="v num">${bytes(all.filter((c) => /^(clean|bin)/.test(c.id)).reduce((a, c) => a + parseFreed(c.detail), 0))}</div></div>
    </div>
    ${runCards(all, latest)}
    <div class="card list" id="restoreBox"></div>
    <div class="chips">${HKINDS.map(([k, l, fn]) => { const n = all.filter(fn).length; return k !== 'all' && !n ? '' : `<button class="chip ${hi.filter === k ? 'on' : ''}" data-k="${k}">${l}<span class="n">${n}</span></button>`; }).join('')}</div>
    ${list.length ? (() => {
      let out = '', day = '';
      for (const c of list) {
        const dl = dayLabel(c.at * 1000);
        if (dl !== day) { if (day) out += '</div>'; out += `<h3 class="cat">${esc(dl)}</h3><div class="card list">`; day = dl; }
        const [txt, dot] = changeText(c);
        const canUndo = c.toggle && !c.undone && latest.get(c.id) === c.i;
        const tw = c.toggle?.t === 'tweak' ? (tweakStates || []).find((x) => x.key === c.toggle.key) : null;
        const hic = !c.toggle ? (c.id.startsWith('winget:') ? (c.enabled ? 'app' : 'trash') : c.id.startsWith('appx:') ? 'trash' : c.id === 'restore' ? 'shield' : c.id.startsWith('clean') || c.id === 'bin' ? 'broom' : /^(trash|program|left)/.test(c.id) ? 'trash' : c.id.startsWith('move') ? 'dir' : c.id.startsWith('care') ? 'gear' : 'x') : c.toggle.t === 'tweak' ? (tw?.icon || 'sparkle') : { approved: 'rocket', task: 'clock', service: 'gear' }[c.toggle.t] || 'rocket';
        out += `<div class="arow hrow ${c.undone ? 'isoff' : ''}"><span class="ricon s-${c.undone ? 'off' : dot}">${ICON[hic] || ICON.sparkle}</span>
          <div style="min-width:0"><div class="t">${esc(c.name)}${c.undone ? '<span class="badge off">Vrátené</span>' : ''}</div><div class="a">${esc(txt)}</div></div>
          <span class="time num">${new Date(c.at * 1000).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' })}</span>
          ${canUndo ? `<button class="btn small" data-undo="${c.i}">Vrátiť</button>` : '<span></span>'}</div>`;
      }
      return out + '</div>';
    })() : `<div class="card empty">${ICON.clock}Zatiaľ si cez WhatsInside nič nezmenil.</div>`}
    <div class="note">História sa ukladá v priečinku %LOCALAPPDATA%\\WhatsInside. Ukončený proces sa vrátiť nedá, stačí appku znova spustiť. Zálohy odstránených záznamov registra, služieb a úloh sú v priečinku backup, dvojklikom ich vrátiš. <button class="btn small ghost" id="openBackups">Otvoriť zálohy</button></div>`;
  $$('#historyBody .chip').forEach((b) => (b.onclick = () => { hi.filter = b.dataset.k; renderHistory(); }));
  $$('#historyBody [data-undo]').forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try { await invoke('changes_undo', { index: +b.dataset.undo }); toast('Vrátené'); }
    catch (e) { toast(String(e), 'err'); }
    startupItems = null; tweakStates = null; helperDirty = true;
    loadHistory();
  }));
  $$('#historyBody [data-run]').forEach((b) => (b.onclick = () => undoRun(b.dataset.run, loadHistory)));
  if ($('#openBackups')) $('#openBackups').onclick = () => invoke('open_backups').catch((e) => toast(String(e), 'err'));
  $('#historyCount').textContent = '';
  restoreCard();
}
views.history = { enter() { loadHistory(); } };

/* ========================================================== HELPER */
let helperDirty = true, helperBusy = false, helperFilter = 'all';
const POWER_SAVER = 'a1841308-3541-4fab-bc81-f71556f20b4a';

async function runHelper() {
  if (helperBusy) return;
  helperBusy = true;
  const body = $('#helperBody');
  if (!body.children.length) {
    body.innerHTML = scanCard('Kontrolujem tvoj systém', 'Chvíľu to trvá, pozerám sa všade naraz.', ['Disky', 'Dočasné súbory a cache', 'Procesy', 'Čo sa spúšťa s Windowsom', 'Hardvér a monitory', 'Nastavenia Windowsu', 'Pády a chyby']);
  }
  try {
    const cl = checklist(body);
    const step = (i, p) => cl.step(i, p);
    const [facts, quick, snap, auto, drives, sp, ds, stab] = await Promise.all([
      step(5, invoke('system_facts')), step(1, invoke('quick_check')), step(2, invoke('procs_snapshot')),
      step(3, startupItems ? Promise.resolve(startupItems) : invoke('autostart_list')),
      step(0, invoke('storage_drives')), specs ? Promise.resolve(specs) : invoke('pc_specs').catch(() => null),
      step(4, displays ? Promise.resolve(displays) : invoke('displays_list').catch(() => [])),
      step(6, sb.report ? Promise.resolve(sb.report) : invoke('stability_report').catch(() => null)),
    ]);
    await cl.settle();
    sb.report = stab;
    op.quick = quick; op.facts = facts;
    startupItems = auto;
    if (sp) specs = sp;
    displays = ds;
    renderStartup();
    renderOpt();
    renderHelper(buildAdvice({ facts, quick, snap, auto, drives, specs: sp, displays: ds, stab }));
    helperDirty = false;
  } catch (e) {
    body.innerHTML = `<div class="card empty">${ICON.warn}Kontrola sa nepodarila: ${esc(e)}</div>`;
  }
  helperBusy = false;
}

function quickClean(caches) {
  const list = caches.filter((c) => c.how === 'contents');
  if (!list.length) { setView('storage'); return; }
  const total = list.reduce((a, c) => a + c.size, 0);
  const spots = (c) => c.paths || [{ path: c.path, size: c.size }];
  const m = modal(`<h3>Vyčistiť ${bytes(total)}?</h3>
    <div class="mlist">${list.map((c) => `<div class="mrow"><span></span><div><b>${esc(c.label)}</b><span>${esc(c.path)}${spots(c).length > 1 ? ` a ďalšie ${spots(c).length - 1}` : ''}</span></div><span class="num">${bytes(c.size)}</span></div>`).join('')}</div>
    <p class="mp">Cache sa zmaže natrvalo, appky si ju vytvoria znova. Čo sa práve používa alebo je v Temp menej ako deň, preskočím.</p>
    <div class="mact"><button class="btn" data-close>Zrušiť</button><button class="btn danger" id="qcGo">Vyčistiť</button></div>`);
  $('#qcGo', m).onclick = async () => {
    closeModal();
    await cleanItems(list.flatMap((c) => spots(c).map((p) => ({ kind: 'cache', path: p.path, label: c.label }))));
    helperDirty = true; runHelper();
  };
}

/** Turns raw facts into plain-language advice. Every item says why and how. */
function buildAdvice({ facts, quick, snap, auto, drives, specs, displays, stab }) {
  const tips = [], ok = [];
  // Crashes and hardware errors from the event log
  stabilityTips(stab).forEach((t) => tips.push({ ...t, steps: undefined, action: { label: 'Stabilita', run: () => setView('stability') } }));
  if (stab && !stab.blue_screens.length && !stab.whea_fatal) ok.push(`Žiadne modré obrazovky za ${stab.days} dní`);

  // 0. Hardware set up wrong (RAM profile, refresh rate, cable, driver)
  const hw = hwChecks(specs, displays, facts);
  hw.tips.forEach((t) => tips.push({ ...t, action: t.action || { label: 'Výkon', run: () => setView('perf') } }));
  ok.push(...hw.ok);
  // 1. Disk space
  for (const d of drives.filter((d) => !d.removable && d.total)) {
    const pct = d.free / d.total;
    const letter = d.root.replace(/\\$/, '');
    if (pct < 0.1 || d.free < 25 * 2 ** 30) {
      tips.push({ level: pct < 0.05 ? 'high' : 'mid', icon: 'drive', title: `Na disku ${letter} ti dochádza miesto`,
        text: `Voľných zostáva ${bytes(d.free)} z ${bytes(d.total)}. Keď je disk takmer plný, Windows sa spomaľuje a aktualizácie môžu zlyhať.`,
        action: { label: 'Prezrieť disk', run: () => { setView('storage'); startScan(d.root); } } });
    }
  }
  if (!tips.some((t) => t.icon === 'drive')) ok.push('Na diskoch máš dosť miesta');

  // 2. Caches – full scan results win (they also find Resolve caches), else the quick check.
  const scanCaches = st.status?.phase === 'done' ? st.caches : null;
  // Only what really comes back by itself counts here; the rest is offered separately.
  const caches = (scanCaches || quick.caches).filter((c) => c.how === 'contents');
  const cacheTotal = caches.reduce((a, c) => a + c.size, 0);
  if (cacheTotal > 1 * 2 ** 30) {
    const top = [...caches].sort((a, b) => b.size - a.size).slice(0, 4);
    tips.push({ level: cacheTotal > 10 * 2 ** 30 ? 'mid' : 'low', icon: 'broom', gain: cacheTotal, title: `Môžeš uvoľniť ${bytes(cacheTotal)} cache`,
      text: 'Dočasné súbory a cache, ktoré si appky vytvoria znova. Ich zmazanie nič nepokazí.',
      list: top.map((c) => [c.label, bytes(c.size)]),

      action: scanCaches ? { label: 'Vyčistiť', run: () => { setView('storage'); selectTab('cache'); } } : { label: 'Vyčistiť', run: () => quickClean(caches) } });
  } else ok.push('Cache a dočasné súbory sú v norme');

  // 3. Old installers
  const inst = st.status?.phase === 'done' ? st.old.filter((o) => o.reason === 'installer') : quick.installers;
  const instTotal = inst.reduce((a, x) => a + x.size, 0);
  if (instTotal > 500 * 2 ** 20) {
    tips.push({ level: 'low', icon: 'file', gain: instTotal, title: `Staré inštalačky v Stiahnutých: ${bytes(instTotal)}`,
      text: `${inst.length} ${plural(inst.length, 'súbor', 'súbory', 'súborov')} (.exe, .msi, .iso, .zip…) starších ako mesiac. Program už máš nainštalovaný, inštalačku netreba.`,
      list: inst.slice(0, 4).map((o) => [splitPath(o.path)[0], bytes(o.size)]) });
  }

  const oldWin = (scanCaches || quick.caches).find((c) => c.how === 'windows');
  if (oldWin && oldWin.size > 1 * 2 ** 30) {
    tips.push({ level: 'low', icon: 'win', gain: oldWin.size, title: `Stará verzia Windowsu zaberá ${bytes(oldWin.size)}`,
      text: 'Zostala po veľkej aktualizácii, aby sa dalo vrátiť späť. Ak ti nový Windows funguje, netreba ju. Po odstránení sa už k starej verzii vrátiť nedá.',
      action: { label: 'Odstrániť', run: () => {
        const m = modal(`<h3>Odstrániť starú verziu Windowsu?</h3><p class="mp">Uvoľní sa asi ${bytes(oldWin.size)}. K predchádzajúcej verzii sa už nebude dať vrátiť. Urobí to Čistenie disku od Microsoftu, trvá to pár minút.</p><div class="mact"><button class="btn" data-close>Zrušiť</button><button class="btn danger" id="woGo">Odstrániť</button></div>`);
        $('#woGo', m).onclick = async () => { closeModal(); await cleanItems([{ kind: 'windows_old', path: oldWin.path, label: oldWin.label }]); runHelper(); };
      } } });
  }

  // 4. Hibernation file
  if (facts.hibernation && facts.hiberfil_bytes > 4 * 2 ** 30) {
    tips.push({ level: 'low', icon: 'bolt', gain: facts.hiberfil_bytes, title: `Hibernácia zaberá ${bytes(facts.hiberfil_bytes)}`,
      text: 'Ak PC nedávaš do hibernácie (bežné uspanie nie je hibernácia), tento súbor netreba.',
      action: { label: 'Vypnúť', run: async () => {
        if (!tweakStates) tweakStates = await invoke('tweaks_list');
        const t = tweakStates.find((x) => x.key === 'hibernate_off');
        const m = modal(`<h3>Vypnúť hibernáciu?</h3><p class="mp">Uvoľní sa ${bytes(facts.hiberfil_bytes)}. Vypne sa tým aj Rýchle spustenie, na NVMe disku to nespoznáš. V Histórii to vrátiš.</p>${facts.has_battery ? `<p class="mnote">${ICON.warn}Máš notebook. Pri vybitej batérii hibernácia zachráni rozrobenú prácu, radšej ju nechaj.</p>` : ''}<div class="mact"><button class="btn" data-close>Zrušiť</button><button class="btn primary" id="hbGo">Vypnúť</button></div>`);
        $('#hbGo', m).onclick = async () => { closeModal(); await applyTweaks([t], true); runHelper(); };
      } } });
  }

  // 5. RAM pressure
  const rp = snap.ram_total ? snap.ram_used / snap.ram_total : 0;
  if (rp > 0.85) {
    const heavy = snap.groups.filter((g) => g.verdict !== 'system').slice(0, 3);
    tips.push({ level: 'high', icon: 'ram', title: 'Pamäť je takmer plná',
      text: `Používaš ${bytes(snap.ram_used)} z ${bytes(snap.ram_total)}. Keď dôjde, Windows začne odkladať na disk a všetko sa spomalí.`,
      list: heavy.map((g) => [g.name, bytes(g.ram)]), action: { label: 'Procesy', run: () => setView('procs') } });
  } else ok.push(`Pamäť je v pohode (${sk(rp * 100, 0)} % využitých)`);

  // 6. Vendor RGB apps
  const rgb = snap.groups.filter((g) => g.verdict === 'rgb');
  if (rgb.length) {
    const ram = rgb.reduce((a, g) => a + g.ram, 0);
    tips.push({ level: 'low', icon: 'gpu', title: `Appky na svetlá ťa stoja ${bytes(ram)} RAM`,
      text: 'Bežia stále, aj keď na svetlá nesiahaš. Niektoré zariadenia si ale farbu bez nich nepamätajú, preto ich zatiaľ nevypínaj naslepo. Ovládanie RGB priamo vo WhatsInside pripravujem.',
      list: rgb.map((g) => [g.name, `${bytes(g.ram)} · ${g.procs.length} ${plural(g.procs.length, 'proces', 'procesy', 'procesov')}`]),
      action: { label: 'Ukázať procesy', run: () => { pr.filter = 'rgb'; setView('procs'); } } });
  }

  // 7. Autostart
  const extra = auto.filter(recommended);
  if (extra.length) {
    tips.push({ level: extra.length > 4 ? 'mid' : 'low', icon: 'rocket', title: `${extra.length} ${plural(extra.length, 'vec sa spúšťa', 'veci sa spúšťajú', 'vecí sa spúšťa')} s Windowsom zbytočne`,
      text: `Spomaľujú štart a potom bežia na pozadí.${extra.some((i) => i.hidden) ? ` ${extra.filter((i) => i.hidden).length} z nich v Správcovi úloh ani neuvidíš (naplánované úlohy a služby).` : ''} Vypneš ich tu jedným klikom a v Zmenách ich kedykoľvek vrátiš.`,
      list: extra.slice(0, 6).map((i) => [i.app || i.name, i.when]),
      action: { label: 'Vybrať a vypnúť', run: () => { setView('startup'); setTimeout(() => startupItems && openRecommend(), 400); } } });
  } else ok.push('Po spustení sa nespúšťa nič zbytočné');

  // 8. Heavy optional apps running right now
  const heavyOpt = snap.groups.filter((g) => g.verdict === 'optional' && g.ram > 150 * 2 ** 20);
  if (heavyOpt.length) {
    tips.push({ level: 'low', icon: 'ram', title: 'Na pozadí beží niečo, čo nepotrebuješ stále',
      text: 'Tieto appky práve zaberajú pamäť. Ak ich teraz nepoužívaš, zavri ich.',
      list: heavyOpt.map((g) => [g.name, bytes(g.ram)]) });
  }

  // 9. Power plan
  if (facts.power_guid === POWER_SAVER) {
    tips.push({ level: 'mid', icon: 'bolt', title: 'Máš zapnutý úsporný režim napájania',
      text: 'Procesor sa v ňom drží na nízkych taktoch, hry aj export videa sú pomalšie.',
      steps: ['Nastavenia → Systém → Napájanie → Režim napájania → Vyvážený alebo Najlepší výkon.'],
      action: { label: 'Výkon', run: () => setView('perf') } });
  } else if (facts.power_name) ok.push(`Plán napájania: ${facts.power_name}`);

  // 10. Game Mode, HAGS: one click in Výkon
  if (facts.game_mode === false) {
    tips.push({ level: 'low', icon: 'game', title: 'Herný režim je vypnutý',
      text: 'Pri hraní dáva hre prednosť pred aktualizáciami a appkami na pozadí. Na výkonnom PC je rozdiel malý, ale škodiť nebude.',
      action: { label: 'Zapnúť vo Výkone', run: () => setView('perf') } });
  } else if (facts.game_mode) ok.push('Herný režim je zapnutý');
  const gpuName = (specs?.gpus || []).map((g) => g.name).join(' ');
  const rtxFg = /RTX\s*(40|50)\d\d/i.test(gpuName);
  if (facts.hags === false && rtxFg) {
    tips.push({ level: 'mid', icon: 'gpu', title: 'Plánovanie GPU s hardvérovou akceleráciou je vypnuté',
      text: 'Tvoja grafika podporuje DLSS Frame Generation, ktoré bez neho nefunguje.',
      action: { label: 'Zapnúť vo Výkone', run: () => setView('perf') } });
  } else if (facts.hags) ok.push('Plánovanie GPU s hardvérovou akceleráciou je zapnuté');

  const order = { high: 0, mid: 1, low: 2 };
  tips.sort((a, b) => order[a.level] - order[b.level]);
  return { tips, ok, gain: tips.reduce((a, t) => a + (t.gain || 0), 0), scanned: st.status?.phase === 'done' };
}

let helperActions = [];
function renderHelper(r) {
  helperActions = [];
  $('#helperCount').textContent = r.tips.filter((t) => t.level !== 'low').length || '';
  $('#helperSub').textContent = r.tips.length
    ? `Našiel som ${r.tips.length} ${plural(r.tips.length, 'vec', 'veci', 'vecí')}, ktoré stoja za pozornosť${r.gain ? ` · môžeš uvoľniť ${bytes(r.gain)}` : ''}`
    : 'Všetko vyzerá dobre';
  $('#helperBody').innerHTML =
    (r.tips.length > 4 ? (() => { const n = (l) => r.tips.filter((t) => t.level === l).length; if (helperFilter !== 'all' && !n(helperFilter)) helperFilter = 'all';
      return `<div class="seg hfilter" id="helperFilter"><div class="knob"></div>${[['all', 'Všetko', r.tips.length], ['high', 'Dôležité', n('high')], ['mid', 'Odporúčam', n('mid')], ['low', 'Tipy', n('low')]].filter(([, , c]) => c).map(([k, l, c]) => `<button data-k="${k}" class="${k === helperFilter ? 'on' : ''}">${l}<i>${c}</i></button>`).join('')}</div>`; })() : '') +
    (r.tips.length ? tipCards(r.tips, helperActions) : `<div class="card empty">${ICON.check}Nenašiel som nič, čo by stálo za zmenu. Pekne udržiavaný počítač.</div>`) +
    (r.ok.length ? `<h2>V poriadku</h2><div class="card oklist">${r.ok.map((o) => `<div>${ICON.check}<span>${esc(o)}</span></div>`).join('')}</div>` : '') +
    (r.scanned ? '' : '<div class="note">Tip: po skene disku v Úložisku nájdem aj cache strihových a grafických programov, staré súbory a hry, ktoré už nehráš.</div>') +
    '<div class="note">Sám nič nemením. Kde sa dá, zmeníš to jedným klikom a v Histórii to vrátiš.</div>';
  $$('#helperBody [data-a]').forEach((b) => (b.onclick = () => helperActions[+b.dataset.a]?.()));
  bindTipCards($('#helperBody'));
  const hf = $('#helperFilter');
  if (hf) seg(hf, (k) => { helperFilter = k; $('#helperBody').dataset.filter = k; });
  $('#helperBody').dataset.filter = helperFilter;
}
$('#helperRefresh').onclick = () => { helperDirty = true; $('#helperBody').innerHTML = ''; runHelper(); };
views.helper = { enter() { optInit(); measureInit().then(() => { if (!ms.busy) renderMeasure(); }); if (helperDirty) runHelper(); } };

/* ========================================================== HARDWARE + PC CARD */
let hwLoaded = false, specs = null, hwReport = null;
const CARD_ICONS = {
  cpu: 'M4 4h8v8H4z M6.5 1.5V4M9.5 1.5V4M6.5 12v2.5M9.5 12v2.5M1.5 6.5H4M1.5 9.5H4M12 6.5h2.5M12 9.5h2.5',
  gpu: 'M1.5 4h13v7.5h-13z M3 11.5v2 M7.1 7.8a1.9 1.9 0 1 1-3.8 0a1.9 1.9 0 1 1 3.8 0 M12.7 7.8a1.9 1.9 0 1 1-3.8 0a1.9 1.9 0 1 1 3.8 0',
  board: 'M2 2h12v12H2z M4.5 4.5h4v4h-4z M11 4.5v1 M11 7.5v1 M4.5 11h7',
  ram: 'M1.5 5h13v5h-13z M4 10v2 M7 10v2 M10 10v2 M13 10v2 M4 7h1.5 M7.2 7h1.5 M10.5 7h1.5',
  storage: 'M1.8 3h12.4v10H1.8z M1.8 9.5h12.4 M11.2 11.3h.01',
  cooler: 'M14 8a6 6 0 1 1-12 0a6 6 0 1 1 12 0 M8 8c0-2 1-3.5 3-3.5 M8 8c-2 0-3.5-1-3.5-3 M8 8c0 2-1 3.5-3 3.5 M8 8c2 0 3.5 1 3.5 3',
  case: 'M4.5 1.5h7v13h-7z M6.5 4h3 M8 11.5h.01',
  psu: 'M9 1.5L3.5 9h4l-1 5.5L12.5 7h-4z',
  monitor: 'M1.5 2.5h13v8.5h-13z M6 14h4 M8 11v3',
  mouse: 'M8 1.5c2.5 0 4 1.8 4 4.5v4c0 2.5-1.6 4.5-4 4.5s-4-2-4-4.5V6c0-2.7 1.5-4.5 4-4.5z M8 4v2.5',
  os: 'M2 3.5l5-.7v4.7H2z M8 2.7l6-.9v5.7H8z M2 8.5h5v4.7l-5-.7z M8 8.5h6v5.7l-6-.9z',
  star: 'M8 1.8l1.8 3.9 4.2.5-3.1 2.9.8 4.2L8 11.2l-3.7 2.1.8-4.2L2 6.2l4.2-.5z',
};
const ROW_DEFS = [
  ['cpu', 'Procesor', 'cpu'], ['gpu', 'Grafika', 'gpu'], ['board', 'Doska', 'board'], ['ram', 'Pamäť', 'ram'],
  ['storage', 'Úložisko', 'storage'], ['cooler', 'Chladenie', 'cooler'], ['case', 'Skrinka', 'case'], ['psu', 'Zdroj', 'psu'],
  ['monitor', 'Monitor', 'monitor'], ['peripherals', 'Periférie', 'mouse'], ['os', 'Systém', 'os'],
];
const ACCENTS = ['#ff9f0a', '#0a84ff', '#bf5af2', '#30d158', '#ff375f', '#ff453a', '#64d2ff', '#ffd60a'];
const card = loadCard();

function loadCard() {
  let c = null;
  try { c = JSON.parse(localStorage.getItem('pccard') || 'null'); } catch {}
  return c || { title: 'Môj PC', subtitle: '', theme: 'dark', accent: '#ff9f0a', finish: 'rainbow', footer: true, rows: [] };
}
function saveCard() { try { localStorage.setItem('pccard', JSON.stringify(card)); } catch {} }

function detectedValues() {
  const v = {};
  if (!specs) return v;
  v.cpu = specs.cpu.replace(/\((R|TM)\)/gi, '').replace(/\s+CPU\s+@.*$/i, '').replace(/\s{2,}/g, ' ').trim();
  const known = hwReport?.devices.find((d) => d.kind === 'Grafika' && d.supported);
  const g = specs.gpus[0];
  if (known || g) v.gpu = `${known ? known.name.replace('GeForce ', '') : g.name}${g?.vram ? ` · ${Math.round(g.vram / 2 ** 30)} GB` : ''}`;
  v.board = specs.board;
  const mods = specs.ram_modules;
  if (mods.length) {
    const total = mods.reduce((a, m) => a + m.size_mb, 0) / 1024;
    const speed = mods[0].configured_speed || mods[0].speed;
    const vendor = mods[0].manufacturer && !/unknown|undefined/i.test(mods[0].manufacturer) ? ` · ${prettyVendor(mods[0].manufacturer)}` : '';
    v.ram = `${sk(total, 0)} GB ${mods[0].kind || ''} ${speed ? `${speed} MT/s` : ''}`.replace(/\s+/g, ' ').trim() + vendor;
  } else if (specs.ram_total) v.ram = `${Math.round(specs.ram_total / 2 ** 30)} GB`;
  v.storage = specs.disks.join(' + ');
  v.os = specs.os;
  return v;
}
function prettyVendor(s) {
  const m = [['g skill', 'G.Skill'], ['kingston', 'Kingston'], ['corsair', 'Corsair'], ['crucial', 'Crucial'], ['samsung', 'Samsung'], ['hynix', 'SK hynix'], ['micron', 'Micron'], ['team', 'TeamGroup'], ['patriot', 'Patriot'], ['adata', 'ADATA']];
  const l = s.toLowerCase();
  return (m.find(([k]) => l.includes(k)) || [0, s.trim()])[1];
}

/** Fills rows with detected values without overwriting what the user typed. */
function syncRows(force = false) {
  const det = detectedValues();
  const have = new Map(card.rows.map((r) => [r.key, r]));
  for (const [key, label, icon] of ROW_DEFS) {
    const r = have.get(key);
    if (!r) {
      card.rows.push({ key, label, icon, value: det[key] || '', on: !!det[key], edited: false });
    } else if ((force || !r.edited) && det[key]) {
      r.value = det[key];
      if (force) r.on = true;
    }
  }
  saveCard();
}

function renderEditor() {
  const ed = $('#cardEditor');
  ed.innerHTML = `
    <div class="erow2"><label class="field"><span>Nadpis</span><input id="cTitle" value="${esc(card.title)}" maxlength="40"></label>
      <label class="field"><span>Podnadpis</span><input id="cSub" value="${esc(card.subtitle)}" placeholder="napr. tvoj nick" maxlength="50"></label></div>
    <div class="erow">
      <div class="seg" id="cTheme"><div class="knob"></div><button data-k="dark" class="${card.theme === 'dark' ? 'on' : ''}">Tmavá</button><button data-k="light" class="${card.theme === 'light' ? 'on' : ''}">Svetlá</button></div>
      <div class="seg" id="cLayout"><div class="knob"></div><button data-k="rainbow" class="${card.finish !== 'gold' ? 'on' : ''}">Dúha</button><button data-k="gold" class="${card.finish === 'gold' ? 'on' : ''}">Zlato</button></div>
    </div>
    <div class="swatches" id="cAccent">${ACCENTS.map((a) => `<button style="--s:${a}" class="${a === card.accent ? 'on' : ''}" data-a="${a}" title="${a}"></button>`).join('')}</div>
    <div class="rows" id="cRows">${card.rows.map((r, i) => `
      <div class="crow" data-i="${i}">
        <label class="switch"><input type="checkbox" ${r.on ? 'checked' : ''}><i></i></label>
        <input class="lab" value="${esc(r.label)}" maxlength="20">
        <input class="val" value="${esc(r.value)}" placeholder="${r.key.startsWith('custom') ? 'Hodnota' : 'Doplň sám'}" maxlength="80">
        <div class="mv"><button class="btn icon" data-m="-1" title="Vyššie"><svg viewBox="0 0 16 16"><path d="M4 10l4-4 4 4"/></svg></button><button class="btn icon" data-m="1" title="Nižšie"><svg viewBox="0 0 16 16"><path d="M4 6l4 4 4-4"/></svg></button>${r.key.startsWith('custom') ? `<button class="btn icon" data-del title="Odstrániť">${ICON.x}</button>` : ''}</div>
      </div>`).join('')}</div>
    <div class="erow">
      <button class="btn small" id="cAdd">+ Pridať riadok</button>
      <button class="btn small ghost" id="cReset">Načítať zistené hodnoty</button>
      <label class="swl"><span>Podpis WhatsInside</span><label class="switch"><input type="checkbox" id="cFooter" ${card.footer ? 'checked' : ''}><i></i></label></label>
    </div>`;
  const redraw = () => { saveCard(); drawCard(); };
  $('#cTitle').oninput = (e) => { card.title = e.target.value; redraw(); };
  $('#cSub').oninput = (e) => { card.subtitle = e.target.value; redraw(); };
  seg($('#cTheme'), (k) => { card.theme = k; redraw(); });
  seg($('#cLayout'), (k) => { card.finish = k; $('#holo').classList.toggle('gold', k === 'gold'); redraw(); });
  $$('#cAccent button').forEach((b) => (b.onclick = () => { card.accent = b.dataset.a; $$('#cAccent button').forEach((x) => x.classList.toggle('on', x === b)); redraw(); }));
  $$('#cRows .crow').forEach((row) => {
    const r = card.rows[+row.dataset.i];
    $('input[type=checkbox]', row).onchange = (e) => { r.on = e.target.checked; redraw(); };
    $('.lab', row).oninput = (e) => { r.label = e.target.value; redraw(); };
    $('.val', row).oninput = (e) => { r.value = e.target.value; r.edited = true; if (r.value && !r.on) { r.on = true; $('input[type=checkbox]', row).checked = true; } redraw(); };
    $$('[data-m]', row).forEach((b) => (b.onclick = () => {
      const i = +row.dataset.i, j = i + +b.dataset.m;
      if (j < 0 || j >= card.rows.length) return;
      [card.rows[i], card.rows[j]] = [card.rows[j], card.rows[i]];
      renderEditor(); redraw();
    }));
    const del = $('[data-del]', row);
    if (del) del.onclick = () => { card.rows.splice(+row.dataset.i, 1); renderEditor(); redraw(); };
  });
  $('#cAdd').onclick = () => { card.rows.push({ key: `custom${Date.now()}`, label: 'Vlastné', icon: 'star', value: '', on: true, edited: true }); renderEditor(); redraw(); $$('#cRows .val').at(-1)?.focus(); };
  $('#cReset').onclick = () => { card.rows.forEach((r) => (r.edited = false)); syncRows(true); renderEditor(); redraw(); toast('Načítal som zistené hodnoty'); };
  $('#cFooter').onchange = (e) => { card.footer = e.target.checked; redraw(); };
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function fitText(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}
function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

/* ---- Pokémon-style PC card: drawn on a canvas (preview, PNG export), shine is CSS on top ---- */
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) { let s = seed || 1; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) ^ Math.imul(s ^ (s >>> 13), 3266489909)) >>> 0) / 4294967296; }
function mixHex(hex, to, t) {
  const a = parseInt(hex.slice(1), 16), b = parseInt(to.slice(1), 16);
  const c = (s) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
  return `rgb(${c(16)},${c(8)},${c(0)})`;
}
function fitFont(ctx, text, maxW, size, min, weight) {
  let s = size;
  for (; s > min; s -= 1) { ctx.font = `${weight} ${s}px "Inter Variable", "Segoe UI", sans-serif`; if (ctx.measureText(text).width <= maxW) return text; }
  ctx.font = `${weight} ${min}px "Inter Variable", "Segoe UI", sans-serif`;
  return fitText(ctx, text, maxW);
}
function star4(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x, y - r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.quadraticCurveTo(x, y, x, y + r);
  ctx.quadraticCurveTo(x, y, x - r, y); ctx.quadraticCurveTo(x, y, x, y - r); ctx.fill();
}
function rarity() {
  const ram = specs ? specs.ram_total / 2 ** 30 : 0;
  const vram = specs?.gpus?.[0]?.vram ? specs.gpus[0].vram / 2 ** 30 : 0;
  if (vram >= 16 && ram >= 30) return '★ ULTRA RARE';
  if (vram >= 8 || ram >= 15) return '◆ RARE';
  return '● COMMON';
}

/** Draws the card. Same function for the preview and the export (scale 2). */
function drawCard(canvas = $('#pcCanvas'), scale = 2) {
  const rows = card.rows.filter((r) => r.on && r.value.trim());
  const dark = card.theme === 'dark', A = card.accent, gold = card.finish === 'gold';
  const F = (w, s) => `${w} ${s}px "Inter Variable", "Segoe UI", sans-serif`;
  const C = dark
    ? { inner: '#18181b', text: '#f5f5f7', muted: '#a1a1a6', line: 'rgba(255,255,255,.1)' }
    : { inner: '#fbf7ec', text: '#1d1d1f', muted: '#6e6e73', line: 'rgba(0,0,0,.1)' };
  const W = 750, H = 1050;
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.textBaseline = 'alphabetic';
  const seed = hashStr(`${card.title}|${A}`);

  // frame
  roundRect(ctx, 0, 0, W, H, 40);
  ctx.save(); ctx.clip();
  const fg = ctx.createLinearGradient(0, 0, W, H);
  const base = gold ? '#e9b949' : A;
  [[0, mixHex(base, '#000000', 0.15)], [0.22, mixHex(base, '#ffffff', 0.55)], [0.5, base], [0.74, mixHex(base, '#ffffff', 0.4)], [1, mixHex(base, '#000000', 0.45)]].forEach(([o, c]) => fg.addColorStop(o, c));
  ctx.fillStyle = fg; ctx.fillRect(0, 0, W, H);
  // inner
  roundRect(ctx, 24, 24, W - 48, H - 48, 22);
  ctx.fillStyle = C.inner; ctx.fill();
  ctx.save(); ctx.clip();
  const glow = ctx.createRadialGradient(W - 80, 60, 0, W - 80, 60, 600);
  [[0, 0.30], [0.3, 0.14], [0.6, 0.05], [1, 0]].forEach(([o, k]) => glow.addColorStop(o, hexA(A, k * (dark ? 1 : 0.7))));
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
  ctx.restore();

  // header: tag, name, HP
  const ram = specs ? Math.round(specs.ram_total / 2 ** 30) : 0;
  ctx.font = F(700, 15);
  const tag = tr('ZÁKLADNÝ PC');
  const tw = ctx.measureText(tag).width + 22;
  roundRect(ctx, 52, 44, tw, 26, 13);
  ctx.fillStyle = hexA(A, 0.18); ctx.fill();
  ctx.fillStyle = A; ctx.fillText(tag, 63, 62);
  let rightX = W - 52;
  if (ram) {
    ctx.textAlign = 'right';
    ctx.font = F(800, 52); ctx.fillStyle = C.text;
    ctx.fillText(String(ram), rightX, 104);
    const nw = ctx.measureText(String(ram)).width;
    ctx.font = F(800, 20); ctx.fillStyle = A;
    ctx.fillText('HP', rightX - nw - 8, 104);
    ctx.textAlign = 'left';
    rightX -= nw + 60;
  }
  ctx.fillStyle = C.text;
  const name = fitFont(ctx, card.title || tr('Môj PC'), rightX - 52 - 14, 50, 26, 800);
  ctx.fillText(name, 52, 108);

  // art window
  const ax = 52, ay = 128, aw = W - 104, ah = 350;
  roundRect(ctx, ax - 5, ay - 5, aw + 10, ah + 10, 18);
  const wf = ctx.createLinearGradient(ax, ay, ax + aw, ay + ah);
  wf.addColorStop(0, mixHex(base, '#ffffff', 0.6)); wf.addColorStop(0.5, mixHex(base, '#000000', 0.2)); wf.addColorStop(1, mixHex(base, '#ffffff', 0.45));
  ctx.fillStyle = wf; ctx.fill();
  roundRect(ctx, ax, ay, aw, ah, 14);
  ctx.save(); ctx.clip();
  const ag = ctx.createLinearGradient(ax, ay, ax + aw * 0.6, ay + ah);
  ag.addColorStop(0, mixHex(A, '#000000', 0.55)); ag.addColorStop(0.55, mixHex(A, '#000000', 0.15)); ag.addColorStop(1, mixHex(A, '#ffffff', 0.18));
  ctx.fillStyle = ag; ctx.fillRect(ax, ay, aw, ah);
  const cx = ax + aw / 2, cy = ay + ah * 0.46;
  // rays
  for (let i = 0; i < 28; i++) {
    const a0 = (i / 28) * Math.PI * 2, a1 = a0 + Math.PI / 28;
    ctx.beginPath(); ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a0) * 600, cy + Math.sin(a0) * 600); ctx.lineTo(cx + Math.cos(a1) * 600, cy + Math.sin(a1) * 600);
    ctx.fillStyle = 'rgba(255,255,255,.055)'; ctx.fill();
  }
  // circuit traces
  const R = rng(seed);
  ctx.strokeStyle = 'rgba(255,255,255,.16)'; ctx.lineWidth = 2; ctx.lineJoin = 'round';
  for (let i = 0; i < 9; i++) {
    let x = ax + 20 + R() * (aw - 40), y = ay + 14 + R() * 60;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let k = 0; k < 4; k++) { y += 30 + R() * 50; ctx.lineTo(x, y); x += (R() - 0.5) * 120; ctx.lineTo(x, y); }
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.3)'; ctx.beginPath(); ctx.arc(x, y, 4, 0, 7); ctx.fill();
  }
  // halo + logo
  const halo = ctx.createRadialGradient(cx, cy, 10, cx, cy, 190);
  [[0, 0.55], [0.4, 0.22], [1, 0]].forEach(([o, k]) => halo.addColorStop(o, `rgba(255,255,255,${k})`));
  ctx.fillStyle = halo; ctx.fillRect(ax, ay, aw, ah);
  ctx.save(); ctx.translate(cx - 70, cy - 70); ctx.lineWidth = 9; ctx.strokeStyle = '#fff'; ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8;
  roundRect(ctx, 0, 0, 140, 140, 40); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(70, 70, 46, 29, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.shadowColor = 'transparent'; ctx.fillStyle = gold ? '#e9b949' : '#ff9f0a'; ctx.beginPath(); ctx.arc(70, 70, 15, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // sparkles
  ctx.fillStyle = 'rgba(255,255,255,.85)';
  for (let i = 0; i < 14; i++) star4(ctx, ax + 16 + R() * (aw - 32), ay + 16 + R() * (ah - 32), 4 + R() * 9);
  // GPU ribbon
  const gpu = rows.find((r) => r.key === 'gpu')?.value || rows.find((r) => r.key === 'cpu')?.value || '';
  if (gpu) {
    const t = fitFont(ctx, gpu, aw - 90, 30, 18, 800);
    const gw = ctx.measureText(t).width + 44;
    roundRect(ctx, cx - gw / 2, ay + ah - 62, gw, 42, 21);
    ctx.fillStyle = 'rgba(0,0,0,.42)'; ctx.fill();
    ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.fillText(t, cx, ay + ah - 32); ctx.textAlign = 'left';
  }
  // baked-in sheen so the PNG still looks foil
  ctx.globalCompositeOperation = 'overlay';
  const sh = ctx.createLinearGradient(ax, ay + ah, ax + aw, ay);
  (gold ? ['#fff3b0', '#e9b949', '#fff3b0', '#c98a1a'] : ['#ff5e5e', '#ffd25e', '#5eff9a', '#5ecbff', '#b45eff']).forEach((c, i, arr) => sh.addColorStop(i / (arr.length - 1), c));
  ctx.globalAlpha = 0.38; ctx.fillStyle = sh; ctx.fillRect(ax, ay, aw, ah);
  ctx.restore();

  // info strip
  const os = rows.find((r) => r.key === 'os')?.value;
  const info = card.subtitle || os || tr('Počítač');
  ctx.textAlign = 'center'; ctx.fillStyle = C.muted; ctx.font = 'italic 500 17px "Inter Variable", "Segoe UI", sans-serif';
  ctx.fillText(fitText(ctx, info, aw - 40), W / 2, ay + ah + 38);
  ctx.textAlign = 'left';

  // attacks
  const spec = rows.filter((r) => r.key !== 'os' || card.subtitle);
  const top = ay + ah + 56, bottom = H - 106, avail = bottom - top;
  const n = spec.length;
  const rh = Math.min(88, avail / Math.max(n, 1));
  spec.forEach((r, i) => {
    const y = top + i * rh, mid = y + rh / 2;
    if (i) { ctx.fillStyle = C.line; ctx.fillRect(52, y, W - 104, 1.2); }
    const rad = Math.min(24, rh * 0.34), ix = 52 + rad + 4;
    const ig = ctx.createRadialGradient(ix - rad * 0.3, mid - rad * 0.4, 1, ix, mid, rad);
    ig.addColorStop(0, mixHex(A, '#ffffff', 0.4)); ig.addColorStop(1, A);
    ctx.beginPath(); ctx.arc(ix, mid, rad, 0, Math.PI * 2); ctx.fillStyle = ig; ctx.fill();
    ctx.save(); const s = (rad * 1.15) / 16; ctx.translate(ix - 8 * s, mid - 8 * s); ctx.scale(s, s);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.stroke(new Path2D(CARD_ICONS[r.icon] || CARD_ICONS.star)); ctx.restore();
    const tx = ix + rad + 18, maxW = W - 52 - tx;
    if (rh >= 58) {
      ctx.fillStyle = C.muted; ctx.font = F(700, 14); ctx.fillText(fitText(ctx, tr(r.label).toUpperCase(), maxW), tx, mid - 8);
      ctx.fillStyle = C.text; ctx.fillText(fitFont(ctx, tr(r.value), maxW, 27, 15, 700), tx, mid + 21);
    } else {
      const lw = 110;
      ctx.fillStyle = C.text; ctx.fillText(fitFont(ctx, tr(r.value), maxW - lw - 12, Math.min(22, rh * 0.52), 13, 700), tx, mid + 6);
      ctx.textAlign = 'right'; ctx.fillStyle = C.muted; ctx.font = F(700, 12); ctx.fillText(fitText(ctx, tr(r.label).toUpperCase(), lw), W - 52, mid + 4); ctx.textAlign = 'left';
    }
  });
  if (!n) { ctx.fillStyle = C.muted; ctx.font = F(500, 22); ctx.fillText(tr('Zapni aspoň jeden riadok'), 52, top + 50); }

  // footer
  const fy = H - 52;
  ctx.fillStyle = C.line; ctx.fillRect(52, fy - 36, W - 104, 1.2);
  if (card.footer) {
    ctx.save(); ctx.translate(52, fy - 18); ctx.strokeStyle = C.muted; ctx.lineWidth = 1.6;
    roundRect(ctx, 0, 0, 24, 24, 7); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(12, 12, 8, 5, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(12, 12, 2.6, 0, Math.PI * 2); ctx.fillStyle = A; ctx.fill(); ctx.restore();
    ctx.fillStyle = C.muted; ctx.font = F(600, 16); ctx.fillText('WhatsInside', 88, fy);
  }
  ctx.textAlign = 'right'; ctx.fillStyle = A; ctx.font = F(800, 16);
  ctx.fillText(`${rarity()}  ·  №${String(seed % 900 + 100)}`, W - 52, fy); ctx.textAlign = 'left';
  ctx.restore();
}

/** Tilt + foil shine that follow the pointer (CSS does the painting). */
function initHolo() {
  const h = $('#holo');
  if (!h || h.dataset.on) return;
  h.dataset.on = '1';
  let raf = 0;
  const set = (px, py, on) => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      h.style.setProperty('--mx', `${px * 100}%`);
      h.style.setProperty('--my', `${py * 100}%`);
      h.style.setProperty('--rx', `${on ? (0.5 - py) * 16 : 0}deg`);
      h.style.setProperty('--ry', `${on ? (px - 0.5) * 20 : 0}deg`);
      h.classList.toggle('hot', on);
    });
  };
  h.addEventListener('pointermove', (e) => { const r = h.getBoundingClientRect(); set((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, !REDUCED); });
  h.addEventListener('pointerleave', () => set(0.5, 0.5, false));
}

function cardText() {
  const rows = card.rows.filter((r) => r.on && r.value.trim());
  return `**${card.title || tr('Môj PC')}**${card.subtitle ? ` · ${card.subtitle}` : ''}\n` + rows.map((r) => `> **${tr(r.label)}:** ${tr(r.value)}`).join('\n');
}

$('#cardCopy').onclick = async () => {
  try {
    const c = document.createElement('canvas');
    drawCard(c, 2);
    const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    toast('Skopírované. Vlož ho do Discordu cez Ctrl + V.');
  } catch (e) {
    toast('Do schránky sa nepodarilo, skús Uložiť PNG.', 'err');
  }
};
$('#cardSave').onclick = async () => {
  try {
    const c = document.createElement('canvas');
    drawCard(c, 2);
    const path = await invoke('save_card', { pngBase64: c.toDataURL('image/png') });
    toast(`Uložené: ${path}`);
  } catch (e) {
    toast(`Nepodarilo sa uložiť: ${e}`, 'err');
  }
};
$('#cardText').onclick = async () => {
  try { await navigator.clipboard.writeText(cardText()); toast('Text skopírovaný, vlož ho do Discordu.'); } catch { toast('Nepodarilo sa skopírovať.', 'err'); }
};


/** Plain list of what's inside, for any PC. */
function renderComponents() {
  const sp = specs;
  if (!sp) return;
  const card = (k, icon, name, lines, i) => `<div class="card dev comp land" style="--i:${i}"><div class="k">${ICON[icon] || ''}${esc(k)}</div>
    <div class="n">${esc(name || 'Nezistené')}</div>${lines.filter(Boolean).map((l) => `<div class="d">${l}</div>`).join('')}</div>`;
  const mods = sp.ram_modules || [];
  const ramName = mods.length ? `${sk(mods.reduce((a, m) => a + m.size_mb, 0) / 1024)} GB ${mods[0].kind || ''}`.trim() : sp.ram_total ? `${Math.round(sp.ram_total / 2 ** 30)} GB` : '';
  const out = [
    card('Procesor', 'cpu', sp.cpu.replace(/\((R|TM)\)/gi, '').replace(/\s{2,}/g, ' '), [sp.threads ? `${sp.threads} vlákien` : ''], 0),
    ...(sp.gpus.length ? sp.gpus : [{ name: '' }]).map((g, i) => card('Grafika', 'gpu', g.name, [
      g.vram ? `${Math.round(g.vram / 2 ** 30)} GB pamäte` : '',
      g.driver_version ? `Ovládač ${esc(g.driver_version)}${g.driver_date ? ` · ${esc(g.driver_date.replace(/-/g, '. '))}` : ''}` : '',
    ], 1 + i)),
    card('Pamäť', 'ram', ramName, mods.map((m) => `<span class="num">${esc(m.slot || '?')}</span> · ${sk(m.size_mb / 1024)} GB · ${m.configured_speed ? `${sk(m.configured_speed)} MT/s` : ''}${m.rated_speed && m.rated_speed > m.configured_speed + 150 ? ` <span class="badge lv-amber">vie ${sk(m.rated_speed)}</span>` : ''}<br><span class="faint">${esc(prettyVendor(m.manufacturer || ''))} ${esc(m.part || '')}</span>`), 3),
    card('Základná doska', 'board', sp.board, [], 4),
    card('Úložisko', 'drive', sp.disks.length ? `${sp.disks.length} ${plural(sp.disks.length, 'disk', 'disky', 'diskov')}` : '', sp.disks.map(esc), 5),
    card('Monitory', 'monitor', (displays || []).length ? `${displays.length} ${plural(displays.length, 'monitor', 'monitory', 'monitorov')}` : '', (displays || []).map((d) => `${d.width} × ${d.height} · ${d.hz} Hz${d.max_hz > d.hz + 5 ? ` <span class="badge lv-amber">vie ${d.max_hz} Hz</span>` : ''}<br><span class="faint">${esc(d.adapter)}${d.primary ? ' · hlavný' : ''}</span>`), 6),
    card('Systém', 'os', sp.os, [], 7),
  ];
  $('#hwComp').innerHTML = out.join('');
}

views.hw = {
  async enter() {
    if (!hwLoaded) {
      $('#hwList').innerHTML = '<div class="card empty">Hľadám…</div>';
      [hwReport, specs] = await Promise.all([invoke('hw_scan'), invoke('pc_specs')]);
      hwLoaded = true;
      syncRows();
      renderEditor();
      await document.fonts.load('700 46px "Inter Variable"').catch(() => {});
      drawCard();
      initHolo();
      $('#holo').classList.toggle('gold', card.finish === 'gold');
      $('#hwList').innerHTML = hwReport.devices.map((d, i) => `<div class="card dev land" style="--i:${i}">
        <div class="k"><span class="dot ${d.supported ? 'mint' : ''}"></span>${esc(d.kind)}${d.supported ? ' · rozpoznané' : ''}</div>
        <div class="n">${esc(d.name)}</div><div class="i">${esc(d.id)}</div><div class="d">${esc(d.note)}</div></div>`).join('') +
        (hwReport.devices.length ? '' : '<div class="card empty">Nenašiel som zariadenie so svetlami, ktoré by som poznal.</div>') +
        hwReport.errors.map((e) => `<div class="card dev"><div class="k"><span class="dot rec"></span>Chyba</div><div class="d">${esc(e)}</div></div>`).join('');
      if (!displays) displays = await invoke('displays_list').catch(() => []);
      renderComponents();
    } else {
      requestAnimationFrame(() => { ['#cTheme', '#cLayout'].forEach(placeSeg); });
    }
    const snap = await invoke('procs_snapshot');
    const rgb = snap.groups.filter((g) => g.verdict === 'rgb');
    $('#hwRgbApps').innerHTML = rgb.length
      ? `<div class="cache"><div><div class="t">Tieto appky ti teraz kvôli svetlám držia ${bytes(rgb.reduce((a, g) => a + g.ram, 0))} RAM</div></div></div>` +
        rgb.map((g) => `<div class="cache"><div><div class="t">${esc(g.name)}</div><div class="h">${esc(g.about || '')}</div></div>
          <span class="num">${bytes(g.ram)}</span><span class="badge">${g.procs.length} ${plural(g.procs.length, 'proces', 'procesy', 'procesov')}</span></div>`).join('')
      : `<div class="empty">${ICON.check}Nebeží žiadna výrobcovská RGB appka.</div>`;
  },
};

/* ========================================================== UPDATES */
let updateInfo = null;
async function checkUpdate(manual = false) {
  try { updateInfo = await invoke('update_check'); } catch (e) { updateInfo = null; }
  const u = updateInfo;
  $('#appVer').textContent = u ? `v${u.current}` : '';
  const b = $('#updateBtn');
  if (u && u.newer && u.latest) {
    b.innerHTML = `<span class="dot amber"></span><div><b>Nová verzia ${esc(u.latest.version)}</b><span>Klikni a aktualizuj</span></div>`;
    b.hidden = false;
  } else {
    b.hidden = true;
    if (manual) toast(u?.error ? u.error : 'Máš najnovšiu verziu.', u?.error ? 'err' : 'ok');
  }
}
$('#updateBtn').onclick = () => {
  const u = updateInfo;
  if (!u?.latest) return;
  const m = modal(`<h3>WhatsInside ${esc(u.latest.version)}</h3>
    <p class="mp">Teraz máš ${esc(u.current)}. Stiahnem inštalátor z GitHubu, overím jeho kontrolný súčet a nainštalujem ho. Appka sa na chvíľu zavrie a sama sa znova otvorí.</p>
    ${u.latest.notes ? `<div class="notes">${esc(u.latest.notes).replace(/\r/g, '').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^### (.*)$/gm, '<b>$1</b>').replace(/^- (.*)$/gm, '• $1').replace(/\n/g, '<br>')}</div>` : ''}
    ${u.installed ? '' : '<p class="mnote">Spúšťaš prenosnú verziu, preto sa otvorí bežný inštalátor. Po inštalácii spúšťaj WhatsInside zo Štartu.</p>'}
    <div class="mact"><a class="btn ghost" href="https://github.com/Skyramp420/WhatsInside/releases" target="_blank" rel="noreferrer">Všetky verzie</a><button class="btn" data-close>Neskôr</button><button class="btn primary" id="updGo">Aktualizovať</button></div>`);
  $('#updGo', m).onclick = async () => {
    const b = $('#updGo', m);
    b.disabled = true;
    b.textContent = 'Sťahujem…';
    try { await invoke('update_install', { latest: u.latest }); }
    catch (e) { toast(String(e), 'err'); b.disabled = false; b.textContent = 'Skúsiť znova'; }
  };
};
$('#appVer').onclick = () => checkUpdate(true);
