// בדיקות מקצה לקצה: שרת אמיתי (workerd + D1 מקומי), ושרת Push מדומה שמפענח את ההודעות.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import crypto from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { today, addDays, addMonths, monthOf, addMonth, TZ } from '../public/js/shared.js';

const PORT = 8791; const PUSH = 8792; const BASE = `http://localhost:${PORT}`;
let dev; let pushServer; let dir; let logs = '';
const inbox = [];
let pushStatus = 201;

const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
const authSecret = crypto.randomBytes(16);

function decrypt(buf) {
  const salt = buf.subarray(0, 16); const len = buf[20]; const as = buf.subarray(21, 21 + len); const data = buf.subarray(21 + len);
  const shared = ecdh.computeSecret(as);
  const ikm = crypto.hkdfSync('sha256', shared, authSecret, Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), as]), 32);
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, 'Content-Encoding: aes128gcm\0', 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, 'Content-Encoding: nonce\0', 12));
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(data.subarray(-16));
  const out = Buffer.concat([d.update(data.subarray(0, -16)), d.final()]);
  assert.equal(out.at(-1), 2);
  return JSON.parse(out.subarray(0, -1));
}
function checkVapid(header) {
  const [, t, k] = header.match(/^vapid t=([^,]+), k=(.+)$/);
  const [h, p, s] = t.split('.');
  const raw = Buffer.from(k, 'base64url');
  const key = crypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') } });
  assert.ok(crypto.verify('sha256', Buffer.from(`${h}.${p}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
  const claims = JSON.parse(Buffer.from(p, 'base64url'));
  assert.equal(claims.aud, `http://127.0.0.1:${PUSH}`);
}

class Phone {
  cookie = '';
  async req(method, path, body, headers = {}) {
    const res = await fetch(BASE + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), Cookie: this.cookie, ...headers }, body: body && JSON.stringify(body) });
    const set = res.headers.get('set-cookie'); if (set) { this.cookie = set.split(';')[0]; this.flags = set; }
    const data = await res.json(); return { status: res.status, ...data };
  }
  state() { return this.req('GET', '/api/state'); }
  ops(...ops) { return this.req('POST', '/api/ops', { ops }); }
  put(kind, id, data) { return this.ops({ op: 'put', kind, id, data }); }
}
const cron = () => fetch(`${BASE}/__scheduled?cron=*+*+*+*+*`);
const until = async (f) => { for (let i = 0; i < 60; i++) { const v = await f(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); } throw new Error('timeout'); };
const kinds = (s, k) => s.items.filter((i) => i.kind === k);
const task = (o) => ({ title: 'משימה', who: 'both', date: '', time: '', remind: 'none', repeat: 'none', done: false, ...o });

const A = new Phone(); const B = new Phone(); let a; let b;

before(async () => {
  pushServer = http.createServer((q, r) => { const c = []; q.on('data', (x) => c.push(x)); q.on('end', () => { try { checkVapid(q.headers.authorization); inbox.push({ to: q.url, ...decrypt(Buffer.concat(c)).notification }); } catch (e) { inbox.push({ error: e }); } r.statusCode = pushStatus; r.end(); }); }).listen(PUSH, '127.0.0.1');
  dir = mkdtempSync(join(tmpdir(), 'litzi-'));
  dev = spawn('npx', ['wrangler', 'dev', '--test-scheduled', '--port', String(PORT), '--persist-to', dir, '--var', 'ALLOW_LOCAL_PUSH:1', '--var', 'MAX_HOMES:2', '--var', 'SHOP_QUIET:0'], { detached: true, env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } });
  dev.stdout.on('data', (d) => { logs += d; }); dev.stderr.on('data', (d) => { logs += d; });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`${BASE}/api/state`)).status === 401) return; } catch { /* עולה */ } await new Promise((r) => setTimeout(r, 300)); }
  throw new Error(`השרת לא עלה\n${logs}`);
});
after(() => { try { process.kill(-dev.pid); } catch { /* */ } pushServer.close(); rmSync(dir, { recursive: true, force: true }); });

test('פתיחת בית והצטרפות בקוד חד־פעמי', async () => {
  assert.equal((await A.req('POST', '/api/home', { name: ' ' })).status, 400);
  a = await A.req('POST', '/api/home', { name: 'דנה' });
  assert.equal(a.status, 200);
  assert.match(A.flags, /HttpOnly; Secure; SameSite=Lax/);
  const { code } = await A.req('POST', '/api/invite', {});
  assert.match(code, /^\d{8}$/);
  assert.equal((await B.req('POST', '/api/join', { code: '00000000', name: 'x' })).status, 404);
  b = await B.req('POST', '/api/join', { code: `${code.slice(0, 4)} ${code.slice(4)}`, name: 'עומר' });
  assert.equal(b.status, 200);
  assert.equal(b.home.id, a.home.id);
  assert.equal((await new Phone().req('POST', '/api/join', { code, name: 'x' })).status, 404);
  assert.equal((await A.req('POST', '/api/invite', {})).status, 409);
  const again = await A.req('POST', '/api/invite', { member: b.me });
  const B2 = new Phone();
  assert.equal((await B2.req('POST', '/api/join', { code: again.code })).me, b.me);
});

test('הגבלת בתים, CSRF ובידוד בין בתים', async () => {
  const C = new Phone();
  const c = await C.req('POST', '/api/home', { name: 'זר' });
  assert.equal((await new Phone().req('POST', '/api/home', { name: 'שלישי' })).error, 'full');
  assert.equal((await A.req('POST', '/api/invite', { member: c.me })).status, 400);
  await A.put('shop', 'secret', { name: 'חלב' });
  assert.equal((await C.state()).items.length, 0);
  await C.ops({ op: 'del', kind: 'shop', id: 'secret' });
  assert.equal(kinds(await B.state(), 'shop').length, 1);
  assert.equal((await A.req('POST', '/api/ops', { ops: [] }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await A.req('POST', '/api/ops', undefined, { 'Content-Type': 'text/plain' })).status, 415);
});

test('סנכרון, מיזוג שדות ודחיית נתונים שבורים', async () => {
  await A.put('shop', 's1', { name: 'ביצים', qty: '', aisle: 'dairy' });
  await Promise.all([A.ops({ op: 'patch', kind: 'shop', id: 's1', data: { done: true } }), B.ops({ op: 'patch', kind: 'shop', id: 's1', data: { qty: '2' } })]);
  const s = await B.state();
  const both = kinds(s, 'shop').find((i) => i.id === 's1').data;
  assert.deepEqual([both.done, both.qty], [true, '2']);
  assert.equal((await A.req('GET', `/api/state?rev=${s.rev}`)).same, true);
  const bad = await A.put('exp', 'e-bad', { title: 'x', amount: 0, date: today(), by: a.me });
  assert.deepEqual(bad.rejected, ['e-bad']);
  // מחיקה מול עדכון: מה שנמחק לא קם לתחייה
  await A.ops({ op: 'del', kind: 'shop', id: 's1' });
  assert.equal(kinds(await B.ops({ op: 'patch', kind: 'shop', id: 's1', data: { qty: '9' } }), 'shop').some((i) => i.id === 's1'), false);
});

test('התראות: הצפנה, חתימה, משימה שהוקצתה ותזכורת פעם אחת', async () => {
  const sub = (n) => ({ sub: { endpoint: `http://127.0.0.1:${PUSH}/${n}`, keys: { p256dh: ecdh.getPublicKey('base64url'), auth: authSecret.toString('base64url') } } });
  assert.equal((await A.req('POST', '/api/push/subscribe', { sub: { endpoint: 'https://evil.example/x', keys: sub('x').sub.keys } })).status, 400);
  assert.equal((await A.req('POST', '/api/push/subscribe', sub('a'))).subs, 1);
  assert.equal((await B.req('POST', '/api/push/subscribe', sub('b'))).subs, 1);
  assert.equal((await A.req('POST', '/api/push/test', {})).sent, 1);
  assert.equal(inbox.at(-1).error, undefined, inbox.at(-1).error?.stack);
  assert.equal(inbox.at(-1).title, 'ההתראות עובדות');

  inbox.length = 0;
  await A.put('task', 't-assign', task({ title: 'להוציא זבל', who: b.me }));
  await until(() => inbox.length);
  assert.equal(inbox[0].to, '/b'); assert.equal(inbox[0].title, 'משימה חדשה מדנה'); assert.equal(inbox[0].body, 'להוציא זבל');

  await cron(); // שולח את מה שנוסף לקניות בבדיקות הקודמות
  inbox.length = 0;
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(Date.now());
  await A.put('task', 't-now', task({ title: 'עכשיו', date: today(), time, remind: 'at' }));
  await A.put('task', 't-later', task({ title: 'מחר', date: addDays(today(), 1), remind: 'at' }));
  await until(() => inbox.length >= 2);
  assert.deepEqual(inbox.map((m) => [m.to, m.title, m.body]).sort(), [['/b', 'משימה חדשה מדנה', 'מחר'], ['/b', 'משימה חדשה מדנה', 'עכשיו']]);
  inbox.length = 0;
  await Promise.all([cron(), cron()]); await cron();
  await until(() => inbox.length >= 2);
  assert.deepEqual(inbox.map((m) => m.title), ['עכשיו', 'עכשיו']);
  assert.deepEqual(inbox.map((m) => m.to).sort(), ['/a', '/b']);
});

test('אפל פיי: אישור, סכום חסר, כפילות, פרטיות וכלל אוטומטי', async () => {
  const hook = (body, token = a.payToken, type = 'application/json') => fetch(`${BASE}/hook/${token}`, { method: 'POST', headers: { 'Content-Type': type }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  assert.equal((await hook({}, 'x'.repeat(24))).status, 404);
  inbox.length = 0;
  assert.equal((await hook({ Merchant: 'שופרסל דיל', Amount: '₪214.30' })).status, 200);
  await hook({ merchant: 'שופרסל דיל', amount: '₪214.30' });
  let s = await A.state();
  assert.equal(kinds(s, 'pay').length, 1);
  assert.deepEqual([kinds(s, 'pay')[0].data.amount, kinds(s, 'pay')[0].data.cat], [21430, 'super']);
  assert.ok(s.payLast > 0);
  assert.equal(kinds(await B.state(), 'pay').length, 0);
  assert.equal(kinds(s, 'exp').length, 0);
  await until(() => inbox.length);
  assert.deepEqual([inbox[0].to, inbox[0].title, inbox[0].body], ['/a', '₪214.30 בשופרסל דיל', 'זו הוצאה של הבית?']);

  await hook({ merchant: '', amount: '' });
  await hook('merchant=%D7%A7%D7%A4%D7%94&amount=18', a.payToken, 'application/x-www-form-urlencoded');
  s = await A.state();
  assert.deepEqual(kinds(s, 'pay').map((p) => p.data.amount).sort((x, y) => x - y), [0, 1800, 21430]);

  await A.put('rule', `r:${a.me}:שופרסל דיל`, { merchant: 'שופרסל דיל', title: 'סופר שבועי', cat: 'super', auto: true, by: a.me });
  await hook({ merchant: 'שופרסל דיל', amount: '99' });
  s = await B.state();
  assert.deepEqual(kinds(s, 'exp').map((e) => [e.data.title, e.data.amount, e.data.by]), [['סופר שבועי', 9900, a.me]]);
  assert.equal(kinds(s, 'rule').length, 0);

  const old = a.payToken;
  a = { ...a, ...(await A.req('POST', '/api/pay/rotate', {})) };
  assert.equal((await hook({ amount: '5' }, old)).status, 404);
});

test('התראות לצד השני: קניות בהתראה אחת, בלי כפילויות', async () => {
  const shop = (name, o) => ({ name, qty: '', aisle: 'dairy', sku: '', done: false, by: a.me, at: 0, ...o });
  await cron(); inbox.length = 0;
  await A.ops({ op: 'put', kind: 'shop', id: 'n1', data: shop('חלב') }, { op: 'put', kind: 'shop', id: 'n2', data: shop('ביצים') });
  await A.put('shop', 'n3', shop('נמחק')); await A.ops({ op: 'del', id: 'n3' });
  await A.put('shop', 'n1', shop('חלב')); // אותו שינוי נשלח שוב
  await Promise.all([cron(), cron()]); await cron();
  await until(() => inbox.length);
  assert.deepEqual(inbox.map((m) => [m.to, m.title, m.body]), [['/b', 'לרשימת הקניות, מדנה', 'חלב, ביצים']]);
  assert.match(inbox[0].navigate, /#shop$/);

  inbox.length = 0;
  await A.ops({ op: 'patch', kind: 'shop', id: 'n1', data: { done: true, at: 5 } });
  await A.ops({ op: 'patch', kind: 'shop', id: 'n1', data: { done: false, at: 6 } }); // סימון בטעות
  await A.ops({ op: 'put', kind: 'shop', id: 'n4', data: shop('הוחזר'), quiet: true });
  await A.put('task', 't-assign', task({ title: 'להוציא זבל', who: b.me }));
  await cron(); await new Promise((r) => setTimeout(r, 300));
  assert.equal(inbox.length, 0);
  await A.ops({ op: 'patch', kind: 'shop', id: 'n1', data: { done: true, at: 7 } });
  await A.ops({ op: 'patch', kind: 'shop', id: 'n1', data: { done: false, at: 0 } }); // הוספה מחדש מהסל
  await cron(); await until(() => inbox.length);
  assert.equal(inbox[0].body, 'חלב');
});

test('הורדות קבועות נרשמות פעם אחת, ולא אחורה מדי', async () => {
  const start = addMonths(`${monthOf(today())}-01`, -1);
  const f = { title: 'שכירות', amount: 520000, cat: 'home', by: a.me, start, every: 1, until: '', last: '', paused: false };
  let s = await A.put('fix', 'f1', f);
  const mine = (x) => kinds(x, 'exp').filter((e) => e.id.startsWith('fx:f1:')).map((e) => e.data.date).sort();
  assert.deepEqual(mine(s), [start, `${monthOf(today())}-01`]);
  await cron(); await cron();
  s = await B.state();
  assert.equal(mine(s).length, 2);
  assert.equal(s.items.find((i) => i.id === 'f1').data.last, `${monthOf(today())}-01`);
  s = await A.ops({ op: 'patch', kind: 'fix', id: 'f1', data: { amount: 550000 } });
  assert.deepEqual(kinds(s, 'exp').filter((e) => e.id.startsWith('fx:f1')).map((e) => e.data.amount), [520000, 520000]);
  s = await A.put('fix', 'f-old', { ...f, start: '2020-01-01' });
  assert.ok(kinds(s, 'exp').filter((e) => e.id.startsWith('fx:f-old')).length <= 3);
});

test('חודש ישן נטען לפי דרישה', async () => {
  const m = addMonth(monthOf(today()), -5);
  await A.put('exp', 'e-old', { title: 'ישן', amount: 100, cat: 'fun', date: `${m}-10`, by: a.me });
  assert.equal((await A.state()).items.some((i) => i.id === 'e-old'), false);
  assert.equal((await A.req('GET', `/api/month?m=${m}`)).items[0].id, 'e-old');
});

test('מנוי שפג נמחק, וניתוק סוגר את הגישה', async () => {
  pushStatus = 410;
  assert.equal((await B.req('POST', '/api/push/test', {})).sent, 0);
  assert.equal((await B.state()).subs, 0);
  const old = B.cookie;
  await B.req('POST', '/api/logout', {});
  B.cookie = old;
  assert.equal((await B.state()).status, 401);
});

test('ניחוש קודים נחסם', async () => {
  let last;
  for (let i = 0; i < 45; i++) last = await new Phone().req('POST', '/api/join', { code: '11111111', name: 'x' });
  assert.equal(last.status, 429);
});
