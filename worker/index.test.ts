// Runs the real server code against a real local copy of Cloudflare's database, with a stand-in for Google's keys.
import { createServer, type Server } from 'node:http';
import { readdirSync, readFileSync } from 'node:fs';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import app, { type Env } from './index';
import { DAILY, DAILY_WORK, INVITE_MS, MAX_PHONES, MAX_PUSH, MAX_WORK, PAGE, type Change } from '../src/wire';

const ORIGIN = 'https://salon.test', AUD = 'our-app';
let env: Env, stop: () => Promise<void>, google: Server, good: CryptoKey, forged: CryptoKey;

beforeAll(async () => {
  const p = await getPlatformProxy({ configPath: 'wrangler.jsonc', persist: false }); stop = p.dispose;
  const a = await generateKeyPair('RS256'), b = await generateKeyPair('RS256'); good = a.privateKey; forged = b.privateKey;
  const jwk = { ...await exportJWK(a.publicKey), kid: 'k', alg: 'RS256', use: 'sig' };
  google = createServer((_, r) => r.setHeader('Content-Type', 'application/json').end(JSON.stringify({ keys: [jwk] })));
  await new Promise<void>(r => google.listen(0, '127.0.0.1', r));
  env = { DB: p.env.DB as Env['DB'], GOOGLE_CLIENT_ID: AUD, CERTS_URL: `http://127.0.0.1:${(google.address() as any).port}/` };
  for (const f of readdirSync('migrations').sort()) for (const s of readFileSync('migrations/' + f, 'utf8').replace(/--.*$/gm, '').split(';').map(x => x.trim()).filter(Boolean)) await env.DB.prepare(s).run();
}, 60000);
afterAll(async () => { google?.close(); await stop?.(); });
beforeEach(async () => { for (const t of ['phones', 'rec', 'sessions', 'users', 'salons']) await env.DB.prepare(`DELETE FROM ${t}`).run(); });

const call = (path: string, init: RequestInit & { cookie?: string } = {}) => app.fetch(new Request(ORIGIN + path, { redirect: 'manual', ...init, headers: { ...(init.cookie && { Cookie: init.cookie }), ...init.headers } }), env);
const setCookie = (r: Response, name: string) => r.headers.getSetCookie().find(c => c.startsWith(name + '='))?.split(';')[0] || '';

async function signIn(sub: string, o: { key?: CryptoKey; aud?: string; iss?: string; nonce?: string; exp?: string; email?: string; noCookie?: boolean } = {}) {
  const start = await call('/api/login'), asked = new URL(start.headers.get('Location')!), cookie = setCookie(start, '__Host-nonce');
  const token = await new SignJWT({ email: o.email || `${sub}@gmail.com`, nonce: o.nonce ?? asked.searchParams.get('nonce')! }).setProtectedHeader({ alg: 'RS256', kid: 'k' })
    .setSubject(sub).setIssuer(o.iss || 'https://accounts.google.com').setAudience(o.aud || AUD).setIssuedAt().setExpirationTime(o.exp || '1h').sign(o.key || good);
  const r = await call('/api/callback', { method: 'POST', body: new URLSearchParams({ id_token: token }), cookie: o.noCookie ? '' : cookie, headers: { Origin: 'https://accounts.google.com' } });
  return { r, cookie: setCookie(r, '__Host-sd') };
}
const post = (path: string, cookie: string, body: unknown = {}, headers: Record<string, string> = {}) => call('/api/' + path, { method: 'POST', body: JSON.stringify(body), cookie, headers: { Origin: ORIGIN, ...headers } });
const me = async (cookie: string) => (await call('/api/me', { cookie })).json() as Promise<any>;
const sync = async (cookie: string, since: number, changes: unknown[] = [], salon?: number) => { const r = await post('sync', cookie, { salon: salon ?? (await me(cookie)).salon, since, changes }); return { status: r.status, ...await r.json() as any }; };
const e = (id: string, u: number, total = 80): Change => [0, { id, u, ts: 1, total }];

describe('sign-in', () => {
  it('asks Google for an identity note only, sent back to this site', async () => {
    const r = await call('/api/login'), u = new URL(r.headers.get('Location')!);
    expect(u.origin + u.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect([u.searchParams.get('response_type'), u.searchParams.get('scope'), u.searchParams.get('redirect_uri')]).toEqual(['id_token', 'openid email', ORIGIN + '/api/callback']);
  });
  it('gives each new person their own salon, and the same one next time', async () => {
    const a = await signIn('raju'), b = await signIn('amit'), again = await signIn('raju', { email: 'raju.new@gmail.com' });
    const [x, y, z] = [await me(a.cookie), await me(b.cookie), await me(again.cookie)];
    expect(a.r.headers.get('Location')).toBe('/?in=1'); expect(x.salon).not.toBe(y.salon); expect(z.salon).toBe(x.salon); expect(z.email).toBe('raju.new@gmail.com');
  });
  it('makes one salon when the same new person signs in on two phones at once', async () => {
    const [a, b] = await Promise.all([signIn('raju'), signIn('raju')]);
    expect((await me(a.cookie)).salon).toBe((await me(b.cookie)).salon);
    expect((await env.DB.prepare('SELECT count(*) AS n FROM salons').first<{ n: number }>())!.n).toBe(1);
  });
  it.each([
    ['a forged signature', () => ({ key: forged })], ['a note meant for another app', () => ({ aud: 'someone-else' })], ['a note not from Google', () => ({ iss: 'https://evil.test' })],
    ['an old note', () => ({ exp: '-1h' })], ['a note stolen from another sign-in', () => ({ nonce: 'x'.repeat(64) })], ['a note this browser never asked for', () => ({ noCookie: true })],
  ])('refuses %s', async (_, o) => {
    const { r, cookie } = await signIn('raju', o());
    expect([r.headers.get('Location'), cookie]).toEqual(['/?in=no', '']);
    expect((await env.DB.prepare('SELECT count(*) AS n FROM users').first<{ n: number }>())!.n).toBe(0);
  });
  it('keeps only a fingerprint of the key', async () => {
    const { cookie } = await signIn('raju'), key = cookie.split('=')[1];
    const s = await env.DB.prepare('SELECT hash FROM sessions').first<{ hash: string }>(); expect(key).toHaveLength(64); expect(s!.hash).not.toBe(key);
  });
  it('sets cookies that scripts and other sites cannot use', async () => {
    const { r } = await signIn('raju'), c = r.headers.getSetCookie().find(x => x.startsWith('__Host-sd='))!;
    for (const f of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) expect(c).toContain(f);
  });
});

describe('salons stay apart', () => {
  it('never shows one salon another salon’s records, even with the same record ids', async () => {
    const a = (await signIn('raju')).cookie, b = (await signIn('amit')).cookie;
    await sync(a, 0, [e('same-id', 5, 111), e('only-a', 5)]); await sync(b, 0, [e('same-id', 9, 222)]);
    expect((await sync(a, 0)).rows.map((r: any) => [r[1].id, r[1].total])).toEqual([['same-id', 111], ['only-a', 80]]);
    expect((await sync(b, 0)).rows.map((r: any) => [r[1].id, r[1].total])).toEqual([['same-id', 222]]);
  });
  it('saves and sends nothing when a phone names another salon', async () => {
    const a = (await signIn('raju')).cookie, b = (await signIn('amit')).cookie, A = (await me(a)).salon;
    await sync(a, 0, [e('x', 5)]); const r = await sync(b, 0, [e('evil', 5)], A);
    expect([r.status, r.rows]).toEqual([409, undefined]); expect((await sync(a, 0)).rows).toHaveLength(1); expect((await sync(b, 0)).rows).toHaveLength(0);
  });
  it('erases one salon completely and leaves the other whole', async () => {
    const a = (await signIn('raju')).cookie, a2 = (await signIn('raju')).cookie, b = (await signIn('amit')).cookie;
    await sync(a, 0, [e('x', 5)]); await sync(b, 0, [e('y', 5)]);
    expect((await post('erase', a)).status).toBe(200); expect((await call('/api/me', { cookie: a2 })).status).toBe(401); expect((await sync(b, 0)).rows).toHaveLength(1);
    for (const [t, n] of [['rec', 1], ['users', 1], ['salons', 1], ['sessions', 1]] as const) expect((await env.DB.prepare(`SELECT count(*) AS n FROM ${t}`).first<{ n: number }>())!.n, t).toBe(n);
    expect((await sync((await signIn('raju')).cookie, 0)).rows).toEqual([]);
  });
  it('needs a sign-in for everything, and forgets it on sign-out', async () => {
    for (const c of ['', '__Host-sd=abc', '__Host-sd=' + 'a'.repeat(64)]) { expect((await call('/api/me', { cookie: c })).status).toBe(401); for (const p of ['sync', 'logout', 'erase']) expect((await post(p, c)).status).toBe(401); }
    const a = (await signIn('raju')).cookie; await post('logout', a); expect((await call('/api/me', { cookie: a })).status).toBe(401);
  });
  it('refuses requests started by another website', async () => {
    const a = (await signIn('raju')).cookie;
    for (const p of ['sync', 'logout', 'erase']) { expect((await post(p, a, {}, { Origin: 'https://evil.test' })).status).toBe(403); expect((await call('/api/' + p, { method: 'POST', cookie: a, body: '{}' })).status).toBe(403); }
    expect((await me(a)).salon).toBeGreaterThan(0);
  });
});

describe('two phones, one khata', () => {
  it('passes new records from one phone to the other, once', async () => {
    const a = (await signIn('raju')).cookie, b = (await signIn('raju')).cookie;
    const first = await sync(a, 0, [e('1', 5), e('2', 5)]); expect(first.rows).toEqual([]);
    const got = await sync(b, 0); expect(got.rows).toHaveLength(2); expect(got.seq).toBe(first.seq); expect((await sync(b, got.seq)).rows).toEqual([]); expect((await sync(a, first.seq)).rows).toEqual([]);
  });
  it('keeps the newer version whichever phone speaks first, and tells the phone that was behind', async () => {
    const a = (await signIn('raju')).cookie, b = (await signIn('raju')).cookie;
    const s = await sync(a, 0, [e('1', 5, 80)]); await sync(b, s.seq, [e('1', 20, 100)]);
    const late = await sync(a, s.seq, [e('1', 10, 90)]); expect(late.rows.map((r: any) => r[1].total)).toEqual([100]);
    expect((await sync(b, 0)).rows.map((r: any) => r[1].total)).toEqual([100]);
  });
  it('is safe to send twice, as when the answer is lost on a bad network', async () => {
    const a = (await signIn('raju')).cookie; await sync(a, 0, [e('1', 5)]); await sync(a, 0, [e('1', 5)]); expect((await sync(a, 0)).rows).toHaveLength(1);
  });
  it('hands over a long khata in parts with nothing missing or repeated', async () => {
    const a = (await signIn('raju')).cookie, n = PAGE * 2 + 37, all = Array.from({ length: n }, (_, i) => e('r' + i, 1)); let seq = 0;
    for (let i = 0; i < n; i += MAX_PUSH) seq = (await sync(a, seq, all.slice(i, i + MAX_PUSH))).seq;
    const ids: string[] = []; let since = 0, turns = 0;
    for (let more = true; more; turns++) { const r = await sync(a, since); ids.push(...r.rows.map((x: any) => x[1].id)); since = r.seq; more = r.more; }
    expect([turns, ids.length, new Set(ids).size, since]).toEqual([3, n, n, seq]);
  });
  it('loses nothing when many phones save at the same moment', async () => {
    const a = (await signIn('raju')).cookie; await Promise.all(Array.from({ length: 12 }, (_, p) => sync(a, 0, Array.from({ length: 10 }, (_, i) => e(`p${p}-${i}`, 1)))));
    expect(new Set((await sync(a, 0)).rows.map((x: any) => x[1].id)).size).toBe(120);
  });
  it('returns text exactly as written', async () => {
    const a = (await signIn('raju')).cookie, c: Change = [3, { id: 'c', u: 1, name: 'राजू "भैया" \\ \'; DROP TABLE rec; -- 😀\n', phone: '' }];
    await sync(a, 0, [c]); expect((await sync(a, 0)).rows).toEqual([c]);
  });
});

describe('broken or greedy phones', () => {
  it.each([
    ['not a list', 'x'], ['unknown kind', [[99, { id: 'a', u: 1 }]]], ['no id', [[0, { u: 1 }]]], ['no time', [[0, { id: 'a' }]]], ['text as time', [[0, { id: 'a', u: '1' }]]],
    ['a list as record', [[0, []]]], ['the same record twice', [e('a', 1), e('a', 2)]], ['too many', Array.from({ length: MAX_PUSH + 1 }, (_, i) => e('x' + i, 1))],
  ])('refuses %s and saves none of it', async (_, changes) => {
    const a = (await signIn('raju')).cookie; expect((await sync(a, 0, changes as any)).status).toBe(400); expect((await sync(a, 0)).rows).toEqual([]);
  });
  it('refuses a huge record', async () => { const a = (await signIn('raju')).cookie; expect((await sync(a, 0, [[0, { id: 'a', u: 1, x: 'y'.repeat(9000) }]])).status).toBe(413); });
  it('stops one salon from using up the day for everyone, and starts fresh the next day', async () => {
    const a = (await signIn('raju')).cookie, b = (await signIn('amit')).cookie; await sync(a, 0, [e('1', 1)]);
    await env.DB.prepare('UPDATE salons SET used = ? WHERE id = ?').bind(DAILY, (await me(a)).salon).run();
    expect((await sync(a, 0, [e('2', 1)])).status).toBe(429); expect((await sync(a, 0)).status).toBe(200); expect((await sync(b, 0, [e('2', 1)])).status).toBe(200);
    await env.DB.prepare('UPDATE salons SET day = day - 1').run(); expect((await sync(a, 0, [e('2', 1)])).status).toBe(200);
  });
  it('says “later” when the database is unavailable, without details', async () => {
    const broken: Env = { ...env, DB: { prepare: () => { throw new Error('D1_ERROR: secret detail'); }, batch: () => { throw new Error('x'); } } };
    const r = await app.fetch(new Request(ORIGIN + '/api/me', { headers: { Cookie: '__Host-sd=' + 'a'.repeat(64) } }), broken);
    expect([r.status, await r.text()]).toEqual([503, '{"error":"later"}']);
  });
});

describe('staff phones', () => {
  const now = Date.now(), DAY = 864e5, body = async (r: Response) => ({ status: r.status, ...await r.json() as any });
  const khata: Change[] = [
    [4, { id: 'amit', u: 1, name: 'Amit', cut: 40, pin: '2468' }], [4, { id: 'sonu', u: 1, name: 'Sonu', cut: 55 }],
    [5, { id: 'cut', u: 1, k: 'cut', icon: 'cut', price: 80, sort: 0 }], [5, { id: 'shave', u: 1, k: 'shave', icon: 'shave', price: 40, sort: 1 }],
    [3, { id: 'mohan', u: 1, name: 'Mohan', phone: '9876543210' }], [7, { id: 'shop', u: 1, salon: 'Raju Salon', owner: 'Raju', upi: 'raju@ybl' }],
    [0, { id: 'owners-entry', u: 1, ts: now, items: [], total: 4321, pay: 'cash' }], [0, { id: 'sonus-entry', u: 1, ts: now, items: [], total: 5432, pay: 'cash', staff: 'sonu' }],
    [1, { id: 'j', u: 1, ts: now, cust: 'mohan', amt: 6543, pay: 'cash' }], [2, { id: 'k', u: 1, ts: now, k: 'rent', amt: 7654 }], [8, { id: '2026-12-18', u: 1, start: 500, out: 0, should: 8765, cash: 8765 }],
  ];
  const shop = async (who = 'raju') => { const c = (await signIn(who)).cookie; await sync(c, 0, khata); return c; };
  const ask = async (owner: string, staff: string) => body(await post('invite', owner, { staff }));
  const scan = async (code: string) => { const r = await post('join', '', { code }); return { cookie: setCookie(r, '__Host-sd'), ...await body(r) }; };
  const connect = async (owner: string, staff = '') => scan((await ask(owner, staff)).code);
  type P = Awaited<ReturnType<typeof scan>>;
  const work = async (p: P, add: unknown[] = [], since = 0, id = p.id) => body(await post('work', p.cookie, { phone: id, since, add }));
  const w = (id: string, o: object = {}) => ({ id: id.padEnd(8, '-'), ts: now, items: [{ sid: 'cut', n: 1 }], total: 80, pay: 'cash', ...o });
  const seen = async (owner: string) => new Map<string, any>((await sync(owner, 0)).rows.filter((r: any) => !r[0]).map((r: any) => [r[1].id.replace(/-+$/, ''), r[1]]));

  it('brings an entry to the owner, marked with the person, the phone and the time', async () => {
    const owner = await shop(), p = await connect(owner, 'amit'); await work(p, [w('a1')]);
    expect((await seen(owner)).get('a1')).toMatchObject({ total: 80, pay: 'cash', staff: 'amit', by: p.id, items: [{ sid: 'cut', k: 'cut', price: 80, n: 1 }] }); expect((await seen(owner)).get('a1').at).toBeGreaterThanOrEqual(now);
  });
  it('never sends sales, dues, commission, expenses, cash checks or phone numbers to any staff phone', async () => {
    const owner = await shop();
    for (const staff of ['amit', '']) {
      const r = await work(await connect(owner, staff)), all = JSON.stringify(r);
      expect(r.rows.length).toBeGreaterThan(3); for (const x of ['4321', '5432', '6543', '7654', '8765', '9876543210', 'cut":40', '"cut":55', '2468', '"pin"', 'jama']) expect(all, `${staff || 'counter'}: ${x}`).not.toContain(x);
      expect(new Set(r.rows.map((x: any) => x[0]))).toEqual(new Set([3, 4, 5, 7])); expect(r.rows.find((x: any) => x[0] === 3)[1]).toMatchObject({ name: 'Mohan', phone: '', tail: '10' });
      expect(r.rows.filter((x: any) => x[0] === 4).map((x: any) => x[1].name)).toEqual(staff ? ['Amit'] : ['Amit', 'Sonu']);
    }
  });
  it('shows a person their own entries only, and a counter phone none', async () => {
    const owner = await shop(), amit = await connect(owner, 'amit'), sonu = await connect(owner, 'sonu'), counter = await connect(owner);
    await work(amit, [w('a1')]); await work(counter, [w('c1', { staff: 'amit' }), w('c2', { staff: 'sonu' })]); const ids = async (p: P) => (await work(p)).rows.filter((r: any) => !r[0]).map((r: any) => r[1].id.replace(/-+$/, ''));
    expect(await ids(amit)).toEqual(['a1', 'c1']); expect(await ids(sonu)).toEqual(['sonus-entry', 'c2']); expect(await ids(counter)).toEqual([]);
  });
  it('does not let a person write under another name, or make up rates, phones, checks or dates', async () => {
    const owner = await shop(), p = await connect(owner, 'amit');
    await work(p, [w('a1', { staff: 'sonu', ok: 1, by: 'owner', list: 80, total: 50, at: 1, ts: now + 9 * DAY, items: [{ sid: 'cut', n: 1, price: 50, name: 'Cheap' }] })]); const x = (await seen(owner)).get('a1');
    expect(x).toMatchObject({ staff: 'amit', by: p.id, total: 50, list: 80, items: [{ price: 80, n: 1 }] }); expect(x.ok).toBeUndefined(); expect(x.items[0].name).toBeUndefined(); expect(x.ts).toBeLessThanOrEqual(Date.now()); expect(x.at).toBeGreaterThanOrEqual(now);
  });
  it('holds every udhaar for the owner', async () => {
    const owner = await shop(), p = await connect(owner, 'amit');
    await work(p, [w('u1', { pay: 'udhaar', cust: 'mohan' }), w('u2', { pay: 'udhaar', cname: 'Gopal', cphone: '9123456780' }), w('u3', { pay: 'udhaar', cust: 'nobody', cname: 'X' })]); const s = await seen(owner);
    expect(s.get('u1')).toMatchObject({ wait: 1, cust: 'mohan' }); expect(s.get('u2')).toMatchObject({ wait: 1, cname: 'Gopal', cphone: '9123456780' }); expect(s.get('u3')).toMatchObject({ wait: 1, cname: 'X' }); expect(s.get('u3').cust).toBeUndefined();
    expect((await sync(owner, 0)).rows.filter((r: any) => r[0] === 3)).toHaveLength(1);
  });
  it('lets staff ask for a removal but never change or remove anything', async () => {
    const owner = await shop(), p = await connect(owner, 'amit'); await work(p, [w('a1')]);
    await work(p, [w('a1', { total: 10, pay: 'upi', ask: 1 }), w('sonus-entry', { ask: 1 }), w('owners-entry', { ask: 1, total: 1 })]); const s = await seen(owner);
    expect(s.get('a1')).toMatchObject({ total: 80, pay: 'cash', ask: 1 }); expect(s.get('a1').del).toBeUndefined();
    expect(s.get('sonus-entry')).toEqual(khata[7][1]); expect(s.get('owners-entry')).toEqual(khata[6][1]);
  });
  it('lets a person ask about an entry the counter wrote in their name, and takes a request sent with the entry', async () => {
    const owner = await shop(), p = await connect(owner, 'amit'), c = await connect(owner); await work(c, [w('c1', { staff: 'amit' }), w('c2', { ask: 1 })]); await work(p, [w('c1', { ask: 1 })]);
    const s = await seen(owner); expect([s.get('c1').ask, s.get('c2').ask]).toEqual([1, 1]);
  });
  it('tells the owner’s phone about each change once, and is safe to send twice', async () => {
    const owner = await shop(), p = await connect(owner, 'amit'), at = (await me(owner)).seq; await work(p, [w('a1'), w('a2')]); await work(p, [w('a1'), w('a2')]);
    const r = await sync(owner, at); expect(r.rows.map((x: any) => x[1].id.slice(0, 2))).toEqual(['a1', 'a2']); expect((await sync(owner, r.seq)).rows).toEqual([]);
    await work(p, [w('a1', { ask: 1 }), w('a2', { ask: 1 })]); const q = await sync(owner, r.seq); expect(q.rows.map((x: any) => [x[1].id.slice(0, 2), x[1].ask])).toEqual([['a1', 1], ['a2', 1]]);
    await work(p, [w('a1', { ask: 1 })]); expect((await sync(owner, q.seq)).rows).toEqual([]);
  });
  it('passes the owner’s decision back to the person', async () => {
    const owner = await shop(), p = await connect(owner, 'amit'), r = await work(p, [w('u1', { pay: 'udhaar', cust: 'mohan' })]); const x = (await seen(owner)).get('u1'); const { wait, ...yes } = x;
    await sync(owner, 0, [[0, { ...yes, u: x.u + 1 }]]); const got = (await work(p, [], r.seq)).rows; expect(got).toHaveLength(1); expect(got[0][1].wait).toBeUndefined();
  });
  it('opens nothing else to a staff phone', async () => {
    const owner = await shop(), p = await connect(owner, 'amit');
    for (const path of ['sync', 'invite', 'unlink', 'erase']) expect((await post(path, p.cookie, { salon: p.salon, since: 0, changes: [], staff: '', id: p.id })).status, path).toBe(403);
    for (const path of ['me', 'phones']) expect((await call('/api/' + path, { cookie: p.cookie })).status, path).toBe(403); expect((await seen(owner)).size).toBe(2);
    expect((await post('work', owner, { phone: p.id, since: 0, add: [] })).status).toBe(403); expect((await work(p, [], 0, 'another')).status).toBe(409);
  });
  it('connects one phone per QR, for a short time, and only for staff on the list', async () => {
    const owner = await shop(), q = await ask(owner, 'amit'); expect((await scan(q.code)).status).toBe(200); expect((await scan(q.code)).status).toBe(410);
    const old = await ask(owner, ''); await env.DB.prepare('UPDATE phones SET made = made - ? WHERE code IS NOT NULL').bind(INVITE_MS + 1000).run(); expect((await scan(old.code)).status).toBe(410);
    for (const c of ['', 'x', 'a'.repeat(32), null, { a: 1 }]) expect((await post('join', '', { code: c })).status).toBe(410);
    expect((await ask(owner, 'stranger')).status).toBe(404); const b = (await signIn('other')).cookie; expect((await ask(b, 'amit')).status).toBe(404);
    const all = JSON.stringify((await env.DB.batch([env.DB.prepare('SELECT * FROM phones')]))[0].results); expect(all).not.toContain(q.code);
  });
  it('scanning twice at the same moment connects only one', async () => {
    const q = await ask(await shop(), ''); expect((await Promise.all([1, 2, 3, 4].map(() => scan(q.code)))).map(r => r.status).sort()).toEqual([200, 410, 410, 410]);
  });
  it('switches a phone off at once: by the owner, by a new phone, or when the person leaves', async () => {
    const owner = await shop(), list = async () => (await (await call('/api/phones', { cookie: owner })).json() as any[]).map(x => x.id); const a = await connect(owner, 'amit'), b = await connect(owner, 'amit'), c = await connect(owner), s = await connect(owner, 'sonu');
    expect((await work(a)).status).toBe(401); expect(await list()).toEqual(expect.arrayContaining([b.id, c.id, s.id])); expect(await list()).toHaveLength(3);
    await post('unlink', owner, { id: c.id }); expect((await work(c, [w('late')])).status).toBe(401); expect((await seen(owner)).has('late')).toBe(false);
    await sync(owner, 0, [[4, { id: 'sonu', u: 99, name: 'Sonu', cut: 55, del: 1 }]]); expect((await work(s)).status).toBe(401); expect((await work(b)).status).toBe(200);
    await post('logout', b.cookie); expect((await work(b)).status).toBe(401); expect(await list()).toEqual([s.id]);
  });
  it('keeps staff phones of different salons apart', async () => {
    const a = await shop(), b = await shop('other'), p = await connect(a, 'amit'); await work(p, [w('a1'), w('a2', { pay: 'udhaar', cust: 'mohan' })]);
    expect((await seen(b)).has('a1')).toBe(false); await post('unlink', b, { id: p.id }); expect((await work(p)).status).toBe(200); expect(await (await call('/api/phones', { cookie: b })).json()).toEqual([]);
    const q = await connect(b, 'amit'); await work(q, [w('a1', { ask: 1, total: 999 })]); expect((await seen(a)).get('a1')).toMatchObject({ total: 80 }); expect((await seen(a)).get('a1').ask).toBeUndefined();
    await post('erase', a); expect((await work(p)).status).toBe(401); expect((await work(q)).status).toBe(200);
  });
  it.each([
    ['no amount', { total: 0 }], ['a minus amount', { total: -80 }], ['a huge amount', { total: 1e7 }], ['half a rupee', { total: 1.5 }], ['an unknown payment', { pay: 'free' }], ['items that are not a list', { items: 'x' }],
    ['a minus count', { items: [{ sid: 'cut', n: -3 }] }], ['udhaar for nobody', { pay: 'udhaar' }], ['a wrong phone number', { pay: 'udhaar', cname: 'X', cphone: '123' }], ['a strange id', { id: "x'); DROP" }], ['a long name', { pay: 'udhaar', cname: 'x'.repeat(99) }],
  ])('refuses %s', async (_, o) => { const owner = await shop(), p = await connect(owner, 'amit'); expect((await work(p, [w('good'), w('bad', o)])).status).toBe(400); expect((await seen(owner)).size).toBe(2); });
  it('limits how much one staff phone can write, and how many phones there are', async () => {
    const owner = await shop(), p = await connect(owner, 'amit'); expect((await work(p, Array.from({ length: MAX_WORK + 1 }, (_, i) => w('x' + i)))).status).toBe(400); await work(p, [w('a1')]);
    await env.DB.prepare('UPDATE phones SET used = ?').bind(DAILY_WORK).run(); expect((await work(p, [w('a2')])).status).toBe(429); expect((await work(p)).status).toBe(200); expect((await sync(owner, 0, [e('mine', 1)])).status).toBe(200);
    for (let i = 1; i < MAX_PHONES; i++) await connect(owner); expect((await ask(owner, '')).status).toBe(409);
  });
  it('lets the counter check a name’s PIN without knowing it', async () => {
    const owner = await shop(), c = await connect(owner), p = (await work(c)).rows.find((r: any) => r[1].id === 'amit')[1];
    expect(p.lock).toBe([...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${c.id}:amit:2468`)))].map(b => b.toString(16).padStart(2, '0')).join('')); expect((await work(await connect(owner, 'amit'))).rows.find((r: any) => r[1].id === 'amit')[1].lock).toBeUndefined();
  });
  it('gives a staff phone a long customer list in parts', async () => {
    const owner = await shop(), p = await connect(owner, 'amit'), n = PAGE + 50; for (let i = 0; i < n; i += MAX_PUSH) await sync(owner, 0, Array.from({ length: Math.min(MAX_PUSH, n - i) }, (_, j): Change => [3, { id: 'c' + (i + j), u: 1, name: 'C', phone: '' }]));
    const ids = new Set<string>(); let since = 0; for (let more = true; more;) { const r = await work(p, [], since); r.rows.forEach((x: any) => x[0] === 3 && ids.add(x[1].id)); since = r.seq; more = r.more; } expect(ids.size).toBe(n + 1);
  });
});
