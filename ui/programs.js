'use strict';
/* ========================================================== PROGRAMS
   Everything installed, when it was last opened, uninstalling several at
   once with their own uninstallers, and then cleaning what they left. */
const pg = { list: null, sel: new Set(), q: '', filter: 'all', sort: 'size', quiet: true, busy: false, left: null, sizing: false };
const DAY = 86400;
const unusedDays = (p) => (p.last_used ? Math.floor((Date.now() / 1000 - p.last_used) / DAY) : null);
const PGF = [
  ['all', 'Všetko', (p) => !['runtime', 'driver'].includes(p.role)],
  ['unused', 'Dlho nepoužité', (p) => ['app', 'game'].includes(p.role) && unusedDays(p) != null && unusedDays(p) >= 90],
  ['big', 'Nad 1 GB', (p) => p.size >= 2 ** 30],
  ['game', 'Hry', (p) => p.role === 'game'],
  ['broken', 'Pokazené záznamy', (p) => p.broken],
  ['parts', 'Súčasti a ovládače', (p) => ['runtime', 'driver'].includes(p.role)],
];
const PGS = { size: (a, b) => b.size - a.size, used: (a, b) => (a.last_used || 0) - (b.last_used || 0) || b.size - a.size, name: (a, b) => a.name.localeCompare(b.name, LOCALE) };

async function loadPrograms(force = false) {
  if (pg.busy) return;
  if (!pg.list || force) {
    if (!pg.list) $('#progBody').innerHTML = scanCard('Hľadám nainštalované programy', 'Čítam zoznam Windowsu, hry a kedy si čo naposledy otvoril.');
    pg.list = await invoke('programs_list').catch((e) => { toast(String(e), 'err'); return []; });
    pg.sel = new Set([...pg.sel].filter((id) => pg.list.some((p) => p.id === id)));
    // Windows doesn't know the size of some; measure their folders meanwhile.
    const need = pg.list.filter((p) => !p.size && p.dir).map((p) => [p.id, p.dir]);
    if (need.length) {
      pg.sizing = true;
      invoke('programs_sizes', { list: need }).then((s) => { pg.list.forEach((p) => { if (s[p.id]) p.size = s[p.id]; }); }).catch(() => {}).finally(() => { pg.sizing = false; if (current === 'programs' && !pg.busy && !pg.left) renderPrograms(); });
    }
  }
  renderPrograms();
}

function lastUsed(p) {
  const d = unusedDays(p);
  if (d == null) return '<span class="dim" data-tip="Windows si nepamätá, že by si ho otvoril z plochy alebo Štartu. Neznamená to, že ho nepoužívaš.">nevedno</span>';
  if (d < 1) return 'dnes';
  return `${d >= 180 ? '<span class="badge lv-amber">' : ''}${age(d)}${d >= 180 ? '</span>' : ''}`;
}

function progRow(p) {
  const warn = p.role === 'runtime' ? '<span class="badge needed" data-tip="Používajú ju iné programy a hry. Ak ju odinštaluješ, môžu prestať fungovať.">Potrebujú ju iné appky</span>' : p.role === 'driver' ? '<span class="badge needed">Ovládač</span>' : '';
  return `<div class="arow pgrow" data-id="${esc(p.id)}"><input type="checkbox" ${pg.sel.has(p.id) ? 'checked' : ''}>
    <span class="ricon">${ICON[p.role === 'game' ? 'game' : p.role === 'driver' ? 'gpu' : p.role === 'runtime' ? 'gear' : 'app']}</span>
    <div style="min-width:0"><div class="t">${esc(p.name)}${warn}${p.broken ? '<span class="badge lv-amber" data-tip="Jeho odinštalátor už neexistuje. Odstránim aspoň záznam a zvyšky.">Pokazený záznam</span>' : ''}</div>
      <div class="a">${[p.publisher, p.version].filter(Boolean).map(esc).join(' · ')}</div></div>
    <span class="pgu">${lastUsed(p)}</span><span class="num pgs">${p.size ? bytes(p.size) : pg.sizing && p.dir ? '…' : '–'}</span>
    <button class="btn small un">Odinštalovať</button></div>`;
}

function renderPrograms() {
  const l = pg.list || [];
  const unused = l.filter(PGF[1][2]);
  $('#progCount').textContent = unused.length || '';
  const f = (PGF.find((x) => x[0] === pg.filter) || PGF[0])[2];
  const shown = l.filter((p) => (pg.q ? `${p.name} ${p.publisher}`.toLowerCase().includes(pg.q) : f(p))).sort(PGS[pg.sort]);
  const y = $('#main').scrollTop;
  $('#progBody').innerHTML = `
    <div class="stats"><div class="card stat"><div class="k">Nainštalované</div><div class="v num">${sk(l.length)}</div></div>
      <div class="card stat"><div class="k">Zaberajú</div><div class="v num">${bytes(l.reduce((a, p) => a + p.size, 0))}</div></div>
      <div class="card stat click" data-f="unused"><div class="k">Dlho nepoužité</div><div class="v num">${sk(unused.length)}<small>${bytes(unused.reduce((a, p) => a + p.size, 0))}</small></div></div>
      <div class="card stat click" id="oldLeft"><div class="k">Zvyšky po dávno odinštalovaných</div><div class="v" style="font-size:15px;padding:5px 0">Hľadať${ICON.arrow}</div></div></div>
    <div class="chips">${PGF.map(([k, label, fn]) => { const n = l.filter(fn).length; return k !== 'all' && !n ? '' : `<button class="chip ${pg.filter === k && !pg.q ? 'on' : ''}" data-f="${k}">${label}<span class="n">${n}</span></button>`; }).join('')}
      <div class="seg" id="progSort" style="margin-left:auto"><div class="knob"></div>${[['size', 'Veľkosť'], ['used', 'Použitie'], ['name', 'Názov']].map(([k, t]) => `<button data-k="${k}" class="${pg.sort === k ? 'on' : ''}">${t}</button>`).join('')}</div></div>
    <div class="card list">${shown.map(progRow).join('') || `<div class="empty">${ICON.check}${pg.filter === 'unused' ? 'Nič, čo by si dlho nepoužil.' : 'Nič také tu nie je.'}</div>`}</div>
    <div class="note">Posledné použitie je odhad: Windows si pamätá len to, čo otvoríš z plochy, Štartu alebo cez Steam. Appky zo Storu nájdeš vo Windows → Predinštalované appky.</div>
    <div class="setupbar selbar ${pg.sel.size ? 'lit' : ''}" ${pg.sel.size ? '' : 'hidden'}><div class="sbsum"><span>${ICON.check}<b class="num">${pg.sel.size}</b> ${plural(pg.sel.size, 'program', 'programy', 'programov')}</span><span><b class="num">${bytes(l.filter((p) => pg.sel.has(p.id)).reduce((a, p) => a + p.size, 0))}</b></span><button class="btn small ghost" id="pgNone">Zrušiť výber</button></div><button class="btn danger" id="pgGo">${ICON.trash}Odinštalovať vybrané</button></div>`;
  $('#main').scrollTop = y;
  const body = $('#progBody');
  $$('[data-f]', body).forEach((b) => (b.onclick = () => { pg.filter = b.dataset.f; pg.q = ''; $('#progSearch').value = ''; renderPrograms(); }));
  seg($('#progSort'), (k) => { pg.sort = k; renderPrograms(); });
  $$('.pgrow', body).forEach((r) => {
    const id = r.dataset.id, cb = $('input', r);
    cb.onchange = () => { cb.checked ? pg.sel.add(id) : pg.sel.delete(id); renderPrograms(); };
    $('.un', r).onclick = () => confirmUninstall([l.find((p) => p.id === id)]);
  });
  $('#oldLeft').onclick = findOld;
  if ($('#pgNone')) $('#pgNone').onclick = () => { pg.sel.clear(); renderPrograms(); };
  if ($('#pgGo')) $('#pgGo').onclick = () => confirmUninstall(l.filter((p) => pg.sel.has(p.id)));
  bindTips(body);
}

function confirmUninstall(list) {
  const parts = list.filter((p) => ['runtime', 'driver'].includes(p.role));
  const manual = list.filter((p) => !p.quiet && !p.broken && p.kind !== 'steam'), steam = list.filter((p) => p.kind === 'steam');
  const m = modal(`<h3>Odinštalovať ${list.length > 1 ? `${list.length} ${plural(list.length, 'program', 'programy', 'programov')}` : esc(list[0].name)}?</h3>
    <div class="mlist">${list.map((p) => `<div class="mrow"><span></span><div><b>${esc(p.name)}</b><span>${p.broken ? 'Odinštalátor chýba, odstránim záznam a zvyšky' : p.kind === 'steam' ? 'Odinštalovanie potvrdíš v Steame' : p.quiet ? 'Odinštaluje sa sám' : 'Otvorí svoje okno, preklikaj ho'}</span></div><span class="num">${p.size ? bytes(p.size) : ''}</span></div>`).join('')}</div>
    ${parts.length ? `<p class="mnote">${ICON.warn}${esc(parts.map((p) => p.name).join(', '))}: iné programy alebo hardvér to môžu potrebovať. Ak si nie si istý, nechaj to.</p>` : ''}
    <p class="mp">Použijem odinštalátor od výrobcu. Potom pohľadám zvyšky a ukážem ti ich, skôr než niečo zmažem.${manual.length && list.length > 1 ? ' Programy s vlastným oknom prídu na rad postupne.' : ''}${steam.length ? ' Hry zo Steamu nechaj odinštalovať skôr, než dáš hľadať zvyšky.' : ''}</p>
    ${list.some((p) => p.quiet) ? `<label class="mnote"><input type="checkbox" id="pqQuiet" ${pg.quiet ? 'checked' : ''}>Bez otázok, kde to ide (bez okien odinštalátora)</label>` : ''}
    <div class="mact"><button class="btn" data-close>Zrušiť</button><button class="btn danger" id="pqGo">Odinštalovať</button></div>`);
  $('#pqGo', m).onclick = () => { pg.quiet = $('#pqQuiet', m)?.checked ?? pg.quiet; closeModal(); uninstallPrograms(list); };
}

async function uninstallPrograms(list) {
  pg.busy = true;
  const body = $('#progBody');
  const real = list.filter((p) => !p.broken);
  let res = [];
  if (real.length) {
    res = await runSteps(body, real.map((p) => ({ label: p.name, icon: p.role === 'game' ? 'game' : 'app', admin: p.id.startsWith('HKLM') && p.kind !== 'steam', acts: [{ op: 'program', id: p.id, name: p.name, quiet: pg.quiet && p.quiet }], id: p.id })), { title: 'Odinštalovávam', restore: wantRestore(), note: 'okná odinštalátorov môžu byť za týmto oknom' });
  }
  const gone = list.filter((p) => p.broken || res.find((r) => r.id === p.id)?.ok);
  gone.forEach((p) => pg.sel.delete(p.id));
  helperDirty = true; startupItems = null;
  if (!gone.length) { pg.busy = false; showLeftovers({ res, items: [], title: 'Nič sa neodinštalovalo' }); return; }
  body.innerHTML = scanCard('Hľadám zvyšky', 'Priečinky, registre, služby, naplánované úlohy, odkazy a pravidlá firewallu.');
  const items = await invoke('leftovers_find', { programs: gone }).catch((e) => { toast(String(e), 'err'); return []; });
  pg.busy = false;
  showLeftovers({ res, items, title: gone.length === 1 ? `${gone[0].name} je preč` : `Odinštalované: ${gone.length}` });
}

async function findOld() {
  pg.busy = true;
  $('#progBody').innerHTML = scanCard('Hľadám zvyšky po starých programoch', 'Porovnávam priečinky, spúšťanie, odkazy a firewall s tým, čo máš naozaj nainštalované.');
  const items = await invoke('leftovers_old').catch((e) => { toast(String(e), 'err'); return []; });
  pg.busy = false;
  showLeftovers({ res: [], items, title: items.length ? 'Zvyšky po dávno odinštalovaných programoch' : 'Žiadne zvyšky som nenašiel', old: true });
}

const LKIND = { folder: ['Priečinky', 'dir'], shortcut: ['Odkazy', 'reveal'], reg: ['Registre', 'gear'], value: ['Spúšťanie a firewall', 'shield'], service: ['Služby', 'gear'], task: ['Naplánované úlohy', 'clock'], entry: ['Záznamy v zozname programov', 'app'] };
const SURE = { sure: '<span class="badge needed">Isté</span>', likely: '<span class="badge lv-amber">Pravdepodobné</span>', maybe: '<span class="badge maybe">Možno potrebuješ</span>' };

function showLeftovers(L) {
  pg.left = L;
  const body = $('#progBody'), bad = L.res.filter((r) => !r.ok);
  const kinds = Object.keys(LKIND).filter((k) => L.items.some((i) => i.kind === k));
  // Data of the apps may hold projects or saves, so it takes a click of its own.
  const data = L.items.filter((i) => i.data);
  body.innerHTML = `<div class="card sdone land"><div class="sdone-top">${ring(1, L.res.length && bad.length === L.res.length ? 'bad' : 'ok')}<div><b>${esc(L.title)}</b>
      <span>${L.items.length ? `Našiel som ${L.items.length} ${plural(L.items.length, 'zvyšok', 'zvyšky', 'zvyškov')} (${bytes(L.items.reduce((a, i) => a + i.size, 0))}). Predvybrané sú len tie, ktorými som si istý.` : L.old ? 'Všetko, čo som našiel, patrí niečomu, čo ešte máš.' : L.res.some((r) => r.ok) ? 'Nezostalo po ňom nič.' : ''}</span></div></div>
    ${bad.length ? `<div class="srun-list done">${bad.map((r) => `<div class="sri bad"><span class="ck">${ICON.x}</span>${ICON.app}<span>${esc(r.label)}<em>${esc(r.error)}</em></span></div>`).join('')}</div>` : ''}</div>
    ${kinds.map((k) => `<h3 class="cat">${ICON[LKIND[k][1]]}${LKIND[k][0]}</h3><div class="card list">${L.items.map((i, n) => (i.kind === k ? `<label class="arow lfrow"><input type="checkbox" data-n="${n}" ${i.sure === 'sure' ? 'checked' : ''}><div style="min-width:0"><div class="t">${esc(i.title)}${SURE[i.sure]}${i.program && L.res.length > 1 ? `<span class="badge">${esc(i.program)}</span>` : ''}</div><div class="a">${esc(i.why)}</div><div class="c">${esc(i.value ? `${i.path} → ${i.value}` : i.path)}</div></div><span class="num">${i.size ? bytes(i.size) : ''}</span>${i.kind === 'folder' ? `<button class="btn icon ghost rv" title="Ukázať v Prieskumníkovi">${ICON.reveal}</button>` : '<span></span>'}</label>` : '')).join('')}</div>`).join('')}
    <div class="setupbar lit"><div class="sbsum" id="lfSum"></div><div class="selacts">${data.length ? '<button class="btn small ghost" id="lfData"></button>' : ''}<button class="btn" id="lfBack">${L.items.length ? 'Nechať tak' : 'Späť na programy'}</button>${L.items.length ? `<button class="btn danger" id="lfGo">${ICON.broom}Odstrániť vybrané</button>` : ''}</div></div>`;
  $('#main').scrollTop = 0;
  const back = () => { pg.left = null; pg.list = null; loadPrograms(); };
  $('#lfBack').onclick = back;
  $$('.rv', body).forEach((b) => (b.onclick = (e) => { e.preventDefault(); invoke('reveal_path', { path: L.items[+$('input', b.closest('.lfrow')).dataset.n].path }).catch((x) => toast(String(x), 'err')); }));
  if (!L.items.length) return;
  const picked = () => $$('input[data-n]:checked', body).map((c) => L.items[+c.dataset.n]);
  const sum = () => { const p = picked(); $('#lfSum').innerHTML = `<span>${ICON.check}<b class="num">${p.length}</b> z ${L.items.length}</span><span><b class="num">${bytes(p.reduce((a, i) => a + i.size, 0))}</b></span><span class="dim">Priečinky idú do Koša, registre a služby sa najprv zálohujú.</span>`; $('#lfGo').disabled = !p.length;
    if (data.length) $('#lfData').textContent = data.every((i) => p.includes(i)) ? 'Bez dát appiek' : 'Vybrať aj dáta appiek'; };
  $$('input[data-n]', body).forEach((c) => (c.onchange = sum));
  sum();
  if (data.length) $('#lfData').onclick = () => {
    const on = !data.every((i) => picked().includes(i));
    $$('input[data-n]', body).forEach((c) => { if (L.items[+c.dataset.n].data) c.checked = on; });
    sum();
  };
  $('#lfGo').onclick = () => removeLeftovers(picked(), back);
}

async function removeLeftovers(items, back) {
  pg.busy = true;
  const body = $('#progBody');
  const steps = items.map((i) => ({ label: i.title, icon: LKIND[i.kind][1], admin: !/^(HKCU|C:\\Users)/i.test(i.path), acts: [{ op: 'leftover', item: i }], item: i }));
  const res = await runSteps(body, steps, { title: 'Odstraňujem zvyšky', restore: wantRestore() });
  pg.busy = false;
  const noBin = res.filter((r) => !r.ok && (r.error || '').startsWith(NO_BIN)).map((r) => r.item);
  const ok = res.filter((r) => r.ok), bad = res.filter((r) => !r.ok);
  body.innerHTML = `<div class="card sdone land"><div class="sdone-top">${ring(1, ok.length ? 'ok' : 'bad')}<div><b>${ok.length ? `Zvyšky sú preč, ${bytes(ok.reduce((a, r) => a + (r.freed || 0), 0))}` : 'Nepodarilo sa ich odstrániť'}</b><span>${ok.length} odstránených${bad.length ? `, ${bad.length} ostalo` : ''}. Priečinky sú v Koši, zálohy ostatného otvoríš v Histórii.</span></div></div>${stepList(res)}
    <div class="mact">${noBin.length ? `<button class="btn danger" id="lfNuke">Zmazať natrvalo, čo sa nezmestilo do Koša (${noBin.length})</button>` : ''}<button class="btn primary" id="lfDone">Späť na programy</button></div></div>`;
  $('#lfDone').onclick = back;
  if ($('#lfNuke')) $('#lfNuke').onclick = () => {
    const m = modal(`<h3>Zmazať natrvalo?</h3>${nameList(noBin.map((i) => ({ path: i.path, name: i.title, size: i.size })))}<p class="mnote">${ICON.warn}Toto už nepôjde obnoviť.</p><div class="mact"><button class="btn" data-close>Zrušiť</button><button class="btn danger" id="nkGo">Zmazať natrvalo</button></div>`);
    $('#nkGo', m).onclick = () => { closeModal(); removeLeftovers(noBin.map((i) => ({ ...i, permanent: true })), back); };
  };
}

$('#progRefresh').onclick = () => { pg.left = null; pg.list = null; loadPrograms(true); };
$('#progSearch').addEventListener('input', debounce((e) => { pg.q = e.target.value.trim().toLowerCase(); if (!pg.busy && !pg.left) renderPrograms(); }, 120));
views.programs = { enter() { if (!pg.busy && !pg.left) loadPrograms(); } };
