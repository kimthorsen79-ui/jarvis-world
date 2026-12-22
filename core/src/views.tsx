import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { api, ask, find, mine, open, post, send, show } from './control';
import { get } from './store';
const N = (v: number | null | undefined, d = 0) => (v == null ? '–' : v.toLocaleString('da-DK', { minimumFractionDigits: d, maximumFractionDigits: d }));
const T = (s: string | number) => new Date(s).toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' }).replace(':', '.');
const D = (d: Date) => d.toLocaleDateString('da-DK', { weekday: 'long' }), css = (o: Record<string, string | number>) => o as CSSProperties;
const Big = ({ v, u, s }: { v: ReactNode; u?: string; s?: ReactNode }) => <div className="big"><b>{v}{u === '°' && u}</b>{u && u !== '°' && <i>{u}</i>}{s && <p>{s}</p>}</div>;
const Off = ({ what, how }: { what: string; how: string }) => <div className="off"><b>{what} er ikke forbundet</b><p>{how}</p></div>;

function Kalender({ d }: { d: any }) {
  if (!d.connected) return <Off what="Kalenderen" how="Vælg en kalender under appens indstillinger i Home Assistant." />;
  const days = [...Array(7)].map((_, i) => { const x = new Date(d.from); x.setDate(x.getDate() + i); return x; });
  const A = 6, B = 24, pos = (t: Date, day: Date) => Math.max(0, Math.min(100, (((+t - +day) / 36e5 - A) / (B - A)) * 100));
  return <div className="cal"><div className="hrs" aria-hidden>{[6, 9, 12, 15, 18, 21].map((h) => <span key={h} style={{ left: `${((h - A) / (B - A)) * 100}%` }}>{h}</span>)}</div>
    {days.map((day, i) => { const end = new Date(day); end.setDate(end.getDate() + 1); const ev = d.events.filter((e: any) => new Date(e.start) < end && new Date(e.end) > day), all = ev.filter((e: any) => e.all_day); let edge: number[] = [];
      return <div className={'day' + (i === (d.focus ?? 0) ? ' on' : '')} key={i} style={css({ '--i': i })}><h3>{day.toDateString() === new Date().toDateString() ? 'I dag' : day.toDateString() === new Date(Date.now() + 864e5).toDateString() ? 'I morgen' : D(day)}<small>{day.getDate()}/{day.getMonth() + 1}</small></h3>
        <div className="line">{day.toDateString() === new Date().toDateString() && <u style={{ left: `${pos(new Date(), day)}%` }} />}{all.map((e: any, k: number) => <em key={k} className={e.own ? 'own' : ''}>{e.title}</em>)}
          {ev.filter((e: any) => !e.all_day).map((e: any, k: number) => { const l = pos(new Date(e.start), day), w = Math.max(1.5, pos(new Date(e.end), day) - l); let lane = edge.findIndex((x) => x <= l); if (lane < 0) lane = edge.length; edge[lane] = l + Math.max(w, 17);
            return <div className={'ev' + (l > 70 ? ' r' : '') + (e.own ? ' own' : '')} key={k} style={css({ left: `${l}%`, width: `${w}%`, '--lane': lane })} title={`${T(e.start)}–${T(e.end)} ${e.title}${e.place ? ', ' + e.place : ''}`}><span><time>{T(e.start)}</time> {e.title}</span></div>; })}
          {!ev.length && <span className="none">Fri</span>}</div></div>; })}{d.events.some((e: any) => e.own) && <p className="key"><i className="own" />Din egen<i />Fælles</p>}</div>;
}

const SKY: Record<string, string> = { sunny: 'M12 4v-2M12 22v-2M4 12H2M22 12h-2M6 6 5 5M19 19l-1-1M6 18l-1 1M19 5l-1 1M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8', cloud: 'M7 18a4 4 0 0 1 .3-8A5.5 5.5 0 0 1 18 11.500 3.300 3.300 0 0 1 17.500 18Z', rain: 'M7 14a3.600 3.600 0 0 1 .3-7A5.500 5.500 0 0 1 18 8.300 3 3 0 0 1 17.500 14ZM8 17l-1 3M12.500 17l-1 3M17 17l-1 3', snow: 'M7 14a3.600 3.600 0 0 1 .3-7A5.500 5.500 0 0 1 18 8.300 3 3 0 0 1 17.500 14ZM8 18v.1M12 20v.1M16 18v.1M10 21v.1', night: 'M19 14A8 8 0 0 1 10 5a8 8 0 1 0 9 9Z', wind: 'M3 9h11a2.500 2.500 0 1 0-2.500-2.500M3 13h15a2.500 2.500 0 1 1-2.500 2.500M3 17h8' };
const Sky = ({ s }: { s: string }) => <svg className="sky" viewBox="0 0 24 24" aria-hidden><path d={SKY[/snow/.test(s) ? 'snow' : /rain|pour|light|hail/.test(s) ? 'rain' : /night/.test(s) ? 'night' : /wind/.test(s) ? 'wind' : s === 'sunny' ? 'sunny' : 'cloud']} /></svg>;
/** Kurve med trådkors: aflæs hvert punkt med mus eller finger. */
function Curve({ pts, unit, digits = 0, zero, label }: { pts: { t: string; v: number }[]; unit: string; digits?: number; zero?: boolean; label: string }) {
  const [k, setK] = useState<number | null>(null); if (pts.length < 2) return null;
  const vs = pts.map((p) => p.v), lo = zero ? 0 : Math.min(...vs) - 1, hi = Math.max(...vs) + (zero ? 0 : 1), X = (i: number) => (i / (pts.length - 1)) * 100, Y = (v: number) => 38 - ((v - lo) / (hi - lo || 1)) * 34;
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(2)} ${Y(p.v).toFixed(2)}`).join(''), at = k ?? 0, p = pts[at];
  const pick = (e: React.PointerEvent) => { const r = e.currentTarget.getBoundingClientRect(); setK(Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (pts.length - 1))); };
  return <figure className="curve"><figcaption>{label}<output>{k == null ? `${N(Math.min(...vs), digits)}–${N(Math.max(...vs), digits)} ${unit}` : `${T(p.t)}  ${N(p.v, digits)} ${unit}`}</output></figcaption>
    <div onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setK(null)}><svg viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label={label}><path className="fill" d={`${line}L100 40L0 40Z`} /><path className="stroke" d={line} pathLength={1} /></svg>{k != null && <><u style={{ left: `${X(at)}%` }} /><s style={{ left: `${X(at)}%`, top: `${(Y(p.v) / 40) * 100}%` }} /></>}</div>
    <div className="ax" aria-hidden>{[0, .25, .5, .75, 1].map((f) => <span key={f}>{T(pts[Math.round(f * (pts.length - 1))].t).slice(0, 2)}</span>)}</div></figure>;
}
function Vejr({ d }: { d: any }) {
  const lo = Math.min(...d.days.map((x: any) => x.low ?? x.temp)), hi = Math.max(...d.days.map((x: any) => x.temp)), y = (v: number) => ((hi - v) / (hi - lo || 1)) * 100;
  return <div className="vejr"><div className="nu"><Sky s={d.now.sky} /><Big v={N(d.now.temp)} u="°" s={<>{d.place}, {d.now.text}<br />Vind {d.now.wind} m/s · fugt {N(d.now.humidity)} %</>} /></div>
    <Curve label="Temperatur de næste 24 timer" unit="°" digits={1} pts={d.hours.map((h: any) => ({ t: h.t, v: h.temp }))} />
    <div className="uge">{d.days.map((x: any, i: number) => <div key={i} className={i === (d.focus ?? 0) ? 'on' : ''} style={css({ '--i': i })}><h3>{i ? D(new Date(x.t)).slice(0, 3) : 'i dag'}</h3><Sky s={x.sky} /><div className="span"><b style={{ top: `${y(x.temp)}%`, bottom: `${100 - y(x.low ?? x.temp)}%` }}><span>{N(x.temp)}°</span><span>{N(x.low)}°</span></b></div><small>{x.rain >= .1 ? `${N(x.rain, 1)} mm` : 'tørt'}<br />{N(x.wind)} m/s</small></div>)}</div>
    {d.source && <footer>{d.source}</footer>}</div>;
}

function Energi({ d }: { d: any }) {
  const [k, setK] = useState<number | null>(null), t0 = new Date(); t0.setMinutes(0, 0, 0);
  const p = d.prices.filter((x: any) => +new Date(x.t) >= +t0).slice(0, 24), lo = Math.min(...p.map((x: any) => x.price)), hi = Math.max(...p.map((x: any) => x.price)), top = d.top[0]?.w ?? 1;
  const sel = k == null ? null : p[k], pt = (r: number, h: number) => { const a = (h / 24) * Math.PI * 2 - Math.PI / 2; return `${(100 + r * Math.cos(a)).toFixed(2)} ${(100 + r * Math.sin(a)).toFixed(2)}`; };
  return <div className="energi"><div className="ur">{p.length > 0 && <svg viewBox="0 0 200 200" role="img" aria-label="Elpris de næste timer, vist som et ur. Længere og mere gyldne felter er dyrere." onPointerLeave={() => setK(null)}>
      {p.map((x: any, i: number) => { const h = new Date(x.t).getHours(), f = (x.price - lo) / (hi - lo || 1), r = 66 + 26 * (.18 + .82 * f), a = h + .06, b = h + .94;
        return <path key={i} onPointerEnter={() => setK(i)} className={(i === 0 ? 'now ' : '') + (k === i ? 'sel' : '')} style={css({ '--f': f, '--i': i })} d={`M${pt(64, a)}L${pt(r, a)}A${r} ${r} 0 0 1 ${pt(r, b)}L${pt(64, b)}A64 64 0 0 0 ${pt(64, a)}Z`}><title>{`${T(x.t)}: ${N(x.price, 2)} kr/kWh`}</title></path>; })}
      {[0, 6, 12, 18].map((h) => <text key={h} x={pt(55, h).split(' ')[0]} y={+pt(55, h).split(' ')[1] + 2.500}>{String(h).padStart(2, '0')}</text>)}</svg>}
      <Big v={N(sel ? sel.price : d.price?.value, 2)} s={<>kr/kWh<br />{sel ? 'kl. ' + T(sel.t) : 'lige nu'}</>} /></div>
    <div className="side"><div className="tal"><Big v={N(d.power?.value)} u="W" s="lige nu" /><Big v={N(d.today?.value, 1)} u="kWh" s="i dag" />{d.cost_today && <Big v={N(d.cost_today.value, 0)} u="kr" s="i dag" />}{d.cost_month && <Big v={N(d.cost_month.value)} u="kr" s="denne måned" />}</div>
      <Curve label="Forbrug seneste døgn" unit="W" zero pts={d.usage.map((x: any) => ({ t: x.t, v: x.w }))} />
      <div className="bars">{d.top.map((x: any, i: number) => <div key={x.name} style={css({ '--w': x.w / top, '--i': i })}><span>{x.name}</span><i /><b>{N(x.w)} W</b></div>)}</div>
      <footer>{!d.heat && 'Fjernvarme: ingen måler i Home Assistant. '}{!d.water && 'Vand: ingen måler i Home Assistant.'}{d.heat && `Fjernvarme ${N(d.heat.value, 1)} ${d.heat.unit}. `}{d.water && `Vand ${N(d.water.value, 1)} ${d.water.unit}.`}</footer></div></div>;
}

/** Skematisk snit gennem huset: etager og rum fra Home Assistant. Ikke en målfast plantegning. */
function Hus({ d }: { d: any }) {
  const opened = d.openings.filter((o: any) => o.open), floors: { name: string; level: number; rooms: any[] }[] = d.floors ?? [];
  const tone = (t: number | null) => (t == null ? 0 : Math.max(0, Math.min(1, (t - 15) / 9)));
  return <div className="hus"><div className="tal"><Big v={`${d.people_home}/${d.people_total}`} s="hjemme" /><Big v={d.lights_on ?? '–'} s="lys tændt" /><Big v={opened.length} s={opened.length === 1 ? 'åben dør eller vindue' : 'åbne døre og vinduer'} /><Big v={d.batteries_low.length} s="batterier under 20 %" />{d.power && <Big v={N(d.power.value)} u="W" s="forbrug" />}</div>
    <div className="snit">{floors.map((f, i) => <section key={f.name} className={f.level === 2 ? 'loft' : ''} style={css({ '--i': i })}><h3>{f.name}</h3><div>{f.rooms.map((r: any) => <article key={r.name} className={(r.lights ? 'lys ' : '') + (r.heating ? 'varm' : '')} style={css({ '--t': tone(r.temp) })}><span>{r.name}</span>{r.temp != null && <b>{N(r.temp, 1)}°</b>}<small>{[r.target != null && `ønsket ${N(r.target)}°`, r.heating && 'varmer', r.lights > 0 && `${r.lights} lys`, r.open > 0 && 'åbent'].filter(Boolean).join(' · ')}</small></article>)}</div></section>)}</div>
    {opened.length > 0 && <p className="note">Åbent: {opened.map((o: any) => o.name).join(', ')}</p>}<footer>Skematisk oversigt ud fra rummene i Home Assistant, ikke en plantegning.</footer></div>;
}
const ALARM: Record<string, string> = { disarmed: 'Frakoblet', armed_away: 'Tilkoblet, ude', armed_home: 'Tilkoblet, hjemme', armed_night: 'Tilkoblet, nat', arming: 'Tilkobler', pending: 'Afventer', triggered: 'UDLØST' };
function Sikkerhed({ d }: { d: any }) {
  const [at, setAt] = useState(Date.now()), open_ = d.openings.filter((o: any) => o.open);
  return <div className="sik"><div className="tal">{d.alarms.map((a: any) => <Big key={a.name} v={ALARM[a.state] ?? a.state} s={a.name} />)}</div>
    <div className="to"><section><h3>Røgalarmer</h3>{d.smoke.map((x: any, i: number) => <p key={i} className={x.on ? 'fare' : 'ok'}>{x.name}<small>{x.on ? 'RØG' : 'ingen røg'}</small></p>)}{!d.smoke.length && <p>Ingen røgalarmer svarer.</p>}</section>
      <section><h3>Døre og vinduer</h3>{open_.length ? open_.map((o: any, i: number) => <p key={i} className="nej">{o.name}<small>åben</small></p>) : <p className="ok">Alle {d.openings.length} følere<small>lukket</small></p>}{d.missing > 0 && <p className="nej">Uden svar<small>{d.missing}</small></p>}</section>
      <section><h3>Senest ændret</h3>{d.events.map((e: any, i: number) => <p key={i}>{e.text}<small>{T(e.t)}</small></p>)}{!d.events.length && <p>Intet det seneste døgn.</p>}</section></div>
    <h3>Egne kameraer <button className="link" onClick={() => setAt(Date.now())}>Opdatér billeder</button></h3><div className="kam">{d.cameras.map((c: any) => <figure key={c.id}><img src={`api/camera/${c.id}?t=${at}`} alt={`Seneste billede fra ${c.name}`} loading="lazy" onError={(e) => { e.currentTarget.closest('figure')!.className = 'tom'; }} /><figcaption>{c.name}</figcaption></figure>)}</div>
    <footer>Billederne er kameraernes seneste gemte billede, ikke nødvendigvis live. Alarm og låse kan ikke styres herfra.</footer></div>;
}
const Nyheder = ({ d }: { d: any }) => <div className="nyt">{d.top === 0 && <footer>Ingen store nyheder i dag. Her er de seneste.</footer>}{d.widened && <footer>Kun få nyheder det seneste døgn, så her er den seneste uge.</footer>}{d.items.map((n: any, i: number) => <a key={i} href={n.url} target="_blank" rel="noreferrer" style={css({ '--i': i })} className={i < (d.top ?? 0) ? 'top' : ''}><b>{n.title}</b><small>{n.source} · {T(n.t * 1000)}</small></a>)}<button className="link" onClick={() => show('verden')}>Se dem på jordkloden</button></div>;
function Musik({ d }: { d: any }) {
  const [, tick] = useState(0); useEffect(() => { const i = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(i); }, []);
  const [err, setErr] = useState(''), act = async (e: string, v: string) => { try { await post('tap', { kind: 'music', entity: e, value: v }); setErr(''); setTimeout(() => get().view === 'musik' && void open('musik'), 900); } catch (x) { setErr((x as Error).message); } };
  const top = d.players.find((p: any) => p.state === 'playing' && p.cover);
  return <div className="musik">{top && <figure className="cover"><img src={`api/cover/${top.eid}?t=${encodeURIComponent(top.title ?? '')}`} alt={`Cover: ${top.title}`} onError={(e) => { e.currentTarget.parentElement!.hidden = true; }} /><figcaption><b>{top.title}</b><span>{top.artist}</span><small>{top.name}</small></figcaption></figure>}{d.players.map((p: any, i: number) => { const pos = p.dur ? Math.min(1, ((p.pos ?? 0) + (p.state === 'playing' ? (Date.now() - +new Date(p.at)) / 1000 : 0)) / p.dur) : 0;
    return <div key={i} className={p.state === 'playing' ? 'on' : ''} style={css({ '--i': i, '--p': pos })}><h3>{p.name}</h3><b>{p.title || (p.state === 'playing' ? 'Spiller' : 'Stille')}</b><span>{p.artist}</span>{p.dur > 0 && <i />}
      {p.id ? <nav>{[['media_previous_track', '⏮', 'Forrige'], p.state === 'playing' ? ['media_pause', '⏸', 'Pause'] : ['media_play', '▶', 'Afspil'], ['media_next_track', '⏭', 'Næste'], ['volume_down', '−', 'Skru ned'], ['volume_up', '+', 'Skru op']].map(([a, s, l]) => <button key={a} aria-label={`${l}, ${p.name}`} onClick={() => void act(p.id, a)}>{s}</button>)}</nav> : <small>Vises kun. Styres ikke af JARVIS.</small>}</div>; })}{!d.players.length && <Off what="Sonos" how="Ingen højttalere svarer lige nu." />}{err && <p className="note">{err}</p>}</div>;
}
function Opgaver({ d }: { d: any }) {
  const [done, setDone] = useState<string[]>([]), [err, setErr] = useState(''); if (!d.connected) return <Off what="Opgavelister" how="Vælg lister under appens indstillinger." />;
  const tick = async (l: string, u: string) => { setDone((x) => [...x, u]); try { await post('tap', { kind: 'done', entity: l, value: u }); } catch (e) { setDone((x) => x.filter((y) => y !== u)); setErr((e as Error).message); } };
  return <div className="opg">{d.lists.map((l: any) => <section key={l.id}><h3>{l.name}<small>{l.items.length - l.items.filter((i: any) => done.includes(i.uid)).length} åbne</small></h3>{l.items.map((i: any, k: number) => <label key={i.uid} style={css({ '--i': k })} className={done.includes(i.uid) ? 'x' : ''}><input type="checkbox" disabled={done.includes(i.uid)} checked={done.includes(i.uid)} onChange={() => void tick(l.id, i.uid)} /><span>{i.text}{i.due && <small> {new Date(i.due).toLocaleDateString('da-DK')}</small>}</span></label>)}{!l.items.length && <p>Intet at gøre her.</p>}</section>)}{err && <p className="note">{err}</p>}</div>;
}
const WHEN = (s: string | null) => { const d = s ? new Date(s) : null; return !d || isNaN(+d) ? '' : d.toDateString() === new Date().toDateString() ? T(+d) : d.toLocaleDateString('da-DK', { day: 'numeric', month: 'short' }); };
/** Én mail: læs den, eller få et udkast, der kan rettes, kopieres og åbnes i mailprogrammet. */
function Brev({ m, why, first, i }: { m: any; why?: string; first?: string; i: number }) {
  const [txt, setTxt] = useState<string | null>(null), [out, setOut] = useState<string | null>(first ?? null), [note, setNote] = useState('');
  useEffect(() => { if (first) setOut(first); }, [first]);
  const run = async (say: string, f: () => Promise<void>) => { setNote(say); try { await f(); setNote(''); } catch (e) { setNote((e as Error).message); } };
  const read = () => txt !== null ? setTxt(null) : void run('Henter …', async () => { const r = await fetch(api(`mail/${encodeURIComponent(m.uid)}?s=${mine()}`)); if (!r.ok) throw new Error('Mailen kunne ikke hentes'); setTxt((await r.json()).text || '(ingen tekst)'); });
  const draft = () => void run('Skriver …', async () => setOut((await post('draft', { kind: 'svar', uid: m.uid, s: mine() })).text));
  const copy = () => void run('', async () => { await navigator.clipboard.writeText(out!); }).then(() => setNote('Kopieret'));
  return <article style={css({ '--i': i })} className={why || m.important ? 'vigtig' : ''}><b>{m.subject}</b><small>{[m.from, WHEN(m.at)].filter(Boolean).join(' · ')}</small>{why && <p className="why">{why}</p>}{txt !== null && <pre>{txt}</pre>}
    {out !== null && <textarea value={out} rows={6} onChange={(e) => setOut(e.target.value)} aria-label="Udkast til svar" />}
    <nav><button className="link" onClick={read}>{txt === null ? 'Læs' : 'Luk'}</button>{out === null ? <button className="link" onClick={draft}>Skriv udkast til svar</button> : <><button className="link" onClick={copy}>Kopiér</button><a className="link" target="_blank" rel="noreferrer" href={`mailto:${encodeURIComponent(m.from)}?subject=${encodeURIComponent((/^(re|sv):/i.test(m.subject) ? '' : 'Re: ') + m.subject)}&body=${encodeURIComponent(out)}`}>Åbn som mail</a></>}{note && <small role="status">{note}</small>}</nav></article>;
}
function Mail({ d }: { d: any }) {
  const key = d.tab === 'pakker' ? 'parcels' : d.tab === 'regninger' ? 'bills' : 'mails', why = new Map<string, string>((d.top ?? []).map((x: any) => [x.uid, x.why])), up = [...why.keys(), ...(d.focus ?? [])];
  if (!d.connected) return <Off what={d.tab === 'pakker' ? 'Pakkesporing' : d.tab === 'regninger' ? 'Regninger' : 'Mail'} how="Tilføj integrationen IMAP under Enheder og tjenester i Home Assistant med en app-adgangskode til din mail. Så vises mails, pakker og regninger her. JARVIS kan læse, men aldrig sende." />;
  const list = [...d[key]].sort((a: any, b: any) => (up.indexOf(a.uid) + 1 || 99) - (up.indexOf(b.uid) + 1 || 99));
  return <div className="mail">{key === 'mails' && d.finds?.length > 0 && <section className="fund"><h3>Fundet i dine mails</h3>{d.finds.map((f: any) => <div key={f.id}><b>{f.title}</b><p>{f.when}{f.place ? ` · ${f.place}` : ''}</p><small>{f.why} · {f.from}</small><nav><button onClick={() => find(f.id, true)}>Sæt i kalenderen</button><button className="link" onClick={() => find(f.id, false)}>Skjul</button></nav></div>)}</section>}{key === 'mails' && !d.top && !!list.length && <button className="sum" onClick={() => ask('Opsummer mine mails')}>Opsummer det vigtigste</button>}
    {list.map((m: any, i: number) => <Brev key={m.uid} m={m} i={Math.min(i, 12)} why={why.get(m.uid)} first={d.drafts?.[m.uid]} />)}{!list.length && <p className="note">Der er ingen mails at vise endnu.</p>}
    <footer>Vises kun på pc og mobil. Teksten sendes til Claude, når du beder om et resumé, stiller et spørgsmål eller vil have et udkast, til morgenbriefingen, og når nye mails gennemgås for aftaler. Reklamer sorteres fra først. JARVIS kan ikke sende mail.</footer></div>;
}
function Rejse({ d }: { d: any }) {
  if (!d.connected) return <Off what="Rejseplanen" how="Vælg et rejse-dashboard under appens indstillinger." />;
  const left = Math.max(0, +new Date(d.departure) - Date.now()), day = Math.floor(left / 864e5);
  return <div className="rejse"><div className="tal"><Big v={day} u="dage" s={d.title} />{d.weather && <Big v={N(d.weather.temp)} u="°" s={d.weather.place} />}</div>
    <ol>{d.days.map((x: any, i: number) => <li key={i} style={css({ '--i': i })}><time>{new Date(x.date).toLocaleDateString('da-DK', { day: 'numeric', month: 'short' })}</time><b>{x.title}</b><small>{x.place}</small></li>)}</ol>
    <div className="to"><section><h3>Fly</h3>{d.flights.map((f: any, i: number) => <p key={i}><b>{f.no}</b> {f.from?.name ?? ''} → {f.to?.name ?? ''} <small>{f.date ? new Date(f.date).toLocaleDateString('da-DK', { day: 'numeric', month: 'short' }) + ' ' : ''}{f.dep ?? ''}{f.arr ? `–${f.arr}` : ''}</small></p>)}</section><section><h3>Hoteller</h3>{d.hotels.map((h: any, i: number) => <p key={i}><b>{h.name}</b> <small className={h.confirmed ? '' : 'mangler'}>{h.confirmed ? 'bekræftet' : 'ikke bekræftet'}</small></p>)}</section></div>
    <footer>Lokale tider fra din rejseplan, ikke live flystatus. <button className="link" onClick={() => show('verden')}>Vis kloden</button></footer></div>;
}
function Executive({ d }: { d: any }) {
  const [out, setOut] = useState(''), [busy, setBusy] = useState(''), [notes, setNotes] = useState(''), [file, setFile] = useState<File | null>(null), pick = useRef<HTMLInputElement>(null);
  const job = async (label: string, f: () => Promise<{ text: string }>) => { setBusy(label); setOut(''); try { setOut((await f()).text); } catch (e) { setOut((e as Error).message); } setBusy(''); };
  return <div className="exec"><section><h3>Dagens møder</h3>{d.calendar.connected ? d.calendar.events.map((e: any, i: number) => <p key={i}><time>{T(e.start)}</time> {e.title}</p>) : <p className="dim">Ingen arbejdskalender er forbundet. Din private kalender vises ikke her.</p>}</section>
    <section><h3>Salg og KPI</h3>{d.kpi.length ? <div className="tal">{d.kpi.map((k: any, i: number) => <Big key={i} v={k.value ?? '–'} u={k.unit} s={k.name} />)}</div> : <p className="dim">Ingen salgsdata er forbundet. Jeg viser ikke eksempeltal.</p>}</section>
    <section><h3>Opsummer et dokument</h3>{file ? <div><p>{file.name}</p><p className="dim">Teksten sendes til Claude via din egen API-nøgle. Fjern medlemsoplysninger først, medmindre du må dele dem.</p><button onClick={() => { const f = file; setFile(null); void job('Læser dokumentet', () => send('document?name=' + encodeURIComponent(f.name), f)); }}>Send og opsummer</button> <button className="link" onClick={() => setFile(null)}>Annuller</button></div> : <button onClick={() => pick.current?.click()}>Vælg PDF, Word eller tekst</button>}<input ref={pick} type="file" hidden accept=".pdf,.docx,.txt,.md,.csv" onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ''; }} /></section>
    <section><h3>Udkast til statusmail</h3><textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder="Stikord: hvad er nået, hvad mangler, hvad skal afgøres" aria-label="Stikord til statusmail" /><button disabled={!notes.trim() || !!busy} onClick={() => void job('Skriver udkastet', () => post('draft', { kind: 'status', text: notes }))}>Skriv udkast</button></section>
    {(busy || out) && <section className="ud"><h3>{busy || 'Resultat'}</h3><pre>{out}</pre>{out && <button className="link" onClick={() => void navigator.clipboard?.writeText(out)}>Kopiér</button>}</section>}</div>;
}
/** Yggdrasil: kun forbindelser, der er bekræftet lige nu. */
function System({ d }: { d: any }) {
  const [f, setF] = useState<any>(null), [net, setNet] = useState<number | null>(null);
  useEffect(() => { const c = (window as any).__core; const go = () => { setF(c?.stats?.() ?? null); const t = performance.now(); fetch('api/status').then((r) => setNet(r.ok ? Math.round(performance.now() - t) : null), () => setNet(null)); }; go(); const i = setInterval(go, 4000); return () => clearInterval(i); }, [d]);
  const h = d.host ?? {}, nv = navigator as any;
  return <div className="sys"><div className="tal"><Big v={f ? f.fps : '–'} s="billeder i sekundet" /><Big v={net ?? '–'} u="ms" s="svartid til serveren" /><Big v={`${d.usage.used}/${d.usage.limit || '∞'}`} s="AI-spørgsmål i dag" /><Big v={d.ha.entities} s={`enheder i Home Assistant ${d.ha.version ?? ''}`} /></div>
    <div className="to"><section><h3>Denne skærm</h3><p>Grafikkort<small>{f?.gpu || 'ukendt'}</small></p><p>Profil<small>{f ? `${f.profile.toUpperCase()}${f.auto ? ' (auto)' : ''}` : '–'}</small></p><p>Opløsning<small>{f ? `${f.px[0]} × ${f.px[1]}` : '–'}</small></p><p>Partikler<small>{f ? N(f.points) : '–'}</small></p><p>Trekanter i ansigtet<small>{f ? N(f.tris) : '–'}</small></p><p>Processortråde<small>{nv.hardwareConcurrency ?? '–'}</small></p><p>Pc'ens CPU, GPU og RAM i brug<small>kan browseren ikke måle</small></p></section>
      <section><h3>Home Assistant-serveren</h3><p>Processor<small>{h.cpu != null ? `${h.cpu} %` : 'ukendt'}</small></p><p>Hukommelse<small>{h.ram != null ? `${h.ram} % af ${N(h.ram_gb)} GB` : 'ukendt'}</small></p><p>JARVIS har kørt<small>{h.uptime != null ? `${N(h.uptime / 3600, 1)} timer` : '–'}</small></p><p>Åbne skærme<small>{d.screens.length}</small></p></section>
      <section><h3>AI</h3>{d.ai.map((a: any) => <p key={a.name} className={a.ok ? 'ok' : 'nej'}>{a.name}<small>{a.ok ? 'klar' : 'svarer ikke'} · {d.usage.by[a.name] ?? 0} i dag</small></p>)}<p className="nej">OpenAI<small>{d.ai.some((a: any) => a.name === 'OpenAI') ? 'forbundet' : 'ikke forbundet'}</small></p><p>Valg<small>{d.mode === 'auto' ? 'automatisk' : d.mode}</small></p></section>
      <section><h3>Forbindelser</h3>{Object.entries(d.links).map(([k, v]) => <p key={k} className={v ? 'ok' : 'nej'}>{k}<small>{v ? 'forbundet' : 'mangler'}</small></p>)}</section>
      <section><h3>Datakilder</h3>{Object.entries<any>(d.sources).slice(0, 9).map(([k, v]) => <p key={k} className={v.ok ? 'ok' : 'nej'}>{k}<small>{v.ok ? T(v.at * 1000) : 'fejl'}</small></p>)}</section></div><footer>Netværket viser forbindelser, ikke hvad AI'erne tænker.</footer></div>;
}
const Model = () => <div className="off model"><b>Hologram</b><p>Træk en STL- eller GLB-fil ind på skærmen, eller vælg en. Træk for at dreje modellen. Filen bliver i din browser.</p><button onClick={() => document.querySelector<HTMLInputElement>('#modelfil')?.click()}>Vælg model</button></div>;

export const VIEWS: Record<string, [string, (p: { d: any }) => ReactNode, string?]> = { sikkerhed: ['Sikkerhed', Sikkerhed, 'Mjølner'], kalender: ['Kalender', Kalender, 'Odin'], vejr: ['Vejr', Vejr], energi: ['Energi', Energi], hus: ['Huset', Hus, 'Asgard'], nyheder: ['Nyheder', Nyheder, 'Hugin & Munin'], musik: ['Musik', Musik, 'Valhalla'], opgaver: ['Opgaver', Opgaver], mail: ['Mail', Mail], pakker: ['Pakker', Mail], regninger: ['Regninger', Mail], rejse: ['Rejse', Rejse, 'Bifrost'], executive: ['Executive', Executive], system: ['System', System, 'Yggdrasil'], model: ['3D', Model] };
