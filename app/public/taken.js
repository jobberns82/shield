// Taken: de lijst en de pagina om een taak te maken of te bewerken.
import { h, api, icon, iconButton, button, head, dot, empty, menu, ask, toast, field, check, options, explain } from './core.js';
import { staat, volg, laadTaken, locatie, plekNaam } from './staat.js';
import { start } from './run.js';
import { plekIcoon } from './overzicht.js';
import { dagTijd, status, planTekst, methode, DAGEN } from './tekst.js';

const naarTaak = (t) => `#/taken/${encodeURIComponent(t.id)}`;
const plek = (id, pad) => h('span', { class: 'plek', title: plekNaam(id, pad) }, plekIcoon(locatie(id) || { lokaal: !id.endsWith(':') }), h('span', { class: 'cut' }, locatie(id)?.naam || id, pad ? h('span', { class: 'soft' }, ' / ' + pad) : null));
const uitkomst = (naam, x) => x && `${naam}${dagTijd(x.klaar || x.tijd)}, ${status(x.status)[1]}`;

async function verwijder(t) {
  if (!await ask('Taak verwijderen', `De taak "${t.naam}" wordt verwijderd. Bestanden op de bron en het doel blijven ongewijzigd.`, 'Verwijderen', true)) return;
  await api('api/sync/taak/weg', { id: t.id });
  await laadTaken();
}

export function taken(page, [wie, kopie]) {
  if (wie === 'nieuw') return formulier(page, null, staat.taken.find((t) => t.id === kopie));
  if (wie) { const t = staat.taken.find((x) => x.id === wie); if (t) return formulier(page, t); }
  const lijst = h('div', { class: 'rows panel glass' });
  page.append(head('Taken', h('a', { class: 'btn primary', href: '#/taken/nieuw' }, 'Nieuwe taak')), lijst);
  const rij = (t) => {
    const [kleur] = t.laatst ? status(t.laatst.status) : [''], fout = (werk) => () => werk().catch((e) => toast(e.message, 'error'));
    const meer = iconButton('dots', 'Meer', () => menu(meer, [['compare', 'Check', fout(() => start('check', t))], ['edit', 'Bewerken', () => { location.hash = naarTaak(t); }],
      ['copy', 'Dupliceren', () => { location.hash = `#/taken/nieuw/${encodeURIComponent(t.id)}`; }], ['trash', 'Verwijderen', fout(() => verwijder(t)), 'error']]));
    return h('div', { class: 'row task' }, dot(kleur, t.laatst ? status(t.laatst.status)[1] : 'Nog niet uitgevoerd'),
      h('a', { class: 'first', href: naarTaak(t) }, h('b', { class: 'cut' }, t.naam), h('span', { class: 'small soft' }, methode(t))),
      h('div', { class: 'route' }, plek(t.vanLoc, t.vanPad), h('span', { class: 'soft arrow' }, icon('right')), plek(t.naarLoc, t.naarPad)),
      h('div', { class: 'when small soft' }, h('span', { class: 'cut' }, t.plan?.aan ? `${t.plan.actie === 'check' ? 'Check ' : ''}${planTekst(t.plan)}` : 'Niet gepland'),
        h('span', { class: 'cut' }, uitkomst('Laatste run: ', t.laatst) || uitkomst('Laatste check: ', t.laatsteCheck) || 'Nog niet uitgevoerd')),
      h('div', { class: 'tools' }, iconButton('play', 'Start', fout(() => start('start', t))), iconButton('eye', 'Dry run', fout(() => start('proef', t))), meer));
  };
  const teken = () => lijst.replaceChildren(...(staat.taken.length ? staat.taken.map(rij) : [empty('Nog geen taken.')]));
  teken();
  return volg((wat) => { if (wat === 'taken') teken(); });
}

/* ---------- formulier ---------- */
const LEEG = { naam: '', vanLoc: '', vanPad: '', naarLoc: '', naarPad: '', modus: 'copy', transfers: 4, checkers: 8, maxWeg: 50, maxWegPct: 0, bwMBs: 0, bwNacht: false, controleer: false, metadata: true, meldGelukt: false, prullenbak: true, plan: { aan: false, tijd: '03:00', dagen: [0, 1, 2, 3, 4, 5, 6], actie: 'start' } };

function keuze(lijst, waarde, gewijzigd) {
  const vak = h('div', { class: 'segment', role: 'group' });
  const zet = (w) => { waarde = w; vak.replaceChildren(...lijst.map(([id, naam]) => h('button', { type: 'button', class: id === w ? 'active' : '', 'aria-pressed': String(id === w), onclick: () => { zet(id); gewijzigd(id); } }, naam))); };
  zet(waarde);
  return { vak, get waarde() { return waarde; } };
}
// Map kiezen: bladeren in de gekozen locatie, of zelf typen.
function mapKiezer(titel, t, locSleutel, padSleutel, keuzes) {
  const loc = h('select'), pad = h('input', { value: t[padSleutel], placeholder: 'Hoofdmap', autocapitalize: 'none', autocomplete: 'off', spellcheck: 'false' }), lijst = h('div', { class: 'browse', hidden: true });
  options(loc, keuzes.map((l) => [l.id, l.naam + (l.alleenLezen ? ' (alleen-lezen)' : '')]), t[locSleutel]);
  let beurt = 0;
  async function toon() {
    const mijn = ++beurt, nu = pad.value.trim().replace(/^\/+|\/+$/g, '');
    lijst.hidden = false; lijst.replaceChildren(h('span', { class: 'soft small' }, 'Laden…'));
    const knop = (symbool, naam, doel) => h('button', { type: 'button', onclick: () => { pad.value = doel; toon(); } }, icon(symbool), h('span', { class: 'cut' }, naam));
    const omhoog = nu ? knop('up', 'Bovenliggende map', nu.split('/').slice(0, -1).join('/')) : null;
    let inhoud;
    try { const { mappen } = await api('api/sync/blader?' + new URLSearchParams({ plek: loc.value, pad: nu })); inhoud = mappen.length ? mappen.map((m) => knop('folder', m.split('/').pop(), m)) : [h('span', { class: 'soft small' }, 'Geen submappen.')]; }
    catch (e) { inhoud = [h('span', { class: 'error small' }, e.message)]; }
    if (mijn === beurt) lijst.replaceChildren(...[omhoog, ...inhoud].filter(Boolean));
  }
  const dicht = () => { beurt++; lijst.hidden = true; };
  loc.addEventListener('change', () => { pad.value = ''; dicht(); });
  return { vak: h('div', { class: 'stack' }, field(titel, loc), field('Map', h('span', { class: 'inline' }, pad, button('Bladeren', () => (lijst.hidden ? toon() : dicht())))), lijst), loc, pad };
}

function formulier(page, taak, bron) {
  const t = { ...LEEG, ...(taak || bron || {}), plan: { ...LEEG.plan, ...((taak || bron)?.plan || {}) } };
  if (bron) { t.naam += ' (kopie)'; t.plan.aan = false; }
  if (taak || bron) t.metadata = (taak || bron).metadata === true;
  const schrijfbaar = staat.locaties.filter((l) => !l.alleenLezen);
  if (!t.naarLoc) t.naarLoc = (schrijfbaar.find((l) => l.id !== staat.locaties[0]?.id) || schrijfbaar[0])?.id || '';
  // een locatie die nu ontbreekt blijft zichtbaar, zodat opslaan nooit stil een andere schijf kiest
  const met = (lijst, id) => (id && !lijst.some((l) => l.id === id) ? [...lijst, { id, naam: `${id} (niet gevonden)` }] : lijst);

  const naam = h('input', { value: t.naam, maxlength: 80, required: true, placeholder: 'Bijvoorbeeld: Documenten naar cloud', autocomplete: 'off' });
  const van = mapKiezer('Bron', t, 'vanLoc', 'vanPad', met(staat.locaties, t.vanLoc)), naar = mapKiezer('Doel', t, 'naarLoc', 'naarPad', met(schrijfbaar, t.naarLoc));
  const getal = (waarde, min, max) => h('input', { type: 'number', inputmode: 'numeric', min, max, step: 1, value: waarde });
  const vink = (aan) => h('input', { type: 'checkbox', checked: aan });

  const limietAan = vink(t.maxWeg >= 0), maxWeg = getal(t.maxWeg >= 0 ? t.maxWeg : LEEG.maxWeg, 0, 1000000), maxPct = getal(t.maxWegPct, 0, 100);
  const uitleg = h('p', { class: 'small soft' });
  const [limietInfo, limietTekst] = explain('verwijderlimiet', 'Het hoogste aantal bestanden dat een sync op het doel mag verwijderen, eventueel ook als percentage van het aantal bestanden op het doel (0 = niet gebruiken). De strengste waarde geldt. ',
    'Boven de limiet vraagt een handmatige start een extra bevestiging en stopt een geplande sync zonder iets te wijzigen. Zonder limiet gaat een geplande sync altijd door.');
  const limiet = h('div', { class: 'stack' }, h('div', { class: 'opt' }, check('Verwijderlimiet', limietAan), limietInfo), limietTekst, h('div', { class: 'fields' }, field('Bestanden', maxWeg), field('Percentage', maxPct)));
  const modus = keuze([['copy', 'Kopiëren'], ['sync', 'Sync']], t.modus, () => teken());

  const planAan = vink(t.plan.aan), tijd = h('input', { type: 'time', value: t.plan.tijd, required: true }), dagen = DAGEN.map(([d, n]) => [d, n, vink(t.plan.dagen.includes(d))]);
  const actie = keuze([['start', 'Uitvoeren'], ['check', 'Alleen check']], t.plan.actie, () => teken());
  const [planInfo, planUitleg] = explain('planning', 'Voert de taak uit op de gekozen dagen en tijd. Een gemiste run wordt niet ingehaald. Loopt er op dat moment een andere taak, dan start deze zodra die klaar is.', h('br'), h('br'),
    'Een geplande sync draait zonder bevestiging. Daarom zijn de prullenbak en een eerdere Dry run van deze taak verplicht. Na een wijziging van bron, doel of methode is een nieuwe Dry run nodig.', h('br'), h('br'),
    'Alleen check vergelijkt bron en doel zonder iets te wijzigen en meldt verschillen.');
  const planVak = h('div', { class: 'stack' }, actie.vak, h('div', { class: 'days' }, dagen.map(([, n, v]) => check(n, v))), field('Tijd', tijd), h('p', { class: 'small soft' }, staat.tz ? `Tijdzone van de server: ${staat.tz}.` : ''));

  const prullenbak = vink(t.prullenbak), metadata = vink(t.metadata), controleer = vink(t.controleer), meldGelukt = vink(t.meldGelukt), bw = getal(t.bwMBs, 0, 1000), bwNacht = vink(t.bwNacht), transfers = getal(t.transfers, 1, 64), checkers = getal(t.checkers, 1, 64);
  const optie = (label, invoer, tekst) => { const [knop, uit] = explain(label.toLowerCase(), tekst); return [h('div', { class: 'opt' }, check(label, invoer), knop), uit]; };
  const nachtRij = check('Onbeperkt tussen 23:00 en 07:00', bwNacht);
  const [prestatieInfo, prestatieTekst] = explain('prestaties', 'Transfers: het aantal bestanden dat tegelijk wordt overgezet. Checkers: het aantal bestanden dat tegelijk wordt vergeleken. Hogere waarden zijn sneller, maar belasten schijf en verbinding zwaarder. Een snelheidslimiet van 0 is onbeperkt.');
  const afwijkend = !t.prullenbak || t.controleer || t.meldGelukt || t.bwMBs > 0 || t.transfers !== 4 || t.checkers !== 8;
  const meer = h('details', { class: 'more', open: !!taak && afwijkend }, h('summary', {}, 'Meer opties'), h('div', { class: 'stack' },
    optie('Prullenbak', prullenbak, 'Verwijderde en overschreven bestanden gaan naar de map _rclone-prullenbak op het doel, per run in een map met datum en tijd. Terugzetten en opruimen staat op de pagina Prullenbak.'),
    optie('Eigenaar en rechten behouden', metadata, 'Neemt eigenaar, groep en bestandsrechten mee. Werkt op een lokale schijf met een Linux-bestandssysteem, zoals ext4, xfs of btrfs. Cloudopslag bewaart deze gegevens niet.'),
    optie('Controleren na afloop', controleer, 'Vergelijkt bron en doel na een geslaagde run op naam en grootte. Bij verschillen krijgt de run de status "met fouten".'),
    optie('Melding bij een geslaagde run', meldGelukt, 'Problemen bij geplande runs worden altijd gemeld. Met deze optie volgt ook een melding als de run is gelukt.'),
    h('div', { class: 'opt' }, h('b', {}, 'Prestaties'), prestatieInfo), prestatieTekst,
    h('div', { class: 'fields three' }, field('Transfers', transfers), field('Checkers', checkers), field('Limiet (MB/s)', bw)), nachtRij));

  const n = (el, std) => { const v = Math.round(Number(el.value)); return el.value.trim() === '' || !Number.isFinite(v) ? std : Math.min(Number(el.max), Math.max(Number(el.min), v)); };
  const lees = () => ({ naam: naam.value.trim(), vanLoc: van.loc.value, vanPad: van.pad.value, naarLoc: naar.loc.value, naarPad: naar.pad.value, modus: modus.waarde,
    transfers: n(transfers, 4), checkers: n(checkers, 8), maxWeg: limietAan.checked ? n(maxWeg, 50) : -1, maxWegPct: limietAan.checked ? n(maxPct, 0) : 0, bwMBs: n(bw, 0), bwNacht: bwNacht.checked,
    controleer: controleer.checked, metadata: metadata.checked, meldGelukt: meldGelukt.checked, prullenbak: prullenbak.checked,
    plan: { aan: planAan.checked, tijd: tijd.value || '03:00', dagen: dagen.filter(([, , v]) => v.checked).map(([d]) => d), actie: actie.waarde } });
  function teken() {
    const sync = modus.waarde === 'sync';
    uitleg.textContent = sync ? 'Maakt het doel gelijk aan de bron. Bestanden die niet in de bron staan, worden op het doel verwijderd.' : 'Zet nieuwe en gewijzigde bestanden op het doel. Er wordt nooit iets verwijderd.';
    limiet.hidden = !sync; maxWeg.disabled = maxPct.disabled = !limietAan.checked;
    planVak.hidden = !planAan.checked; nachtRij.hidden = !(n(bw, 0) > 0);
    const verplicht = sync && planAan.checked && actie.waarde === 'start';   // zonder prullenbak draait een geplande sync niet
    if (verplicht) prullenbak.checked = true;
    prullenbak.disabled = verplicht;
  }
  for (const el of [limietAan, planAan, bw]) el.addEventListener('input', teken);
  teken();

  const fout = h('p', { class: 'error', role: 'alert' });
  const proef = (soort) => async () => { fout.textContent = ''; try { await start(soort, lees()); } catch (e) { fout.textContent = e.message; } };
  const bewaar = h('button', { type: 'submit', class: 'btn primary' }, 'Opslaan');
  page.append(h('form', { autocomplete: 'off', onsubmit: async (e) => {
    e.preventDefault();
    if (bewaar.disabled) return;
    bewaar.disabled = true; fout.textContent = '';
    try { await api('api/sync/taak', { id: taak?.id, taak: lees() }); await laadTaken(); toast('Taak opgeslagen.'); location.hash = '#/taken'; }
    catch (err) { fout.textContent = err.message; }
    bewaar.disabled = false;
  } }, h('div', { class: 'head' }, h('a', { class: 'icon', href: '#/taken', title: 'Terug', 'aria-label': 'Terug' }, icon('back')), h('h1', { class: 'grow cut' }, taak ? taak.naam : 'Nieuwe taak'),
    button('Check', proef('check')), button('Dry run', proef('proef')), bewaar), fout,
  h('div', { class: 'grid cards' },
    h('div', { class: 'column' }, h('div', { class: 'panel glass card' }, h('h2', {}, 'Bron en doel'), field('Naam', naam), van.vak, naar.vak)),
    h('div', { class: 'column' }, h('div', { class: 'panel glass card' }, h('h2', {}, 'Methode'), modus.vak, uitleg, limiet),
      h('div', { class: 'panel glass card' }, h('div', { class: 'opt' }, check('Planning', planAan, 'strong'), planInfo), planUitleg, planVak),
      h('div', { class: 'panel glass card' }, meer)))));
  if (!taak) naam.focus({ preventScroll: true });
}
