'use strict';
/* ========================================================== ONE-CLICK OPTIMIZATION
   One button: check, show what would happen, do it in one go (one UAC
   prompt), compare before and after. Everything that has consequences
   (uninstalling, Recycle Bin, hibernation, memory integrity) is listed
   separately and switched off until the user ticks it. */
const op = { quick: null, facts: null, profile: null, saved: null, busy: false, result: null, drift: [] };

const OPT_BASE = ['startup_delay', 'menu_delay', 'game_mode', 'tips', 'windowed_opt', 'file_ext', 'end_task', 'start_web', 'start_ads', 'lock_ads', 'setup_nags', 'explorer_ads', 'ad_id', 'recall_off', 'edge_boost', 'no_auto_restart'];
const PROFILES = {
  base: { name: 'Bežný', icon: 'pc', about: 'Rýchlejšia odozva, menej reklám a vecí na pozadí.', on: [], maybe: ['game_dvr', 'power_plan'] },
  game: { name: 'Herný', icon: 'game', about: 'Navyše nastavenia pre nižšiu odozvu v hrách a pokoj od nahrávania a skratiek.', on: ['game_dvr', 'hags', 'sticky_keys', 'power_plan', 'no_driver_updates'], maybe: ['vrr_windowed', 'mouse_accel', 'hvci_off'] },
  edit: { name: 'Strih', icon: 'video', about: 'Navyše plný výkon procesora, stabilný ovládač grafiky a žiadny reštart počas renderu.', on: ['power_plan', 'no_driver_updates', 'game_dvr'], maybe: ['hags'] },
  laptop: { name: 'Notebook', icon: 'bolt', about: 'Menej vecí na pozadí kvôli výdrži. Plán napájania ani hibernáciu nemením.', on: ['background_apps'], maybe: ['transparency', 'min_animate'] },
};
/** Matter of taste, offered but never ticked. */
const OPT_TASTE = ['classic_menu', 'clipboard_history', 'widgets_off', 'explorer_thispc', 'taskbar_left', 'taskview_off'];

async function optInit() {
  if (!op.saved) op.saved = (await storeGet('opt', null)) || {};
  if (!op.result && !op.busy) renderOpt();
  optDrift();
}

function guessProfile() {
  if (op.profile) return op.profile;
  if (op.saved?.profile) return op.saved.profile;
  if (op.facts?.has_battery) return 'laptop';
  return (specs?.gpus || []).some((g) => DGPU.test(g.name)) ? 'game' : 'base';
}

/** Settings from the last optimization that Windows quietly switched back. */
async function optDrift() {
  const keys = op.saved?.keys || [];
  op.drift = [];
  if (!keys.length) return;
  if (!tweakStates) tweakStates = await invoke('tweaks_list').catch(() => null);
  const log = await invoke('changes_list').catch(() => []);
  const mine = (k) => { const c = log.filter((x) => x.id === `tweak:${k}` && !x.undone).at(-1); return !!c && c.enabled; };
  op.drift = (tweakStates || []).filter((t) => keys.includes(t.key) && t.available && !t.on && mine(t.key));
  if (op.drift.length && !op.result && !op.busy) renderOpt();
}

function renderOpt() {
  const box = $('#optBox');
  if (!box || op.busy || op.result) return;
  const p = guessProfile(), last = op.saved?.at;
  box.innerHTML = `<div class="card opt land">
    <div class="opt-art">${ICON.sparkle}</div>
    <div class="opt-main"><b>Optimalizovať jedným klikom</b>
      <span>${last ? `Naposledy ${fmtDate(last)}. ` : ''}Vyčistí cache, zapne odporúčané nastavenia a vypne zbytočné spúšťanie. Najprv ti ukážem presný zoznam.</span>
      <div class="opt-prof">${Object.entries(PROFILES).map(([k, x]) => `<button class="chip ${k === p ? 'on' : ''}" data-p="${k}" title="${esc(x.about)}">${ICON[x.icon]}${x.name}</button>`).join('')}</div>
      <small id="optAbout">${esc(PROFILES[p].about)}</small></div>
    <div class="opt-go"><button class="btn primary big" id="optGo">${ICON.bolt}Optimalizovať</button>${op.saved?.run ? '<button class="btn small ghost" id="optUndo">Vrátiť poslednú</button>' : ''}</div>
  </div>
  ${op.drift.length ? `<div class="card recbar warn"><div>${ICON.restart}<div><b>Windows vrátil ${op.drift.length} ${plural(op.drift.length, 'nastavenie', 'nastavenia', 'nastavení')}, ktoré si mal zapnuté.</b><span>${esc(op.drift.slice(0, 4).map((t) => t.title).join(', '))}${op.drift.length > 4 ? '…' : ''} Stáva sa to po veľkých aktualizáciách.</span></div></div><button class="btn primary" id="optRestore">Zapnúť znova</button></div>` : ''}`;
  $$('.opt-prof .chip', box).forEach((b) => (b.onclick = () => { op.profile = b.dataset.p; renderOpt(); }));
  $('#optGo').onclick = () => optPlan(guessProfile());
  if ($('#optUndo')) $('#optUndo').onclick = () => undoRun(op.saved.run, () => { op.saved = { ...op.saved, run: null, keys: [] }; storeSet('opt', op.saved); renderOpt(); });
  if ($('#optRestore')) $('#optRestore').onclick = async () => { const l = op.drift; op.drift = []; renderOpt(); await applyTweaks(l, true); };
}

/** Collects what this PC needs and shows it before anything happens. */
async function optPlan(profile) {
  const btn = $('#optGo');
  btn.disabled = true; btn.innerHTML = `${ICON.clock}Kontrolujem…`;
  try {
    const [q, f, tw, auto, apps] = await Promise.all([
      invoke('quick_check'), op.facts ? Promise.resolve(op.facts) : invoke('system_facts'), invoke('tweaks_list'),
      startupItems ? Promise.resolve(startupItems) : invoke('autostart_list'), wn.apps ? Promise.resolve(wn.apps) : invoke('appx_list').catch(() => []),
    ]);
    op.quick = q; op.facts = f; tweakStates = tw; startupItems = auto; wn.apps = apps;
  } catch (e) { toast(String(e), 'err'); renderOpt(); return; }
  renderOpt();
  optConfirm(profile, optGroups(profile));
}

function optGroups(profile) {
  const P = PROFILES[profile];
  const byKey = (keys) => keys.map((k) => tweakStates.find((t) => t.key === k)).filter((t) => t && t.available && !t.on);
  const tweak = (t) => ({ title: t.title, about: t.about, icon: t.icon, admin: t.admin, key: t.key, restart: t.restart, acts: [{ op: 'startup', id: `tweak:${t.key}`, name: t.title, toggle: { t: 'tweak', key: t.key }, enable: true }] });
  const spots = (c) => c.paths || [{ path: c.path, size: c.size }];
  const cache = (c) => ({ title: c.label, about: c.hint, icon: 'broom', size: c.size, admin: spots(c).some((s) => /^[a-z]:\\windows\\/i.test(s.path)), acts: spots(c).map((s) => ({ op: 'clean', path: s.path, label: c.label })) });
  const caches = op.quick.caches;
  const noPower = op.facts?.has_battery;
  const on = [...OPT_BASE, ...P.on].filter((k) => !(noPower && k === 'power_plan'));
  // Driver updates through Windows only matter with a separate graphics card.
  const dg = (specs?.gpus || []).some((g) => DGPU.test(g.name));
  const auto = byKey(on.filter((k) => k !== 'no_driver_updates' || dg)).map(tweak);
  const maybe = byKey([...P.maybe.filter((k) => !(noPower && k === 'power_plan')), ...OPT_TASTE]).map(tweak);
  const hib = byKey(['hibernate_off'])[0];
  const extra = [...maybe];
  if (hib && !noPower) extra.push({ ...tweak(hib), size: op.facts?.hiberfil_bytes || 0 });
  caches.filter((c) => c.how === 'careful').forEach((c) => extra.push(cache(c)));
  const old = caches.find((c) => c.how === 'windows');
  if (old) extra.push({ title: 'Stará verzia Windowsu', about: 'K predchádzajúcej verzii sa už nebude dať vrátiť.', icon: 'win', size: old.size, admin: true, acts: [{ op: 'remove_windows_old' }] });
  extra.push({ title: 'Vysypať Kôš', about: 'Čo je v Koši, už nepôjde obnoviť.', icon: 'trash', acts: [{ op: 'empty_bin' }] });
  (wn.apps || []).filter((a) => a.junk).forEach((a) => extra.push({ title: `Odinštalovať ${a.title}`, about: `${a.about} Späť z Microsoft Store.`, icon: 'x', acts: [{ op: 'uninstall', full: a.full, name: a.title }] }));
  return [
    { id: 'clean', title: 'Vyčistiť cache', icon: 'broom', on: true, items: caches.filter((c) => c.how === 'contents').map(cache) },
    { id: 'tweaks', title: 'Zapnúť nastavenia', icon: 'gear', on: true, items: auto },
    { id: 'startup', title: 'Vypnúť zo spúšťania', icon: 'rocket', on: true, items: startupItems.filter(recommended).map((i) => ({ title: i.app || i.name, about: i.about || i.source, icon: 'rocket', admin: i.needs_admin, acts: [{ op: 'startup', id: i.id, name: i.app || i.name, toggle: i.toggle, enable: false }] })) },
    { id: 'care', title: 'Údržba diskov', icon: 'drive', on: true, items: [{ title: 'TRIM pre SSD', about: 'Povie SSD, ktoré miesto je voľné. Windows to robí raz za týždeň, po veľkom čistení sa oplatí hneď.', icon: 'drive', admin: true, acts: [{ op: 'trim' }] }] },
    { id: 'extra', title: 'Len ak chceš', icon: 'star', on: false, hint: 'Vec vkusu alebo niečo, čo sa nedá vrátiť. Nič z tohto neurobím, kým to nezaškrtneš.', items: extra },
  ].filter((g) => g.items.length);
}

function optConfirm(profile, groups) {
  const m = modal(`<h3>Optimalizácia · ${PROFILES[profile].name}</h3>
    <div class="mlist oplan">${groups.map((g, gi) => `<details ${g.id === 'extra' ? '' : ''}><summary><input type="checkbox" data-g="${gi}" ${g.on ? 'checked' : ''}><span class="ricon s-${g.on ? 'amber' : 'off'}">${ICON[g.icon]}</span><span class="on"><b>${g.title}</b><i data-sum="${gi}"></i></span><span class="chevr">${ICON.chev}</span></summary>
      ${g.hint ? `<p class="mp">${g.hint}</p>` : ''}${g.items.map((it, ii) => `<label class="mrow wrap"><input type="checkbox" data-gi="${gi}" data-ii="${ii}" ${g.on ? 'checked' : ''}><div><b>${esc(it.title)}</b><span>${esc(it.about || '')}</span></div><span class="num">${it.size ? bytes(it.size) : it.admin ? SHIELD : ''}</span></label>`).join('')}</details>`).join('')}</div>
    <label class="mnote"><input type="checkbox" id="opRestore" ${wantRestore() ? 'checked' : ''}>Pred zmenami vytvoriť bod obnovenia Windowsu</label>
    <p class="mnote" id="opAdmin">${SHIELD}Raz sa objaví okno UAC, potvrď ho.</p>
    <div class="mact"><button class="btn" data-close>Zrušiť</button><button class="btn primary" id="opRun">${ICON.bolt}Spustiť</button></div>`);
  m.classList.add('wide');
  const picked = () => $$('input[data-ii]:checked', m).map((c) => ({ ...groups[+c.dataset.gi].items[+c.dataset.ii], group: groups[+c.dataset.gi].id }));
  const sync = () => {
    groups.forEach((g, gi) => {
      const boxes = $$(`input[data-gi="${gi}"]`, m), n = boxes.filter((b) => b.checked);
      const all = $(`input[data-g="${gi}"]`, m);
      all.checked = n.length === boxes.length; all.indeterminate = n.length > 0 && n.length < boxes.length;
      const size = n.reduce((a, b) => a + (g.items[+b.dataset.ii].size || 0), 0);
      $(`[data-sum="${gi}"]`, m).textContent = `${n.length} z ${boxes.length}${size ? ` · ${bytes(size)}` : ''}`;
    });
    const p = picked();
    $('#opRun', m).disabled = !p.length;
    $('#opAdmin', m).hidden = !p.some((x) => x.admin) && !$('#opRestore', m).checked;
  };
  $$('input[data-g]', m).forEach((c) => { c.onclick = (e) => e.stopPropagation(); c.onchange = () => { $$(`input[data-gi="${c.dataset.g}"]`, m).forEach((x) => (x.checked = c.checked)); sync(); }; });
  $$('input[data-ii]', m).forEach((c) => (c.onchange = sync));
  $('#opRestore', m).onchange = sync;
  sync();
  $('#opRun', m).onclick = () => { const p = picked(), r = $('#opRestore', m).checked; closeModal(); optRun(profile, p, r); };
}

/** Free space on all fixed drives, processes, memory and startup items. */
async function optSnapshot() {
  const [d, s, a] = await Promise.all([invoke('storage_drives').catch(() => []), invoke('procs_snapshot').catch(() => null), invoke('autostart_list').catch(() => null)]);
  if (a) startupItems = a;
  return { free: d.filter((x) => !x.removable).reduce((x, y) => x + y.free, 0), ram: s?.ram_used || 0, procs: s ? s.groups.reduce((x, g) => x + g.procs.length, 0) : 0, auto: a ? a.filter((i) => i.enabled).length : 0 };
}

async function optRun(profile, picked, restore) {
  op.busy = true;
  const run = `opt-${Date.now()}`;
  const before = await optSnapshot();
  const steps = picked.map((p) => ({ label: p.title, icon: p.icon, admin: p.admin, acts: p.acts, group: p.group, key: p.key, restart: p.restart, size: p.size }));
  const res = await runSteps($('#optBox'), steps, { title: 'Optimalizujem', restore, run });
  const after = await optSnapshot();
  const keys = [...new Set([...(op.saved?.keys || []), ...res.filter((r) => r.ok && r.key).map((r) => r.key)])];
  const undoable = res.some((r) => r.ok && r.acts.some((a) => a.op === 'startup'));
  op.saved = { profile, at: nowSec(), run: undoable ? run : op.saved?.run || null, keys, build: op.facts?.build };
  storeSet('opt', op.saved);
  op.busy = false;
  op.result = { res, before, after, run: undoable ? run : null };
  tweakStates = null; wn.apps = null; helperDirty = true;
  if (res.some((r) => r.ok && r.restart === 'explorer')) wn.needExplorer = true;
  idleStatus();
  renderOptResult();
}

function renderOptResult() {
  const { res, before, after, run } = op.result;
  $('#main').scrollTop = 0;
  const ok = res.filter((r) => r.ok), bad = res.filter((r) => !r.ok);
  const freed = ok.reduce((a, r) => a + (r.freed || 0), 0);
  const reboot = ok.some((r) => r.restart === 'reboot' || r.restart === 'logoff') || ok.some((r) => r.group === 'startup');
  const cell = (label, icon, a, b, fmt, better) => { const d = b - a; const cls = !d ? 'same' : (better === 'up' ? d > 0 : d < 0) ? 'good' : 'worse'; return `<div class="mtile ${cls}"><span class="k">${ICON[icon]}${label}</span><span class="v num">${fmt(b)}</span><span class="d">${d ? `<i>${d < 0 ? '↓' : '↑'}</i>${fmt(Math.abs(d))}` : 'bez zmeny'}<em>pred ${fmt(a)}</em></span></div>`; };
  $('#optBox').innerHTML = `<div class="card sdone land">
    <div class="sdone-top">${ring(1, bad.length && !ok.length ? 'bad' : 'ok')}<div><b>${ok.length ? `Hotovo${freed ? `, uvoľnil som ${bytes(freed)}` : ''}` : 'Nepodarilo sa to'}</b>
      <span>${ok.length} ${plural(ok.length, 'krok', 'kroky', 'krokov')} hotových${bad.length ? `, ${bad.length} preskočených` : ''}.${reboot ? ' Naplno sa to prejaví po reštarte.' : ''}</span></div></div>
    <div class="mtiles" style="margin-top:16px">${cell('Voľné miesto', 'drive', before.free, after.free, bytes, 'up')}${cell('Spúšťa sa s Windowsom', 'power', before.auto, after.auto, sk, 'down')}${cell('Obsadená pamäť', 'ram', before.ram, after.ram, bytes, 'down')}${cell('Bežiace procesy', 'layers', before.procs, after.procs, sk, 'down')}</div>
    <p class="why">Pamäť a procesy sa zmenia hlavne po reštarte, lebo vypnuté appky teraz ešte bežia.</p>
    <details class="odetail" ${bad.length ? 'open' : ''}><summary>Čo sa urobilo</summary>${stepList(res)}</details>
    <div class="mact">${run ? '<button class="btn ghost" id="orUndo" style="margin-right:auto">Vrátiť celú optimalizáciu</button>' : ''}${wn.needExplorer ? '<button class="btn" id="orExp">Reštartovať Prieskumník</button>' : ''}<button class="btn primary" id="orOk">Hotovo</button></div></div>`;
  $('#orOk').onclick = () => { op.result = null; renderOpt(); runHelper(); };
  if ($('#orUndo')) $('#orUndo').onclick = () => undoRun(run, () => { op.result = null; op.saved = { ...op.saved, run: null, keys: [] }; storeSet('opt', op.saved); renderOpt(); runHelper(); });
  if ($('#orExp')) $('#orExp').onclick = async () => { await invoke('actions_apply', { actions: [{ op: 'restart_explorer' }] }).catch(() => {}); wn.needExplorer = false; $('#orExp').remove(); toast('Prieskumník reštartovaný'); };
}

/* ---------------------------------------------------------- shared: a list of steps with progress */
const stepList = (res) => `<div class="srun-list done">${res.map((x) => `<div class="sri ${x.ok ? 'ok' : 'bad'}"><span class="ck">${x.ok ? ICON.check : ICON.x}</span>${ICON[x.icon] || ICON.gear}<span>${esc(x.label)}${x.freed ? ` <small>${bytes(x.freed)}</small>` : ''}${x.note ? `<small class="snote">${esc(x.note)}</small>` : ''}${x.error ? `<em>${esc(x.error.replace(NO_BIN, '').trim())}</em>` : ''}</span></div>`).join('')}</div>`;

/** Runs steps ({label, icon, admin, acts}) as one batch and shows how far it is. */
async function runSteps(body, steps, { title, restore = false, run = null, note = '' }) {
  const C = 2 * Math.PI * 21;
  $('#main').scrollTop = 0;
  // Steps with the same label are one line on screen (a cache in several folders).
  body.innerHTML = `<div class="card srun land"><div class="srun-top"><div class="srun-art"><svg viewBox="0 0 52 52"><circle class="rt" cx="26" cy="26" r="21"/><circle class="rv" cx="26" cy="26" r="21" stroke-dasharray="${C}" stroke-dashoffset="${C}"/></svg><span class="num rp">0 %</span></div>
      <div><b class="rnow">Pripravujem…</b><span>${steps.length} ${plural(steps.length, 'krok', 'kroky', 'krokov')}${steps.some((s) => s.admin) || restore ? ' · ak sa objaví okno UAC, potvrď ho' : ''}${note ? ` · ${esc(note)}` : ''}</span></div></div>
    <div class="srun-list">${steps.map((s, i) => `<div class="sri" data-i="${i}"><span class="ck"></span>${ICON[s.icon] || ICON.gear}<span>${esc(s.label)}</span></div>`).join('')}</div></div>`;
  const flat = steps.flatMap((s, i) => s.acts.map((a) => ({ a, i })));
  let polling = true;
  const passed = new Set();
  let last = null;
  (async () => {
    while (polling) {
      const p = await invoke('actions_progress').catch(() => null);
      if (p?.total && polling) {
        const f = Math.min(1, p.done / p.total);
        const rv = $('.rv', body); if (!rv) break;
        rv.style.strokeDashoffset = C * (1 - f);
        $('.rp', body).textContent = `${Math.round(f * 100)} %`;
        if (p.current) {
          $('.rnow', body).textContent = p.current === 'Bod obnovenia systému' ? 'Vytváram bod obnovenia…' : p.current;
          const i = steps.findIndex((s) => s.label === p.current || s.acts.some((a) => a.name === p.current || a.label === p.current));
          if (last != null && last !== i) passed.add(last);
          last = i;
          $$('.sri', body).forEach((r) => { const k = +r.dataset.i; r.classList.toggle('cur', k === i); r.classList.toggle('past', passed.has(k) && k !== i); });
        }
        setStatus(title, p.current || 'Pracujem…', 'amber', f);
      }
      await new Promise((r) => setTimeout(r, 400));
    }
  })();
  const out = await invoke('actions_apply', { actions: flat.map((x) => x.a), restore, run }).catch((e) => flat.map(() => ({ ok: false, error: String(e) })));
  polling = false;
  idleStatus();
  return steps.map((s, i) => {
    const mine = out.filter((_, k) => flat[k].i === i);
    const good = mine.filter((r) => r.ok);
    // One locked folder out of five is still a success.
    return { ...s, ok: good.length > 0, freed: good.reduce((a, r) => a + (r.freed || 0), 0), note: good.map((r) => r.note).find(Boolean) || null, error: good.length ? null : mine.map((r) => r.error).find(Boolean) || 'Nepodarilo sa.' };
  });
}

/** Takes back everything one optimization changed. */
function undoRun(run, done) {
  const m = modal(`<h3>Vrátiť celú optimalizáciu?</h3><p class="mp">Nastavenia a spúšťanie sa vrátia presne tak, ako boli predtým. Čo si odvtedy zmenil sám, nechám. Vyčistená cache sa vrátiť nedá, appky si ju vytvoria znova.</p>
    <div class="mact"><button class="btn" data-close>Zrušiť</button><button class="btn primary" id="urGo">Vrátiť</button></div>`);
  $('#urGo', m).onclick = async () => {
    closeModal();
    const r = await invoke('changes_undo_run', { run }).catch((e) => ({ ok: 0, failed: 1, error: String(e) }));
    if (r.ok) toast(`Vrátené: ${r.ok}`);
    if (r.failed) toast(r.error || 'Niečo sa nepodarilo vrátiť.', 'err');
    startupItems = null; tweakStates = null; helperDirty = true;
    if (!r.failed) done?.();
  };
}

/** In the history: one line per optimization, with "take it all back". */
function runCards(all, latest) {
  const runs = new Map();
  all.forEach((c) => { if (c.run) { const r = runs.get(c.run) || { at: c.at, n: 0, open: 0 }; r.n++; if (c.toggle && !c.undone && latest.get(c.id) === c.i) r.open++; runs.set(c.run, r); } });
  const l = [...runs].filter(([, r]) => r.open).slice(-3).reverse();
  return l.map(([id, r]) => `<div class="card recbar"><div>${ICON.sparkle}<div><b>Optimalizácia ${fmtDate(r.at)}</b><span>${r.n} ${plural(r.n, 'zmena', 'zmeny', 'zmien')}, vrátiť sa dá ${r.open}.</span></div></div><button class="btn" data-run="${esc(id)}">Vrátiť celú</button></div>`).join('');
}
