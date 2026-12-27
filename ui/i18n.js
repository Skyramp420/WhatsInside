'use strict';
/* English version. The app is written in Slovak; this turns what appears on
   screen into English using the dictionary in i18n-en.js. Texts with numbers
   or names in them are matched as patterns ("Uvoľnené {0}" → "Freed {0}").
   Names of the user's own files and folders are never touched. */
const LANG = (() => {
  let l = null;
  try { l = localStorage.getItem('lang'); } catch {}
  // WI_LANG comes from the backend (lang.rs), the last word has the system.
  l = l || window.WI_LANG;
  return l === 'sk' || l === 'en' ? l : /^(sk|cs)/i.test(navigator.language || '') ? 'sk' : 'en';
})();
const LOCALE = LANG === 'en' ? 'en-GB' : 'sk-SK';
document.documentElement.lang = LANG;

const tr = (() => {
  if (LANG !== 'en' || !window.WI_EN) return (s) => s;
  const D = window.WI_EN, cache = new Map();
  const re = [];
  for (const k of Object.keys(D)) {
    if (!/\{\d\}/.test(k)) continue;
    const literal = k.replace(/\{\d\}/g, '');
    // "{0} {1}" and the like say nothing about the text around them.
    if (!/[a-zà-ž]{2}/i.test(literal)) continue;
    const order = [...k.matchAll(/\{(\d)\}/g)].map((m) => +m[1]);
    const src = k.split(/\{\d\}/).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([\\s\\S]*?)');
    re.push([new RegExp(`^${src}$`), D[k], order, literal.length]);
  }
  re.sort((a, b) => b[3] - a[3]);
  const nums = (s) => s.replace(/(\d),(\d+)(?=\s?(?:[KMGT]?B\b|%|s\b|×))/g, '$1.$2');
  const one = (s, depth) => {
    if (!s || (!/[a-zà-ž]{2}/i.test(s) && !/\bz \d/.test(s))) return nums(s);
    if (Object.hasOwn(D, s)) return D[s];
    const hit = cache.get(s);
    if (hit !== undefined) return hit;
    let out = null;
    // "5 z 12", "z 64,0 GB": too short for the patterns above.
    const of = /^(\d+ )?z (\d[\d,. ]*(?: ?[KMGT]?B)?)( · .+)?$/.exec(s);
    if (of) return `${of[1] || ''}of ${nums(of[2])}${of[3] ? inner(of[3], depth + 1) : ''}`;
    for (const [r, en, order] of re) {
      const m = r.exec(s);
      if (!m) continue;
      out = en.replace(/\{(\d)\}/g, (_, n) => { const g = m[order.indexOf(+n) + 1] ?? ''; return depth < 4 ? inner(g, depth + 1) : g; });
      break;
    }
    if (out == null) {
      // "12 súborov", "• text", then lists joined by a dot, comma or "a".
      const n = /^([\d\s.,×+\-−–·•→%()„“:]+)([\s\S]+)$/.exec(s);
      if (n && depth < 4) { const r = inner(n[2], depth + 1); if (r !== n[2]) out = nums(n[1]) + r; }
    }
    if (out == null && depth < 4) {
      for (const sep of [' · ', '. ', ', ']) {
        if (!s.includes(sep)) continue;
        const parts = s.split(sep), done = parts.map((p, i) => { const dot = sep === '. ' && i < parts.length - 1; const t = inner(dot ? `${p}.` : p, depth + 1); return dot ? t.replace(/\.$/, '') : t; });
        if (done.some((p, i) => p !== parts[i])) { out = done.join(sep); break; }
      }
    }
    if (out == null && depth < 4) {
      const b = /^([\s\S]+) \(([\s\S]+?)\)$/.exec(s);
      if (b) { const x = inner(b[1], depth + 1), y = inner(b[2], depth + 1); if (x !== b[1] || y !== b[2]) out = `${x} (${y})`; }
    }
    if (out == null && depth < 4 && /[^.]\.$/.test(s)) {
      const b = s.slice(0, -1), t = inner(b, depth + 1);
      if (t !== b) out = `${t}.`;
    }
    out = out == null ? nums(s) : out;
    if (cache.size > 6000) cache.clear();
    cache.set(s, out);
    return out;
  };
  const inner = (s, depth) => { const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s); return m[1] + one(m[2], depth) + m[3]; };
  return (s) => inner(String(s ?? '').replace(/(\S)[ \t]*\n\s*(?=\S)/g, '$1 '), 0);
})();

if (LANG === 'en') {
  // File names, folders and paths are the user's; only labels among them are ours.
  const RAW = '.c,.path,.p,.crumbs,.dim,.via,.pv,.tc .nm,.lrow>.nm,.ctx>b,.tiplist,#pcCanvas,.mrow div>span+span';
  const OURS = '.badge,small,.empty,.pct';
  const ATTR = ['title', 'placeholder', 'data-tip', 'aria-label'];
  const text = (n) => {
    const v = n.nodeValue;
    if (!v || !/[a-zà-ž]{2}|\d,\d|\bz \d/i.test(v)) return;
    const el = n.parentElement;
    if (!el || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return;
    const raw = el.closest(RAW), own = raw && el.closest(OURS);
    if (raw && !(own && raw.contains(own))) {
      const k = v.trim();
      const ours = (k.length >= 18 && Object.hasOwn(window.WI_EN, k)) || /^\d+ (menších súborov|ďalších položiek)$/.test(k);
      if (!ours) return;
    }
    const t = tr(v);
    if (t !== v) n.nodeValue = t;
  };
  const walk = (root) => {
    if (root.nodeType === 3) return text(root);
    if (root.nodeType !== 1) return;
    const attrs = (e) => ATTR.forEach((a) => { const v = e.getAttribute(a); if (v) { const t = tr(v); if (t !== v) e.setAttribute(a, t); } });
    attrs(root);
    root.querySelectorAll('[title],[placeholder],[data-tip],[aria-label]').forEach(attrs);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) text(w.currentNode);
  };
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') text(m.target);
      else m.addedNodes.forEach(walk);
    }
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  addEventListener('DOMContentLoaded', () => walk(document.body));
}
