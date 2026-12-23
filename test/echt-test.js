'use strict';
// Test van het echte image met de echte rclone: gaan symlinks heen en terug mee, ook via cloudopslag?
// Gebruik: node test/echt-test.js <adres> <map>, met in <map> de mappen die als /mnt/Bron (alleen-lezen),
// /mnt/Doel, /mnt/Terug en eventueel /mnt/Usb (een vfat-schijf) in de container zijn gekoppeld.
const fs = require('fs'), path = require('path');
const [B, MAP] = process.argv.slice(2);
const LINKS = { 'gate/live/cert.pem': '../archive/cert1.pem', 'gate/maplink': 'archive', 'gate/nergens': '/bestaat/niet' };
let koek = '', fouten = 0;
const ok = (c, t) => { console.log((c ? 'OK   ' : 'FOUT ') + t); if (!c) fouten++; };
const wacht = ms => new Promise(r => setTimeout(r, ms));
async function api(u, body) {
  const r = await fetch(B + u, body === undefined ? { headers: { Cookie: koek } } : { method: 'POST', headers: { Cookie: koek, 'X-SH': '1' }, body: JSON.stringify(body) });
  if (r.headers.get('set-cookie')) koek = r.headers.get('set-cookie').split(';')[0];
  const d = await r.json();
  if (!r.ok) throw new Error(`${u}: ${d.fout}`);
  return d;
}
async function draai(soort, taak) {
  await api('/api/sync/start', { soort, taak: { naam: 'Test', vanLoc: '/mnt/Bron', vanPad: '', naarLoc: '/mnt/Doel', naarPad: 'kopie', modus: 'sync', ...taak } });
  for (let i = 0; i < 200; i++) {
    const { run } = await api('/api/sync/run');
    if (run.fase === 'klaar') { console.log(`     ${soort}: ${run.status}, ${run.uitleg} ${run.fouten.length ? JSON.stringify(run.fouten) : ''}`); return run; }
    if (run.fase === 'bevestigen') await api('/api/sync/bevestig', { id: run.id, ja: true });
    await wacht(300);
  }
  throw new Error('time-out');
}
const linksKloppen = (wortel, wat) => { for (const [p, doel] of Object.entries(LINKS)) { let l = null; try { l = fs.readlinkSync(path.join(MAP, wortel, p)); } catch { /* geen symlink */ } ok(l === doel, `${wat}: ${p} -> ${l}`); } };
(async () => {
  for (let i = 0; ; i++) { try { await fetch(B + '/api/inloggen-versie'); break; } catch (e) { if (i > 30) throw e; await wacht(1000); } }
  await api('/api/registreren', { gebruiker: 'test', wachtwoord: require('crypto').randomBytes(12).toString('hex') });
  for (let i = 0; i < 30 && !((await api('/api/sync/info')).lokaal || []).length; i++) await wacht(1000);
  ok((await draai('start', { metadata: true })).status === 'gelukt', 'sync met symlinks en rechten');
  linksKloppen('Doel/kopie', 'op de back-upschijf');
  ok((await draai('check', {})).status === 'klopt', 'check na de sync: alles gelijk');
  ok(/^0 bestanden/.test((await draai('start', { metadata: true })).uitleg), 'tweede keer: niets te doen');
  ok((await draai('start', { vanLoc: '/mnt/Doel', vanPad: 'kopie', naarLoc: '/mnt/Terug', naarPad: 'lokaal', modus: 'copy', metadata: true, controleer: true })).status === 'gelukt', 'terugzetten vanaf de schijf');
  linksKloppen('Terug/lokaal', 'teruggezet vanaf de schijf');
  ok(fs.readFileSync(path.join(MAP, 'Terug/lokaal/gate/live/cert.pem'), 'utf8') === 'CERT', 'het certificaat is te lezen via de teruggezette symlink');
  await api('/api/rc/config/create', { name: 'wolk', type: 'memory', parameters: {} });
  ok((await draai('start', { naarLoc: 'wolk:', naarPad: 'kopie', modus: 'copy' })).status === 'gelukt', 'kopie naar cloudopslag');
  ok((await draai('start', { vanLoc: 'wolk:', vanPad: 'kopie', naarLoc: '/mnt/Terug', naarPad: 'wolk', modus: 'copy' })).status === 'gelukt', 'terugzetten vanuit cloudopslag');
  linksKloppen('Terug/wolk', 'teruggezet vanuit cloudopslag');
  if (fs.existsSync(path.join(MAP, 'Usb'))) {
    const r = await draai('start', { naarLoc: '/mnt/Usb' });
    ok(r.status === 'gelukt' && /Symlinks overgeslagen/.test(r.uitleg), 'schijf zonder symlinks: overgeslagen en gemeld, geen fout');
    ok((await draai('check', { naarLoc: '/mnt/Usb' })).status === 'klopt', 'check op die schijf klopt');
  }
  console.log(fouten ? `\n${fouten} fout` : '\nAlles goed');
  process.exit(fouten ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
