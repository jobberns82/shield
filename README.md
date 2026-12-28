# Shield

Webinterface voor back-ups en synchronisatie naar lokale schijven en cloudopslag. Draait in één container, zonder extra services.

- **Image:** `ghcr.io/jobberns82/shield` (`latest`, `<versie>`, `<versie>-<datum>`)
- **Poort:** 5572 in de container

## Functies

- Taken: kopiëren (nooit verwijderen) of sync (doel gelijk aan bron), met Check, Dry run en Start.
- Veiligheid: prullenbak, instelbare verwijderlimiet, bevestiging bij een handmatige sync, geplande sync alleen na een eerdere Dry run en met prullenbak.
- Planning per taak (dagen en tijd), pushmeldingen bij problemen, logboek, back-up van taken en instellingen.
- Prullenbak: verwijderde en overschreven bestanden terugzetten of automatisch opruimen.
- Beveiliging: één account met wachtwoord, tweestapsverificatie en passkeys.
- Symlinks gaan mee, ook via cloudopslag (daar als `.rclonelink`-bestand). Zet ze daarom ook terug met Shield. Schijven met exFAT of FAT kunnen geen symlinks bewaren; daar worden ze overgeslagen.
- Remotes beheren en bladeren in remotes en schijven.

## Installeren

1. Zet `docker-compose.yml` op de server en pas de paden aan.
2. Start de container en open `http://<server>:5573`. Maak meteen het account aan: dat kan alleen de eerste keer, door wie de app als eerste opent.

## Lokale schijven

Elke koppeling onder `/mnt/<naam>` verschijnt vanzelf in Shield. Een schijf toevoegen is één regel in de compose:

```yaml
- /srv/schijf3:/mnt/Schijf3        # lees- en schrijfbaar
- /srv/schijf4:/mnt/Schijf4:ro     # alleen lezen, nooit een doel
```

## Gegevens

- `/config`: `rclone.conf` met de remotes.
- `/data`: taken, logboek en instellingen.

Bewaar van beide mappen een back-up. Wachtwoord vergeten: verwijder `account.json` (en `tfa.json`) uit `/data` en start de container opnieuw; taken en remotes blijven staan.
