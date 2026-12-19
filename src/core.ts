// Money and record rules. No UI in here, so every rule can be tested.
import { KINDS, type Change } from './wire';
export type Pay = 'cash' | 'upi' | 'udhaar';
export type Lang = 'hi' | 'bho' | 'mr' | 'en';
/** `u` is the last change time and `del` marks a struck-out record. Both are what lets several phones share one khata. */
export interface Rec { id: string; u: number; del?: 1 }
export interface Service extends Rec { k?: string; name?: string; icon: string; price: number; sort: number }
/** `pin` is asked for on the counter phone. The counter phone itself only gets `lock`, a fingerprint of it. */
export interface Staff extends Rec { name: string; cut: number; pin?: string; lock?: string }
/** On a staff phone the number is left out and `tail` holds its last two digits, to tell two Rajus apart. */
export interface Customer extends Rec { name: string; phone: string; tail?: string }
export interface Item { sid: string; k?: string; name?: string; price: number; n: number }
/** `old` is a due carried over from the paper diary: it is owed, but it is not a sale made in the app.
 *  The rest is for entries from a staff phone: `by` is the phone, `at` when it reached the server, `list` the price on the rate list if another amount was taken.
 *  `wait` is udhaar the owner has not agreed to yet (for a new person, `cname` and `cphone`), `ask` a wish to have it struck out, `ok` means the owner has checked it. */
export interface Entry extends Rec { ts: number; items: Item[]; total: number; pay: Pay; staff?: string; cust?: string; old?: 1; by?: string; at?: number; list?: number; wait?: 1; ask?: 1; ok?: 1; cname?: string; cphone?: string }
/** One day's cash check. The id is the day. `start` was in the drawer already, `out` was taken from it, `cash` is what was counted. */
export interface Close extends Rec { start: number; out: number; should: number; cash?: number }
export interface Jama extends Rec { ts: number; cust: string; amt: number; pay: 'cash' | 'upi' }
export interface Kharcha extends Rec { ts: number; k: string; amt: number; staff?: string }
export interface Stock extends Rec { name: string; qty: number; low: number }
export interface Settings { lang: Lang; salon: string; owner: string; upi: string; voice: boolean; pin: string; pinReset: number; started: number; ready: boolean; ratesSeen: boolean; backed: number; lastStaff: string; shopU: number }
export interface Data { entries: Entry[]; jama: Jama[]; kharcha: Kharcha[]; customers: Customer[]; staff: Staff[]; services: Service[]; stock: Stock[]; closes: Close[]; settings: Settings }
export const LISTS = ['entries', 'jama', 'kharcha', 'customers', 'staff', 'services', 'stock', 'closes'] as const;
export type ListName = typeof LISTS[number];

export const TRIAL_DAYS = 30, PRICE = 399, DAY = 864e5;
export const uid = () => crypto.randomUUID();
export const live = <T extends Rec>(a: T[]) => a.filter(x => !x.del);
/** Entries that count. Udhaar from a staff phone counts only once the owner has agreed to it. */
export const counted = (d: Data) => d.entries.filter(x => !x.del && !x.wait);
export const sum = <T>(a: T[], f: (x: T) => number) => a.reduce((s, x) => s + f(x), 0);
export const inr = (n: number) => (n < 0 ? '−' : '') + '₹' + Math.abs(Math.round(n)).toLocaleString('en-IN');
export const dayStart = (ts: number) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const addDays = (ts: number, n: number) => { const d = new Date(ts); d.setDate(d.getDate() + n); return d.getTime(); };
export const monthStart = (ts: number, off = 0) => { const d = new Date(ts); return new Date(d.getFullYear(), d.getMonth() + off, 1).getTime(); };
export const cleanPhone = (s: string) => { const d = s.replace(/\D/g, ''); return d.length > 10 ? d.slice(-10) : d; };
export const okPhone = (s: string) => /^[6-9]\d{9}$/.test(s);
export const okUpi = (s: string) => /^[\w.-]{2,}@[a-zA-Z][\w.-]+$/.test(s);

/** From `from` up to, but not including, `to`. An old due paid back is money received, not a new sale. */
export function totals(d: Data, from: number, to = Infinity) {
  const on = (x: { ts: number }) => x.ts >= from && x.ts < to;
  const e = counted(d).filter(x => on(x) && !x.old), j = live(d.jama).filter(on), k = live(d.kharcha).filter(on);
  const by = (p: Pay) => sum(e.filter(x => x.pay === p), x => x.total);
  const cash = by('cash') + sum(j.filter(x => x.pay === 'cash'), x => x.amt);
  const upi = by('upi') + sum(j.filter(x => x.pay === 'upi'), x => x.amt);
  const spent = sum(k, x => x.amt);
  return { count: e.length, sales: sum(e, x => x.total), cash, upi, udhaar: by('udhaar'), received: cash + upi, spent, left: cash + upi - spent };
}

export const due = (d: Data, cust: string) =>
  sum(counted(d).filter(e => e.cust === cust && e.pay === 'udhaar'), e => e.total) - sum(live(d.jama).filter(j => j.cust === cust), j => j.amt);
export const dues = (d: Data) => live(d.customers).map(c => ({ c, amt: due(d, c.id) })).filter(x => x.amt > 0).sort((a, b) => b.amt - a.amt);

/** Their share grows only from entries the owner wrote or has checked. `open` is the work still to be checked. */
export function staffMonth(d: Data, s: Staff, now: number) {
  const from = monthStart(now), e = counted(d).filter(x => x.staff === s.id && x.ts >= from), work = sum(e, x => x.total), open = sum(e.filter(x => !checked(x)), x => x.total);
  const earned = Math.round((work - open) * s.cut / 100), paid = sum(live(d.kharcha).filter(k => k.staff === s.id && k.ts >= from), k => k.amt);
  return { count: e.length, work, open, earned, paid, left: earned - paid };
}

// ── The owner's check on entries from staff phones ──
export const checked = (e: Entry) => !e.by || !!e.ok;
export const dayKey = (ts: number) => { const d = new Date(ts), p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
export const dayOf = (key: string) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
/** Anything about an entry the owner should look at twice. */
export const odd = (e: Entry) => ({ list: e.list !== undefined && e.list !== e.total ? e.list : undefined, late: !!e.at && dayStart(e.at) !== dayStart(e.ts) });

/** Everything that waits for the owner: udhaar to agree to, entries staff want removed, and days not checked yet. */
export function waitingFor(d: Data) {
  const e = live(d.entries), days = new Map<string, Entry[]>();
  for (const x of e) if (!x.wait && !checked(x)) { const k = dayKey(x.ts); days.set(k, [...(days.get(k) || []), x]); }
  return { udhaar: e.filter(x => x.wait && !x.ask), asks: e.filter(x => x.ask), days: [...days].sort(([a], [b]) => a < b ? 1 : -1) };
}

/** What a staff phone still holds: a person's last two days, or the counter's last few of today. Unsent entries always stay. */
export function deskKeep(list: Entry[], counter: boolean, unsent: (id: string) => boolean, now: number) {
  const day = dayStart(now), last = new Set(list.filter(e => e.ts >= day).sort((a, b) => b.ts - a.ts).slice(0, 5).map(e => e.id));
  return list.filter(e => unsent(e.id) || (counter ? last.has(e.id) : e.ts >= addDays(day, -1)));
}

/** The owner says yes to an udhaar. A new person is matched by phone number first, so nobody ends up in the khata twice. */
export function agree(d: Data, e: Entry, id: string = uid()): { entry: Entry; customer?: Omit<Customer, 'u'> } {
  const { wait, cname, cphone, ...left } = e, rest: Entry = { ...left, ok: 1 }, known = e.cust && d.customers.some(c => c.id === e.cust && !c.del);
  if (known) return { entry: rest };
  const name = (cname || '').trim() || '?', same = live(d.customers).find(c => cphone ? c.phone === cphone : !c.phone && c.name.trim().toLowerCase() === name.toLowerCase());
  return same ? { entry: { ...rest, cust: same.id } } : { entry: { ...rest, cust: id }, customer: { id, name, phone: cphone || '' } };
}

/** One day's work per person, with the owner under ''. */
export function dayWork(d: Data, from: number) {
  const m = new Map<string, Entry[]>(); for (const x of counted(d)) if (!x.old && x.ts >= from && x.ts < addDays(from, 1)) m.set(x.staff || '', [...(m.get(x.staff || '') || []), x]);
  return [...m].map(([staff, list]) => ({ staff, list: list.sort((a, b) => a.ts - b.ts), total: sum(list, x => x.total) })).sort((a, b) => b.total - a.total);
}
/** What the cash drawer should hold at the end of a day. `out` starts as the day's expenses, but rent paid from the bank never left the drawer, so it can be changed. */
export function drawer(d: Data, from: number, start?: number, out?: number) {
  const x = totals(d, from, addDays(from, 1)), key = dayKey(from), c = live(d.closes).find(c => c.id === key), before = live(d.closes).filter(c => c.id < key).sort((a, b) => a.id < b.id ? 1 : -1)[0];
  const s = start ?? c?.start ?? before?.start ?? 0, o = out ?? c?.out ?? x.spent;
  return { start: s, cash: x.cash, out: o, should: s + x.cash - o, upi: x.upi, done: c };
}

export function topServices(d: Data, from: number, to: number) {
  const m = new Map<string, { item: Item; n: number }>();
  for (const e of counted(d)) if (e.ts >= from && e.ts < to) for (const i of e.items) {
    const key = i.k || i.name || '', x = m.get(key) || { item: i, n: 0 };
    x.n += i.n; m.set(key, x);
  }
  return [...m.values()].sort((a, b) => b.n - a.n);
}

export const lastVisit = (d: Data, cust: string) => counted(d).reduce((m, e) => e.cust === cust && !e.old && e.ts > m ? e.ts : m, 0);
export const trialLeft = (started: number, now: number) => Math.max(0, TRIAL_DAYS - Math.round((dayStart(now) - dayStart(started)) / DAY));
export const upiLink = (pa: string, pn: string, am: number) => `upi://pay?pa=${encodeURIComponent(pa).replace('%40', '@')}&pn=${encodeURIComponent(pn)}&am=${am.toFixed(2)}&cu=INR`;
export const waLink = (phone: string, text: string) => `https://wa.me/${phone ? '91' + phone : ''}?text=${encodeURIComponent(text)}`;

// ── Voice: "बाल दाढ़ी डेढ़ सौ नकद" ─────────────────────────────
const ALIAS: Record<string, string[]> = {
  kidcut: ['बच्चे के बाल', 'बच्चे की कटिंग', 'बच्चा कटिंग', 'लइका के बाल', 'मुलांचे केस', 'kids cut', 'kid cut', 'child haircut'],
  color: ['बाल कलर', 'हेयर कलर', 'हेअर कलर', 'कलर', 'डाई', 'hair colour', 'hair color', 'colour', 'color', 'dye'],
  cut: ['बाल कटिंग', 'हेयर कटिंग', 'हेयर कट', 'हेयरकट', 'कटिंग', 'बाल', 'केस', 'hair cutting', 'hair cut', 'haircut', 'cutting', 'baal'],
  beard: ['दाढ़ी सेट', 'दाढी सेट', 'दाढ़ी ट्रिम', 'ट्रिम', 'beard trim', 'trim', 'beard'],
  shave: ['शेविंग', 'शेव', 'दाढ़ी', 'दाढी', 'shaving', 'shave', 'dadhi'],
  massage: ['हेड मसाज', 'मसाज', 'मालिश', 'चंपी', 'massage', 'champi'],
  facial: ['फेशियल', 'facial'], wash: ['हेयर वॉश', 'हेअर वॉश', 'बाल धुलाई', 'शैंपू', 'शैम्पू', 'hair wash', 'shampoo', 'wash'],
  thread: ['थ्रेडिंग', 'आइब्रो', 'आईब्रो', 'threading', 'eyebrow'], wax: ['वैक्सिंग', 'वॅक्सिंग', 'वैक्स', 'waxing', 'wax'],
  cleanup: ['क्लीनअप', 'क्लीन अप', 'cleanup', 'clean up'], mehndi: ['मेहंदी', 'मेंहदी', 'mehndi', 'mehendi'],
  bridal: ['दुल्हन मेकअप', 'ब्राइडल', 'दुल्हन', 'मेकअप', 'bridal', 'makeup'], straight: ['स्ट्रेटनिंग', 'स्मूदनिंग', 'straightening', 'smoothening'],
};
const PAYW: [Pay, string[]][] = [
  ['udhaar', ['उधारी', 'उधार', 'बाकी', 'udhaar', 'udhar', 'baaki', 'baki']],
  ['upi', ['यूपीआई', 'यू पी आई', 'यूपीआय', 'ऑनलाइन', 'फोन पे', 'फोनपे', 'फ़ोन पे', 'गूगल पे', 'जी पे', 'पेटीएम', 'upi', 'online', 'phone pe', 'phonepe', 'google pay', 'gpay', 'paytm']],
  ['cash', ['नकद', 'नगद', 'कैश', 'रोख', 'cash', 'nakad']],
];
const NUM: Record<string, number> = {
  एक: 1, दो: 2, दोन: 2, तीन: 3, चार: 4, पांच: 5, पाँच: 5, पाच: 5, छह: 6, छः: 6, सहा: 6, सात: 7, आठ: 8, नौ: 9, नऊ: 9, दस: 10, ग्यारह: 11, बारह: 12, पंद्रह: 15, पन्द्रह: 15,
  बीस: 20, वीस: 20, पच्चीस: 25, तीस: 30, पैंतीस: 35, चालीस: 40, चाळीस: 40, पैंतालीस: 45, पचास: 50, पन्नास: 50, पचपन: 55, साठ: 60, पैंसठ: 65, सत्तर: 70, पचहत्तर: 75, अस्सी: 80, ऐंशी: 80, पचासी: 85, नब्बे: 90, नव्वद: 90, पंचानवे: 95,
  डेढ़: 1.5, ढाई: 2.5, शंभर: 100, दीडशे: 150, दोनशे: 200, अडीचशे: 250, तीनशे: 300, चारशे: 400, पाचशे: 500,
};
// NFC keeps letters like ढ़ in one agreed form, so typed words and the phone's words compare equal.
const nf = (s: string) => s.normalize('NFC').toLowerCase();
const NUMS = new Map(Object.entries(NUM).map(([k, v]) => [nf(k), v]));
const [SAU, HAZ1, HAZ2, HAZ3, SADHE, SAWA] = ['सौ', 'हज़ार', 'हजार', 'हज़ार', 'साढ़े', 'सवा'].map(nf);

/** Reads every amount in a phrase. A number it cannot make sense of is left out rather than guessed. */
function amounts(s: string) {
  const out: number[] = []; let total = 0, cur: number | null = null, pre = 0, bad = false, on = false;
  const end = () => { if (on && !bad) out.push(total + (cur ?? 0)); total = 0; cur = null; pre = 0; bad = false; on = false; };
  for (const w of s.split(/[\s।.!?₹]+/).filter(Boolean)) {
    const dig = w.replace(/,/g, '').match(/^(\d+)(रु|rs|\/-)?/), v = NUMS.get(w);
    if (dig) { end(); out.push(+dig[1]); }
    else if (w === SADHE) { pre = .5; on = true; } else if (w === SAWA) { pre = .25; on = true; }
    else if (w === SAU) { total += ((cur ?? 1) + (cur === null ? pre : 0)) * 100; cur = null; pre = 0; on = true; }
    else if (w === HAZ1 || w === HAZ2 || w === HAZ3) { total += ((cur ?? 1) + (cur === null ? pre : 0)) * 1000; cur = null; pre = 0; on = true; }
    else if (v !== undefined) { on = true; if (cur === null) { cur = v + pre; pre = 0; } else if (cur >= 100 && v < 100) cur += v; else bad = true; }
    else end();
  }
  end();
  return out;
}

/** Only fills the form. Nothing is ever saved from voice alone. */
export function parseVoice(raw: string, services: Service[]) {
  let s = ` ${nf(raw)} `, pay: Pay | undefined; const items: { id: string; n: number }[] = [];
  for (const [p, ws] of PAYW) for (const w of ws.map(nf)) if (s.includes(w)) { pay ??= p; s = s.split(w).join(' | '); }
  const words = services.flatMap(x => [...(x.k ? ALIAS[x.k] || [] : []), ...(x.name ? [x.name] : [])].map(w => ({ w: nf(w).trim(), id: x.id }))).filter(x => x.w).sort((a, b) => b.w.length - a.w.length);
  for (const { w, id } of words) {
    const i = s.indexOf(w); if (i < 0) continue;
    // "दो बाल" means two haircuts, so a small number just before a service is how many.
    const before = s.slice(0, i).match(/(\S+)\s+$/), q = before ? (/^\d$/.test(before[1]) ? +before[1] : NUMS.get(before[1])) : undefined;
    const n = q && Number.isInteger(q) && q < 10 ? q : 1;
    s = s.slice(0, n > 1 || q === 1 ? i - before![0].length : i) + ' | ' + s.slice(i + w.length);
    s = s.split(w).join(' | ');
    if (!items.some(x => x.id === id)) items.push({ id, n });
  }
  const a = amounts(s).filter(n => n >= 10);
  return { items, amount: a.length === 1 ? a[0] : undefined, pay };
}

// ── Starting rate lists. Every price can be changed in the app. ──
const PRESET: Record<string, [string, number][]> = {
  gents: [['cut', 80], ['shave', 40], ['beard', 60], ['kidcut', 60], ['color', 150], ['massage', 100], ['facial', 300], ['wash', 50]],
  ladies: [['thread', 40], ['cut', 200], ['facial', 400], ['cleanup', 250], ['wax', 250], ['color', 600], ['mehndi', 300], ['straight', 2500], ['bridal', 5000]],
};
PRESET.unisex = [...PRESET.gents, ...PRESET.ladies.filter(([k]) => !PRESET.gents.some(g => g[0] === k))];
export const preset = (type: string, now: number): Service[] => PRESET[type].map(([k, price], i) => ({ id: uid(), u: now, k, icon: k, price, sort: i }));

export const blank = (): Data => ({
  entries: [], jama: [], kharcha: [], customers: [], staff: [], services: [], stock: [], closes: [],
  settings: { lang: 'hi', salon: '', owner: '', upi: '', voice: true, pin: '', pinReset: 0, started: 0, ready: false, ratesSeen: false, backed: 0, lastStaff: '', shopU: 0 },
});
/** The PIN stays out of the file, because the file gets sent around on WhatsApp. */
export const makeBackup = (d: Data, now: number) => JSON.stringify({ app: 'salondesk', v: 1, at: now, data: { ...d, staff: d.staff.map(({ pin, ...s }) => s), settings: { ...d.settings, pin: '', pinReset: 0 } } });
/** Accepts a file only when every list is really a list of records, so a wrong file can never replace the khata. */
export function readBackup(text: string): Data | null {
  try {
    const o = JSON.parse(text), b = blank();
    if (o?.app !== 'salondesk' || !o.data?.settings?.ready) return null;
    for (const k of LISTS) {
      const a = k === 'closes' ? o.data[k] ?? [] : o.data[k]; // older files have no cash checks
      if (!Array.isArray(a) || a.some(x => typeof x?.id !== 'string')) return null;
      (b as any)[k] = a;
    }
    b.settings = { ...b.settings, ...o.data.settings };
    return b;
  } catch { return null; }
}

// ── Several phones, one khata ──
/** The part of the settings that belongs to the salon, not to one phone. The PIN and the language stay on each phone. */
export const shopRec = (s: Settings) => ({ id: 'shop', u: s.shopU, salon: s.salon, owner: s.owner, upi: s.upi });
const text = (x: unknown) => typeof x === 'string' ? x : '';

/** Adds records from another phone. The newer version of a record wins. Also says which records really changed. On a staff phone the server is always right (`force`). */
export function absorb(d: Data, rows: Change[], force = false): { data: Data; changed: Change[] } {
  const next: any = { ...d }, changed: Change[] = [], at = new Map<string, Map<string, number>>();
  for (const c of rows) {
    const l = KINDS[c[0]], r: any = c[1]; if (!l || typeof r?.id !== 'string') continue;
    if (l === 'shop') {
      if (force || r.u >= d.settings.shopU) { next.settings = { ...next.settings, salon: text(r.salon), owner: text(r.owner), upi: text(r.upi), shopU: r.u }; changed.push(c); }
      continue;
    }
    if (!at.has(l)) { next[l] = [...next[l]]; at.set(l, new Map(next[l].map((x: Rec, i: number) => [x.id, i]))); }
    const pos = at.get(l)!, i = pos.get(r.id);
    if (i === undefined) { pos.set(r.id, next[l].length); next[l].push(r); changed.push(c); }
    else if (force || r.u >= next[l][i].u) { next[l][i] = r; changed.push(c); }
  }
  return { data: next, changed };
}

/** Everything in a khata, ready to send. */
export const allRows = (d: Data): Change[] => [...LISTS.flatMap(l => (d[l] as Rec[]).map(r => [KINDS.indexOf(l), r] as Change)), [KINDS.indexOf('shop'), shopRec(d.settings)]];

/** What `extra` would add to `base`. The same haircut, person or phone number is matched up, so joining two khatas does not make doubles. */
export function joinRows(base: Data, extra: Data): Change[] {
  const same = new Map<string, string>(), low = (s?: string) => (s || '').trim().toLowerCase();
  const match = <T extends Rec>(b: T[], e: T[], is: (x: T, y: T) => boolean) => {
    const ids = new Set(b.map(x => x.id));
    for (const x of e) if (!ids.has(x.id)) { const y = live(b).find(y => is(x, y)); if (y) same.set(x.id, y.id); }
  };
  match(base.services, extra.services, (x, y) => x.k ? x.k === y.k : !y.k && low(x.name) === low(y.name));
  match(base.customers, extra.customers, (x, y) => !!x.phone && x.phone === y.phone);
  match(base.staff, extra.staff, (x, y) => low(x.name) === low(y.name));
  match(base.stock, extra.stock, (x, y) => low(x.name) === low(y.name));
  const to = (id?: string) => id && (same.get(id) || id), out: Change[] = [];
  LISTS.forEach(l => {
    const k = KINDS.indexOf(l), have = new Map((base[l] as Rec[]).map(x => [x.id, x.u]));
    for (const r of extra[l] as any[]) {
      if (same.has(r.id) || (have.get(r.id) ?? -1) >= (r.u || 0)) continue;
      out.push([k, { ...r, u: r.u || 0, ...(r.cust && { cust: to(r.cust) }), ...(r.staff && { staff: to(r.staff) }), ...(r.items && { items: r.items.map((i: Item) => ({ ...i, sid: to(i.sid) })) }) }]);
    }
  });
  return out;
}
