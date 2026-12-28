// Getallen, tijden en statussen als tekst.
export function grootte(b) {
  if (b == null || b < 0) return '';
  if (b < 1000) return Math.round(b) + ' B';
  const e = ['kB', 'MB', 'GB', 'TB', 'PB']; let v = b, i = -1;
  do { v /= 1000; i++; } while (v >= 1000 && i < e.length - 1);
  return v.toLocaleString('nl-NL', { maximumFractionDigits: v < 10 ? 1 : 0 }) + ' ' + e[i];
}
export function snelheid(bytesPerSeconde) {
  const b = bytesPerSeconde * 8, [deel, naam] = b >= 1e9 ? [1e9, 'Gbit/s'] : b >= 1e6 ? [1e6, 'Mbit/s'] : [1e3, 'kbit/s'], v = b / deel;
  return v.toLocaleString('nl-NL', { maximumFractionDigits: v < 10 ? 1 : 0 }) + ' ' + naam;
}
export function duur(s) {
  if (s == null || s < 0) return '-';
  s = Math.round(s);
  const u = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return u ? `${u} u ${m} min` : m ? `${m} min ${s % 60} s` : `${s} s`;
}
export const stuks = (n) => (n === 1 ? '1 bestand' : `${(n || 0).toLocaleString('nl-NL')} bestanden`);
export const datumTijd = (t) => { const d = new Date(t); return t && !isNaN(d) ? d.toLocaleString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '') : ''; };
// "vandaag 03:00", "gisteren 03:00", "morgen 03:00" of een korte datum
export function dagTijd(ms) {
  const d = new Date(ms), nu = new Date(), dag = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const tijd = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }), verschil = Math.round((dag(d) - dag(nu)) / 864e5);
  const naam = { 0: 'vandaag', 1: 'morgen', '-1': 'gisteren' }[verschil];
  return `${naam || d.toLocaleDateString('nl-NL', { ...(verschil > 0 ? { weekday: 'short' } : {}), day: 'numeric', month: 'short' })} ${tijd}`;
}
export const hoofdletter = (t) => (t ? t[0].toUpperCase() + t.slice(1) : '');

// status van een run -> [kleur van de stip, woord]
export const STATUS = {
  gelukt: ['ok', 'gelukt'], waarschuwing: ['warn', 'gelukt met een waarschuwing'], fouten: ['bad', 'met fouten'], mislukt: ['bad', 'mislukt'], gestopt: ['warn', 'gestopt'],
  verlopen: ['warn', 'niet bevestigd'], geweigerd: ['bad', 'niet gestart'], onbekend: ['warn', 'uitkomst onbekend'], klopt: ['ok', 'geen verschillen'], verschillen: ['warn', 'verschillen gevonden'], bezig: ['', 'bezig'],
};
export const status = (s) => STATUS[s] || ['', s || ''];

export const DAGEN = [[1, 'ma'], [2, 'di'], [3, 'wo'], [4, 'do'], [5, 'vr'], [6, 'za'], [0, 'zo']];
export function planTekst(p) {
  const gekozen = DAGEN.filter(([d]) => (p.dagen || []).includes(d)).map(([, n]) => n);
  return `${gekozen.length === 7 ? 'dagelijks' : gekozen.join(', ')} ${p.tijd}`;
}
export const methode = (t) => (t.modus === 'sync' ? 'Sync' : 'Kopiëren');
