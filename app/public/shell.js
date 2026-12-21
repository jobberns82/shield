/* Shield: gedeelde indeling (achtergrond en zijbalk) voor alle pagina's. */
(function () {
  const wrap = document.querySelector('.wrap');
  if (!wrap) return;
  const IC = {
    overzicht: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    taken: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/>',
    logboek: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    remotes: '<path d="M17.500 19a4.500 4.500 0 1 0-1.400-8.800A6 6 0 0 0 4.500 12.500 3.500 3.500 0 0 0 6 19z"/>',
    verkenner: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    instellingen: '<circle cx="12" cy="12" r="3"/><path d="M19.400 15a1.700 1.700 0 0 0 .3 1.800l.1.1a2 2 0 1 1-2.800 2.800l-.1-.1a1.700 1.700 0 0 0-1.800-.3 1.700 1.700 0 0 0-1 1.500V21a2 2 0 1 1-4 0v-.1a1.700 1.700 0 0 0-1.100-1.500 1.700 1.700 0 0 0-1.800.3l-.1.1a2 2 0 1 1-2.800-2.800l.1-.1a1.700 1.700 0 0 0 .3-1.800 1.700 1.700 0 0 0-1.500-1H3a2 2 0 1 1 0-4h.1a1.700 1.700 0 0 0 1.500-1.100 1.700 1.700 0 0 0-.3-1.800l-.1-.1a2 2 0 1 1 2.800-2.800l.1.1a1.700 1.700 0 0 0 1.800.3H9a1.700 1.700 0 0 0 1-1.500V3a2 2 0 1 1 4 0v.1a1.700 1.700 0 0 0 1 1.500 1.700 1.700 0 0 0 1.800-.3l.1-.1a2 2 0 1 1 2.800 2.800l-.1.1a1.700 1.700 0 0 0-.3 1.800V9a1.700 1.700 0 0 0 1.500 1H21a2 2 0 1 1 0 4h-.1a1.700 1.700 0 0 0-1.500 1z"/>',
  };
  const NAV = [
    ['overzicht', 'Overzicht', './#overzicht'], ['taken', 'Taken', './#taken'], ['logboek', 'Logboek', './#logboek'],
    ['remotes', 'Remotes', 'remotes.html'], ['verkenner', 'Verkenner', 'verkenner.html'], ['instellingen', 'Instellingen', './#instellingen'],
  ];
  const pagina = location.pathname.endsWith('remotes.html') ? 'remotes' : location.pathname.endsWith('verkenner.html') ? 'verkenner' : 'index';
  const links = NAV.map(([id, naam, href]) => `<a href="${href}" data-nav="${id}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${IC[id]}</svg><span>${naam}</span></a>`).join('');
  const bg = document.createElement('div'); bg.className = 'backdrop'; document.body.prepend(bg);
  const shell = document.createElement('div'); shell.className = 'shell';
  shell.innerHTML = `<aside class="side"><a class="merk" href="./#overzicht"><img src="logo.svg" alt=""><span>Shield</span></a><nav>${links}</nav>
    <div class="voet2"><div class="rij"><span>Versie <b id="appNu">-</b></span><button class="uitlog" id="uitlogBtn" type="button">Uitloggen</button></div>
    <div class="thema" id="thema" aria-label="Weergave"><button data-t="auto" title="Volgt de systeeminstelling">Auto</button><button data-t="light" title="Dagmodus">☀︎</button><button data-t="dark" title="Nachtmodus">☾</button></div></div></aside><main></main>`;
  wrap.replaceWith(shell);
  shell.querySelector('main').appendChild(wrap);
  document.querySelectorAll('.voet').forEach(e => e.remove());
  const aan = () => {
    const h = (location.hash || '#overzicht').slice(1);
    const id = pagina === 'index' ? (['overzicht', 'taken', 'logboek', 'instellingen'].includes(h) ? h : 'overzicht') : pagina;
    shell.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('aan', a.dataset.nav === id));
  };
  window.addEventListener('hashchange', aan); aan();
  shell.querySelector('#uitlogBtn').addEventListener('click', async () => {
    try { await fetch('api/uitloggen', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SH': '1' }, body: '{}' }); } catch (e) { /* herladen toont de inlogpagina */ }
    location.reload();
  });
  fetch('api/versie', { credentials: 'same-origin' }).then(r => r.json()).then(d => { if (d && d.app) shell.querySelector('#appNu').textContent = d.app; }).catch(() => {});
})();
