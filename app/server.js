'use strict';
/* =============================================================
 * Shield: eigen server voor rclone.
 *
 * - Serveert de app uit public/ en de API onder /api/.
 * - Account aanmaken bij de eerste keer, sessie 30 dagen.
 * - Praat met rclone (rclone rcd, alleen binnen de container bereikbaar).
 * - Alle veiligheid zit in sync.js; de pagina toont en vraagt alleen.
 * ============================================================= */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { qrSvg } = require('./qr.js');
const maakPasskeys = require('./passkey.js');

const VERSIE = '2.0.0';
const CFG = {
  poort: parseInt(process.env.PORT, 10) || 5572,
  data: process.env.DATA_MAP || '/data',
  publiek: path.join(__dirname, 'public'),
};
fs.mkdirSync(CFG.data, { recursive: true });

const log = (...a) => console.log(new Date().toISOString(), ...a);
class Fout extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const fout = (code, msg) => new Fout(code, msg);
const leesbaar = e => (e && e.message) ? e.message : String(e);

const push = require('./push.js')({ dataMap: CFG.data, log, fout });
const sync = require('./sync.js')({ dataMap: CFG.data, log, fout, leesbaar, melden: push.melden });

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
};
const KOPPEN = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; connect-src 'self' https://api.github.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};

/* ---------- Inloggen (sessie met cookie, 30 dagen) ---------- */
const SESSIE_DAGEN = 30;
const geheimPad = path.join(CFG.data, 'geheim');
let GEHEIM;
try { GEHEIM = fs.readFileSync(geheimPad); } catch (e) {
  if (e.code !== 'ENOENT') throw e;   // wel aanwezig maar niet te lezen: niet stil vervangen
  GEHEIM = crypto.randomBytes(32);
  fs.writeFileSync(geheimPad, GEHEIM, { mode: 0o600 });
}
// Het account wordt bij de eerste keer in de app aangemaakt en versleuteld (scrypt) bewaard.
const accountPad = path.join(CFG.data, 'account.json');
let account = null;
let accountKapot = false;   // onleesbaar is iets anders dan afwezig: dan mag niemand een nieuw account aanmaken
try {
  account = JSON.parse(fs.readFileSync(accountPad, 'utf8'));
  if (!account || !account.gebruiker || !account.zout || !account.hash) throw new Error('onvolledig');
} catch (e) {
  account = null;
  if (e.code !== 'ENOENT') { accountKapot = true; log('account.json kan niet worden gelezen:', e.message); }
}
const ACCOUNT_KAPOT = 'account.json in de datamap is beschadigd. Zet het bestand terug uit een back-up, of verwijder het en herstart Shield om een nieuw account te maken.';
function maakAccount(gebruiker, wachtwoord) {
  const zout = crypto.randomBytes(16).toString('hex');
  const nieuw = { gebruiker, zout, hash: hashVan(wachtwoord, zout) };
  fs.writeFileSync(accountPad + '.tmp', JSON.stringify(nieuw), { mode: 0o600 });
  fs.renameSync(accountPad + '.tmp', accountPad);
  account = nieuw;   // pas nu het bewaard is; een ander wachtwoord maakt alle sessies ongeldig
  SLEUTEL = crypto.createHmac('sha256', GEHEIM).update(account.hash).digest();
}
const hashVan = (ww, zout) => crypto.scryptSync(String(ww), Buffer.from(zout, 'hex'), 32).toString('hex');
// sessies worden ongeldig als het wachtwoord verandert
let SLEUTEL = crypto.createHmac('sha256', GEHEIM).update(account ? account.hash : 'geen').digest();
function maakSessie() {
  const data = `${Date.now() + SESSIE_DAGEN * 864e5}.${crypto.randomBytes(8).toString('hex')}`;
  return `${data}.${crypto.createHmac('sha256', SLEUTEL).update(data).digest('base64url')}`;
}
function geldigeSessie(waarde) {
  if (!waarde) return false;
  const i = waarde.lastIndexOf('.');
  if (i < 0) return false;
  const data = waarde.slice(0, i), sig = Buffer.from(waarde.slice(i + 1));
  const goed = Buffer.from(crypto.createHmac('sha256', SLEUTEL).update(data).digest('base64url'));
  return sig.length === goed.length && crypto.timingSafeEqual(sig, goed) && Number(data.split('.')[0]) > Date.now();
}
const gelijk = (a, b) => crypto.timingSafeEqual(crypto.createHash('sha256').update(String(a)).digest(), crypto.createHash('sha256').update(String(b)).digest());
function koekjes(req) {
  const uit = {};
  for (const deel of (req.headers.cookie || '').split(';')) {
    const i = deel.indexOf('=');
    if (i <= 0) continue;
    const w = deel.slice(i + 1).trim();
    try { uit[deel.slice(0, i).trim()] = decodeURIComponent(w); } catch { uit[deel.slice(0, i).trim()] = w; }
  }
  return uit;
}
/* ---------- Tweestapsverificatie: code uit een authenticator-app (TOTP) ---------- */
// Staat los van het account, in tfa.json in de datamap. Een onleesbaar bestand telt nooit als "staat uit".
const passkeys = maakPasskeys({ map: CFG.data });
const tfaPad = path.join(CFG.data, 'tfa.json');
let tfa = null;   // { secret, last, v, herstel: [hash] }
try { tfa = JSON.parse(fs.readFileSync(tfaPad, 'utf8')); if (!tfa.secret || !Array.isArray(tfa.herstel)) throw new Error('onvolledig'); } catch (e) {
  if (e.code !== 'ENOENT') { console.error(`${tfaPad} is niet leesbaar (${e.message}). Verwijder het bestand om tweestapsverificatie uit te zetten. Gestopt.`); process.exit(1); }
  tfa = null;
}
let wachtendeTfa = null;
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const naarBase32 = buf => { let bits = '', uit = ''; for (const b of buf) bits += b.toString(2).padStart(8, '0'); for (let i = 0; i < bits.length; i += 5) uit += B32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)]; return uit; };
const vanBase32 = t => { let bits = ''; for (const ch of t) bits += B32.indexOf(ch).toString(2).padStart(5, '0'); const o = []; for (let i = 0; i + 8 <= bits.length; i += 8) o.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(o); };
function totp(geheim, stap) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(stap));
  const h = crypto.createHmac('sha1', vanBase32(geheim)).update(msg).digest(), o = h[19] & 15;
  return String((((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1000000).padStart(6, '0');
}
// geeft de tijdstap terug als de code klopt en nog niet gebruikt is, anders 0
function codeStap(geheim, code, laatste) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return 0;
  const nu = Math.floor(Date.now() / 30000);
  for (let st = nu - 1; st <= nu + 1; st++) if (st > (laatste || 0) && gelijk(totp(geheim, st), c)) return st;
  return 0;
}
const normHerstel = c => String(c || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const hashHerstel = c => crypto.createHash('sha256').update(normHerstel(c)).digest('hex');
function nieuweHerstelcodes() {
  const alfa = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 8 }, () => { let c = ''; for (const b of crypto.randomBytes(10)) c += alfa[b % alfa.length]; return c.slice(0, 5) + '-' + c.slice(5); });
}
function bewaarTfa() {
  if (!tfa) { fs.rmSync(tfaPad, { force: true }); return; }
  fs.writeFileSync(tfaPad + '.tmp', JSON.stringify(tfa) + '\n', { mode: 0o600 });
  fs.renameSync(tfaPad + '.tmp', tfaPad);
}
// controleert een code of herstelcode; een herstelcode werkt maar één keer
function tweedeStapOk(invoer) {
  if (!tfa) return true;
  const st = codeStap(tfa.secret, invoer, tfa.last);
  if (st) { tfa.last = st; bewaarTfa(); return true; }
  const i = normHerstel(invoer).length === 10 ? tfa.herstel.indexOf(hashHerstel(invoer)) : -1;
  if (i >= 0) { tfa.herstel.splice(i, 1); bewaarTfa(); return true; }
  return false;
}
// "onthoud dit apparaat": een ondertekend koekje, gekoppeld aan deze keer aanzetten (v)
const apparaatSig = data => crypto.createHmac('sha256', SLEUTEL).update('apparaat.' + data).digest('base64url');
function apparaatOk(waarde) {
  if (!tfa || !waarde) return false;
  const d = String(waarde).split('.');
  if (d.length !== 3 || d[0] !== tfa.v || !(Number(d[1]) > Date.now())) return false;
  return gelijk(apparaatSig(d[0] + '.' + d[1]), d[2]);
}
const APPARAAT_DAGEN = 30;
function zetApparaat(req, res) {
  const data = `${tfa.v}.${Date.now() + APPARAAT_DAGEN * 864e5}`;
  const veilig = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  res.setHeader('Set-Cookie', [res.getHeader('Set-Cookie'), `sh_apparaat=${data}.${apparaatSig(data)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${APPARAAT_DAGEN * 86400}${veilig}`].flat().filter(Boolean));
}
function zetSessie(req, res) {
  const veilig = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `sh_sessie=${maakSessie()}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSIE_DAGEN * 86400}${veilig}`);
}
const ingelogd = req => geldigeSessie(koekjes(req).sh_sessie);
const pogingen = new Map();   // sleutel -> tijdstippen van mislukte pogingen
const ipVan = req => (req.headers['cf-connecting-ip'] || req.headers['x-real-ip'] || req.socket.remoteAddress || '?').toString();
// per bezoeker max 8 fouten per 10 minuten, per verbinding (bijvoorbeeld via de tunnel) max 30
const sleutelsVoor = req => [ipVan(req), 'sock:' + (req.socket.remoteAddress || '?')];
function teVaak(req) {
  const nu = Date.now();
  return sleutelsVoor(req).some((k, i) => {
    const lijst = (pogingen.get(k) || []).filter(t => nu - t < 10 * 60 * 1000);
    pogingen.set(k, lijst);
    return lijst.length >= (i === 0 ? 8 : 30);
  });
}
setInterval(() => {   // oude pogingen opruimen, zodat de lijst niet blijft groeien
  const nu = Date.now();
  for (const [k, lijst] of pogingen) { const nieuw = lijst.filter(t => nu - t < 10 * 60 * 1000); if (nieuw.length) pogingen.set(k, nieuw); else pogingen.delete(k); }
}, 5 * 60 * 1000).unref();
const noteerFout = req => { for (const k of sleutelsVoor(req)) pogingen.set(k, [...(pogingen.get(k) || []), Date.now()]); };
const wacht = ms => new Promise(r => setTimeout(r, ms));

function stuurJson(res, code, data) {
  res.writeHead(code, { ...KOPPEN, 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}
function leesJson(req) {
  return new Promise((ok, nee) => {
    let n = 0; const d = [];
    req.on('data', c => { n += c.length; if (n > 1e6) { nee(fout(413, 'Verzoek te groot')); req.destroy(); } else d.push(c); });
    req.on('end', () => { try { ok(d.length ? JSON.parse(Buffer.concat(d).toString('utf8')) : {}); } catch { nee(fout(400, 'Ongeldige gegevens')); } });
    req.on('error', nee);
  });
}

function bestand(res, url) {
  let p;
  try { p = decodeURIComponent(url.pathname); } catch { return stuurJson(res, 404, { fout: 'Niet gevonden' }); }
  if (p.includes('\0')) return stuurJson(res, 404, { fout: 'Niet gevonden' });
  if (p === '/') p = '/index.html';
  const abs = path.join(CFG.publiek, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
  if (!abs.startsWith(CFG.publiek + path.sep)) return stuurJson(res, 404, { fout: 'Niet gevonden' });
  fs.readFile(abs, (e, buf) => {
    if (e) return stuurJson(res, 404, { fout: 'Niet gevonden' });
    const ext = path.extname(abs);
    const afbeelding = ['.png', '.ico', '.svg'].includes(ext);
    res.writeHead(200, { ...KOPPEN, ...(afbeelding ? { 'Cache-Control': 'private, max-age=86400' } : {}), 'Content-Type': TYPES[ext] || 'application/octet-stream' });
    res.end(buf);
  });
}

const eigen = {
  'POST /api/tfa/start': async (req, q, b) => {
    if (tfa) throw fout(409, 'Tweestapsverificatie staat al aan');
    wachtendeTfa = naarBase32(crypto.randomBytes(20));
    const uri = 'otpauth://totp/Shield:' + encodeURIComponent(account.gebruiker) + '?secret=' + wachtendeTfa + '&issuer=Shield';
    return { secret: wachtendeTfa, qr: qrSvg(uri) };
  },
  'POST /api/tfa/aan': async (req, q, b) => {
    if (tfa) throw fout(409, 'Tweestapsverificatie staat al aan');
    if (!wachtendeTfa) throw fout(400, 'Begin opnieuw met instellen');
    if (teVaak(req)) throw fout(429, 'Te veel pogingen. Probeer het over 10 minuten opnieuw.');
    const st = codeStap(wachtendeTfa, b.code, 0);
    if (!st) { noteerFout(req); throw fout(400, 'De code klopt niet. Probeer de nieuwe code.'); }
    const codes = nieuweHerstelcodes();
    tfa = { secret: wachtendeTfa, last: st, v: crypto.randomBytes(6).toString('hex'), herstel: codes.map(hashHerstel) };
    wachtendeTfa = null;
    bewaarTfa();
    log('Tweestapsverificatie aangezet vanaf', ipVan(req));
    return { ok: true, herstel: codes };
  },
  'POST /api/tfa/uit': async (req, q, b) => {
    if (!tfa) throw fout(409, 'Tweestapsverificatie staat niet aan');
    if (teVaak(req)) throw fout(429, 'Te veel pogingen. Probeer het over 10 minuten opnieuw.');
    noteerFout(req);
    // 403 en geen 401: bij 401 laadt de pagina opnieuw
    if (!gelijk(hashVan(b.wachtwoord || '', account.zout), account.hash) || !tweedeStapOk(b.code)) { await wacht(600); throw fout(403, 'Wachtwoord of code klopt niet'); }
    pogingen.delete(ipVan(req));
    tfa = null; bewaarTfa();
    log('Tweestapsverificatie uitgezet vanaf', ipVan(req));
    return { ok: true };
  },
  'GET /api/versie': async () => { const i = sync.aan ? await Promise.resolve().then(() => sync.routes['GET /api/sync/info']()).catch(() => ({})) : {}; return { app: VERSIE, rclone: i.versie || null }; },
};

async function afhandelen(req, res) {
  const url = new URL(req.url, 'http://x');
  const sleutel = req.method + ' ' + url.pathname;
  const isIn = ingelogd(req);

  // openbaar: wat de inlogpagina moet weten
  if (sleutel === 'GET /api/sessie') return stuurJson(res, 200, { app: VERSIE, ingelogd: isIn, registreren: !account && !accountKapot, kapot: accountKapot ? ACCOUNT_KAPOT : '', ...(isIn ? { gebruiker: account.gebruiker, tfa: !!tfa } : {}) });
  if (sleutel === 'POST /api/inloggen') {
    const ip = ipVan(req);
    if (teVaak(req)) throw fout(429, 'Te veel pogingen. Probeer het over 10 minuten opnieuw.');
    const b = await leesJson(req);
    if (accountKapot) throw fout(503, ACCOUNT_KAPOT);
    if (!account) throw fout(409, 'Er is nog geen account. Maak er eerst een aan.');
    const ok1 = gelijk(String(b.gebruiker || '').trim().toLowerCase(), account.gebruiker.toLowerCase()), ok2 = gelijk(hashVan(b.wachtwoord || '', account.zout), account.hash);
    if (!(ok1 && ok2)) {
      noteerFout(req); log('Mislukte inlogpoging vanaf', ip);
      await wacht(600);
      throw fout(401, 'Gebruikersnaam of wachtwoord onjuist');
    }
    if (tfa && !apparaatOk(koekjes(req).sh_apparaat)) {
      if (!String(b.code || '').trim()) { const e = fout(401, 'Vul de code uit je authenticator-app in.'); e.need2fa = true; throw e; }   // wachtwoord klopt: geen mislukte poging
      if (!tweedeStapOk(b.code)) { noteerFout(req); log('Mislukte code vanaf', ip); await wacht(600); throw fout(401, 'De code klopt niet. Probeer de nieuwe code.'); }
    }
    pogingen.delete(ip);
    zetSessie(req, res);
    if (tfa && b.onthoud === true && String(b.code || '').trim()) zetApparaat(req, res);
    log('Ingelogd vanaf', ip);
    return stuurJson(res, 200, { ok: true });
  }
  if (sleutel === 'POST /api/passkey/vraag') { const b = await leesJson(req); return stuurJson(res, 200, { challenge: maakPasskeys.vraag(), kan: !!account && passkeys.heeft(b.host) }); }
  if (sleutel === 'POST /api/passkey/inloggen') {   // het apparaat controleert Face ID, Touch ID of de toegangscode, dus er is geen aparte code nodig
    if (teVaak(req)) throw fout(429, 'Te veel pogingen. Probeer het over 10 minuten opnieuw.');
    const b = await leesJson(req);
    if (accountKapot) throw fout(503, ACCOUNT_KAPOT);
    if (!account) throw fout(409, 'Er is nog geen account. Maak er eerst een aan.');
    try { passkeys.inloggen(b); } catch (e) { if (!e.passkey) throw e; noteerFout(req); log('Mislukte passkey vanaf', ipVan(req)); await wacht(600); throw fout(403, e.message); }
    pogingen.delete(ipVan(req));
    zetSessie(req, res);
    log('Ingelogd met passkey vanaf', ipVan(req));
    return stuurJson(res, 200, { ok: true });
  }
  if (sleutel === 'POST /api/registreren') {
    if (req.headers['x-sh'] !== '1') throw fout(403, 'Niet toegestaan');
    const b = await leesJson(req);
    if (accountKapot) throw fout(503, ACCOUNT_KAPOT);
    if (account) throw fout(409, 'Er is al een account.');
    const naam = String(b.gebruiker || '').trim();
    if (naam.length < 2 || naam.length > 64) throw fout(400, 'Kies een gebruikersnaam van 2 tot 64 tekens.');
    if (String(b.wachtwoord || '').length < 8) throw fout(400, 'Het wachtwoord moet minstens 8 tekens hebben.');
    maakAccount(naam, b.wachtwoord);
    passkeys.wis();   // nieuw account na een reset: oude passkeys vervallen
    zetSessie(req, res);
    log('Account aangemaakt');
    return stuurJson(res, 200, { ok: true });
  }
  if (sleutel === 'POST /api/uitloggen') {
    res.setHeader('Set-Cookie', 'sh_sessie=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
    return stuurJson(res, 200, { ok: true });
  }

  if (!url.pathname.startsWith('/api/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return stuurJson(res, 405, { fout: 'Niet toegestaan' });
    return bestand(res, url);   // alleen de app zelf, zonder gegevens; alles daarvan loopt via de API hieronder
  }
  if (!isIn) return stuurJson(res, 401, { fout: 'Niet ingelogd' });
  // wijzigende verzoeken moeten van onze eigen pagina komen
  if (req.method === 'POST' && req.headers['x-sh'] !== '1') return stuurJson(res, 403, { fout: 'Niet toegestaan' });
  if (sleutel === 'POST /api/wachtwoord') {
    const b = await leesJson(req);
    if (teVaak(req)) throw fout(429, 'Te veel pogingen. Probeer het over 10 minuten opnieuw.');
    if (!gelijk(hashVan(b.huidig || '', account.zout), account.hash)) { noteerFout(req); await wacht(600); throw fout(403, 'Het huidige wachtwoord klopt niet.'); }
    if (String(b.nieuw || '').length < 8) throw fout(400, 'Het wachtwoord moet minstens 8 tekens hebben.');
    maakAccount(account.gebruiker, b.nieuw);
    zetSessie(req, res);   // dit apparaat blijft ingelogd, alle andere niet
    log('Wachtwoord gewijzigd vanaf', ipVan(req));
    return stuurJson(res, 200, { ok: true });
  }
  if (req.method === 'POST' && url.pathname.startsWith('/api/passkeys/')) {
    const b = await leesJson(req), actie = url.pathname.slice(14);
    try {
      if (actie === 'lijst') return stuurJson(res, 200, { lijst: passkeys.lijst() });
      if (actie === 'start') {
        if (teVaak(req)) throw fout(429, 'Te veel pogingen. Probeer het over 10 minuten opnieuw.');
        if (!gelijk(hashVan(b.wachtwoord || '', account.zout), account.hash)) { noteerFout(req); await wacht(600); throw fout(403, 'Het wachtwoord klopt niet'); }   // 403 en geen 401: bij 401 laadt de pagina opnieuw
        return stuurJson(res, 200, passkeys.start(account.gebruiker));
      }
      if (actie === 'nieuw') { passkeys.nieuw(b, req.headers.origin); log('Passkey toegevoegd vanaf', ipVan(req)); return stuurJson(res, 200, { ok: true }); }
      if (actie === 'weg') { passkeys.weg(b.id); log('Passkey verwijderd vanaf', ipVan(req)); return stuurJson(res, 200, { ok: true }); }
    } catch (e) { throw e.passkey ? fout(400, e.message) : e; }
  }
  if (sleutel === 'GET /api/sync/bestand') return sync.stuurBestand(url.searchParams, res);   // een afbeelding, geen json
  if (req.method === 'POST' && url.pathname.startsWith('/api/rc/')) return stuurJson(res, 200, await sync.rcDoorgeven(url.pathname.slice(8), await leesJson(req)));
  const h = eigen[sleutel] || push.routes[sleutel] || sync.routes[sleutel];
  if (!h) return stuurJson(res, 404, { fout: 'Onbekend adres' });
  const body = req.method === 'POST' ? await leesJson(req) : {};
  return stuurJson(res, 200, await h(req, url.searchParams, body));
}

const server = http.createServer((req, res) => {
  afhandelen(req, res).catch(e => {
    const code = e instanceof Fout ? e.code : 500;
    if (code >= 500) log('Fout:', e.stack || e.message);
    if (!res.headersSent) stuurJson(res, code, { fout: e instanceof Fout ? e.message : leesbaar(e), ...(e.need2fa ? { need2fa: true } : {}) });
    else res.end();
  });
});
server.listen(CFG.poort, () => log(`Shield ${VERSIE} luistert op poort ${CFG.poort}`));

// een losse fout op de achtergrond mag de app niet laten stoppen; een echt onverwachte fout wel (de container start dan opnieuw)
process.on('unhandledRejection', e => log('Onverwachte fout (genegeerd):', (e && e.stack) || e));
process.on('uncaughtException', e => { log('Onverwachte fout, de app stopt:', (e && e.stack) || e); process.exit(1); });
// docker stop: netjes afsluiten in plaats van 10 seconden wachten
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { log('Afsluiten…'); server.close(); setTimeout(() => process.exit(0), 1500).unref(); });
