// Instellingen: meldingen, back-up van de instellingen en beveiliging.
import { h, api, button, field, dialog, codeDialog, toast, ask, head, say, plural } from './core.js';
import { staat, laadTaken } from './staat.js';

const kaart = (titel, ...inhoud) => h('div', { class: 'panel glass card' }, h('h2', {}, titel), ...inhoud);
const voet = (...inhoud) => h('div', { class: 'foot' }, ...inhoud);
const geheim = (name, autocomplete) => h('input', { name, type: 'password', autocomplete, required: true });

export function instellingen(page, _rest, app) {
  page.append(head('Instellingen'), h('div', { class: 'grid cards' }, h('div', { class: 'column' }, meldingen(), backup(), over()), h('div', { class: 'column' }, wachtwoord(), tweestaps(app), passkeys(app))));
}

// ---------- meldingen ----------
const bytes = (k) => Uint8Array.from(atob(k.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
function meldingen() {
  const stand = h('p', { class: 'small soft', role: 'status' }, 'Laden…'), knoppen = voet();
  async function teken() {
    knoppen.replaceChildren();
    if (!window.isSecureContext) return say(stand, 'Meldingen werken alleen via een https-adres.', 'soft');
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return say(stand, 'Niet beschikbaar in deze browser. Op een iPhone of iPad: zet Shield op het beginscherm en open de app daar.', 'soft');
    let abo;
    try { await navigator.serviceWorker.register('sw.js'); abo = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); } catch (e) { return say(stand, 'Meldingen konden niet worden geladen.', 'error'); }
    say(stand, abo ? 'Ingeschakeld op dit apparaat.' : 'Uitgeschakeld op dit apparaat.', 'soft');
    knoppen.append(button(abo ? 'Uitschakelen' : 'Inschakelen', async () => {
      try {
        if (abo) { await api('api/push/afmelden', { endpoint: abo.endpoint }); await abo.unsubscribe(); }
        else {   // eerst toestemming vragen: sommige browsers eisen dat dit direct op de klik volgt
          if (await Notification.requestPermission() !== 'granted') return say(stand, 'Meldingen zijn geblokkeerd. Sta ze toe in de instellingen van de browser of het apparaat.', 'error');
          const { publiek } = await api('api/push/status'), reg = await navigator.serviceWorker.ready;
          await api('api/push/abonneer', { abonnement: (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(publiek) })).toJSON() });
        }
        await teken();
      } catch (e) { say(stand, e.message, 'error'); }
    }, abo ? '' : 'primary'));
    if (abo) knoppen.append(button('Testmelding', async () => { await api('api/push/test', {}); toast('Testmelding verstuurd.'); }));
  }
  teken();
  return kaart('Pushmeldingen', h('p', { class: 'soft' }, 'Bij problemen en verschillen in geplande runs, en bij taken met "Melding bij een geslaagde run".'), stand, knoppen);
}

// ---------- back-up ----------
function backup() {
  const stand = h('p', { class: 'small', role: 'status' }), bestand = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
  bestand.addEventListener('change', async () => {
    const f = bestand.files[0]; bestand.value = '';
    if (!f) return;
    let k;
    try { if (f.size > 900000) throw 0; k = JSON.parse(await f.text()); if (k?.soort !== 'shield-reservekopie' || !Array.isArray(k.taken)) throw 0; } catch (e) { return say(stand, 'Dit is geen back-up van Shield.', 'error'); }
    if (!await ask('Back-up terugzetten', `${plural(k.taken.length, 'taak', 'taken')} uit ${f.name}. Bestaande taken worden bijgewerkt, andere blijven staan. De planning van teruggezette taken staat daarna uit.`, 'Terugzetten')) return;
    try { const r = await api('api/sync/reservekopie', { kopie: k }); await laadTaken(); say(stand, `${r.toegevoegd} toegevoegd, ${r.bijgewerkt} bijgewerkt. Schakel de planning per taak weer in.`, 'good'); } catch (e) { say(stand, e.message, 'error'); }
  });
  const download = async () => {
    const k = await api('api/sync/reservekopie'), url = URL.createObjectURL(new Blob([JSON.stringify(k, null, 2)], { type: 'application/json' })), a = h('a', { href: url, download: `shield-backup-${new Date().toLocaleDateString('sv-SE')}.json` });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  return kaart('Back-up van Shield', h('p', { class: 'soft' }, 'Taken en instellingen als bestand. Remotes en wachtwoorden zitten er niet in; die staan in rclone.conf in de configuratiemap.'), stand, bestand, voet(button('Downloaden', download), button('Terugzetten', () => bestand.click())));
}

// ---------- over ----------
function over() {
  const nieuw = h('span', { class: 'soft' });
  (async () => {   // de nieuwste rclone volgt met de volgende versie van het image
    const r = await fetch('https://api.github.com/repos/rclone/rclone/releases/latest', { credentials: 'omit' }), t = r.ok && (await r.json()).tag_name;
    const getal = (v) => String(v).replace(/^v/, '').split(/[.-]/).slice(0, 3).map((n) => parseInt(n, 10) || 0);
    const nieuwer = (a, b) => { const x = getal(a), y = getal(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
    if (t && staat.rclone) nieuw.textContent = nieuwer(t, staat.rclone) ? ` (${t} beschikbaar)` : ' (actueel)';   // een nieuwere versie dan de laatste release is ook actueel
  })().catch(() => {});
  return kaart('Over', h('dl', { class: 'kv' }, h('dt', {}, 'Shield'), h('dd', {}, staat.sessie.app), h('dt', {}, 'rclone'), h('dd', {}, staat.rclone || 'Onbekend', nieuw)));
}

// ---------- beveiliging ----------
function wachtwoord() {
  const huidig = geheim('huidig', 'current-password'), nieuw = geheim('nieuw', 'new-password'), nogmaals = geheim('nogmaals', 'new-password'), stand = h('p', { class: 'small', role: 'status' });
  return h('form', { class: 'panel glass card', onsubmit: async (e) => {
    e.preventDefault();
    if (nieuw.value !== nogmaals.value) return say(stand, 'De nieuwe wachtwoorden zijn niet gelijk.', 'error');
    try { await api('api/wachtwoord', { huidig: huidig.value, nieuw: nieuw.value }); e.target.reset(); say(stand, 'Gewijzigd. Andere apparaten zijn uitgelogd.', 'good'); } catch (err) { say(stand, err.message, 'error'); }
  } }, h('h2', {}, 'Wachtwoord'), h('input', { type: 'text', name: 'username', autocomplete: 'username', value: staat.sessie.gebruiker, hidden: true }),
  field('Huidig wachtwoord', huidig), field('Nieuw wachtwoord', nieuw), field('Herhaal nieuw wachtwoord', nogmaals), stand, voet(h('button', { type: 'submit', class: 'btn' }, 'Wijzigen')));
}
const passkeys = (app) => kaart('Passkeys', h('p', { class: 'soft' }, 'Inloggen met gezichtsherkenning, vingerafdruk of toegangscode, zonder wachtwoord en code.'), voet(button('Beheren', () => app.passkeys.beheer())));

function tweestaps(app) {
  const aan = staat.sessie.tfa;
  return kaart('Tweestapsverificatie', h('p', { class: 'soft' }, aan ? 'Ingeschakeld. Bij het inloggen vraagt Shield om een code uit de authenticator-app.' : 'Uitgeschakeld. Voegt bij het inloggen een code uit een authenticator-app toe.'), voet(button(aan ? 'Uitschakelen' : 'Inschakelen', () => (aan ? tfaUit(app) : tfaAan(app)))));
}
async function tfaAan(app) {
  const { secret, qr } = await api('api/tfa/start', {}), svg = new DOMParser().parseFromString(qr, 'image/svg+xml').documentElement;
  const code = h('input', { inputmode: 'numeric', autocomplete: 'one-time-code', placeholder: '123456', required: true });
  codeDialog('Tweestapsverificatie inschakelen', [h('p', { class: 'soft' }, 'Scan de QR-code met een authenticator-app en vul daarna de 6 cijfers in.'), h('div', { class: 'qr' }, document.importNode(svg, true)), h('p', { class: 'secret mono' }, secret), field('Code uit de app', code)], 'Inschakelen',
    async (box) => { const { herstel } = await api('api/tfa/aan', { code: code.value }); box.close(); herstelcodes(herstel, app); });
}
// Deze codes zijn maar één keer te zien: het venster gaat alleen dicht met Klaar.
function herstelcodes(codes, app) {
  let klaar = false;
  const box = dialog('Herstelcodes bewaren', h('div', { class: 'stack' }, h('p', { class: 'soft' }, 'Zonder toegang tot de authenticator-app werkt een van deze codes om in te loggen. Elke code werkt één keer. Bewaar ze op een veilige plek.'),
    h('div', { class: 'codes mono' }, codes.map((c) => h('span', {}, c))), h('div', { class: 'actions' }, button('Klaar', async () => { klaar = true; box.close(); await app.start(); }, 'primary'))), { lock: () => !klaar });
}
function tfaUit(app) {
  const ww = geheim('wachtwoord', 'current-password'), code = h('input', { autocomplete: 'one-time-code', required: true });
  codeDialog('Tweestapsverificatie uitschakelen', [field('Wachtwoord', ww), field('Code of herstelcode', code)], 'Uitschakelen', async (box) => { await api('api/tfa/uit', { wachtwoord: ww.value, code: code.value }); box.close(); toast('Tweestapsverificatie is uitgeschakeld.'); await app.start(); });
}
