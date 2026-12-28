// בונה את public/data/prices.json מקובצי שקיפות המחירים שהרשתות בישראל מפרסמות לפי חוק.
// רץ אוטומטית ב-GitHub Actions. הרצה ידנית: node scripts/prices.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, inflateRawSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';

const OUT = new URL('../public/data/prices.json', import.meta.url);

// סניף אחד לכל רשת: האונליין של שופרסל, וסניף גדול בשאר.
export const CHAINS = [
  { id: 'shufersal', name: 'שופרסל', store: 413 },
  { id: 'ramilevi', name: 'רמי לוי', store: 1, user: 'RamiLevi' },
  { id: 'yohananof', name: 'יוחננוף', store: 17, user: 'yohananof' },
  { id: 'osherad', name: 'אושר עד', store: 26, user: 'osherad' },
];

const get = async (url, opts = {}) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(90_000), ...opts, headers: { 'User-Agent': 'Mozilla/5.0', ...opts.headers } });
  if (!res.ok) throw new Error(`${res.status} ${new URL(url).host}`);
  return res;
};
const bytes = async (res) => Buffer.from(await res.arrayBuffer());

/* ---------- הורדה ---------- */

async function shufersal({ store }) {
  const page = (await (await get(`https://prices.shufersal.co.il/FileObject/UpdateCategory?catID=2&storeId=${store}`)).text()).replace(/&amp;/g, '&');
  const links = [...page.matchAll(/href="(https?:\/\/[^"]+\.gz[^"]*)"/g)].map((m) => m[1]);
  const newest = links.sort((a, b) => a.split('?')[0].localeCompare(b.split('?')[0])).at(-1);
  if (!newest) throw new Error('לא נמצא קובץ מחירים');
  return bytes(await get(newest));
}

// הפורטל המשותף: כניסה עם שם המשתמש הציבורי של הרשת, בלי סיסמה.
async function portal({ user, store }) {
  const base = 'https://url.publishedprices.co.il';
  const jar = new Map();
  const open = async (path, form) => {
    let url = base + path; let body = form && new URLSearchParams(form);
    for (let hop = 0; hop < 6; hop++) {
      const res = await fetch(url, { method: body ? 'POST' : 'GET', body, redirect: 'manual', signal: AbortSignal.timeout(90_000), headers: { 'User-Agent': 'Mozilla/5.0', Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } });
      for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); }
      if (res.status >= 300 && res.status < 400) {
        const next = new URL(res.headers.get('location'), url);
        if (next.origin !== base) throw new Error('הפניה לאתר אחר');
        url = next.href; body = undefined; continue;
      }
      if (!res.ok) throw new Error(`${res.status} ${path}`);
      return res;
    }
    throw new Error('יותר מדי הפניות');
  };
  const token = (html) => html.match(/csrftoken" content="([^"]*)/)?.[1];
  const first = token(await (await open('/login')).text());
  const csrf = token(await (await open('/login/user', { username: user, password: '', csrftoken: first })).text());
  const list = await (await open('/file/json/dir', { csrftoken: csrf, sEcho: 1, iDisplayStart: 0, iDisplayLength: 100000, cd: '/', sSearch: 'PriceFull' })).json();
  const mine = list.aaData.map((f) => f.fname).filter((n) => /^PriceFull\d/.test(n) && Number(n.split('-')[2]) === store);
  const newest = mine.sort((a, b) => a.split('-').slice(3).join('-').localeCompare(b.split('-').slice(3).join('-'))).at(-1);
  if (!newest) throw new Error(`אין קובץ לסניף ${store}`);
  return bytes(await open(`/file/d/${newest}`));
}

/* ---------- פענוח ---------- */

export function decode(buf) {
  if (buf[0] === 0x1f && buf[1] === 0x8b) buf = gunzipSync(buf);
  else if (buf[0] === 0x50 && buf[1] === 0x4b) {
    const start = 30 + buf.readUInt16LE(26) + buf.readUInt16LE(28);
    buf = buf.readUInt16LE(8) === 0 ? buf.subarray(start) : inflateRawSync(buf.subarray(start));
  }
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.toString('utf16le').slice(1);
  if (buf[0] === 0xfe && buf[1] === 0xff) return Buffer.from(buf).swap16().toString('utf16le').slice(1);
  return buf.toString('utf8');
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (m, d, h, n) => (d ? String.fromCodePoint(d) : h ? String.fromCodePoint(parseInt(h, 16)) : ENT[n] ?? m)).replace(/\s+/g, ' ').trim();

export function parse(xml) {
  const out = [];
  for (const [, body] of xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
    const f = {};
    for (const [, k, v] of body.matchAll(/<(\w+)>([^<]*(?:<!\[CDATA\[[\s\S]*?\]\]>)?[^<]*)<\/\1>/g)) f[k.toLowerCase()] = plain(v);
    const price = Math.round(Number(f.itemprice) * 100);
    const name = f.itemname || f.itemnm || '';
    if (!f.itemcode || !name || !(price > 0) || price > 200000) continue;
    out.push({ code: f.itemcode.replace(/^0+/, ''), name, price, kg: f.bisweighted === '1' });
  }
  return out;
}

/* ---------- איחוד הרשתות ---------- */

// קוד קצר, או 7290000000xxx, הוא מספר פנימי של הרשת. אותו מספר ברשת אחרת הוא מוצר אחר.
const internal = (code) => code.length < 8 || /^7290000000\d{3}$/.test(code);
const key = (i) => (internal(i.code) ? `n:${i.kg ? 1 : 0}:${i.name.replace(/[^\u05d0-\u05ea\da-z]+/gi, ' ').trim()}` : i.code);

export function merge(perChain) {
  const map = new Map();
  perChain.forEach((items, c) => {
    for (const i of items || []) {
      const k = key(i);
      const row = map.get(k) || { name: i.name, kg: i.kg, prices: perChain.map(() => 0) };
      if (row.kg !== i.kg) continue;
      row.prices[c] ||= i.price;
      if (i.name.length > row.name.length && i.name.length <= 40) row.name = i.name;
      map.set(k, row);
    }
  });
  const rows = [];
  for (const [k, r] of map) {
    const n = r.prices.filter(Boolean).length;
    // מוצר ארוז נכנס רק אם הוא נמכר ביותר מרשת אחת. פירות, ירקות ובשר במשקל נכנסים תמיד.
    if (n < 2 && !r.kg) continue;
    rows.push([r.name.slice(0, 60), r.kg ? 1 : 0, ...r.prices, k]);
  }
  return rows.sort((a, b) => (a.at(-1) < b.at(-1) ? -1 : 1));
}

async function main() {
  let old = null;
  try { old = JSON.parse(readFileSync(OUT, 'utf8')); } catch { /* הרצה ראשונה */ }
  const day = new Date().toISOString().slice(0, 10);
  const fresh = await Promise.all(CHAINS.map(async (c) => {
    for (let i = 0; i < 2; i++) {
      try {
        const items = parse(decode(await (c.user ? portal(c) : shufersal(c))));
        if (items.length < 1500) throw new Error(`רק ${items.length} מוצרים`);
        console.log(`${c.name}: ${items.length} מוצרים`);
        return items;
      } catch (e) { console.log(`${c.name}: ${e.message}${e.cause ? ` (${e.cause.code || e.cause.message})` : ''}`); }
    }
    return null;
  }));
  if (fresh.filter(Boolean).length < 2) throw new Error('פחות משתי רשתות ענו. הקובץ הקיים נשאר.');
  const chains = CHAINS.map((c, i) => ({ id: c.id, name: c.name, date: day, ok: !!fresh[i] }));
  // רשת שלא ענתה שומרת את המחירים האחרונים שלה, עד 45 יום.
  fresh.forEach((items, i) => {
    if (items) return;
    const j = old?.chains.findIndex((c) => c.id === CHAINS[i].id) ?? -1;
    if (j < 0 || !old.chains[j].date || Date.parse(day) - Date.parse(old.chains[j].date) > 45 * 864e5) { chains[i].date = ''; return; }
    chains[i].date = old.chains[j].date;
    fresh[i] = old.items.filter((r) => r[2 + j]).map((r) => ({ code: r.at(-1).startsWith('n:') ? '1' : r.at(-1), name: r[0], price: r[2 + j], kg: r[1] === 1 }));
  });
  const items = merge(fresh);
  if (old?.items.length && items.length < old.items.length * 0.6) throw new Error(`הרשימה הצטמצמה מ־${old.items.length} ל־${items.length}. הקובץ הקיים נשאר.`);
  writeFileSync(OUT, `{"date":"${day}","chains":${JSON.stringify(chains.map(({ ok, ...c }) => c))},"items":[\n${items.map((r) => JSON.stringify(r)).join(',\n')}\n]}\n`);
  console.log(`נשמרו ${items.length} מוצרים`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main().catch((e) => { console.error(e.message); process.exit(1); });
