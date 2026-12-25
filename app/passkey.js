'use strict';
// Passkeys (WebAuthn) zonder extra pakketten. De server bewaart alleen de openbare sleutel; de geheime sleutel blijft op het apparaat.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const GELDIG = 5 * 60 * 1000;
const KEY = crypto.randomBytes(32);      // nieuw bij elke start: openstaande verzoeken vervallen dan
const gebruikt = new Map();              // verzoeken die al zijn gebruikt, tot ze verlopen
const ALGOS = [-7, -257, -8];            // ES256, RS256, Ed25519
const b64 = (b) => Buffer.from(b).toString('base64url');
const van = (s) => Buffer.from(typeof s === 'string' ? s : '', 'base64url');
const sha = (d) => crypto.createHash('sha256').update(d).digest();
const fout = (t) => Object.assign(new Error(t), { passkey: true });

// een verzoek is ondertekend en verloopt vanzelf, dus er hoeft niets voor onthouden te worden zolang het niet gebruikt is
const teken = (soort, kop) => crypto.createHmac('sha256', KEY).update(soort + '|').update(kop).digest();
function uitdaging(soort) {
  const kop = Buffer.alloc(24); crypto.randomBytes(16).copy(kop); kop.writeBigUInt64BE(BigInt(Date.now() + GELDIG), 16);
  return b64(Buffer.concat([kop, teken(soort, kop)]));
}
function uitdagingOk(soort, c) {
  const b = van(c); if (b.length !== 56) return false;
  const kop = b.subarray(0, 24), nu = Date.now();
  if (!crypto.timingSafeEqual(b.subarray(24), teken(soort, kop)) || Number(kop.readBigUInt64BE(16)) < nu) return false;
  for (const [k, t] of gebruikt) if (t < nu) gebruikt.delete(k);
  return !gebruikt.has(b64(b));
}
const verbruik = (c) => gebruikt.set(b64(van(c)), Date.now() + GELDIG);

function leesClient(ruw, type, soort) {
  let c; try { c = JSON.parse(ruw.toString('utf8')); } catch (e) { throw fout('Ongeldig antwoord.'); }
  if (!c || c.type !== type || c.crossOrigin === true) throw fout('Ongeldig antwoord.');
  if (!uitdagingOk(soort, c.challenge)) throw fout('Dit verzoek is verlopen. Probeer het opnieuw.');
  return c;
}
function leesAuth(ruw, rpId) {
  if (ruw.length < 37 || !crypto.timingSafeEqual(ruw.subarray(0, 32), sha(rpId))) throw fout('Deze passkey hoort bij een ander adres.');
  // bit 1: aanwezig, bit 4: Face ID, Touch ID of toegangscode gecontroleerd
  if ((ruw[32] & 5) !== 5) throw fout('Het apparaat heeft je niet gecontroleerd.');
  return { teller: ruw.readUInt32BE(33), rest: ruw.subarray(37), metSleutel: !!(ruw[32] & 64) };
}

// nieuwe passkey controleren; origin is het adres dat de browser zelf bij het verzoek meestuurt
function registreer(b, origin) {
  const c = leesClient(van(b.client), 'webauthn.create', 'nieuw');
  let u; try { u = new URL(c.origin); } catch (e) { throw fout('Ongeldig adres.'); }
  if (c.origin !== origin || !(u.protocol === 'https:' || u.hostname === 'localhost')) throw fout('Passkeys werken alleen via je https-adres.');
  const a = leesAuth(van(b.auth), u.hostname), id = van(b.id);
  if (!a.metSleutel || a.rest.length < 18 || !id.length || id.length !== a.rest.readUInt16BE(16) || !a.rest.subarray(18, 18 + id.length).equals(id)) throw fout('Ongeldige passkey.');
  if (!ALGOS.includes(b.alg)) throw fout('Dit soort passkey wordt niet ondersteund.');
  let k; try { k = crypto.createPublicKey({ key: van(b.sleutel), format: 'der', type: 'spki' }); } catch (e) { throw fout('Ongeldige passkey.'); }
  if (k.asymmetricKeyType !== { '-7': 'ec', '-257': 'rsa', '-8': 'ed25519' }[b.alg]) throw fout('Ongeldige passkey.');
  verbruik(c.challenge);
  return { id: b64(id), sleutel: b64(k.export({ format: 'der', type: 'spki' })), alg: b.alg, rpId: u.hostname, origin: c.origin, teller: a.teller };
}

// inloggen: geeft de passkey terug als de handtekening klopt, anders een fout
function controleer(b, lijst) {
  const id = b64(van(b.id)), p = (lijst || []).find((x) => x.id === id);
  if (!p) throw fout('Deze passkey is hier niet bekend.');
  const client = van(b.client), auth = van(b.auth), c = leesClient(client, 'webauthn.get', 'inlog');
  if (c.origin !== p.origin) throw fout('Deze passkey hoort bij een ander adres.');
  const a = leesAuth(auth, p.rpId);
  const k = crypto.createPublicKey({ key: van(p.sleutel), format: 'der', type: 'spki' });
  let ok = false; try { ok = crypto.verify(p.alg === -8 ? null : 'sha256', Buffer.concat([auth, sha(client)]), k, van(b.handtekening)); } catch (e) { ok = false; }
  if (!ok) throw fout('De passkey klopt niet.');
  if ((a.teller || p.teller) && a.teller <= p.teller) throw fout('Deze passkey is mogelijk gekopieerd en wordt geweigerd.');
  verbruik(c.challenge); p.teller = a.teller;
  return p;
}

// bewaart de passkeys van één account in een eigen bestand in de datamap
module.exports = function maakPasskeys({ map, bestand = 'passkeys.json' }) {
  const pad = path.join(map, bestand);
  let d = { gebruiker: '', lijst: [] };
  try { const x = JSON.parse(fs.readFileSync(pad, 'utf8')); if (x && Array.isArray(x.lijst)) d = x; } catch (e) {
    if (e.code !== 'ENOENT') console.error(`${pad} is niet leesbaar (${e.message}). Inloggen met een passkey kan niet; je wachtwoord werkt wel.`);
  }
  const bewaar = () => {
    if (!d.lijst.length) { fs.rmSync(pad, { force: true }); return; }
    fs.writeFileSync(pad + '.tmp', JSON.stringify(d) + '\n', { mode: 0o600 });
    fs.renameSync(pad + '.tmp', pad);
  };
  return {
    heeft: host => d.lijst.some(k => k.rpId === host),
    kent: id => d.lijst.some(k => k.id === id),
    lijst: () => d.lijst.map(k => ({ id: k.id, naam: k.naam, adres: k.rpId, gemaakt: k.gemaakt })),
    // pas aanroepen als het wachtwoord opnieuw is gecontroleerd
    start(naam) {
      if (d.lijst.length >= 20) throw fout('Verwijder eerst een oude passkey.');
      if (!d.gebruiker) d.gebruiker = b64(crypto.randomBytes(16));
      return { challenge: uitdaging('nieuw'), userId: d.gebruiker, user: naam, algos: ALGOS, bekend: d.lijst.map(k => k.id) };
    },
    nieuw(b, origin) {
      const k = registreer(b, origin);
      if (d.lijst.some(x => x.id === k.id)) throw fout('Deze passkey staat er al.');
      d.lijst.push({ ...k, naam: String(b.naam || '').trim().slice(0, 40) || 'Passkey', gemaakt: Date.now() });
      bewaar();
    },
    weg(id) { const n = d.lijst.length; d.lijst = d.lijst.filter(k => k.id !== id); if (d.lijst.length === n) throw fout('Deze passkey bestaat niet meer.'); bewaar(); },
    wis() { d = { gebruiker: '', lijst: [] }; bewaar(); },
    inloggen(b) { const k = controleer(b, d.lijst); if (k.teller) bewaar(); },   // gooit een fout als de passkey niet klopt
  };
};
module.exports.vraag = () => uitdaging('inlog');
