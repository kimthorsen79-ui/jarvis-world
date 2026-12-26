import { useSyncExternalStore } from 'react';
export type Phase = 'klar' | 'lytter' | 'analyse' | 'henter' | 'modtager' | 'udfører' | 'taler' | 'fejl' | 'advarer';
export type Kind = 'pc' | 'ipad' | 'mobil' | 'tv';
export type Approval = { id: string; title: string; about: string; note: string; yes?: string; no?: string };
export type Dest = { name: string; lat: number; lon: number; country?: string | null; km?: number; time?: string; temp?: number; sky?: string; wind?: number; trip?: string };
export type State = {
  awake: boolean; online: boolean; phase: Phase; view: string | null; data: any; from: string; heard: string; reply: string; ai: string; mode: string;
  mic: 'fra' | 'venter' | 'optager' | 'fejl'; micNote: string; voice: boolean; kind: Kind; usage: { used: number; limit: number } | null; alerts: { id: string; text: string }[];
  approval: Approval | null; screens: { id: string; kind: Kind; name: string }[]; hello: string; world: boolean; model: string;
  user: string; land: 0 | 1 | 2; rift: boolean; dest: Dest | null; boot: boolean; briefing: boolean; mood: 'gerning' | ''; task: string; finds: number; aiFeel: string; feel: string; feelTo: number; sky: string; skyTry: string; skyTo: number;
  profile: string; sfx: boolean; bolts: boolean; calm: boolean; night: boolean; only: boolean; idle: boolean; saver: boolean;
};
export const keep = (k: string, d: string) => { try { return localStorage.getItem('jarvis.' + k) ?? d; } catch { return d; } };
export const save = (k: string, v: string) => { try { localStorage.setItem('jarvis.' + k, v); } catch { /* privat vindue */ } };
export const guess = (): Kind => { const u = navigator.userAgent; if (/tizen|smart-?tv|web0s|googletv|android tv/i.test(u)) return 'tv'; if (/ipad/i.test(u) || (/mac/i.test(u) && navigator.maxTouchPoints > 1)) return 'ipad'; return /iphone|android.*mobile/i.test(u) ? 'mobil' : /android/i.test(u) ? 'ipad' : 'pc'; };
const asked = new URLSearchParams(location.search).get('skaerm');
const kind = ((asked && ['pc', 'ipad', 'mobil', 'tv'].includes(asked) ? asked : keep('kind', guess())) as Kind);
let s: State = { awake: kind === 'tv', online: false, phase: 'klar', view: null, data: null, from: '', heard: '', reply: '', ai: '', mode: 'auto', mic: 'fra', micNote: '', voice: keep('voice', '1') === '1', kind,
  usage: null, alerts: [], approval: null, screens: [], hello: '', world: false, model: '', user: '', land: 0, rift: false, dest: null, boot: false, briefing: false, mood: '', task: '', finds: 0, aiFeel: '', feel: '', feelTo: 0, sky: 'stille', skyTry: '', skyTo: 0,
  profile: keep('profil', 'auto'), sfx: keep('sfx', '1') === '1', bolts: keep('lyn', '1') === '1', calm: keep('ro', matchMedia('(prefers-reduced-motion: reduce)').matches ? '1' : '0') === '1', night: keep('nat', '0') === '1', only: keep('kunstemme', '0') === '1', idle: keep('pause', '1') === '1', saver: false };
const subs = new Set<() => void>();
export const get = () => s;
export const set = (p: Partial<State>) => { s = { ...s, ...p }; subs.forEach((f) => f()); };
export const watch = (f: () => void) => (subs.add(f), () => { subs.delete(f); });
export const use = () => useSyncExternalStore(watch, get);
