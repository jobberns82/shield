## 1.0.0 (2026-12-21)

- Shield is de opvolger van rclone web: nieuwe naam, nieuw logo en een volledig nieuw uiterlijk in de stijl van glassOS (glas, licht en donker, zijbalk).
- Indeling: Overzicht, Taken, Logboek, Remotes, Verkenner en Instellingen, elk met een infoknop voor algemene uitleg.
- Lokale schijven toevoegen kan met één regel in de compose onder `/mnt/<naam>`.
- Nieuwe omgevingsvariabelen `SHIELD_USER` en `SHIELD_PASS`; gegevens staan in `/config` (rclone.conf) en `/data` (taken, logboek, instellingen).
- De prullenbak heet nu `_shield-prullenbak`.
- Overgenomen uit rclone web 2.6.0: veiligheidsregels, planning, meldingen, reservekopie en het vinkje Eigenaar en rechten meenemen.
