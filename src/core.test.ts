import { describe, expect, it } from 'vitest';
import { absorb, addDays, agree, allRows, blank, checked, cleanPhone, dayKey, dayOf, dayStart, dayWork, deskKeep, drawer, due, dues, inr, joinRows, lastVisit, makeBackup, monthStart, okPhone, okUpi, parseVoice, preset, readBackup, staffMonth, odd, topServices, totals, trialLeft, upiLink, waitingFor, waLink, type Data, type Entry } from './core';
import { T } from './i18n';
import { KINDS, type Change } from './wire';

const now = new Date(2026, 11, 19, 15).getTime(), r = (id: string) => ({ id, u: 0 });
const cut = { sid: 'x', k: 'cut', price: 80, n: 1 };
const d = (): Data => ({
  ...blank(), settings: { ...blank().settings, ready: true, pin: '4321', salon: 'Raju' },
  customers: [{ ...r('c1'), name: 'Raju', phone: '9876543210' }], staff: [{ ...r('s1'), name: 'Amit', cut: 40 }],
  entries: [
    { ...r('e1'), ts: now, items: [cut], total: 120, pay: 'cash', staff: 's1' }, { ...r('e2'), ts: now, items: [{ ...cut, n: 2 }], total: 80, pay: 'upi' },
    { ...r('e3'), ts: now, items: [], total: 300, pay: 'udhaar', cust: 'c1', staff: 's1' }, { ...r('e4'), ts: now, items: [cut], total: 999, pay: 'cash', del: 1 },
    { ...r('e5'), ts: monthStart(now) - 1, items: [], total: 500, pay: 'cash', staff: 's1' },
  ],
  jama: [{ ...r('j1'), ts: now, cust: 'c1', amt: 100, pay: 'cash' }],
  kharcha: [{ ...r('k1'), ts: now, k: 'blade', amt: 50 }, { ...r('k2'), ts: now, k: 'staff', amt: 60, staff: 's1' }],
});

describe('money', () => {
  it('splits sales, money received and dues', () => expect(totals(d(), monthStart(now))).toEqual({ count: 3, sales: 500, cash: 220, upi: 80, udhaar: 300, received: 300, spent: 110, left: 190 }));
  it('takes repayments off the due and drops people who owe nothing', () => {
    expect(dues(d())[0].amt).toBe(200);
    const x = d(); x.jama[0].amt = 300; expect(dues(x)).toEqual([]);
  });
  it('counts an old diary due as owed but never as a sale or a visit', () => {
    const x = d(); x.entries.push({ ...r('o'), ts: now + 5, items: [], total: 700, pay: 'udhaar', cust: 'c1', old: 1 });
    expect(dues(x)[0].amt).toBe(900); expect(totals(x, monthStart(now)).sales).toBe(500); expect(lastVisit(x, 'c1')).toBe(now);
  });
  it('works out staff share for this month only', () => expect(staffMonth(d(), d().staff[0], now)).toEqual({ count: 2, work: 420, open: 0, earned: 168, paid: 60, left: 108 }));
  it('counts services, not struck-out ones', () => expect(topServices(d(), 0, Infinity).map(x => x.n)).toEqual([3]));
  it('uses Indian commas', () => { expect(inr(1234567)).toBe('₹12,34,567'); expect(inr(-40)).toBe('−₹40'); });
  it('counts trial days by calendar day', () => { expect(trialLeft(now, now)).toBe(30); expect(trialLeft(now - 864e5, now)).toBe(29); expect(trialLeft(now - 40 * 864e5, now)).toBe(0); });
});

describe('entries from staff phones', () => {
  const today = dayStart(now), yes = addDays(today, -1);
  const e = (id: string, x: Partial<Entry> = {}): Entry => ({ ...r(id), ts: now, items: [cut], total: 80, pay: 'cash', staff: 's1', by: 'p1', at: now, ...x });
  const shop = (...entries: Entry[]): Data => ({ ...d(), entries, jama: [], kharcha: [] });

  it('pays commission only on checked work', () => {
    const x = shop(e('a'), e('b', { ok: 1, total: 100 }), e('c', { by: undefined, total: 200 }));
    expect(staffMonth(x, x.staff[0], now)).toMatchObject({ count: 3, work: 380, open: 80, earned: 120 });
  });
  it('keeps udhaar out of sales, dues and commission until the owner agrees', () => {
    const w = e('a', { pay: 'udhaar', cust: 'c1', wait: 1, total: 300 }), x = shop(w);
    expect([totals(x, today).sales, due(x, 'c1'), lastVisit(x, 'c1'), staffMonth(x, x.staff[0], now).work, topServices(x, 0, Infinity).length]).toEqual([0, 0, 0, 0, 0]);
    const y = shop(agree(x, w).entry);
    expect([totals(y, today).udhaar, due(y, 'c1'), staffMonth(y, y.staff[0], now).earned]).toEqual([300, 300, 120]);
  });
  it('makes a new customer on yes, but matches a known number or name first', () => {
    const x = shop(), w = (cname: string, cphone: string) => e('a', { pay: 'udhaar', wait: 1, cname, cphone });
    expect(agree(x, w('Sonu', '9000000001'), 'new')).toEqual({ entry: expect.objectContaining({ cust: 'new', ok: 1 }), customer: { id: 'new', name: 'Sonu', phone: '9000000001' } });
    const same = agree(x, w('raju bhai', '9876543210')); expect(same.customer).toBeUndefined(); expect(same.entry.cust).toBe('c1');
    // The same name without a number could be somebody else, because the Raju on the list has one.
    expect(agree(x, w('Raju', ''), 'new').customer).toMatchObject({ name: 'Raju', phone: '' });
    x.customers.push({ ...r('c2'), name: 'Golu', phone: '' }); expect(agree(x, w(' golu ', '')).entry.cust).toBe('c2');
    expect(Object.keys(agree(x, w('Golu', '')).entry)).not.toEqual(expect.arrayContaining(['wait', 'cname', 'cphone']));
  });
  it('does not put a due on a customer who was removed', () => {
    const x = shop(); x.customers[0].del = 1;
    expect(agree(x, e('a', { pay: 'udhaar', wait: 1, cust: 'c1' }), 'new')).toMatchObject({ entry: { cust: 'new' }, customer: { name: '?' } });
  });
  it('lists what waits for the owner', () => {
    const x = shop(e('a'), e('b', { ts: yes }), e('c', { wait: 1, pay: 'udhaar' }), e('d', { wait: 1, ask: 1, pay: 'udhaar' }), e('f', { ok: 1, ask: 1 }), e('g', { ask: 1, del: 1 }), e('h', { by: undefined }));
    const w = waitingFor(x);
    expect([w.udhaar.map(y => y.id), w.asks.map(y => y.id), w.days.map(([k, l]) => [k, l.map(y => y.id)])]).toEqual([['c'], ['d', 'f'], [['2026-12-19', ['a']], ['2026-12-18', ['b']]]]);
  });
  it('marks another price and a late arrival', () => {
    expect(odd(e('a'))).toEqual({ list: undefined, late: false });
    expect(odd(e('a', { list: 120 }))).toEqual({ list: 120, late: false });
    expect(odd(e('a', { ts: yes }))).toEqual({ list: undefined, late: true });
    expect([checked(e('a')), checked(e('a', { ok: 1 })), checked(e('a', { by: undefined }))]).toEqual([false, true, true]);
  });
  it('turns a day into its number and back', () => { for (const t of [now, yes, new Date(2026, 0, 1).getTime(), new Date(2028, 1, 29, 23, 59).getTime()]) expect(dayOf(dayKey(t))).toBe(dayStart(t)); });
  it('adds up the day for each person, the owner too', () => {
    const x = shop(e('a'), e('b', { total: 100 }), e('c', { staff: undefined, by: undefined, total: 90 }), e('f', { ts: yes }), e('g', { del: 1 }), e('h', { old: 1 }));
    expect(dayWork(x, today).map(p => [p.staff, p.list.length, p.total])).toEqual([['s1', 2, 180], ['', 1, 90]]);
  });
  it('says what the drawer should hold', () => {
    const x = shop(e('a', { total: 500 }), e('b', { pay: 'upi', total: 250 }), e('c', { ts: yes, total: 999 }));
    x.kharcha = [{ ...r('k'), ts: now, k: 'tea', amt: 40 }]; x.jama = [{ ...r('j'), ts: now, cust: 'c1', amt: 100, pay: 'cash' }];
    expect(drawer(x, today)).toEqual({ start: 0, cash: 600, out: 40, should: 560, upi: 250, done: undefined });
    // Change left in the drawer is remembered from the last closing.
    x.closes = [{ ...r('2026-12-18'), start: 200, out: 0, should: 1199, cash: 1199 }]; expect(drawer(x, today)).toMatchObject({ start: 200, should: 760 });
    expect(drawer(x, today, 100, 0)).toMatchObject({ start: 100, out: 0, should: 700 });
    expect(drawer(x, yes)).toMatchObject({ start: 200, cash: 999, done: { cash: 1199 } });
  });
  it('lets old entries go from a staff phone, but never one still to be sent', () => {
    const l = [...Array(7)].map((_, i) => e('t' + i, { ts: today + 1000 + i })).concat(e('y', { ts: yes }), e('o', { ts: addDays(today, -2) }), e('u', { ts: addDays(today, -9) })), un = (id: string) => id === 'u';
    expect(deskKeep(l, true, un, now).map(x => x.id)).toEqual(['t2', 't3', 't4', 't5', 't6', 'u']);
    expect(deskKeep(l, false, un, now).map(x => x.id)).toEqual(['t0', 't1', 't2', 't3', 't4', 't5', 't6', 'y', 'u']);
  });
  it('leaves staff PINs out of a backup and still opens older files', () => {
    const x = shop(); x.staff[0].pin = '1234'; x.closes = [{ ...r('2026-12-18'), start: 0, out: 0, should: 0 }];
    const f = makeBackup(x, now); expect(f).not.toContain('1234'); expect(readBackup(f)!.closes).toHaveLength(1);
    const old = JSON.parse(f); delete old.data.closes; expect(readBackup(JSON.stringify(old))!.closes).toEqual([]);
  });
});

describe('voice', () => {
  const s = preset('unisex', now);
  const k = (t: string) => { const p = parseVoice(t, s); return [p.items.map(i => s.find(x => x.id === i.id)!.k! + (i.n > 1 ? i.n : '')).sort().join(), p.amount, p.pay]; };
  it.each([
    ['बाल दाढ़ी 120 नकद', 'cut,shave', 120, 'cash'],
    ['बाल कलर डेढ़ सौ फोन पे', 'color', 150, 'upi'],
    ['फेशियल दो सौ पचास उधार', 'facial', 250, 'udhaar'],
    ['फेशियल साढ़े तीन सौ', 'facial', 350, undefined],
    ['मेहंदी एक हज़ार दो सौ ऑनलाइन', 'mehndi', 1200, 'upi'],
    ['शेविंग सवा सौ', 'shave', 125, undefined],
    ['दो बाल 160 कैश', 'cut2', 160, 'cash'],
    ['2 बाल एक दाढ़ी नकद', 'cut2,shave', undefined, 'cash'],
    ['दाढी दीडशे रोख', 'shave', 150, 'cash'],
    ['Haircut and shave 1,200 udhaar', 'cut,shave', 1200, 'udhaar'],
    ['बाल ₹80', 'cut', 80, undefined],
    ['बाल कलर', 'color', undefined, undefined],
    ['नमस्ते', '', undefined, undefined],
  ])('%s', (t, svc, amt, pay) => expect(k(t)).toEqual([svc, amt, pay]));
  it('does not guess when two amounts are spoken', () => expect(k('बाल 80 दाढ़ी 40 नकद')).toEqual(['cut,shave', undefined, 'cash']));
  it('finds a service the owner added', () => { const p = parseVoice('keratin 900', [...s, { ...r('z'), name: 'Keratin', icon: 'other', price: 1, sort: 9 }]); expect([p.items, p.amount]).toEqual([[{ id: 'z', n: 1 }], 900]); });
});

describe('input', () => {
  it('phones', () => { expect(cleanPhone('+91 98765-43210')).toBe('9876543210'); expect(cleanPhone('098765 43210')).toBe('9876543210'); expect(okPhone('1234567890')).toBe(false); });
  it('upi', () => { expect(okUpi('raju.salon@ybl')).toBe(true); expect(okUpi('raju')).toBe(false); expect(upiLink('raju@ybl', 'Raju Salon', 120)).toBe('upi://pay?pa=raju@ybl&pn=Raju%20Salon&am=120.00&cu=INR'); });
  it('whatsapp text survives the link', () => expect(new URL(waLink('9876543210', 'नमस्ते & ₹120')).searchParams.get('text')).toBe('नमस्ते & ₹120'));
  it('backup comes back whole, without the PIN', () => { const b = readBackup(makeBackup(d(), now))!; expect(b.entries).toEqual(d().entries); expect(b.settings.pin).toBe(''); expect(b.settings.salon).toBe('Raju'); });
  it.each(['x', '{}', '[]', 'null', '{"app":"salondesk","data":{"settings":{"ready":true}}}', '{"app":"salondesk","data":{"settings":{"ready":true},"entries":[1],"jama":[],"kharcha":[],"customers":[],"staff":[],"services":[],"stock":[]}}'])('refuses a wrong backup file: %s', t => expect(readBackup(t)).toBeNull());
});

describe('several phones', () => {
  const kind = (k: typeof KINDS[number]) => KINDS.indexOf(k), shop = { ...blank().settings, salon: 'Raju', shopU: 5 };
  it('rebuilds the same khata on a new phone, without the PIN', () => {
    const x = { ...d(), settings: { ...d().settings, shopU: 9, upi: 'raju@ybl' } }, y = absorb(blank(), allRows(x)).data;
    for (const l of ['entries', 'jama', 'kharcha', 'customers', 'staff'] as const) expect(y[l], l).toEqual(x[l]);
    expect([y.settings.salon, y.settings.upi, y.settings.pin]).toEqual(['Raju', 'raju@ybl', '']); expect(JSON.stringify(allRows({ ...x, settings: { ...x.settings, pin: '7777' } }))).not.toMatch(/pin|7777/);
  });
  it('takes a newer version, keeps its own when that is newer, and reports only real changes', () => {
    const x = d(); x.customers[0].u = 10;
    const older: Change = [kind('customers'), { id: 'c1', u: 9, name: 'Old', phone: '' }], newer: Change = [kind('customers'), { id: 'c1', u: 11, name: 'New', phone: '' }];
    expect(absorb(x, [older])).toMatchObject({ changed: [], data: { customers: [{ name: 'Raju' }] } });
    const r = absorb(x, [older, newer, [99, { id: 'q', u: 1 }]]); expect([r.changed, r.data.customers.map(c => c.name), x.customers[0].name]).toEqual([[newer], ['New'], 'Raju']);
  });
  it('joins two khatas without doubling services, customers or staff', () => {
    const base: Data = { ...blank(), settings: shop, services: preset('gents', 1), customers: [{ id: 'A', u: 1, name: 'Raju', phone: '9876543210' }], staff: [{ id: 'S', u: 1, name: 'amit ', cut: 50 }] };
    const extra: Data = { ...d(), services: [...preset('gents', 2), { ...r('own'), name: 'Keratin', icon: 'other', price: 900, sort: 20 }] }; extra.entries[0].items = [{ ...cut, sid: extra.services[0].id }];
    extra.customers.push({ ...r('c2'), name: 'Raju', phone: '' });
    const j = absorb(base, joinRows(base, extra)).data;
    expect([j.services.length, j.customers.map(c => c.id), j.staff.map(x => x.id)]).toEqual([9, ['A', 'c2'], ['S']]);
    expect(j.entries).toHaveLength(5); expect(j.entries[0]).toMatchObject({ staff: 'S', items: [{ sid: base.services[0].id }] });
    expect(dues(j).map(x => [x.c.id, x.amt])).toEqual([['A', 200]]); expect(j.settings.salon).toBe('Raju');
    expect(totals(j, 0)).toEqual(totals(extra, 0));
  });
  it('joins nothing the second time', () => { const x = d(), base = absorb(blank(), joinRows(blank(), x)).data; expect(joinRows(base, x)).toEqual([]); });
  it('does not match two people who only share a name', () => {
    const one = (id: string): Data => ({ ...blank(), customers: [{ ...r(id), name: 'Raju', phone: '' }] }); expect(joinRows(one('a'), one('b'))).toHaveLength(1);
  });
});

describe('languages', () => {
  it('has every line in all four, with the same blanks', () => {
    for (const [k, v] of Object.entries(T)) {
      expect(v.length, k).toBe(4);
      const holes = v.map(s => (s.match(/\{\w+\}/g) || []).sort().join());
      expect(new Set(holes).size, k).toBe(1);
      v.forEach(s => expect(s.trim(), k).not.toBe(''));
    }
  });
});
