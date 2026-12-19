import { useEffect, useReducer } from 'preact/hooks';
import { createStore, entries as readAll, promisifyRequest } from 'idb-keyval';
import { allRows, blank, LISTS, shopRec, uid, type Data, type ListName, type Pay, type Rec, type Settings } from './core';
import { SPEECH, tr, type Key } from './i18n';
import { KINDS, type Change } from './wire';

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
/** Everything in one go: either all of it is saved or none of it is, even if the phone switches off halfway. */
async function write(pairs: [string, unknown][], more?: (s: IDBObjectStore) => void) {
  try {
    await db('readwrite', s => { more?.(s); for (const [k, v] of pairs) s.put(v, k); return promisifyRequest(s.transaction); });
    others?.postMessage(1); return true;
  } catch { toast('notSaved', true); return false; }
}

// ── The online copy ──
/** Which online khata this phone belongs to. `seq` is how far it has read, `lost` means it has to sign in again.
 *  `desk` makes it a staff phone: `id` is the phone's number and `staff` whose it is, or empty on the counter. */
export interface Cloud { salon: number; email: string; seq: number; at: number; lost?: 1; desk?: { id: string; staff: string } }
export let cloud: Cloud | null = null;
/** Records changed on this phone that are not online yet, by "kind:id", with the change time. Saved in the same step as the record, so none is forgotten. */
export let waiting = new Map<string, number>();
let changed = () => {};
export const onChange = (f: () => void) => { changed = f; };
const name = (k: number, id: string) => `${k}:${id}`, SHOP = KINDS.indexOf('shop');
const queue = (rows: Change[]): [string, unknown][] => cloud ? rows.map(([k, r]) => { waiting.set(name(k, r.id), r.u); return [`w:${name(k, r.id)}`, r.u]; }) : [];
/** The next records to send, newest version of each. */
export function nextUp(max: number): Change[] {
  const out: Change[] = []; let size = 0;
  for (const key of waiting.keys()) {
    const i = key.indexOf(':'), k = +key.slice(0, i), id = key.slice(i + 1);
    const r = k === SHOP ? shopRec(data.settings) : (data[KINDS[k] as ListName] as Rec[])?.find(x => x.id === id);
    if (!r) { waiting.delete(key); continue; }
    out.push([k, r as Change[1]]); size += JSON.stringify(r).length;
    if (out.length >= max || size > 300000) break;
  }
  return out;
}
const shardsOf = (rows: Change[]) => {
  const keys = new Map<string, ListName | 'settings'>();
  for (const [k, r] of rows) k === SHOP ? keys.set('settings', 'settings') : keys.set(shard(KINDS[k] as ListName, r), KINDS[k] as ListName);
  return [...keys].map(([k, l]): [string, unknown] => [k, k.startsWith('entries:') ? data.entries.filter(e => shard('entries', e) === k) : data[l]]);
};
/** Takes in records from another phone, and ticks off the ones that have reached the server. */
export function settle(d: Data, rows: Change[], c: Cloud | null, sent: Change[] = []) {
  data = d; cloud = c;
  for (const [k, r] of sent) if (waiting.get(name(k, r.id))! <= r.u) waiting.delete(name(k, r.id));
  const p = write([...shardsOf(rows), ['cloud', c]], s => {
    // Changed again while it was being sent? Then it stays in the queue.
    for (const [k, r] of sent) { const key = `w:${name(k, r.id)}`; s.get(key).onsuccess = e => { if ((e.target as IDBRequest).result <= r.u) s.delete(key); }; }
  });
  emit(); return p;
}
/** Adds records and puts them in the queue for the server. */
export function addRows(d: Data, rows: Change[]) { data = d; const p = write([...shardsOf(rows), ...queue(rows)]); emit(); changed(); return p; }

export async function load() {
  const d = blank(); let c: Cloud | null = null; const w = new Map<string, number>();
  for (const [k, v] of await readAll<string, any>(db)) {
    if (k === 'settings') d.settings = { ...d.settings, ...v };
    else if (k.startsWith('entries:')) d.entries.push(...v);
    else if (k.startsWith('w:')) w.set(k.slice(2), v);
    else if (k === 'cloud') c = v;
    else if ((LISTS as readonly string[]).includes(k)) (d as any)[k] = v;
  }
  data = d; cloud = c; waiting = w; emit();
}
if (others) others.onmessage = () => { load(); };

type Put = { [L in ListName]: [L, Omit<Data[L][number], 'id' | 'u'> & Partial<Rec>] }[ListName];
/** Adds or updates records together: either all of them are saved or none are. Returns their ids. */
export function put(...recs: Put[]) {
  const rows: Change[] = [], next: any = { ...data };
  for (const [l, r] of recs) {
    const id = r.id || uid(), i = next[l].findIndex((x: Rec) => x.id === id);
    // Always later than the version it replaces, even when this phone's clock runs behind.
    const rec: any = { ...r, id, u: Math.max(Date.now(), i < 0 ? 0 : next[l][i].u + 1) };
    next[l] = i < 0 ? [...next[l], rec] : next[l].map((x: Rec, n: number) => n === i ? rec : x);
    rows.push([KINDS.indexOf(l), rec]);
  }
  addRows(next, rows);
  return rows.map(([, r]) => r.id);
}
export function setS(p: Partial<Settings>) {
  const s = { ...data.settings, ...p }, shop = 'salon' in p || 'owner' in p || 'upi' in p;
  if (shop) s.shopU = Math.max(Date.now(), data.settings.shopU + 1);
  data = { ...data, settings: s };
  if (shop) addRows(data, [[SHOP, shopRec(s)]]); else { write([['settings', s]]); emit(); }
}
/** Puts a whole khata in place of the one on this phone. The PIN on this phone stays as it is. `send` queues all of it for the server. */
export async function replaceAll(d: Data | null, c: Cloud | null = null, send = false) {
  const { pin, lang, voice } = data.settings;
  data = d ? { ...d, settings: { ...d.settings, pin } } : { ...blank(), settings: { ...blank().settings, lang, voice } };
  cloud = c; waiting = new Map();
  const p = write([...everything(), ['cloud', c], ...(send ? queue(allRows(data)) : [])], s => s.clear());
  emit(); changed(); return p;
}
const everything = () => {
  const pairs = new Map<string, unknown>(LISTS.filter(l => l !== 'entries').map(l => [l, data[l]]));
  for (const [k, v] of shardsOf(allRows(data))) pairs.set(k, v);
  return pairs;
};
/** Keeps only `d` on this phone: a staff phone lets go of old entries. What still has to be sent stays in the queue. */
export function rewrite(d: Data, c: Cloud) {
  data = d; cloud = c;
  const p = write([...everything(), ['cloud', c], ...[...waiting].map(([k, u]): [string, unknown] => ['w:' + k, u])], s => s.clear());
  emit(); return p;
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
export const LOCKED = new Set(['hisaab', 'staff', 'rates', 'backup', 'settings', 'check', 'close']);
let unlocked = false;
export const isLocked = (p: string) => LOCKED.has(p) && !!data.settings.pin && !unlocked;
export const unlock = (pin: string) => { if (pin !== data.settings.pin) return false; unlocked = true; if (data.settings.pinReset) setS({ pinReset: 0 }); emit(); return true; };
export const setPin = (pin: string) => { unlocked = true; setS({ pin, pinReset: 0 }); };
/** A forgotten PIN clears itself after a day. Everyone who opens the app sees the notice, so staff cannot do it quietly. */
export const checkPinReset = () => { const s = data.settings; if (s.pinReset && Date.now() > s.pinReset) setS({ pin: '', pinReset: 0 }); };

// ── The entry being written ──
export interface Draft { items: Record<string, number>; total: number | null; staff: string; pay?: Pay }
export let draft: Draft = { items: {}, total: null, staff: '' };
export const newDraft = (who?: string) => { draft = { items: {}, total: null, staff: who ?? (cloud?.desk ? cloud.desk.staff : data.staff.some(s => s.id === data.settings.lastStaff && !s.del) ? data.settings.lastStaff : '') }; };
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
