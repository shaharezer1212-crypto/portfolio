// לוגיקה שרצה גם בשרת וגם בטלפון: תאריכים, מופעים חוזרים, סכומים ואימות נתונים.

export const TZ = 'Asia/Jerusalem';
export const KINDS = ['shop', 'hist', 'exp', 'fix', 'task', 'rule', 'pay'];

/* ---------- תאריכים ---------- */

const pad = (n) => String(n).padStart(2, '0');
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const partsFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
  hour: 'numeric', minute: 'numeric', second: 'numeric',
});

export const today = (now = Date.now()) => dayFmt.format(now);
export const isDate = (s) => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  return m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m);
};
export const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const monthOf = (date) => date.slice(0, 7);

export function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

// day שומר על היום המקורי: 31 בינואר, אחר כך 28 בפברואר, ואז שוב 31 במרץ.
export function addMonths(date, n, day = Number(date.slice(8))) {
  const [y, m] = date.split('-').map(Number);
  const i = y * 12 + (m - 1) + n;
  const ny = Math.floor(i / 12);
  const nm = (i % 12) + 1;
  return `${ny}-${pad(nm)}-${pad(Math.min(day, daysIn(ny, nm)))}`;
}

export const addMonth = (month, n) => addMonths(`${month}-01`, n).slice(0, 7);
export const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();

function offsetAt(ms) {
  const p = {};
  for (const { type, value } of partsFmt.formatToParts(ms)) p[type] = Number(value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

// שעה מקומית בישראל אל epoch, כולל מעבר בין שעון קיץ לחורף.
export function toEpoch(date, time) {
  const wall = Date.parse(`${date}T${time}:00Z`);
  const first = wall - offsetAt(wall);
  return wall - offsetAt(first);
}

/* ---------- משימות ---------- */

export const DEFAULT_TIME = '09:00';

export function remindAt(t) {
  if (t.done || !t.date || !t.remind || t.remind === 'none') return null;
  const time = t.time || DEFAULT_TIME;
  if (t.remind === 'hour') return toEpoch(t.date, time) - 3600e3;
  if (t.remind === 'eve') return toEpoch(addDays(t.date, -1), '20:00');
  return toEpoch(t.date, time);
}

// המופע הבא של משימה חוזרת, תמיד אחרי היום. כך משימה שפוספסה לא חוזרת כבר באיחור.
export function nextDate(date, repeat, from = today()) {
  const day = Number(date.slice(8));
  let next = date;
  for (let i = 1; next <= from || i === 1; i++) {
    if (repeat === 'day') next = addDays(date, i);
    else if (repeat === 'week') next = addDays(date, 7 * i);
    else if (repeat === '2week') next = addDays(date, 14 * i);
    else if (repeat === 'month') next = addMonths(date, i, day);
    else return null;
    if (i > 4000) return null;
  }
  return next;
}

/* ---------- הורדות קבועות ---------- */

// המופע הראשון שעוד לא נרשם. null אם נגמר או מושהה.
export function nextCharge(f, after = f.last || '') {
  if (f.paused || !isDate(f.start)) return null;
  for (let k = 0; k < 1200; k++) {
    const d = addMonths(f.start, k * (f.every || 1));
    if (f.until && d > f.until) return null;
    if (d > after) return d;
  }
  return null;
}

export const chargeId = (fixId, date) => `fx:${fixId}:${date}`;
export const chargeEpoch = (date) => toEpoch(date, '06:00');
export const chargeData = (f, date) => ({ title: f.title, amount: f.amount, cat: f.cat, by: f.by, date, src: 'fix' });

/* ---------- סכומים (תמיד באגורות) ---------- */

// מקבל "₪45.90", "45,90 ‏₪", "ILS 1,234.50", 45.9. מחזיר null אם אין סכום.
export function parseAmount(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? Math.round(raw * 100) : null;
  let s = String(raw ?? '').replace(/[^\d.,]/g, '').replace(/^[.,]+|[.,]+$/g, '');
  if (!s) return null;
  const last = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  if (last >= 0) {
    const frac = s.slice(last + 1);
    const sep = s[last];
    // שלוש ספרות אחרי מפריד יחיד הן אלפים: 1,234
    const decimal = frac.length <= 2 || (sep === '.' && s.indexOf('.') === last && frac.length !== 3);
    s = decimal ? `${s.slice(0, last).replace(/[.,]/g, '')}.${frac}` : s.replace(/[.,]/g, '');
  }
  const n = Math.round(Number(s) * 100);
  return Number.isFinite(n) && n > 0 && n < 1e10 ? n : null;
}

export function money(agorot) {
  const v = Math.abs(agorot) / 100;
  const s = v.toLocaleString('en-US', { minimumFractionDigits: agorot % 100 ? 2 : 0, maximumFractionDigits: 2 });
  return `${agorot < 0 ? '-' : ''}₪${s}`;
}

/* ---------- אימות ---------- */

const str = (max, req) => (v) => {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') throw new Error('type');
  v = v.trim().slice(0, max);
  if (req && !v) throw new Error('empty');
  return v;
};
const oneOf = (...list) => (v) => {
  if (v === undefined || v === null) return list[0];
  if (!list.includes(v)) throw new Error('enum');
  return v;
};
const bool = (v) => v === true;
const num = (min, max) => (v) => {
  if (v === undefined || v === null) return min;
  if (!Number.isInteger(v) || v < min || v > max) throw new Error('number');
  return v;
};
const amount = (v) => {
  if (!Number.isInteger(v) || v <= 0 || v >= 1e10) throw new Error('amount');
  return v;
};
const date = (req) => (v) => {
  if (!v && !req) return '';
  if (!isDate(v)) throw new Error('date');
  return v;
};
const time = (v) => {
  if (!v) return '';
  if (!isTime(v)) throw new Error('time');
  return v;
};
const member = (ctx) => (v) => {
  if (!ctx.members.includes(v)) throw new Error('member');
  return v;
};

const SCHEMA = {
  shop: () => ({ name: str(80, true), qty: str(20), aisle: str(20), sku: str(90), done: bool, by: str(40), at: num(0, 1e14) }),
  hist: () => ({ name: str(80, true), aisle: str(20), sku: str(90), n: num(0, 1e6), at: num(0, 1e14) }),
  exp: (c) => ({
    title: str(80, true), amount, cat: str(20), date: date(true), by: member(c),
    src: oneOf('manual', 'pay', 'fix'), merchant: str(80),
  }),
  fix: (c) => ({
    title: str(80, true), amount, cat: str(20), by: member(c), start: date(true),
    every: oneOf(1, 2, 3, 6, 12), until: date(false), last: date(false), paused: bool,
  }),
  task: (c) => ({
    title: str(120, true), who: (v) => (v === 'both' || v === undefined ? 'both' : member(c)(v)),
    date: date(false), time, remind: oneOf('none', 'at', 'hour', 'eve'),
    repeat: oneOf('none', 'day', 'week', '2week', 'month'), done: bool, at: num(0, 1e14), by: str(40),
  }),
  // תשלום שמחכה לאישור. הסכום יכול להיות 0, כשהטלפון לא מסר אותו.
  pay: () => ({ merchant: str(80), title: str(80), amount: num(0, 1e10), cat: str(20), date: date(true) }),
  rule: (c) => ({ merchant: str(80, true), title: str(80), cat: str(20), auto: bool, by: member(c) }),
};

// מחזיר עותק נקי שמכיל רק שדות מוכרים, או זורק שגיאה.
export function clean(kind, data, ctx) {
  const make = SCHEMA[kind];
  if (!make || !data || typeof data !== 'object') throw new Error('kind');
  const out = {};
  for (const [k, f] of Object.entries(make(ctx))) out[k] = f(data[k]);
  return out;
}

export const merchantKey = (s) => String(s || '').toLowerCase().replace(/["'״׳.,\-_/\\*]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
export const ruleId = (memberId, merchant) => `r:${memberId}:${merchantKey(merchant)}`.slice(0, 120);
export const validId = (id) => typeof id === 'string' && id.length > 0 && id.length <= 120;

/* ---------- סיכומים ---------- */

// מי צריך להעביר למי כדי שכל אחד ישלם חצי.
// סינון הוצאות: לפי מי משלם, קטגוריה, וטקסט חופשי בשם או בבית העסק. גרש וגרשיים לא משנים.
const plain = (s) => String(s || '').toLowerCase().replace(/['"׳״`]/g, '').replace(/[\s־-]+/g, ' ').trim();
export function filterExp(items, { by = '', cat = '', q = '' } = {}) {
  const words = plain(q).split(' ').filter(Boolean);
  return items.filter(({ data: d }) => (!by || d.by === by) && (!cat || d.cat === cat)
    && words.every((w) => plain(`${d.title} ${d.merchant || ''}`).includes(w)));
}

// החלק של כל אחד מהסך, באחוזים שלמים שמסתכמים ל־100.
export function shares(expenses, members) {
  const paid = members.map((m) => expenses.filter((e) => e.by === m.id).reduce((s, e) => s + e.amount, 0));
  const all = paid.reduce((a, b) => a + b, 0);
  const first = all ? Math.round((paid[0] / all) * 100) : 0;
  return { paid, all, pct: all ? [first, 100 - first] : [0, 0] };
}

export function settle(expenses, members) {
  if (members.length !== 2) return null;
  const paid = members.map((m) => expenses.filter((e) => e.by === m.id).reduce((s, e) => s + e.amount, 0));
  const diff = Math.round((paid[0] - paid[1]) / 2);
  return { paid, amount: Math.abs(diff), from: diff > 0 ? members[1] : members[0], to: diff > 0 ? members[0] : members[1] };
}
