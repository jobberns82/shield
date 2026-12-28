// Het vlak met de lopende of laatste run. Staat boven elke pagina, zodat je altijd ziet wat er gebeurt.
import { h, api, button, iconButton, toast } from './core.js';
import { staat, volg, bezig, peil, voerUit } from './staat.js';
import { grootte, snelheid, duur, stuks } from './tekst.js';

const NAAM = { proef: 'Dry run', check: 'Check', terugzetten: 'Terugzetten' };
const naam = (r) => NAAM[r.soort] || (r.modus === 'sync' ? 'Sync' : 'Kopiëren');
const FASE = { controle: 'Voorbereiden', tellen: 'Verwijderingen tellen', bevestigen: 'Wacht op bevestiging', vergelijken: 'Vergelijken' };
const EIND = { gelukt: 'voltooid', klopt: 'voltooid', verschillen: 'voltooid', waarschuwing: 'voltooid met een waarschuwing', fouten: 'voltooid met fouten', geweigerd: 'niet gestart', gestopt: 'gestopt', verlopen: 'verlopen', onbekend: 'uitkomst onbekend' };
const KLEUR = { gelukt: 'good', klopt: 'good', mislukt: 'error', geweigerd: 'error', fouten: 'error' };

export function lijst(titel, namen, totaal, open = false) {
  if (!namen?.length) return null;
  const n = totaal ?? namen.length, toon = namen.slice(0, 200);
  return h('details', { class: 'names', open }, h('summary', {}, `${titel} (${n.toLocaleString('nl-NL')})`),
    h('ul', {}, toon.map((x) => h('li', {}, x)), n > toon.length ? h('li', { class: 'soft' }, `en nog ${(n - toon.length).toLocaleString('nl-NL')}`) : null));
}
export function foutLijst(fouten, open = false) {
  if (!fouten?.length) return null;
  return h('details', { class: 'names', open }, h('summary', {}, `Mislukt (${fouten.length})`), h('ul', {}, fouten.map((f) =>
    h('li', {}, h('b', {}, f.naam || 'Algemeen'), h('div', { class: 'error' }, f.uitleg || f.fout), f.fout && f.fout !== f.uitleg ? h('div', { class: 'soft' }, f.fout) : null))));
}

export function runVlak() {
  const vak = h('div');
  let id = '', deel = null, gesloten = '', punten = [], lijstSleutel = '';
  try { gesloten = localStorage.getItem('shield_run_gesloten') || ''; } catch (e) { /* geen opslag */ }

  const antwoord = (ja) => async () => { await api('api/sync/bevestig', { id: staat.run.id, ja }); await peil(); };
  function maak() {
    const cijfer = (label) => { const b = h('b', {}, '-'); return [b, h('div', {}, b, h('span', { class: 'small soft' }, label))]; };
    const [bytes, v1] = cijfer('Overgezet'), [bestanden, v2] = cijfer('Bestanden'), [tempo, v3] = cijfer('Snelheid'), [rest, v4] = cijfer('Resterend');
    const d = { titel: h('h2', { class: 'grow cut' }), route: h('p', { class: 'small soft cut' }), vul: h('i'), bytes, bestanden, tempo, rest, tekst: h('p', { class: 'lines runtext' }), lijsten: h('div'),
      stop: button('Stoppen', async () => { await api('api/sync/stop', { id: staat.run.id }); await peil(); }),
      nee: button('Annuleren', antwoord(false)), ja: button('', antwoord(true), 'primary'), start: button('Start', nogmaals, 'primary'),
      dicht: iconButton('x', 'Sluiten', () => { gesloten = staat.run.id; try { localStorage.setItem('shield_run_gesloten', gesloten); } catch (e) { /* geen opslag */ } teken(); }) };
    const ns = 'http://www.w3.org/2000/svg';
    d.grafiek = document.createElementNS(ns, 'svg'); d.grafiek.setAttribute('viewBox', '0 0 300 36'); d.grafiek.setAttribute('preserveAspectRatio', 'none'); d.grafiek.setAttribute('class', 'spark'); d.grafiek.setAttribute('aria-hidden', 'true');
    d.vlak = document.createElementNS(ns, 'path'); d.vlak.setAttribute('class', 'fill'); d.lijn = document.createElementNS(ns, 'path'); d.grafiek.append(d.vlak, d.lijn);
    vak.replaceChildren(h('section', { class: 'panel glass run', 'aria-label': 'Huidige taak' }, h('div', { class: 'head' }, d.titel, d.stop, d.nee, d.ja, d.start, d.dicht), d.route,
      h('div', { class: 'meter' }, d.vul), h('div', { class: 'stats' }, v1, v2, v3, v4), d.grafiek, d.tekst, d.lijsten));
    return d;
  }
  async function nogmaals() {   // na een geslaagde dry run meteen echt starten
    const r = staat.run, taak = r.taakId ? { id: r.taakId } : staat.losse?.id === r.id ? staat.losse.taak : null;
    if (taak) await voerUit('start', taak);
  }

  function teken() {
    const r = staat.run, loopt = bezig(r);
    if (!r || (!loopt && (r.id === gesloten || Date.now() - (r.klaar || 0) > 30 * 60000))) { vak.replaceChildren(); id = ''; document.title = 'Shield'; return; }
    if (r.id !== id || !vak.firstChild) { id = r.id; punten = []; lijstSleutel = ''; deel = maak(); }
    const d = deel, s = r.stats || {}, bev = r.fase === 'bevestigen', echt = loopt && r.fase === 'bezig';
    const pct = s.totalBytes ? Math.min(100, (s.bytes / s.totalBytes) * 100) : loopt ? 0 : 100;
    const titel = loopt ? (FASE[r.fase] || naam(r)) : `${naam(r)} ${EIND[r.status] || 'mislukt'}`;
    d.titel.textContent = echt && s.totalBytes ? `${titel} · ${Math.round(pct)}%` : titel;
    d.route.textContent = `${r.naam ? r.naam + ' · ' : ''}${r.van} ${r.soort === 'check' ? '↔' : '→'} ${r.naar}`;
    d.vul.style.width = pct.toFixed(1) + '%';
    d.vul.className = !loopt && KLEUR[r.status] === 'error' ? 'bad' : '';
    d.bytes.textContent = s.bytes != null ? grootte(s.bytes) + (s.totalBytes ? ' / ' + grootte(s.totalBytes) : '') : '-';
    d.bestanden.textContent = s.transfers != null ? s.transfers.toLocaleString('nl-NL') + (s.totalTransfers ? ' / ' + s.totalTransfers.toLocaleString('nl-NL') : '') : '-';
    d.tempo.textContent = s.speed ? snelheid(s.speed) : '-';
    d.rest.textContent = echt ? duur(s.eta) : '-';
    d.stop.hidden = !loopt || bev; d.dicht.hidden = loopt; d.nee.hidden = d.ja.hidden = !bev;
    d.start.hidden = loopt || r.soort !== 'proef' || r.status !== 'gelukt' || !(r.taakId || staat.losse?.id === r.id);

    let tekst = '', kleur = 'soft';
    if (bev) {
      tekst = `${r.overLimiet ? `Let op: meer verwijderingen dan ${r.limietTekst}.\n` : ''}${r.naar} wordt gelijkgemaakt aan ${r.van}. Te verwijderen op het doel: ${stuks(r.weg)}${r.prullenbak ? ', naar de prullenbak' : ', definitief'}. De bron blijft ongewijzigd.`;
      kleur = r.overLimiet || !r.prullenbak ? 'warning' : '';
      d.ja.textContent = r.overLimiet ? `Toch starten, ${stuks(r.weg)} verwijderen` : 'Sync starten';
      d.ja.className = `btn ${r.overLimiet || !r.prullenbak ? 'danger' : 'primary'}`;
    } else if (loopt) {
      tekst = { controle: 'Bron en doel worden gecontroleerd.', tellen: 'Vooraf wordt geteld hoeveel bestanden worden verwijderd. Er wordt nog niets gewijzigd.', vergelijken: 'Bron en doel worden vergeleken op naam en grootte.' }[r.fase]
        || (s.huidig?.length ? 'Bezig met: ' + s.huidig.join(', ') : '');
    } else { tekst = r.uitleg || ''; kleur = KLEUR[r.status] || 'warning'; }
    d.tekst.textContent = tekst; d.tekst.className = `lines runtext ${kleur}${echt ? ' cut' : ''}`;
    document.title = echt && s.totalBytes ? `${Math.round(pct)}% · Shield` : 'Shield';

    if (echt && s.speed != null) { punten.push(s.speed); if (punten.length > 120) punten.shift(); }
    const toonGrafiek = punten.length > 3;
    d.grafiek.toggleAttribute('hidden', !toonGrafiek);
    if (toonGrafiek) {
      const max = Math.max(...punten, 1), lijn = punten.map((v, i) => `${i ? 'L' : 'M'}${((i / (punten.length - 1)) * 300).toFixed(1)} ${(34 - (v / max) * 32).toFixed(1)}`).join(' ');
      d.lijn.setAttribute('d', lijn); d.vlak.setAttribute('d', `${lijn} L300 36 L0 36 Z`);
    }

    // Lijsten alleen opnieuw opbouwen als er iets verandert: anders klapt een geopende lijst steeds dicht.
    const l = !loopt || bev ? r.lijsten : null, sleutel = JSON.stringify([loopt, r.fouten?.length, l?.tel]);
    if (sleutel === lijstSleutel) return;
    lijstSleutel = sleutel;
    const weg = r.modus === 'sync' && r.soort !== 'check';
    d.lijsten.replaceChildren(...[foutLijst(r.fouten, true), ...(l ? [lijst(weg ? 'Te verwijderen op het doel' : 'Alleen op het doel', l.alleenDoel, l.tel.alleenDoel, bev),
      ...(bev ? [] : [lijst('Ontbreekt op het doel', l.nieuw, l.tel.nieuw), lijst('Gewijzigd', l.anders, l.tel.anders), lijst('Niet te lezen', l.leesfouten, l.tel.leesfouten, true)])] : [])].filter(Boolean));
  }
  const los = volg((wat) => { if (wat === 'run') teken(); });
  teken();
  return { vak, los };
}

// Knoppen op andere pagina's: starten kan niet als er al iets loopt.
export async function start(soort, taak) {
  if (bezig()) { toast('Er is al een taak actief.', 'error'); return; }
  await voerUit(soort, taak);
}
