'use strict';
// Nagebootste rclone rc-server om Shield te testen zonder echte rclone.
const http = require('http');
const PORT = parseInt(process.env.FAKE_PORT, 10) || 5599;
const mounts = [['/mnt/Data', 'ro'], ['/mnt/Backup', 'rw'], ['/mnt/Leeg', 'rw']];
const stempel = d => { const x = new Date(Date.now() - d * 86400000), p = n => String(n).padStart(2, '0'); return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}_0300`; };
const OUD = stempel(40), RECENT = stempel(1), OUDCLOUD = stempel(60);
const files = {   // fs -> lijst van paden ('map/' = map)
  '/mnt/Data': ['Foto/', 'Foto/a.jpg', 'Foto/b.jpg', 'Docs/', 'Docs/x.txt'],
  '/mnt/Backup': ['LeegMap/', 'Foto/', 'Foto/a.jpg', 'Oud/', 'Oud/weg1.txt', 'Oud/weg2.txt', '_rclone-prullenbak/', `_rclone-prullenbak/${OUD}/`, `_rclone-prullenbak/${OUD}/f.txt`, `_rclone-prullenbak/${RECENT}/`, `_rclone-prullenbak/${RECENT}/g.txt`, '_rclone-prullenbak/rommel/'],
  '/mnt/Leeg': [],
  'pcloud:': ['Foto/', 'Foto/a.jpg', '_rclone-prullenbak/', `_rclone-prullenbak/${OUDCLOUD}/`, `_rclone-prullenbak/${OUDCLOUD}/h.txt`],
};
const remotes = { pcloud: { type: 'pcloud', token: 'GEHEIM-TOKEN' } };
const jobs = {}; let n = 0;
const lijstVan = (fs, remote) => {
  const pre = remote ? remote.replace(/\/$/, '') + '/' : '';
  const alles = files[fs] || [];
  const uit = new Map();
  for (const p of alles) {
    if (!p.startsWith(pre) || p === pre) continue;
    const rest = p.slice(pre.length); const d = rest.split('/');
    const naam = d[0]; const isDir = p.endsWith('/') || d.length > 1 && d[1] !== '';
    uit.set(naam, { Path: pre + naam, Name: naam, Size: isDir ? -1 : 100, IsDir: isDir, ModTime: '2026-11-01T10:00:00Z' });
  }
  return [...uit.values()];
};
const splits = s => { const m = /^(\/mnt\/[^/]+|[^/:]+:)\/?(.*)$/.exec(s); return m ? [m[1], m[2]] : [s, '']; };
const h = {
  'core/version': () => ({ version: 'v1.99.0-fake' }),
  'core/command': () => ({ result: mounts.map(([p, m]) => `x ${p} ext4 ${m},relatime 0 0`).join('\n') + '\n', error: false }),
  'config/listremotes': () => ({ remotes: Object.keys(remotes) }),
  'config/get': b => remotes[b.name] || {},
  'config/providers': () => ({ providers: [{ Name: 'pcloud', Description: 'Pcloud', Options: [{ Name: 'client_id', Type: 'string', Help: '' }, { Name: 'token', Type: 'string', Help: '', Hide: 0 }] }] }),
  'config/update': b => { if (b.opt && b.opt.continue) return {}; if (b.parameters && b.parameters.token) { remotes[b.name].token = b.parameters.token; return { State: '*oauth-confirm', Option: { Name: 'config_refresh_token', Type: 'bool', Default: true, Help: '' } }; } return {}; },
  'config/create': b => { remotes[b.name] = { type: b.type }; return {}; },
  'config/delete': b => { delete remotes[b.name]; files[b.name + ':'] = undefined; return {}; },
  'operations/list': b => ({ list: lijstVan(b.fs, b.remote || '').filter(x => !(b.opt && b.opt.dirsOnly) || x.IsDir) }),
  'operations/stat': b => { const [fs, p] = splits(b.fs); const r = b.remote || p; const l = lijstVan(fs, r.split('/').slice(0, -1).join('/')); const x = l.find(i => i.Path === r); return { item: x || null }; },
  'operations/size': b => { const [fs, p] = splits(b.fs); const alles = (files[fs] || []).filter(x => x.startsWith(p ? p + '/' : '') && !x.endsWith('/')); return { count: alles.length, bytes: alles.length * 100 }; },
  'operations/about': () => ({ total: 1e12, free: 4e11, used: 6e11 }),
  'operations/purge': b => { const pre = b.remote + '/'; files[b.fs] = files[b.fs].filter(x => !x.startsWith(pre) && x !== pre); return {}; },
  'sync/copy': b => start(b, false), 'sync/sync': b => start(b, true),
  'operations/check': b => { const id = ++n; jobs[id] = { finished: false, t: Date.now(), out: { missingOnDst: ['Docs/x.txt'], differ: [], missingOnSrc: ['Oud/weg1.txt'], error: [] }, check: true, success: true }; return { jobid: id }; },
  'job/status': b => { const j = jobs[b.jobid]; if (!j) throw Object.assign(new Error('job not found'), { code: 404 }); const klaar = j.gestopt || Date.now() - j.t > (j.duur || 1500); return { finished: klaar, success: !j.gestopt && j.success, error: j.gestopt ? 'context canceled' : '', output: j.check ? j.out : undefined, startTime: 'x', duration: 1.5 }; },
  'job/stop': b => { if (jobs[b.jobid]) jobs[b.jobid].gestopt = true; return {}; },
  'core/bwlimit': b => { (global.bw = global.bw || []).push(b.rate); return { rate: b.rate }; },
  'core/stats': b => { const id = (b.group || '').split('/')[1]; const j = jobs[id] || {}; const f = Math.min(1, (Date.now() - j.t) / (j.duur || 1500)); return { bytes: 1000 * f, totalBytes: 1000, transfers: Math.round(2 * f), totalTransfers: 2, checks: 5, deletes: j.dry && j.sync ? (j.weg ?? 2) : (j.sync && f >= 1 ? (j.weg ?? 2) : 0), errors: 0, speed: 5e6, eta: 1, transferring: [{ name: 'Foto/a.jpg' }] }; },
  'core/transferred': () => ({ transferred: [] }),
};
function start(b, sync) {
  const id = ++n;
  jobs[id] = { t: Date.now(), success: true, sync, dry: !!(b._config && b._config.DryRun), weg: global.WEG ?? 2, config: b._config, srcFs: b.srcFs, dstFs: b.dstFs, duur: global.DUUR || 1500 };
  global.laatsteStart = jobs[id]; (global.starts = global.starts || []).push(jobs[id]);
  return { jobid: id };
}
http.createServer((req, res) => {
  let d = ''; const bufs = []; req.on('data', c => { d += c; bufs.push(c); }); req.on('end', () => {
    const cmd = req.url.slice(1);
    if (cmd.startsWith('__push/')) { (global.pushes = global.pushes || []).push({ headers: req.headers, body: Buffer.concat(bufs).toString('base64') }); res.statusCode = 201; res.end(); return; }
    if (cmd === '__test/pushes') { res.end(JSON.stringify(global.pushes || [])); return; }
    if (cmd === '__test/pushreset') { global.pushes = []; res.end('{}'); return; }
    if (cmd === '__test/weg') { global.WEG = JSON.parse(d).weg; res.end('{}'); return; }
    if (cmd === '__test/starts') { res.end(JSON.stringify((global.starts || []).map(j => ({ sync: j.sync, dry: j.dry, config: j.config, srcFs: j.srcFs, dstFs: j.dstFs })))); return; }
    if (cmd === '__test/duur') { global.DUUR = JSON.parse(d).duur; res.end('{}'); return; }
    if (cmd === '__test/reset') { global.starts = []; global.bw = []; res.end('{}'); return; }
    if (cmd === '__test/bw') { res.end(JSON.stringify(global.bw || [])); return; }
    if (req.method === 'GET' && cmd.startsWith('[')) { const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'); res.setHeader('Content-Type', 'image/png'); res.end(png); return; }
    try { const body = d ? JSON.parse(d) : {}; const f = h[cmd]; if (!f) { res.statusCode = 404; return res.end(JSON.stringify({ error: 'unknown ' + cmd })); } const r = f(body); if (body._async && r.jobid) { /* ok */ } res.end(JSON.stringify(r)); }
    catch (e) { res.statusCode = e.code || 500; res.end(JSON.stringify({ error: e.message })); }
  });
}).listen(PORT, () => console.log('nep-rclone op', PORT));
