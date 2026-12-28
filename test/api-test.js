'use strict';
// Test van de server tegen de nagebootste rclone: node test/api-test.js (server op 5580 met SH_TEST=1, nep-rclone op 5599)
const B = 'http://localhost:5580', F = 'http://localhost:5599';
let koek = '';
const api = async (u, body) => { const r = await fetch(B + u, body === undefined ? { headers: { Cookie: koek } } : { method: 'POST', headers: { Cookie: koek, 'X-SH': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { s: r.status, d: await r.json() }; };
const fake = (p, b) => fetch(F + '/__test/' + p, { method: 'POST', body: JSON.stringify(b || {}) }).then(r => r.json());
const wacht = ms => new Promise(r => setTimeout(r, ms));
let fouten = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FOUT ') + t); if (!c) fouten++; };
async function klaar() { for (let i = 0; i < 60; i++) { const { d } = await api('/api/sync/run'); if (d.run && d.run.fase === 'klaar') return d.run; if (d.run && d.run.fase === 'bevestigen') return d.run; await wacht(500); } throw new Error('time-out'); }
(async () => {
  // inloggen
  let r0 = await fetch(B + '/api/sync/taken'); ok(r0.status === 401, 'API zonder inloggen geweigerd');
  r0 = await fetch(B + '/'); ok((await r0.text()).includes('app.js') && !/unsafe-inline/.test(r0.headers.get('content-security-policy')), 'de app laadt, met een streng beveiligingsbeleid');
  r0 = await (await fetch(B + '/api/sessie')).json(); ok(!r0.ingelogd && r0.registreren && !('gebruiker' in r0), 'sessie: nog geen account');
  r0 = await fetch(B + '/api/inloggen', { method: 'POST', body: JSON.stringify({ gebruiker: 'job', wachtwoord: 'geheim12' }) }); ok(r0.status === 409, 'inloggen zonder account geweigerd');
  r0 = await fetch(B + '/api/registreren', { method: 'POST', headers: { 'X-SH': '1' }, body: JSON.stringify({ gebruiker: 'job', wachtwoord: 'kort' }) }); ok(r0.status === 400, 'te kort wachtwoord geweigerd');
  r0 = await fetch(B + '/api/registreren', { method: 'POST', headers: { 'X-SH': '1' }, body: JSON.stringify({ gebruiker: 'job', wachtwoord: 'geheim12' }) }); ok(r0.status === 200 && /sh_sessie=/.test(r0.headers.get('set-cookie') || ''), 'account aanmaken lukt en logt in');
  r0 = await fetch(B + '/api/registreren', { method: 'POST', headers: { 'X-SH': '1' }, body: JSON.stringify({ gebruiker: 'x', wachtwoord: 'geheim12x' }) }); ok(r0.status === 409, 'tweede account geweigerd');
  r0 = await fetch(B + '/api/inloggen', { method: 'POST', body: JSON.stringify({ gebruiker: 'job', wachtwoord: 'fout' }) }); ok(r0.status === 401, 'fout wachtwoord geweigerd');
  r0 = await fetch(B + '/api/inloggen', { method: 'POST', body: JSON.stringify({ gebruiker: 'job', wachtwoord: 'geheim12' }) }); ok(r0.status === 200, 'inloggen lukt');
  koek = r0.headers.get('set-cookie').split(';')[0];
  r0 = await (await fetch(B + '/api/sessie', { headers: { Cookie: koek } })).json(); ok(r0.ingelogd && r0.gebruiker === 'job' && !r0.registreren && r0.tfa === false, 'sessie: ingelogd');
  { // wachtwoord wijzigen: andere sessies vervallen
    let w = await api('/api/wachtwoord', { huidig: 'fout', nieuw: 'geheim123' }); ok(w.s === 403, 'wachtwoord wijzigen met een fout wachtwoord geweigerd');
    w = await api('/api/wachtwoord', { huidig: 'geheim12', nieuw: 'kort' }); ok(w.s === 400, 'te kort nieuw wachtwoord geweigerd');
    const oud = koek, zet = async (huidig, nieuw) => { const x = await fetch(B + '/api/wachtwoord', { method: 'POST', headers: { Cookie: koek, 'X-SH': '1' }, body: JSON.stringify({ huidig, nieuw }) }); koek = x.headers.get('set-cookie').split(';')[0]; return x.status; };
    ok(await zet('geheim12', 'geheim123') === 200 && (await api('/api/sync/taken')).s === 200, 'wachtwoord gewijzigd, dit apparaat blijft ingelogd');
    ok((await fetch(B + '/api/sync/taken', { headers: { Cookie: oud } })).status === 401, 'andere apparaten zijn uitgelogd');
    await zet('geheim123', 'geheim12');
  }
  await fake('reset');
  const t = (o) => ({ naam: 'T', vanLoc: '/mnt/Data', vanPad: 'Foto', naarLoc: '/mnt/Backup', naarPad: '', modus: 'copy', ...o });
  // veiligheid
  let r = await api('/api/sync/start', { soort: 'start', taak: t({ naarLoc: '/mnt/Data', naarPad: 'Docs' }) }); ok(r.s === 400 && /alleen-lezen/.test(r.d.fout), 'alleen-lezen doel geweigerd');
  r = await api('/api/sync/start', { soort: 'start', taak: t({ vanLoc: '/mnt/Leeg', vanPad: '' }) }); await wacht(300); let run = await klaar(); ok(run.status === 'geweigerd' && /leeg|niet bereikbaar/.test(run.uitleg), 'lege schijf geweigerd: ' + run.uitleg);
  r = await api('/api/sync/start', { soort: 'start', taak: t({ vanPad: 'bestaatniet' }) }); run = await klaar(); ok(run.status === 'geweigerd' && /bestaat niet/.test(run.uitleg), 'bronmap bestaat niet geweigerd');
  r = await api('/api/sync/start', { soort: 'start', taak: t({ vanPad: '../x' }) }); ok(r.s === 400, 'pad met .. geweigerd');
  // kopiëren met prullenbak
  await fake('reset');
  r = await api('/api/sync/start', { soort: 'start', taak: t({ prullenbak: true }) }); ok(r.s === 200, 'kopieertaak start'); run = await klaar();
  ok(run.status === 'gelukt', 'kopiëren gelukt: ' + run.uitleg);
  let st = await fake('starts'); ok(st.length === 1 && !st[0].sync && /^\/mnt\/Backup\/_rclone-prullenbak\/\d{4}-\d\d-\d\d_\d{4}$/.test(st[0].config.BackupDir), 'BackupDir naar prullenbak: ' + st[0].config.BackupDir);
  ok(st[0].config.MaxDelete === undefined, 'kopiëren heeft geen MaxDelete');
  // meteen na Start op Stop drukken: er mag niets meer starten of doorlopen
  await fake('reset');
  r = await api('/api/sync/start', { soort: 'start', taak: t({}) }); await api('/api/sync/stop', { id: r.d.run.id }); run = await klaar();
  const na = run.klaar - run.gestart; ok(run.status === 'gestopt' && na < 1400, 'direct gestopt: de taak loopt niet alsnog door (' + na + ' ms)');
  // sync: eerst tellen, dan bevestigen
  await fake('reset');
  r = await api('/api/sync/start', { soort: 'start', taak: t({ modus: 'sync', maxWeg: 5 }) }); run = await klaar();
  ok(run.fase === 'bevestigen' && run.weg === 2, 'sync wacht op bevestiging, weg=' + run.weg); ok(run.lijsten && run.lijsten.tel && run.lijsten.alleenDoel.length === run.lijsten.tel.alleenDoel, 'bevestiging toont de lijst met te verwijderen bestanden');
  st = await fake('starts'); ok(st.length === 1 && st[0].dry === true, 'alleen een dry run tot de bevestiging');
  await api('/api/sync/bevestig', { id: run.id, ja: true }); run = await klaar();
  st = await fake('starts'); ok(st.length === 2 && !st[1].dry && st[1].config.MaxDelete === 5, 'echte sync met MaxDelete=5 na bevestiging');
  // sync boven limiet
  await fake('weg', { weg: 9 }); await fake('reset');
  r = await api('/api/sync/start', { soort: 'start', taak: t({ modus: 'sync', maxWeg: 5 }) }); run = await klaar();
  ok(run.fase === 'bevestigen' && run.overLimiet === true && run.weg === 9, 'handmatige sync boven de limiet vraagt een extra bevestiging'); st = await fake('starts'); ok(st.length === 1 && st[0].dry, 'tot de bevestiging is er geen echte sync gestart');
  await api('/api/sync/bevestig', { id: run.id, ja: false }); run = await klaar(); st = await fake('starts'); ok(run.status === 'gestopt' && st.length === 1, 'boven de limiet niet bevestigd: niets gestart');
  await fake('reset'); await api('/api/sync/start', { soort: 'start', taak: t({ modus: 'sync', maxWeg: 5 }) }); run = await klaar(); await api('/api/sync/bevestig', { id: run.id, ja: true }); run = await klaar();
  st = await fake('starts'); ok(st.length === 2 && !st[1].dry && st[1].config.MaxDelete === 9, 'bewust bevestigd boven de limiet: MaxDelete = precies het aantal (9)');
  // zonder limiet (-1): nog steeds bevestigen, maar nooit "boven de limiet"
  await fake('weg', { weg: 44270 }); await fake('reset'); await api('/api/sync/start', { soort: 'start', taak: t({ modus: 'sync', maxWeg: -1, maxWegPct: 10 }) }); run = await klaar();
  ok(run.fase === 'bevestigen' && !run.overLimiet, 'zonder verwijderlimiet: gewone bevestiging'); await api('/api/sync/bevestig', { id: run.id, ja: true }); run = await klaar();
  st = await fake('starts'); ok(st.length === 2 && st[1].config.MaxDelete === -1, 'zonder verwijderlimiet: rclone krijgt MaxDelete -1 (uit)');
  await fake('weg', { weg: 2 });
  // percentagelimiet: 10% van de bestanden op het doel is minder dan 2
  await fake('reset');
  await api('/api/sync/start', { soort: 'start', taak: t({ modus: 'sync', maxWeg: 50, maxWegPct: 10 }) }); run = await klaar();
  ok(run.fase === 'bevestigen' && run.overLimiet === true && /%/.test(run.limietTekst || ''), 'percentagelimiet wordt toegepast: ' + run.limietTekst); await api('/api/sync/bevestig', { id: run.id, ja: false }); await klaar();
  // een lege bronmap bij een sync wordt geweigerd
  await fake('reset');
  await api('/api/sync/start', { soort: 'start', taak: t({ modus: 'sync', vanLoc: '/mnt/Backup', vanPad: 'LeegMap', naarLoc: 'pcloud:', naarPad: 'Doel' }) }); run = await klaar(); st = await fake('starts');
  ok(run.status === 'geweigerd' && /is leeg/.test(run.uitleg) && st.length === 0, 'lege bronmap bij sync geweigerd, niets gestart');
  // snelheidslimiet met nachtvenster, en weer uit na afloop
  await fake('reset');
  await api('/api/sync/start', { soort: 'start', taak: t({ bwMBs: 3, bwNacht: true }) }); run = await klaar(); await wacht(300);
  let bw = await fake('bw'); ok(bw[0] === '07:00,3M 23:00,off' && bw[bw.length - 1] === 'off', 'snelheidslimiet met nachtvenster ingesteld en na afloop uitgezet (' + bw.join(' | ') + ')');
  // controle achteraf
  await api('/api/sync/start', { soort: 'start', taak: t({ controleer: true }) }); run = await klaar();
  ok(run.status === 'fouten' && /Controle achteraf: 1 ontbreken/.test(run.uitleg), 'controle achteraf meldt verschillen: ' + run.uitleg);
  // eigenaar en rechten meenemen: alleen als de taak het vraagt
  await fake('reset'); await api('/api/sync/start', { soort: 'start', taak: t({ metadata: true }) }); run = await klaar(); st = await fake('starts');
  ok(st[st.length - 1].config.Metadata === true, 'metadata aan: rclone krijgt Metadata');
  await fake('reset'); await api('/api/sync/start', { soort: 'start', taak: t({}) }); run = await klaar(); st = await fake('starts');
  ok(st[st.length - 1].config.Metadata === undefined, 'metadata uit: niets extra meegegeven');
  // niets te verwijderen: geen bevestiging, meteen starten
  await fake('weg', { weg: 0 }); await fake('reset');
  await api('/api/sync/start', { soort: 'start', taak: t({ modus: 'sync' }) }); run = await klaar();
  st = await fake('starts'); ok(run.status === 'gelukt' && st.length === 2 && st[0].dry && !st[1].dry, 'sync zonder verwijderingen start zonder bevestiging');
  await fake('weg', { weg: 2 });
  // niet bevestigd → niets gewijzigd
  await fake('reset');
  await api('/api/sync/start', { soort: 'start', taak: t({ modus: 'sync' }) }); run = await klaar(); await api('/api/sync/bevestig', { id: run.id, ja: false }); run = await klaar();
  st = await fake('starts'); ok(run.status === 'gestopt' && st.length === 1, 'niet bevestigd: niets gestart');
  // check en dry run
  await api('/api/sync/start', { soort: 'check', taak: t({}) }); run = await klaar(); ok(run.status === 'verschillen' && run.lijsten.nieuw.length === 1, 'check geeft lijsten');
  // twee starts tegelijk: precies één mag doorgaan
  const dubbel = await Promise.all([api('/api/sync/start', { soort: 'check', taak: t({}) }), api('/api/sync/start', { soort: 'check', taak: t({}) })]);
  ok(dubbel.map(x => x.s).sort().join() === '200,409', 'twee starts tegelijk: één start, één wordt geweigerd (' + dubbel.map(x => x.s).join('/') + ')'); await klaar();
  // kapotte adressen geven een nette melding, geen serverfout
  let rk = await fetch(B + '/%', { headers: { Cookie: koek } }); ok(rk.status === 404, 'kapot adres: 404 in plaats van een serverfout');
  // remotes beheren: alleen de bekende velden worden doorgegeven
  r = await api('/api/rc/config/create', { name: '', type: 'pcloud' }); ok(r.s === 400, 'remote zonder naam geweigerd');
  r = await api('/api/rc/core/command', { command: 'cat' }); ok(r.s === 403, 'andere rclone-opdrachten geweigerd');
  // taken opslaan met planning
  r = await api('/api/sync/taak', { taak: t({ naam: 'Gepland', plan: { aan: true, tijd: '03:00', dagen: [1, 2] } }) }); ok(r.s === 200 && r.d.taak.plan.aan === true, 'taak met planning opgeslagen');
  // ingeplande sync: alleen met dry run van de opgeslagen taak en prullenbak aan
  const syncT = o => t({ naam: 'Sync gepland', modus: 'sync', maxWeg: 5, prullenbak: true, ...o });
  const dagelijks = { aan: true, tijd: '03:00', dagen: [0, 1, 2, 3, 4, 5, 6] };
  r = await api('/api/sync/taak', { taak: syncT({ plan: dagelijks }) }); ok(r.s === 400 && /dry run/i.test(r.d.fout), 'nieuwe sync met planning geweigerd (eerst dry run)');
  r = await api('/api/sync/taak', { taak: syncT({}) }); ok(r.s === 200 && r.d.taak.plan.aan === false, 'sync zonder planning opgeslagen'); const sid = r.d.taak.id;
  r = await api('/api/sync/taak', { id: sid, taak: syncT({ plan: dagelijks }) }); ok(r.s === 400 && /dry run/i.test(r.d.fout), 'planning zonder dry run van de opgeslagen taak geweigerd');
  await fake('reset'); await fake('weg', { weg: 2 });
  await api('/api/sync/start', { soort: 'proef', id: sid }); run = await klaar(); ok(run.status === 'gelukt', 'dry run van de opgeslagen sync gelukt');
  r = await api('/api/sync/taak', { id: sid, taak: syncT({ plan: dagelijks, prullenbak: false }) }); ok(r.s === 400 && /prullenbak/.test(r.d.fout), 'ingeplande sync zonder prullenbak geweigerd');
  r = await api('/api/sync/taak', { id: sid, taak: syncT({ naarPad: 'Anders', plan: dagelijks }) }); ok(r.s === 400 && /dry run/i.test(r.d.fout), 'andere route + planning geweigerd (nieuwe dry run nodig)');
  r = await api('/api/sync/taak', { id: sid, taak: syncT({ plan: dagelijks }) }); ok(r.s === 200 && r.d.taak.plan.aan === true, 'sync met planning opgeslagen na dry run');
  // een dry run vanuit het formulier (zonder id) telt ook, ook voor een nieuwe taak
  await fake('reset'); await fake('weg', { weg: 2 });
  r = await api('/api/sync/taak', { taak: syncT({ naam: 'Nieuw met planning', naarPad: 'FormulierProef', plan: dagelijks }) }); ok(r.s === 400, 'nieuwe sync met planning zonder dry run geweigerd');
  await api('/api/sync/start', { soort: 'proef', taak: syncT({ naam: 'Nieuw met planning', naarPad: 'FormulierProef' }) }); run = await klaar(); ok(run.status === 'gelukt', 'dry run vanuit het formulier gelukt');
  r = await api('/api/sync/taak', { taak: syncT({ naam: 'Nieuw met planning', naarPad: 'FormulierProef', plan: dagelijks }) }); ok(r.s === 200 && r.d.taak.plan.aan === true, 'nieuwe sync met planning opgeslagen na dry run vanuit het formulier');
  // instellingen: automatisch opruimen, minimaal 7 dagen
  r = await api('/api/sync/instellingen', { prullenbakDagen: 3 }); ok(r.s === 200 && r.d.instellingen.prullenbakDagen === 7, 'instelling opruimen: minimaal 7 dagen'); await api('/api/sync/instellingen', { prullenbakDagen: 0 });
  // de planner draait de sync zonder bevestiging, met limiet en prullenbak
  // een dag waarop 'Gepland' (alleen maandag en dinsdag) niet aan de beurt is, anders start die kopieertaak eerst en hangt de uitkomst van de weekdag af
  const morgen = new Date(); do { morgen.setDate(morgen.getDate() + 1); } while ([1, 2].includes(morgen.getDay())); morgen.setHours(3, 1, 0, 0);
  await fake('reset');
  await api('/api/sync/__plantik', { nu: morgen.getTime() }); run = await klaar();
  st = await fake('starts'); const echt = st.filter(x => !x.dry);
  ok(run.gepland === true && run.status === 'gelukt' && echt.length === 1 && echt[0].config.MaxDelete === 5 && !!echt[0].config.BackupDir, 'geplande sync draait zonder bevestiging, met limiet en prullenbak');
  // meldingen: abonnement van een nagebootste telefoon (eigen sleutelpaar), zodat we de versleutelde push kunnen lezen
  const crypto = require('crypto');
  const ua = crypto.createECDH('prime256v1'); const uaPub = ua.generateKeys(); const uaAuth = crypto.randomBytes(16);
  let ps = await api('/api/push/status'); ok(ps.s === 200 && ps.d.publiek.length === 87 && ps.d.abonnementen === 0, 'meldingen: sleutel aanwezig, nog geen abonnement');
  r = await api('/api/push/abonneer', { abonnement: { endpoint: 'http://10.0.0.5/x', keys: { p256dh: uaPub.toString('base64url'), auth: uaAuth.toString('base64url') } } }); ok(r.s === 400, 'abonnement op een intern adres geweigerd');
  r = await api('/api/push/abonneer', { abonnement: { endpoint: F + '/__push/1', keys: { p256dh: 'kapot', auth: 'x' } } }); ok(r.s === 400, 'abonnement met ongeldige sleutel geweigerd');
  r = await api('/api/push/abonneer', { abonnement: { endpoint: F.replace('localhost', '127.0.0.1') + '/__push/1', keys: { p256dh: uaPub.toString('base64url'), auth: uaAuth.toString('base64url') } } }); ok(r.s === 200 && r.d.abonnementen === 1, 'abonnement opgeslagen');
  const hk = (salt, ikm, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, n));
  const lees = async () => {   // alle ontvangen pushes ontsleutelen en de VAPID-handtekening controleren
    const l = await (await fetch(F + '/__test/pushes')).json(); const uit = [];
    for (const m of l) {
      const b = Buffer.from(m.body, 'base64'); const salt = b.subarray(0, 16), idl = b[20], asPub = b.subarray(21, 21 + idl), ct = b.subarray(21 + idl);
      const prk = hk(uaAuth, ua.computeSecret(asPub), Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub]), 32);
      const dc = crypto.createDecipheriv('aes-128-gcm', hk(salt, prk, Buffer.from('Content-Encoding: aes128gcm\0'), 16), hk(salt, prk, Buffer.from('Content-Encoding: nonce\0'), 12));
      dc.setAuthTag(ct.subarray(ct.length - 16));
      const pt = Buffer.concat([dc.update(ct.subarray(0, ct.length - 16)), dc.final()]);
      const m2 = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(m.headers.authorization || '');
      let sigOk = false;
      if (m2) { const k = Buffer.from(m2[4], 'base64url'); const pub = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: k.subarray(1, 33).toString('base64url'), y: k.subarray(33).toString('base64url') }, format: 'jwk' }); sigOk = m2[4] === ps.d.publiek && crypto.verify('sha256', Buffer.from(m2[1] + '.' + m2[2]), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(m2[3], 'base64url')); }
      uit.push({ ...JSON.parse(pt.subarray(0, pt.length - 1).toString()), sigOk, ce: m.headers['content-encoding'] });
    }
    return uit;
  };
  await fetch(F + '/__test/pushreset', { method: 'POST', body: '{}' }); await api('/api/push/test', {}); await wacht(800);
  let pu = await lees(); ok(pu.length === 1 && pu[0].titel === 'Testmelding' && pu[0].badge >= 1 && pu[0].sigOk && pu[0].ce === 'aes128gcm', 'testmelding versleuteld aangekomen en ontsleuteld, VAPID-handtekening klopt');
  await fetch(F + '/__test/pushreset', { method: 'POST', body: '{}' });
  // te veel verwijderen: stopt zonder iets te wijzigen
  await fake('reset'); await fake('weg', { weg: 9 });
  const overmorgen = new Date(morgen.getTime()); overmorgen.setDate(overmorgen.getDate() + 1);
  await api('/api/sync/__plantik', { nu: overmorgen.getTime() }); run = await klaar();
  st = await fake('starts'); ok(run.status === 'geweigerd' && /Geplande sync gestopt/.test(run.uitleg) && st.every(x => x.dry), 'geplande sync boven de limiet stopt zonder iets te wijzigen');
  await wacht(800); pu = await lees(); ok(pu.length === 1 && /niet gestart/.test(pu[0].titel) && /Gepland|Geplande/.test(pu[0].titel), 'mislukte geplande run geeft een melding: ' + (pu[0] && pu[0].titel));
  ps = await api('/api/push/status'); ok(ps.d.ongelezen >= 2 && ps.d.meldingen[0].soort === 'warn', 'meldingen in de lijst, ongelezen geteld');
  r = await api('/api/push/gelezen', {}); ok(r.d.ongelezen === 0, 'alles gelezen: teller op nul');
  r = await api('/api/push/afmelden', { endpoint: F.replace('localhost', '127.0.0.1') + '/__push/1' }); ok(r.d.abonnementen === 0, 'afmelden werkt');
  r = await api('/api/sync/taak', { taak: t({ naam: 'x', plan: { aan: true, dagen: [] } }) }); ok(r.s === 400, 'planning zonder dagen geweigerd');
  const l = (await api('/api/sync/taken')).d.taken; const g = l.find(x => x.naam === 'Gepland'); ok(g && g.volgende > Date.now(), 'volgende run berekend');
  // dezelfde geplande sync zonder limiet gaat altijd door
  await api('/api/sync/taak', { id: sid, taak: syncT({ plan: dagelijks, maxWeg: -1 }) }); await fake('weg', { weg: 44270 }); await fake('reset');
  const daarna = new Date(overmorgen.getTime() + 864e5);
  for (const x of (await api('/api/sync/taken')).d.taken) if (x.plan.aan && x.id !== sid) await api('/api/sync/taak', { id: x.id, taak: { ...x, plan: { ...x.plan, aan: false } } });
  await api('/api/sync/__plantik', { nu: daarna.getTime() }); run = await klaar(); st = (await fake('starts')).filter((x) => !x.dry);
  ok(run.gepland && run.status === 'gelukt' && st.length === 1 && st[0].config.MaxDelete === -1 && !!st[0].config.BackupDir, 'geplande sync zonder limiet gaat door bij 44.270 verwijderingen, met prullenbak');
  await fake('weg', { weg: 2 });
  // prullenbak opruimen
  r = await api('/api/sync/prullenbak'); const bak = r.d.prullenbak.find(p => p.plek === '/mnt/Backup'); ok(bak && bak.mappen.length === 2 && !r.d.prullenbak.some(p => p.plek === '/mnt/Data'), 'prullenbak: alleen datum-mappen, geen alleen-lezen schijf');
  r = await api('/api/sync/prullenbak/opruim', { plek: '/mnt/Data', dagen: 0 }); ok(r.s === 400, 'opruimen op alleen-lezen geweigerd');
  r = await api('/api/sync/prullenbak/opruim', { plek: '/mnt/Backup', dagen: 30 }); ok(r.d.verwijderd === 1, 'opruimen > 30 dagen: 1 map weg (' + r.d.uitleg + ')');
  r = await api('/api/sync/prullenbak'); ok(r.d.prullenbak.find(p => p.plek === '/mnt/Backup').mappen.length === 1, 'recente prullenbakmap blijft staan');
  // automatisch opruimen (ingesteld op 7 dagen): oude pCloud-map weg, recente blijft
  await api('/api/sync/instellingen', { prullenbakDagen: 7 }); await api('/api/sync/__opruim', {}); r = await api('/api/sync/prullenbak'); ok(!r.d.prullenbak.some(p => p.plek === 'pcloud:'), 'automatisch opruimen verwijdert oude prullenbakmappen op de cloud');
  // voorvertoning van een afbeelding
  let fb = await fetch(B + '/api/sync/bestand?' + new URLSearchParams({ plek: '/mnt/Data', pad: 'Foto/a.jpg' }), { headers: { Cookie: koek } }); ok(fb.status === 200 && fb.headers.get('content-type') === 'image/jpeg', 'voorvertoning van een afbeelding');
  fb = await fetch(B + '/api/sync/bestand?' + new URLSearchParams({ plek: '/mnt/Data', pad: 'Docs/x.txt' }), { headers: { Cookie: koek } }); ok(fb.status === 415, 'voorvertoning alleen voor afbeeldingen');
  fb = await fetch(B + '/api/sync/bestand?' + new URLSearchParams({ plek: '/mnt/Data', pad: '../etc/a.jpg' }), { headers: { Cookie: koek } }); ok(fb.status === 400, 'voorvertoning met .. geweigerd');
  fb = await fetch(B + '/api/sync/bestand?' + new URLSearchParams({ plek: '/etc', pad: 'a.jpg' }), { headers: { Cookie: koek } }); ok(fb.status === 404, 'voorvertoning buiten de bekende locaties geweigerd');
  fb = await fetch(B + '/api/sync/bestand?pad=Foto/a.jpg&plek=/mnt/Data'); ok(fb.status === 401, 'voorvertoning zonder inloggen geweigerd');
  r = await api('/api/sync/log'); ok(r.d.log.some(x => x.soort === 'opruimen') && r.d.log.some(x => x.soort === 'sync'), 'logboek bevat sync en opruimen');
  // terugzetten uit de prullenbak
  await fake('reset'); await fake('weg', { weg: 2 });
  r = await api('/api/sync/prullenbak'); const map = r.d.prullenbak.find(p => p.plek === '/mnt/Backup').mappen[0].naam;
  r = await api('/api/sync/prullenbak/terugzetten', { plek: '/mnt/Data', map }); ok(r.s === 400, 'terugzetten op alleen-lezen geweigerd');
  r = await api('/api/sync/prullenbak/terugzetten', { plek: '/mnt/Backup', map: '../Foto' }); ok(r.s === 400, 'terugzetten van buiten de prullenbak geweigerd');
  r = await api('/api/sync/prullenbak/terugzetten', { plek: '/mnt/Backup', map: '2001-01-01_0000' }); ok(r.s === 404, 'onbekende prullenbakmap geweigerd');
  r = await api('/api/sync/prullenbak/terugzetten', { plek: '/mnt/Backup', map }); ok(r.s === 200, 'terugzetten start'); run = await klaar();
  st = await fake('starts'); ok(run.status === 'gelukt' && /teruggezet/.test(run.uitleg) && st.length === 1 && !st[0].sync && st[0].config.IgnoreExisting === true && st[0].srcFs === '/mnt/Backup/_rclone-prullenbak/' + map && st[0].dstFs === '/mnt/Backup', 'terugzetten: kopie naar de oude plek zonder overschrijven');
  // geplande check: geen dry run nodig, wijzigt niets, meldt verschillen
  const checkPlan = { ...dagelijks, tijd: '04:00', actie: 'check' };
  for (const x of (await api('/api/sync/taken')).d.taken) await api('/api/sync/taak/weg', { id: x.id });
  r = await api('/api/sync/taak', { taak: syncT({ naam: 'Nachtcheck', naarPad: 'NooitGeproefd', prullenbak: false, plan: checkPlan }) }); ok(r.s === 200 && r.d.taak.plan.actie === 'check' && !r.d.taak.proefOk, 'geplande check op een sync mag zonder dry run en telt niet als dry run'); const cid = r.d.taak.id;
  r = await api('/api/sync/taak', { id: cid, taak: syncT({ naam: 'Nachtcheck', naarPad: 'NooitGeproefd', plan: { ...checkPlan, actie: 'start' } }) }); ok(r.s === 400 && /dry run/i.test(r.d.fout), 'van check naar uitvoeren vraagt alsnog een dry run');
  await fake('reset'); await api('/api/push/wis', {});
  const later = new Date(overmorgen.getTime() + 864e5); later.setHours(4, 1, 0, 0);
  await api('/api/sync/__plantik', { nu: later.getTime() }); run = await klaar(); await wacht(400);
  st = await fake('starts'); ok(run.soort === 'check' && run.gepland && run.status === 'verschillen' && st.length === 0, 'geplande check draait en wijzigt niets');
  ps = await api('/api/push/status'); ok(ps.d.meldingen.length === 1 && /Geplande check "Nachtcheck": verschillen/.test(ps.d.meldingen[0].titel), 'geplande check meldt verschillen');
  r = await api('/api/sync/log'); ok(r.d.log[0].soort === 'check (gepland)', 'geplande check staat in het logboek');
  r = await api('/api/sync/taken'); const nc = r.d.taken.find(x => x.id === cid); ok(nc.laatsteCheck && nc.laatsteCheck.status === 'verschillen' && !nc.laatst, 'check overschrijft "laatst gedraaid" niet');
  // melding bij gelukt
  await api('/api/push/wis', {});
  await api('/api/sync/start', { soort: 'start', taak: t({ naam: 'Stil' }) }); run = await klaar(); await wacht(200);
  ps = await api('/api/push/status'); ok(run.status === 'gelukt' && ps.d.meldingen.length === 0, 'standaard geen melding bij gelukt');
  await api('/api/sync/start', { soort: 'start', taak: t({ naam: 'Luid', meldGelukt: true }) }); run = await klaar(); await wacht(200);
  ps = await api('/api/push/status'); ok(ps.d.meldingen.length === 1 && /"Luid": gelukt/.test(ps.d.meldingen[0].titel), 'melding bij gelukt als dat aan staat');
  // reservekopie
  r = await api('/api/sync/reservekopie'); const kopie = r.d; ok(r.s === 200 && kopie.taken.length === 1 && !('laatsteCheck' in kopie.taken[0]) && !/GEHEIM|token/i.test(JSON.stringify(kopie)), 'reservekopie zonder status en geheimen');
  await api('/api/sync/taak/weg', { id: cid }); await api('/api/sync/taak', { taak: t({ naam: 'Blijft' }) });
  const metPlan = { ...kopie, taken: [{ ...kopie.taken[0], plan: { ...checkPlan, actie: 'start' }, proefOk: 'x' }] };
  r = await api('/api/sync/reservekopie', { kopie: metPlan }); ok(r.s === 200 && r.d.toegevoegd === 1 && r.d.bijgewerkt === 0, 'reservekopie terugzetten voegt toe');
  let tl = (await api('/api/sync/taken')).d.taken; const terug = tl.find(x => x.id === cid); ok(tl.length === 2 && terug && terug.plan.aan === false && !terug.proefOk, 'teruggezet: planning uit, geen dry run overgenomen, andere taken blijven');
  r = await api('/api/sync/reservekopie', { kopie }); ok(r.d.bijgewerkt === 1 && (await api('/api/sync/taken')).d.taken.length === 2, 'tweede keer terugzetten maakt geen dubbele taken');
  r = await api('/api/sync/reservekopie', { kopie: { ...kopie, taken: [kopie.taken[0], { naam: 'x', vanLoc: 'a', naarLoc: 'b', vanPad: '../..' }] } }); ok(r.s === 400 && (await api('/api/sync/taken')).d.taken.length === 2, 'ongeldige reservekopie wijzigt niets');
  r = await api('/api/sync/reservekopie', { kopie: { taken: [] } }); ok(r.s === 400, 'ander bestand geweigerd');
  // tweestapsverificatie
  {
    const crypto = require('crypto'); const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const dec = tx => { let bits = ''; for (const c of tx) bits += B32.indexOf(c).toString(2).padStart(5, '0'); const o = []; for (let i = 0; i + 8 <= bits.length; i += 8) o.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(o); };
    const totp = (g, st) => { const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(st)); const h = crypto.createHmac('sha1', dec(g)).update(m).digest(), o = h[19] & 15; return String((((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1000000).padStart(6, '0'); };
    ok(totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1) === '287082', 'TOTP volgt het RFC 6238-voorbeeld');
    const nu = () => Math.floor(Date.now() / 30000);
    const post = (u, b, cookie) => fetch(B + u, { method: 'POST', headers: { 'X-SH': '1', ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(b) });
    const sessie = koek;
    let x = await (await post('/api/tfa/start', {}, sessie)).json(); const geheim = x.secret;
    ok(/^[A-Z2-7]{32}$/.test(geheim) && /<svg/.test(x.qr), 'start geeft sleutel en QR-code');
    x = await post('/api/tfa/aan', { code: '000000' }, sessie); ok(x.status === 400, 'aanzetten met een foute code mislukt');
    const aanCode = totp(geheim, nu());
    x = await post('/api/tfa/aan', { code: aanCode }, sessie); const herstel = (await x.json()).herstel; ok(x.status === 200 && herstel.length === 8, 'aanzetten met de juiste code geeft 8 herstelcodes');
    const login = b => fetch(B + '/api/inloggen', { method: 'POST', headers: b.cookie ? { Cookie: b.cookie } : {}, body: JSON.stringify({ gebruiker: 'job', wachtwoord: 'geheim12', ...b.body }) });
    let l = await login({}); let ld = await l.json(); ok(l.status === 401 && ld.need2fa === true, 'inloggen zonder code vraagt om de code');
    l = await login({ body: { code: '123456' } }); ok(l.status === 401 && !(await l.json()).need2fa, 'inloggen met een foute code mislukt');
    l = await login({ body: { code: aanCode } }); ok(l.status === 401, 'dezelfde code (al gebruikt bij het aanzetten) werkt niet nog eens');
    l = await login({ body: { code: herstel[0].toUpperCase(), onthoud: true } }); const koeken = l.headers.getSetCookie().map(c => c.split(';')[0]);
    ok(l.status === 200 && koeken.length === 2, 'herstelcode werkt en onthoudt het apparaat');
    l = await login({ body: { code: herstel[0] } }); ok(l.status === 401, 'een herstelcode werkt maar één keer');
    const apparaat = koeken.find(c => c.startsWith('sh_apparaat='));
    l = await login({ cookie: apparaat }); ok(l.status === 200, 'onthouden apparaat: geen code nodig');
    l = await login({ cookie: apparaat + 'x' }); ok(l.status === 401, 'een aangepast apparaatkoekje werkt niet');
    x = await post('/api/tfa/uit', { wachtwoord: 'fout', code: herstel[1] }, sessie); ok(x.status === 403, 'uitzetten met een fout wachtwoord mislukt');
    x = await post('/api/tfa/uit', { wachtwoord: 'geheim12', code: '000000' }, sessie); ok(x.status === 403, 'uitzetten met een foute code mislukt');
    x = await post('/api/tfa/uit', { wachtwoord: 'geheim12', code: herstel[1] }, sessie); ok(x.status === 200, 'uitzetten met wachtwoord en herstelcode');
    l = await login({}); ok(l.status === 200, 'daarna weer inloggen zonder code');
    x = await post('/api/tfa/start', {}, sessie); const g2 = (await x.json()).secret; x = await post('/api/tfa/aan', { code: totp(g2, nu()) }, sessie); ok(x.status === 200, 'opnieuw aanzetten');
    l = await login({ cookie: apparaat }); ok(l.status === 401, 'na opnieuw aanzetten werkt het oude apparaatkoekje niet meer');
    x = await post('/api/tfa/uit', { wachtwoord: 'geheim12', code: totp(g2, nu() + 1) }, sessie); ok(x.status === 200, 'weer uitgezet, de tests daarna lopen zonder code');
  }
  // passkeys: een nagebouwd apparaat met een echte sleutel
  {
    const crypto = require('crypto'), A = 'https://shield.voorbeeld.nl', H = 'shield.voorbeeld.nl';
    const sha = d => crypto.createHash('sha256').update(d).digest(), b64 = b => Buffer.from(b).toString('base64url');
    const maak = () => crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }), k = maak(), ander = maak(), id = crypto.randomBytes(20);
    const stuur = async (u, b, cookie, origin = A) => { const r = await fetch(B + u, { method: 'POST', headers: { 'X-SH': '1', Origin: origin, 'CF-Connecting-IP': '10.9.0.1', ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(b) }); return { s: r.status, d: await r.json(), c: r.headers.getSetCookie().map(x => x.split(';')[0]).join('; ') }; };
    const auth = (host, vlag, teller) => { const t = Buffer.alloc(5); t[0] = vlag; t.writeUInt32BE(teller, 1); return Buffer.concat([sha(host), t]); };
    const client = (type, challenge, origin) => Buffer.from(JSON.stringify({ type, challenge, origin }));
    const zet = async (o = {}) => {
      const st = await stuur('/api/passkeys/start', { wachtwoord: o.ww || 'geheim12' }, koek); if (st.s !== 200) return st.s;
      const len = Buffer.alloc(2); len.writeUInt16BE(id.length);
      return (await stuur('/api/passkeys/nieuw', { id: b64(id), alg: -7, naam: 'Test', sleutel: b64(k.publicKey.export({ format: 'der', type: 'spki' })), client: b64(client('webauthn.create', st.d.challenge, o.origin || A)), auth: b64(Buffer.concat([auth(o.host || H, o.vlag || 0x45, 0), Buffer.alloc(16), len, id])) }, koek, o.origin || A)).s;
    };
    const antwoord = async (o = {}) => {
      const ch = (await stuur('/api/passkey/vraag', { host: H })).d.challenge, c = client('webauthn.get', ch, o.origin || A), a = auth(o.host || H, o.vlag || 5, 0);
      return { id: b64(id), client: b64(c), auth: b64(a), handtekening: b64(crypto.sign('sha256', Buffer.concat([a, sha(c)]), (o.met || k).privateKey)) };
    };
    ok((await stuur('/api/passkeys/start', { wachtwoord: 'geheim12' })).s === 401, 'passkey toevoegen zonder inlog geweigerd');
    ok(await zet({ ww: 'fout' }) === 403, 'passkey toevoegen met fout wachtwoord geweigerd');
    ok(await zet({ origin: 'http://shield.voorbeeld.nl' }) === 400, 'passkey zonder https geweigerd');
    ok(await zet({ host: 'nep.example' }) === 400, 'passkey voor ander domein geweigerd');
    ok(await zet({ vlag: 0x41 }) === 400, 'passkey zonder controle door het apparaat geweigerd');
    ok(await zet() === 200, 'passkey toevoegen');
    ok((await stuur('/api/passkey/vraag', { host: H })).d.kan === true && (await stuur('/api/passkey/vraag', { host: '192.168.1.2' })).d.kan === false, 'knop alleen voor het eigen adres');
    const goed = await antwoord(), in1 = await stuur('/api/passkey/inloggen', goed);
    ok(in1.s === 200 && /sh_sessie=/.test(in1.c), 'inloggen met passkey');
    ok((await fetch(B + '/api/sync/taken', { headers: { Cookie: in1.c } })).status === 200, 'de sessie werkt');
    ok((await stuur('/api/passkey/inloggen', goed)).s === 403, 'hetzelfde antwoord nog eens geweigerd');
    for (const [naam, o] of [['verkeerde sleutel', { met: ander }], ['ander adres', { origin: 'https://nep.example' }], ['ander domein', { host: 'nep.example' }], ['zonder controle', { vlag: 1 }]]) { const r = await stuur('/api/passkey/inloggen', await antwoord(o)); ok(r.s === 403 && !r.c, 'passkey geweigerd: ' + naam); }
    for (let i = 0; i < 8; i++) await stuur('/api/passkey/inloggen', {});
    ok((await stuur('/api/passkey/inloggen', {})).s === 429, 'limiet op passkeypogingen');
    ok((await stuur('/api/passkeys/weg', { id: b64(id) }, koek)).s === 200 && (await stuur('/api/passkey/vraag', { host: H })).d.kan === false, 'passkey verwijderen');
  }
  console.log(fouten ? fouten + ' FOUTEN' : 'ALLES OK'); process.exit(fouten ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
