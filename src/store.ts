import { useEffect, useReducer } from 'preact/hooks';
import { clear, createStore, entries as readAll, setMany } from 'idb-keyval';
import { blank, LISTS, uid, type Data, type ListName, type Pay, type Rec, type Settings } from './core';
import { SPEECH, tr, type Key } from './i18n';

// ── Saving. The whole khata lives on the phone, so every screen works with no internet. ──
const db = createStore('salondesk', 'kv');
export let data: Data = blank();
const subs = new Set<() => void>();
export const emit = () => subs.forEach(f => f());
export function useApp() {
  const [, f] = useReducer((n: number) => n + 1, 0);
  useEffect(() => { const g = () => f(0); subs.add(g); return () => { subs.delete(g); }; }, []);
  return data;
}
// Entries are kept month by month, so saving one haircut never rewrites years of records.
const month = (ts: number) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const shard = (l: ListName, r: any) => l === 'entries' ? `entries:${month(r.ts)}` : l;
const others = 'BroadcastChannel' in window ? new BroadcastChannel('salondesk') : null;
async function write(pairs: [string, unknown][]) {
  try { await setMany(pairs, db); others?.postMessage(1); } catch { toast('notSaved', true); }
}
export async function load() {
  const d = blank();
  for (const [k, v] of await readAll<string, any>(db)) {
    if (k === 'settings') d.settings = { ...d.settings, ...v };
    else if (k.startsWith('entries:')) d.entries.push(...v);
    else if ((LISTS as readonly string[]).includes(k)) (d as any)[k] = v;
  }
  data = d; emit();
}
if (others) others.onmessage = () => { load(); };

type Put = { [L in ListName]: [L, Omit<Data[L][number], 'id' | 'u'> & Partial<Rec>] }[ListName];
/** Adds or updates records together: either all of them are saved or none are. Returns their ids. */
export function put(...recs: Put[]) {
  const keys = new Map<string, unknown>(), ids: string[] = [], next: any = { ...data };
  for (const [l, r] of recs) {
    const rec: any = { ...r, id: r.id || uid(), u: Date.now() }, i = next[l].findIndex((x: Rec) => x.id === rec.id);
    next[l] = i < 0 ? [...next[l], rec] : next[l].map((x: Rec, n: number) => n === i ? rec : x);
    ids.push(rec.id); keys.set(shard(l, rec), l);
  }
  data = next;
  write([...keys].map(([k, l]) => [k, k.startsWith('entries:') ? data.entries.filter(e => shard('entries', e) === k) : data[l as ListName]]));
  emit();
  return ids;
}
export function setS(p: Partial<Settings>) { data = { ...data, settings: { ...data.settings, ...p } }; write([['settings', data.settings]]); emit(); }
/** Used by restore and erase. The PIN on this phone stays as it is after a restore. */
export async function replaceAll(d: Data | null) {
  const pin = data.settings.pin;
  data = d ? { ...d, settings: { ...d.settings, pin } } : { ...blank(), settings: { ...blank().settings, lang: data.settings.lang } };
  const pairs = new Map<string, any>([['settings', data.settings]]);
  for (const l of LISTS) if (l !== 'entries') pairs.set(l, data[l]);
  for (const e of data.entries) { const k = shard('entries', e); pairs.set(k, [...(pairs.get(k) || []), e]); }
  try { await clear(db); await setMany([...pairs], db); others?.postMessage(1); } catch { toast('notSaved', true); }
  emit();
}

// ── Words ──
export const t = (k: Key, v?: Record<string, string | number>) => tr(data.settings.lang, k, v);
export const label = (x: { k?: string; name?: string }) => x.name || (x.k ? t(`s_${x.k}` as Key) : t('otherWork'));
export const loc = () => SPEECH[data.settings.lang] + '-u-nu-latn';
export const fdate = (ts: number, o: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) => new Intl.DateTimeFormat(loc(), o).format(ts);
export function say(text: string) {
  if (!data.settings.voice || !('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text), l = SPEECH[data.settings.lang];
  u.lang = l; u.rate = .95;
  const v = speechSynthesis.getVoices().find(x => x.lang.replace('_', '-') === l); if (v) u.voice = v;
  speechSynthesis.cancel(); speechSynthesis.speak(u);
}

// ── Screens. Each one is a step in the phone's history, so the Back button always does what people expect. ──
export interface Route { p: string; a?: string; sheet?: string; sa?: any }
const saved = history.state as Route | null;
export let route: Route = saved?.p ? { p: saved.p, a: saved.a } : { p: 'home' };
history.replaceState(route, '');
const show = (r: Route) => { const turned = r.p !== route.p || r.a !== route.a; route = r; if (!LOCKED.has(r.p)) unlocked = false; emit(); if (turned) scrollTo(0, 0); };
let after: Route | null = null;
addEventListener('popstate', e => { if (after) { const r = after; after = null; return swap(r); } show((e.state as Route) || { p: 'home' }); });
export const go = (p: string, a?: string) => { history.pushState({ p, a }, ''); show({ p, a }); };
export const swap = (r: Route) => { history.replaceState(r, ''); show(r); };
export const sheet = (name: string, sa?: any) => { const r = { p: route.p, a: route.a, sheet: name, sa }; route.sheet ? history.replaceState(r, '') : history.pushState(r, ''); show(r); };
/** Moves on from this screen, closing any open sheet first, so Back never returns to a finished step. */
export const leave = (r: Route) => { if (route.sheet) { after = r; history.back(); } else swap(r); };
export const back = () => { history.length > 1 ? history.back() : swap({ p: 'home' }); };

// ── Owner lock ──
export const LOCKED = new Set(['hisaab', 'staff', 'rates', 'backup', 'settings']);
let unlocked = false;
export const isLocked = (p: string) => LOCKED.has(p) && !!data.settings.pin && !unlocked;
export const unlock = (pin: string) => { if (pin !== data.settings.pin) return false; unlocked = true; if (data.settings.pinReset) setS({ pinReset: 0 }); emit(); return true; };
export const setPin = (pin: string) => { unlocked = true; setS({ pin, pinReset: 0 }); };
/** A forgotten PIN clears itself after a day. Everyone who opens the app sees the notice, so staff cannot do it quietly. */
export const checkPinReset = () => { const s = data.settings; if (s.pinReset && Date.now() > s.pinReset) setS({ pin: '', pinReset: 0 }); };

// ── The entry being written ──
export interface Draft { items: Record<string, number>; total: number | null; staff: string; pay?: Pay }
export let draft: Draft = { items: {}, total: null, staff: '' };
export const newDraft = () => { draft = { items: {}, total: null, staff: data.staff.some(s => s.id === data.settings.lastStaff && !s.del) ? data.settings.lastStaff : '' }; };
export const setDraft = (p: Partial<Draft>) => { draft = { ...draft, ...p }; emit(); };

// ── Short notices ──
export let note: { text: string; bad?: boolean } | null = null;
let timer = 0;
export function toast(k: Key | { text: string }, bad = false) {
  note = { text: typeof k === 'string' ? t(k) : k.text, bad }; emit();
  clearTimeout(timer); timer = window.setTimeout(() => { note = null; emit(); }, 3200);
}

// ── Put the app on the phone ──
export let installEvt: any = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; emit(); });
addEventListener('appinstalled', () => { installEvt = null; emit(); });
export const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
export const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
export async function install() { const e = installEvt; if (!e) return; installEvt = null; await e.prompt(); emit(); }
