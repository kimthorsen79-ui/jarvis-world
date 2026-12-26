# J.A.R.V.I.S. 5.0 – ASGARD 2050, Son of Thor

Forsiden (`/jarvis/core`) er en levende 3D-karakter. Serveren, stemmen, sikkerheden og God's Eye er de samme som i 4.0.

## Teknik og valg
- **Three.js på WebGL2**, ikke WebGPU. WebGPU kræver https, mens den lokale adresse er http, og iPad og TV skal bruge samme motor. Partikelskift beregnes i vertex-shaderen, så compute-shaders er ikke nødvendige.
- **NVIDIA Audio2Face** er ikke brugt: det kræver en ekstra server på pc'en. Læberne følger i stedet formanterne i den lyd, der afspilles (`audio.ts`).
- **Filer:** `avatar.ts` ansigt og mimik, `shapes.ts` partikelformer, `scene.ts` motor og grafikprofiler, `director.ts` hvad der vises hvornår, `sfx.ts` lydeffekter. `core/avatar/` viser, hvordan ansigtet er lavet.

## Tilstande
Standby, lytter, tænker, henter, udfører, taler, alarm og offline kommer fra serveren, mikrofonen og lydkortet. Guldpuls vises kun, når serveren melder, at noget er udført.

## Det kan siges til skærmen
"vis mig verden", "flyv til Dubai", "vis sikkerheden", "vis huset", "systemstatus", "godmorgen", "nattilstand", "nattilstand fra", "pauseskærm", "kun stemme", "vis ansigtet", "sluk lynet", "sluk lydeffekter", "rolige animationer", "grafik ultra" (auto, eco, balanced, high, ultra, cinematic).
Navnene virker også: Mjølner, Yggdrasil, Valhalla, Asgard, Odin, Heimdall og Hugin.

## Nye visninger
- **Sikkerhed (Mjølner):** alarm, røg, døre, vinduer og egne kameraers seneste billede. Kun læsning.
- **Huset (Asgard):** skematisk snit efter etager og rum i Home Assistant.
- **System (Yggdrasil):** kun forbindelser, der er bekræftet. Browseren kan ikke måle pc'ens CPU, GPU og RAM i brug.

## Retur til THOR COMMAND CENTER
Knappen ligger i `core/public/retur.js` og vises kun, når JARVIS er åbnet i Home Assistant. Den skjules i God's Eye, i pauseskærmen, på `?skaerm=tv` og hvor der ikke er plads.

## Kernen
- **Kilde:** `core/` (React, TypeScript, Three.js). Byg med `npm ci && npm run build`; resultatet lægges i `jarvis_world/static/core`.
- **Server:** `app/core.py` (samtale, AI-valg, godkendelser, skærme) og `app/data.py` (kalender, vejr, energi, opgaver, mail, rejse).
- **Test:** `tests/run.sh` starter en efterligning af Home Assistant. Derefter `pytest tests/test_core.py`.

## Det kan kernen ikke
Den har ingen funktion til låse, alarm, SOS, køb eller afsendelse af mail. Musik kan kun styres på højttalerne i `speakers`, og aldrig i rum fra `blocked_speaker_words`. Jarvis' samtale-AI kan styre det, der er åbnet for Assist i Home Assistant.

## Indstillinger
- `calendars`, `work_calendars`, `todo_lists`, `kpi_entities`: det, der må vises. Arbejde og privat holdes adskilt.
- `scenes`: scener og scripts, der må startes. Hver godkendes på skærmen første gang.
- `conversation_agent_2`: AI nummer to. I automatisk valg er den reserve og får kun almene spørgsmål uden personlige ord. `ai_daily_limit`: loft pr. døgn for kernens AI-spørgsmål (0 = intet loft).
- `water_entity`, `heat_entity`: målere, når de findes.
- **Mail:** tilføj integrationen IMAP i Home Assistant. De seneste ca. 25 mails hentes og holdes kun i hukommelsen; på disken gemmes alene nummeret på den nyeste. Mails vises kun på skærme af typen pc og mobil. Mailtekst sendes til AI-opgaven ved resumé, spørgsmål, udkast og morgenbriefing. JARVIS kan ikke sende, flytte eller slette mails (`app/mail.py`).
- **Skærme:** tilføj `?skaerm=tv` til adressen for en ren visningsskærm uden mikrofon og lyd.

# World Command Center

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
Version 3.4.0 og 5.4.0 er rettet direkte i `static/bridge.js` og `static/shim.js`. Hent altid den nyeste kode herfra, før du bygger en ny version, ellers forsvinder ændringerne.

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

## Taletempo (5.9.2)

JARVIS taler 20 procent hurtigere end stemmens eget tempo. Sig "tal hurtigere", "tal langsommere" eller "tal normalt" for at ændre det. Skærmen husker valget. Det gælder tale på skærmen, ikke på højttalere.

## Velkomst og blik (5.9.1)

JARVIS hilser forskelligt efter tidspunkt, dag og hvor længe det er siden sidst. Skærmen husker de seneste hilsner, så han ikke gentager sig. En aktiv alarm bliver altid nævnt først. Han ser på dig, uanset hvor på skærmen han står, og kigger kun kort væk.

## Hammeren (5.9.0)

Hammeren på startskærmen og under Sikkerhed er massivt stål med bronze, læder og runerne ᚦᚢᚱ ᚢᛁᚴᛁ ("Thor vie"). Lynet slår ned i den hvert 5.-10. sekund. Når JARVIS vågner, følger torden med. "Sluk lynet" eller "rolige animationer" fjerner nedslagene, og "sluk lydeffekter" fjerner tordenen.

## Styr kloden med hænderne (5.8.0)
Tryk på **HÅND** ved kloden, og giv adgang til kameraet. Kameraet kræver https, fx Nabu Casa. Alle 21 punkter på hver hånd læses, og hånden tegnes på skærmen med navnet på det tegn, der ses.

| Håndtegn | Virkning |
|---|---|
| Knib og flyt | Drej kloden. Slip i fart for at kaste den |
| Hurtigt knib, eller pegefinger holdt stille | Klik på det med orange ramme |
| Tommel op eller ned | Zoom ind eller ud, mod det valgte, hvis det er i billedet |
| Knib med begge hænder | Zoom |
| Knytnæve, der vrides eller flyttes op og ned | Roter eller vip |
| Åben hånd holdt stille | Stop |
| V-tegn i et sekund | Hjem |

- **Lær mine hænder:** vis seks tegn, så tilpasses genkendelsen. Kun få tal gemmes, og kun i den browser. **Glem** sletter dem. Følsomheden huskes også pr. browser.
- **Pause:** efter 15 sekunder uden brug virker intet, før en åben hånd løftes.
- Tegnene styrer kun kloden, aldrig noget i huset. Billedet behandles i browseren og sendes ingen steder.
- Kameraet slukkes, når du trykker igen, siger "sluk håndstyring", skifter fane eller går tilbage til kernen. Stemmen kan ikke tænde det, fordi kommandoer når alle åbne skærme.
- Koden er `static/hands.js`; genkendelsen er MediaPipe (Apache-2.0), som hentes under installationen.
## Tal uden at trykke
Kræver appen openWakeWord. Åbn JARVIS øverst på siden, og slå **Lyt efter "Hey Jarvis"** til. Valget huskes i den enkelte browser. Mikrofonen er åben, så længe siden er åben. Lyden går kun til openWakeWord på din egen Home Assistant, indtil ordet høres. Derefter sendes kommandoen til den valgte talegenkendelse. Efter hvert svar lytter siden 7 sekunder, så du kan tale videre uden at sige navnet. Sig "nej tak" for at slutte. Kræver https.

## Øjenfarver (5.1)

JARVIS står ved siden af teksten, og øjnene viser, hvilken opgave han er i gang med:

| Farve | Opgave |
|---|---|
| Isblå | Klar, lytter, system |
| Rav | Huset: lys, varme, rum |
| Grøn | Strøm og energi |
| Rød | Sikkerhed og alarm |
| Pink | Musik |
| Hvid | Kalender, opgaver, mail, executive |
| Turkis | Vejr, nyheder, rejser, God's Eye |
| Lilla | Almindelige spørgsmål til AI |

## Kalender (5.3.0)

- `own_calendar`: din egen kalender. Den vises kun på pc og mobil, og det er her, nye aftaler havner. `shared_calendar`: en fælles kalender, Jarvis også må skrive i. Den kan stå tom.
- Sig fx "Sæt tandlæge på torsdag klokken 14". Jarvis læser aftalen op, advarer om overlap og opretter den først, når du siger ja. Uden klokkeslæt gælder den hele dagen, og uden sluttid varer den en time.
- Han kan ikke flytte eller slette aftaler. Reglerne for dato og tid står i `app/agenda.py` og bruger ingen AI.

## Vagten (5.4.0)

- `mail_watch`: nye mails gennemgås for aftaler og frister med AI-opgaven. Reklamer og nyhedsbreve sorteres fra først. Forslagene ligger øverst i mailvisningen, eller sig "Vis forslag". Hvert forslag skal godkendes, før det kommer i kalenderen.
- `notify_entity`: din mobil, fx `notify.min_iphone`. Den skal høre til Home Assistants mobilapp. Højst 3 beskeder i døgnet, kun kl. 7-22.
- "Dagens overskrifter" og morgenbriefingen giver højst tre vigtige nyheder. "Fortæl mere om den første" læser resuméet fra kilden.
- JARVIS kan ikke sende mails. `ha.py` afviser alle tjenester, der kan, og IMAP må kun læse.
- `/data/watch.json` rummer kun mailnumre, adresser på nyheder og tællere, aldrig mailindhold. Reglerne står i `app/watch.py`.

## Top 10 nyheder og rent billede (5.6.0)

- Sig "top 10 nyheder i verden". Kloden får nummererede mærkater og flyver fra nyhed til nyhed, mens listen står til venstre. Styr den med knapperne eller med "næste nyhed", "forrige nyhed", "tag mig til nummer tre", "fortæl den i fuld længde" og "afslut nyhederne". Taler du til Jarvis imens, holder rejsen pause.
- Nyhederne kommer fra DR og Al Jazeera. Claude vælger, oversætter og finder stedet med ét spørgsmål, højst én gang i timen. Svarer Claude ikke, vises de nyeste overskrifter fra DR, og stedet findes med en fast landeliste (`app/places.py`). "I fuld længde" er mediets eget uddrag på dansk; hele artiklen ligger bag linket.
- Sætningerne i panelet ("hvad kan jeg sige") forstås alle af appen selv. `tests/test_news.py` kontrollerer det.
- Kloden åbner i rent billede (originalens egen "clean view"). "Alle lag" viser originalens fulde betjening, og "Rent billede" går tilbage. Valget huskes i browseren.

## Påmindelser, rettelser og stilhed (5.7.0)

- `reminders`: slår JARVIS' egne påmindelser til. Er som standard slået fra. De ligger i `/data/reminders.db` (`app/reminders.py`).
- Sig fx "Mind mig om at ringe fredag klokken 10", "Nej, torsdag i stedet", "Udsæt 10 minutter", "Hvilke påmindelser har jeg", "Sæt påmindelsen om parkeringsskiven på pause" eller "Slet påmindelsen om ...". Flere klokkeslæt i én sætning bliver én gruppe. "Alle hverdage" er mandag til fredag, også på helligdage. "Om 20 minutter", "i aften" og "hver mandag og onsdag" virker også. Kan en gentagelse ikke holdes præcist, siger JARVIS det i stedet for at gætte.
- En påmindelse sendes højst én gang. Er det uklart, om den kom frem, sendes den ikke igen, men nævnes, når du spørger til dine påmindelser. Kommer den mere end en time for sent, udløber den.
- Ved sommertid: 02.30 den nat, uret stilles frem, bliver til 03.30. Den nat, uret stilles tilbage, bruges det første 02.30.
- "Vær stille" bruger kun skærm og telefon. "Forstyr mig ikke den næste time" viser kun på skærmen og holder også mobilbeskeder om mails og nyheder tilbage. "Du må gerne tale igen" slår begge fra. Valget overlever en genstart.
- `private_users`: Home Assistant-bruger-id'er, der må se privat indhold. De regnes som samme person. Er listen tom, gælder reglen om pc og mobil alene. Telefonen får kun påmindelser, når listen er udfyldt.
- Før en aftale er godkendt, kan den rettes med "Nej, torsdag i stedet". Forsvinder svaret fra kalenderen, kontrollerer JARVIS den og prøver ikke igen.
- `app/speech.py` skriver tal, beløb, enheder, datoer og klokkeslæt ud, før de læses op. Svar, som Claude streamer gennem Home Assistant, går uden om den.
- **Test:** `PYTHONPATH=jarvis_world pytest tests/test_thor41.py`. `tests/echo/` afprøver stemmevejen i en rigtig Home Assistant Core med en simuleret Claude.

## Levende Thor (5.10.0)

- **Udtryk:** glad, griner, sur, rasende, undrende, overrasket, trist, græder, træt, skeptisk og stolt. Han vælger selv ud fra det, han siger. Reglerne står i `core/src/mood.ts`, bruger ingen AI og sender intet videre.
- **Prøv dem:** Sig eller skriv fx "bliv sur", "grin", "græd" eller "vær stolt". Udtrykket varer 9 sekunder.
- **Vejr:** Han står i det rigtige vejr fra vejr-entiteten: sol, regn, sne eller storm. Det hentes hvert 10. minut. "Lad det sne" eller "lad solen skinne" viser et andet vejr i et minut, og "vis rigtigt vejr" går tilbage.
- **Læber:** Følger lyden af hans stemme. **Pupiller:** reagerer på lys og følelser.
- **Hugin og Munin** flyver, når der kommer nye forslag fra din mail.
- "Rolige animationer" dæmper bevægelserne. Grafik på ECO slår himlen bag ham fra.

## Følelser, der passer til svaret (5.11.0)

- `core/src/tone.ts` finder følelsen i både spørgsmål og svar med point for hvert mønster. Sorg går forud for sjov, og "ikke fantastisk" tæller ikke som godt nyt. Alle 11 udtryk kan komme af sig selv. Prøv reglerne med `node tests/tone.mjs`.
- Indbrud og overfald gør ham rasende. Andre alarmer gør ham sur.
- `feelings_ai` (slået fra): Claude vælger selv udtrykket til sit svar. Det koster ét ekstra lille kald pr. AI-svar og tæller med i dagens loft. Følelsen må aldrig stå i selve svaret, for Home Assistant læser hele teksten højt.
