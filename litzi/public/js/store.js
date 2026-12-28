// מצב האפליקציה. כל שינוי מוצג מיד, נכנס לתור, ונשלח לשרת כשיש רשת.
// המסך הוא תמיד: מה שהשרת אמר + מה שעוד בתור. לכן הרשימה עובדת גם בלי קליטה בסופר.

import { nextCharge, chargeId, chargeData, today, monthOf } from './shared.js';

const K = { state: 'litzi:state', queue: 'litzi:queue', demo: 'litzi:demo' };
const disk = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* אין אחסון */ } },
};

export const store = {
  phase: 'boot', // boot | welcome | ready
  demo: false,
  offline: false,
  server: null,
  queue: [],
  months: {}, // חודשים ישנים שנטענו לפי דרישה
  items: new Map(),
};

let listener = () => {};
export const onChange = (f) => { listener = f; };
export const emit = () => listener();

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);

/* ---------- תצוגה ---------- */

function applyOp(map, op) {
  if (op.op === 'del') map.delete(op.id);
  else if (op.op === 'put') map.set(op.id, { id: op.id, kind: op.kind, data: op.data, at: map.get(op.id)?.at ?? op.at });
  else if (map.has(op.id)) { const cur = map.get(op.id); map.set(op.id, { ...cur, data: { ...cur.data, ...op.data } }); }
}

function rebuild() {
  const map = new Map();
  for (const list of Object.values(store.months)) for (const i of list) map.set(i.id, i);
  for (const i of store.server?.items || []) map.set(i.id, i);
  for (const op of store.queue) applyOp(map, op);
  store.items = map;
}

export const list = (kind) => [...store.items.values()].filter((i) => i.kind === kind);
export const get = (id) => store.items.get(id);
export const members = () => store.server?.members || [];
export const me = () => members().find((m) => m.id === store.server.me);
export const partner = () => members().find((m) => m.id !== store.server.me);
export const nameOf = (id) => members().find((m) => m.id === id)?.name || '';
export const expensesOf = (month) => list('exp').filter((e) => monthOf(e.data.date) === month);

/* ---------- רשת ---------- */

export class ApiError extends Error { constructor(status, code) { super(code); this.status = status; this.code = code; } }

export async function call(method, path, body) {
  let res;
  try {
    res = await fetch(`api${path}`, {
      method, credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout ? AbortSignal.timeout(12000) : undefined,
    });
  } catch { throw new ApiError(0, 'offline'); }
  const isJson = (res.headers.get('Content-Type') || '').includes('json');
  if (!isJson) throw new ApiError(res.status >= 500 ? res.status : 404, 'noserver');
  const data = await res.json();
  if (!res.ok) throw new ApiError(res.status, data.error || 'server');
  return data;
}

export function setServer(s) {
  // תשובה ישנה שהגיעה באיחור לא דורסת מצב חדש יותר.
  if (store.server && s.home.id === store.server.home.id && s.rev < store.server.rev) return;
  store.server = s;
  store.phase = 'ready';
  if (!store.demo) disk.set(K.state, s);
  rebuild();
  emit();
}

let busy = false;
let again = false;
export async function sync() {
  if (store.demo || store.phase !== 'ready') return;
  if (busy) { again = true; return; }
  busy = true;
  try {
    if (store.queue.length) {
      const batch = store.queue.slice(0, 20);
      const res = await call('POST', '/ops', { ops: batch.map(({ at, ...op }) => op) });
      store.queue = store.queue.slice(batch.length);
      disk.set(K.queue, store.queue);
      const old = new Set(batch.filter((o) => o.kind === 'exp').map((o) => o.id));
      for (const [m, items] of Object.entries(store.months)) if (items.some((i) => old.has(i.id))) loadMonth(m, true);
      if (res.rejected?.length) toast('שינוי אחד לא נשמר. כדאי לבדוק ולנסות שוב.');
      again ||= store.queue.length > 0;
      store.offline = false;
      setServer(res);
    } else {
      const res = await call('GET', `/state?rev=${store.server?.rev || 0}`);
      const was = store.offline;
      store.offline = false;
      if (!res.same) setServer(res); else if (was) emit();
    }
  } catch (e) {
    if (e.status === 401) return signedOut();
    if (!store.offline) { store.offline = true; emit(); }
    again = false;
  } finally { busy = false; }
  if (again) { again = false; sync(); }
}

export function commit(...ops) {
  const at = Date.now();
  for (const op of ops) store.queue.push({ ...op, at });
  if (store.demo) return demoCommit();
  disk.set(K.queue, store.queue);
  rebuild();
  emit();
  sync();
}
export const put = (kind, id, data) => ({ op: 'put', kind, id, data });
// החזרה של משהו שנמחק. בלי התראה לצד השני.
export const undo = (item) => ({ ...put(item.kind, item.id, item.data), quiet: true });
export const patch = (kind, id, data) => ({ op: 'patch', kind, id, data });
export const del = (item) => ({ op: 'del', kind: item.kind, id: item.id });

export async function loadMonth(m, force) {
  if (store.demo || m >= store.server.from || (store.months[m] && !force)) return;
  try {
    const { items } = await call('GET', `/month?m=${m}`);
    store.months[m] = items;
    rebuild();
    emit();
  } catch { toast('אין חיבור כרגע, אז החודש הזה לא נטען.'); }
}

function signedOut() {
  disk.set(K.state, null); disk.set(K.queue, null);
  Object.assign(store, { server: null, queue: [], months: {}, items: new Map(), phase: 'welcome', offline: false });
  emit();
}

export async function logout() {
  if (store.demo) { disk.set(K.demo, null); store.demo = false; return signedOut(); }
  await call('POST', '/logout', {});
  signedOut();
}

export async function boot() {
  if (window.LITZI_DEMO) return startDemo();
  store.queue = disk.get(K.queue) || [];
  const cached = disk.get(K.state);
  if (cached) { store.server = cached; store.phase = 'ready'; rebuild(); emit(); sync(); return; }
  try { setServer(await call('GET', '/state')); } catch (e) {
    if (e.code === 'noserver') return startDemo();
    store.phase = 'welcome';
    emit();
  }
}

setInterval(() => { if (document.visibilityState === 'visible') sync(); }, 5000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); });
addEventListener('online', () => sync());

/* ---------- הודעות קצרות ---------- */

let timer;
export function toast(text, action) {
  store.toast = { text, action, key: Date.now() };
  clearTimeout(timer);
  timer = setTimeout(() => { store.toast = null; emit(); }, action ? 6000 : 3500);
  emit();
}
export const clearToast = () => { clearTimeout(timer); store.toast = null; emit(); };

/* ---------- הדגמה בלי שרת ---------- */

export async function startDemo() {
  const { demoState } = await import('./demo.js');
  store.demo = true;
  store.queue = [];
  store.server = demoState();
  store.phase = 'ready';
  demoCommit();
}

function demoCommit() {
  rebuild();
  store.queue = [];
  // בלי שרת, ההורדות הקבועות נרשמות כאן.
  for (const f of list('fix')) {
    const data = { ...f.data };
    for (let d = nextCharge(data); d && d <= today(); d = nextCharge(data)) {
      store.items.set(chargeId(f.id, d), { id: chargeId(f.id, d), kind: 'exp', data: chargeData(data, d), at: Date.now() });
      data.last = d;
    }
    store.items.set(f.id, { ...f, data });
  }
  store.server = { ...store.server, items: [...store.items.values()] };
  emit();
}

export function demoPay(merchant, amount, cat) {
  store.server.payLast = Date.now();
  commit(put('pay', uid(), { merchant, title: merchant, amount, cat, date: today() }));
}
export function demoUpdate(fields) { store.server = { ...store.server, ...fields }; emit(); }
