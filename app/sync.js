'use strict';
/* =============================================================
 * Shield: het synchronisatiedeel.
 *
 * rclone draait in dezelfde container (rclone rcd) en is alleen
 * van binnenuit bereikbaar. Deze module praat ermee en
 * bewaakt zelf alle veiligheid, zodat de pagina niets kan omzeilen:
 *  - lokale schijven komen uit de koppelingen van de container
 *    (/mnt/<naam>); alleen-lezen gekoppeld = nooit een doel;
 *  - een lokale schijf die leeg is, geldt als niet aangekoppeld;
 *  - een bronmap die niet bestaat, wordt geweigerd;
 *  - bron en doel mogen niet hetzelfde zijn of in elkaar liggen;
 *  - sync telt eerst stil hoeveel er verwijderd zou worden (rem) en
 *    wacht op bevestiging; rclone krijgt ook zelf --max-delete mee;
 *  - een ingeplande sync (zonder bevestiging) mag alleen met prullenbak
 *    aan, na een goede dry run van precies deze taak, en stopt zonder
 *    iets te wijzigen zodra hij meer zou verwijderen dan de limiet
 *    (staat de limiet uit, dan gelden de andere eisen nog steeds);
 *  - prullenbak: wat op het doel verwijderd of overschreven wordt,
 *    gaat naar _rclone-prullenbak/<datum_tijd>/ (--backup-dir);
 *  - er loopt altijd maar één synctaak tegelijk.
 * ============================================================= */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const KOPPELMAP = '/mnt';
const PRULLENBAK = '_rclone-prullenbak';
const UITSLUITEN = [
  '.rclone-doel',
  '.DS_Store', '._*', 'Thumbs.db', 'desktop.ini',   // rommel van Mac en Windows
  '.sync/**',                                         // map .sync op de Data-schijf
  '/' + PRULLENBAK + '/**',                           // de sync-prullenbak zelf
  '/.prullenbak/**',                                  // een eventuele prullenbak van een bestandsbeheerder
  '*.fm-deel',                                        // half gekopieerde of geüploade bestanden
];
// Symlinks gaan mee in elke back-up: start.sh zet RCLONE_LINKS aan. Op een lokale schijf blijven het
// symlinks, in cloudopslag worden het tekstbestandjes (.rclonelink) waar bij het terugzetten weer symlinks
// van worden gemaakt. Een schijf met een van deze bestandssystemen kan geen symlinks bewaren; als doel
// slaan we ze daar over, met een filter (rclone onthoudt per map of symlinks aan staan, dus niet per taak te wisselen).
const LINK_EXT = '.rclonelink';
const ZONDER_LINKS = ['exfat', 'vfat', 'msdos', 'cifs', 'smb3'];
const filterVoor = doel => ({ ExcludeRule: doel.zonderLinks ? [...UITSLUITEN, '*' + LINK_EXT] : UITSLUITEN });
const STANDAARD = { transfers: 4, checkers: 8, maxWeg: 50 };
const LOG_MAX = 200, LIJST_MAX = 500;

const FOUTREGELS = [
  [/max.?delete|maxdelete/i, 'Gestopt door de verwijderlimiet: er zouden te veel bestanden worden verwijderd.'],
  [/context canceled|cancel(l)?ed|job stopped/i, 'Gestopt.'],
  [/read-only file system/i, 'Het doel is alleen-lezen.'],
  [/permission denied|access denied|forbidden|\b403\b|operation not permitted/i, 'Geen toegang tot dit bestand of deze map.'],
  [/no space left|disk full|quota|insufficient storage|\b507\b|storage limit/i, 'Er is geen ruimte meer op het doel (schijf of cloudopslag vol).'],
  [/name too long|path too long/i, 'De bestandsnaam of het pad is te lang.'],
  [/too many requests|rate.?limit|\b429\b/i, 'De cloudopslag beperkt tijdelijk het aantal verzoeken. Probeer het later opnieuw of verlaag Transfers.'],
  [/unauthori[sz]ed|\b401\b|invalid.?token|token expired|authenticat/i, 'Inloggen bij de cloudopslag is mislukt. Mogelijk moet de remote opnieuw worden ingesteld.'],
  [/timeout|timed out|connection reset|connection refused|broken pipe|\bEOF\b|network|dial tcp|no such host|tls/i, 'De verbinding is verbroken. Probeer het opnieuw.'],
  [/checksum|corrupt|size mismatch|sizes differ|hash.*(differ|mismatch)/i, 'Het bestand is niet correct overgezet. Probeer het opnieuw.'],
  [/directory not found|no such file|not found|doesn't exist|does not exist/i, 'Bestand of map niet gevonden.'],
  [/invalid argument|illegal character|invalid (file)?name|bad request|\b400\b/i, 'Deze bestandsnaam is niet toegestaan op het doel.'],
  [/input\/output error|i\/o error/i, 'De schijf kon dit bestand niet lezen of schrijven.'],
];
const vertaal = t => { for (const [p, u] of FOUTREGELS) if (p.test(t || '')) return u; return String(t || 'Onbekende fout.'); };

module.exports = function maakSync({ dataMap, log, fout, leesbaar, melden = () => {} }) {
  const RC = {
    url: (process.env.RCLONE_INT_URL || '').replace(/\/$/, ''),
    gebruiker: process.env.RCLONE_INT_USER || '',
    wachtwoord: process.env.RCLONE_INT_PASS || '',
  };
  const aan = !!RC.url;
  const takenBestand = path.join(dataMap, 'taken.json');
  const logBestand = path.join(dataMap, 'log.json');
  const actiefBestand = path.join(dataMap, 'actief.json');
  const proefBestand = path.join(dataMap, 'proeven.json');   // geslaagde dry runs van een sync: sleutel -> tijdstip
  const instBestand = path.join(dataMap, 'instellingen.json');   // instellingen (nu: automatisch opruimen)
  const wacht = ms => new Promise(r => setTimeout(r, ms));

  /* ---------- praten met rclone ---------- */
  async function rc(cmd, params = {}, ms = 30000) {
    if (!aan) throw fout(503, 'rclone is niet gekoppeld: RCLONE_INT_URL ontbreekt.');
    let r;
    try {
      r = await fetch(`${RC.url}/${cmd}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from(`${RC.gebruiker}:${RC.wachtwoord}`).toString('base64') },
        body: JSON.stringify(params),
        signal: AbortSignal.timeout(ms),
      });
    } catch (e) {
      throw fout(503, 'rclone reageert niet. Herstart de container als dit zo blijft.');
    }
    let data = {};
    try { data = await r.json(); } catch { /* geen json */ }
    if (r.status === 401) throw fout(503, 'rclone weigert de toegang: RCLONE_INT_USER en RCLONE_INT_PASS kloppen niet.');
    if (!r.ok) { const e = fout(r.status >= 500 ? 502 : 400, vertaal(data.error || `rclone gaf fout ${r.status}`)); e.origineel = data.error || ''; throw e; }
    return data;
  }

  /* ---------- locaties ---------- */
  let infoCache = null, infoTijd = 0;
  const ontsnap = t => t.replace(/\\([0-7]{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8)));
  async function lokaleSchijven() {
    const r = await rc('core/command', { command: 'cat', arg: ['/proc/self/mounts'], returnType: 'COMBINED_OUTPUT' });
    if (r.error) throw fout(502, 'Kon de koppelingen van rclone niet lezen.');
    const gezien = {};
    for (const regel of String(r.result || '').split('\n')) {
      const v = regel.split(' ');
      if (v.length < 4) continue;
      const punt = ontsnap(v[1]);
      if (!punt.startsWith(KOPPELMAP + '/')) continue;
      const naam = punt.slice(KOPPELMAP.length + 1);
      if (!naam || naam.includes('/')) continue;
      gezien[punt] = { id: punt, naam, lokaal: true, alleenLezen: v[3].split(',').includes('ro'), zonderLinks: ZONDER_LINKS.includes(v[2]) };
    }
    return Object.values(gezien).sort((a, b) => a.naam.localeCompare(b.naam, 'nl'));
  }
  async function info(vers = false) {
    if (!vers && infoCache && Date.now() - infoTijd < 15000) return infoCache;
    const [lokaal, lijst, versie] = await Promise.all([
      lokaleSchijven(),
      rc('config/listremotes'),
      rc('core/version').catch(() => ({})),
    ]);
    const remotes = await Promise.all((lijst.remotes || []).map(async n => {
      try { const c = await rc('config/get', { name: n }); return { id: n + ':', naam: n, type: c.type || '', provider: c.provider || '', vendor: c.vendor || '' }; }
      catch { return { id: n + ':', naam: n, type: '' }; }
    }));
    infoCache = { aan: true, versie: versie.version || null, lokaal, remotes: remotes.sort((a, b) => a.naam.localeCompare(b.naam, 'nl')) };
    infoTijd = Date.now();
    return infoCache;
  }
  const plekken = i => [...i.lokaal, ...i.remotes];
  const plekVan = (i, id) => plekken(i).find(p => p.id === id) || null;
  const schoonPad = p => String(p || '').trim().replace(/\\/g, '/').split('/').filter(x => x && x !== '.').join('/');
  const fsVoor = (plek, pad) => !pad ? plek.id : plek.lokaal ? plek.id + '/' + pad : plek.id + pad;
  const label = (plek, pad) => (plek ? plek.naam : '?') + (pad ? ' / ' + pad : '');

  /* ---------- taken bewaren ---------- */
  function leesJsonBestand(f, standaard) {
    try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); return j; } catch (e) { return e.code === 'ENOENT' ? standaard : undefined; }
  }
  async function schrijfJson(f, data) {
    const tmp = f + '.tmp';
    await fsp.writeFile(tmp, JSON.stringify(data, null, 2));
    await fsp.rename(tmp, f);
  }
  function leesTaken() {
    const j = leesJsonBestand(takenBestand, []);
    if (!Array.isArray(j)) throw fout(500, 'taken.json kon niet worden gelezen. Er wordt niets opgeslagen tot dit is opgelost.');
    return j.filter(t => t && typeof t === 'object');
  }
  let takenRij = Promise.resolve();
  function wijzigTaken(fn) {   // één wijziging tegelijk
    const p = takenRij.then(async () => { const l = leesTaken(); const uit = await fn(l); await schrijfJson(takenBestand, l); return uit; });
    takenRij = p.catch(() => {});
    return p;
  }
  const getal = (v, std, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : std; };
  // planning: een kopieertaak of een sync. Een ingeplande sync heeft extra eisen (zie eisenGeplandeSync).
  const ALLE_DAGEN = [0, 1, 2, 3, 4, 5, 6];   // zondag = 0, zoals in JavaScript
  function schoonPlan(p) {
    p = p && typeof p === 'object' ? p : {};
    const tijd = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(p.tijd || '')) ? String(p.tijd) : '03:00';
    const dagen = Array.isArray(p.dagen) ? [...new Set(p.dagen.map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : ALLE_DAGEN;
    const aan = p.aan === true;
    if (aan && !dagen.length) throw fout(400, 'Kies minstens één dag voor de planning.');
    return { aan, tijd, dagen: dagen.length ? dagen : ALLE_DAGEN, actie: p.actie === 'check' ? 'check' : 'start' };   // 'check' = alleen vergelijken
  }
  // een dry run telt alleen voor precies deze route en methode
  // een geplande sync die echt uitvoert (een geplande Check wijzigt niets)
  const planSync = t => t.modus === 'sync' && t.plan.aan && t.plan.actie !== 'check';
  const proefSleutel = t => JSON.stringify([t.vanLoc, t.vanPad, t.naarLoc, t.naarPad, t.modus]);
  const PROEF_GELDIG = 14 * 24 * 3600 * 1000;
  let proefRij = Promise.resolve();
  function recenteProef(sleutel) {
    const j = leesJsonBestand(proefBestand, {});
    return !!(j && typeof j === 'object' && Number(j[sleutel]) > Date.now() - PROEF_GELDIG);
  }
  function bewaarProef(sleutel) {   // ook een dry run vanuit het formulier telt, ook van een taak die nog niet is opgeslagen
    proefRij = proefRij.then(async () => {
      const j = leesJsonBestand(proefBestand, {}); const nu = Date.now();
      const nieuw = Object.fromEntries(Object.entries(j && typeof j === 'object' ? j : {}).filter(([, v]) => Number(v) > nu - PROEF_GELDIG).slice(-50));
      nieuw[sleutel] = nu;
      await schrijfJson(proefBestand, nieuw);
    }).catch(e => log('proeven.json:', e.message));
  }
  // een sync zonder bevestiging draait alleen met deze vangnetten
  function eisenGeplandeSync(t, opgeslagen) {
    if (t.prullenbak !== true) throw fout(400, 'Een geplande sync vereist de prullenbak.');
    const sleutel = proefSleutel(t);
    if (!(opgeslagen && opgeslagen.proefOk === sleutel) && !recenteProef(sleutel)) throw fout(400, 'Voer eerst een Dry run van deze taak uit en controleer wat er wordt verwijderd. Na een wijziging van bron, doel of methode is een nieuwe Dry run nodig.');
  }
  function schoneTaak(b) {
    const t = {
      naam: String(b.naam || '').trim().slice(0, 80),
      vanLoc: String(b.vanLoc || ''), vanPad: schoonPad(b.vanPad),
      naarLoc: String(b.naarLoc || ''), naarPad: schoonPad(b.naarPad),
      modus: b.modus === 'sync' ? 'sync' : 'copy',
      transfers: getal(b.transfers, STANDAARD.transfers, 1, 64),
      checkers: getal(b.checkers, STANDAARD.checkers, 1, 128),
      maxWeg: getal(b.maxWeg, STANDAARD.maxWeg, -1, 1000000),   // -1 = geen limiet, zoals --max-delete van rclone
      maxWegPct: getal(b.maxWegPct, 0, 0, 100),          // 0 = uit; anders ook een limiet in procenten van het aantal bestanden op het doel
      bwMBs: getal(b.bwMBs, 0, 0, 1000),                  // snelheidslimiet in MB/s, 0 = onbeperkt
      bwNacht: b.bwNacht === true,                        // 's nachts (23:00 tot 07:00) onbeperkt
      controleer: b.controleer === true,                  // na afloop bron en doel vergelijken
      metadata: b.metadata === true,                      // eigenaar, groep en rechten meenemen
      meldGelukt: b.meldGelukt === true,                  // ook een melding als de run goed afloopt
      prullenbak: b.prullenbak !== false,
      plan: schoonPlan(b.plan),
    };
    if ([t.vanPad, t.naarPad].some(p => p.split('/').includes('..'))) throw fout(400, 'Een pad mag geen ".." bevatten.');
    return t;
  }
  // controle van een taak tegen de huidige locaties
  function controleer(t, i) {
    const van = plekVan(i, t.vanLoc), naar = plekVan(i, t.naarLoc);
    if (!van) throw fout(400, `De bron "${t.vanLoc}" bestaat niet (meer).`);
    if (!naar) throw fout(400, `Het doel "${t.naarLoc}" bestaat niet (meer).`);
    if (naar.alleenLezen) throw fout(400, `"${naar.naam}" is alleen-lezen gekoppeld en kan geen doel zijn. Hier wordt nooit iets naartoe geschreven of verwijderd.`);
    if (van.id === naar.id) {
      const a = t.vanPad, b = t.naarPad;
      if (a === b) throw fout(400, 'Bron en doel zijn hetzelfde.');
      if (!a || !b || b.startsWith(a + '/') || a.startsWith(b + '/')) throw fout(400, 'Bron en doel liggen in elkaar. Kies twee mappen die los van elkaar staan.');
    }
    return { van, naar };
  }

  /* ---------- instellingen: automatisch opruimen van de prullenbak ---------- */
  function leesInst() {
    const j = leesJsonBestand(instBestand, {});
    return { prullenbakDagen: j && Number.isInteger(j.prullenbakDagen) && j.prullenbakDagen >= 7 ? Math.min(3650, j.prullenbakDagen) : 0 };
  }
  function schoneInst(b) {
    const d = Math.round(Number(b && b.prullenbakDagen));
    return { prullenbakDagen: Number.isFinite(d) && d > 0 ? Math.min(3650, Math.max(7, d)) : 0 };
  }
  let instRij = Promise.resolve();
  function bewaarInst(b) {
    const p = instRij.then(async () => { const nieuw = schoneInst(b); await schrijfJson(instBestand, nieuw); return nieuw; });
    instRij = p.catch(() => {});
    return p;
  }

  /* ---------- logboek ---------- */
  function leesLog() { const j = leesJsonBestand(logBestand, []); return Array.isArray(j) ? j : []; }
  let logRij = Promise.resolve();
  function logToevoegen(regel) {
    logRij = logRij.then(async () => { const l = leesLog(); l.unshift({ tijd: Date.now(), ...regel }); await schrijfJson(logBestand, l.slice(0, LOG_MAX)); }).catch(e => log('Sync-logboek kon niet worden bewaard:', e.message));
    return logRij;
  }

  /* ---------- een run (check, dry run of echt) ---------- */
  let run = null;                  // de huidige of laatste run
  const vorige = [];               // afgeronde runs, voor het takenoverzicht
  const BEVESTIG_MS = +process.env.SH_BEVESTIG_MS || 15 * 60 * 1000;   // 15 minuten om te bevestigen (env alleen voor tests)
  let bevestiging = null;          // resolver tijdens het wachten op bevestigen
  let runTeller = Date.now();
  const actief = () => run && !['klaar'].includes(run.fase);
  const runVoorClient = r => r && (({ jobid, ...rest }) => rest)(r);

  // Zolang er iets loopt staat dat op schijf, zodat een run na een herstart nooit stil verdwijnt.
  let actiefRij = Promise.resolve();
  function bewaarActief() {
    actiefRij = actiefRij.then(() => (actief() ? schrijfJson(actiefBestand, run) : fsp.rm(actiefBestand, { force: true }))).catch(e => log('actief.json:', e.message));
    return actiefRij;
  }
  function afronden(status, uitleg) {
    run.fase = 'klaar';
    run.status = status;
    if (uitleg) run.uitleg = uitleg;
    run.klaar = Date.now();
    vorige.unshift(run); vorige.length = Math.min(vorige.length, 10);
    bewaarActief();
    if (run.taakId && (run.soort === 'start' || run.soort === 'check')) {
      const veld = run.soort === 'check' ? 'laatsteCheck' : 'laatst', r = run;
      wijzigTaken(l => { const t = l.find(x => x.id === r.taakId); if (t) t[veld] = { tijd: r.gestart, klaar: r.klaar, status }; }).catch(() => {});
    }
    if (run.soort === 'proef' && run.modus === 'sync' && status === 'gelukt') {
      const { taakId, proefSleutel: sleutel } = run;   // vastleggen: 'run' kan al een volgende run zijn als dit wordt bewaard
      bewaarProef(sleutel);
      if (taakId) wijzigTaken(l => { const t = l.find(x => x.id === taakId); if (t) t.proefOk = sleutel; }).catch(() => {});
    }
    if (run.soort !== 'check' || run.gepland || status === 'mislukt') {
      const basis = { proef: 'dry run', check: 'check', terugzetten: 'terugzetten' }[run.soort] || (run.modus === 'sync' ? 'sync' : 'kopiëren');
      logToevoegen({
        taak: run.naam, soort: basis + (run.gepland ? ' (gepland)' : ''),
        status, van: run.van, naar: run.naar, uitleg: run.uitleg || '',
        bestanden: run.stats ? run.stats.transfers : 0, bytes: run.stats ? run.stats.bytes : 0, weg: run.stats ? run.stats.deletes : 0,
        duur: run.klaar - run.gestart, fouten: (run.fouten || []).slice(0, 100), prullenbak: run.prullenbakMap || null,
      });
    }
    log(`Sync ${run.soort} "${run.naam || run.van + ' → ' + run.naar}": ${status}${run.uitleg ? ' (' + run.uitleg + ')' : ''}`);
    const wie = run.naam || run.van + ' → ' + run.naar;
    if (run.gepland && (run.soort === 'start' || run.soort === 'check')) meldStatus(wie, status, run.uitleg, run.soort);
    if (run.meldGelukt && (run.soort === 'start' || (run.soort === 'check' && run.gepland))) meldSucces(wie, status, run.uitleg, run.soort);
    if (run.bwGezet) { run.bwGezet = false; rc('core/bwlimit', { rate: 'off' }).catch(() => {}); }   // snelheidslimiet weer weg
  }

  const ONBEREIKBAAR_MAX = 10 * 60 * 1000;   // zo lang wachten we op een rclone die niet reageert
  async function wachtOpJob(jobid, elkeTik) {
    let sindsFout = 0;
    for (;;) {
      await wacht(1000);
      let st;
      try { st = await rc('job/status', { jobid }); sindsFout = 0; }
      catch (e) {
        if (/job not found|not found/i.test(e.origineel || '')) return { finished: true, success: false, onbekend: true, error: 'rclone kent deze taak niet meer.' };
        if (!sindsFout) sindsFout = Date.now();
        if (Date.now() - sindsFout > ONBEREIKBAAR_MAX) return { finished: true, success: false, onbekend: true, error: 'rclone reageert al langer dan 10 minuten niet.' };
        continue;   // even niet bereikbaar: opnieuw proberen
      }
      if (elkeTik) { try { await elkeTik(); } catch { /* niet erg */ } }
      if (st.finished) return st;
    }
  }
  async function stats(jobid) {
    const s = await rc('core/stats', { group: 'job/' + jobid });
    return {
      bytes: s.bytes || 0, totalBytes: s.totalBytes || 0, transfers: s.transfers || 0, totalTransfers: s.totalTransfers || 0,
      checks: s.checks || 0, totalChecks: s.totalChecks || 0, deletes: s.deletes || 0, errors: s.errors || 0,
      speed: s.speed || 0, eta: s.eta == null ? null : s.eta,
      huidig: (s.transferring || []).map(x => x.name).slice(0, 3),
    };
  }
  async function foutenVan(jobid) {
    try {
      const r = await rc('core/transferred', { group: 'job/' + jobid });
      return (r.transferred || []).filter(x => x.error).map(x => ({ naam: x.name, fout: x.error, uitleg: vertaal(x.error) }));
    } catch { return []; }
  }
  const lijst = a => Array.isArray(a) ? a.slice(0, LIJST_MAX) : [];
  // start een rclone-taak voor deze run; is er intussen op Stop gedrukt, dan start er niets (meer)
  async function startJob(r, cmd, params) {
    if (r.gestopt) throw fout(400, 'Gestopt. Er is niets gewijzigd.');
    const j = await rc(cmd, { ...params, _async: true });
    r.jobid = j.jobid;
    if (r.gestopt) await rc('job/stop', { jobid: j.jobid }).catch(() => {});
    return j.jobid;
  }
  async function vergelijk(r, bron, doel, filter, checkers) {
    const jobid = await startJob(r, 'operations/check', { srcFs: bron, dstFs: doel, _filter: filter, _config: { SizeOnly: true, Checkers: checkers } });
    const st = await wachtOpJob(jobid);
    const o = st.output || {};
    if (st.error && !o.missingOnDst) throw fout(502, vertaal(st.error));
    return {
      nieuw: lijst(o.missingOnDst), anders: lijst(o.differ), alleenDoel: lijst(o.missingOnSrc), leesfouten: lijst(o.error),
      tel: { nieuw: (o.missingOnDst || []).length, anders: (o.differ || []).length, alleenDoel: (o.missingOnSrc || []).length, leesfouten: (o.error || []).length },
    };
  }

  // is een lokale schijf echt aangekoppeld (niet leeg) en bestaat de bronmap?
  async function schijfOk(plek, rol) {
    if (!plek.lokaal) return;
    let leeg = true;
    try { leeg = !((await rc('operations/list', { fs: plek.id, remote: '' }, 60000)).list || []).length; } catch { leeg = true; }
    if (leeg) throw fout(400, `${rol}: "${plek.naam}" is leeg of niet bereikbaar. Mogelijk niet aangekoppeld. Niets gestart.`);
  }
  async function bronBestaat(plek, pad) {
    if (!pad) return;
    let st = null;
    try { st = await rc('operations/stat', { fs: plek.id, remote: pad }, 60000); } catch { st = null; }
    if (!st || !st.item || !st.item.IsDir) throw fout(400, `De bronmap "${label(plek, pad)}" bestaat niet. Er is niets gestart.`);
  }

  // een lege bronmap bij een sync zou het hele doel leegmaken: nooit doen
  const NEGEER = n => ['.DS_Store', 'Thumbs.db', 'desktop.ini', '.rclone-doel'].includes(n) || n.startsWith('._');
  async function bronLeeg(plek, pad) {
    let l = null;
    try { l = (await rc('operations/list', { fs: plek.id, remote: pad, opt: { noModTime: true, noMimeType: true } }, 120000)).list; } catch { return false; }   // kan niet lezen: bronBestaat/rclone zelf vangt dat op
    return !(l || []).some(x => !NEGEER(x.Name));
  }

  async function voerUit(r, t, van, naar) {
    const bron = fsVoor(van, t.vanPad), doel = fsVoor(naar, t.naarPad);
    const filter = filterVoor(naar);
    const vergelijkNu = () => vergelijk(r, bron, doel, filter, t.checkers);
    r.zonderLinks = !!naar.zonderLinks;
    try {
      await schijfOk(van, 'Bron');
      await schijfOk(naar, 'Doel');
      await bronBestaat(van, t.vanPad);

      if (r.soort === 'check') {
        r.fase = 'vergelijken';
        r.lijsten = await vergelijkNu();
        if (r.gestopt) return afronden('gestopt', 'Check gestopt.');
        const v = r.lijsten.tel;
        const verschil = v.nieuw + v.anders;
        return afronden(verschil || v.leesfouten ? 'verschillen' : 'klopt',
          verschil ? `${v.nieuw} ontbreken op het doel, ${v.anders} wijken af in grootte.` : v.leesfouten ? `${v.leesfouten} bestanden konden niet worden gelezen.` : 'Bron en doel komen overeen.');
      }

      // sync: eerst stil tellen hoeveel er verwijderd zou worden
      if (r.soort === 'start' && t.modus === 'sync') {
        if (await bronLeeg(van, t.vanPad)) throw fout(400, `De bronmap "${label(van, t.vanPad)}" is leeg. Een sync zou het doel leegmaken. Niets gestart.`);
        r.fase = 'tellen';
        const jobid = await startJob(r, 'sync/sync', { srcFs: bron, dstFs: doel, _filter: filter, _config: { Transfers: t.transfers, Checkers: t.checkers, DryRun: true } });
        const st = await wachtOpJob(jobid);
        if (r.gestopt) return afronden('gestopt', 'Gestopt tijdens het tellen. Er is niets gewijzigd.');
        if (!st.success) throw fout(502, 'De controle vooraf is mislukt, daarom is er niets gestart: ' + vertaal(st.error));
        const s = await stats(jobid);
        r.weg = s.deletes || 0;
        r.over = s.transfers || 0;
        let limiet = t.maxWeg < 0 ? Infinity : t.maxWeg, reden = `de limiet van ${t.maxWeg}`;
        if (t.maxWeg >= 0 && t.maxWegPct > 0) {   // ook een limiet in procenten van wat er nu op het doel staat
          try {
            const g = await rc('operations/size', { fs: doel, _filter: filter }, 300000);
            const pctMax = Math.floor((g.count || 0) * t.maxWegPct / 100);
            if (pctMax < limiet) { limiet = pctMax; reden = `de limiet van ${t.maxWegPct}% van ${stuks(g.count || 0)} op het doel (${pctMax})`; }
          } catch (e) { throw fout(502, 'Het aantal bestanden op het doel kon niet worden bepaald voor de procentlimiet, daarom is er niets gestart.'); }
        }
        const over = r.weg > limiet;
        if (over && r.gepland) return afronden('geweigerd', `De sync zou ${stuks(r.weg)} verwijderen, meer dan ${reden}. Geplande sync gestopt, niets gewijzigd.`);
        if (!r.gepland && r.weg > 0) {   // niets te verwijderen: niets te bevestigen. Een ingeplande sync wacht nooit op bevestiging, de limiet hierboven is dan de rem
          try { r.lijsten = await vergelijkNu(); } catch { /* lijst is extra */ }   // laat zien welke bestanden worden verwijderd (lukt het niet, dan blijft het bij het aantal)
          if (r.gestopt) return afronden('gestopt', 'Gestopt. Er is niets gewijzigd.');
          r.fase = 'bevestigen';
          r.overLimiet = over;
          r.limietTekst = reden;
          r.bevestigTot = Date.now() + BEVESTIG_MS;
          let verlopen = false;
          let timer;
          const ja = await new Promise(res => { bevestiging = res; timer = setTimeout(() => { verlopen = true; res(false); }, BEVESTIG_MS); });
          clearTimeout(timer);
          bevestiging = null;
          r.lijsten = null;   // de lijst hoorde bij de bevestiging
          if (!ja) return afronden(verlopen ? 'verlopen' : 'gestopt', verlopen ? 'Niet bevestigd binnen 15 minuten. Er is niets gewijzigd.' : 'Niet bevestigd. Er is niets gewijzigd.');
        }
        if (over) limiet = r.weg;   // bewust bevestigd boven de limiet: rclone mag precies zoveel verwijderen
        r.maxWegNu = Number.isFinite(limiet) ? limiet : -1;
      }

      r.fase = 'bezig';
      r.echt = r.soort === 'start';   // vanaf hier kan er iets gewijzigd zijn (zie herstel)
      r.gestart = Date.now();
      const config = { Transfers: t.transfers, Checkers: t.checkers };
      if (t.metadata) config.Metadata = true;
      if (r.soort === 'proef') config.DryRun = true;
      else {
        if (t.modus === 'sync') config.MaxDelete = r.maxWegNu != null ? r.maxWegNu : t.maxWeg;   // extra vangnet in rclone zelf
        if (t.prullenbak) {
          const d = new Date(), p2 = n => String(n).padStart(2, '0');
          const stempel = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}`;
          config.BackupDir = fsVoor(naar, PRULLENBAK + '/' + stempel + (t.naarPad ? '/' + t.naarPad : ''));
          r.prullenbakMap = label(naar, PRULLENBAK + '/' + stempel);
        }
      }
      if (r.soort === 'start' && t.bwMBs > 0) {   // snelheidslimiet voor deze run; afronden() zet hem weer uit
        const tabel = t.bwNacht ? `07:00,${t.bwMBs}M 23:00,off` : `${t.bwMBs}M`;
        try { await rc('core/bwlimit', { rate: tabel }); r.bwGezet = true; } catch (e) { log('Snelheidslimiet instellen mislukt:', e.message || e); }
      }
      await startJob(r, t.modus === 'sync' ? 'sync/sync' : 'sync/copy', { srcFs: bron, dstFs: doel, _filter: filter, _config: config });
      await bewaarActief();
      await volgJob(r);
      if (r.soort === 'start' && t.controleer && r.jobSucces && !r.gestopt && !r.jobOnbekend) {   // optioneel: na afloop bron en doel vergelijken
        try {
          r.fase = 'vergelijken';
          const l = await vergelijkNu();
          r.controle = { ontbreekt: l.tel.nieuw, anders: l.tel.anders, leesfouten: l.tel.leesfouten };
        } catch (e) { r.controle = { fout: e.message || String(e) }; }
        r.fase = 'bezig';
      }
      if (r.soort === 'proef' && r.status !== 'mislukt' && !r.gestopt) {
        try { r.lijsten = await vergelijkNu(); } catch { /* lijst is extra */ }
      }
      if (r.fase !== 'klaar') eindVanJob(r);
    } catch (e) {
      // een weigering vooraf (er is nog niets gestart) heet 'geweigerd', niet 'mislukt'
      if (r.fase !== 'klaar') afronden(r.gestopt ? 'gestopt' : !r.jobid && e.code === 400 ? 'geweigerd' : 'mislukt', e.message || leesbaar(e));
    }
  }
  let laatsteSt = null;
  async function volgJob(r) {
    laatsteSt = await wachtOpJob(r.jobid, async () => { r.stats = await stats(r.jobid); });
    try { r.stats = await stats(r.jobid); } catch { /* laatste stand houden */ }
    r.fouten = await foutenVan(r.jobid);
    r.jobSucces = laatsteSt.success;
    r.jobOnbekend = !!laatsteSt.onbekend;
    r.jobFout = laatsteSt.error || '';
  }
  function eindVanJob(r) {
    const s = r.stats || {};
    if (r.gestopt) return afronden('gestopt', 'Gestopt. Wat al was overgezet, blijft staan.');
    if (r.jobOnbekend) return afronden('onbekend', 'Resultaat onbekend: rclone of de app is herstart. Voer een Check uit.');
    // Verdween er tijdens het kopiëren iets (vaak een tijdelijk bestand of mapje van een app die draait),
    // terwijl de rest wel is nagelopen: dat is een waarschuwing, geen mislukte run.
    if (!r.jobSucces && !(r.fouten || []).length && /not found|no such file|doesn't exist|does not exist/i.test(r.jobFout || '') && ((s.transfers || 0) + (s.checks || 0)) > 0) {
      return afronden('waarschuwing', `${r.soort === 'proef' ? 'Zou ' + stuks(s.transfers) + ' overzetten' : stuks(s.transfers) + ' overgezet'} (${grootteTekst(s.bytes || 0)}). Een bestand of map verdween tijdens het kopiëren; de overige bestanden zijn overgezet.`);
    }
    if (!r.jobSucces && !(r.fouten || []).length) return afronden('mislukt', vertaal(r.jobFout));
    const delen = [];
    if (r.soort === 'terugzetten') {
      const fouten = Math.max(s.errors || 0, (r.fouten || []).length);
      const tekst = s.transfers ? `${stuks(s.transfers)} teruggezet (${grootteTekst(s.bytes || 0)}). Bestaande bestanden zijn niet overschreven.` : 'Niets teruggezet.' + (r.jobSucces ? ' Alle bestanden bestaan al op hun oude plek.' : '');
      return afronden(r.jobSucces ? 'gelukt' : (s.transfers ? 'fouten' : 'mislukt'), tekst + (fouten ? ` ${fouten} mislukt.` : ''));
    }
    if (r.soort === 'proef') {
      delen.push(`Zou ${stuks(s.transfers)} overzetten (${grootteTekst(s.bytes || 0)})`);
      if (r.modus === 'sync') delen.push(`${s.deletes || 0} verwijderen`);
      delen.push('Er is niets gewijzigd.');
    } else {
      delen.push(`${stuks(s.transfers)} overgezet (${grootteTekst(s.bytes || 0)})`);
      if (r.modus === 'sync') delen.push(`${s.deletes || 0} verwijderd${r.prullenbakMap && s.deletes ? ' (naar de prullenbak)' : ''}`);
    }
    if ((r.fouten || []).length || s.errors) delen.push(`${Math.max(s.errors || 0, (r.fouten || []).length)} mislukt`);
    let status = r.jobSucces ? 'gelukt' : (s.transfers ? 'fouten' : 'mislukt');
    let uitleg = delen.join(', ').replace(', Er is', '. Er is');
    if (r.controle) {
      const c = r.controle;
      if (c.fout) { uitleg += `. Controle achteraf lukte niet: ${c.fout}`; if (status === 'gelukt') status = 'fouten'; }
      else if (c.ontbreekt || c.anders || c.leesfouten) {
        uitleg += `. Controle achteraf: ${c.ontbreekt} ontbreken op het doel, ${c.anders} wijken af${c.leesfouten ? `, ${c.leesfouten} niet te lezen` : ''}.`;
        if (status === 'gelukt') status = 'fouten';
      } else uitleg += '. Controle achteraf: alles komt overeen.';
    }
    if (r.zonderLinks) uitleg += `${uitleg.endsWith('.') ? '' : '.'} Symlinks overgeslagen: het bestandssysteem van het doel ondersteunt ze niet.`;
    afronden(status, uitleg);
  }
  const stuks = n => n === 1 ? '1 bestand' : `${(n || 0).toLocaleString('nl-NL')} bestanden`;
  function grootteTekst(b) {
    if (b < 1000) return b + ' B';
    const e = ['kB', 'MB', 'GB', 'TB', 'PB']; let v = b, i = -1;
    do { v /= 1000; i++; } while (v >= 1000 && i < e.length - 1);
    return v.toLocaleString('nl-NL', { maximumFractionDigits: v < 10 ? 1 : 0 }) + ' ' + e[i];
  }

  let startBezig = false;   // vangt twee starts vlak na elkaar op (tussen de controle en het aanmaken van de run zit een wachttijd)
  async function start(b, gepland = false) {
    if (actief() || startBezig) throw fout(409, 'Er is al een taak actief. Wacht tot deze klaar is of stop de taak.');
    startBezig = true;
    try { return await startInner(b, gepland); } finally { startBezig = false; }
  }
  async function startInner(b, gepland) {
    const soort = ['start', 'proef', 'check'].includes(b.soort) ? b.soort : null;
    if (!soort) throw fout(400, 'Onbekende actie');
    let t, taakId = null;
    if (b.id) { t = leesTaken().find(x => x.id === b.id); if (!t) throw fout(404, 'Taak niet gevonden'); taakId = t.id; t = { ...schoneTaak(t), naam: t.naam }; }
    else t = schoneTaak(b.taak || {});
    if (gepland && t.modus === 'sync' && soort === 'start') eisenGeplandeSync(t, taakId ? leesTaken().find(x => x.id === taakId) : null);
    const i = await info(true);
    const { van, naar } = controleer(t, i);
    run = {
      id: 'r' + (++runTeller), taakId, naam: t.naam || '', soort, modus: t.modus, gepland: !!gepland,
      van: label(van, t.vanPad), naar: label(naar, t.naarPad), vanSoort: van.lokaal ? 'lokaal' : van.type, naarSoort: naar.lokaal ? 'lokaal' : naar.type,
      meldGelukt: t.meldGelukt, maxWeg: t.maxWeg, maxWegPct: t.maxWegPct, prullenbak: t.prullenbak, proefSleutel: proefSleutel(t), fase: 'controle', status: 'bezig', gestart: Date.now(), stats: null, fouten: [],
    };
    await bewaarActief();
    voerUit(run, t, van, naar);   // loopt op de achtergrond door
    return { run: runVoorClient(run) };
  }
  async function stop(b) {
    if (!actief() || (b.id && b.id !== run.id)) return { ok: true };
    run.gestopt = true;
    if (run.fase === 'bevestigen' && bevestiging) { bevestiging(false); return { ok: true }; }
    if (run.jobid) { try { await rc('job/stop', { jobid: run.jobid }); } catch { /* al klaar */ } }
    return { ok: true };
  }
  function bevestig(b) {
    if (!run || run.id !== b.id || run.fase !== 'bevestigen' || !bevestiging) throw fout(409, 'Er wacht niets op bevestiging.');
    bevestiging(!!b.ja);
    return { ok: true };
  }

  // Na een herstart: rclone draait in dezelfde container en is dus ook opnieuw gestart. Een run die toen
  // bezig was, is afgebroken; dat komt in het logboek en geeft bij een geplande run een melding.
  function herstel() {
    const r = leesJsonBestand(actiefBestand, null);
    if (!r || !r.id || r.fase === 'klaar') return;
    run = r;
    if (r.echt) afronden('onbekend', 'Onderbroken door een herstart. Wat al was overgezet, blijft staan. Start de taak opnieuw.');
    else afronden('mislukt', 'Onderbroken door een herstart, voordat er iets is gewijzigd. Start de taak opnieuw.');
  }
  if (aan) setImmediate(herstel);

  /* ---------- plannen ---------- */
  const OPGESTART = Date.now();
  // Zo laat mag een geplande run nog starten; daarna wordt hij overgeslagen, niet ingehaald.
  //  - was de app er op het geplande moment (hij wacht dan op een andere taak): 6 uur;
  //  - was de app toen uit (herstart, update): 10 minuten na het geplande moment.
  const WACHT_BEZIG = 6 * 3600 * 1000, WACHT_UIT = 10 * 60 * 1000;
  const dagTijd = (nu, plus, tijd) => { const [u, m] = tijd.split(':').map(Number); const k = new Date(nu); k.setDate(k.getDate() + plus); k.setHours(u, m, 0, 0); return k; };
  // het meest recente geplande moment tot en met nu (ms), of null
  function vorigeSlot(plan, nu) {
    for (let d = 0; d <= 7; d++) { const k = dagTijd(nu, -d, plan.tijd); if (k.getTime() <= nu && plan.dagen.includes(k.getDay())) return k.getTime(); }
    return null;
  }
  // het eerstvolgende geplande moment na nu (ms), of null
  function volgendeSlot(plan, nu) {
    for (let d = 0; d <= 7; d++) { const k = dagTijd(nu, d, plan.tijd); if (k.getTime() > nu && plan.dagen.includes(k.getDay())) return k.getTime(); }
    return null;
  }
  const planActief = t => t && t.id && t.plan && t.plan.aan === true;
  const slotTekst = ms => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  // geplande runs die niet goed afliepen (jij zit er dan niet naast)
  const MELD_TXT = { geweigerd: 'niet gestart', mislukt: 'mislukt', fouten: 'met fouten', onbekend: 'uitkomst onbekend', verschillen: 'verschillen gevonden' };
  function meldStatus(naam, status, uitleg, soort = 'start') {
    if (MELD_TXT[status]) melden({ titel: `Geplande ${soort === 'check' ? 'check' : 'taak'} "${naam}": ${MELD_TXT[status]}`, tekst: uitleg || '', soort: status === 'geweigerd' || status === 'verschillen' ? 'warn' : 'bad' });
  }
  // alleen voor taken waarbij "Melding bij gelukt" aan staat
  const SUCCES_TXT = { gelukt: 'gelukt', klopt: 'in orde', waarschuwing: 'gelukt met een waarschuwing' };
  function meldSucces(naam, status, uitleg, soort) {
    if (SUCCES_TXT[status]) melden({ titel: `${soort === 'check' ? 'Check' : 'Taak'} "${naam}": ${SUCCES_TXT[status]}`, tekst: uitleg || '', soort: status === 'waarschuwing' ? 'warn' : 'info' });
  }
  async function planLog(t, status, uitleg) {
    const check = t.plan.actie === 'check';
    meldStatus(t.naam, status, uitleg, check ? 'check' : 'start');
    let van = t.vanLoc, naar = t.naarLoc;
    try { const i = await info(); van = label(plekVan(i, t.vanLoc), t.vanPad); naar = label(plekVan(i, t.naarLoc), t.naarPad); } catch { /* ids tonen */ }
    await logToevoegen({ taak: t.naam, soort: check ? 'check (gepland)' : t.modus === 'sync' ? 'sync (gepland)' : 'kopiëren (gepland)', status, van, naar, uitleg, bestanden: 0, bytes: 0, weg: 0, duur: 0, fouten: [], prullenbak: null });
    await wijzigTaken(l => { const x = l.find(y => y.id === t.id); if (x) x[check ? 'laatsteCheck' : 'laatst'] = { tijd: Date.now(), klaar: Date.now(), status }; }).catch(() => {});
  }
  // automatisch opruimen: alleen mappen met een datumnaam in _rclone-prullenbak, ouder dan het ingestelde aantal dagen (minstens 7)
  let laatsteOpruim = 0;
  async function autoOpruimen(nu, direct) {
    const dagen = leesInst().prullenbakDagen;
    if (!dagen || actief() || startBezig) return;
    if (!direct && nu - laatsteOpruim < 6 * 3600 * 1000) return;
    laatsteOpruim = nu;
    let i; try { i = await info(true); } catch { return; }
    for (const plek of plekken(i)) {
      if (plek.alleenLezen || actief() || startBezig) continue;
      try { await prullenbakOpruimen({ plek: plek.id, dagen, auto: true }); }
      catch (e) { if (e.code !== 409) log('Automatisch opruimen op', plek.naam, 'mislukt:', e.message || e); }
    }
  }
  let planBezig = false;
  async function planTik(nu = Date.now()) {
    if (!aan || planBezig) return;
    planBezig = true;
    try {
      let taken; try { taken = leesTaken(); } catch { return; }   // onleesbaar bestand: niets starten
      for (const t of taken.filter(planActief)) {
        const slot = vorigeSlot(t.plan, nu);
        if (slot == null || slot <= (t.laatsteSlot || 0)) continue;
        const markeer = () => wijzigTaken(l => { const x = l.find(y => y.id === t.id); if (x) x.laatsteSlot = slot; });
        const appWasEr = slot >= OPGESTART;
        if (nu - slot > (appWasEr ? WACHT_BEZIG : WACHT_UIT)) {   // te laat: niet inhalen
          await markeer();
          await planLog(t, 'geweigerd', `Geplande run van ${slotTekst(slot)} overgeslagen: ${appWasEr ? 'er was een andere taak actief' : 'Shield draaide toen niet'}.`);
          continue;
        }
        if (actief() || startBezig) continue;   // er loopt iets: wachten tot het klaar is, de volgende controle probeert het opnieuw
        await markeer();          // eerst markeren, zodat een geplande run nooit dubbel start
        const soort = t.plan.actie === 'check' ? 'check' : 'start';
        try { await start({ soort, id: t.id }, true); log(`Sync: geplande ${soort === 'check' ? 'check' : t.modus === 'sync' ? 'sync' : 'kopieertaak'} "${t.naam}" gestart`); }
        catch (e) {
          if (e.code === 409) { await wijzigTaken(l => { const x = l.find(y => y.id === t.id); if (x) x.laatsteSlot = t.laatsteSlot || 0; }).catch(() => {}); continue; }   // er startte net iets anders: de volgende controle probeert het opnieuw
          await planLog(t, e.code === 400 ? 'geweigerd' : 'mislukt', 'Geplande run niet gestart: ' + (e.message || leesbaar(e)));
        }
      }
      await autoOpruimen(nu, false);
    } catch (e) { log('Sync-planning:', e.message || e); }
    finally { planBezig = false; }
  }
  if (aan) { setTimeout(planTik, 20000).unref(); setInterval(planTik, 30000).unref(); }

  /* ---------- bladeren (alleen mappen, alleen lezen) ---------- */
  async function blader(q) {
    const i = await info();
    const plek = plekVan(i, q.get('plek') || '');
    if (!plek) throw fout(404, 'Locatie niet gevonden');
    const pad = schoonPad(q.get('pad'));
    const r = await rc('operations/list', { fs: plek.id, remote: pad, opt: { dirsOnly: true, noModTime: true, noMimeType: true } }, 60000);
    return { mappen: (r.list || []).filter(x => x.IsDir).map(x => x.Path).filter(p => !p.split('/').pop().startsWith('.') && p.split('/').pop() !== PRULLENBAK).sort((a, b) => a.localeCompare(b, 'nl')) };
  }

  /* ---------- remotes beheren ---------- */
  const RC_TOEGESTAAN = new Set(['config/providers', 'config/listremotes', 'config/get', 'config/create', 'config/update', 'config/delete', 'operations/list', 'operations/about', 'operations/size', 'core/version']);
  const TOEGESTANE_CONFIG = ['ConnectTimeout', 'Timeout', 'LowLevelRetries'];
  // alleen lezen in locaties die Shield kent (een schijf onder /mnt of een remote), nooit ergens anders in de container
  async function leesFs(fs, pad) {
    fs = String(fs || ''); pad = schoonPad(pad);
    if (fs.includes('\0') || fs.split('/').includes('..') || pad.split('/').includes('..')) throw fout(403, 'Niet toegestaan');
    const i = await info();
    const ok = plekken(i).some(p => p.lokaal ? (fs === p.id || fs.startsWith(p.id + '/')) : fs.startsWith(p.id));
    if (!ok) throw fout(403, 'Niet toegestaan');
    return pad;
  }
  async function rcDoorgeven(cmd, b) {
    if (!RC_TOEGESTAAN.has(cmd)) throw fout(403, 'Niet toegestaan');
    if (cmd === 'operations/list' || cmd === 'operations/about' || cmd === 'operations/size') {
      const pad = await leesFs(b.fs, b.remote);
      const cfg = {};
      for (const k of TOEGESTANE_CONFIG) if (b._config && Number.isFinite(Number(b._config[k]))) cfg[k] = Number(b._config[k]);
      const p = { fs: b.fs };
      if (cmd === 'operations/list') { p.remote = pad; p.opt = { dirsOnly: !!(b.opt && b.opt.dirsOnly), noModTime: !!(b.opt && b.opt.noModTime), noMimeType: true }; }
      if (Object.keys(cfg).length) p._config = cfg;
      return rc(cmd, p, 120000);
    }
    let p = b;
    if (cmd === 'config/create' || cmd === 'config/update') p = { name: String(b.name || ''), type: b.type == null ? undefined : String(b.type), parameters: b.parameters && typeof b.parameters === 'object' ? b.parameters : {}, opt: b.opt && typeof b.opt === 'object' ? b.opt : undefined };
    else if (cmd === 'config/get' || cmd === 'config/delete') p = { name: String(b.name || '') };
    else if (cmd === 'config/providers' || cmd === 'config/listremotes' || cmd === 'core/version') p = {};
    if ((cmd === 'config/create' || cmd === 'config/update' || cmd === 'config/get' || cmd === 'config/delete') && !p.name) throw fout(400, 'Geef de naam van de remote.');
    const r = await rc(cmd, p, 120000);
    if (cmd === 'config/get') return { type: r.type || '', provider: r.provider || '', vendor: r.vendor || '' };   // nooit wachtwoorden of tokens naar de pagina
    if (cmd.startsWith('config/') && cmd !== 'config/providers' && cmd !== 'config/listremotes') infoCache = null;
    return r;
  }

  /* ---------- verkenner (alleen lezen) ---------- */
  async function lijstBestanden(q) {
    const i = await info();
    const plek = plekVan(i, q.get('plek') || '');
    if (!plek) throw fout(404, 'Locatie niet gevonden');
    const pad = schoonPad(q.get('pad'));
    const r = await rc('operations/list', { fs: plek.id, remote: pad, opt: { noMimeType: true } }, 120000);
    const items = (r.list || []).map(x => ({ naam: plek.lokaal && x.Name.endsWith(LINK_EXT) ? x.Name.slice(0, -LINK_EXT.length) : x.Name, pad: x.Path, map: !!x.IsDir, grootte: x.Size, tijd: x.ModTime }));
    return { plek: plek.id, alleenLezen: !!plek.alleenLezen, items };
  }

  /* ---------- voorvertoning van een afbeelding (alleen lezen) ---------- */
  const AFBEELDING = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif' };
  const VOORVERTONING_MAX = 30 * 1024 * 1024;
  async function stuurBestand(q, res) {
    const plek = plekVan(await info(), q.get('plek') || '');
    if (!plek) throw fout(404, 'Locatie niet gevonden');
    const pad = schoonPad(q.get('pad'));
    if (!pad || pad.includes('\0') || pad.split('/').includes('..')) throw fout(400, 'Ongeldig pad');
    const type = AFBEELDING[path.extname(pad).slice(1).toLowerCase()];
    if (!type) throw fout(415, 'Geen voorvertoning voor dit bestandstype.');
    const st = await rc('operations/stat', { fs: plek.id, remote: pad }, 60000);
    if (!st.item || st.item.IsDir) throw fout(404, 'Bestand niet gevonden');
    if (st.item.Size > VOORVERTONING_MAX) throw fout(413, 'Dit bestand is te groot voor een voorvertoning.');
    let r;
    try {
      r = await fetch(`${RC.url}/[${plek.id}]/${pad.split('/').map(encodeURIComponent).join('/')}`, { headers: { Authorization: 'Basic ' + Buffer.from(`${RC.gebruiker}:${RC.wachtwoord}`).toString('base64') }, signal: AbortSignal.timeout(120000) });
    } catch { throw fout(503, 'rclone reageert niet.'); }
    if (!r.ok) throw fout(r.status === 404 ? 404 : 502, 'Het bestand kon niet worden gelezen.');
    const buf = Buffer.from(await r.arrayBuffer());
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': buf.length, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'", 'Content-Disposition': 'inline' });
    res.end(buf);
  }

  /* ---------- prullenbak opruimen ---------- */
  // Alleen mappen met een datumnaam (JJJJ-MM-DD_UUMM) in _rclone-prullenbak van een schrijfbare locatie.
  const STEMPEL = /^(\d{4})-(\d\d)-(\d\d)_(\d\d)(\d\d)$/;
  const stempelTijd = n => { const m = STEMPEL.exec(n); return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() : null; };
  async function prullenbakLijst() {
    const i = await info(true);
    const uit = [];
    for (const plek of plekken(i)) {
      if (plek.alleenLezen) continue;
      let mappen = [];
      try {
        const r = await rc('operations/list', { fs: plek.id, remote: PRULLENBAK, opt: { dirsOnly: true, noModTime: true, noMimeType: true } }, 60000);
        mappen = (r.list || []).filter(x => x.IsDir && stempelTijd(x.Name) != null).map(x => ({ naam: x.Name, tijd: stempelTijd(x.Name) })).sort((a, b) => b.tijd - a.tijd);
      } catch { continue; }   // geen prullenbak op deze locatie
      if (mappen.length) uit.push({ plek: plek.id, naam: plek.naam, mappen });
    }
    return { prullenbak: uit };
  }
  async function prullenbakGrootte(q) {
    const i = await info();
    const plek = plekVan(i, q.get('plek') || '');
    if (!plek || plek.alleenLezen) throw fout(404, 'Locatie niet gevonden');
    let sub = PRULLENBAK;
    if (q.get('map')) { if (stempelTijd(q.get('map')) == null) throw fout(400, 'Ongeldige prullenbakmap.'); sub += '/' + q.get('map'); }
    const s = await rc('operations/size', { fs: fsVoor(plek, sub) }, 300000);
    return { bytes: s.bytes || 0, aantal: s.count || 0 };
  }
  async function prullenbakOpruimen(b) {
    if (actief()) throw fout(409, 'Er is een taak actief. Probeer het later opnieuw.');
    const dagen = getal(b.dagen, 30, 0, 3650);
    const i = await info(true);
    const plek = plekVan(i, String(b.plek || ''));
    if (!plek) throw fout(404, 'Locatie niet gevonden');
    if (plek.alleenLezen) throw fout(400, `"${plek.naam}" is alleen-lezen. Hier wordt niets verwijderd.`);
    const grens = Date.now() - dagen * 86400000;
    let r;
    try { r = await rc('operations/list', { fs: plek.id, remote: PRULLENBAK, opt: { dirsOnly: true, noModTime: true, noMimeType: true } }, 60000); }
    catch (e) { if (b.auto) return { verwijderd: 0, fouten: [], uitleg: '' }; throw e; }   // geen prullenbak op deze locatie
    const weg = (r.list || []).filter(x => x.IsDir && stempelTijd(x.Name) != null && stempelTijd(x.Name) <= grens).map(x => x.Name);
    // optioneel: alleen één gekozen map (nooit buiten de prullenbak)
    const keuze = b.map ? [String(b.map)] : null;
    const doel = keuze ? weg.concat(keuze.filter(n => stempelTijd(n) != null && !weg.includes(n))) : weg;
    let gelukt = 0; const fouten = [];
    for (const n of doel) {
      try { await rc('operations/purge', { fs: plek.id, remote: PRULLENBAK + '/' + n }, 600000); gelukt++; }
      catch (e) { fouten.push(`${n}: ${e.message}`); }
    }
    const uitleg = `${gelukt} prullenbakmap${gelukt === 1 ? '' : 'pen'} verwijderd op ${plek.naam}${fouten.length ? `, ${fouten.length} mislukt` : ''}${b.auto ? ` (automatisch, ouder dan ${dagen} dagen)` : ''}.`;
    if (b.auto && !gelukt && !fouten.length) return { verwijderd: 0, fouten: [], uitleg: '' };   // niets te doen: geen logregel
    await logToevoegen({ taak: 'Prullenbak opruimen', soort: 'opruimen', status: fouten.length ? (gelukt ? 'fouten' : 'mislukt') : 'gelukt', van: plek.naam, naar: '', uitleg, bestanden: 0, bytes: 0, weg: gelukt, duur: 0, fouten: fouten.map(f => ({ naam: '', fout: f, uitleg: f })), prullenbak: null });
    return { verwijderd: gelukt, fouten, uitleg };
  }

  /* ---------- terugzetten uit de prullenbak ---------- */
  // Kopieert een datummap terug naar de hoofdmap van dezelfde locatie. Bestaande bestanden worden
  // nooit overschreven en de prullenbak zelf blijft staan.
  async function prullenbakMapVan(plekId, map) {
    const i = await info(true);
    const plek = plekVan(i, String(plekId || ''));
    if (!plek) throw fout(404, 'Locatie niet gevonden');
    if (plek.alleenLezen) throw fout(400, `"${plek.naam}" is alleen-lezen. Hier wordt niets teruggezet.`);
    map = String(map || '');
    if (stempelTijd(map) == null) throw fout(400, 'Ongeldige prullenbakmap.');
    const r = await rc('operations/list', { fs: plek.id, remote: PRULLENBAK, opt: { dirsOnly: true, noModTime: true, noMimeType: true } }, 60000);
    if (!(r.list || []).some(x => x.IsDir && x.Name === map)) throw fout(404, 'Deze prullenbakmap bestaat niet (meer).');
    return { plek, map };
  }
  async function terugzetten(b) {
    if (actief() || startBezig) throw fout(409, 'Er is al een taak actief. Wacht tot deze klaar is of stop de taak.');
    startBezig = true;
    try {
      const { plek, map } = await prullenbakMapVan(b.plek, b.map);
      const r = run = {
        id: 'r' + (++runTeller), taakId: null, naam: 'Terugzetten uit de prullenbak', soort: 'terugzetten', modus: 'copy', gepland: false,
        van: label(plek, PRULLENBAK + '/' + map), naar: label(plek, ''), vanSoort: plek.lokaal ? 'lokaal' : plek.type, naarSoort: plek.lokaal ? 'lokaal' : plek.type,
        fase: 'bezig', echt: true, status: 'bezig', gestart: Date.now(), stats: null, fouten: [],
      };
      (async () => {   // loopt op de achtergrond door
        try {
          await startJob(r, 'sync/copy', { srcFs: fsVoor(plek, PRULLENBAK + '/' + map), dstFs: plek.id, ...(plek.zonderLinks ? { _filter: { ExcludeRule: ['*' + LINK_EXT] } } : {}), _config: { IgnoreExisting: true, Transfers: STANDAARD.transfers, Checkers: STANDAARD.checkers } });
          await bewaarActief();
          await volgJob(r);
          if (r.fase !== 'klaar') eindVanJob(r);
        } catch (e) { if (r.fase !== 'klaar') afronden(r.gestopt ? 'gestopt' : 'mislukt', e.message || leesbaar(e)); }
      })();
      return { run: runVoorClient(r) };
    } finally { startBezig = false; }
  }

  /* ---------- reservekopie van taken en instellingen (zonder remotes, dus zonder wachtwoorden) ---------- */
  const KOPIE_MAX = 200;
  function reservekopie() {
    const taken = leesTaken().map(({ laatst, laatsteCheck, laatsteSlot, proefOk, ...t }) => t);
    return { soort: 'shield-reservekopie', versie: 1, gemaakt: new Date().toISOString(), taken, instellingen: leesInst() };
  }
  // Voegt toe en werkt bij (zelfde taak), verwijdert nooit iets. Planningen komen altijd uit terug:
  // zo kan een bestand de dry run vóór een geplande sync niet omzeilen.
  async function zetReservekopieTerug(b) {
    const k = b && b.kopie;
    if (!k || k.soort !== 'shield-reservekopie' || k.versie !== 1 || !Array.isArray(k.taken)) throw fout(400, 'Dit is geen back-up van Shield.');
    if (k.taken.length > KOPIE_MAX) throw fout(400, `De back-up bevat meer dan ${KOPIE_MAX} taken.`);
    const nieuw = k.taken.map((x, n) => {   // eerst alles controleren, dan pas schrijven
      if (!x || typeof x !== 'object') throw fout(400, `Taak ${n + 1} in de back-up is ongeldig.`);
      const plan = { ...(x.plan && typeof x.plan === 'object' ? x.plan : {}), aan: false };
      const t = schoneTaak({ ...x, plan });
      if (!t.naam || !t.vanLoc || !t.naarLoc) throw fout(400, `Taak ${n + 1} in de back-up is onvolledig.`);
      const id = /^t[a-z0-9]{1,30}$/.test(String(x.id || '')) ? String(x.id) : 't' + Date.now().toString(36) + n.toString(36) + Math.random().toString(36).slice(2, 6);
      return { id, ...t };
    });
    const uit = await wijzigTaken(l => {
      let toegevoegd = 0, bijgewerkt = 0;
      for (const t of nieuw) {
        const i = l.findIndex(x => x.id === t.id);
        if (i < 0) { l.push(t); toegevoegd++; continue; }
        const { laatst, laatsteCheck, proefOk } = l[i];
        const zelfde = proefOk === proefSleutel(t);
        l[i] = { ...t, ...(laatst ? { laatst } : {}), ...(laatsteCheck ? { laatsteCheck } : {}), ...(zelfde ? { proefOk } : {}) };
        bijgewerkt++;
      }
      return { toegevoegd, bijgewerkt };
    });
    if (k.instellingen && typeof k.instellingen === 'object') await bewaarInst(k.instellingen);
    return uit;
  }

  const routes = {
    'GET /api/sync/info': async () => { if (!aan) return { aan: false }; try { return await info(); } catch (e) { return { aan: true, fout: e.message || leesbaar(e) }; } },
    'GET /api/sync/taken': async () => {
      const nu = Date.now();
      return { taken: leesTaken().map(t => ({ ...t, volgende: planActief(t) ? volgendeSlot(t.plan, nu) : null })), tz: Intl.DateTimeFormat().resolvedOptions().timeZone };
    },
    'POST /api/sync/taak': async (req, q, b) => {
      const t = schoneTaak(b.taak || {});
      if (!t.naam) throw fout(400, 'Geef de taak een naam.');
      controleer(t, await info(true));
      return { taak: await wijzigTaken(l => {
        if (planSync(t)) eisenGeplandeSync(t, b.id ? l.find(x => x.id === b.id) : null);
        if (b.id) {
          const i = l.findIndex(x => x.id === b.id);
          if (i < 0) throw fout(404, 'Taak niet gevonden');
          l[i] = { ...l[i], ...t };
          if (l[i].proefOk && l[i].proefOk !== proefSleutel(l[i])) delete l[i].proefOk;   // andere route of methode: nieuwe dry run nodig
          if (planSync(t)) l[i].proefOk = proefSleutel(t);            // de eis hierboven is gehaald
          if (t.plan.aan) l[i].laatsteSlot = Date.now();   // alleen toekomstige momenten tellen, niet een van zojuist
          return l[i];
        }
        const n = { id: 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ...t, ...(t.plan.aan ? { laatsteSlot: Date.now() } : {}), ...(planSync(t) ? { proefOk: proefSleutel(t) } : {}) };
        l.push(n);
        return n;
      }) };
    },
    'POST /api/sync/taak/weg': async (req, q, b) => { await wijzigTaken(l => { const i = l.findIndex(x => x.id === b.id); if (i >= 0) l.splice(i, 1); }); return { ok: true }; },
    'GET /api/sync/blader': async (req, q) => blader(q),
    'GET /api/sync/lijst': async (req, q) => lijstBestanden(q),
    'GET /api/sync/prullenbak': async () => prullenbakLijst(),
    'GET /api/sync/prullenbak/grootte': async (req, q) => prullenbakGrootte(q),
    'POST /api/sync/prullenbak/terugzetten': async (req, q, b) => terugzetten(b),
    'GET /api/sync/reservekopie': async () => reservekopie(),
    'POST /api/sync/reservekopie': async (req, q, b) => zetReservekopieTerug(b),
    'POST /api/sync/prullenbak/opruim': async (req, q, b) => prullenbakOpruimen(b),
    'GET /api/sync/instellingen': async () => ({ instellingen: leesInst() }),
    'POST /api/sync/instellingen': async (req, q, b) => ({ instellingen: await bewaarInst(b) }),
    'POST /api/sync/start': async (req, q, b) => start(b),
    'POST /api/sync/stop': async (req, q, b) => stop(b),
    'POST /api/sync/bevestig': async (req, q, b) => bevestig(b),
    // alleen voor de tests (SH_TEST=1): laat de planner draaien alsof het een ander moment is
    ...(process.env.SH_TEST === '1' ? {
      'POST /api/sync/__plantik': async (req, q, b) => { await planTik(Number(b.nu)); return { ok: true }; },
      'POST /api/sync/__opruim': async () => { await autoOpruimen(Date.now(), true); return { ok: true }; },
    } : {}),
    'GET /api/sync/run': async () => ({ run: runVoorClient(run), nu: Date.now() }),
    'GET /api/sync/log': async () => ({ log: leesLog() }),
    'POST /api/sync/log/wis': async () => { await (logRij = logRij.then(() => schrijfJson(logBestand, []))); return { ok: true }; },
  };
  return { aan, routes, rcDoorgeven, stuurBestand, standaard: STANDAARD, prullenbak: PRULLENBAK };
};
