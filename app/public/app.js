// Schil van Shield: inloggen, zijbalk en pagina's.
import { h, api, icon, iconButton, toast, themeSwitch, brand, whenLoggedOut } from './core.js';
import { staat, laadLocaties, laadTaken, peil, stopPeilen } from './staat.js';
import { runVlak } from './run.js';
import { overzicht } from './overzicht.js';
import { taken } from './taken.js';
import { locaties } from './locaties.js';
import { verkenner } from './verkenner.js';
import { logboek, prullenbak } from './logboek.js';
import { instellingen } from './instellingen.js';

const NAV = [['overzicht', 'home', 'Overzicht', overzicht], ['taken', 'tasks', 'Taken', taken], ['locaties', 'cloud', 'Locaties', locaties], ['verkenner', 'folder', 'Verkenner', verkenner],
  ['prullenbak', 'trash', 'Prullenbak', prullenbak], ['logboek', 'log', 'Logboek', logboek], ['instellingen', 'gear', 'Instellingen', instellingen]];
const root = document.getElementById('root');
const passkeys = window.passkeyUi({ app: 'Shield', post: (pad, body) => api(`api/${pad}`, body), klas: { ja: 'btn primary', nee: 'btn' } });
const app = { start, passkeys };
let stop = () => {}, bezigMetStart = null;

const sluitVensters = () => { document.querySelector('.menu')?.remove(); document.querySelectorAll('dialog').forEach((d) => { if (!d.locked?.()) d.close(); }); };

// ---------- inloggen ----------
function inloggen() {
  const s = staat.sessie, eerste = s.registreren;
  const veld = (name, label, extra) => h('input', { name, placeholder: label, 'aria-label': label, required: true, ...extra });
  const gebruiker = veld('gebruiker', 'Gebruikersnaam', { autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false' }), ww = veld('wachtwoord', 'Wachtwoord', { type: 'password', autocomplete: eerste ? 'new-password' : 'current-password' }), nogmaals = veld('nogmaals', 'Herhaal wachtwoord', { type: 'password', autocomplete: 'new-password' });
  const code = h('input', { name: 'code', inputmode: 'text', autocomplete: 'one-time-code', placeholder: 'Code of herstelcode', 'aria-label': 'Code uit de authenticator-app of een herstelcode', autocapitalize: 'none', spellcheck: 'false' }), onthoud = h('input', { type: 'checkbox', checked: true });
  const tweede = h('div', { class: 'stack', hidden: true }, code, h('label', { class: 'check' }, onthoud, h('span', {}, 'Dit apparaat 30 dagen onthouden')));
  const fout = h('p', { class: 'small error', role: 'alert' }), ok = h('button', { class: 'btn primary', type: 'submit' }, eerste ? 'Account aanmaken' : 'Inloggen'), pas = h('button', { type: 'button', class: 'btn pk-login', hidden: true }, 'Inloggen met passkey');
  const verstuur = async (e) => {
    e.preventDefault();
    if (ok.disabled) return;
    fout.className = 'small error'; fout.textContent = '';
    if (eerste && ww.value !== nogmaals.value) { fout.textContent = 'De wachtwoorden zijn niet gelijk.'; return; }
    ok.disabled = true;
    try { await api(eerste ? 'api/registreren' : 'api/inloggen', { gebruiker: gebruiker.value, wachtwoord: ww.value, ...(tweede.hidden ? {} : { code: code.value, onthoud: onthoud.checked }) }); await start(); }
    catch (err) {
      fout.textContent = err.message;
      if (err.data?.need2fa) { fout.className = 'small soft'; tweede.hidden = false; code.focus(); } else if (tweede.hidden) ww.select(); else code.select();
    }
    ok.disabled = false;
  };
  const doos = s.kapot ? h('div', { class: 'glass box' }, brand(), h('p', { class: 'error' }, s.kapot))
    : h('form', { class: 'glass box', onsubmit: verstuur }, brand(), eerste ? h('p', { class: 'small soft' }, 'Maak een account aan. Het wachtwoord heeft minstens 8 tekens.') : null, gebruiker, ww, eerste ? nogmaals : null, tweede, fout, ok, eerste ? null : pas);
  root.replaceChildren(h('div', { class: 'login' }, doos, h('div', { class: 'under' }, h('span', { class: 'small soft' }, `Shield ${s.app}`), themeSwitch())));
  if (s.kapot) return;
  if (!eerste) { passkeys.koppel(pas, { klaar: start, fout: (t) => { fout.className = 'small error'; fout.textContent = t; } }); passkeys.toon(pas); }
  gebruiker.focus();
}

// ---------- schil ----------
async function schil() {
  const main = h('main'), view = h('div'), probleem = h('div'), run = runVlak();
  const links = NAV.map(([id, symbool, naam]) => h('a', { href: `#/${id}`, 'data-id': id }, icon(symbool), h('span', {}, naam)));
  const burger = iconButton('menu', 'Menu', () => zet(!zij.classList.contains('open')), { class: 'icon burger', 'aria-expanded': 'false' });
  const zet = (open) => { zij.classList.toggle('open', open); burger.setAttribute('aria-expanded', String(open)); };
  const uit = async () => { try { await api('api/uitloggen', {}); } catch (e) { toast(e.message, 'error'); } await start(); };
  const zij = h('nav', { class: 'side', 'aria-label': 'Menu' }, h('div', { class: 'top' }, brand(), burger),
    h('div', { class: 'items' }, links, h('div', { class: 'foot' }, themeSwitch(), h('div', { class: 'under' }, h('span', {}, `Shield ${staat.sessie.app}`), iconButton('logout', 'Uitloggen', uit)))));
  main.append(probleem, run.vak, view);
  root.replaceChildren(h('div', { class: 'shell' }, zij, main));

  async function gegevens() {
    try { await laadLocaties(); await laadTaken(); probleem.replaceChildren(); }
    catch (e) { if (e.status !== 401) probleem.replaceChildren(h('div', { class: 'banner glass bad' }, h('b', { class: 'grow' }, e.message), h('button', { type: 'button', class: 'btn', onclick: async () => { await gegevens(); route(); } }, 'Opnieuw proberen'))); }
  }
  let opruimen = null, beurt = 0;
  async function route() {
    const mijn = ++beurt;
    sluitVensters(); zet(false);
    if (typeof opruimen === 'function') opruimen();
    opruimen = null;
    let delen;
    try { delen = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent); } catch (e) { delen = []; }
    const [id, , , teken] = NAV.find((n) => n[0] === delen[0]) || NAV[0], page = h('section');
    for (const a of links) { a.classList.toggle('active', a.dataset.id === id); if (a.dataset.id === id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
    view.replaceChildren(page); window.scrollTo(0, 0);
    try { const klaar = await teken(page, delen.slice(1), app); if (mijn === beurt) opruimen = klaar; else if (typeof klaar === 'function') klaar(); }
    catch (e) { if (mijn === beurt) page.append(h('div', { class: 'banner glass bad' }, h('b', {}, e.message || 'Deze pagina kon niet worden getoond.'))); }
  }
  window.addEventListener('hashchange', route);
  const zichtbaar = () => { if (!document.hidden) peil(); };
  document.addEventListener('visibilitychange', zichtbaar);
  stop = () => { beurt++; if (typeof opruimen === 'function') opruimen(); run.los(); stopPeilen(); window.removeEventListener('hashchange', route); document.removeEventListener('visibilitychange', zichtbaar); stop = () => {}; };
  await gegevens();
  peil();
  await route();
}

// Eén start tegelijk: ook als meerdere verzoeken melden dat de sessie voorbij is.
function start() { bezigMetStart ||= begin().finally(() => { bezigMetStart = null; }); return bezigMetStart; }
async function begin() {
  stop(); sluitVensters();
  try { staat.sessie = await api('api/sessie'); }
  catch (e) {
    root.replaceChildren(h('div', { class: 'login' }, h('div', { class: 'glass box' }, brand(), h('p', { class: 'soft' }, 'Shield is niet bereikbaar. Er wordt opnieuw geprobeerd.'))));
    setTimeout(start, 5000);
    return;
  }
  if (staat.sessie.ingelogd) await schil(); else inloggen();
}
whenLoggedOut(() => { if (staat.sessie?.ingelogd) { staat.sessie.ingelogd = false; start(); } });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
start();
