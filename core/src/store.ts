import { useSyncExternalStore } from 'react';
export type Phase = 'klar' | 'lytter' | 'analyse' | 'henter' | 'modtager' | 'udfører' | 'taler' | 'fejl';
export type Kind = 'pc' | 'ipad' | 'mobil' | 'tv';
export type Approval = { id: string; title: string; about: string; note: string };
export type State = {
  awake: boolean; online: boolean; phase: Phase; view: string | null; data: any; from: string; heard: string; reply: string; ai: string; mode: string;
  mic: 'fra' | 'venter' | 'optager' | 'fejl'; micNote: string; voice: boolean; kind: Kind; usage: { used: number; limit: number } | null; alerts: { id: string; text: string }[];
  approval: Approval | null; screens: { id: string; kind: Kind; name: string }[]; hello: string; world: boolean; model: string;
};
const keep = (k: string, d: string) => { try { return localStorage.getItem('jarvis.' + k) ?? d; } catch { return d; } };
export const save = (k: string, v: string) => { try { localStorage.setItem('jarvis.' + k, v); } catch { /* privat vindue */ } };
const guess = (): Kind => { const u = navigator.userAgent; if (/tizen|smart-?tv|web0s|googletv|android tv/i.test(u)) return 'tv'; if (/ipad/i.test(u) || (/mac/i.test(u) && navigator.maxTouchPoints > 1)) return 'ipad'; return /iphone|android.*mobile/i.test(u) ? 'mobil' : /android/i.test(u) ? 'ipad' : 'pc'; };
const asked = new URLSearchParams(location.search).get('skaerm');
const kind = ((asked && ['pc', 'ipad', 'mobil', 'tv'].includes(asked) ? asked : keep('kind', guess())) as Kind);
let s: State = { awake: kind === 'tv', online: false, phase: 'klar', view: null, data: null, from: '', heard: '', reply: '', ai: '', mode: 'auto', mic: 'fra', micNote: '', voice: keep('voice', '1') === '1', kind,
  usage: null, alerts: [], approval: null, screens: [], hello: '', world: false, model: '' };
const subs = new Set<() => void>();
export const get = () => s;
export const set = (p: Partial<State>) => { s = { ...s, ...p }; subs.forEach((f) => f()); };
export const watch = (f: () => void) => (subs.add(f), () => { subs.delete(f); });
export const use = () => useSyncExternalStore(watch, get);
