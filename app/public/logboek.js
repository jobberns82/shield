// Logboek en prullenbak.
import { h, api, button, head, dot, empty, ask, say, explain, plural } from './core.js';
import { volg, bezig, zetTerug } from './staat.js';
import { foutLijst } from './run.js';
import { grootte, duur, stuks, dagTijd, datumTijd, hoofdletter, status } from './tekst.js';

export async function logboek(page) {
  const lijst = h('div', { class: 'rows panel glass' });
  const wis = button('Wissen', async () => { if (await ask('Logboek wissen', 'Alle regels in het logboek worden verwijderd. Taken, instellingen en bestanden blijven ongewijzigd.', 'Wissen', true)) { await api('api/sync/log/wis', {}); await laad(); } });
  page.append(head('Logboek', wis), lijst);
  const rij = (r) => {
    const [kleur, woord] = status(r.status), over = r.bytes ? `${stuks(r.bestanden)}, ${grootte(r.bytes)}` : '';
    const regels = [[r.van, r.naar].filter(Boolean).join(' → '), r.uitleg, r.duur > 1000 ? `Duur: ${duur(r.duur / 1000)}` : '', r.prullenbak && r.weg ? `Prullenbak: ${r.prullenbak}` : ''].filter(Boolean);
    return h('details', { class: 'entry' }, h('summary', { class: 'row log' }, dot(kleur, woord), h('span', { class: 'small soft num' }, hoofdletter(dagTijd(r.tijd))), h('b', { class: 'cut' }, r.taak || 'Niet-opgeslagen taak'),
      h('span', { class: 'small soft cut kind' }, hoofdletter(r.soort)), h('span', { class: `small cut ${kleur === 'bad' ? 'error' : 'soft'}` }, woord + (over && kleur === 'ok' ? `, ${over}` : ''))),
    h('div', { class: 'small soft inside' }, regels.map((x) => h('p', {}, x)), foutLijst(r.fouten)));
  };
  async function laad() {
    const { log } = await api('api/sync/log');
    wis.hidden = !log.length;
    lijst.replaceChildren(...(log.length ? log.map(rij) : [empty('Nog geen runs.')]));
  }
  await laad();
  return volg((wat) => { if (wat === 'klaar' && !lijst.querySelector('details[open]')) laad().catch(() => {}); });
}

export async function prullenbak(page) {
  const [info, uitleg] = explain('prullenbak', 'Bestanden die een taak op het doel verwijdert of overschrijft, gaan naar de map _rclone-prullenbak op datzelfde doel, per run in een map met datum en tijd. Terugzetten kopieert ze naar hun oorspronkelijke map; bestaande bestanden worden niet overschreven en de prullenbak blijft staan.');
  const dagen = h('input', { type: 'number', min: 7, max: 3650, step: 1, inputmode: 'numeric' }), aan = h('input', { type: 'checkbox' }), regel = h('p', { class: 'small', role: 'status' }), lijst = h('div');
  const { instellingen } = await api('api/sync/instellingen');
  const vul = (n) => { aan.checked = n > 0; dagen.value = n || 30; dagen.disabled = !n; };
  vul(instellingen.prullenbakDagen);
  aan.addEventListener('change', () => { dagen.disabled = !aan.checked; });
  const geldig = () => { const n = Math.round(Number(dagen.value)); if (!(n >= 7 && n <= 3650)) throw new Error('Kies een bewaartermijn van 7 tot 3650 dagen.'); return n; };
  page.append(h('div', { class: 'head' }, h('h1', {}, 'Prullenbak'), info), uitleg,
    h('form', { class: 'panel glass', onsubmit: async (e) => {
      e.preventDefault();
      try { vul((await api('api/sync/instellingen', { prullenbakDagen: aan.checked ? geldig() : 0 })).instellingen.prullenbakDagen); say(regel, 'Opgeslagen.', 'good'); } catch (err) { say(regel, err.message, 'error'); }
    } }, h('h2', {}, 'Bewaartermijn'), h('div', { class: 'retention' }, h('label', { class: 'check' }, aan, h('span', {}, 'Automatisch opruimen na')), h('span', { class: 'suffixed' }, dagen, h('span', {}, 'dagen')),
      h('span', { class: 'grow' }), button('Nu opruimen', opruimen), h('button', { type: 'submit', class: 'btn primary' }, 'Opslaan')), regel), lijst);

  async function opruimen() {
    let n;
    try { n = geldig(); } catch (e) { return say(regel, e.message, 'error'); }
    if (bezig()) return say(regel, 'Er is een taak actief. Probeer het later opnieuw.', 'error');
    if (!await ask('Prullenbak opruimen', `Prullenbakmappen ouder dan ${n} dagen worden op alle locaties definitief verwijderd.`, 'Opruimen', true)) return;
    let weg = 0; const mis = [];
    try { for (const p of (await api('api/sync/prullenbak')).prullenbak) { const r = await api('api/sync/prullenbak/opruim', { plek: p.plek, dagen: n }); weg += r.verwijderd; mis.push(...r.fouten); } } catch (e) { mis.push(e.message); }
    say(regel, `${plural(weg, 'map', 'mappen')} verwijderd.${mis.length ? ` Mislukt: ${mis.join('; ')}` : ''}`, mis.length ? 'error' : 'good');
    await laad();
  }
  async function terug(p, m) {
    if (bezig()) throw new Error('Er is een taak actief. Probeer het later opnieuw.');
    let inhoud = 'De bestanden';
    try { const g = await api('api/sync/prullenbak/grootte?' + new URLSearchParams({ plek: p.plek, map: m.naam })); inhoud = `${hoofdletter(stuks(g.aantal))} (${grootte(g.bytes)})`; } catch (e) { /* het aantal is extra */ }
    if (await ask('Terugzetten', `${inhoud} van ${datumTijd(m.tijd)} naar de oorspronkelijke mappen op ${p.naam} kopiëren.\n\nBestaande bestanden worden niet overschreven en de prullenbak blijft ongewijzigd.`, 'Terugzetten')) await zetTerug(p.plek, m.naam);
  }
  async function laad() {
    lijst.replaceChildren(h('p', { class: 'soft' }, 'Laden…'));
    try {
      const { prullenbak: l } = await api('api/sync/prullenbak');
      lijst.replaceChildren(...(l.length ? l.map((p) => h('div', { class: 'panel glass' }, h('h2', {}, `${p.naam} (${p.mappen.length})`), h('div', { class: 'rows' }, p.mappen.map((m) => h('div', { class: 'row' }, h('span', { class: 'grow num' }, datumTijd(m.tijd)), button('Terugzetten', () => terug(p, m), 'compact')))))) : [h('div', { class: 'panel glass' }, empty('De prullenbak is leeg.'))]));
    } catch (e) { lijst.replaceChildren(h('div', { class: 'banner glass bad' }, h('b', {}, e.message))); }
  }
  laad();
  return volg((wat) => { if (wat === 'klaar') laad(); });
}
