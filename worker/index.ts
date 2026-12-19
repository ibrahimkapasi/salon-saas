// The online side: Google sign-in, one khata per salon, and staff phones that may only add entries.
// Rule that keeps salons apart: the salon number always comes from the sign-in (`who`), never from the request.
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { DAILY, DAILY_WORK, INVITE_MS, KINDS, MAX_PHONES, MAX_PUSH, MAX_WORK, PAGE, type Change, type Invite, type Me, type PhoneInfo, type SyncReply, type Work } from '../src/wire';

/** The small part of Cloudflare's database interface that is used here. */
interface Stmt { bind(...v: unknown[]): Stmt; first<T>(): Promise<T | null>; run(): Promise<unknown> }
export interface Env {
  DB: { prepare(sql: string): Stmt; batch(s: Stmt[]): Promise<{ results: any[] }[]> };
  GOOGLE_CLIENT_ID: string;
  /** Only set on a developer's computer, to try sign-in against a stand-in for Google. */
  AUTH_URL?: string; CERTS_URL?: string;
}

const DAY = 864e5, YEAR = 365 * 86400;
const ENTRY = KINDS.indexOf('entries'), CUST = KINDS.indexOf('customers'), STAFF = KINDS.indexOf('staff'), SERVICE = KINDS.indexOf('services'), SHOP = KINDS.indexOf('shop');
const MAX_BODY = 1_000_000, MAX_REC = 8000;
const SESSION = '__Host-sd', NONCE = '__Host-nonce';

const SAFE = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const json = (x: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(x, { status, headers: { ...SAFE, ...headers } });
const to = (url: string, status: number, cookies: string[]) => { const h = new Headers({ ...SAFE, Location: url }); cookies.forEach(c => h.append('Set-Cookie', c)); return new Response(null, { status, headers: h }); };
const cookie = (r: Request, name: string) => (r.headers.get('Cookie') || '').split(/;\s*/).find(c => c.startsWith(name + '='))?.slice(name.length + 1) || '';
const secret = (bytes = 32) => [...crypto.getRandomValues(new Uint8Array(bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
const print = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');

// ── Sign-in. Google posts back a signed note saying who it is; the signature, the app, the time and the nonce are all checked. ──
const NONCE_COOKIE = (v: string, age: number) => `${NONCE}=${v}; Path=/; Secure; HttpOnly; SameSite=None; Max-Age=${age}`;
const SESSION_COOKIE = (v: string, age: number) => `${SESSION}=${v}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${age}`;

function login(url: URL, env: Env) {
  if (!env.GOOGLE_CLIENT_ID) return to('/?in=no', 302, []);
  const nonce = secret(), q = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: url.origin + '/api/callback', response_type: 'id_token', response_mode: 'form_post', scope: 'openid email', nonce, prompt: 'select_account',
  });
  return to(`${env.AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth'}?${q}`, 302, [NONCE_COOKIE(nonce, 600)]);
}

let keys: { url: string; get: ReturnType<typeof createRemoteJWKSet> } | undefined;
async function callback(req: Request, env: Env) {
  const failed = to('/?in=no', 303, [NONCE_COOKIE('', 0)]);
  const nonce = cookie(req, NONCE), token = (await req.formData().catch(() => null))?.get('id_token');
  if (!nonce || !env.GOOGLE_CLIENT_ID || typeof token !== 'string') return failed;
  const url = env.CERTS_URL || 'https://www.googleapis.com/oauth2/v3/certs';
  if (keys?.url !== url) keys = { url, get: createRemoteJWKSet(new URL(url)) };
  let p;
  try { p = (await jwtVerify(token, keys.get, { issuer: ['https://accounts.google.com', 'accounts.google.com'], audience: env.GOOGLE_CLIENT_ID, algorithms: ['RS256'], requiredClaims: ['sub', 'exp', 'iat'] })).payload; } catch { return failed; }
  if (p.nonce !== nonce || !p.sub || typeof p.email !== 'string') return failed;

  const now = Date.now(), key = secret();
  // First time: a new empty salon for this person. The salon's number comes from the row just written, all in one step.
  if (!await env.DB.prepare('SELECT 1 AS x FROM users WHERE id = ?').bind(p.sub).first()) {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO salons (started) SELECT ?1 WHERE NOT EXISTS (SELECT 1 FROM users WHERE id = ?2)').bind(now, p.sub),
      env.DB.prepare('INSERT INTO users (id, email, salon, created) SELECT ?1, ?2, last_insert_rowid(), ?3 WHERE NOT EXISTS (SELECT 1 FROM users WHERE id = ?1)').bind(p.sub, p.email, now),
    ]);
  }
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET email = ?2 WHERE id = ?1 AND email <> ?2').bind(p.sub, p.email),
    env.DB.prepare('INSERT INTO sessions (hash, user, seen) VALUES (?, ?, ?)').bind(await print(key), p.sub, now),
  ]);
  return to('/?in=1', 303, [NONCE_COOKIE('', 0), SESSION_COOKIE(key, YEAR)]);
}

interface Who { hash: string; user: string; email: string; salon: number; seq: number; started: number; day: number; used: number; seen: number }
async function who(req: Request, env: Env): Promise<Who | null> {
  const key = cookie(req, SESSION); if (!/^[0-9a-f]{64}$/.test(key)) return null;
  const hash = await print(key);
  const w = await env.DB.prepare('SELECT s.hash, s.user, s.seen, u.email, u.salon, a.seq, a.started, a.day, a.used FROM sessions s JOIN users u ON u.id = s.user JOIN salons a ON a.id = u.salon WHERE s.hash = ?').bind(hash).first<Who>();
  return w && Date.now() - w.seen < YEAR * 1000 ? w : null;
}

// ── Saving and fetching ──
/** Refuses anything that is not plainly a list of records, so a broken phone cannot write rubbish. */
function readChanges(x: unknown): Change[] | null {
  if (!Array.isArray(x) || x.length > MAX_PUSH) return null;
  const seen = new Set<string>();
  for (const c of x) {
    if (!Array.isArray(c) || c.length !== 2) return null;
    const [k, r] = c;
    if (!Number.isInteger(k) || !KINDS[k] || typeof r !== 'object' || !r || Array.isArray(r)) return null;
    if (typeof r.id !== 'string' || !r.id || r.id.length > 64 || !Number.isSafeInteger(r.u) || r.u < 0) return null;
    if (seen.has(k + r.id)) return null;
    seen.add(k + r.id);
  }
  return x as Change[];
}

async function sync(req: Request, env: Env, w: Who) {
  const text = await req.text(); if (text.length > MAX_BODY) return json({ error: 'big' }, 413);
  let b: any; try { b = JSON.parse(text); } catch { return json({ error: 'bad' }, 400); }
  const list = readChanges(b?.changes ?? []), since = b?.since;
  if (!list || !Number.isSafeInteger(since) || since < 0) return json({ error: 'bad' }, 400);
  // The phone says which salon its khata belongs to. If that is not the one signed in, nothing is saved or sent.
  if (b.salon !== w.salon) return json({ error: 'salon' }, 409);
  const now = Date.now(), day = Math.floor(now / DAY);
  if (list.length && w.day === day && w.used + list.length > DAILY) return json({ error: 'slow' }, 429);
  const bodies = list.map(([, r]) => JSON.stringify(r)); if (bodies.some(x => x.length > MAX_REC)) return json({ error: 'big' }, 413);
  const rows = JSON.stringify(list.map(([k, r], i) => [k, r.id, r.u, bodies[i]]));
  if (now - w.seen > 7 * DAY) await env.DB.prepare('UPDATE sessions SET seen = ? WHERE hash = ?').bind(now, w.hash).run();
  if (!list.length && since >= w.seq) return json({ seq: w.seq, rows: [], more: false } satisfies SyncReply);

  // One step: read what is new, number the changes, save them. A record only replaces an older version of itself.
  const pull = env.DB.prepare('SELECT seq, kind, body FROM rec WHERE salon = ?1 AND seq > ?2 ORDER BY seq LIMIT ?3').bind(w.salon, since, PAGE + 1);
  const steps = list.length ? [pull,
    env.DB.prepare('UPDATE salons SET seq = seq + ?2, used = CASE WHEN day = ?3 THEN used + ?2 ELSE ?2 END, day = ?3 WHERE id = ?1').bind(w.salon, list.length, day),
    env.DB.prepare(`INSERT INTO rec (salon, kind, id, seq, u, body)
      SELECT ?1, j.value->>0, j.value->>1, (SELECT seq FROM salons WHERE id = ?1) - ?3 + j.key + 1, j.value->>2, j.value->>3 FROM json_each(?2) j WHERE true
      ON CONFLICT (salon, kind, id) DO UPDATE SET seq = excluded.seq, u = excluded.u, body = excluded.body WHERE excluded.u > rec.u`).bind(w.salon, rows, list.length),
    env.DB.prepare('SELECT seq FROM salons WHERE id = ?').bind(w.salon)] : [pull];
  const out = await env.DB.batch(steps), found = out[0].results as { seq: number; kind: number; body: string }[], more = found.length > PAGE;
  if (more) found.length = PAGE;
  const seq = more ? found[PAGE - 1].seq : list.length ? out[3].results[0].seq : Math.max(w.seq, found.at(-1)?.seq ?? 0);
  // The saved text goes out as it is. Reading and rewriting every record would waste the little time each request gets.
  return new Response(`{"seq":${seq},"more":${more},"rows":[${found.map(r => `[${r.kind},${r.body}]`).join(',')}]}`, { headers: { ...SAFE, 'Content-Type': 'application/json' } });
}

// ── Staff phones ──
// A staff key starts with "s", so it can never be taken for an owner's sign-in. It opens `work` and nothing else.
interface Phone { id: string; salon: number; staff: string; seen: number; day: number; used: number; seq: number; sday: number; sused: number; person: string | null }
async function phone(req: Request, env: Env): Promise<Phone | null> {
  const key = cookie(req, SESSION); if (!/^s[0-9a-f]{64}$/.test(key)) return null;
  const p = await env.DB.prepare(`SELECT p.id, p.salon, p.staff, p.seen, p.day, p.used, a.seq, a.day AS sday, a.used AS sused, r.body AS person FROM phones p JOIN salons a ON a.id = p.salon
    LEFT JOIN rec r ON r.salon = p.salon AND r.kind = ${STAFF} AND r.id = p.staff WHERE p.hash = ?`).bind(await print(key)).first<Phone>();
  // When someone is taken off the staff list, their phone stops working too.
  if (!p || Date.now() - p.seen > YEAR * 1000 || (p.staff && (!p.person || JSON.parse(p.person).del))) return null;
  return p;
}

/** The owner asks for a QR that turns one phone into a staff phone. */
async function invite(req: Request, env: Env, w: Who) {
  const staff = (await req.json().catch(() => null) as any)?.staff; if (typeof staff !== 'string' || staff.length > 64) return json({ error: 'bad' }, 400);
  if (staff) { const r = await env.DB.prepare(`SELECT body FROM rec WHERE salon = ? AND kind = ${STAFF} AND id = ?`).bind(w.salon, staff).first<{ body: string }>(); if (!r || JSON.parse(r.body).del) return json({ error: 'staff' }, 404); }
  const now = Date.now(), id = (staff ? 'p' : 'c') + secret(8), code = secret(16);
  await env.DB.prepare('DELETE FROM phones WHERE salon = ? AND hash IS NULL AND (staff = ? OR made < ?)').bind(w.salon, staff, now - INVITE_MS).run();
  if ((await env.DB.prepare('SELECT count(*) AS n FROM phones WHERE salon = ?').bind(w.salon).first<{ n: number }>())!.n >= MAX_PHONES) return json({ error: 'many' }, 409);
  await env.DB.prepare('INSERT INTO phones (id, salon, staff, code, made) VALUES (?, ?, ?, ?, ?)').bind(id, w.salon, staff, await print(code), now).run();
  return json({ id, code } satisfies Invite);
}

/** The staff phone has scanned the QR. The QR is used up in the same step, so it connects one phone only. */
async function join(req: Request, env: Env) {
  const code = (await req.json().catch(() => null) as any)?.code; if (typeof code !== 'string' || !/^[0-9a-f]{32}$/.test(code)) return json({ error: 'code' }, 410);
  const key = 's' + secret(), now = Date.now();
  const p = await env.DB.prepare('UPDATE phones SET hash = ?, code = NULL, seen = ? WHERE code = ? AND made > ? RETURNING id, salon, staff').bind(await print(key), now, await print(code), now - INVITE_MS).first<{ id: string; salon: number; staff: string }>();
  if (!p) return json({ error: 'code' }, 410);
  // One phone per person: a new phone takes over from the old one.
  if (p.staff) await env.DB.prepare('DELETE FROM phones WHERE salon = ? AND staff = ? AND id <> ?').bind(p.salon, p.staff, p.id).run();
  return json(p, 200, { 'Set-Cookie': SESSION_COOKIE(key, YEAR) });
}

const str = (x: unknown, max: number) => typeof x === 'string' && x.length <= max;
function readWork(x: unknown): Work[] | null {
  if (!Array.isArray(x) || x.length > MAX_WORK) return null;
  const seen = new Set<string>(), whole = (n: unknown, min: number, max: number) => Number.isSafeInteger(n) && (n as number) >= min && (n as number) <= max;
  for (const e of x) {
    if (typeof e !== 'object' || !e || !str(e.id, 64) || !/^[\w-]{8,}$/.test(e.id) || seen.has(e.id) || !whole(e.ts, 1, 1e14) || !whole(e.total, 1, 999999) || !['cash', 'upi', 'udhaar'].includes(e.pay)) return null;
    if (!Array.isArray(e.items) || e.items.length > 30 || e.items.some((i: any) => !i || !str(i.sid, 64) || !whole(i.n, 1, 50))) return null;
    if (![e.staff, e.cust].every(v => v === undefined || str(v, 64)) || (e.cname !== undefined && !str(e.cname, 40)) || (e.cphone !== undefined && !/^([6-9]\d{9})?$/.test(e.cphone))) return null;
    if (e.pay === 'udhaar' && !e.cust && !e.cname?.trim()) return null;
    seen.add(e.id);
  }
  return x as Work[];
}

/** What a staff phone may know about a record. Anything not named here never leaves the server. */
async function view(p: Phone, kind: number, body: string) {
  const r = JSON.parse(body), x = { id: r.id, u: r.u, del: r.del };
  if (kind === SERVICE) return { ...x, k: r.k, name: r.name, icon: r.icon, price: r.price, sort: r.sort };
  if (kind === SHOP) return { ...x, salon: r.salon, owner: r.owner, upi: r.upi };
  if (kind === CUST) return { ...x, name: r.name, phone: '', tail: String(r.phone || '').slice(-2) };
  // The counter shows everyone's name. A four-digit PIN only keeps honest people honest, so its fingerprint is enough to check it offline.
  if (kind === STAFF) return p.staff && r.id !== p.staff ? null : { ...x, name: r.name, lock: r.pin && !p.staff ? await print(`${p.id}:${r.id}:${r.pin}`) : undefined };
  return { ...x, ts: r.ts, items: r.items, total: r.total, pay: r.pay, staff: r.staff, cname: r.cname, cust: r.cust, wait: r.wait, ask: r.ask, ok: r.ok };
}

async function work(req: Request, env: Env, p: Phone) {
  const text = await req.text(); if (text.length > MAX_BODY) return json({ error: 'big' }, 413);
  let b: any; try { b = JSON.parse(text); } catch { return json({ error: 'bad' }, 400); }
  const list = readWork(b?.add ?? []), since = b?.since;
  if (!list || !Number.isSafeInteger(since) || since < 0) return json({ error: 'bad' }, 400);
  if (b.phone !== p.id) return json({ error: 'salon' }, 409);
  const now = Date.now(), day = Math.floor(now / DAY), n = list.length;
  if (n && ((p.day === day && p.used + n > DAILY_WORK) || (p.sday === day && p.sused + n > DAILY))) return json({ error: 'slow' }, 429);
  if (!n && now - p.seen > 30 * 60000) await env.DB.prepare('UPDATE phones SET seen = ? WHERE id = ?').bind(now, p.id).run();
  if (!n && since >= p.seq) return json({ seq: p.seq, rows: [], more: false } satisfies SyncReply);

  // This person's entries of the last day and a half, the rates and the names. A counter phone gets no entries at all.
  const pull = env.DB.prepare(`SELECT seq, kind, body FROM rec WHERE salon = ?1 AND seq > ?2 AND (+kind IN (${[CUST, STAFF, SERVICE, SHOP]})
    OR (kind = ${ENTRY} AND ?3 <> '' AND body->>'ts' > ?4 AND (body->>'staff' = ?3 OR body->>'by' = ?5))) ORDER BY seq LIMIT ?6`).bind(p.salon, since, p.staff, now - 1.5 * DAY, p.id, PAGE + 1);
  const steps = [pull];
  if (n) {
    const known = (await env.DB.batch([env.DB.prepare(`SELECT kind, id, body FROM rec WHERE salon = ?1 AND (kind IN (${STAFF}, ${SERVICE}) OR (kind = ${CUST} AND id IN (SELECT value FROM json_each(?2))))`)
      .bind(p.salon, JSON.stringify(list.map(e => e.cust || '')))]))[0].results as { kind: number; id: string; body: string }[];
    const at = new Map(known.map(r => [r.kind + ':' + r.id, r.body]));
    const rows = JSON.stringify(list.map(e => {
      const items = e.items.flatMap(i => { const s = at.get(SERVICE + ':' + i.sid); if (!s) return []; const { k, name, price } = JSON.parse(s); return [{ sid: i.sid, k, name, price, n: i.n }]; });
      const rate = items.reduce((s, i) => s + i.price * i.n, 0), staff = p.staff || (e.staff && at.has(STAFF + ':' + e.staff) ? e.staff : undefined), cust = e.cust && at.has(CUST + ':' + e.cust) ? e.cust : undefined;
      // Nobody owes anything until the owner has said yes.
      const owes = e.pay === 'udhaar' ? { wait: 1, cust, ...(!cust && { cname: e.cname?.trim() || '?', cphone: e.cphone || '' }) } : {};
      return [e.id, now, JSON.stringify({ id: e.id, u: now, ts: Math.min(e.ts, now), items, total: e.total, pay: e.pay, staff, by: p.id, at: now, ...(items.length && rate !== e.total && { list: rate }), ...owes })];
    })), asks = list.filter(e => e.ask).map(e => e.id), all = n + asks.length;
    const first = `(SELECT seq FROM salons WHERE id = ?1) - ${all}`;
    steps.unshift(
      env.DB.prepare('UPDATE salons SET seq = seq + ?2, used = CASE WHEN day = ?3 THEN used + ?2 ELSE ?2 END, day = ?3 WHERE id = ?1').bind(p.salon, all, day),
      env.DB.prepare('UPDATE phones SET seen = ?4, used = CASE WHEN day = ?3 THEN used + ?2 ELSE ?2 END, day = ?3 WHERE id = ?1').bind(p.id, n, day, now),
      // Sent twice, or sent with someone else's entry id: what is already written stays as it is.
      env.DB.prepare(`INSERT INTO rec (salon, kind, id, seq, u, body) SELECT ?1, ${ENTRY}, j.value->>0, ${first} + j.key + 1, j.value->>1, j.value->>2 FROM json_each(?2) j WHERE true ON CONFLICT DO NOTHING`).bind(p.salon, rows),
      // "Please remove this": only a mark for the owner, only on their own entries. The entry keeps counting until the owner agrees.
      env.DB.prepare(`UPDATE rec SET seq = ${first} + ${n} + j.key + 1, u = max(rec.u + 1, CAST(?3 AS INTEGER)), body = json_set(rec.body, '$.ask', 1, '$.u', max(rec.u + 1, CAST(?3 AS INTEGER))) FROM json_each(?2) j
        WHERE rec.salon = ?1 AND rec.kind = ${ENTRY} AND rec.id = j.value AND rec.body->>'del' IS NULL AND rec.body->>'ask' IS NULL AND (rec.body->>'by' = ?4 OR (?5 <> '' AND rec.body->>'staff' = ?5))`).bind(p.salon, JSON.stringify(asks), now, p.id, p.staff),
    );
    steps.push(env.DB.prepare('SELECT seq FROM salons WHERE id = ?').bind(p.salon));
  }
  const out = await env.DB.batch(steps), found = out[n ? 4 : 0].results as { seq: number; kind: number; body: string }[], more = found.length > PAGE;
  if (more) found.length = PAGE;
  const seq = more ? found[PAGE - 1].seq : n ? out[5].results[0].seq : Math.max(p.seq, found.at(-1)?.seq ?? 0);
  const rows = await Promise.all(found.map(async r => [r.kind, await view(p, r.kind, r.body)]));
  return json({ seq, more, rows: rows.filter(r => r[1]) as Change[] } satisfies SyncReply);
}

async function api(req: Request, env: Env, url: URL) {
  const is = (method: string, path: string) => req.method === method && url.pathname === '/api/' + path;
  if (is('GET', 'login')) return login(url, env);
  if (is('POST', 'callback')) return callback(req, env);
  // Everything below acts for the person signed in, so other websites must not be able to trigger it.
  if (req.method === 'POST' && req.headers.get('Origin') !== url.origin) return json({ error: 'origin' }, 403);
  if (is('POST', 'join')) return join(req, env);
  if (!is('GET', 'me') && !is('GET', 'phones') && !['sync', 'work', 'invite', 'unlink', 'logout', 'erase'].some(p => is('POST', p))) return json({ error: 'no' }, 404);
  const gone = { 'Set-Cookie': SESSION_COOKIE('', 0) };
  if (cookie(req, SESSION).startsWith('s')) {
    const p = await phone(req, env); if (!p) return json({ error: 'login' }, 401);
    if (is('POST', 'work')) return work(req, env, p);
    if (is('POST', 'logout')) { await env.DB.prepare('DELETE FROM phones WHERE id = ?').bind(p.id).run(); return json({ ok: true }, 200, gone); }
    return json({ error: 'staff' }, 403);
  }
  const w = await who(req, env); if (!w) return json({ error: 'login' }, 401);
  if (is('POST', 'sync')) return sync(req, env, w);
  if (is('POST', 'work')) return json({ error: 'owner' }, 403);
  if (is('POST', 'invite')) return invite(req, env, w);
  if (is('POST', 'unlink')) {
    const id = (await req.json().catch(() => null) as any)?.id; if (typeof id !== 'string') return json({ error: 'bad' }, 400);
    await env.DB.prepare('DELETE FROM phones WHERE id = ? AND salon = ?').bind(id, w.salon).run(); return json({ ok: true });
  }
  if (is('GET', 'phones')) { const r = await env.DB.batch([env.DB.prepare('SELECT id, staff, seen FROM phones WHERE salon = ? AND hash IS NOT NULL ORDER BY made').bind(w.salon)]); return json(r[0].results satisfies PhoneInfo[]); }
  if (is('POST', 'logout')) { await env.DB.prepare('DELETE FROM sessions WHERE hash = ?').bind(w.hash).run(); return json({ ok: true }, 200, gone); }
  if (is('POST', 'erase')) {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessions WHERE user IN (SELECT id FROM users WHERE salon = ?)').bind(w.salon), env.DB.prepare('DELETE FROM users WHERE salon = ?').bind(w.salon), env.DB.prepare('DELETE FROM phones WHERE salon = ?').bind(w.salon),
      env.DB.prepare('DELETE FROM rec WHERE salon = ?').bind(w.salon), env.DB.prepare('DELETE FROM salons WHERE id = ?').bind(w.salon),
    ]);
    return json({ ok: true }, 200, gone);
  }
  return json({ salon: w.salon, email: w.email, started: w.started, seq: w.seq } satisfies Me);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    try { return await api(req, env, url); } catch (e) {
      // Most likely the free daily limit. The phone keeps its changes and tries again later.
      console.error(url.pathname, e instanceof Error ? e.message : 'error');
      return url.pathname === '/api/callback' || url.pathname === '/api/login' ? to('/?in=no', 303, []) : json({ error: 'later' }, 503);
    }
  },
};
