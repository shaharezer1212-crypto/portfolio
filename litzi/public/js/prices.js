// מחיר צפוי למוצר, לפי מחירי המדף שהרשתות בישראל מפרסמות. הכול מחושב בטלפון, גם בלי רשת.

import { STAPLES } from './staples.js';

const PUNCT = /["'׳״`.,\-–/\\()*+%&:!]/g;
const FINAL = { ך: 'כ', ם: 'מ', ן: 'נ', ף: 'פ', ץ: 'צ' };

// עגבניות, עגבנייה ועגבניה נפגשות באותו שורש.
export function stem(word) {
  let w = word;
  if (w.length > 3) w = w.replace(/(יות|ייה|יה|ות|ים|ה)$/, (s, _, i) => (i >= 2 ? '' : s));
  return w.replace(/[ךםןףץ]/g, (c) => FINAL[c]);
}
const words = (s) => s.toLowerCase().replace(/(\d)\s*(ל|ליטר|גרם|גר|ג|קג|מל)(?=\s|$|[^\u05d0-\u05ea])/g, '$1 $2').replace(PUNCT, ' ').split(/\s+/).filter(Boolean).map(stem);

let book = null; // { date, chains, rows }
export const bookInfo = () => book && { date: book.date, chains: book.chains.filter((c) => c.date) };

export function setBook(data) {
  cache.clear();
  book = data && data.items?.length ? {
    date: data.date, chains: data.chains,
    rows: data.items.map((r) => {
      const prices = r.slice(2, 2 + data.chains.length);
      return { name: r[0].replace(/\*[^*]*\*/g, '').trim() || r[0], kg: r[1] === 1, prices, id: r[r.length - 1], n: prices.filter(Boolean).length, w: words(r[0]) };
    }),
  } : null;
  if (book) book.byId = new Map(book.rows.map((r) => [r.id, r]));
}

export async function loadBook() {
  try {
    const res = window.LITZI_PRICES ? null : await fetch('data/prices.json');
    setBook(res ? (res.ok ? await res.json() : null) : window.LITZI_PRICES);
  } catch { /* בלי מחירון האפליקציה ממשיכה לעבוד רגיל */ }
}

const median = (l) => { const s = [...l].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
const priceOf = (r) => median(r.prices.filter(Boolean));

const staples = new Map(STAPLES.flatMap(([names, yes, no, opt]) => names.split(', ').map((n) => [words(n).join(' '), { yes, no, ...opt }])));
const staple = (name) => staples.get(words(name).join(' '));
const pickStaple = (c) => book.rows.filter((r) => c.yes.test(r.name) && !c.no?.test(r.name) && (c.kg === undefined || r.kg === !!c.kg));

// מילים שהופכות מוצר למשהו אחר. "חלב" הוא לא "שוקולד חלב".
const TWIST = new Set(['בטעמ', 'טעמ', 'רוטב', 'שוקולד', 'חטיפ', 'תינוק', 'לתינוק', 'ממרח', 'אבק', 'ניחוח', 'בניחוח', 'מארז', 'תבלינ', 'קפוא', 'משקה', 'משק', 'מעדנ', 'מיצ', 'סלט', 'מרק']);

function search(name) {
  const q = words(name);
  if (!book || !q.length) return [];
  const asked = new Set(q);
  const hits = [];
  for (const r of book.rows) {
    let score = r.n * 0.7;
    let ok = true;
    for (const t of q) {
      const i = r.w.findIndex((w) => (t.length < 3 || /^\d+$/.test(t) ? w === t : w.startsWith(t) && w.length - t.length <= Math.min(2, t.length - 2)));
      if (i < 0) { ok = false; break; }
      score += (i === 0 ? 3 : i === 1 ? 1 : 0) + (r.w[i] === t ? 1.2 : 0);
    }
    if (!ok) continue;
    for (const w of r.w) if (TWIST.has(w) && !asked.has(w)) score -= 2.5;
    score -= Math.max(0, r.w.length - q.length) * 0.12;
    hits.push([score, r]);
  }
  return hits.sort((a, b) => b[0] - a[0]);
}

const cache = new Map();
const norm = (s) => s.toLowerCase().replace(/[`´’']/g, '׳').replace(/\s+/g, ' ').trim();

// המוצרים הכי מתאימים, לבחירה ידנית.
export function matches(name, n = 8) {
  if (!book) return [];
  const c = staple(name);
  const rows = [...(c ? pickStaple(c).sort((a, b) => b.n - a.n).slice(0, 5) : []), ...search(name).map(([, r]) => r)];
  return [...new Set(rows)].slice(0, n).map((r) => ({ id: r.id, name: r.name, kg: r.kg, price: priceOf(r) }));
}

function unitPrice(name, sku) {
  const k = `${sku || ''}|${norm(name)}`;
  if (cache.has(k)) return cache.get(k);
  let out = null;
  const c = staple(name);
  const from = (r) => ({ price: priceOf(r), kg: r.kg, label: r.name, prices: r.prices, opt: c && (c.kg === undefined || !!c.kg === r.kg) ? c : {} });
  if (sku && book.byId.has(sku)) out = from(book.byId.get(sku));
  else {
    let rows = c ? pickStaple(c) : [];
    if (!rows.length) {
      const hits = search(name);
      rows = hits.filter(([s, r]) => s >= hits[0][0] - 1.2 && r.kg === hits[0][1].kg).slice(0, 7).map(([, r]) => r);
    }
    if (rows.length) {
      // חציון לפי רשתות: מוצר שנמכר בארבע רשתות שוקל יותר ממוצר של רשת אחת.
      const price = median(rows.flatMap((r) => r.prices.filter(Boolean)));
      // מציגים מוצר אמיתי, הכי קרוב לחציון. בהפרש של אגורות עדיף מוצר שיש ביותר רשתות.
      const far = (r) => Math.abs(priceOf(r) - price) - r.n * 15;
      out = from(rows.reduce((a, b) => (far(b) < far(a) ? b : a)));
    }
  }
  cache.set(k, out);
  return out;
}

const NUM = { חצי: 0.5, רבע: 0.25 };

// כמות בטקסט ("2", "חצי קילו", "300 גרם") אל כפולה של מחיר היחידה.
function factor(qty, { kg, opt }) {
  const m = String(qty || '').match(/^(\d+(?:[.,]\d+)?|חצי|רבע)\s*(\D*)$/);
  if (!m) return kg ? (opt.each >= 0.5 ? opt.each : opt.def || 1) : 1;
  let n = NUM[m[1]] ?? Number(m[1].replace(',', '.'));
  const u = m[2].trim();
  const small = u === 'גרם' || u === 'מ״ל';
  if (small || /^(קילו|קג|ק״ג|ליטר)$/.test(u)) {
    if (small) n /= 1000;
    return kg ? n : Math.max(1, Math.round(n / (opt.size || Math.max(n, 1))));
  }
  if (kg) return n * (opt.each || 0.2);
  // "12 ביצים" הן תבנית אחת, לא 12 תבניות.
  return opt.pack && n >= opt.pack / 2 ? Math.max(1, Math.round(n / opt.pack)) : n;
}

export const NO_PRICE = '-';

// { total, price, kg, label, chains } או null כשאין התאמה.
export function estimate({ name, qty, sku }) {
  if (!book || !name || sku === NO_PRICE) return null;
  const u = unitPrice(name, sku);
  if (!u) return null;
  return {
    total: Math.round(u.price * factor(qty, u)), perKg: u.kg && !qty && factor(qty, u) === 1, price: u.price, kg: u.kg, label: u.label,
    chains: book.chains.map((c, i) => ({ name: c.name, price: u.prices[i] })).filter((c) => c.price).sort((a, b) => a.price - b.price),
  };
}

export function estimateList(items) {
  let total = 0; let known = 0;
  for (const i of items) { const e = estimate(i); if (e) { total += e.total; known++; } }
  return { total, known, missing: items.length - known };
}
