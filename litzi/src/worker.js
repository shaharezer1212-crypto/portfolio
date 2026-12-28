import { migrate, getMeta, setMeta, bump } from './db.js';
import { generateVapid, sendPush, b64u } from './push.js';
import {
  clean, validId, remindAt, nextCharge, chargeId, chargeEpoch, chargeData, parseAmount, money,
  merchantKey, ruleId, today, addDays, addMonth, monthOf, toEpoch, DEFAULT_TIME,
} from '../public/js/shared.js';
import { guessCat, catName } from '../public/js/catalog.js';

const COOKIE = '__Host-litzi';
const YEAR = 400 * 86400;
const INVITE_TTL = 48 * 3600e3;
const MAX_OPS = 20;

class Fail extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });

const uid = () => crypto.randomUUID();
const secret = (n = 32) => b64u(crypto.getRandomValues(new Uint8Array(n)));
const hash = async (s) => b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const text = (v, max) => {
  const s = typeof v === 'string' ? v.trim().slice(0, max) : '';
  if (!s) throw new Fail(400, 'missing');
  return s;
};

// המחירון מתעדכן בגיטהאב פעמיים בשבוע. מגישים את הגרסה העדכנית, ואם היא לא זמינה, את זו שנפרסה עם האפליקציה.
async function prices(req, env) {
  if (env.PRICES_URL) {
    try {
      const res = await fetch(env.PRICES_URL, { cf: { cacheTtl: 21600, cacheEverything: true }, signal: AbortSignal.timeout(4000) });
      if (res.ok) return new Response(res.body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=21600', 'X-Content-Type-Options': 'nosniff' } });
    } catch { /* ממשיכים לקובץ המקומי */ }
  }
  return env.ASSETS.fetch(req);
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    try {
      if (url.pathname === '/data/prices.json') return await prices(req, env);
      await migrate(env.DB);
      if (url.pathname.startsWith('/hook/')) return await payHook(req, env, ctx, url);
      if (url.pathname.startsWith('/api/')) return await api(req, env, ctx, url);
      return env.ASSETS.fetch(req);
    } catch (e) {
      if (e instanceof Fail) return json({ error: e.code }, e.status);
      console.error(e?.stack || e);
      return json({ error: 'server' }, 500);
    }
  },
  async scheduled(event, env) {
    await migrate(env.DB);
    await runDue(env, Date.now());
  },
};

/* ---------- API ---------- */

async function api(req, env, ctx, url) {
  const route = `${req.method} ${url.pathname.slice(4)}`;
  let body = {};
  if (req.method !== 'GET') {
    // הגנת CSRF: רק JSON, ורק מאותו מקור.
    const origin = req.headers.get('Origin');
    if (origin && origin !== url.origin) throw new Fail(403, 'origin');
    if (!(req.headers.get('Content-Type') || '').startsWith('application/json')) throw new Fail(415, 'json');
    body = await readJson(req);
  }
  if (route === 'POST /home') return createHome(env, body, url);
  if (route === 'POST /join') return join(env, body, url);

  const me = await auth(req, env);
  switch (route) {
    case 'GET /state': {
      const rev = Number(url.searchParams.get('rev'));
      if (rev && rev === me.rev) return json({ same: true });
      return json(await loadState(env, me));
    }
    case 'GET /month': {
      const m = url.searchParams.get('m') || '';
      if (!/^\d{4}-\d{2}$/.test(m)) throw new Fail(400, 'month');
      const { results } = await env.DB.prepare(`SELECT id, kind, data, created_at FROM items WHERE home_id = ? AND kind = 'exp' AND month = ?`).bind(me.home_id, m).all();
      return json({ items: results.map(row) });
    }
    case 'POST /ops': return json(await applyOps(env, ctx, me, body.ops, url));
    case 'POST /invite': return json(await invite(env, me, body));
    case 'POST /home/update': {
      const budget = Number.isInteger(body.budget) && body.budget >= 0 && body.budget < 1e10 ? body.budget : 0;
      await env.DB.prepare('UPDATE homes SET name = ?, budget = ?, settle = ?, rev = rev + 1 WHERE id = ?')
        .bind(text(body.name, 40), budget, body.settle === false ? 0 : 1, me.home_id).run();
      return json(await loadState(env, me));
    }
    case 'POST /me/update':
      await env.DB.batch([env.DB.prepare('UPDATE members SET name = ? WHERE id = ?').bind(text(body.name, 24), me.id), bump(env.DB, me.home_id)]);
      return json(await loadState(env, me));
    case 'POST /pay/rotate':
      await env.DB.batch([env.DB.prepare('UPDATE members SET pay_token = ? WHERE id = ?').bind(secret(18), me.id), bump(env.DB, me.home_id)]);
      return json(await loadState(env, me));
    case 'POST /push/subscribe': return subscribe(env, me, body, url);
    case 'POST /push/unsubscribe':
      await env.DB.prepare('DELETE FROM subs WHERE endpoint = ? AND member_id = ?').bind(String(body.endpoint || ''), me.id).run();
      return json({ ok: true });
    case 'POST /push/test': {
      const sent = await notify(env, [me.id], { title: 'ההתראות עובדות', body: 'מעכשיו התזכורות שלכם יגיעו לכאן.', path: '/' });
      return json({ sent });
    }
    case 'POST /logout':
      await env.DB.prepare('DELETE FROM sessions WHERE hash = ?').bind(me.session).run();
      return json({ ok: true }, 200, { 'Set-Cookie': cookie('', 0) });
    default: throw new Fail(404, 'route');
  }
}

async function readJson(req) {
  const raw = await req.text();
  if (raw.length > 64_000) throw new Fail(413, 'size');
  try {
    const v = JSON.parse(raw || '{}');
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  } catch { /* נופל לשגיאה */ }
  throw new Fail(400, 'json');
}

const cookie = (v, age) => `${COOKIE}=${v}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`;

async function auth(req, env) {
  const m = (req.headers.get('Cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]{20,})`));
  if (!m) throw new Fail(401, 'auth');
  const session = await hash(m[1]);
  const me = await env.DB.prepare(
    `SELECT m.id, m.name, m.home_id, m.pay_token, m.pay_last, h.rev FROM sessions s
     JOIN members m ON m.id = s.member_id JOIN homes h ON h.id = m.home_id WHERE s.hash = ?`).bind(session).first();
  if (!me) throw new Fail(401, 'auth');
  return { ...me, session };
}

async function openSession(env, memberId, homeId) {
  const token = secret();
  await env.DB.prepare('INSERT INTO sessions (hash, member_id, home_id, created_at) VALUES (?, ?, ?, ?)')
    .bind(await hash(token), memberId, homeId, Date.now()).run();
  const me = await env.DB.prepare('SELECT m.*, h.rev FROM members m JOIN homes h ON h.id = m.home_id WHERE m.id = ?').bind(memberId).first();
  return json(await loadState(env, me), 200, { 'Set-Cookie': cookie(token, YEAR) });
}

async function createHome(env, body, url) {
  const name = text(body.name, 24);
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM homes').first();
  if (n >= Number(env.MAX_HOMES || 3)) throw new Fail(403, 'full');
  const home = uid(); const member = uid(); const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO homes (id, name, created_at) VALUES (?, ?, ?)').bind(home, 'הבית שלנו', now),
    env.DB.prepare('INSERT INTO members (id, home_id, name, pay_token, created_at) VALUES (?, ?, ?, ?, ?)').bind(member, home, name, secret(18), now),
    setMeta(env.DB, 'origin', url.origin),
  ]);
  return openSession(env, member, home);
}

async function invite(env, me, body) {
  // member מוגדר: קוד כניסה למכשיר נוסף של אחד מבני הבית. בלי member: הצטרפות של בן/בת הזוג.
  const { results: members } = await env.DB.prepare('SELECT id FROM members WHERE home_id = ?').bind(me.home_id).all();
  const target = body.member ? members.find((m) => m.id === body.member)?.id : null;
  if (body.member && !target) throw new Fail(400, 'member');
  if (!target && members.length >= 2) throw new Fail(409, 'full');
  const n = crypto.getRandomValues(new Uint32Array(2));
  const code = String((BigInt(n[0]) * 4294967296n + BigInt(n[1])) % 100000000n).padStart(8, '0');
  const expires = Date.now() + INVITE_TTL;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM invites WHERE expires_at < ? OR (home_id = ? AND member_id IS ?)').bind(Date.now(), me.home_id, target),
    env.DB.prepare('INSERT INTO invites (code, home_id, member_id, expires_at) VALUES (?, ?, ?, ?)').bind(code, me.home_id, target, expires),
  ]);
  return { code, expires };
}

async function join(env, body) {
  // עד 40 ניסיונות כושלים בשעה, כדי שלא יהיה אפשר לנחש קוד.
  const slot = `join:${Math.floor(Date.now() / 3600e3)}`;
  if (Number(await getMeta(env.DB, slot)) >= 40) throw new Fail(429, 'slow');
  const code = String(body.code || '').replace(/\D/g, '');
  const inv = await env.DB.prepare('SELECT * FROM invites WHERE code = ? AND expires_at > ?').bind(code, Date.now()).first();
  if (!inv) {
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM meta WHERE k LIKE 'join:%' AND k <> ?`).bind(slot),
      env.DB.prepare(`INSERT INTO meta (k, v) VALUES (?, '1') ON CONFLICT (k) DO UPDATE SET v = CAST(v AS INTEGER) + 1`).bind(slot),
    ]);
    throw new Fail(404, 'code');
  }
  const name = inv.member_id ? '' : text(body.name, 24);
  const used = await env.DB.prepare('DELETE FROM invites WHERE code = ?').bind(code).run();
  if (!used.meta.changes) throw new Fail(404, 'code');
  let member = inv.member_id;
  if (!member) {
    member = uid();
    const r = await env.DB.prepare(
      `INSERT INTO members (id, home_id, name, pay_token, created_at) SELECT ?1, ?2, ?3, ?4, ?5
       WHERE (SELECT COUNT(*) FROM members WHERE home_id = ?2) < 2`).bind(member, inv.home_id, name, secret(18), Date.now()).run();
    if (!r.meta.changes) throw new Fail(409, 'full');
    await bump(env.DB, inv.home_id).run();
  }
  return openSession(env, member, inv.home_id);
}

const row = (r) => ({ id: r.id, kind: r.kind, data: JSON.parse(r.data), at: r.created_at });

async function loadState(env, me) {
  const from = addMonth(monthOf(today()), -1);
  const [home, members, items, subs] = await env.DB.batch([
    env.DB.prepare('SELECT id, name, budget, settle, rev FROM homes WHERE id = ?').bind(me.home_id),
    env.DB.prepare('SELECT id, name, pay_token, pay_last FROM members WHERE home_id = ? ORDER BY created_at, id').bind(me.home_id),
    env.DB.prepare(
      `SELECT id, kind, data, created_at FROM items WHERE home_id = ?1
       AND kind IN ('shop','hist','exp','fix','task','rule','pay')
       AND (kind <> 'exp' OR month >= ?2) AND (owner IS NULL OR owner = ?3)`).bind(me.home_id, from, me.id),
    env.DB.prepare('SELECT COUNT(*) AS n FROM subs WHERE member_id = ?').bind(me.id),
  ]);
  const h = home.results[0];
  const mine = members.results.find((m) => m.id === me.id);
  return {
    rev: h.rev, from,
    home: { id: h.id, name: h.name, budget: h.budget, settle: !!h.settle },
    me: me.id,
    members: members.results.map((m) => ({ id: m.id, name: m.name })),
    items: items.results.map(row),
    payToken: mine.pay_token, payLast: mine.pay_last, subs: subs.results[0].n,
    vapid: (await vapid(env)).publicKey,
  };
}

/* ---------- שינויים ---------- */

const PRIVATE = new Set(['pay', 'rule']);

const dueFor = (kind, data) => {
  if (kind === 'task') { const t = remindAt(data); return t && t > Date.now() - 60e3 ? t : null; }
  if (kind === 'fix') { const d = nextCharge(data); return d ? chargeEpoch(d) : null; }
  return null;
};

function upsert(env, homeId, id, kind, data, owner = null) {
  return env.DB.prepare(
    `INSERT INTO items (home_id, id, kind, data, owner, month, due_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (home_id, id) DO UPDATE SET data = excluded.data, month = excluded.month, due_at = excluded.due_at
     WHERE items.kind = excluded.kind AND items.owner IS excluded.owner`)
    .bind(homeId, id, kind, JSON.stringify(data), owner, kind === 'exp' ? monthOf(data.date) : null, dueFor(kind, data), Date.now());
}

function prepare(kind, raw, members) {
  const data = clean(kind, raw, { members });
  if (kind === 'fix') {
    // לא ממלאים אחורה יותר מחודשיים.
    const floor = addDays(today(), -62);
    if (data.start < floor && !data.last) data.last = floor;
  }
  return data;
}

// שני אנשים עורכים שדות שונים של אותו פריט באותו רגע: שני השינויים נשמרים.
async function patchItem(env, homeId, op, owner, members) {
  for (let i = 0; i < 4; i++) {
    const cur = await env.DB.prepare('SELECT data FROM items WHERE home_id = ? AND id = ? AND kind = ? AND owner IS ?').bind(homeId, op.id, op.kind, owner).first();
    if (!cur) return null;
    const before = JSON.parse(cur.data);
    const data = prepare(op.kind, { ...before, ...op.data }, members);
    const res = await env.DB.prepare('UPDATE items SET data = ?, month = ?, due_at = ? WHERE home_id = ? AND id = ? AND data = ?')
      .bind(JSON.stringify(data), op.kind === 'exp' ? monthOf(data.date) : null, dueFor(op.kind, data), homeId, op.id, cur.data).run();
    if (res.meta.changes) return { before, data };
  }
  throw new Error('busy');
}

async function applyOps(env, ctx, me, ops, url) {
  if (!Array.isArray(ops) || ops.length > MAX_OPS) throw new Fail(400, 'ops');
  const { results } = await env.DB.prepare('SELECT id, name FROM members WHERE home_id = ?').bind(me.home_id).all();
  const members = results.map((m) => m.id);
  const other = members.find((id) => id !== me.id);
  const rejected = [];
  let fixTouched = false;

  for (const op of ops) {
    try {
      if (!validId(op?.id)) throw new Error('id');
      if (op.op === 'del') {
        await env.DB.prepare('DELETE FROM items WHERE home_id = ? AND id = ? AND (owner IS NULL OR owner = ?)').bind(me.home_id, op.id, me.id).run();
        continue;
      }
      const owner = PRIVATE.has(op.kind) ? me.id : null;
      let before = null;
      let data;
      if (op.op === 'patch') {
        const done = await patchItem(env, me.home_id, op, owner, members);
        if (!done) continue; // נמחק בינתיים על ידי הצד השני
        ({ before, data } = done);
      } else if (op.op === 'put') {
        data = prepare(op.kind, op.data, members);
        // אותו שינוי יכול להגיע פעמיים אם התשובה אבדה בדרך. מיידעים רק על פריט שבאמת חדש.
        if (op.kind === 'task' || op.kind === 'shop') {
          const cur = await env.DB.prepare('SELECT data FROM items WHERE home_id = ? AND id = ?').bind(me.home_id, op.id).first();
          before = cur && JSON.parse(cur.data);
        }
        await upsert(env, me.home_id, op.id, op.kind, data, owner).run();
      } else throw new Error('op');
      fixTouched ||= op.kind === 'fix';
      if (!other || op.quiet) continue;
      // משימה שעברה לאחריות הצד השני, או לשניכם: מיידעים אותו.
      const his = (t) => t?.who === 'both' || t?.who === other;
      if (op.kind === 'task' && !data.done && his(data) && !his(before)) {
        ctx.waitUntil(notify(env, [other], { title: `משימה חדשה מ${me.name}`, body: data.title, path: '/#tasks' }));
      }
      // פריט חדש ברשימה, או פריט מהסל שהוחזר אליה. ההתראה נשלחת ב־runDue, אחת לכל מה שנוסף ברצף.
      if (op.kind === 'shop' && !data.done && (!before || (before.done && !data.at))) {
        await env.DB.prepare('INSERT OR REPLACE INTO fresh (home_id, item_id, member_id, at) VALUES (?, ?, ?, ?)').bind(me.home_id, op.id, me.id, Date.now()).run();
      }
    } catch (e) {
      console.log('op rejected', op?.kind, String(e?.message || e));
      rejected.push(op?.id ?? null);
    }
  }
  if (fixTouched) await runFixed(env, Date.now(), me.home_id);
  await bump(env.DB, me.home_id).run();
  return { ...(await loadState(env, me)), rejected };
}

/* ---------- אפל פיי ---------- */

// הכתובת האישית יודעת רק להוסיף תשלום לאישור. אי אפשר לקרוא דרכה כלום.
async function payHook(req, env, ctx, url) {
  if (req.method !== 'POST') throw new Fail(405, 'method');
  const token = url.pathname.slice(6);
  const me = /^[\w-]{20,40}$/.test(token)
    ? await env.DB.prepare('SELECT id, name, home_id FROM members WHERE pay_token = ?').bind(token).first() : null;
  if (!me) throw new Fail(404, 'token');

  const raw = (await req.text()).slice(0, 8000);
  let f = {};
  try { f = JSON.parse(raw); } catch { f = Object.fromEntries(new URLSearchParams(raw)); }
  if (!f || typeof f !== 'object') f = {};
  const get = (...keys) => {
    for (const [k, v] of Object.entries(f)) if (keys.includes(k.trim().toLowerCase()) && v !== null && typeof v !== 'object' && String(v).trim()) return String(v).trim();
    return '';
  };
  const merchant = get('merchant', 'name', 'עסק').slice(0, 80);
  // קיצורי הדרך של אפל לפעמים מחזירים סכום ריק. שומרים בכל זאת ושואלים כמה זה היה.
  const amount = parseAmount(get('amount', 'סכום')) || 0;
  const now = Date.now();

  const { n } = await env.DB.prepare(`SELECT COUNT(*) AS n FROM items WHERE home_id = ? AND kind = 'pay' AND owner = ?`).bind(me.home_id, me.id).first();
  if (n >= 200) throw new Fail(429, 'full');

  // אותו תשלום שנשלח פעמיים תוך שתי דקות נרשם פעם אחת.
  const dup = await env.DB.prepare(
    `SELECT id FROM items WHERE home_id = ? AND kind = 'pay' AND owner = ? AND created_at > ? AND json_extract(data, '$.merchant') = ? AND json_extract(data, '$.amount') = ?`)
    .bind(me.home_id, me.id, now - 120e3, merchant, amount).first();
  if (dup) return json({ ok: true, message: 'התשלום כבר נקלט' });

  const rule = merchant ? await env.DB.prepare('SELECT data FROM items WHERE home_id = ? AND id = ?').bind(me.home_id, ruleId(me.id, merchant)).first() : null;
  const known = rule ? JSON.parse(rule.data) : null;
  const cat = known?.cat || guessCat(merchant);
  const title = known?.title || merchant || 'תשלום באפל פיי';
  const stamp = env.DB.prepare('UPDATE members SET pay_last = ? WHERE id = ?').bind(now, me.id);
  let note;

  if (known?.auto && amount) {
    const id = uid();
    await env.DB.batch([upsert(env, me.home_id, id, 'exp', { title, amount, cat, date: today(), by: me.id, src: 'pay', merchant }), stamp, bump(env.DB, me.home_id)]);
    note = { title: `${money(amount)} ב${merchant}`, body: `נוסף להוצאות הבית, תחת ${catName(cat)}.`, path: '/#money' };
  } else {
    const data = { merchant, title, amount, cat, date: today() };
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO items (home_id, id, kind, data, owner, created_at) VALUES (?, ?, 'pay', ?, ?, ?)`).bind(me.home_id, uid(), JSON.stringify(data), me.id, now),
      stamp, bump(env.DB, me.home_id),
    ]);
    note = amount
      ? { title: `${money(amount)}${merchant ? ` ב${merchant}` : ' באפל פיי'}`, body: 'זו הוצאה של הבית?', path: '/#money' }
      : { title: merchant ? `שילמת ב${merchant}` : 'שילמת באפל פיי', body: 'הסכום לא הגיע מהטלפון. כמה זה היה?', path: '/#money' };
  }
  ctx.waitUntil(notify(env, [me.id], note));
  return json({ ok: true, message: 'התשלום נקלט' });
}

/* ---------- התראות ---------- */

let vapidCache;
async function vapid(env) {
  if (vapidCache) return vapidCache;
  let v = await getMeta(env.DB, 'vapid');
  if (!v) {
    // שתי בקשות במקביל: הראשונה שנכתבה היא הקובעת.
    await env.DB.prepare('INSERT OR IGNORE INTO meta (k, v) VALUES (?, ?)').bind('vapid', JSON.stringify(await generateVapid())).run();
    v = await getMeta(env.DB, 'vapid');
  }
  return (vapidCache = JSON.parse(v));
}

const PUSH_HOSTS = /(^|\.)(push\.apple\.com|googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;

async function subscribe(env, me, body, url) {
  const { endpoint, keys } = body.sub || {};
  let host = '';
  try { const u = new URL(endpoint); host = u.protocol === 'https:' ? u.hostname : ''; } catch { /* לא תקין */ }
  const local = env.ALLOW_LOCAL_PUSH === '1' && /^http:\/\/127\.0\.0\.1:/.test(endpoint || '');
  if (!local && !PUSH_HOSTS.test(host)) throw new Fail(400, 'endpoint');
  if (!/^[\w-]{80,100}$/.test(keys?.p256dh || '') || !/^[\w-]{20,30}$/.test(keys?.auth || '')) throw new Fail(400, 'keys');
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO subs (endpoint, member_id, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (endpoint) DO UPDATE SET member_id = excluded.member_id, p256dh = excluded.p256dh, auth = excluded.auth`)
      .bind(endpoint, me.id, keys.p256dh, keys.auth, Date.now()),
    setMeta(env.DB, 'origin', url.origin),
    bump(env.DB, me.home_id),
  ]);
  return json(await loadState(env, me));
}

async function notify(env, memberIds, { title, body, path }) {
  const marks = memberIds.map(() => '?').join(',');
  const { results: subs } = await env.DB.prepare(`SELECT endpoint, p256dh, auth FROM subs WHERE member_id IN (${marks}) ORDER BY created_at DESC LIMIT 6`).bind(...memberIds).all();
  if (!subs.length) return 0;
  const origin = (await getMeta(env.DB, 'origin')) || 'https://example.com';
  const keys = await vapid(env);
  // הפורמט של Declarative Web Push. אייפון חדש מציג אותו לבד, ובשאר המכשירים ה-service worker קורא אותו.
  const message = { web_push: 8030, notification: { title, body, navigate: origin + path, lang: 'he', dir: 'rtl' } };
  const out = await Promise.all(subs.map(async (s) => {
    const r = await sendPush(s, message, keys, origin.startsWith('https:') ? origin : 'https://example.com');
    if (r === 'gone') await env.DB.prepare('DELETE FROM subs WHERE endpoint = ?').bind(s.endpoint).run();
    return r === 'ok';
  }));
  return out.filter(Boolean).length;
}

/* ---------- מה שרץ כל דקה ---------- */

// שולחים אחרי דקה שקטה, או אחרי חמש דקות אם ממשיכים להוסיף. מה שנמחק או נקנה בינתיים לא מופיע.
async function runFresh(env, now) {
  const quiet = Number(env.SHOP_QUIET ?? 60) * 1000;
  const { results } = await env.DB.prepare(
    `SELECT home_id, member_id FROM fresh GROUP BY home_id, member_id HAVING MAX(at) <= ? OR MIN(at) <= ? LIMIT 8`).bind(now - quiet, now - quiet * 5).all();
  for (const r of results) {
    const { results: got } = await env.DB.prepare('DELETE FROM fresh WHERE home_id = ? AND member_id = ? RETURNING item_id').bind(r.home_id, r.member_id).all();
    if (!got.length) continue;
    const { results: rows } = await env.DB.prepare(
      `SELECT data FROM items WHERE home_id = ? AND kind = 'shop' AND id IN (SELECT value FROM json_each(?)) ORDER BY created_at`)
      .bind(r.home_id, JSON.stringify(got.map((g) => g.item_id))).all();
    const names = rows.map((x) => JSON.parse(x.data)).filter((d) => !d.done).map((d) => d.name);
    if (!names.length) continue;
    const { results: people } = await env.DB.prepare('SELECT id, name FROM members WHERE home_id = ?').bind(r.home_id).all();
    const to = people.filter((m) => m.id !== r.member_id).map((m) => m.id);
    const from = people.find((m) => m.id === r.member_id)?.name;
    if (!to.length || !from) continue;
    const more = names.length - 6;
    await notify(env, to, { title: `לרשימת הקניות, מ${from}`, body: names.slice(0, 6).join(', ') + (more > 1 ? ` ועוד ${more}` : more === 1 ? ' ועוד אחד' : ''), path: '/#shop' });
  }
}

export async function runDue(env, now) {
  await runFixed(env, now);
  await runFresh(env, now);
  const { results } = await env.DB.prepare(
    `SELECT home_id, id, data, due_at FROM items WHERE due_at <= ? AND kind = 'task' ORDER BY due_at LIMIT 8`).bind(now).all();
  for (const r of results) {
    // תופסים את התזכורת לפני השליחה, כדי שלא תישלח פעמיים.
    const claim = await env.DB.prepare('UPDATE items SET due_at = NULL WHERE home_id = ? AND id = ? AND due_at = ?').bind(r.home_id, r.id, r.due_at).run();
    if (!claim.meta.changes) continue;
    const t = JSON.parse(r.data);
    const to = t.who === 'both'
      ? (await env.DB.prepare('SELECT id FROM members WHERE home_id = ?').bind(r.home_id).all()).results.map((m) => m.id) : [t.who];
    await notify(env, to, { title: t.title, body: whenText(t, now), path: '/#tasks' });
  }
}

function whenText(t, now) {
  const day = today(now);
  const time = t.time ? ` ב־${t.time}` : '';
  if (t.date === day) return t.time && toEpoch(t.date, t.time) <= now + 60e3 ? 'עכשיו' : `היום${time}`;
  if (t.date === addDays(day, 1)) return `מחר${time}`;
  return `${Number(t.date.slice(8))}.${Number(t.date.slice(5, 7))}${t.time ? time : ` ב־${DEFAULT_TIME}`}`;
}

// יוצר הוצאה מכל הורדה קבועה שהגיע זמנה. המזהה נגזר מהתאריך, כך שאי אפשר לרשום פעמיים.
async function runFixed(env, now, homeId = null) {
  const { results } = await env.DB.prepare(
    `SELECT home_id, id, data FROM items WHERE due_at <= ?1 AND kind = 'fix' AND (?2 IS NULL OR home_id = ?2) ORDER BY due_at LIMIT 8`).bind(now, homeId).all();
  for (const r of results) {
    const f = JSON.parse(r.data);
    const batch = [];
    for (let i = 0; i < 6; i++) {
      const d = nextCharge(f);
      if (!d || chargeEpoch(d) > now) break;
      const e = { ...chargeData(f, d), merchant: '' };
      batch.push(env.DB.prepare(
        `INSERT OR IGNORE INTO items (home_id, id, kind, data, month, created_at) VALUES (?, ?, 'exp', ?, ?, ?)`)
        .bind(r.home_id, chargeId(r.id, d), JSON.stringify(e), monthOf(d), now));
      f.last = d;
    }
    const next = nextCharge(f);
    batch.push(env.DB.prepare(`UPDATE items SET data = json_set(data, '$.last', ?), due_at = ? WHERE home_id = ? AND id = ?`)
      .bind(f.last || '', next ? chargeEpoch(next) : null, r.home_id, r.id));
    batch.push(bump(env.DB, r.home_id));
    await env.DB.batch(batch);
  }
}
