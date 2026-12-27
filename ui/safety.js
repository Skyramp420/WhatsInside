'use strict';
/* ========================================================== PROCESS SAFETY
   Observations about running programs with their reasons, a hand-over to
   Defender and VirusTotal, and the optional watch in the tray. */
const sf = { list: null, busy: false, guard: { on: false, with_windows: false }, hosts: new Map(), scans: new Map(), open: false };

async function guardInit() {
  sf.guard = await invoke('guard_get').catch(() => sf.guard);
  if (sf.guard.on) idleStatus();
  if (T) T.event?.listen('guard-alert', (e) => toast(e.payload.title, 'err'));
}

const byPid = () => { const m = new Map(); (sf.list || []).forEach((c) => c.pids.forEach((p) => m.set(p, c))); return m; };
/** Extra lines for one process in the list, once the check has run. */
function netLine(pid) {
  const c = sf.list && byPid().get(pid);
  if (!c) return '';
  const s = c.signature;
  const sig = { valid: `Podpísal ${s.by || 'overený vydavateľ'}`, none: 'Bez digitálneho podpisu', tampered: 'Podpis nesedí, súbor bol zmenený', untrusted: `Nedôveryhodný podpis${s.by ? ` (${s.by})` : ''}`, unknown: '' }[s.s];
  const conns = c.conns.filter((x) => x.pid === pid);
  return `${sig ? `<div class="svcs">${esc(sig)}</div>` : ''}${conns.length ? `<div class="svcs">Internet: ${conns.slice(0, 6).map((x) => esc(`${sf.hosts.get(x.ip) || x.ip}:${x.port}`)).join(', ')}${conns.length > 6 ? ` a ďalšie ${conns.length - 6}` : ''}</div>` : ''}`;
}
function riskBadge(g) {
  if (!sf.list) return '';
  const m = byPid();
  const lv = g.procs.map((p) => m.get(p.pid)?.level).filter(Boolean);
  return lv.includes('high') ? '<span class="badge lv-rec">Rizikové</span>' : lv.length ? '<span class="badge lv-amber">Preveriť</span>' : '';
}

function safetyEnter() { renderSafety(); }

async function safetyCheck() {
  if (sf.busy) return;
  sf.busy = true;
  renderSafety();
  sf.list = await invoke('risk_check').catch((e) => { toast(String(e), 'err'); return null; });
  sf.busy = false;
  const bad = (sf.list || []).filter((c) => c.level);
  $('#riskCount').textContent = bad.length || '';
  renderSafety(true);
  renderProcs();
  // Names behind the addresses arrive one by one.
  const ips = [...new Set((sf.list || []).flatMap((c) => c.conns.map((x) => x.ip)))].filter((ip) => !sf.hosts.has(ip)).slice(0, 80);
  await Promise.all(Array.from({ length: 6 }, async () => { while (ips.length) { const ip = ips.shift(); const h = await invoke('net_host', { ip }).catch(() => null); if (h) sf.hosts.set(ip, h); } }));
  if (current === 'procs') { renderSafety(); renderProcs(); }
}

function riskCard(c, i) {
  const scan = sf.scans.get(c.path);
  const conns = [...new Set(c.conns.map((x) => sf.hosts.get(x.ip) || x.ip))];
  return `<div class="card tipcard lvl-${c.level === 'high' ? 'high' : 'mid'}" data-n="${i}"><div class="ti">${ICON.warn}</div><div class="tb">
      <div class="tt"><span>${esc(c.exe)}</span><span class="badge lv-${c.level === 'high' ? 'rec' : 'amber'}">${c.level === 'high' ? 'Rizikové' : 'Preveriť'}</span></div>
      <div class="c">${esc(c.path)}</div>
      <ul class="reasons">${c.reasons.map((r) => `<li>${esc(r.text)}</li>`).join('')}</ul>
      ${conns.length ? `<div class="a">Spojený s: ${conns.slice(0, 5).map(esc).join(', ')}${conns.length > 5 ? '…' : ''}</div>` : ''}
      ${scan ? `<div class="scanres ${scan.busy ? '' : scan.clean ? 'ok' : 'bad'}">${scan.busy ? 'Defender ho práve kontroluje…' : esc(scan.text)}</div>` : ''}
      <div class="gact"><button class="btn small primary" data-a="scan" ${scan?.busy ? 'disabled' : ''}>${ICON.shield}Preskenovať Defenderom</button><button class="btn small" data-a="vt" data-tip="Otvorí VirusTotal podľa odtlačku súboru. Samotný súbor sa nikam nepošle.">VirusTotal</button><button class="btn small" data-a="rev">Ukázať súbor</button><button class="btn small danger" data-a="kill">Ukončiť</button>${startupItems?.some((s) => s.enabled && s.exe === c.exe.toLowerCase()) ? '<button class="btn small" data-a="auto">Vypnúť zo spúšťania</button>' : ''}</div></div></div>`;
}

function renderSafety(animate = false) {
  const box = $('#safetyBox');
  if (!box) return;
  const l = sf.list, bad = (l || []).filter((c) => c.level), g = sf.guard;
  const unsigned = (l || []).filter((c) => c.signature.s === 'none').length, online = (l || []).filter((c) => c.conns.length).length;
  const state = sf.busy ? ['Kontrolujem bežiace programy…', 'Overujem podpisy, umiestnenie a s čím komunikujú.', 'amber', ICON.clock]
    : !l ? ['Beží tu niečo podozrivé?', 'Pozriem sa na podpisy, odkiaľ programy bežia, či sa netvária ako Windows a s čím komunikujú.', 'off', ICON.shield]
      : bad.length ? [`${bad.length} ${plural(bad.length, 'program si zaslúži', 'programy si zaslúžia', 'programov si zaslúži')} pozornosť`, 'Neznamená to hneď vírus. Pri každom je napísané prečo, preskenuj ho Defenderom.', bad.some((c) => c.level === 'high') ? 'rec' : 'amber', ICON.warn]
        : ['Nič podozrivé nebeží', `Skontrolované: ${l.length}. Bez podpisu ${unsigned}, to je pri malých appkách bežné. Na internete práve komunikuje ${online}.`, 'mint', ICON.check];
  box.innerHTML = `<div class="card idlecard safety"><div class="ih"><span class="ricon s-${state[2]}">${state[3]}</span><div><b>${state[0]}</b><span>${state[1]}</span></div><button class="btn ${l ? '' : 'primary'}" id="riskGo" ${sf.busy ? 'disabled' : ''}>${l ? 'Skontrolovať znova' : 'Skontrolovať'}</button></div>
    <div class="guardrow"><label class="switch"><input type="checkbox" id="gOn" ${g.on ? 'checked' : ''}><i></i></label><div><b>Strážiť aj po zavretí okna</b><span>Raz za minútu sa pozriem na nové programy a ozvem sa len pri rizikovom, alebo keď sa niečo nové pridá do spúšťania. Nič sám neukončím. Ostanem v lište pri hodinách, okno sa pritom naozaj zavrie.</span></div>
      <label class="gwin ${g.on ? '' : 'dis'}"><input type="checkbox" id="gWin" ${g.with_windows ? 'checked' : ''} ${g.on ? '' : 'disabled'}>Aj po štarte Windowsu</label></div></div>
    ${bad.length ? `<div class="tips" style="margin-top:12px">${bad.slice(0, 20).map(riskCard).join('')}</div>` : ''}${l ? '<div class="note">Toto je doplnok k antivírusu, nie jeho náhrada. Podpis a internet nájdeš aj pri každom procese v zozname nižšie.</div>' : ''}`;
  if (animate) $$('.tipcard', box).forEach((c, i) => { c.classList.add('land'); c.style.setProperty('--i', i); });
  $('#riskGo').onclick = safetyCheck;
  $('#gOn').onchange = (e) => guardSet({ ...g, on: e.target.checked });
  $('#gWin').onchange = (e) => guardSet({ ...g, with_windows: e.target.checked });
  $$('.tipcard[data-n]', box).forEach((el) => {
    const c = bad[+el.dataset.n];
    $$('[data-a]', el).forEach((b) => (b.onclick = () => riskAct(c, b.dataset.a)));
  });
  bindTips(box);
}

async function riskAct(c, a) {
  if (a === 'scan') {
    sf.scans.set(c.path, { busy: true }); renderSafety();
    const r = await invoke('defender_scan', { path: c.path }).catch((e) => ({ clean: false, text: String(e) }));
    sf.scans.set(c.path, r); renderSafety();
  } else if (a === 'vt') invoke('virustotal', { path: c.path }).catch((e) => toast(String(e), 'err'));
  else if (a === 'rev') invoke('reveal_path', { path: c.path }).catch((e) => toast(String(e), 'err'));
  else if (a === 'kill') killProcs(c.pids.map((pid) => ({ pid, exe: c.exe })), c.exe);
  else if (a === 'auto') { su.q = c.exe.toLowerCase(); su.kind = 'all'; $('#startupSearch').value = c.exe; setView('startup'); }
}

async function guardSet(s) {
  try {
    await invoke('guard_set', { settings: s });
    sf.guard = s;
    toast(s.on ? 'Stráženie je zapnuté' : 'Stráženie je vypnuté');
  } catch (e) { toast(String(e), 'err'); }
  idleStatus();
  renderSafety();
}
