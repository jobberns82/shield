## 3.0.1 (2027-01-01)

- Neutrale achtergrond in het donkere thema

## 3.0.0 (2027-01-01)

- Nieuw ontwerp in de opbouw van Files: effen zijbalk, de pagina in één vlak en lijsten zonder kader.
- Eigen kleur: het blauw van rclone, ook in het logo en de icoontjes.
- Elke pagina is één kolom; onderdelen zijn gescheiden door een dunne lijn.
- Overzicht: een smalle strook met laatste run, volgende run en taken, daaronder de opslag in één vak met lage rijen.
- Versie en Uitloggen staan onderaan de zijbalk.

## 2.0.2 (2026-12-30)

- De zijbalk is iets breder (220 in plaats van 196 pixels), gelijk aan glassOS, Gate en Files.

## 2.0.1 (2026-12-29)

Controleronde.

- Herstel: bij Instellingen onder Over meldde Shield "beschikbaar" zodra de rclone-versie anders was dan de laatste release, ook als je een nieuwere versie draait. Nu wordt het versienummer echt vergeleken.
- Opgeruimd: de bevestigingstimer van een sync wordt netjes gestopt, een ongebruikte parameter en een oude, ongebruikte route (`/api/versie`) zijn weg.

## 2.0.0 (2026-12-28)

- Nieuwe indeling, gelijk aan glassOS: menu links, dezelfde maten, marges en vlakken. Op een telefoon zit het menu achter een knop
- Eén app in plaats van losse pagina's: Overzicht, Taken, Locaties, Verkenner, Prullenbak, Logboek en Instellingen. De lopende taak staat boven elke pagina
- Een taak maken of bewerken heeft een eigen pagina. De planning staat daar direct zichtbaar
- Verwijderlimiet kan uit. Een geplande sync gaat dan altijd door, ook bij veel verwijderingen. De prullenbak en een eerdere Dry run blijven verplicht, en een lege bron wordt nog steeds geweigerd
- Wachtwoord wijzigen bij Instellingen. Andere apparaten worden daarbij uitgelogd
- Prullenbak heeft een eigen pagina: bewaartermijn, terugzetten en opruimen
- Verkenner kan verborgen bestanden tonen, handig om een back-up te controleren
- Herstel: een taak die liep tijdens een herstart, verdwijnt niet meer stil. Hij staat in het logboek en geeft bij een geplande taak een melding
- Logboek bewaart 200 regels in plaats van 50
- Teksten algemener gemaakt, het voorbeeld voor de compose ook. Een bestaande installatie hoeft niets te wijzigen
- Strenger beveiligingsbeleid in de browser: alleen de eigen scripts en stijlen

## 1.4.0 (2026-12-25)

- Inloggen met een passkey (Face ID, Touch ID of toegangscode), zonder wachtwoord en code. Toevoegen bij Instellingen › Account › Passkeys, met je wachtwoord
- De knop op het inlogscherm verschijnt alleen als er voor dat adres een passkey is. Passkeys werken via een https-adres met een domeinnaam, niet via een IP-adres
- Staat in `passkeys.json` in de datamap; alleen de openbare sleutel wordt bewaard. Je wachtwoord (en 2FA) blijven gewoon werken

## 1.3.0 (2026-12-24)

- Tweestapsverificatie met een code uit een authenticator-app (bijvoorbeeld Wachtwoorden op de iPhone). Aanzetten bij Instellingen › Account: scan de QR-code, vul de code in en bewaar de 8 herstelcodes
- Bij het inloggen vraagt Shield na het wachtwoord om de code. Een herstelcode werkt ook, één keer per code. Met "Onthoud dit apparaat 30 dagen" vraagt Shield op dat apparaat niet steeds opnieuw
- Uitzetten kan alleen met wachtwoord én een code of herstelcode. Een foute code telt mee voor het limiet op mislukte pogingen
- Staat in `tfa.json` in de datamap. Is dat bestand onleesbaar, dan start Shield niet in plaats van de tweede stap stilletjes over te slaan. Geen telefoon en geen herstelcodes: verwijder `tfa.json` en herstart

## 1.2.0 (2026-12-23)

- Symlinks gaan voortaan mee in elke back-up en worden ook weer teruggezet, lokaal en via cloudopslag. Voorheen werden ze stil overgeslagen, waardoor bijvoorbeeld certificaten na het terugzetten ontbraken. Kan de doelschijf geen symlinks bewaren (exFAT of FAT), dan staat dat bij het resultaat.
- Herstel: wie meteen na Start op Stop drukte, zag "gestopt" terwijl de taak toch doorliep.
- Herstel: een beschadigd accountbestand maakte het mogelijk om een nieuw account aan te maken. Dat wordt nu geweigerd, met een duidelijke melding.
- Herstel: een geslaagde Dry run kon in een zeldzaam geval aan de verkeerde taak worden gekoppeld.
- Elke nieuwe versie wordt nu getest met de echte rclone in het image, heen en terug.

## 1.1.5 (2026-12-22)

- De favicon (tabblad in de browser) heeft geen achtergrond meer en toont het schild groter. Het schild op het iPhone-icoon is groter. Dat icoon en de app-iconen houden hun lichte achtergrond.

## 1.1.4 (2026-12-22)

- Bij Instellingen onder Over staat nu "rclone" met de versie in plaats van "Engine".

## 1.1.3 (2026-12-21)

- Herstel: de Auto/zon/maan-schakelaar en het versienummer staan weer rechtsonder op elke pagina (ze werden per ongeluk weggehaald).

## 1.1.2 (2026-12-21)

- Het plusje voor een nieuwe taak staat weer rechtsboven in het blok Taken, net als bij Remotes. Het logo staat nu op één lijn met de inhoud.

## 1.1.1 (2026-12-21)

- Alle tekst iets groter en beter leesbaar: basis 15px, knoppen en regels 14px, kleine labels 12 tot 13px.

## 1.1.0 (2026-12-21)

- Nieuwe indeling zoals Gate en Dock: geen zijbalk of balk, maar een kop met logo en een menu met tabbladen (Overzicht, Taken, Logboek, Remotes, Verkenner) boven de kolommen. Instellingen staan als tandwiel rechtsboven, de Auto/zon/maan-schakelaar en de versie rechtsonder. Op de telefoon zit alles achter een menuknop. Uitloggen staat nu in Instellingen.

## 1.0.3 (2026-12-21)

- Prullenbak, Eigenaar en rechten, Controleren, Melding en Inplannen staan standaard verborgen achter de knop Meer opties.
- Inplannen: de dagen zijn nu vinkjes, zodat duidelijk is welke dag aan staat.
- De knop Nieuwe taak staat nu bovenaan de pagina Taken, niet meer in de lijst met taken.

## 1.0.2 (2026-12-21)

- Favicon, beginschermicoon en app-iconen hebben een heel lichtpaarse achtergrond.

## 1.0.1 (2026-12-21)

- Nieuw logo: schild met het rclone-logo in wit. Ook de app-iconen zijn bijgewerkt.

## 1.0.0 (2026-12-21)

- Shield is de opvolger van rclone web: nieuwe naam, nieuw logo en een volledig nieuw uiterlijk in de stijl van glassOS (glas, licht en donker, zijbalk).
- Indeling: Overzicht, Taken, Logboek, Remotes, Verkenner en Instellingen, elk met een infoknop voor algemene uitleg.
- Lokale schijven toevoegen kan met één regel in de compose onder `/mnt/<naam>`.
- Inloggen via een account dat je bij de eerste keer openen in de app aanmaakt (geen gebruikersnaam en wachtwoord meer in de compose). Het wachtwoord wordt versleuteld bewaard. Gegevens staan in `/config` (rclone.conf) en `/data` (taken, logboek, account).
- Overgenomen uit rclone web 2.6.0: veiligheidsregels, planning, meldingen, reservekopie en het vinkje Eigenaar en rechten meenemen.
