/** Velkomsten: skifter efter tidspunkt, dag og hvor længe det er siden sidst. Han påstår aldrig noget, han ikke ved. {n} er navnet. */
export type Visit = { user: string; alerts: { text: string }[]; finds: number; last: number; used: string[]; now: Date };
const NIGHT = ['Stadig vågen, {n}? Så er vi to.', 'Det er sent, {n}. Skal vi klare det hurtigt?', 'Hej {n}. Jeg dæmper stemmen lidt. Hvad har du brug for?', 'Kan du ikke sove, {n}?', 'Godnat eller godmorgen, {n}? Den er på vippen.', 'Natholdet er på plads. Hvad så, {n}?'];
const MORNING = ['Godmorgen, {n}. Sovet godt?', 'Morgen, {n}. Sig til, når kaffen virker.', 'Godmorgen. Skal vi tage dagen fra en ende af, {n}?', 'Så er vi i gang igen, {n}. Godmorgen.', 'Morgen, {n}. Vil du have overblikket, eller skal du lige vågne først?', 'Godmorgen, {n}. Jeg har været oppe hele natten, så bare spørg.'];
const FORENOON = ['Hej {n}. Hvordan går formiddagen?', 'Der var du, {n}. Hvad skal vi have styr på?', 'Formiddag, {n}. Jeg er klar, når du er.', 'Hej {n}. Hvad står først på listen?'];
const NOON = ['Hej {n}. Har du husket at spise?', 'Middagstid, {n}. Pause, eller kører vi videre?', 'Hej {n}. Halvdelen af dagen er klaret.'];
const AFTERNOON = ['Hej {n}. Hvordan har dagen været indtil nu?', 'Eftermiddag, {n}. Hvad mangler vi?', 'Godt at se dig, {n}. Hvad er planen?', 'Hej {n}. Er der noget, jeg kan tage fra dig?'];
const EVENING = ['Godaften, {n}. Hvordan har du haft det i dag?', 'Aften, {n}. Skal vi lukke dagen ned, eller er du lige begyndt?', 'Godaften. Sæt dig ned, {n}, jeg er her.', 'Hej {n}. Lang dag?', 'Godaften, {n}. Noget, vi skal have klar til i morgen?', 'Så er det aften, {n}. Hvad har du lyst til?'];
const ANY = ['Der er du jo, {n}.', 'Hej {n}. Hvad har du på hjerte?', 'Jeg lytter, {n}.', 'Hej {n}. Hvad kunne du bruge lige nu?', 'Goddag, {n}. Hammeren er lagt fra mig, du har min fulde opmærksomhed.', 'Hvad så, {n}?', 'Godt, du kom, {n}. Det var ved at blive lidt stille.', 'Til tjeneste, {n}. Og ja, jeg har redt skægget.', 'Hej {n}. Skal vi lave noget sjovt eller noget fornuftigt?', 'Fortæl, {n}. Hvad er vi i gang med?'];
const AGAIN = ['Det var hurtigt, {n}. Glemte vi noget?', 'Tilbage igen. Hvad kom du i tanke om, {n}?', 'Ja, {n}?', 'Hej igen, {n}.', 'Jeg nåede knap at blinke, {n}.', 'Jeg er her stadig, {n}.', 'Hvor kom vi fra, {n}?', 'Okay, {n}, runde to.', 'Kan du ikke undvære mig, {n}?'];
const LONG = ['Det er et par dage siden, {n}. Godt at se dig igen.', 'Der var du, {n}. Jeg var begyndt at tale med støvsugeren.', 'Længe siden, {n}. Hvordan går det?', 'Hej {n}. Du har været savnet.'];
const FRIDAY = ['Hej {n}. Fredag. Vi klarede den.', 'Fredag, {n}. Er du gået på weekend endnu?'], MONDAY = ['Mandag, {n}. Vi tager den stille og roligt.', 'Ny uge, {n}. Hvor begynder vi?'], WEEKEND = ['God weekend, {n}. Slapper vi af, eller har du et projekt?', 'Hej {n}. Weekend. Ingen hast herfra.'];
const YULE = ['Glædelig jul, {n}.', 'Glædelig jul, {n}. Er der mere and?', 'God jul, {n}. Selv Thor holder fri i dag. Næsten.'], NEWYEAR = ['Godt nytår, {n}.', 'Godt nytår, {n}. Skal vi gøre det endnu bedre i år?'];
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
  const all = lines(v), fresh = all.filter((l) => !v.used.includes(l)), old = [...all].sort((a, b) => v.used.indexOf(a) - v.used.indexOf(b)).slice(0, Math.max(1, all.length >> 1));
  const pool = fresh.length ? fresh : old, pick = pool[Math.floor(rnd() * pool.length)], used = [...v.used.filter((l) => l !== pick), pick].slice(-40);
  if (v.alerts.length) return { text: named(`Hej {n}. Se lige her først: ${v.alerts[0].text.replace(/[.!]*$/, '')}.`, v.user), used: v.used };
  const tip = v.finds > 0 && rnd() < .6 ? (v.finds === 1 ? ' Der ligger et forslag fra din mail, når du har tid.' : ` Der ligger ${v.finds} forslag fra din mail, når du har tid.`) : '';
  return { text: named(pick, v.user) + tip, used };
}