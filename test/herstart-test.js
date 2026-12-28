'use strict';
// Een run die liep toen de container stopte, mag niet stil verdwijnen: node test/herstart-test.js (start zelf een nep-rclone en de server)
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const map = fs.mkdtempSync(path.join(os.tmpdir(), 'sh-herstart-')), P = 5581, F = 5598, B = `http://127.0.0.1:${P}`;
const omgeving = { ...process.env, FAKE_PORT: F, PORT: P, DATA_MAP: map, RCLONE_INT_URL: `http://127.0.0.1:${F}`, RCLONE_INT_USER: 'i', RCLONE_INT_PASS: 'i', SH_TEST: '1' };
const draai = (f) => spawn(process.execPath, [path.join(__dirname, f)], { env: omgeving, stdio: 'ignore' });
const wacht = (ms) => new Promise((r) => setTimeout(r, ms));
const op = async () => { for (let i = 0; i < 50; i++) { try { return await (await fetch(B + '/api/sessie')).json(); } catch (e) { await wacht(100); } } throw new Error('server start niet'); };
const actief = path.join(map, 'actief.json');
(async () => {
  let fouten = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FOUT ') + t); if (!c) fouten++; };
  const nep = draai('fake-rclone.js'); let server = draai('../app/server.js');
  try {
    await op();
    const post = (u, b, k = '') => fetch(B + u, { method: 'POST', headers: { 'X-SH': '1', Cookie: k }, body: JSON.stringify(b) });
    const koek = (await post('/api/registreren', { gebruiker: 'job', wachtwoord: 'geheim12' })).headers.get('set-cookie').split(';')[0];
    const log = async () => (await (await fetch(B + '/api/sync/log', { headers: { Cookie: koek } })).json()).log;
    const taak = { naam: 'Lang', vanLoc: '/mnt/Data', vanPad: 'Foto', naarLoc: '/mnt/Backup', naarPad: '', modus: 'copy' };
    const breekAf = async (klaarVoor, modus) => {
      await post('/api/sync/start', { soort: 'start', taak: { ...taak, modus } }, koek);
      for (let i = 0; i < 60; i++) { let r = {}; try { r = JSON.parse(fs.readFileSync(actief, 'utf8')); } catch (e) { /* nog niet */ } if (klaarVoor(r)) break; await wacht(20); }
      server.kill('SIGKILL'); await wacht(200); server = draai('../app/server.js'); await op(); await wacht(400);
      return (await log())[0];
    };
    let r = await breekAf((x) => x.jobid, 'copy'); ok(r && r.status === 'onbekend' && /herstart/.test(r.uitleg), 'afgebroken tijdens het kopiëren: staat in het logboek');
    r = await breekAf((x) => x.id, 'sync'); ok(r.status === 'mislukt' && /voordat er iets is gewijzigd/.test(r.uitleg), 'afgebroken vóór de start: staat in het logboek, niets gewijzigd');
    ok(!fs.existsSync(actief), 'daarna is er geen lopende run meer');
  } finally { nep.kill(); server.kill(); fs.rmSync(map, { recursive: true, force: true }); }
  console.log(fouten ? fouten + ' FOUTEN' : 'ALLES OK'); process.exit(fouten ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
