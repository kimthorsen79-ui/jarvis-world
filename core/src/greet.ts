/** Velkomsten: skifter efter tidspunkt, dag og hvor længe det er siden sidst. Han påstår aldrig noget, han ikke ved. {n} er navnet. */
export type Visit = { user: string; alerts: { text: string }[]; finds: number; last: number; used: string[]; now: Date };
const NIGHT = ['Godaften, {n}. Det er blevet sent.', 'Så sent oppe, {n}. Hvad kan jeg klare for dig?', 'Jeg skal nok tale sagte, {n}.', 'Jeg er vågen, {n}. Det er jeg som regel.', 'Natten er stille, {n}. Sig endelig til.'];
const MORNING = ['Godmorgen, {n}.', 'Godmorgen, {n}. Jeg er klar, når du er.', 'Godmorgen, {n}. Ønsker du dagens overblik?', 'Godmorgen, {n}. Tag dig god tid.', 'Godmorgen, {n}. Kaffen må du desværre selv stå for.'];
const FORENOON = ['God formiddag, {n}.', 'God formiddag, {n}. Hvad skal vi have ordnet?', 'God formiddag, {n}. Jeg står til rådighed.'];
const NOON = ['Goddag, {n}. Det er ved at være frokosttid.', 'Goddag, {n}. Jeg holder stillingen, mens du spiser.', 'Goddag, {n}. Hvad kan jeg tage mig af?'];
const AFTERNOON = ['God eftermiddag, {n}.', 'God eftermiddag, {n}. Hvad kan jeg tage mig af?', 'God eftermiddag, {n}. Er der noget, jeg skal have på plads inden aften?'];
const EVENING = ['Godaften, {n}.', 'Godaften, {n}. Jeg står til rådighed.', 'Godaften, {n}. Ønsker du ro eller musik?', 'Godaften, {n}. Skal vi se på dagen i morgen?', 'Godaften, {n}. Lad mig tage resten.'];
const ANY = ['Til tjeneste, {n}.', 'Goddag, {n}. Hvad ønsker du?', 'Jeg lytter, {n}.', 'Godt at se dig, {n}.', 'Hvad kan jeg gøre for dig, {n}?', 'Jeg er klar, {n}.', 'Hammeren er lagt til side, {n}. Du har min fulde opmærksomhed.'];
const AGAIN = ['Ja, {n}.', 'Jeg er her, {n}.', 'Velkommen tilbage, {n}.', 'Hvad mere kan jeg gøre, {n}?', 'Jeg lytter, {n}.', 'Igen til tjeneste, {n}.', 'Var der mere, {n}?', 'Jeg gik ingen steder, {n}.'];
const LONG = ['Velkommen tilbage, {n}. Det er et par dage siden.', 'Godt at have dig tilbage, {n}.', 'Det er længe siden, {n}. Jeg har holdt pladsen varm.'];
const FRIDAY = ['God fredag, {n}. Ugen er næsten i mål.', 'Så er det fredag, {n}. Velfortjent.'], MONDAY = ['God mandag, {n}. Vi tager én ting ad gangen.', 'En ny uge, {n}. Hvor ønsker du at begynde?'], WEEKEND = ['God weekend, {n}.', 'God weekend, {n}. Der er ingen hast herfra.'];
const YULE = ['Glædelig jul, {n}.', 'Glædelig jul, {n}. Jeg holder opsyn, så du kan holde fri.', 'God jul, {n}. Sig til, hvis der mangler noget.'], NEWYEAR = ['Godt nytår, {n}.', 'Godt nytår, {n}. Jeg ser frem til det.'];
/** Linjer, der passer lige nu. De særlige vægter mest, men de almindelige er altid med. */
export function lines(v: Visit): string[] {
  const h = v.now.getHours(), d = v.now.getDay(), m = v.now.getMonth() + 1, day = v.now.getDate(), gone = v.last ? v.now.getTime() - v.last : 0;
  if (gone > 0 && gone < 20 * 60000) return AGAIN;
  const time = h < 5 ? NIGHT : h < 10 ? MORNING : h < 12 ? FORENOON : h < 14 ? NOON : h < 18 ? AFTERNOON : h < 23 ? EVENING : NIGHT;
  return [...time, ...(gone > 60 * 3600000 ? LONG : []), ...(m === 12 && day > 23 && day < 27 ? YULE : m === 1 && day < 4 ? NEWYEAR : h < 5 ? [] : d === 5 && h > 13 ? FRIDAY : d === 1 && h < 12 ? MONDAY : d === 6 || d === 0 ? WEEKEND : []), ...(h > 4 && h < 23 ? ANY : [])];
}
const named = (t: string, n: string) => n ? t.replaceAll('{n}', n) : t.replace(/,? \{n\}/g, '').replace(/\{n\}/g, '');
/** Vælger en linje, han ikke har brugt for nylig. En alarm eller et forslag fra mailen nævnes, fordi det er rigtigt og nyttigt. */
export function greet(v: Visit, rnd = Math.random): { text: string; used: string[] } {
  const all = lines(v), fresh = all.filter((l) => !v.used.includes(l)), old = [...all].sort((a, b) => v.used.indexOf(a) - v.used.indexOf(b)).slice(0, Math.max(1, Math.floor(all.length / 3)));
  const pool = fresh.length ? fresh : old, pick = pool[Math.floor(rnd() * pool.length)], used = [...v.used.filter((l) => l !== pick), pick].slice(-40);
  if (v.alerts.length) return { text: named(`Undskyld, {n}. Du bør se dette først: ${v.alerts[0].text.replace(/[.!]*$/, '')}.`, v.user), used: v.used };
  const tip = v.finds > 0 && rnd() < .6 ? (v.finds === 1 ? ' Der ligger et forslag fra din mail, når du har tid.' : ` Der ligger ${v.finds} forslag fra din mail, når du har tid.`) : '';
  return { text: named(pick, v.user) + tip, used };
}