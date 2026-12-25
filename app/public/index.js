/* Shield: de hoofdpagina.
 * De pagina toont en vraagt alleen. Alle veiligheid (controles, dry run vooraf, bevestiging,
 * prullenbak, planning) zit in de server (app/sync.js); die kan hier niet worden omzeild. */
const STANDAARD = { transfers: 4, checkers: 8, maxWeg: 50 };
const PRULLENBAK = '_rclone-prullenbak';
const DAGNAMEN = { 1: 'ma', 2: 'di', 3: 'wo', 4: 'do', 5: 'vr', 6: 'za', 0: 'zo' };
const DAGVOLGORDE = [1, 2, 3, 4, 5, 6, 0];
const TITEL = 'Shield';

/* ---------- Hulpjes ---------- */
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function api(adres, body) {
  const opties = { credentials: 'same-origin', cache: 'no-store' };
  if (body !== undefined) Object.assign(opties, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SH': '1' }, body: JSON.stringify(body) });
  let r;
  try { r = await fetch(adres, opties); } catch (e) { throw new Error('Geen verbinding met de server.'); }
  let data = {};
  try { data = await r.json(); } catch (e) { /* geen json */ }
  if (r.status === 401) { location.reload(); throw new Error('Niet ingelogd'); }   // sessie verlopen: de inlogpagina verschijnt
  if (!r.ok) throw new Error(data.fout || ('Fout ' + r.status));
  return data;
}

function opslagLees(sleutel, standaard) {
  try { const v = localStorage.getItem(sleutel); return v ? JSON.parse(v) : standaard; } catch (e) { return standaard; }
}
function opslagSchrijf(sleutel, waarde) {
  try { localStorage.setItem(sleutel, JSON.stringify(waarde)); } catch (e) { /* niet beschikbaar */ }
}
function grootte(b) {
  if (!b && b !== 0) return '-';
  const e = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0; while (b >= 1024 && i < e.length - 1) { b /= 1024; i++; }
  return (i ? b.toFixed(1).replace('.', ',') : Math.round(b)) + ' ' + e[i];
}
function bits(bytesPerSec) {
  const b = bytesPerSec * 8;
  const fmt = (n, eenheid) => (n >= 10 ? Math.round(n) : n.toFixed(1)).toString().replace('.', ',') + ' ' + eenheid;
  if (b >= 1e9) return fmt(b / 1e9, 'Gbps');
  if (b >= 1e6) return fmt(b / 1e6, 'Mbps');
  if (b >= 1e3) return fmt(b / 1e3, 'kbps');
  return Math.round(b) + ' bps';
}
function tijd(s) {
  if (s === null || s === undefined || s < 0) return '-';
  s = Math.round(s);
  const u = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (u) return u + ' u ' + m + ' min';
  if (m) return m + ' min ' + sec + ' s';
  return sec + ' s';
}
const duurMs = ms => tijd((ms || 0) / 1000);
function getal(v, standaard) { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(64, Math.max(1, n)) : standaard; }
function limiet(v, standaard) { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(100000, Math.max(0, n)) : standaard; }
function begrens(v, min, max, standaard) { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : standaard; }
const STAPGRENS = { transfers: [1, 64], checkers: [1, 64], maxWeg: [0, 100000], maxWegPct: [0, 100], bwMBs: [0, 1000], prullenbakDagen: [0, 3650] };
function padFout(sub, rol) {
  if (/(^|\/)\.\.(\/|$)/.test(sub || '')) return `${rol}: ".." is niet toegestaan in een map.`;
  if (/[\u0000-\u001f\\]/.test(sub || '')) return `${rol}: de map bevat ongeldige tekens.`;
  return '';
}
function geleden(ms) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return 'zojuist';
  const m = Math.round(s / 60); if (m < 60) return m + ' min geleden';
  const u = Math.round(m / 60); if (u < 24) return u + ' uur geleden';
  const d = Math.round(u / 24); if (d === 1) return 'gisteren';
  if (d < 30) return d + ' dagen geleden';
  return new Date(ms).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' });
}
function wanneer(ms) {
  const d = new Date(ms), nu = new Date();
  const tijdStr = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  const dag = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const verschil = Math.round((dag(nu) - dag(d)) / 86400000);
  if (verschil === 0) return 'Vandaag ' + tijdStr;
  if (verschil === 1) return 'Gisteren ' + tijdStr;
  return d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }) + ' ' + tijdStr;
}
function vooruit(ms) {
  const d = new Date(ms), nu = new Date();
  const tijdStr = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  const dag = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const verschil = Math.round((dag(d) - dag(nu)) / 86400000);
  if (verschil === 0) return 'vandaag ' + tijdStr;
  if (verschil === 1) return 'morgen ' + tijdStr;
  return d.toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + tijdStr;
}
const stuks = n => n === 1 ? '1 bestand' : (n || 0).toLocaleString('nl-NL') + ' bestanden';
function schoonPad(p) { return (p || '').trim().replace(/^\/+|\/+$/g, ''); }
function bericht(el, tekst, soort) { el.className = 'msg' + (soort ? ' ' + soort : ''); el.textContent = tekst; }
function meld(tekst, soort) {
  const formOpen = $('formInhoud').style.display !== 'none';
  bericht($('formMsg'), formOpen ? tekst : '', soort);
  bericht($('takenMsg'), formOpen ? '' : tekst, soort);
}
function tabTitel(tekst) { document.title = tekst ? tekst + ' · ' + TITEL : TITEL; }

/* ---------- Bevestigingsvenster ---------- */
function vraag(titel, tekst, jaLabel, gevaarlijk) {
  return new Promise(res => {
    $('vensterTitel').textContent = titel;
    $('vensterTekst').textContent = tekst;
    $('vensterJa').textContent = jaLabel || 'Doorgaan';
    $('vensterJa').className = gevaarlijk ? 'gevaar' : 'primary';
    $('venster').classList.add('open');
    const klaar = antwoord => {
      $('venster').classList.remove('open');
      $('vensterJa').onclick = $('vensterNee').onclick = $('venster').onclick = null;
      document.removeEventListener('keydown', toets);
      res(antwoord);
    };
    const toets = e => { if (e.key === 'Escape') klaar(false); };
    $('vensterJa').onclick = () => klaar(true);
    $('vensterNee').onclick = () => klaar(false);
    $('venster').onclick = e => { if (e.target === $('venster')) klaar(false); };
    document.addEventListener('keydown', toets);
    setTimeout(() => $('vensterNee').focus(), 0);
  });
}

/* ---------- Tweestapsverificatie ---------- */
let tfaAan = false;
function tfaVenster({ titel, ja, inhoud, verstuur, nee = true }) {
  $('tfaTitel').textContent = titel; $('tfaJa').textContent = ja; $('tfaFout').textContent = '';
  $('tfaNee').style.display = nee ? '' : 'none';
  $('tfaInhoud').replaceChildren(...inhoud);
  $('tfaForm').onsubmit = async e => { e.preventDefault(); $('tfaFout').textContent = ''; try { await verstuur(); } catch (err) { $('tfaFout').textContent = err.message; } };
  $('tfaNee').onclick = () => $('tfaVenster').classList.remove('open');
  $('tfaVenster').classList.add('open');
  const eerste = $('tfaInhoud').querySelector('input'); if (eerste) setTimeout(() => eerste.focus(), 0);
}
function tfaEl(tag, klasse, ...kinderen) { const n = document.createElement(tag); if (klasse) n.className = klasse; n.append(...kinderen); return n; }
function tfaVeld(label, naam, extra = {}) { const i = tfaEl('input'); i.name = naam; Object.assign(i, extra); return [tfaEl('label', 'tfaLabel', label), i]; }
async function tfaStatus() {
  try { tfaAan = (await api('api/tfa')).aan; } catch (e) { return; }
  $('tfaTekst').textContent = tfaAan ? 'Tweestapsverificatie staat aan: bij het inloggen vraagt Shield ook om een code uit je authenticator-app.' : 'Tweestapsverificatie staat uit. Met een code uit een authenticator-app log je veiliger in.';
  $('tfaBtn').textContent = tfaAan ? 'Tweestapsverificatie uitzetten…' : 'Tweestapsverificatie aanzetten…';
}
function tfaHerstelcodes(codes) {
  tfaVenster({ titel: 'Bewaar je herstelcodes', ja: 'Klaar', nee: false,
    inhoud: [tfaEl('p', 'tfaUitleg', 'Heb je je telefoon niet bij de hand, dan log je met een van deze codes in. Elke code werkt één keer. Bewaar ze ergens veilig, bijvoorbeeld in Notities.'), tfaEl('div', 'tfaHerstel', ...codes.map(c => tfaEl('span', '', c)))],
    verstuur: async () => { $('tfaVenster').classList.remove('open'); await tfaStatus(); } });
}
async function tfaAanzetten() {
  const r = await api('api/tfa/start', {});
  const svg = new DOMParser().parseFromString(r.qr, 'image/svg+xml').documentElement;
  const qr = tfaEl('div', 'tfaQr'); qr.append(document.importNode(svg, true));
  const veld = tfaVeld('Code uit de app', 'code', { inputMode: 'numeric', autocomplete: 'one-time-code', placeholder: '123456' });
  tfaVenster({ titel: 'Tweestapsverificatie aanzetten', ja: 'Aanzetten',
    inhoud: [tfaEl('p', 'tfaUitleg', 'Scan de QR-code met je telefoon. Staat Wachtwoorden of een authenticator-app klaar, dan voegt die de code toe. Vul daarna de 6 cijfers in.'), qr, tfaEl('p', 'tfaSleutel', r.secret), ...veld],
    verstuur: async () => { const x = await api('api/tfa/aan', { code: veld[1].value }); tfaHerstelcodes(x.herstel); } });
}
function tfaUitzetten() {
  const ww = tfaVeld('Wachtwoord', 'wachtwoord', { type: 'password', autocomplete: 'current-password' });
  const code = tfaVeld('Code of herstelcode', 'code', { autocomplete: 'one-time-code' });
  tfaVenster({ titel: 'Tweestapsverificatie uitzetten', ja: 'Uitzetten', inhoud: [...ww, ...code],
    verstuur: async () => { await api('api/tfa/uit', { wachtwoord: ww[1].value, code: code[1].value }); $('tfaVenster').classList.remove('open'); await tfaStatus(); } });
}
$('tfaBtn').addEventListener('click', () => (tfaAan ? tfaUitzetten() : tfaAanzetten().catch(e => alert(e.message))));
tfaStatus();

const passkeys = passkeyUi({ app: 'Shield', post: (pad, body) => api('api/' + pad, body), klas: { ja: 'primary' } });
$('pkBtn').addEventListener('click', () => passkeys.beheer().catch(e => alert(e.message)));

/* ---------- Locaties ---------- */
let locaties = [];
let remoteInfo = {};
let serverTz = '';

async function laadLocaties() {
  const i = await api('api/sync/info');
  if (i.aan === false) throw new Error('rclone is niet gekoppeld. Start de container opnieuw.');
  if (i.fout) throw new Error(i.fout);
  locaties = [
    ...i.lokaal.map(l => ({ pad: l.id, kort: l.naam, naam: l.naam + (l.alleenLezen ? ' (lokaal, alleen-lezen)' : ' (lokaal)'), alleenLezen: !!l.alleenLezen, lokaal: true })),
    ...i.remotes.map(r => ({ pad: r.id, kort: r.naam, naam: r.naam + ' (online)', alleenLezen: false, lokaal: false })),
  ];
  remoteInfo = {};
  i.remotes.forEach(r => { remoteInfo[r.naam] = { type: r.type, provider: r.provider, vendor: r.vendor }; });
  for (const id of ['vanLoc', 'naarLoc']) {
    const huidig = $(id).value;
    $(id).innerHTML = locaties.map((l, n) => `<option value="${n}">${esc(l.naam)}</option>`).join('');
    if (huidig) $(id).value = huidig;
  }
  const doel = locaties.findIndex((l, n) => n !== 0 && !l.alleenLezen);
  if (doel > -1 && !$('naarLoc').dataset.gekozen) $('naarLoc').value = String(doel);
  if (!i.lokaal.length) meld('Geen lokale schijven gevonden. Koppel ze in de compose aan /mnt/<naam> en herstart de container.', 'warn');
  return i;
}
function volledig(loc, sub) {
  sub = schoonPad(sub);
  if (!sub) return loc.pad;
  return loc.pad.endsWith(':') ? loc.pad + sub : loc.pad + '/' + sub;
}

/* ---------- Sectie remotes ---------- */
function lokaleRijen() {
  return locaties.filter(l => l.lokaal).map(l => `<a class="remrij" href="verkenner.html#${esc(new URLSearchParams({ plek: l.pad }))}" title="Bladeren in ${esc(l.kort)}">
      ${GENERIEK.schijf}<span class="rtekst"><span class="rtop"><span class="rnaam">${esc(l.kort)}</span><span class="tag">${l.alleenLezen ? 'alleen-lezen' : 'lokaal'}</span></span><span class="ropslag" data-fs="${esc(l.pad)}"></span></span><span class="pijl">›</span>
    </a>`).join('');
}
function toonRemotes() {
  const online = locaties.filter(l => !l.lokaal);
  const lokaal = lokaleRijen();
  const cloud = online.map(l => {
    const r = remoteInfo[l.kort] || {};
    return `<a class="remrij" href="verkenner.html#${esc(new URLSearchParams({ plek: l.pad }))}" title="Bladeren in ${esc(l.kort)}">
      ${dienstIcoon(r.type, r)}<span class="rtekst"><span class="rtop"><span class="rnaam">${esc(l.kort)}</span>${r.type ? `<span class="tag">${esc(r.type)}</span>` : ''}</span><span class="ropslag" data-fs="${esc(l.pad)}"></span></span><span class="pijl">›</span>
    </a>`;
  }).join('');
  // twee kolommen op een breed scherm: links lokaal, rechts cloud (onder elkaar op een smal scherm)
  $('remotesLijst').innerHTML = `<div class="remkol"><h3 class="remkop">Lokaal</h3>${lokaal || '<p class="hint">Geen lokale schijven.</p>'}</div>` +
    `<div class="remkol"><h3 class="remkop">Cloud</h3>${cloud || '<p class="hint">Nog geen remotes. Voeg er een toe met de plusknop.</p>'}</div>`;
  laadOpslag();
}
// vrije ruimte per locatie als balkje; niet elke remote kent die, dan blijft het weg
async function laadOpslag() {
  const velden = [...document.querySelectorAll('.ropslag[data-fs]')];
  const werker = async () => {
    while (velden.length) {
      const el = velden.shift();
      try {
        const r = await api('api/rc/operations/about', { fs: el.dataset.fs });
        if (!r || !r.total) continue;
        const vrij = r.free != null ? r.free : r.total - (r.used || 0);
        const deel = Math.min(1, Math.max(0, (r.total - vrij) / r.total));
        el.innerHTML = `<span class="rbar"><i class="${deel > 0.9 ? 'bad' : deel > 0.75 ? 'warn' : ''}" style="width:${(deel * 100).toFixed(1)}%"></i></span><small>${grootte(vrij)} vrij van ${grootte(r.total)}</small>`;
        el.classList.add('klaar');
      } catch (e) { /* geen opslaginfo voor deze locatie */ }
    }
  };
  await Promise.all([werker(), werker()]);
}

/* ---------- Overzichtstegels boven de taken ---------- */
function toonTegels() {
  const el = $('tegels');
  if (!taken.length) { el.style.display = 'none'; $('tegelsCard').style.display = 'none'; return; }
  $('tegelsCard').style.display = '';
  const laatste = taken.filter(t => t.laatst && t.laatst.status !== 'bezig').sort((a, b) => (b.laatst.klaar || b.laatst.tijd) - (a.laatst.klaar || a.laatst.tijd))[0];
  const volgende = taken.filter(t => t.volgende).sort((a, b) => a.volgende - b.volgende)[0];
  const ingepland = taken.filter(t => t.plan && t.plan.aan).length;
  const l = laatste ? laatstTekst(laatste) : null;
  const woord = laatste ? { gelukt: 'Gelukt', fouten: 'Met fouten', onbekend: 'Onbekend', geweigerd: 'Niet gestart', gestopt: 'Gestopt', verlopen: 'Verlopen', waarschuwing: 'Waarschuwing' }[laatste.laatst.status] || 'Mislukt' : '';
  el.innerHTML =
    `<div class="tegel ${laatste ? (['gestopt', 'onbekend', 'waarschuwing'].includes(laatste.laatst.status) ? 'warn' : l.soort || 'warn') : ''}"><small>Laatste run</small><b>${laatste ? esc(woord) : '-'}</b><span>${laatste ? esc(laatste.naam) + ' · ' + geleden(laatste.laatst.klaar || laatste.laatst.tijd) : 'Nog niets gedraaid'}</span></div>` +
    `<div class="tegel"><small>Volgende run</small><b>${volgende ? esc(vooruit(volgende.volgende)) : '-'}</b><span>${volgende ? esc(volgende.naam) : 'Niets ingepland'}</span></div>` +
    `<div class="tegel"><small>Taken</small><b>${taken.length}</b><span>${ingepland} ingepland</span></div>`;
  el.style.display = '';
}

/* ---------- Bladeren bij Van en Naar ---------- */
async function blader(kant) {
  const lijst = $(kant + 'Lijst');
  if (lijst.classList.contains('open')) { lijst.classList.remove('open'); return; }
  await toonMap(kant);
}
async function toonMap(kant) {
  const lijst = $(kant + 'Lijst');
  const loc = locaties[$(kant + 'Loc').value];
  const sub = schoonPad($(kant + 'Pad').value);
  lijst.classList.add('open');
  lijst.innerHTML = '<div class="leeg">Laden…</div>';
  try {
    const r = await api('api/sync/blader?' + new URLSearchParams({ plek: loc.pad, pad: sub }));
    let html = '';
    if (sub) html += `<div class="up" data-p="${esc(sub.split('/').slice(0, -1).join('/'))}">↑ Map omhoog</div>`;
    html += r.mappen.length
      ? r.mappen.map(p => `<div data-p="${esc(p)}">📁 ${esc(p.split('/').pop())}</div>`).join('')
      : '<div class="leeg">Geen submappen</div>';
    lijst.innerHTML = html;
    lijst.querySelectorAll('[data-p]').forEach(d => d.addEventListener('click', () => { $(kant + 'Pad').value = d.dataset.p; toonMap(kant); }));
  } catch (e) {
    lijst.innerHTML = `<div class="leeg">Kan deze map niet openen: ${esc(e.message)}</div>`;
  }
}

/* ---------- Modus en planning in het formulier ---------- */
let modus = 'copy';
function zetModus(m) {
  modus = m;
  document.querySelectorAll('#modus button').forEach(b => b.classList.toggle('on', b.dataset.m === m));
  const u = $('modusUitleg');
  $('maxWegVak').style.display = m === 'sync' ? '' : 'none';
  $('maxWegPctVak').style.display = m === 'sync' ? '' : 'none';
  planHint();
  if (m !== 'sync') { sluitInfo('maxWegUitleg'); sluitInfo('uPct'); }
  if (m === 'copy') { u.className = 'hint'; u.textContent = 'Verwijdert nooit iets op het doel.'; }
  else { u.className = 'hint warn'; u.textContent = 'Let op: verwijdert bestanden op het doel die niet in de bron staan. Handmatig vraagt dit om bevestiging; een geplande sync draait zonder bevestiging, binnen de limiet.'; }
}
function zetOpties(open) { $('meerOpties').style.display = open ? '' : 'none'; $('optiesBtn').textContent = open ? 'Minder opties' : 'Meer opties'; $('optiesBtn').setAttribute('aria-expanded', String(open)); }
function planUitFormulier() {
  const dagen = [...document.querySelectorAll('#planDagen input:checked')].map(b => Number(b.dataset.d));
  return { aan: $('planAan').checked, tijd: $('planTijd').value || '03:00', dagen, actie: planActie };
}
let planActie = 'start';
function zetPlanActie(a) {
  planActie = a === 'check' ? 'check' : 'start';
  document.querySelectorAll('#planActie button').forEach(b => b.classList.toggle('on', b.dataset.a === planActie));
}
function planHint() {
  const p = planUitFormulier();
  const dagen = DAGVOLGORDE.filter(d => p.dagen.includes(d));
  let t = !dagen.length ? 'Kies minstens één dag.' : dagen.length === 7 ? `Elke dag om ${p.tijd}.` : `Elke ${dagen.map(d => DAGNAMEN[d]).join(', ')} om ${p.tijd}.`;
  if (serverTz) t += ` De tijd volgt de tijdzone van de server (${serverTz}).`;
  if (p.actie === 'check') t += ' Vergelijkt alleen, er wordt niets gewijzigd.';
  else if (modus === 'sync') t += ` Stopt zonder wijzigingen bij meer dan ${limiet($('maxWeg').value, STANDAARD.maxWeg)} verwijderingen.`;
  $('planHint').textContent = t;
}
function zetPlanFormulier(plan) {
  plan = plan || {};
  $('planAan').checked = plan.aan === true;
  $('planDetail').style.display = plan.aan === true ? '' : 'none';
  $('planTijd').value = plan.tijd || '03:00';
  const dagen = Array.isArray(plan.dagen) && plan.dagen.length ? plan.dagen : [0, 1, 2, 3, 4, 5, 6];
  document.querySelectorAll('#planDagen input').forEach(b => { b.checked = dagen.includes(Number(b.dataset.d)); });
  zetPlanActie(plan.actie);
  planHint();
}

function zetBwVak() { $('bwNachtVak').style.display = begrens($('bwMBs').value, 0, 1000, 0) > 0 ? '' : 'none'; }

/* ---------- Een run volgen (status komt van de server) ---------- */
let run = null;          // de laatste run zoals de server hem kent
let gesloten = opslagLees('shield_run_gesloten', '');
let poller = null;
const actiefNu = r => !!r && r.fase !== 'klaar';

function lijstHtml(titel, items, open, totaal) {
  if (!items || !items.length) return '';
  const max = 200;
  const li = items.slice(0, max).map(n => `<li>${esc(n)}</li>`).join('') + ((totaal || items.length) > max ? `<li class="meer">en nog ${(totaal || items.length) - max} meer</li>` : '');
  return `<details${open ? ' open' : ''}><summary>${esc(titel)} (${totaal || items.length})</summary><ul>${li}</ul></details>`;
}
function foutenHtml(fouten, totaal, open) {
  if (!fouten || !fouten.length) return '';
  const li = fouten.map(f => `<li><span class="fnaam">${esc(f.naam || 'Algemeen')}</span><br><span class="freden">${esc(f.uitleg || f.fout || '')}</span>${f.fout && f.fout !== f.uitleg ? `<span class="forig">${esc(f.fout)}</span>` : ''}</li>`).join('');
  const meer = totaal > fouten.length ? `<li class="meer">en nog ${totaal - fouten.length} meer</li>` : '';
  return `<details class="fouten"${open ? ' open' : ''}><summary>Mislukt (${Math.max(totaal || 0, fouten.length)})</summary><ul>${li}${meer}</ul></details>`;
}
const SOORTNAAM = { start: r => r.modus === 'sync' ? 'Sync' : (r.gepland ? 'Kopiëren (gepland)' : 'Kopiëren'), proef: () => 'Dry run', check: () => 'Check', terugzetten: () => 'Terugzetten' };
function zetKnoppen(bezig) {
  $('testBtn').disabled = bezig; $('checkBtn').disabled = bezig; $('startBtn').disabled = bezig;
  document.querySelectorAll('.task button[data-run]').forEach(b => { b.disabled = bezig; });
}

function toonRun() {
  const r = run;
  const bezig = actiefNu(r);
  zetKnoppen(bezig);
  const verbergen = !r || (!bezig && (r.id === gesloten || Date.now() - (r.klaar || 0) > 30 * 60 * 1000));
  if (verbergen) { $('statusCard').style.display = 'none'; tabTitel(''); return; }
  $('statusCard').style.display = 'block';
  const soort = (SOORTNAAM[r.soort] || (() => 'Taak'))(r);
  $('statusLabel').textContent = (r.soort === 'proef' ? 'Test: ' : r.soort === 'check' ? 'Check: ' : '') + (r.naam ? r.naam + ' · ' : '') + r.van + (r.soort === 'check' ? '  ↔  ' : '  →  ') + r.naar;
  const s = r.stats || {};
  const pct = s.totalBytes ? Math.min(100, (s.bytes / s.totalBytes) * 100) : (bezig ? 0 : 100);
  $('balk').style.width = pct.toFixed(1) + '%';
  $('balk').style.background = !bezig && ['mislukt', 'geweigerd', 'gestopt'].includes(r.status) ? 'var(--bad)' : 'var(--accent)';
  $('stBytes').textContent = s.bytes != null ? grootte(s.bytes) + (s.totalBytes ? ' / ' + grootte(s.totalBytes) : '') : '-';
  $('stFiles').textContent = r.soort === 'check' ? (s.checks != null ? (s.checks || 0) + ' vergeleken' : '-') : (s.transfers != null ? (s.transfers || 0) + (s.totalTransfers ? ' / ' + s.totalTransfers : '') : '-');
  $('stSpeed').textContent = s.speed ? bits(s.speed) : '-';
  $('stEta').textContent = bezig ? tijd(s.eta) : '-';
  $('stopBtn').style.display = bezig ? '' : 'none';
  $('sluitBtn').style.display = bezig ? 'none' : '';
  const kanStarten = !bezig && r.soort === 'proef' && r.status === 'gelukt' && (r.taakId || (laatsteBron && laatsteBron.runId === r.id));
  $('startNaBtn').style.display = kanStarten ? '' : 'none';
  $('statusMsg').classList.toggle('een', bezig && r.fase === 'bezig');
  $('bevRij').style.display = r.fase === 'bevestigen' ? '' : 'none';

  let titel, tekst = '', soortKleur = '';
  if (bezig) {
    titel = { controle: 'Controleren', tellen: 'Aantal verwijderingen tellen', bevestigen: 'Wacht op bevestiging', vergelijken: 'Check bezig', bezig: soort + ' bezig' }[r.fase] || soort + ' bezig';
    if (r.fase === 'controle') tekst = 'Locaties worden gecontroleerd.';
    if (r.fase === 'tellen') tekst = 'Dry run: het aantal verwijderingen wordt bepaald. Er wordt niets gewijzigd.';
    if (r.fase === 'vergelijken') tekst = 'Bron en doel worden vergeleken op naam en grootte.';
    if (r.fase === 'bevestigen') {
      tekst = (r.overLimiet ? `Let op: meer verwijderingen dan ${r.limietTekst}.\n` : '') +
        `${r.naar} wordt gelijkgetrokken met ${r.van}.\nTe verwijderen: ${r.weg ? stuks(r.weg) : 'geen'}.` +
        (r.weg && r.prullenbak ? `\nNaar de prullenbak (${PRULLENBAK}), terug te halen.` : '') + `\nDe bron blijft ongewijzigd.`;
      $('bevJa').textContent = r.overLimiet ? `Toch doorgaan: ${stuks(r.weg)} verwijderen` : r.weg ? 'Sync starten' : 'Starten';
      $('bevJa').className = (r.weg ? 'gevaar' : 'primary') + ' grow';
      if (r.overLimiet) soortKleur = 'warn';
    }
    if (r.fase === 'bezig' && s.huidig && s.huidig.length) tekst = 'Bezig met: ' + s.huidig.join(', ');
    tabTitel(r.fase === 'bezig' && s.totalBytes ? Math.round(pct) + '%' : titel + '…');
  } else {
    const ok = ['gelukt', 'klopt'].includes(r.status);
    const waarsch = r.status === 'waarschuwing';
    titel = waarsch ? 'Voltooid met een waarschuwing' : ok ? (r.soort === 'check' ? 'Check voltooid' : r.soort === 'proef' ? 'Dry run voltooid' : 'Voltooid')
      : r.status === 'verschillen' ? 'Check voltooid' : r.status === 'geweigerd' ? 'Niet gestart' : r.status === 'gestopt' ? 'Gestopt' : r.status === 'verlopen' ? 'Verlopen' : r.status === 'onbekend' ? 'Uitkomst onbekend' : r.status === 'fouten' ? 'Voltooid met fouten' : 'Mislukt';
    tekst = (r.uitleg || '') + (r.prullenbakMap && r.weg === undefined ? '' : '');
    soortKleur = ok ? 'ok' : r.status === 'verlopen' ? '' : (waarsch || r.status === 'verschillen' || r.status === 'gestopt' || r.status === 'onbekend' || r.status === 'fouten') ? 'warn' : 'bad';
    tabTitel(ok || waarsch ? '✓ ' + titel : r.status === 'verschillen' ? '! Verschillen' : '✕ ' + titel);
  }
  $('statusTitel').textContent = bezig && r.fase === 'bezig' && s.totalBytes ? titel + ' · ' + Math.round(pct) + '%' : titel;
  bericht($('statusMsg'), tekst, soortKleur);
  tekenSnelheid(r, bezig && r.fase === 'bezig');

  // lijsten: fouten en (na check of dry run) bestandsnamen
  let html = foutenHtml(r.fouten, (r.fouten || []).length, true);
  if (r.fase === 'bevestigen' && r.lijsten) {
    html += lijstHtml('Wordt verwijderd van het doel', r.lijsten.alleenDoel, true, r.lijsten.tel.alleenDoel);
  } else if (!bezig && r.lijsten) {
    const l = r.lijsten;
    html += lijstHtml('Nieuw of ontbreekt op het doel', l.nieuw, false) + lijstHtml('Gewijzigd', l.anders, false) +
      lijstHtml('Alleen op het doel' + (r.modus === 'sync' && r.soort !== 'check' ? ' (wordt verwijderd)' : ''), l.alleenDoel, r.modus === 'sync') + lijstHtml('Leesfouten', l.leesfouten, true);
  }
  const nu = $('lijsten'); const sleutel = html + '|' + (bezig ? '1' : '0');
  if (nu.dataset.sleutel !== sleutel) { nu.innerHTML = html; nu.dataset.sleutel = sleutel; }
}

/* snelheidsgrafiek: de gemeten snelheden van de lopende run, alleen in de pagina bewaard */
let snelheden = { id: '', punten: [] };
function tekenSnelheid(r, bezig) {
  const el = $('spark');
  if (snelheden.id !== r.id) snelheden = { id: r.id, punten: [] };
  if (bezig && r.stats && r.stats.speed != null) { snelheden.punten.push(r.stats.speed); if (snelheden.punten.length > 120) snelheden.punten.shift(); }
  const p = snelheden.punten;
  if (p.length < 4 || r.soort === 'check') { el.style.display = 'none'; return; }
  const max = Math.max(...p, 1);
  const xy = p.map((v, i) => [(i / (p.length - 1)) * 300, 34 - (v / max) * 32]);
  const lijn = xy.map(([x, y], i) => (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1)).join(' ');
  $('sparkLijn').setAttribute('d', lijn);
  $('sparkVlak').setAttribute('d', lijn + ' L300 36 L0 36 Z');
  el.style.display = '';
}

let vorigeActief = false;
async function pollRun() {
  try {
    const d = await api('api/sync/run');
    run = d.run || null;
    const bezig = actiefNu(run);
    toonRun();
    if (vorigeActief && !bezig) { await Promise.all([laadTaken(), logLaden()]); }
    vorigeActief = bezig;
  } catch (e) {
    if ($('statusCard').style.display !== 'none') bericht($('statusMsg'), e.message, 'warn');
  }
  clearTimeout(poller);
  poller = setTimeout(pollRun, (actiefNu(run) ? 1000 : 5000) * (document.hidden ? 6 : 1));   // op de achtergrond zes keer zo rustig
}
let laatsteBron = null;   // waarmee de laatste run is gestart, zodat na een dry run direct echt gestart kan worden
async function startRun(soort, bron) {
  if (actiefNu(run)) { meld('Er is al een taak actief. Wacht tot deze klaar is of stop de taak.', 'warn'); return; }
  const taak = bron.id ? { soort, id: bron.id } : { soort, taak: bron };
  if (!bron.id) {
    const pf = padFout(bron.vanPad, 'Bron') || padFout(bron.naarPad, 'Doel');
    if (pf) { meld(pf, 'bad'); return; }
  }
  meld('');
  try {
    zetKnoppen(true);
    const d = await api('api/sync/start', taak);
    run = d.run; gesloten = ''; vorigeActief = true; laatsteBron = { runId: d.run.id, bron };
    toonRun();
    clearTimeout(poller); poller = setTimeout(pollRun, 600);
  } catch (e) {
    zetKnoppen(false);
    meld(e.message, 'bad');
  }
}

/* ---------- Taken ---------- */
let taken = [];
async function laadTaken() {
  try {
    const d = await api('api/sync/taken');
    taken = d.taken || []; serverTz = d.tz || serverTz;
    toonTaken();
  } catch (e) {
    $('takenCard').style.display = 'block';
    bericht($('takenMsg'), 'De takenlijst kon niet worden gelezen: ' + e.message, 'bad');
  }
}
function laatstTekst(t) {
  if (!t.laatst) return { tekst: 'Nog niet gedraaid', soort: '' };
  const { tijd, klaar, status } = t.laatst;
  if (status === 'bezig') return { tekst: 'Gestart ' + geleden(tijd), soort: '' };
  if (status === 'gelukt') return { tekst: 'Laatst: ' + geleden(klaar || tijd) + ' · gelukt', soort: 'ok' };
  if (status === 'waarschuwing') return { tekst: 'Laatst: ' + geleden(klaar || tijd) + ' · gelukt met een waarschuwing', soort: '' };
  if (status === 'fouten') return { tekst: 'Laatst: ' + geleden(klaar || tijd) + ' · met fouten', soort: 'bad' };
  if (status === 'onbekend') return { tekst: 'Laatst: ' + geleden(klaar || tijd) + ' · uitkomst onbekend', soort: '' };
  if (status === 'geweigerd') return { tekst: 'Laatst: ' + geleden(klaar || tijd) + ' · niet gestart', soort: 'bad' };
  if (status === 'verlopen') return { tekst: 'Laatst: ' + geleden(klaar || tijd) + ' · niet bevestigd', soort: '' };
  return { tekst: 'Laatst: ' + geleden(klaar || tijd) + ' · mislukt of gestopt', soort: 'bad' };
}
function checkTekst(t) {
  const c = t.laatsteCheck;
  if (!c) return null;
  const [soort, woord] = { klopt: ['ok', 'in orde'], verschillen: ['bad', 'verschillen'], gestopt: ['', 'gestopt'], geweigerd: ['bad', 'niet gestart'] }[c.status] || ['bad', 'mislukt'];
  return { tekst: 'Check: ' + geleden(c.klaar || c.tijd) + ' · ' + woord, soort };
}
function planTekst(t) {
  const p = t.plan;
  if (!p || p.aan !== true) return '';
  const dagen = DAGVOLGORDE.filter(d => (p.dagen || []).includes(d));
  const wanneerTxt = dagen.length === 7 ? `elke dag ${p.tijd}` : `${dagen.map(d => DAGNAMEN[d]).join(' ')} ${p.tijd}`;
  return `${p.actie === 'check' ? 'Check ingepland' : 'Ingepland'}: ${wanneerTxt}` + (t.volgende ? ` · volgende ${vooruit(t.volgende)}` : '');
}
const ICOON = {
  schijf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 14h18"/><circle cx="17" cy="17" r="0.8" fill="currentColor"/></svg>',
  wolk: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 19a4.5 4.5 0 1 0-1.4-8.8A6 6 0 0 0 4.5 12.5 3.5 3.5 0 0 0 6 19z"/></svg>',
};
function plekHtml(locPad, sub) {
  const loc = locaties.find(l => l.pad === locPad);
  const naam = loc ? loc.kort : locPad;
  const info = locPad.endsWith(':') ? remoteInfo[locPad.slice(0, -1)] : null;
  const icoon = locPad.endsWith(':') ? (info ? dienstIcoon(info.type, info) : ICOON.wolk) : ICOON.schijf;
  return `<span class="plek">${icoon}<span>${esc(naam)}${sub ? ' <small>/ ' + esc(sub) + '</small>' : ''}</span></span>`;
}
let bewerkId = null;
function toonTaken() {
  $('takenCard').style.display = 'block';
  toonTegels();
  $('taken').innerHTML = !taken.length ? '<p class="hint">Nog geen taken. Voeg er een toe met de plusknop.</p>' : taken.map((t, i) => {
    const van = locaties.find(l => l.pad === t.vanLoc), naar = locaties.find(l => l.pad === t.naarLoc);
    const pad = (van ? volledig(van, t.vanPad) : t.vanLoc) + '  →  ' + (naar ? volledig(naar, t.naarPad) : t.naarLoc);
    const plan = planTekst(t);
    return `<div class="task${t.id === bewerkId ? ' bewerken' : ''}">
      <div class="info">
        <div class="naam">${esc(t.naam)}<span class="tag">${t.modus === 'sync' ? 'sync' : 'kopiëren'}</span></div>
        <div class="route">${plekHtml(t.vanLoc, t.vanPad)}<span class="pijl">→</span>${plekHtml(t.naarLoc, t.naarPad)}</div>
        <div class="pad" title="${esc(pad)}">${getal(t.transfers, STANDAARD.transfers)}/${getal(t.checkers, STANDAARD.checkers)} transfers/checkers${t.modus === 'sync' ? ' · max ' + limiet(t.maxWeg, STANDAARD.maxWeg) + ' weg' : ''}${t.modus === 'sync' && t.maxWegPct ? ' · max ' + t.maxWegPct + '%' : ''}${t.prullenbak !== false ? ' · prullenbak' : ''}${t.bwMBs ? ' · max ' + t.bwMBs + ' MB/s' : ''}${t.controleer ? ' · controle' : ''}</div>
        ${plan ? `<div class="volgende">${esc(plan)}</div>` : ''}
        <div class="laatst ${laatstTekst(t).soort}">${esc(laatstTekst(t).tekst)}</div>
        ${checkTekst(t) ? `<div class="laatst ${checkTekst(t).soort}">${esc(checkTekst(t).tekst)}</div>` : ''}
      </div>
      <div class="rechts">
        <div class="knoppen">
          <button class="small" data-run="check" data-i="${i}">Check</button>
          <button class="small" data-run="proef" data-i="${i}">Dry run</button>
          <button class="small primary" data-run="start" data-i="${i}">Start</button>
        </div>
        <div class="links">
          <button data-dup="${i}" title="Dupliceren" aria-label="Taak dupliceren"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg></button>
          <button data-edit="${i}" title="Bewerken" aria-label="Taak bewerken"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg></button>
          <button class="weg" data-del="${i}" title="Verwijderen" aria-label="Taak verwijderen"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg></button>
        </div>
      </div>
    </div>`;
  }).join('');
  $('taken').querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => bewerk(taken[b.dataset.edit])));
  $('taken').querySelectorAll('[data-dup]').forEach(b => b.addEventListener('click', () => dupliceer(taken[b.dataset.dup])));
  $('taken').querySelectorAll('[data-run]').forEach(b => b.addEventListener('click', () => startRun(b.dataset.run, taken[b.dataset.i])));
  $('taken').querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async () => {
    const t = taken[b.dataset.del];
    if (!await vraag('Taak verwijderen?', `De taak "${t.naam}" wordt verwijderd.\nEr worden geen bestanden verwijderd.`, 'Verwijderen', true)) return;
    if (t.id === bewerkId) sluitFormulier();
    try { await api('api/sync/taak/weg', { id: t.id }); await laadTaken(); }
    catch (e) { meld('Verwijderen lukte niet: ' + e.message, 'bad'); }
  }));
  zetKnoppen(actiefNu(run));
  if ($('formInhoud').style.display !== 'none' && !bewerkId && !formHandmatigOpen) sluitFormulier();
}

/* ---------- Formulier ---------- */
let formHandmatigOpen = false;
function taakUitFormulier() {
  return {
    vanLoc: locaties[$('vanLoc').value].pad, vanPad: schoonPad($('vanPad').value),
    naarLoc: locaties[$('naarLoc').value].pad, naarPad: schoonPad($('naarPad').value),
    modus,
    transfers: getal($('transfers').value, STANDAARD.transfers),
    checkers: getal($('checkers').value, STANDAARD.checkers),
    maxWeg: limiet($('maxWeg').value, STANDAARD.maxWeg),
    maxWegPct: begrens($('maxWegPct').value, 0, 100, 0),
    bwMBs: begrens($('bwMBs').value, 0, 1000, 0), bwNacht: $('bwNacht').checked,
    controleer: $('controleer').checked,
    metadata: $('metadata').checked,
    meldGelukt: $('meldGelukt').checked,
    prullenbak: $('prullenbak').checked,
    plan: planUitFormulier(),
  };
}
function openFormulier(handmatig) { formHandmatigOpen = !!handmatig; $('formCard').style.display = ''; $('formInhoud').style.display = ''; }
function sluitFormulier() {
  bewerkId = null; formHandmatigOpen = false; $('metadata').checked = true; zetOpties(false);
  $('formTitel').textContent = 'Nieuwe taak'; $('opslaanBtn').textContent = 'Opslaan'; $('annuleerBtn').style.display = 'none';
  bericht($('formMsg'), '');
  $('formInhoud').style.display = 'none'; $('formCard').style.display = 'none';
  document.querySelectorAll('.task.bewerken').forEach(el => el.classList.remove('bewerken'));
}
function vulFormulier(t) {
  const vi = locaties.findIndex(l => l.pad === t.vanLoc), ni = locaties.findIndex(l => l.pad === t.naarLoc);
  if (vi > -1) $('vanLoc').value = String(vi);
  if (ni > -1) { $('naarLoc').value = String(ni); $('naarLoc').dataset.gekozen = '1'; }
  $('vanPad').value = t.vanPad || ''; $('naarPad').value = t.naarPad || '';
  $('vanLijst').classList.remove('open'); $('naarLijst').classList.remove('open');
  zetModus(t.modus === 'sync' ? 'sync' : 'copy');
  $('transfers').value = getal(t.transfers, STANDAARD.transfers);
  $('checkers').value = getal(t.checkers, STANDAARD.checkers);
  $('maxWeg').value = limiet(t.maxWeg, STANDAARD.maxWeg);
  $('maxWegPct').value = begrens(t.maxWegPct, 0, 100, 0);
  $('bwMBs').value = begrens(t.bwMBs, 0, 1000, 0); $('bwNacht').checked = t.bwNacht === true; zetBwVak();
  $('controleer').checked = t.controleer === true;
  $('metadata').checked = t.metadata === true;
  $('meldGelukt').checked = t.meldGelukt === true;
  $('prullenbak').checked = t.prullenbak !== false;
  zetPlanFormulier(t.plan);
  $('taakNaam').value = t.naam || '';
}
function bewerk(t) {
  bewerkId = t.id; vulFormulier(t); openFormulier(true);
  $('formTitel').textContent = 'Taak bewerken'; $('opslaanBtn').textContent = 'Wijzigingen opslaan'; $('annuleerBtn').style.display = '';
  bericht($('formMsg'), ''); toonTaken();
  $('formCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function dupliceer(t) {
  bewerkId = null; vulFormulier({ ...t, naam: t.naam + ' (kopie)', plan: { ...(t.plan || {}), aan: false } }); openFormulier(true);
  $('formTitel').textContent = 'Nieuwe taak (kopie)'; $('opslaanBtn').textContent = 'Opslaan'; $('annuleerBtn').style.display = '';
  bericht($('formMsg'), 'Kopie van een taak. De planning staat uit.', '');
  $('formCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
async function opslaan() {
  const naam = $('taakNaam').value.trim();
  if (!naam) { meld('Geef de taak eerst een naam.', 'warn'); return; }
  const gegevens = { naam, ...taakUitFormulier() };
  const pf = padFout(gegevens.vanPad, 'Bron') || padFout(gegevens.naarPad, 'Doel');
  if (pf) { meld(pf, 'bad'); return; }
  if (gegevens.plan.aan && !gegevens.plan.dagen.length) { meld('Kies minstens één dag voor de planning.', 'warn'); return; }
  const wasBewerken = !!bewerkId;
  try {
    await api('api/sync/taak', { id: bewerkId || undefined, taak: gegevens });
    $('taakNaam').value = '';
    sluitFormulier();
    await laadTaken();
    meld(wasBewerken ? 'Wijzigingen opgeslagen.' : 'Taak opgeslagen.', 'ok');
  } catch (e) { meld('Opslaan lukte niet: ' + e.message, 'bad'); }
}

/* ---------- Logboek ---------- */
let logboek = [];
const LOGSTATUS = {
  gelukt: ['ok', 'gelukt'], waarschuwing: ['warn', 'waarschuwing'], mislukt: ['bad', 'mislukt'], gestopt: ['warn', 'gestopt'], verlopen: ['', 'verlopen · niet bevestigd'], fouten: ['warn', 'met fouten'],
  geweigerd: ['bad', 'niet gestart'], onbekend: ['', 'uitkomst onbekend'], klopt: ['ok', 'in orde'], verschillen: ['warn', 'verschillen'],
};
async function logLaden() {
  try { logboek = (await api('api/sync/log')).log || []; } catch (e) { logboek = []; }
  toonLog();
}
function toonLog() {
  const el = $('log');
  $('logActies').style.display = logboek.length ? 'flex' : 'none';
  if (!logboek.length) { el.innerHTML = '<p class="hint">Nog geen runs.</p>'; return; }
  el.innerHTML = logboek.map(r => {
    const [kleur, woord] = LOGSTATUS[r.status] || ['', r.status];
    let samenvatting = woord;
    if (/^(kopiëren|sync|terugzetten)/.test(r.soort) && r.status !== 'geweigerd' && r.status !== 'verlopen') samenvatting += ` · ${stuks(r.bestanden || 0)} ${r.soort === 'terugzetten' ? 'teruggezet' : 'overgezet'}` + (r.soort === 'sync' && r.weg ? `, ${r.weg} weg` : '');
    const soortNaam = { 'dry run': 'Dry run', check: 'Check', controle: 'Check', sync: 'Sync', opruimen: 'Opruimen' }[r.soort] || (r.soort ? r.soort.charAt(0).toUpperCase() + r.soort.slice(1) : 'Kopiëren');
    let inhoud = `${esc(soortNaam)}: ${esc(r.van || '')}${r.naar ? ' → ' + esc(r.naar) : ''}`;
    if (r.bytes && !/^check/.test(r.soort)) inhoud += `<br>${grootte(r.bytes)} ${r.soort === 'terugzetten' ? 'teruggezet' : 'overgezet'}` + (r.duur ? ` in ${duurMs(r.duur)}` : '');
    if (r.prullenbak) inhoud += `<br>Prullenbak: ${esc(r.prullenbak)}`;
    if (r.uitleg) inhoud += `<br>${esc(r.uitleg)}`;
    const fouten = foutenHtml(r.fouten, (r.fouten || []).length, false);
    return `<details class="logregel">
      <summary><span class="stip ${kleur}"></span><span class="wat"><span class="wanneer">${esc(wanneer(r.tijd))}</span> · ${esc(r.taak || 'Losse taak')}<small class="status ${kleur}">${esc(samenvatting)}</small></span></summary>
      <div class="inhoud">${inhoud}${fouten ? '<div class="lijsten">' + fouten + '</div>' : ''}</div>
    </details>`;
  }).join('');
}
async function logWissen() {
  if (!await vraag('Logboek wissen?', `Alle ${logboek.length} regels uit het logboek worden verwijderd.\nJe taken, instellingen en bestanden blijven ongewijzigd.`, 'Wissen', true)) return;
  try { await api('api/sync/log/wis', {}); logboek = []; toonLog(); bericht($('logMsg'), 'Logboek gewist.', 'ok'); }
  catch (e) { bericht($('logMsg'), 'Wissen mislukt: ' + e.message, 'bad'); }
}

/* ---------- Instellingen: prullenbak ---------- */
function instUitFormulier() { return { prullenbakDagen: begrens($('prullenbakDagen').value, 0, 3650, 0) }; }
async function laadInstellingen() {
  try {
    $('prullenbakDagen').value = (await api('api/sync/instellingen')).instellingen.prullenbakDagen;
  } catch (e) { bericht($('instMsg'), 'Instellingen konden niet worden gelezen: ' + e.message, 'bad'); }
  laadBak();
}
const datumTijd = ms => new Date(ms).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' }) + ' ' + new Date(ms).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
async function laadBak() {
  const el = $('bakInfo');
  const open = new Set([...el.querySelectorAll('details[open]')].map(d => d.dataset.plek));
  try {
    const l = (await api('api/sync/prullenbak')).prullenbak || [];
    if (!l.length) { el.textContent = 'De prullenbak is leeg.'; return; }
    el.innerHTML = l.map(p => `<details class="bakplek" data-plek="${esc(p.plek)}"${open.has(p.plek) ? ' open' : ''}><summary>${esc(p.naam)} <small>${p.mappen.length} ${p.mappen.length === 1 ? 'map' : 'mappen'}</small></summary><ul>` +
      p.mappen.map(m => `<li><span>${esc(datumTijd(m.tijd))}</span><button type="button" class="small" data-terug="${esc(m.naam)}" data-plek="${esc(p.plek)}" data-naam="${esc(p.naam)}" data-tijd="${m.tijd}">Terugzetten</button></li>`).join('') + '</ul></details>').join('');
  } catch (e) { el.textContent = ''; }
}
async function zetTerug(k) {
  const { terug: map, plek, naam, tijd } = k.dataset;
  const msg = $('bakMsg'); bericht(msg, '');
  if (actiefNu(run)) { bericht(msg, 'Er is een taak actief. Probeer het later opnieuw.', 'warn'); return; }
  k.disabled = true;
  try {
    let inhoud = 'de bestanden';
    try { bericht(msg, 'Inhoud tellen…'); const g = await api('api/sync/prullenbak/grootte?' + new URLSearchParams({ plek, map })); inhoud = `${stuks(g.aantal)} (${grootte(g.bytes)})`; } catch (e) { /* aantal is extra */ }
    bericht(msg, '');
    if (!await vraag('Terugzetten?', `Terug naar de oude plek op ${naam}: ${inhoud} uit de prullenbakmap van ${datumTijd(Number(tijd))}.\n\nBestaande bestanden worden niet overschreven. De prullenbak blijft ongewijzigd.`, 'Terugzetten')) return;
    const d = await api('api/sync/prullenbak/terugzetten', { plek, map });
    run = d.run; gesloten = ''; vorigeActief = true; toonRun();
    clearTimeout(poller); poller = setTimeout(pollRun, 600);
    $('statusCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) { bericht(msg, 'Terugzetten lukte niet: ' + e.message, 'bad'); }
  finally { k.disabled = false; }
}

/* ---------- Instellingen: reservekopie ---------- */
async function maakKopie() {
  const msg = $('kopieMsg'); bericht(msg, '');
  try {
    const k = await api('api/sync/reservekopie');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(k, null, 2)], { type: 'application/json' }));
    a.download = `shield-reservekopie-${new Date().toLocaleDateString('sv-SE')}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    bericht(msg, `Reservekopie gemaakt: ${k.taken.length} ${k.taken.length === 1 ? 'taak' : 'taken'}.`, 'ok');
  } catch (e) { bericht(msg, 'Downloaden lukte niet: ' + e.message, 'bad'); }
}
async function kopieTerug() {
  const veld = $('kopieBestand'), f = veld.files[0], msg = $('kopieMsg');
  veld.value = '';
  if (!f) return;
  bericht(msg, '');
  try {
    if (f.size > 900000) throw new Error('Dit bestand is te groot voor een reservekopie.');
    let k; try { k = JSON.parse(await f.text()); } catch (e) { throw new Error('Het bestand is niet leesbaar.'); }
    if (!k || k.soort !== 'shield-reservekopie' || !Array.isArray(k.taken)) throw new Error('Dit is geen reservekopie van Shield.');
    const dagen = Number(k.instellingen && k.instellingen.prullenbakDagen) || 0;
    if (!await vraag('Reservekopie terugzetten?', `${k.taken.length} ${k.taken.length === 1 ? 'taak' : 'taken'} uit ${f.name}.\n\nTaken die al bestaan worden bijgewerkt, andere blijven staan. Alle teruggezette taken krijgen de planning uit.\nPrullenbak automatisch opruimen wordt: ${dagen ? 'na ' + dagen + ' dagen' : 'uit'}.`, 'Terugzetten')) return;
    const r = await api('api/sync/reservekopie', { kopie: k });
    sluitFormulier(); await laadTaken(); await laadInstellingen();
    bericht(msg, `Teruggezet: ${r.toegevoegd} toegevoegd, ${r.bijgewerkt} bijgewerkt. Zet de planning per taak weer aan.`, 'ok');
  } catch (e) { bericht(msg, 'Terugzetten lukte niet: ' + e.message, 'bad'); }
}
async function opslaanInst() {
  bericht($('instMsg'), '');
  try {
    $('prullenbakDagen').value = (await api('api/sync/instellingen', instUitFormulier())).instellingen.prullenbakDagen;
    bericht($('instMsg'), 'Instellingen opgeslagen.', 'ok');
  } catch (e) { bericht($('instMsg'), 'Opslaan lukte niet: ' + e.message, 'bad'); }
}
async function bakNu() {
  const dagen = begrens($('prullenbakDagen').value, 0, 3650, 0);
  if (dagen < 7) { bericht($('instMsg'), 'Vul minimaal 7 dagen in.', 'warn'); return; }
  if (actiefNu(run)) { bericht($('instMsg'), 'Er is een taak actief. Probeer het later opnieuw.', 'warn'); return; }
  if (!await vraag('Prullenbak opruimen?', `Prullenbakmappen ouder dan ${dagen} dagen worden definitief verwijderd, op alle locaties.`, 'Opruimen', true)) return;
  try {
    const l = (await api('api/sync/prullenbak')).prullenbak || [];
    let weg = 0, mis = 0;
    for (const p of l) { const r = await api('api/sync/prullenbak/opruim', { plek: p.plek, dagen }); weg += r.verwijderd || 0; mis += (r.fouten || []).length; }
    bericht($('instMsg'), `${weg} prullenbakmap${weg === 1 ? '' : 'pen'} verwijderd${mis ? `, ${mis} mislukt` : ''}.`, mis ? 'warn' : 'ok');
    laadBak(); logLaden();
  } catch (e) { bericht($('instMsg'), 'Opruimen lukte niet: ' + e.message, 'bad'); }
}

/* ---------- Prullenbak opruimen ---------- */
async function laadVersie() {
  let nu = null;
  try {
    const r = await api('api/versie');
    nu = r.rclone; $('appNu').textContent = r.app || '-';
    $('versieNu').textContent = nu || 'onbekend'; $('appNu2').textContent = r.app || '-';
  } catch (e) { $('versieNu').textContent = 'onbekend'; }
  const m = $('versieMsg');
  const tonen = (klasse, tekst) => { m.className = klasse; m.textContent = tekst; $('versieScheiding').style.display = tekst ? '' : 'none'; };
  tonen('', '');
  if (!nu) return;
  let nieuw = null;
  const bewaard = opslagLees('shield_nieuwste', null);
  if (bewaard && bewaard.versie && Date.now() - bewaard.tijd < 6 * 3600 * 1000) nieuw = bewaard.versie;
  else {
    try {
      const r = await fetch('https://api.github.com/repos/rclone/rclone/releases/latest', { credentials: 'omit' });
      if (r.ok) { const data = await r.json(); if (data && data.tag_name) { nieuw = data.tag_name; opslagSchrijf('shield_nieuwste', { versie: nieuw, tijd: Date.now() }); } }
    } catch (e) { /* geen verbinding met GitHub */ }
    if (!nieuw && bewaard && bewaard.versie) nieuw = bewaard.versie;
  }
  if (!nieuw) return;
  if (nu === nieuw) tonen('ok', 'actueel'); else tonen('warn', nieuw + ' beschikbaar');
}

/* ---------- Dag- en nachtmodus, info-knopjes ---------- */
function zetThema(t) {
  if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t); else document.documentElement.removeAttribute('data-theme');
  document.querySelectorAll('#thema button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  opslagSchrijf('shield_thema', t);
}
function sluitInfo(id) {
  const box = $(id); if (box) box.classList.remove('open');
  document.querySelectorAll(`.infoknop[data-info="${id}"]`).forEach(b => b.setAttribute('aria-expanded', 'false'));
}
document.addEventListener('click', e => {
  const b = e.target.closest('.infoknop');
  if (!b) return;
  e.preventDefault();
  const box = $(b.dataset.info); if (!box) return;
  const open = !box.classList.contains('open');
  box.classList.toggle('open', open);
  b.setAttribute('aria-expanded', String(open));
});

/* ---------- Meldingen (balk, push, getal op het pictogram) ---------- */
const PUSH_OK = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const STANDALONE = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
const getoondeMeldingen = new Map();   // id -> melding, zolang de pagina open is
function wisBadge() { try { if (navigator.clearAppBadge) navigator.clearAppBadge(); } catch { /* niet ondersteund */ } }
function tekenMeldingen() {
  const b = $('meldBalk'); const l = [...getoondeMeldingen.values()].sort((x, y) => y.id - x.id);
  if (!l.length) { b.style.display = 'none'; b.innerHTML = ''; return; }
  b.style.display = '';
  b.innerHTML = l.map(m => `<div class="meld ${m.soort === 'bad' ? 'bad' : m.soort === 'warn' ? 'warn' : ''}"><div><b>${esc(m.titel)}</b>${m.tekst ? `<span>${esc(m.tekst)}</span>` : ''}<small>${esc(wanneer(m.tijd))}</small></div><button class="small" data-sluit="${m.id}" aria-label="Melding sluiten">Sluiten</button></div>`).join('');
  b.querySelectorAll('[data-sluit]').forEach(k => k.addEventListener('click', () => { getoondeMeldingen.delete(Number(k.dataset.sluit)); tekenMeldingen(); }));
}
async function laadMeldingen() {
  let d; try { d = await api('api/push/status'); } catch { return; }
  for (const m of d.meldingen) if (!m.gelezen) getoondeMeldingen.set(m.id, m);
  tekenMeldingen();
  if (d.ongelezen) { try { await api('api/push/gelezen', {}); } catch { /* volgende keer */ } }
  wisBadge();
}
function b64uBytes(s) { const p = '='.repeat((4 - s.length % 4) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, c => c.charCodeAt(0)); }
async function pushStatus() {
  const t = $('pushTekst'), knoppen = { aan: $('pushAan'), test: $('pushTest'), uit: $('pushUit') };
  Object.values(knoppen).forEach(k => { k.style.display = 'none'; });
  if (!PUSH_OK) { t.textContent = IOS && !STANDALONE ? 'Op iPhone en iPad werken meldingen alleen vanaf het beginscherm: eerst toevoegen via Deel › Zet op beginscherm, daarna vanaf daar openen.' : 'Deze browser ondersteunt geen meldingen.'; return; }
  if (Notification.permission === 'denied') { t.textContent = 'Meldingen zijn geblokkeerd. Toestaan kan in de instellingen van de browser of het apparaat.'; return; }
  let sub = null; try { sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); } catch { /* geen */ }
  if (sub) { t.textContent = 'Meldingen staan aan op dit apparaat: bij een probleem of verschillen in een geplande run, en bij taken met "Melding bij gelukt".'; knoppen.test.style.display = ''; knoppen.uit.style.display = ''; }
  else { t.textContent = 'Melding bij een probleem of verschillen in een geplande run, en bij taken met "Melding bij gelukt". Berichten gaan versleuteld via de pushdienst van Apple of Google.'; knoppen.aan.style.display = ''; }
}
async function pushAanzetten() {
  const m = $('pushMsg'); bericht(m, '');
  try {
    if (await Notification.requestPermission() !== 'granted') { bericht(m, 'Toestemming niet gegeven.', 'warn'); return pushStatus(); }
    const st = await api('api/push/status'); const reg = await navigator.serviceWorker.ready;
    const oud = await reg.pushManager.getSubscription(); if (oud) await oud.unsubscribe();
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uBytes(st.publiek) });
    await api('api/push/abonneer', { abonnement: sub.toJSON() });
    bericht(m, 'Meldingen staan aan. Controleren kan met een testmelding.', 'ok');
  } catch (e) { bericht(m, 'Aanzetten mislukt: ' + e.message, 'bad'); }
  pushStatus();
}
async function pushUitzetten() {
  const m = $('pushMsg'); bericht(m, '');
  try {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) { const ep = sub.endpoint; await sub.unsubscribe(); await api('api/push/afmelden', { endpoint: ep }); }
    wisBadge(); bericht(m, 'Meldingen staan uit op dit apparaat.', 'ok');
  } catch (e) { bericht(m, 'Uitzetten mislukt: ' + e.message, 'bad'); }
  pushStatus();
}
async function pushTest() { try { await api('api/push/test', {}); bericht($('pushMsg'), 'Testmelding verstuurd.', 'ok'); } catch (e) { bericht($('pushMsg'), 'Versturen mislukt: ' + e.message, 'bad'); } }
function startMeldingen() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  $('pushAan').addEventListener('click', pushAanzetten); $('pushUit').addEventListener('click', pushUitzetten); $('pushTest').addEventListener('click', pushTest);
  laadMeldingen();
}

/* ---------- Start ---------- */
/* ---------- Weergaven (zijbalk) ---------- */
const VIEWS = ['overzicht', 'taken', 'logboek', 'instellingen'];
let huidigeView = '';
function zetView() {
  const h = (location.hash || '').slice(1);
  const v = VIEWS.includes(h) ? h : 'overzicht';
  VIEWS.forEach(n => $('v-' + n).classList.toggle('aan', n === v));
  if (v === huidigeView) return;
  huidigeView = v;
  tabTitel(v === 'overzicht' ? '' : v[0].toUpperCase() + v.slice(1));
  if (v === 'logboek') { bericht($('logMsg'), ''); logLaden(); }
  if (v === 'instellingen') { laadInstellingen(); pushStatus(); }
  window.scrollTo(0, 0);
}
async function init() {
  $('uitlogBtn').addEventListener('click', async () => { try { await api('api/uitloggen', {}); } catch (e) { /* herladen toont de inlogpagina */ } location.reload(); });
  zetThema(opslagLees('shield_thema', 'auto'));
  document.querySelectorAll('#thema button').forEach(b => b.addEventListener('click', () => zetThema(b.dataset.t)));
  laadVersie();
  zetModus('copy'); zetPlanFormulier(null);
  try { await laadLocaties(); } catch (e) { meld(e.message, 'bad'); $('remotesLijst').innerHTML = `<p class="hint">${esc(e.message)}</p>`; }
  toonRemotes();
  await laadTaken();
  logLaden();

  $('logWisBtn').addEventListener('click', logWissen);
  window.addEventListener('hashchange', zetView); zetView();
  startMeldingen();
  $('instOpslaan').addEventListener('click', opslaanInst); $('bakNu').addEventListener('click', bakNu);
  $('bakInfo').addEventListener('click', e => { const k = e.target.closest('[data-terug]'); if (k) zetTerug(k); });
  $('kopieMaak').addEventListener('click', maakKopie);
  $('kopieKies').addEventListener('click', () => $('kopieBestand').click());
  $('kopieBestand').addEventListener('change', kopieTerug);
  document.querySelectorAll('#planActie button').forEach(b => b.addEventListener('click', () => { zetPlanActie(b.dataset.a); planHint(); }));
  $('vanBlader').addEventListener('click', () => blader('van'));
  $('naarBlader').addEventListener('click', () => blader('naar'));
  $('vanLoc').addEventListener('change', () => { $('vanPad').value = ''; $('vanLijst').classList.remove('open'); });
  $('naarLoc').addEventListener('change', () => { $('naarPad').value = ''; $('naarLijst').classList.remove('open'); $('naarLoc').dataset.gekozen = '1'; });
  document.querySelectorAll('#modus button').forEach(b => b.addEventListener('click', () => zetModus(b.dataset.m)));
  $('planAan').addEventListener('change', () => { $('planDetail').style.display = $('planAan').checked ? '' : 'none'; if ($('planAan').checked && modus === 'sync' && planActie === 'start') $('prullenbak').checked = true; planHint(); });
  $('maxWeg').addEventListener('input', planHint);
  document.querySelectorAll('[data-stap="maxWeg"]').forEach(b => b.addEventListener('click', planHint));
  $('planTijd').addEventListener('input', planHint);
  document.querySelectorAll('#planDagen input').forEach(b => b.addEventListener('change', planHint));
  $('optiesBtn').addEventListener('click', () => zetOpties($('meerOpties').style.display === 'none'));
  $('testBtn').addEventListener('click', () => startRun('proef', taakUitFormulier()));
  $('checkBtn').addEventListener('click', () => startRun('check', taakUitFormulier()));
  $('startBtn').addEventListener('click', () => startRun('start', taakUitFormulier()));
  $('opslaanBtn').addEventListener('click', opslaan);
  $('nieuwBtn').addEventListener('click', () => {
    bewerkId = null; openFormulier(true);
    $('formTitel').textContent = 'Nieuwe taak'; $('opslaanBtn').textContent = 'Opslaan'; $('annuleerBtn').style.display = 'none';
    $('taakNaam').value = ''; $('meldGelukt').checked = false; zetPlanFormulier(null); zetOpties(false);
    bericht($('takenMsg'), '');
    $('formCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('formSluit').addEventListener('click', sluitFormulier);
  $('annuleerBtn').addEventListener('click', sluitFormulier);
  document.querySelectorAll('[data-stap]').forEach(b => b.addEventListener('click', () => {
    const veld = $(b.dataset.stap), d = parseInt(b.dataset.d, 10);
    const grens = STAPGRENS[b.dataset.stap] || [1, 64];
    veld.value = Math.min(grens[1], Math.max(grens[0], (parseInt(veld.value, 10) || 0) + d));
    if (b.dataset.stap === 'bwMBs') zetBwVak();
  }));
  $('bwMBs').addEventListener('input', zetBwVak);
  $('stopBtn').addEventListener('click', async () => {
    if (!actiefNu(run)) return;
    try { await api('api/sync/stop', { id: run.id }); } catch (e) { bericht($('statusMsg'), 'Stoppen lukte niet: ' + e.message, 'bad'); }
  });
  const bevestig = ja => async () => {
    try { await api('api/sync/bevestig', { id: run.id, ja }); } catch (e) { bericht($('statusMsg'), e.message, 'bad'); }
    pollRun();
  };
  $('bevJa').addEventListener('click', bevestig(true));
  $('bevNee').addEventListener('click', bevestig(false));
  $('startNaBtn').addEventListener('click', () => {
    if (!run) return;
    const bron = run.taakId ? { id: run.taakId } : laatsteBron && laatsteBron.runId === run.id ? laatsteBron.bron : null;
    if (bron) startRun('start', bron);
  });
  $('sluitBtn').addEventListener('click', () => {
    if (run) { gesloten = run.id; opslagSchrijf('shield_run_gesloten', gesloten); }
    $('statusCard').style.display = 'none'; $('lijsten').innerHTML = ''; $('lijsten').dataset.sleutel = ''; tabTitel('');
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { clearTimeout(poller); pollRun(); laadMeldingen(); } });   // weer in beeld: direct bijwerken
  pollRun();
  setInterval(() => { if (!actiefNu(run)) laadTaken(); }, 60000);   // volgende geplande run en "laatst gedraaid" actueel houden
}
init();
