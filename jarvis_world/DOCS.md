# JARVIS World Command Center

God's Eye View (MIT, Bilawal Sidhu), låst til version `ffd7681`, med et dansk Jarvis-lag udenom. Originalens kode er uændret.

## Sådan hænger det sammen
- **God's Eye View** kører lokalt i containeren og kan ikke nås udefra.
- **Porten** (`app/gev.py`) viser den i Home Assistant. Ingen porte åbnes på netværket.
- **Broen** (`static/bridge.js`) oversætter godkendte danske kommandoer til originalens egne funktioner.
- **Kommandofordeleren** (`app/commands.py`) har en fast liste. Den kan ikke styre låse, alarm, lys eller andre enheder.

## Datakilder, der er tilføjet eller erstattet
- Skibe: Open Waters AIS for Østersøen. AISStream, som originalen bruger, lukker 31. december 2026.
- Nyheder: DR, Al Jazeera, Version2, Standby, BBC (dart og Formel 1, på engelsk) og politiets korte meddelelser fra Bornholm. Vejr og havtemperatur: Open-Meteo. ISS-passager: CelesTrak.

- De seneste 30 dage: Wikipedias dagsoversigt, hvor hvert punkt henviser til et medie. Claude vælger og oversætter højst én gang i døgnet. Kilde og dato kommer altid fra originalen.
- Jorden om natten: NASA Black Marble 2016 (satellitkort, ikke live).

## Til den, der retter i koden
Version 3.4.0 er rettet direkte i `static/bridge.js` og `static/shim.js`. Hent altid den nyeste kode herfra, før du bygger en ny version, ellers forsvinder ændringerne.

## Nøgler (valgfri)
- `opensky_client_id` og `opensky_client_secret`: gratis konto, som giver hyppigere flydata for hele verden.
- `firms_map_key`: gratis, viser brande.
- `cesium_ion_token` eller `google_maps_api_key`: fotorealistisk 3D. Google kræver betalingskort. Disse to nøgler skal af tekniske grunde sendes til browseren, så begræns dem hos udbyderen.

## Jarvis
Scriptet `script.jarvis_verden` sender hændelsen `jarvis_world_command` og venter på `jarvis_world_result`. MQTT: `jarvis_world/command` med `{"action":"iss"}`.

## Fjern det igen
1. Afinstaller appen under Indstillinger, Apps.
2. Slet scriptet `jarvis_verden`.
Intet andet i Home Assistant er ændret. Backuppen "Før JARVIS World Command Center 3.0" fra 21. december 2026 kan gendannes under Indstillinger, System, Backup.

## Tal uden at trykke
Kræver appen openWakeWord. Åbn JARVIS øverst på siden, og slå **Lyt efter "Hey Jarvis"** til. Valget huskes i den enkelte browser. Mikrofonen er åben, så længe siden er åben. Lyden går kun til openWakeWord på din egen Home Assistant, indtil ordet høres. Derefter sendes kommandoen til den valgte talegenkendelse. Efter hvert svar lytter siden 7 sekunder, så du kan tale videre uden at sige navnet. Sig "nej tak" for at slutte. Kræver https.
