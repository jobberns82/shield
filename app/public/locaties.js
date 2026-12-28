// Locaties: remotes maken, testen en verwijderen, en de gekoppelde lokale schijven.
import { h, api, icon, iconButton, button, head, empty, menu, ask, toast, field, options, say } from './core.js';
import { staat, laadLocaties, laadTaken } from './staat.js';
import { dienstIcoon } from './logos.js';
import { ruimte } from './overzicht.js';

const rc = (cmd, p = {}) => api('api/rc/' + cmd, p);
const VEELGEBRUIKT = ['sftp', 'smb', 'webdav', 's3', 'b2', 'drive', 'onedrive', 'dropbox', 'pcloud', 'mega', 'ftp', 'crypt'];
const eersteRegel = (t) => String(t || '').split('\n').map((x) => x.trim()).find(Boolean) || '';
let providers = null;
const laadProviders = async () => (providers ||= ((await rc('config/providers')).providers || []).filter((p) => !p.Hide).sort((a, b) => a.Name.localeCompare(b.Name)));
const soort = (type) => providers?.find((p) => p.Name === type);
const viaBrowser = (p) => !!p && p.Options.some((o) => o.Name === 'token') && p.Options.some((o) => o.Name === 'client_id');
const typeNaam = (p) => { const kort = (p.Description || '').split(/[(,]/)[0].trim(); return kort && kort.toLowerCase() !== p.Name ? `${kort} (${p.Name})` : p.Name; };

async function test(naam, regel) {
  say(regel, 'Verbinding testen…', 'soft');
  try {   // korte wachttijden, zodat een onbereikbare server snel een melding geeft
    const { list = [] } = await rc('operations/list', { fs: naam + ':', remote: '', opt: { dirsOnly: true, noModTime: true }, _config: { ConnectTimeout: 10e9, Timeout: 20e9, LowLevelRetries: 1 } });
    say(regel, `Verbinding werkt, ${list.length === 1 ? '1 map' : list.length + ' mappen'} in de hoofdmap.`, 'good');
  } catch (e) { say(regel, e.message, 'error'); }
}

export async function locaties(page, [actie, naam]) {
  await laadProviders().catch(() => {});
  if (actie === 'nieuw') return nieuw(page);
  if (actie === 'inloggen' && staat.locaties.some((l) => !l.lokaal && l.naam === naam)) return nieuw(page, naam);
  const remotes = staat.locaties.filter((l) => !l.lokaal), schijven = staat.locaties.filter((l) => l.lokaal), vakken = [];
  const vak = (id) => { const v = h('span', { class: 'space' }); vakken.push({ id, vak: v }); return v; };

  async function verwijder(r) {
    const gebruikt = staat.taken.filter((t) => t.vanLoc === r.id || t.naarLoc === r.id).map((t) => `"${t.naam}"`);
    if (!await ask('Remote verwijderen', `De remote "${r.naam}" wordt uit Shield verwijderd. De bestanden op de remote blijven bestaan.${gebruikt.length ? `\n\nIn gebruik bij: ${gebruikt.join(', ')}. ${gebruikt.length === 1 ? 'Deze taak werkt' : 'Deze taken werken'} daarna niet meer.` : ''}`, 'Verwijderen', true)) return;
    try { await rc('config/delete', { name: r.naam }); await laadLocaties(); page.replaceChildren(); await locaties(page, []); } catch (e) { toast(e.message, 'error'); }
  }
  const remoteRij = (r) => {
    const p = soort(r.type), uitslag = h('span', { class: 'small', role: 'status' });
    const meer = iconButton('dots', 'Meer', () => menu(meer, [viaBrowser(p) && ['key', 'Opnieuw inloggen', () => { location.hash = `#/locaties/inloggen/${encodeURIComponent(r.naam)}`; }], ['trash', 'Verwijderen', () => verwijder(r), 'error']]));
    return h('div', { class: 'row place wide' }, dienstIcoon(r.type, r), h('span', { class: 'grow' }, h('b', { class: 'cut' }, r.naam), h('span', { class: 'small soft cut' }, p ? typeNaam(p) : r.type), uitslag), vak(r.id),
      h('div', { class: 'tools' }, iconButton('plug', 'Verbinding testen', () => test(r.naam, uitslag)), h('a', { class: 'icon', title: 'Openen in Verkenner', 'aria-label': 'Openen in Verkenner', href: `#/verkenner/${encodeURIComponent(r.id)}` }, icon('folder')), meer));
  };
  page.append(head('Locaties', h('a', { class: 'btn primary', href: '#/locaties/nieuw' }, 'Nieuwe remote')),
    h('div', { class: 'panel glass' }, h('h2', {}, 'Remotes'), h('div', { class: 'rows' }, remotes.length ? remotes.map(remoteRij) : empty('Nog geen remotes. Een remote is een verbinding met cloudopslag of een server.'))),
    h('div', { class: 'panel glass' }, h('h2', {}, 'Lokale schijven'), h('div', { class: 'rows' }, schijven.length ? schijven.map((l) => h('div', { class: 'row place wide' }, icon('disk'),
      h('span', { class: 'grow' }, h('b', { class: 'cut' }, l.naam), h('span', { class: 'small soft cut' }, l.alleenLezen ? 'Alleen-lezen, kan geen doel zijn' : 'Lezen en schrijven')), vak(l.id),
      h('div', { class: 'tools' }, h('a', { class: 'icon', title: 'Openen in Verkenner', 'aria-label': 'Openen in Verkenner', href: `#/verkenner/${encodeURIComponent(l.id)}` }, icon('folder'))))) : empty('Geen lokale schijven gekoppeld.')),
    h('p', { class: 'small soft foottext' }, 'Een schijf of map toevoegen: koppel die in de compose van Shield aan /mnt/<naam> en start de container opnieuw. Met :ro erachter is de koppeling alleen-lezen.')));
  ruimte(vakken);
}

/* ---------- nieuwe remote, of opnieuw inloggen bij een bestaande ---------- */
async function nieuw(page, bestaand = '') {
  let remote = bestaand, type = bestaand ? staat.locaties.find((l) => l.naam === bestaand && !l.lokaal).type : '', vraag = null, klaar = false, weg = false;
  const fout = h('p', { class: 'error lines', role: 'alert' }), kaart = h('div', { class: 'panel glass card narrow' });
  const update = (parameters, opt) => rc('config/update', { name: remote, parameters, opt: { nonInteractive: true, ...opt } });
  const antwoord = (state, result) => update({}, { obscure: true, continue: true, state, result });
  page.append(h('div', { class: 'head' }, h('a', { class: 'icon', href: '#/locaties', title: 'Terug', 'aria-label': 'Terug' }, icon('back')), h('h1', { class: 'grow cut' }, bestaand ? `Opnieuw inloggen: ${bestaand}` : 'Nieuwe remote')), kaart);

  // Weg van de pagina voordat alles is ingevuld: de half gemaakte remote opruimen. Een bestaande wordt nooit verwijderd.
  const ruimOp = () => {
    if (!remote || bestaand || klaar) return;
    fetch('api/rc/config/delete', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SH': '1' }, body: JSON.stringify({ name: remote }), keepalive: true }).catch(() => {});
    remote = '';
  };
  window.addEventListener('pagehide', ruimOp);

  // rclone is klaar, of stelt een vervolgvraag
  async function verwerk(r) {
    for (;;) {
      if (r.Error) fout.textContent = r.Error;
      if (!r.State) break;
      const o = r.Option || {};
      if ((bestaand && o.Name === 'config_refresh_token') || o.Name === 'config_is_local') { r = await antwoord(r.State, 'false'); continue; }   // het nieuwe token staat er al; de server heeft geen browser
      vraag = { state: r.State, option: o }; toonVraag(o, r.Error);
      return;
    }
    klaar = true;
    await laadLocaties(); await laadTaken();
    toast(bestaand ? 'Opnieuw ingelogd.' : `Remote "${remote}" aangemaakt.`);
    if (!weg) location.hash = '#/locaties';
  }
  const vorm = (label, werk, ...inhoud) => {
    const ok = h('button', { type: 'submit', class: 'btn primary' }, label);
    kaart.replaceChildren(h('form', { class: 'stack', autocomplete: 'off', onsubmit: async (e) => {
      e.preventDefault();
      if (ok.disabled) return;
      ok.disabled = true; fout.textContent = '';
      try { await werk(); } catch (err) { fout.textContent = err.message; }
      ok.disabled = false;
    } }, inhoud, fout, h('div', { class: 'actions' }, h('a', { class: 'btn', href: '#/locaties' }, 'Annuleren'), ok)));
  };

  function toonVraag(o, melding = '') {
    fout.textContent = melding || '';
    if (o.Name === 'config_token') {
      const opdracht = ((o.Help || '').match(/rclone authorize[^\n]*/) || [`rclone authorize "${type}"`])[0].trim(), token = h('textarea', { rows: 4, class: 'mono', placeholder: '{"access_token":"…"}', spellcheck: 'false', autocapitalize: 'none', required: true });
      vorm(bestaand ? 'Token opslaan' : 'Volgende', async () => {
        const m = token.value.match(/\{[\s\S]*\}/);   // alleen het token, ook als er meer tekst is meegeplakt
        if (!m) throw new Error('Dit is geen geldig token. Het begint met {"access_token" en eindigt met }.');
        try { JSON.parse(m[0]); } catch (e) { throw new Error('Het token is niet volledig. Kopieer de hele regel opnieuw.'); }
        await verwerk(vraag.state ? await antwoord(vraag.state, m[0]) : await update({ token: m[0] }));
      }, h('p', {}, 'Deze dienst vraagt eenmalig om toestemming via een browser. Dat gaat met rclone op een computer.'),
      h('ol', { class: 'plan' }, h('li', {}, 'Installeer rclone op een computer met een browser: ', h('a', { class: 'link', href: 'https://rclone.org/downloads/', target: '_blank', rel: 'noopener' }, 'rclone.org/downloads'), '.'),
        h('li', {}, 'Open een terminal, voer deze opdracht uit en geef in de browser toestemming:', kopieerbaar(opdracht)),
        h('li', {}, 'Kopieer het token uit de terminal: de tekst tussen de twee pijlen, die begint met {"access_token".')), field('Token', token));
      return;
    }
    const v = veld(o, '', o.DefaultStr || '');
    vorm('Volgende', async () => verwerk(await antwoord(vraag.state, v.invoer.value.trim())), h('p', { class: 'lines' }, metLinks(o.Help)), v.vak);
  }

  if (bestaand) { vraag = { state: '', option: { Name: 'config_token' } }; toonVraag(vraag.option); }
  else {
    const naam = h('input', { required: true, maxlength: 64, placeholder: 'Bijvoorbeeld: cloud', autocapitalize: 'none', spellcheck: 'false' }), keuze = h('select', { required: true }), velden = h('div', { class: 'stack' });
    const groep = (label, lijst) => h('optgroup', { label }, lijst.map((p) => h('option', { value: p.Name }, typeNaam(p))));
    keuze.append(h('option', { value: '' }, 'Kies een type'), groep('Veelgebruikt', VEELGEBRUIKT.map(soort).filter(Boolean)), groep('Alle typen', providers || []));
    let invoer = [];
    const toonVelden = (aanbieder = '') => {
      const p = soort(keuze.value);
      velden.replaceChildren(); invoer = [];
      if (!p) return;
      const gezien = new Set(), past = (o) => { if (!o.Provider) return true; if (!aanbieder) return false; const niet = o.Provider.startsWith('!'), l = o.Provider.replace('!', '').split(','); return l.includes(aanbieder) !== niet; };
      const lijst = p.Options.filter((o) => !o.Hide && !['token', 'description'].includes(o.Name) && (o.Name === 'provider' || past(o))).filter((o) => { const k = o.Name + !!o.Advanced; return !gezien.has(k) && gezien.add(k); });
      const maak = (o) => {
        const v = veld(o, aanbieder, o.Name === 'provider' && aanbieder ? aanbieder : undefined);
        if (o.Name === 'provider') v.invoer.addEventListener('change', () => toonVelden(v.invoer.value));
        invoer.push({ o, el: v.invoer });
        return v.vak;
      };
      const extra = lijst.filter((o) => o.Advanced);
      velden.append(...(viaBrowser(p) ? [h('p', { class: 'small soft' }, 'Inloggen gaat via de browser, in de volgende stap. Client ID en secret kunnen meestal leeg blijven.')] : []), ...lijst.filter((o) => !o.Advanced).map(maak));
      if (extra.length) velden.append(h('details', { class: 'more' }, h('summary', {}, 'Geavanceerd'), h('div', { class: 'stack' }, extra.map(maak))));
    };
    keuze.addEventListener('change', () => toonVelden());
    vorm('Aanmaken', async () => {
      const wil = naam.value.trim();
      if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(wil)) throw new Error('Gebruik voor de naam letters, cijfers, punt, streepje of underscore, zonder spaties.');
      if (staat.locaties.some((l) => !l.lokaal && l.naam.toLowerCase() === wil.toLowerCase())) throw new Error(`Er bestaat al een remote met de naam "${wil}".`);
      const leeg = invoer.filter((i) => i.o.Required && !i.el.value.trim()).map((i) => i.o.Name);
      if (leeg.length) throw new Error(`Vul de verplichte velden in: ${leeg.join(', ')}.`);
      const parameters = Object.fromEntries(invoer.map((i) => [i.o.Name, i.el.value.trim(), i.o.Type === 'bool' ? String(i.o.Default === true || i.o.Default === 'true') : i.o.DefaultStr || '']).filter(([, w, std]) => w !== '' && w !== std).map(([k, w]) => [k, w]));
      type = keuze.value; remote = wil;
      try { await verwerk(await rc('config/create', { name: wil, type, parameters, opt: { nonInteractive: true, obscure: true } })); } catch (e) { ruimOp(); throw e; }
    }, h('div', { class: 'fields' }, field('Naam', naam), field('Type', keuze)), velden);
    naam.focus({ preventScroll: true });
  }
  return () => { weg = true; window.removeEventListener('pagehide', ruimOp); ruimOp(); };
}

// Eén instelling van rclone als invoerveld. De namen en de korte uitleg komen van rclone zelf (Engels).
function veld(o, aanbieder, waarde) {
  const std = o.DefaultStr || '', mag = (o.Examples || []).filter((e) => !e.Provider || (aanbieder && (e.Provider.startsWith('!') ? !e.Provider.slice(1).split(',').includes(aanbieder) : e.Provider.split(',').includes(aanbieder))));
  let invoer, extra = null;
  if (o.Type === 'bool') { invoer = h('select'); options(invoer, [['true', 'Ja'], ['false', 'Nee']], waarde || String(o.Default === true || o.Default === 'true')); }
  else if (mag.length && (o.Exclusive || o.Name === 'provider')) {
    invoer = h('select'); options(invoer, [...(o.Required ? [] : [['', 'Standaard']]), ...mag.map((e) => [e.Value, e.Value + (e.Help ? ' · ' + eersteRegel(e.Help) : '')])], waarde ?? std);
  } else {
    invoer = h('input', { type: o.IsPassword ? 'password' : 'text', value: waarde ?? '', placeholder: std ? `Standaard: ${std}` : '', autocomplete: o.IsPassword ? 'new-password' : 'off', autocapitalize: 'none', spellcheck: 'false' });
    if (mag.length) { extra = h('datalist', { id: `keuzes-${o.Name}` }, mag.map((e) => h('option', { value: e.Value }, eersteRegel(e.Help)))); invoer.setAttribute('list', extra.id); }
  }
  return { invoer, vak: h('div', {}, field(`${o.Name || 'Antwoord'}${o.Required ? ' (verplicht)' : ''}`, invoer), extra, o.Help ? h('p', { class: 'small soft', lang: 'en' }, eersteRegel(o.Help)) : null) };
}
function kopieerbaar(tekst) {
  const code = h('code', { class: 'mono' }, tekst);
  return h('div', { class: 'copy' }, code, iconButton('copy', 'Kopiëren', async () => {
    try { await navigator.clipboard.writeText(tekst); toast('Gekopieerd.'); }
    catch (e) { const r = document.createRange(); r.selectNodeContents(code); const s = getSelection(); s.removeAllRanges(); s.addRange(r); toast('Geselecteerd. Kopieer met Ctrl+C of ⌘C.'); }   // via http is er geen toegang tot het klembord
  }));
}
const metLinks = (tekst) => String(tekst || '').trim().split(/(https?:\/\/[^\s"'<>]+)/g).map((d, i) => {
  if (i % 2 === 0) return d;
  const url = d.replace(/[.,;:)]+$/, '');
  return [h('a', { class: 'link', href: url, target: '_blank', rel: 'noopener' }, url), d.slice(url.length)];
});
