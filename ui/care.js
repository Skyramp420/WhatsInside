'use strict';
/* ========================================================== CARE
   App updates, security at a glance, Windows' own repair tools, browser
   extensions, battery and processor temperature. */
const ca = { updates: null, updErr: null, sec: null, ext: null, bat: null, temp: undefined, sel: new Set(), busy: null, results: {}, showExt: false, timer: null };
const REPAIRS = [
  ['sfc', 'Opraviť súbory Windowsu (SFC)', 'Porovná systémové súbory s originálmi a poškodené vymení. Asi 5 až 15 minút.', 'shield'],
  ['dism', 'Opraviť obraz Windowsu (DISM)', 'Keď SFC niečo opraviť nevie. Zdravé súbory stiahne z Windows Update, 10 až 30 minút.', 'win'],
  ['components', 'Vyčistiť staré súčasti Windowsu', 'Odstráni nahradené verzie súčastí po aktualizáciách. Nainštalované aktualizácie sa potom nedajú odinštalovať.', 'broom'],
  ['dns', 'Vyčistiť DNS', 'Pomôže, keď sa niektorá stránka nenačíta, hoci iné idú. Hotové hneď.', 'globe'],
  ['network', 'Obnoviť sieť', 'Vráti sieťové nastavenia Windowsu na začiatok. Zmaže aj ručne nastavenú IP adresu, potom treba reštart.', 'restart'],
];

async function loadCare(force = false) {
  if (force) Object.assign(ca, { updates: null, updErr: null, sec: null, ext: null, bat: null });
  renderCare();
  const get = (k, cmd) => (ca[k] ? null : invoke(cmd).then((x) => { ca[k] = x; }).catch((e) => { ca[k] = []; if (k === 'updates') ca.updErr = String(e); }).then(() => { if (current === 'care') renderCare(); }));
  get('sec', 'security_state'); get('ext', 'extensions_list'); get('bat', 'batteries'); get('updates', 'updates_list');
  pollTemp();
}
async function pollTemp() {
  clearTimeout(ca.timer);
  ca.temp = await invoke('cpu_temp').catch(() => null);
  const el = $('#cpuTemp');
  if (el) el.innerHTML = tempHtml();
  if (current === 'care' && !document.hidden && ca.temp) ca.timer = setTimeout(pollTemp, 2000);
}
function tempHtml() {
  const t = ca.temp;
  if (t === undefined) return '<span class="dim">Zisťujem…</span>';
  if (!t) return '<div class="a">Windows teplotu procesora appkám nedáva a vlastný ovládač do jadra by bol bezpečnostné riziko. Ak máš spustený MSI Afterburner alebo Core Temp, prečítam ju od nich.</div>';
  const hot = t.celsius >= 95 ? 'rec' : t.celsius >= 85 ? 'amber' : 'mint';
  return `<div class="tempv"><b class="num">${sk(t.celsius, 0)} °C</b><span class="badge lv-${hot}">${hot === 'rec' ? 'Veľmi horúci' : hot === 'amber' ? 'Horúci' : 'V norme'}</span><span class="dim">z ${esc(t.source)}</span></div>`;
}

/** Security items: [ok | bad | info, title, text, page to open]. */
function secRows(s) {
  const r = [];
  const add = (st, title, text, open) => r.push({ st, title, text, open });
  const other = (s.antivirus || []).filter((a) => !/defender/i.test(a));
  if (s.realtime === true) add('ok', 'Antivírus je zapnutý', `Microsoft Defender${s.definitions_age != null ? `, databáza ${s.definitions_age ? `stará ${s.definitions_age} ${plural(s.definitions_age, 'deň', 'dni', 'dní')}` : 'z dneška'}` : ''}.`);
  else if (other.length) add('ok', 'Antivírus je zapnutý', `${other.join(', ')}.`);
  else if (s.realtime === false) add('bad', 'Ochrana v reálnom čase je vypnutá', 'Žiadny antivírus práve nestráži, čo spúšťaš.', 'security');
  if (s.definitions_age > 7 && s.realtime) add('bad', 'Databáza vírusov je stará', `Naposledy sa aktualizovala pred ${s.definitions_age} dňami. Spusti Windows Update.`, 'update');
  if (s.tamper === false && s.realtime) add('bad', 'Ochrana pred falšovaním je vypnutá', 'Škodlivý program by mohol Defender vypnúť.', 'security');
  if (s.firewall != null) add(s.firewall ? 'ok' : 'bad', s.firewall ? 'Firewall je zapnutý' : 'Firewall je vypnutý', s.firewall ? 'Pre všetky typy sietí.' : 'Aspoň pri jednom type siete nie je zapnutý.', s.firewall ? null : 'firewall');
  if (s.uac === false) add('bad', 'Okná UAC sú úplne vypnuté', 'Každý program má hneď práva správcu. Zapni ich: Štart → „Zmeniť nastavenia kontroly používateľských kont“.');
  if (s.smartscreen === false) add('bad', 'SmartScreen je vypnutý', 'Windows ťa neupozorní na neznáme stiahnuté programy.', 'security');
  if (s.update_age != null) add(s.update_age > 45 ? 'bad' : 'ok', s.update_age > 45 ? 'Windows sa dlho neaktualizoval' : 'Windows je aktualizovaný', `Posledná aktualizácia ${s.update_age ? `pred ${s.update_age} ${plural(s.update_age, 'dňom', 'dňami', 'dňami')}` : 'dnes'}.`, s.update_age > 45 ? 'update' : null);
  if (s.secure_boot != null) add(s.secure_boot ? 'ok' : 'info', s.secure_boot ? 'Secure Boot je zapnutý' : 'Secure Boot je vypnutý', s.secure_boot ? 'Pred štartom Windowsu sa nespustí nič neoverené.' : 'Niektoré hry (Valorant, Battlefield) ho vyžadujú. Zapína sa v BIOSe.');
  if (s.bitlocker != null) add(s.bitlocker === 1 ? 'ok' : 'info', s.bitlocker === 1 ? 'Disk je šifrovaný' : 'Disk nie je šifrovaný', s.bitlocker === 1 ? 'Obnovovací kľúč si ulož mimo tohto PC, bez neho sa po zmene BIOSu k dátam nemusíš dostať.' : 'Pri stolnom PC to väčšinou nevadí. Pri notebooku sa po krádeži dá k súborom dostať.', s.bitlocker === 1 ? null : 'encryption');
  const o = { bad: 0, info: 1, ok: 2 };
  return r.sort((a, b) => o[a.st] - o[b.st]);
}

const extRisk = (e) => e.enabled && (e.sideloaded || e.forced || (e.all_sites && e.powers.length > 1));

function renderCare() {
  const box = $('#careBody');
  const sec = ca.sec && !Array.isArray(ca.sec) ? secRows(ca.sec) : ca.sec ? [] : null;
  const up = ca.updates, ext = ca.ext;
  const badSec = (sec || []).filter((x) => x.st === 'bad').length;
  $('#careCount').textContent = badSec + (up?.length || 0) || '';
  const load = (t) => `<div class="empty small">${ICON.clock.replace('<svg', '<svg style="width:16px;height:16px;display:inline;vertical-align:-3px;margin:0 6px 0 0"')}${t}</div>`;
  const risky = (ext || []).filter(extRisk), calm = (ext || []).filter((e) => !extRisk(e));
  const extRow = (e) => `<div class="arow srow withicon ${e.enabled ? '' : 'isoff'}"><span class="ricon">${ICON.app}</span><div style="min-width:0"><div class="t">${esc(e.name)}<span class="badge">${e.browser}</span>${e.sideloaded ? '<span class="badge lv-rec">Nie je z obchodu</span>' : ''}${e.forced ? '<span class="badge lv-amber">Nainštaloval ho iný program</span>' : ''}${e.enabled ? '' : '<span class="badge off">Vypnuté</span>'}</div>
      <div class="a">${[e.all_sites ? 'Vidí a môže meniť každú stránku, ktorú otvoríš' : '', ...e.powers].filter(Boolean).map(esc).join(' · ') || 'Bez zvláštnych práv.'}</div><div class="c">${esc(e.profile)} · ${esc(e.version)} · ${esc(e.id)}</div></div><span></span></div>`;
  box.innerHTML = `
    <div class="h2row"><h2 style="margin-top:0">Aktualizácie appiek${up?.length ? `<span class="hcount">${up.length}</span>` : ''}</h2>${up?.length ? `<button class="btn primary small" id="upGo">Aktualizovať vybrané (${up.filter((u) => ca.sel.has(u.id)).length})</button>` : ''}</div>
    <div id="upBox">${!up ? `<div class="card">${load('Pýtam sa winget, čo má novšiu verziu…')}</div>` : ca.updErr ? `<div class="card empty small">${esc(ca.updErr)}</div>` : !up.length ? `<div class="card oklist"><div>${ICON.check}<span>Všetky appky, ktoré winget pozná, sú aktuálne.</span></div></div>`
      : `<div class="card list">${up.map((u) => `<label class="arow prow2"><input type="checkbox" data-u="${esc(u.id)}" ${ca.sel.has(u.id) ? 'checked' : ''}><div style="min-width:0"><div class="t">${esc(u.name)}</div><div class="c">${esc(u.id)}</div></div><span class="num">${esc(u.current)} → <b>${esc(u.available)}</b></span></label>`).join('')}<div class="pact"><button class="btn small ghost" id="upAll">${up.every((u) => ca.sel.has(u.id)) ? 'Zrušiť výber' : 'Vybrať všetko'}</button></div></div>`}</div>

    <h2>Bezpečnosť</h2>
    ${!sec ? `<div class="card">${load('Zisťujem stav antivírusu, firewallu a aktualizácií…')}</div>` : !sec.length ? '<div class="card empty small">Windows mi stav zabezpečenia nepovedal.</div>'
      : `<div class="card list">${sec.map((x) => `<div class="arow withicon"><span class="ricon s-${{ ok: 'mint', bad: 'rec', info: 'off' }[x.st]}">${{ ok: ICON.check, bad: ICON.warn, info: ICON.shield }[x.st]}</span><div><div class="t">${esc(x.title)}</div><div class="a">${esc(x.text)}</div></div>${x.open ? `<button class="btn small" data-open="${x.open}">Otvoriť nastavenia</button>` : '<span></span>'}</div>`).join('')}</div>`}

    <h2>Oprava Windowsu</h2>
    <div class="hint">Nástroje od Microsoftu, ktoré Windows už má. Spusti ich, keď niečo padá alebo sa správa čudne, nie preventívne každý týždeň.</div>
    <div class="card list">${REPAIRS.map(([k, t, a, ic]) => { const r = ca.results[k]; return `<div class="arow withicon"><span class="ricon s-${r ? (r.ok ? 'mint' : 'rec') : 'off'}">${ICON[ic]}</span><div><div class="t">${t}</div><div class="a">${a}</div>${r ? `<div class="scanres ${r.ok ? 'ok' : 'bad'}">${esc(r.text)}</div>` : ''}</div><button class="btn small" data-rep="${k}" ${ca.busy ? 'disabled' : ''}>${ca.busy === k ? 'Pracujem…' : 'Spustiť'}</button></div>`; }).join('')}</div>

    <h2>Rozšírenia prehliadačov${ext?.length ? `<span class="hcount">${ext.length}</span>` : ''}</h2>
    ${!ext ? `<div class="card">${load('Hľadám rozšírenia…')}</div>` : !ext.length ? '<div class="card empty small">Žiadne rozšírenia som nenašiel.</div>'
      : `<div class="hint">Rozšírenie s prístupom ku všetkým stránkam vidí aj heslá a banku. Blokátor reklám to potrebuje, kalkulačka nie. Odstrániš ich priamo v prehliadači v ponuke Rozšírenia.</div>
      <div class="card list">${risky.map(extRow).join('')}${ca.showExt || !risky.length ? calm.map(extRow).join('') : ''}</div>${risky.length && calm.length ? `<button class="btn small ghost" id="extAll">${ca.showExt ? 'Skryť bežné' : `Ukázať aj bežné (${calm.length})`}</button>` : ''}`}

    ${ca.bat?.length ? `<h2>Batéria</h2>${ca.bat.map((b) => { const h = Math.min(1, b.full / b.design); return `<div class="card batt"><div><b class="num">${sk(h * 100, 0)} %</b><span>pôvodnej kapacity${b.cycles ? ` · ${sk(b.cycles)} nabíjacích cyklov` : ''}</span></div><div class="bar ${h < 0.6 ? 'rec' : h < 0.8 ? 'amber' : 'mint'}"><i style="width:${h * 100}%"></i></div><span class="a">${h < 0.6 ? 'Batéria je opotrebovaná, výdrž bude citeľne kratšia. Zváž výmenu.' : h < 0.8 ? 'Bežné opotrebenie.' : 'Batéria je v dobrom stave.'}</span></div>`; }).join('')}` : ''}

    <h2>Teplota procesora</h2>
    <div class="card" style="padding:14px 16px" id="cpuTemp">${tempHtml()}</div>`;
  $$('[data-u]', box).forEach((c) => (c.onchange = () => { c.checked ? ca.sel.add(c.dataset.u) : ca.sel.delete(c.dataset.u); renderCare(); }));
  if ($('#upAll')) $('#upAll').onclick = () => { up.every((u) => ca.sel.has(u.id)) ? ca.sel.clear() : up.forEach((u) => ca.sel.add(u.id)); renderCare(); };
  if ($('#upGo')) { $('#upGo').disabled = !ca.sel.size || !!ca.busy; $('#upGo').onclick = runUpdates; }
  if ($('#extAll')) $('#extAll').onclick = () => { ca.showExt = !ca.showExt; renderCare(); };
  $$('[data-open]', box).forEach((b) => (b.onclick = () => invoke('open_system', { target: b.dataset.open }).catch((e) => toast(String(e), 'err'))));
  $$('[data-rep]', box).forEach((b) => (b.onclick = () => runRepair(b.dataset.rep)));
}

async function runUpdates() {
  const list = ca.updates.filter((u) => ca.sel.has(u.id));
  const m = modal(`<h3>Aktualizovať ${list.length} ${plural(list.length, 'appku', 'appky', 'appiek')}?</h3>
    <p class="mp">${list.map((u) => esc(u.name)).join(', ')}.</p><p class="mp">Stiahne ich winget priamo od výrobcov. Otvorené appky si predtým ulož a zavri, niektoré sa počas aktualizácie samy zatvoria.</p><p class="mnote">${SHIELD}Raz sa objaví okno UAC.</p>
    <div class="mact"><button class="btn" data-close>Zrušiť</button><button class="btn primary" id="uGo">Aktualizovať</button></div>`);
  $('#uGo', m).onclick = async () => {
    closeModal();
    ca.busy = 'updates';
    const res = await runSteps($('#upBox'), list.map((u) => ({ label: u.name, icon: 'app', admin: true, acts: [{ op: 'upgrade', id: u.id, name: u.name }], id: u.id })), { title: 'Aktualizujem appky' });
    ca.busy = null;
    res.filter((r) => r.ok).forEach((r) => { ca.sel.delete(r.id); ca.updates = ca.updates.filter((u) => u.id !== r.id); });
    const bad = res.filter((r) => !r.ok);
    toast(bad.length ? `Aktualizované: ${res.length - bad.length}, nepodarilo sa: ${bad.length}` : `Aktualizované: ${res.length}`, bad.length ? 'err' : 'ok');
    if (current !== 'care') return;
    renderCare();
    if (bad.length) $('#upBox').insertAdjacentHTML('afterbegin', `<div class="card" style="padding:8px 12px;margin-bottom:10px">${stepList(bad)}</div>`);
  };
}

function runRepair(k) {
  const [, title, about] = REPAIRS.find((r) => r[0] === k);
  const go = async () => {
    ca.busy = k; renderCare();
    setStatus(title, 'Môžeš zatiaľ robiť niečo iné, len ma nezatváraj.', 'amber');
    const [r] = await invoke('actions_apply', { actions: [{ op: 'repair', what: k }], restore: k !== 'dns' && wantRestore() }).catch((e) => [{ ok: false, error: String(e) }]);
    ca.busy = null;
    ca.results[k] = { ok: r.ok, text: r.ok ? r.note || 'Hotovo.' : r.error || 'Nepodarilo sa.' };
    idleStatus();
    toast(ca.results[k].text, r.ok ? 'ok' : 'err');
    if (current === 'care') renderCare();
  };
  if (k === 'dns') { go(); return; }
  const m = modal(`<h3>${title}?</h3><p class="mp">${about}</p><p class="mnote">${SHIELD}Objaví sa okno UAC. Priebeh v percentách tieto nástroje appkám nehovoria, výsledok ti ukážem tu.</p><div class="mact"><button class="btn" data-close>Zrušiť</button><button class="btn primary" id="rpGo">Spustiť</button></div>`);
  $('#rpGo', m).onclick = () => { closeModal(); go(); };
}

$('#careRefresh').onclick = () => { if (!ca.busy) loadCare(true); };
views.care = { enter() { if (ca.busy === 'updates') return; loadCare(); }, leave() { clearTimeout(ca.timer); }, visible(v) { if (v && current === 'care') pollTemp(); else clearTimeout(ca.timer); } };
