// The online side: Google sign-in, and one khata per salon.
// Rule that keeps salons apart: the salon number always comes from the sign-in (`who`), never from the request.
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { DAILY, KINDS, MAX_PUSH, PAGE, type Change, type Me, type SyncReply } from '../src/wire';

/** The small part of Cloudflare's database interface that is used here. */
interface Stmt { bind(...v: unknown[]): Stmt; first<T>(): Promise<T | null>; run(): Promise<unknown> }
export interface Env {
  DB: { prepare(sql: string): Stmt; batch(s: Stmt[]): Promise<{ results: any[] }[]> };
  GOOGLE_CLIENT_ID: string;
  /** Only set on a developer's computer, to try sign-in against a stand-in for Google. */
  AUTH_URL?: string; CERTS_URL?: string;
}

const DAY = 864e5, YEAR = 365 * 86400;
const MAX_BODY = 1_000_000, MAX_REC = 8000;
const SESSION = '__Host-sd', NONCE = '__Host-nonce';

const SAFE = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const json = (x: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(x, { status, headers: { ...SAFE, ...headers } });
const to = (url: string, status: number, cookies: string[]) => { const h = new Headers({ ...SAFE, Location: url }); cookies.forEach(c => h.append('Set-Cookie', c)); return new Response(null, { status, headers: h }); };
const cookie = (r: Request, name: string) => (r.headers.get('Cookie') || '').split(/;\s*/).find(c => c.startsWith(name + '='))?.slice(name.length + 1) || '';
const secret = () => [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('');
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

async function api(req: Request, env: Env, url: URL) {
  const is = (method: string, path: string) => req.method === method && url.pathname === '/api/' + path;
  if (is('GET', 'login')) return login(url, env);
  if (is('POST', 'callback')) return callback(req, env);
  // Everything below acts for the person signed in, so other websites must not be able to trigger it.
  if (req.method === 'POST' && req.headers.get('Origin') !== url.origin) return json({ error: 'origin' }, 403);
  if (!is('GET', 'me') && !is('POST', 'sync') && !is('POST', 'logout') && !is('POST', 'erase')) return json({ error: 'no' }, 404);
  const w = await who(req, env); if (!w) return json({ error: 'login' }, 401);
  if (is('POST', 'sync')) return sync(req, env, w);
  const gone = { 'Set-Cookie': SESSION_COOKIE('', 0) };
  if (is('POST', 'logout')) { await env.DB.prepare('DELETE FROM sessions WHERE hash = ?').bind(w.hash).run(); return json({ ok: true }, 200, gone); }
  if (is('POST', 'erase')) {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessions WHERE user IN (SELECT id FROM users WHERE salon = ?)').bind(w.salon), env.DB.prepare('DELETE FROM users WHERE salon = ?').bind(w.salon),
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
