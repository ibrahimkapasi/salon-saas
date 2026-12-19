// Runs the real server code against a real local copy of Cloudflare's database, with a stand-in for Google's keys.
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import app, { type Env } from './index';
import { DAILY, MAX_PUSH, PAGE, type Change } from '../src/wire';

const ORIGIN = 'https://salon.test', AUD = 'our-app';
let env: Env, stop: () => Promise<void>, google: Server, good: CryptoKey, forged: CryptoKey;

beforeAll(async () => {
  const p = await getPlatformProxy({ configPath: 'wrangler.jsonc', persist: false }); stop = p.dispose;
  const a = await generateKeyPair('RS256'), b = await generateKeyPair('RS256'); good = a.privateKey; forged = b.privateKey;
  const jwk = { ...await exportJWK(a.publicKey), kid: 'k', alg: 'RS256', use: 'sig' };
  google = createServer((_, r) => r.setHeader('Content-Type', 'application/json').end(JSON.stringify({ keys: [jwk] })));
  await new Promise<void>(r => google.listen(0, '127.0.0.1', r));
  env = { DB: p.env.DB as Env['DB'], GOOGLE_CLIENT_ID: AUD, CERTS_URL: `http://127.0.0.1:${(google.address() as any).port}/` };
  const sql = readFileSync('migrations/0001_start.sql', 'utf8').replace(/--.*$/gm, '');
  for (const s of sql.split(';').map(x => x.trim()).filter(Boolean)) await env.DB.prepare(s).run();
}, 60000);
afterAll(async () => { google?.close(); await stop?.(); });
beforeEach(async () => { for (const t of ['rec', 'sessions', 'users', 'salons']) await env.DB.prepare(`DELETE FROM ${t}`).run(); });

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
