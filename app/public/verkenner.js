// Verkenner: bekijken wat er op een locatie staat. Alleen lezen.
import { h, api, icon, head, empty, options } from './core.js';
import { staat } from './staat.js';
import { plekIcoon } from './overzicht.js';
import { grootte, datumTijd } from './tekst.js';

const FOTO = /\.(jpe?g|png|webp|gif|avif|heic|heif|nef|cr2|cr3|arw|dng|tiff?)$/i, WEB = /\.(jpe?g|png|gif|webp|avif)$/i, VIDEO = /\.(mp4|mov|mkv|avi|m4v|wmv|webm|mts)$/i;
const groottes = new Map();   // map -> bytes, zolang de app open is
let volgorde = 'naam', verborgen = false;
const vergelijk = new Intl.Collator('nl', { numeric: true, sensitivity: 'base' }).compare;

export async function verkenner(page, [id, ...pad]) {
  const plek = staat.locaties.find((l) => l.id === id) || staat.locaties[0];
  if (!plek) { page.append(head('Verkenner'), h('div', { class: 'panel glass' }, empty('Geen locaties.'))); return; }
  const map = pad.filter((x) => x && x !== '.' && x !== '..').join('/');
  const naar = (p) => `#/verkenner/${[plek.id, ...(p ? p.split('/') : [])].map(encodeURIComponent).join('/')}`;
  const fs = (p) => (plek.lokaal ? `${plek.id}/${p}` : plek.id + p);
  const zoek = h('input', { type: 'search', placeholder: 'Zoeken in deze map', 'aria-label': 'Zoeken in deze map' }), sorteer = h('select', { 'aria-label': 'Sorteren' }), lijst = h('div', { class: 'rows' }), voet = h('p', { class: 'small soft foottext' });
  options(sorteer, [['naam', 'Naam'], ['grootte', 'Grootte'], ['datum', 'Datum']], volgorde);
  const delen = map ? map.split('/') : [];
  page.append(head('Verkenner'), h('div', { class: 'filters places' }, staat.locaties.map((l) => h('a', { class: l === plek ? 'active' : '', href: `#/verkenner/${encodeURIComponent(l.id)}` }, plekIcoon(l), l.naam))),
    h('div', { class: 'panel glass' }, h('div', { class: 'head bar' }, h('nav', { class: 'crumbs grow', 'aria-label': 'Pad' }, [[plek.naam, ''], ...delen.map((d, i) => [d, delen.slice(0, i + 1).join('/')])].map(([naam, p], i, alle) =>
      [i ? h('span', { class: 'soft' }, '/') : null, h('a', { href: naar(p), class: i === alle.length - 1 ? 'now' : 'soft' }, naam)])), zoek, sorteer), lijst, voet));
  lijst.append(h('p', { class: 'soft' }, 'Laden…'));

  let items = [], weg = false, wacht = null;
  const maat = (i) => (i.map ? groottes.get(fs(i.pad)) : i.grootte);
  const adres = (i) => 'api/sync/bestand?' + new URLSearchParams({ plek: plek.id, pad: i.pad });
  function foto(i) {
    const el = h('dialog', { class: 'photo', 'aria-label': i.naam, onclick: () => el.close(), onclose: () => el.remove() }, h('img', { src: adres(i), alt: i.naam }), h('p', { class: 'small cut' }, i.naam));
    document.body.append(el); el.showModal();
  }
  function rij(i) {
    const toon = !i.map && WEB.test(i.naam) && i.grootte <= 30 * 1048576, m = maat(i), symbool = () => icon(i.map ? 'folder' : FOTO.test(i.naam) ? 'photo' : VIDEO.test(i.naam) ? 'video' : 'file');
    const beeld = toon && i.grootte <= 4 * 1048576 ? h('img', { class: 'thumb', loading: 'lazy', alt: '', src: adres(i), onerror: (e) => e.target.replaceWith(symbool()) }) : symbool();
    const inhoud = [beeld, h('span', { class: 'cut name' }, i.naam), h('span', { class: 'small soft num' }, m == null ? (i.map ? '…' : '') : grootte(m)), h('span', { class: 'small soft num date' }, datumTijd(i.tijd))];
    return i.map ? h('a', { class: 'row file map', href: naar(i.pad), title: i.naam }, inhoud) : toon ? h('button', { type: 'button', class: 'row file', title: i.naam, onclick: () => foto(i) }, inhoud) : h('div', { class: 'row file', title: i.naam }, inhoud);
  }
  function teken() {
    const f = zoek.value.trim().toLowerCase(), zicht = items.filter((i) => verborgen || !i.naam.startsWith('.')), dicht = items.length - zicht.length;
    const uit = zicht.filter((i) => i.naam.toLowerCase().includes(f)).sort((a, b) => (b.map - a.map) || (volgorde === 'grootte' ? (maat(b) ?? -1) - (maat(a) ?? -1) : volgorde === 'datum' ? new Date(b.tijd) - new Date(a.tijd) : 0) || vergelijk(a.naam, b.naam));
    lijst.replaceChildren(...(uit.length ? uit.map(rij) : [empty(f ? 'Niets gevonden.' : 'Deze map is leeg.')]));
    const mappen = zicht.filter((i) => i.map), telt = mappen.some((i) => maat(i) == null), som = zicht.reduce((t, i) => t + Math.max(0, maat(i) || 0), 0);
    voet.replaceChildren([mappen.length ? `${mappen.length} ${mappen.length === 1 ? 'map' : 'mappen'}` : '', zicht.length > mappen.length ? `${zicht.length - mappen.length} ${zicht.length - mappen.length === 1 ? 'bestand' : 'bestanden'}` : '', zicht.length ? (telt ? 'minstens ' : '') + grootte(som) : ''].filter(Boolean).join(' · '),
      ...(dicht || verborgen ? [' ', h('button', { type: 'button', class: 'link', onclick: () => { verborgen = !verborgen; teken(); } }, verborgen ? 'Verborgen bestanden niet tonen' : `${dicht} verborgen tonen`)] : []));
  }
  zoek.addEventListener('input', teken);
  sorteer.addEventListener('change', () => { volgorde = sorteer.value; teken(); });
  // Mapgroottes op de achtergrond, twee tegelijk; stopt zodra je verder klikt.
  async function meet() {
    const rij = items.filter((i) => i.map && maat(i) == null && !i.naam.startsWith('.'));
    const werk = async () => {
      for (let i; !weg && (i = rij.shift());) {
        try { groottes.set(fs(i.pad), (await api('api/rc/operations/size', { fs: fs(i.pad) })).bytes); } catch (e) { groottes.set(fs(i.pad), -1); }
        wacht ||= setTimeout(() => { wacht = null; if (!weg) teken(); }, 300);
      }
    };
    await Promise.all([werk(), werk()]);
  }
  api('api/sync/lijst?' + new URLSearchParams({ plek: plek.id, pad: map })).then((d) => { if (weg) return; items = d.items; teken(); meet(); })
    .catch((e) => { if (!weg) lijst.replaceChildren(h('div', { class: 'row error' }, e.message)); });
  return () => { weg = true; };
}
