/* Finds Slovak texts without an English translation in ui/i18n-en.js.
   npm i --no-save acorn acorn-walk && node tools/i18n-check.mjs */
import fs from 'node:fs';
import vm from 'node:vm';
import * as acorn from 'acorn';
import * as walk from 'acorn-walk';

const root = new URL('../', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), 'utf8');

// The real translator from the app, running as if the language was English.
const ctx = { window: {}, localStorage: { getItem: () => 'en' }, navigator: { language: 'en' }, document: { documentElement: {} }, addEventListener() {}, MutationObserver: class { observe() {} } };
vm.createContext(ctx);
vm.runInContext(read('ui/i18n-en.js'), ctx);
vm.runInContext(`${read('ui/i18n.js')};globalThis.__tr = tr;`, ctx);
const tr = ctx.__tr;

const SK = /[áäčďéíĺľňóôŕšťúýž]/i;
const WORDS = /(^|[^\w.#-])(sa|je|na|pre|pri|alebo|nie|ako|pred|ich|od|cez|tam|len|ale|ani|kde|appky|hry|procesy|nastavenia|programy|pozor|hotovo|dni|dnes|medzi|bez|zo|veci|otvor|vyber|znova|potom)([^\w-]|$)/i;
const slovak = (s) => SK.test(s) || WORDS.test(s);
const missing = new Map();
const check = (text, file) => {
  for (const part of text.split(/<[^>]*>/)) {
    const t = part.trim();
    if (slovak(t) && slovak(tr(t))) missing.set(t, file);
  }
  for (const m of text.matchAll(/(?:title|placeholder|data-tip|aria-label)="([^"]*)"/g)) if (slovak(m[1]) && slovak(tr(m[1]))) missing.set(m[1], file);
};

/* ---- UI: strings and templates; `${…}` becomes a number, icons nothing ---- */
const isIcon = (x) => (x.type === 'Identifier' && /^[A-Z]+$/.test(x.name)) || (x.type === 'MemberExpression' && x.object.name === 'ICON');
for (const f of ['app.js', 'optimize.js', 'programs.js', 'safety.js', 'care.js', 'start.js']) {
  walk.full(acorn.parse(read(`ui/${f}`), { ecmaVersion: 2023 }), (n) => {
    if (n.type === 'Literal' && typeof n.value === 'string') check(n.value, f);
    if (n.type === 'TemplateLiteral') check(n.quasis.map((q, i) => q.value.cooked + (i < n.expressions.length && !isIcon(n.expressions[i]) ? '7' : '')).join(''), f);
  });
}
check(read('ui/index.html').replace(/<script[\s\S]*?<\/script>|<!--[\s\S]*?-->/g, ''), 'index.html');

/* ---- backend: string literals outside tests ---- */
function* strings(s) {
  for (let i = 0; i < s.length; ) {
    if (s.startsWith('//', i)) { while (i < s.length && s[i] !== '\n') i++; continue; }
    const raw = /\w/.test(s[i - 1] || '') ? null : /^r(#*)"/.exec(s.slice(i, i + 6));
    if (raw) { const from = i + raw[0].length, to = s.indexOf(`"${raw[1]}`, from); yield s.slice(from, to); i = to + 1 + raw[1].length; continue; }
    if (s[i] === "'") { const c = /^'(\\.[^']*|[^\\'])'/.exec(s.slice(i, i + 12)); i += c ? c[0].length : 1; continue; }
    if (s[i] !== '"') { i++; continue; }
    let out = '';
    for (i++; s[i] !== '"'; ) {
      if (s[i] !== '\\') out += s[i++];
      else if (s[i + 1] === '\n') { i += 2; while (/\s/.test(s[i])) i++; } else { out += { n: '\n', t: '\t', '"': '"', '\\': '\\' }[s[i + 1]] ?? ''; i += 2; }
    }
    yield out;
    i++;
  }
}
// Names of files and folders, not texts.
const NAMES = new Set(['kópia', 'ovládač', '\\stiahnuté\\']);
for (const f of fs.readdirSync(new URL('src-tauri/src', root))) {
  if (f === 'live_tests.rs' || f === 'lang.rs') continue;
  const s = read(`src-tauri/src/${f}`), tests = s.search(/#\[cfg\((all\()?test[^\n]*\n\s*mod /);
  for (const t of strings(tests > 0 ? s.slice(0, tests) : s)) if (SK.test(t) && !NAMES.has(t)) check(t.replace(/\{[^{}]*\}/g, '7'), f);
}

// The app names its own language in Slovak on purpose.
missing.delete('Slovenčina');
missing.forEach((f, t) => console.log(`${f}: ${t}`));
console.log(missing.size ? `\n${missing.size} texts have no English translation.` : 'Every text has an English translation.');
process.exit(missing.size ? 1 : 0);
