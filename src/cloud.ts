// The online copy: signing in, and keeping every phone of the salon up to date.
// The phone always saves first. Everything here may fail or wait without stopping the salon's work.
import { absorb, blank, joinRows, live, type Data } from './core';
import { addRows, cloud, data, emit, leave, nextUp, onChange, replaceAll, settle, sheet, toast, waiting, type Cloud } from './store';
import { MAX_PUSH, type Change, type Me, type SyncReply } from './wire';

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
/** Looks for news from the salon's other phones, but not more than once in five minutes unless something is waiting. */
export const check = () => { if (cloud && !cloud.lost && (waiting.size || Date.now() - last > RECHECK)) soon(0); };

/** Sends what is waiting and fetches what is new, until both sides have the same khata. */
export async function sync() {
  if (busy || !cloud || cloud.lost || !navigator.onLine) return;
  busy = true; emit();
  try {
    await alone(async () => {
      for (let more = true; more && cloud;) {
        const sent = nextUp(MAX_PUSH), mine = cloud.salon;
        const r = await post('sync', { salon: mine, since: cloud.seq, changes: sent });
        if (!cloud || cloud.salon !== mine) return;
        if (r.status === 401 || r.status === 409) { await settle(data, [], { ...cloud, lost: 1 }); return; }
        if (!r.ok) throw new Error(String(r.status));
        const a: SyncReply = await r.json(), got = absorb(data, a.rows);
        if (!cloud || (cloud as Cloud).salon !== mine) return;
        await settle(got.data, got.changed, { ...(cloud as Cloud), seq: a.seq, at: Date.now() }, sent);
        more = a.more || (sent.length > 0 && waiting.size > 0);
      }
      fails = 0; last = Date.now();
    });
  } catch { fails++; }
  busy = false; emit();
  // Something new was written meanwhile, or the server could not be reached: try again, less and less often.
  if (fails) soon(Math.min(RECHECK, 15000 * 2 ** fails)); else if (waiting.size) soon(3000);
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
document.addEventListener('visibilitychange', () => document.hidden ? waiting.size && soon(0) : check());
