// Overzicht: laatste en volgende run, meldingen en opslagruimte.
import { h, api, icon, iconButton, head, dot, empty } from './core.js';
import { staat, volg } from './staat.js';
import { dienstIcoon } from './logos.js';
import { grootte, dagTijd, hoofdletter, status } from './tekst.js';

const meldingen = new Map();   // blijven staan tot je ze sluit of de app opnieuw opent

export const plekIcoon = (l) => (l?.lokaal ? icon('disk') : dienstIcoon(l?.type, l));

// Vrije ruimte per locatie, twee tegelijk. Niet elke opslagdienst geeft die door; dan blijft de regel leeg.
export function ruimte(vakken) {
  const rij = [...vakken];
  const werk = async () => {
    for (let v; (v = rij.shift());) {
      try {
        const r = await api('api/rc/operations/about', { fs: v.id });
        if (!r.total) continue;
        const vrij = r.free ?? r.total - (r.used || 0), deel = Math.min(1, Math.max(0, (r.total - vrij) / r.total)), vul = h('i', { class: deel > 0.9 ? 'bad' : deel > 0.75 ? 'warn' : '' });
        vul.style.width = (deel * 100).toFixed(1) + '%';
        v.vak.replaceChildren(h('div', { class: 'meter' }, vul), h('span', { class: 'small soft' }, `${grootte(vrij)} vrij van ${grootte(r.total)}`));
      } catch (e) { /* geen gegevens over ruimte */ }
    }
  };
  return Promise.all([werk(), werk()]);
}

export function overzicht(page) {
  const balk = h('div'), tegels = h('div', { class: 'grid tiles3' }), opslag = h('div', { class: 'grid cards' });
  page.append(head('Overzicht'), balk, tegels, opslag);

  const tegel = (naam, href, kleur, sterk, zacht) => h('a', { class: 'panel glass tile4', href }, h('h2', {}, naam),
    h('div', { class: 'status' }, kleur == null ? null : dot(kleur), h('b', {}, sterk)), h('div', { class: 'soft small cut' }, zacht));
  function tekenTegels() {
    const gedraaid = staat.taken.filter((t) => t.laatst && t.laatst.status !== 'bezig').sort((a, b) => b.laatst.klaar - a.laatst.klaar)[0];
    const volgende = staat.taken.filter((t) => t.volgende).sort((a, b) => a.volgende - b.volgende)[0], s = gedraaid && status(gedraaid.laatst.status);
    tegels.replaceChildren(
      tegel('Laatste run', '#/logboek', s ? s[0] : null, s ? hoofdletter(s[1]) : 'Nog geen', gedraaid ? `${gedraaid.naam}, ${dagTijd(gedraaid.laatst.klaar)}` : 'Er is nog geen taak uitgevoerd'),
      tegel('Volgende run', '#/taken', null, volgende ? hoofdletter(dagTijd(volgende.volgende)) : 'Geen', volgende ? volgende.naam : 'Er is geen taak gepland'),
      tegel('Taken', '#/taken', null, String(staat.taken.length), `${staat.taken.filter((t) => t.plan?.aan).length} gepland`));
  }
  function tekenMeldingen() {
    balk.replaceChildren(...[...meldingen.values()].sort((a, b) => b.id - a.id).map((m) => h('div', { class: `banner glass ${m.soort === 'info' ? '' : m.soort}` },
      h('div', { class: 'grow' }, h('b', {}, m.titel), h('div', { class: 'small soft' }, [dagTijd(m.tijd), m.tekst].filter(Boolean).join(' · '))),
      iconButton('x', 'Sluiten', () => { meldingen.delete(m.id); tekenMeldingen(); }))));
  }
  async function haalMeldingen() {
    const d = await api('api/push/status');
    for (const m of d.meldingen) if (!m.gelezen) meldingen.set(m.id, m);
    tekenMeldingen();
    if (d.ongelezen) await api('api/push/gelezen', {});
    navigator.clearAppBadge?.().catch(() => {});
  }
  const kolom = (titel, lijst, leeg) => {
    const vakken = [];
    return [h('div', { class: 'panel glass' }, h('h2', {}, titel), h('div', { class: 'rows' }, lijst.length ? lijst.map((l) => {
      const vak = h('span', { class: 'space' }); vakken.push({ id: l.id, vak });
      return h('a', { class: 'row place', href: `#/verkenner/${encodeURIComponent(l.id)}` }, plekIcoon(l), h('span', { class: 'grow cut' }, h('b', {}, l.naam), l.alleenLezen ? h('span', { class: 'small soft' }, ' alleen-lezen') : null), vak);
    }) : empty(leeg))), vakken];
  };
  const [lokaal, a] = kolom('Lokale schijven', staat.locaties.filter((l) => l.lokaal), 'Geen lokale schijven gekoppeld.');
  const [remotes, b] = kolom('Remotes', staat.locaties.filter((l) => !l.lokaal), 'Nog geen remotes ingesteld.');
  opslag.append(lokaal, remotes);
  tekenTegels(); tekenMeldingen(); haalMeldingen().catch(() => {}); ruimte([...a, ...b]);
  return volg((wat) => { if (wat === 'taken') tekenTegels(); if (wat === 'klaar') haalMeldingen().catch(() => {}); });
}
