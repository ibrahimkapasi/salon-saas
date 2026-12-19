import { describe, expect, it } from 'vitest';
import { absorb, allRows, blank, cleanPhone, dues, inr, joinRows, lastVisit, makeBackup, monthStart, okPhone, okUpi, parseVoice, preset, readBackup, staffMonth, topServices, totals, trialLeft, upiLink, waLink, type Data } from './core';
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
  it('works out staff share for this month only', () => expect(staffMonth(d(), d().staff[0], now)).toEqual({ count: 2, work: 420, earned: 168, paid: 60, left: 108 }));
  it('counts services, not struck-out ones', () => expect(topServices(d(), 0, Infinity).map(x => x.n)).toEqual([3]));
  it('uses Indian commas', () => { expect(inr(1234567)).toBe('₹12,34,567'); expect(inr(-40)).toBe('−₹40'); });
  it('counts trial days by calendar day', () => { expect(trialLeft(now, now)).toBe(30); expect(trialLeft(now - 864e5, now)).toBe(29); expect(trialLeft(now - 40 * 864e5, now)).toBe(0); });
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
