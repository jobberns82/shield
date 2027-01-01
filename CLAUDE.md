# Shield: werkafspraken

- Eigenaar: Job. Altijd Nederlands. Job werkt zelf niet in deze repository.
- Webinterface voor rclone in één container. Node zonder pakketten: `app/server.js` (inloggen, API), `app/sync.js` (taken en alle veiligheid), `app/push.js`, `app/passkey.js`, `app/qr.js`.
- Frontend in `app/public/` in de opbouw van Files (sinds 3.0.0, eigen kleur rclone-blauw #3f79ad, niet die van glassOS), ES-modules zonder pakketten: `core.js` komt uit Gate, kleuren in `theme.css`, `staat.js` (gegevens en peilen), `run.js` (lopende taak), daarna één bestand per pagina. Geen inline stijl of script (beveiligingsbeleid).
- Alle veiligheid zit in `sync.js`, nooit alleen in de pagina: geplande sync alleen met prullenbak en eerdere Dry run, lege bron geweigerd, alleen-lezen nooit een doel.
- Teksten algemeen en zakelijk houden, uitleg achter een infoknop. Vaste termen: Kopiëren, Sync, Dry run, Check, Remotes, Prullenbak.
- Nooit wachtwoorden, tokens, eigen domeinen of eigen paden in de repository.
- Na een wijziging: versie in `VERSION` en `app/server.js`, sectie bovenaan CHANGELOG.md, tests (`test/api-test.js`, `test/herstart-test.js`), commit en push, daarna de run controleren.
