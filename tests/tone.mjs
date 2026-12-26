/** Følelser mod rigtige sætninger. Kør: node tests/tone.mjs (kræver npm ci i core/) */
import { createRequire } from 'node:module'; import { pathToFileURL, fileURLToPath } from 'node:url'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const at = fileURLToPath(new URL('../core/', import.meta.url)), { rolldown } = await import(pathToFileURL(createRequire(at + 'package.json').resolve('rolldown')).href), out = join(tmpdir(), 'tone-test.mjs');
await (await rolldown({ input: at + 'src/tone.ts' })).write({ file: out, format: 'esm' }); const { tone, alarm } = await import(pathToFileURL(out).href);
const T = [ // [hørt, svar, forventet, bagefter?]
  ['status på huset', 'Åbent lige nu: Køkken topvindue. 3 rum varmer op. Ét batteri er under 20 procent.', 'skeptisk'], ['status på huset', 'Åbent lige nu: Kælderdør. 2 rum varmer op.', 'sur'], ['', 'Huset melder intet særligt.', ''],
  ['', 'Hoveddøren er ikke låst.', 'sur'], ['', 'Røgalarm aktiv: Kælder!', 'sur'], ['', 'Der er registreret indbrud i kælderen.', 'rasende'],
  ['fortæl en joke', 'Hvorfor tog Thor aldrig elevatoren? Han var bange for spændingen.', 'glad'], ['fortæl en joke', 'Hvorfor tog Thor aldrig elevatoren? Han var bange for spændingen.', 'griner', true], ['', 'Ha ha, den er god, Kim.', 'griner'],
  ['jeg er ked af det i dag', 'Det gør mig ondt, Kim. Vil du have lidt rolig musik?', 'trist'], ['min hund er død', 'Det er jeg virkelig ked af. Han betød meget.', 'trist'], ['dagens overskrifter', 'To mennesker er omkommet i en trafikulykke på Sjælland.', 'trist'],
  ['fortæl en trist historie', 'Der var engang en ulv, der ventede hver nat ved havet.', 'græder'], ['', 'Det er en hjerteskærende fortælling.', 'græder'],
  ['godnat jarvis', 'Godnat, Kim. Jeg holder øje med huset.', 'træt'], ['godmorgen', 'Godmorgen, Kim. Det bliver en dejlig dag.', 'glad'], ['', 'Glædelig jul, Kim. Jeg holder opsyn, så du kan holde fri.', 'glad'], ['tak for hjælpen', 'Selv tak.', 'glad'],
  ['hvem er du', 'Jeg er Son of Thor, tordenguden i dit hus.', 'stolt'], ['', 'Alle hovedsystemer svarer.', 'stolt'], ['', 'Hyggelig aften er sat i gang.', 'glad'], ['', 'Mælk står nu på Indkøb.', 'stolt'], ['', 'Det er gjort.', 'stolt'],
  ['er det sandt at jorden er flad', 'Nej, det er en myte. Jorden er rund.', 'skeptisk'], ['', 'Bemærk, at Tandlæge og Fodbold overlapper.', 'skeptisk'], ['', 'Det lyder for godt til at være sandt.', 'skeptisk'],
  ['', 'Wow, det er ny rekord for strømprisen.', 'overrasket'], ['', 'Vidste du, at en blæksprutte har tre hjerter?', 'overrasket'],
  ['', 'Det hørte jeg ikke tydeligt.', 'undrende'], ['', 'Desværre kan jeg ikke finde den aftale.', 'undrende'], ['', 'Home Assistant er ikke forbundet.', 'undrende'], ['', 'Den påmindelse kan jeg ikke finde.', 'undrende'], ['', 'Claude svarer ikke lige nu.', 'undrende'],
  ['hvordan er vejret', 'I Rønne er det 6 grader og overskyet, med 8 meter i sekundet.', ''], ['', 'I morgen: Tandlæge klokken 10.00.', ''], ['', 'Der står ikke noget i kalenderen i morgen.', ''], ['tænd lyset i stuen', 'Lyset i stuen er tændt.', ''], ['', 'Det var ikke fantastisk.', ''], ['', 'Strømmen koster 1,42 kroner lige nu.', ''], ['', 'Jeg bruger Claude.', ''],
  ['', 'Festen var sjov, men tre mennesker blev dræbt på vej hjem.', 'trist'], ['du er dygtig', 'Det kan jeg godt lide at høre.', 'stolt'],
];
let bad = 0; for (const [h, r, want, after] of T) { const got = tone(h, r, after); if (got !== want) { bad++; console.log(`FEJL: "${h}" / "${r}" gav "${got}", forventede "${want}"`); } }
if (alarm(['Indbrud i kælder']) !== 'rasende' || alarm(['Røg i køkken']) !== 'sur') { bad++; console.log('FEJL: alarm'); } console.log(`${T.length + 2 - bad} af ${T.length + 2} rigtige`); process.exit(bad ? 1 : 0);
