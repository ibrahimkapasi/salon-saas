// The online copy: signing in, and keeping every phone of the salon up to date.
// The phone always saves first. Everything here may fail or wait without stopping the salon's work.
import { absorb, blank, deskKeep, joinRows, live, type Data, type Entry, type Lang } from './core';
import type { Key } from './i18n';
import { addRows, cloud, data, emit, leave, nextUp, onChange, replaceAll, rewrite, settle, sheet, toast, waiting, type Cloud } from './store';
import { MAX_PUSH, MAX_WORK, type Change, type Invite, type Me, type PhoneInfo, type SyncReply, type Work } from './wire';

export let busy = false;
let timer = 0, fails = 0, last = 0;
const RECHECK = 5 * 60000;

const post = (path: string, body: unknown = {}) => {
  const text = JSON.stringify(body);
  // keepalive lets the last entry go out even when the app is closed straight after it.
  return fetch('/api/' + path, { method: 'POST', body: text, headers: { 'Content-Type': 'application/json' }, keepalive: text.length < 20000 });
};
const alone = (f: () => Promise<void>) => navigator.locks ? navigator.locks.request('salondesk-sync', { ifAvailable: true }, async l => { if (l) await f(); }) : f();

export const soon = (ms = 1500) => { clearTimeout(timer); timer = window.setTimeout(sync, ms); };
/** Looks for news from the salon's other phones: every five minutes, or every minute for an owner whose staff write on their own phones. */
const pause = () => !cloud?.desk && data.entries.slice(-80).some(e => e.by) ? 55000 : RECHECK;
export const check = (after = pause()) => { if (cloud && !cloud.lost && (waiting.size || Date.now() - last > after)) soon(0); };
const unsent = (e: Entry) => waiting.has('0:' + e.id);
/** A staff phone sends only what was done and how it was paid. Names, rates and the rest are filled in by the server. */
const toWork = (e: Entry): Work => ({ id: e.id, ts: e.ts, items: e.items.slice(0, 30).map(i => ({ sid: i.sid, n: Math.min(i.n, 50) })), total: Math.min(e.total, 999999), pay: e.pay, staff: e.staff, cust: e.cust, cname: e.cname, cphone: e.cphone, ask: e.ask });

/** Sends what is waiting and fetches what is new, until both sides have the same khata. */
export async function sync() {
  if (busy || !cloud || cloud.lost || !navigator.onLine) return;
  busy = true; emit();
  try {
    await alone(async () => {
      for (let more = true; more && cloud;) {
        const desk = cloud.desk, sent = nextUp(desk ? MAX_WORK : MAX_PUSH), mine = cloud.salon;
        const r = desk ? await post('work', { phone: desk.id, since: cloud.seq, add: sent.map(c => toWork(c[1] as unknown as Entry)) }) : await post('sync', { salon: mine, since: cloud.seq, changes: sent });
        if (!cloud || cloud.salon !== mine) return;
        // Switched off by the owner: the names and rates leave this phone too. Only what was never sent stays, to be shown.
        if (desk && (r.status === 401 || r.status === 409)) { await rewrite({ ...blank(), entries: data.entries.filter(unsent), settings: { ...data.settings, upi: '' } }, { ...cloud, lost: 1 }); return; }
        if (r.status === 401 || r.status === 409) { await settle(data, [], { ...cloud, lost: 1 }); return; }
        if (!r.ok) throw new Error(String(r.status));
        const a: SyncReply = await r.json(), was = new Map(sent.map(([k, x]) => [`${k}:${x.id}`, x.u]));
        // An entry touched on a staff phone while the reply was on its way keeps that change until it is sent too.
        const got = absorb(data, desk ? a.rows.filter(([k, x]) => !(waiting.get(`${k}:${x.id}`)! > (was.get(`${k}:${x.id}`) ?? -1))) : a.rows, !!desk);
        if (!cloud || (cloud as Cloud).salon !== mine) return;
        await settle(got.data, got.changed, { ...(cloud as Cloud), seq: a.seq, at: Date.now() }, sent);
        if (desk) { const keep = deskKeep(data.entries, !desk.staff, id => waiting.has('0:' + id), Date.now()); if (keep.length < data.entries.length) await rewrite({ ...data, entries: keep }, cloud); }
        more = a.more || (sent.length > 0 && waiting.size > 0);
      }
      fails = 0; last = Date.now();
    });
  } catch { fails++; }
  busy = false; emit();
  // Something new was written meanwhile, or the server could not be reached: try again, less and less often.
  if (fails) soon(Math.min(RECHECK, 15000 * 2 ** fails)); else if (waiting.size) soon(3000);
}

// ── Staff phones ──
export const print = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
/** The phones the owner has connected, as last heard from the server. */
export let phones: PhoneInfo[] | null = null;
export async function loadPhones() {
  if (!cloud || cloud.lost || cloud.desk) return;
  try { const r = await fetch('/api/phones'); if (r.ok) { phones = await r.json(); emit(); } } catch { /* shown next time */ }
}
export async function invite(staff: string): Promise<Invite> {
  // Someone just added to the list has to be known online before their phone can be connected.
  for (let i = 0; i < 20 && waiting.size; i++) { await sync(); if (waiting.size) await new Promise(r => setTimeout(r, 300)); }
  const r = await post('invite', { staff }); if (!r.ok) throw r.status === 409 ? 'many' : 'net';
  return r.json();
}
export async function unlink(id: string) { try { const r = await post('unlink', { id }); if (r.ok) await loadPhones(); return r.ok; } catch { return false; } }
/** The code from the owner's QR. It sits after the #, so it is never sent along when the page is fetched. */
export let code = /^#j=([0-9a-f]{32})$/.exec(location.hash)?.[1] || '';
if (code) history.replaceState(history.state, '', '/');
addEventListener('hashchange', () => { if (location.hash.startsWith('#j=')) location.reload(); });
export const dropCode = () => { code = ''; emit(); };
export async function joinShop(c: string, lang: Lang): Promise<Key | null> {
  try {
    const r = await post('join', { code: c }); if (r.status === 410) return 'codeOld'; if (!r.ok) return 'waitNet';
    const p: { id: string; salon: number; staff: string } = await r.json(), s = blank().settings;
    await replaceAll({ ...blank(), settings: { ...s, lang, voice: data.settings.voice, ready: true, ratesSeen: true, started: Date.now() } }, { salon: p.salon, email: '', seq: 0, at: Date.now(), desk: { id: p.id, staff: p.staff } });
    navigator.storage?.persist?.().catch(() => {}); await sync(); return null;
  } catch { return 'waitNet'; }
}

// ── Signing in ──
let found: { me: Me; online: Data; seq: number } | null = null;
export const foundShop = () => found && { name: found.online.settings.salon, email: found.me.email, mine: live(data.entries).length };
const link = (me: Me, seq: number): Cloud => ({ salon: me.salon, email: me.email, seq, at: Date.now() });
const signed = (d: Data, me: Me): Data => ({ ...d, settings: { ...d.settings, started: me.started } });
/** What this phone keeps for itself when it opens the online khata. */
const opened = (online: Data, me: Me): Data => {
  const { lang, voice, backed, lastStaff } = data.settings;
  return signed({ ...online, settings: { ...online.settings, lang, voice, backed, lastStaff, ready: true, ratesSeen: true } }, me);
};

/** Runs when the app opens again after Google's page. */
export async function finishSignIn() {
  const q = new URLSearchParams(location.search).get('in'); if (!q) return;
  history.replaceState(history.state, '', '/');
  if (q !== '1') return toast('signBad', true);
  busy = true; emit();
  try {
    const r = await fetch('/api/me'); if (!r.ok) throw 0;
    const me: Me = await r.json();
    if (cloud && cloud.salon !== me.salon && cloud.email !== me.email) { await post('logout'); toast('signOther', true); }
    // The same person with a new salon number means the online khata was erased from another phone. This phone's khata starts a new one.
    else if (cloud?.salon === me.salon) { await settle(signed(data, me), [], { ...cloud, email: me.email, lost: undefined }); toast('signDone'); soon(0); }
    else await join(me);
  } catch { toast('signBad', true); }
  busy = false; emit();
}

async function join(me: Me) {
  const rows: Change[] = []; let seq = 0;
  for (let more = me.seq > 0; more;) {
    const r = await post('sync', { salon: me.salon, since: seq, changes: [] }); if (!r.ok) throw 0;
    const a: SyncReply = await r.json(); rows.push(...a.rows); seq = a.seq; more = a.more;
  }
  const online = absorb(blank(), rows).data, mine = data;
  if (!online.settings.salon) { await replaceAll(signed(mine, me), link(me, seq), mine.settings.ready); toast('signDone'); return; }
  // Only set up on this phone, nothing written yet: simply open the online khata.
  const empty = !mine.settings.ready || !(['entries', 'jama', 'kharcha', 'customers', 'staff', 'stock'] as const).some(l => live<any>(mine[l]).length);
  if (empty) { await replaceAll(opened(online, me), link(me, seq)); toast('signDone'); return; }
  found = { me, online, seq }; sheet('join');
}
export async function chooseJoin(both: boolean) {
  const f = found; if (!f) return; found = null;
  const base = opened(f.online, f.me), extra = both ? joinRows(f.online, data) : [];
  await replaceAll(base, link(f.me, f.seq));
  if (extra.length) addRows(absorb(base, extra).data, extra);
  leave({ p: 'home' }); toast('signDone');
}
/** They closed the question without choosing, so nothing is joined and this phone is not signed in. */
export function dropJoin() { if (found) { found = null; post('logout').catch(() => {}); } }

/** The khata leaves this phone only after every entry has reached the server. */
export async function signOut() {
  await sync();
  if (waiting.size || !cloud || cloud.lost) return toast('waitNet', true);
  try { const r = await post('logout'); if (!r.ok && r.status !== 401) throw 0; } catch { return toast('waitNet', true); }
  await replaceAll(null); leave({ p: 'home' });
}
export async function eraseAll() {
  if (cloud) { try { const r = await post('erase'); if (!r.ok) return toast(r.status === 401 ? 'signAgain' : 'waitNet', true); } catch { return toast('waitNet', true); } }
  await replaceAll(null); leave({ p: 'home' });
}
/** A backup file replaces a khata that is only on this phone. With an online khata it only fills in what is missing. */
export async function restoreFile(d: Data) {
  if (!cloud) return replaceAll(d);
  if (!data.settings.ready) return replaceAll({ ...d, settings: { ...d.settings, started: data.settings.started } }, cloud, true);
  const rows = joinRows(data, d); return addRows(absorb(data, rows).data, rows);
}

onChange(() => soon());
addEventListener('online', () => soon(0));
document.addEventListener('visibilitychange', () => document.hidden ? waiting.size && soon(0) : check(15000));
