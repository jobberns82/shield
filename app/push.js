'use strict';
/*
 * Meldingen en Web Push (RFC 8030, 8291 en 8292), zonder extra pakketten.
 *
 *  - Sleutels (VAPID) en abonnementen staan in <data>/push.json, nooit in de repository.
 *  - Het bericht gaat versleuteld naar de pushdienst van de browser (Apple, Google, Mozilla).
 *    Die kan de inhoud niet lezen.
 *  - Elke melding komt ook in een lijst (laatste 30), zodat de pagina ze als balk kan tonen.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const b64u = b => Buffer.from(b).toString('base64url');
const MELDINGEN_MAX = 30, ABONNEMENTEN_MAX = 10;

module.exports = function maakPush({ dataMap, log, fout }) {
  const bestand = path.join(dataMap, 'push.json');
  const TEST = process.env.SH_TEST === '1';
  const contact = process.env.PUSH_CONTACT || 'mailto:shield@example.com';

  /* ---------- opslag ---------- */
  let staat = null;
  function laad() {
    if (staat) return staat;
    let s = null;
    try { s = JSON.parse(fs.readFileSync(bestand, 'utf8')); } catch { /* nieuw */ }
    if (!s || !s.vapid || !s.vapid.d) {
      const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
      const jwk = privateKey.export({ format: 'jwk' });
      s = { vapid: { d: jwk.d, x: jwk.x, y: jwk.y }, abonnementen: [], meldingen: [], volgnr: 0 };
      schrijf(s);
    }
    s.abonnementen = Array.isArray(s.abonnementen) ? s.abonnementen : [];
    s.meldingen = Array.isArray(s.meldingen) ? s.meldingen : [];
    s.volgnr = Number(s.volgnr) || 0;
    return (staat = s);
  }
  function schrijf(s) {
    const tmp = bestand + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(s), { mode: 0o600 });
    fs.renameSync(tmp, bestand);
  }
  const bewaar = () => { try { schrijf(laad()); } catch (e) { log('Meldingen konden niet worden bewaard:', e.message); } };
  const publiekeSleutel = () => { const v = laad().vapid; return b64u(Buffer.concat([Buffer.from([4]), Buffer.from(v.x, 'base64url'), Buffer.from(v.y, 'base64url')])); };

  /* ---------- VAPID (RFC 8292) ---------- */
  function vapidKop(endpoint) {
    const v = laad().vapid;
    const key = crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: v.d, x: v.x, y: v.y }, format: 'jwk' });
    const kop = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
    const claims = b64u(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: contact }));
    const sig = crypto.sign('sha256', Buffer.from(kop + '.' + claims), { key, dsaEncoding: 'ieee-p1363' });
    return `vapid t=${kop}.${claims}.${b64u(sig)}, k=${publiekeSleutel()}`;
  }

  /* ---------- versleutelen (RFC 8291, aes128gcm) ---------- */
  function versleutel(abo, tekst) {
    const uaPub = Buffer.from(abo.keys.p256dh, 'base64url');
    const auth = Buffer.from(abo.keys.auth, 'base64url');
    if (uaPub.length !== 65 || uaPub[0] !== 4 || auth.length < 16) throw new Error('ongeldig abonnement');
    const ecdh = crypto.createECDH('prime256v1');
    const asPub = ecdh.generateKeys();
    const geheim = ecdh.computeSecret(uaPub);
    const hkdf = (salt, ikm, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, n));
    const prk = hkdf(auth, geheim, Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub]), 32);
    const salt = crypto.randomBytes(16);
    const cek = hkdf(salt, prk, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
    const nonce = hkdf(salt, prk, Buffer.from('Content-Encoding: nonce\0'), 12);
    const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
    const ct = Buffer.concat([c.update(Buffer.concat([Buffer.from(tekst), Buffer.from([2])])), c.final(), c.getAuthTag()]);
    const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
    return Buffer.concat([salt, rs, Buffer.from([asPub.length]), asPub, ct]);
  }

  /* ---------- een abonnement controleren ---------- */
  function schoonAbonnement(a) {
    if (!a || typeof a.endpoint !== 'string' || !a.keys || typeof a.keys.p256dh !== 'string' || typeof a.keys.auth !== 'string') throw fout(400, 'Ongeldig abonnement.');
    let u; try { u = new URL(a.endpoint); } catch { throw fout(400, 'Ongeldig adres voor meldingen.'); }
    const lokaalTest = TEST && u.protocol === 'http:' && u.hostname === '127.0.0.1';
    // alleen een echte pushdienst: https, een hostnaam (geen IP of intern adres)
    if (!lokaalTest && (u.protocol !== 'https:' || !u.hostname.includes('.') || /^[\d.]+$/.test(u.hostname) || u.hostname.includes(':') || /(^|\.)(local|internal|localhost)$/i.test(u.hostname))) throw fout(400, 'Ongeldig adres voor meldingen.');
    if (a.endpoint.length > 1000 || a.keys.p256dh.length > 200 || a.keys.auth.length > 100) throw fout(400, 'Ongeldig abonnement.');
    try { versleutel({ keys: a.keys }, 'x'); } catch { throw fout(400, 'Ongeldig abonnement.'); }
    return { endpoint: a.endpoint, keys: { p256dh: a.keys.p256dh, auth: a.keys.auth }, sinds: Date.now() };
  }

  /* ---------- versturen ---------- */
  async function stuurNaar(abo, payload) {
    const body = versleutel(abo, JSON.stringify(payload));
    const r = await fetch(abo.endpoint, {
      method: 'POST',
      headers: { Authorization: vapidKop(abo.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high' },
      body,
      signal: AbortSignal.timeout(15000),
    });
    return r.status;
  }
  async function verstuur(payload) {
    const s = laad();
    const gone = [];
    await Promise.all(s.abonnementen.map(async abo => {
      try {
        const st = await stuurNaar(abo, payload);
        if (st === 404 || st === 410) gone.push(abo.endpoint);
        else if (st >= 400) log('Pushdienst weigerde een melding:', st, new URL(abo.endpoint).hostname);
      } catch (e) { log('Melding versturen mislukt:', new URL(abo.endpoint).hostname, e.message || e); }
    }));
    if (gone.length) { s.abonnementen = s.abonnementen.filter(a => !gone.includes(a.endpoint)); bewaar(); }
  }

  /* ---------- een melding maken ---------- */
  function melden({ titel, tekst, soort }) {
    try {
      const s = laad();
      const m = { id: ++s.volgnr, tijd: Date.now(), titel: String(titel || '').slice(0, 120), tekst: String(tekst || '').slice(0, 300), soort: soort || 'info', gelezen: false };
      s.meldingen.unshift(m); s.meldingen.length = Math.min(s.meldingen.length, MELDINGEN_MAX);
      bewaar();
      const ongelezen = s.meldingen.filter(x => !x.gelezen).length;
      verstuur({ titel: m.titel, tekst: m.tekst, tag: 'rw-' + m.id, badge: ongelezen, url: './' }).catch(e => log('Melding versturen mislukt:', e.message || e));
    } catch (e) { log('Melding maken mislukt:', e.message || e); }
  }

  const status = () => { const s = laad(); return { publiek: publiekeSleutel(), abonnementen: s.abonnementen.length, meldingen: s.meldingen, ongelezen: s.meldingen.filter(x => !x.gelezen).length }; };

  const routes = {
    'GET /api/push/status': async () => status(),
    'POST /api/push/abonneer': async (req, q, b) => {
      const a = schoonAbonnement(b.abonnement); const s = laad();
      s.abonnementen = s.abonnementen.filter(x => x.endpoint !== a.endpoint);
      if (s.abonnementen.length >= ABONNEMENTEN_MAX) s.abonnementen.shift();
      s.abonnementen.push(a); bewaar();
      return status();
    },
    'POST /api/push/afmelden': async (req, q, b) => { const s = laad(); s.abonnementen = s.abonnementen.filter(x => x.endpoint !== String(b.endpoint || '')); bewaar(); return status(); },
    'POST /api/push/test': async () => { melden({ titel: 'Testmelding', tekst: 'Meldingen werken.', soort: 'info' }); return { ok: true }; },
    'POST /api/push/gelezen': async () => { const s = laad(); s.meldingen.forEach(m => { m.gelezen = true; }); bewaar(); return status(); },
    'POST /api/push/wis': async () => { const s = laad(); s.meldingen = []; bewaar(); return status(); },
  };
  return { melden, routes };
};
