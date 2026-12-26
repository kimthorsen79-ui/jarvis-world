/** Finder følelsen i det, der bliver sagt. Rene regler på denne skærm: ingen AI, og intet sendes videre.
    Hvert mønster giver point. Højeste sum vinder, og ved lighed vinder den øverste. tests/tone.mjs prøver det mod rigtige sætninger. */
const w = (s: string) => new RegExp(`(?<![\\p{L}\\d])(?:${s})(?![\\p{L}\\d])`, 'giu');
type Rule = [string, number, RegExp];
/** Det, han selv siger. */
const REPLY: Rule[] = [
  ['rasende', 4, w('indbrud\\p{L}*|overfald\\p{L}*|indtrængende|sirenen (?:kører|er i gang)|nogen (?:er brudt|bryder) ind')],
  ['trist', 3, w('ked af det|gør mig ondt|kondoler\\p{L}*|medfølelse|omkom\\p{L}*|dræbt|døde|dødsfald|afgået ved døden|mistede livet|begravelse\\p{L}*|begravet|tragisk\\p{L}*|sørgelig\\p{L}*|savner|det er hårdt|det lyder hårdt|hård tid|svær tid')],
  ['græder', 4, w('hjerteskærende|får mig til at græde|jeg græder|tårer i øjnene|knuser mit hjerte')],
  ['sur', 3, w('står åben|står stadig åben|er ulåst|ikke låst|pas på|advarsel|røgalarm\\p{L}*|vand på gulvet|lækage|uacceptabelt|det går ikke')],
  ['sur', 3, /åbent lige nu:[^.]*dør/giu],
  ['skeptisk', 2, w('åbent lige nu|er du sikker|tvivler|tvivlsom\\p{L}*|næppe|usandsynlig\\p{L}*|lyder for godt til at være sandt|en myte|passer ikke|det er ikke rigtigt|ikke korrekt|overlapper|står allerede|ingen beviser|vær skeptisk|usikker på')],
  ['undrende', 2, w('forst(?:od|år) (?:det |dig )?ikke|hørte jeg ikke|ved (?:jeg|det) ikke|det ved jeg ikke|kan (?:jeg )?ikke finde|kan jeg ikke|svarer ikke|desværre|beklager|lykkedes ikke|kunne ikke|ikke valgt|ikke forbundet|hvad mener du|kan du uddybe|hvilken af dem|hvad skal|hvornår skal jeg|hvilket tidspunkt|mærkeligt|pudsigt|interessant spørgsmål|godt spørgsmål')],
  ['griner', 4, w('ha ?ha(?: ?ha)*|hæ ?hæ|hi ?hi|den er god|jeg griner|vittighed\\p{L}*')],
  ['griner', 2, w('sjov(?:t|e)?|morsom(?:t|me)?|skør(?:t)?|fjollet|grinagtig\\p{L}*')],
  ['overrasket', 3, w('wow|hold da op|du godeste|nej, hvor|utrolig(?:t|e)?|ny rekord|verdensrekord|overraskende|uventet|det havde jeg ikke set komme|vidste du')],
  ['træt', 3, w('god ?nat|sov godt|sent på natten|på tide at sove|gå i seng|dæmper lyset|nattero')],
  ['stolt', 3, w('tordengud(?:en)?|son of thor|thors søn|asgard|mjølner|alt er i orden|alle hovedsystemer svarer|huset er sikret|alt er låst|alle døre er låst|det er ordnet|det klarede jeg|mit værk')],
  ['stolt', 2, w('det er gjort|er sat i gang|står nu (?:i|på)|er på plads|er klar')],
  ['glad', 3, w('tillykke|godt gået|flot(?: klaret)?|velkommen|god ?morgen|fantastisk|skønt|dejlig(?:t|e)?|herligt|sikke en|fedt|perfekt|bravo|hurra|glædelig jul|godt nytår|god fornøjelse|god tur|god weekend|det glæder mig|hyggelig(?:t)?|selv tak|sejt')],
  ['glad', 1, w('gerne|super|med glæde|solskin|solrigt|høj sol')],
];
/** Det, man siger til ham. */
const HEARD: Rule[] = [
  ['trist', 6, w('jeg er (?:så |meget |lidt |virkelig )?(?:ked af det|trist|ulykkelig|alene)|jeg har mistet|er død|er gået bort|jeg savner|skal til begravelse|har det (?:dårligt|skidt|svært)')],
  ['stolt', 4, w('hvem er du|hvad kan du|du er (?:sej|god|dygtig|fantastisk|den bedste)|godt klaret|flot arbejde')],
  ['sur', 3, w('du er (?:dum|en idiot|ubrugelig|grim|dårlig)|hold kæft')],
  ['skeptisk', 3, w('er du sikker|passer det(?:, at)?|er det sandt|er det rigtigt, at|jorden er flad|lyver du')],
  ['træt', 4, w('god ?nat|jeg går i seng|vi går i seng|er du træt')],
  ['glad', 3, w('tak(?: for hjælpen| skal du have)?|god ?morgen|jeg er glad|jeg vandt|vi vandt|jeg elsker dig')],
  ['overrasket', 3, w('gæt hvad|ved du hvad|du tror (?:det )?ikke på')],
  ['græder', 5, w('en (?:meget |rigtig )?trist historie|få dig til at græde')],
];
const GOOD = new Set(['glad', 'stolt', 'griner', 'overrasket']), JOKE = w('joke|vittighed|noget sjovt|få mig til at grine|en god en');
export function tone(heard: string, reply: string, after = false): string {
  const sum = new Map<string, number>(), h = heard.slice(0, 400), r = reply.slice(0, 1200);
  // "ikke fantastisk" og "hverken sjovt" tæller ikke som gode nyheder
  const add = (rules: Rule[], t: string) => { for (const [f, p, rx] of rules) for (const m of t.matchAll(rx)) { if (GOOD.has(f) && /(?<!\p{L})(?:ikke|hverken|aldrig|næppe)\s+(?:\p{L}+\s+)?$/iu.test(t.slice(Math.max(0, m.index - 24), m.index))) continue; sum.set(f, (sum.get(f) ?? 0) + p); } };
  add(HEARD, h); add(REPLY, r);
  // En joke fortælles med et smil, og grinet kommer bagefter. Sorg går altid forud for sjov.
  const sad = (sum.get('trist') ?? 0) >= 3; if (sad) for (const f of ['glad', 'griner', 'stolt', 'overrasket', 'undrende', 'skeptisk']) sum.delete(f);
  if (!sad && [...h.matchAll(JOKE)].length && r) return after ? 'griner' : 'glad';
  let best = '', top = 1; for (const f of ['rasende', 'græder', 'trist', 'sur', 'griner', 'overrasket', 'træt', 'stolt', 'glad', 'skeptisk', 'undrende']) { const v = sum.get(f) ?? 0; if (v > top) { top = v; best = f; } } return best;
}
/** Alarmer: indbrud og overfald gør ham rasende, alt andet gør ham vred. */
export const alarm = (texts: string[]) => texts.some((t) => /indbrud|overfald|sabotage|sirene|sos/i.test(t)) ? 'rasende' : 'sur';
