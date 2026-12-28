// Gegevens van de server die meer pagina's gebruiken: locaties, taken en de lopende run.
import { api } from './core.js';

export const staat = { sessie: null, locaties: [], taken: [], tz: '', rclone: '', run: null, losse: null };   // losse: niet-opgeslagen taak achter de laatste run
const luisteraars = new Set();
export const volg = (werk) => { luisteraars.add(werk); return () => luisteraars.delete(werk); };
const seintje = (wat) => { for (const werk of [...luisteraars]) werk(wat); };

export async function laadLocaties() {
  const i = await api('api/sync/info');
  if (i.aan === false) throw new Error('rclone is niet gekoppeld. Start de container opnieuw.');
  if (i.fout) throw new Error(i.fout);
  staat.rclone = i.versie || '';
  staat.locaties = [...i.lokaal.map((l) => ({ ...l, lokaal: true })), ...i.remotes];
}
export async function laadTaken() {
  const d = await api('api/sync/taken');
  staat.taken = d.taken || []; staat.tz = d.tz || '';
  seintje('taken');
}
export const locatie = (id) => staat.locaties.find((l) => l.id === id);
export const plekNaam = (id, pad) => (locatie(id)?.naam || id) + (pad ? ' / ' + pad : '');

export const bezig = (r = staat.run) => !!r && r.fase !== 'klaar';
let klok = null, liep = false, beurt = 0;
export async function peil() {
  const mijn = ++beurt;
  clearTimeout(klok);
  try {
    const { run } = await api('api/sync/run');
    if (mijn !== beurt) return;
    staat.run = run || null;
    seintje('run');
    if (liep && !bezig()) { laadTaken().catch(() => {}); seintje('klaar'); }
    liep = bezig();
  } catch (e) { if (e.status === 401 || mijn !== beurt) return; }   // even geen verbinding: gewoon opnieuw proberen
  clearTimeout(klok);
  klok = setTimeout(peil, (bezig() ? 1000 : 5000) * (document.hidden ? 6 : 1));   // op de achtergrond rustiger
}
export function stopPeilen() { beurt++; clearTimeout(klok); liep = false; }
function nieuweRun(run, losse = null) { staat.run = run; staat.losse = losse; liep = true; seintje('run'); peil(); window.scrollTo({ top: 0, behavior: 'smooth' }); }

// soort: 'start', 'proef' (dry run) of 'check'; taak: opgeslagen (met id) of rechtstreeks uit het formulier
export async function voerUit(soort, taak) {
  const { run } = await api('api/sync/start', taak.id ? { soort, id: taak.id } : { soort, taak });
  nieuweRun(run, taak.id ? null : { id: run.id, taak });
}
export async function zetTerug(plek, map) { nieuweRun((await api('api/sync/prullenbak/terugzetten', { plek, map })).run); }
