import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { parse, decode, merge } from '../scripts/prices.mjs';
import { setBook, estimate, estimateList, matches, stem } from '../public/js/prices.js';

const item = (code, name, price, kg = 0) => `<Item><ItemCode>${code}</ItemCode><ItemName>${name}</ItemName><ItemPrice>${price}</ItemPrice><bIsWeighted>${kg}</bIsWeighted></Item>`;
const row = (name, kg, prices, id) => [name, kg, ...prices, id];
const book = (...items) => setBook({ date: '2026-12-28', chains: [{ name: 'א', date: 'x' }, { name: 'ב', date: 'x' }], items });

test('קריאת קובץ מחירים: gzip, ‏UTF-16, ישויות ושורות פסולות', () => {
  const xml = `<Root><Items>${item('0007290000042435', 'חלב 3% &amp; טרי', '7.35')}${item('5', 'עגבניה', '8.90', 1)}${item('9', 'בלי מחיר', '0')}</Items></Root>`;
  const u16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(xml, 'utf16le')]);
  assert.deepEqual(parse(decode(gzipSync(u16))), [
    { code: '7290000042435', name: 'חלב 3% & טרי', price: 735, kg: false },
    { code: '5', name: 'עגבניה', price: 890, kg: true },
  ]);
  assert.equal(parse(decode(Buffer.from(xml))).length, 2);
});

test('איחוד רשתות: ברקוד משותף מתאחד, מספר פנימי של רשת לא', () => {
  const a = [{ code: '7290111111111', name: 'חלב', price: 700, kg: false }, { code: '55', name: 'לימון', price: 500, kg: true }, { code: '7290222222222', name: 'רק כאן', price: 1, kg: false }];
  const b = [{ code: '7290111111111', name: 'חלב 3%', price: 740, kg: false }, { code: '55', name: 'בננה', price: 800, kg: true }];
  const rows = merge([a, b]);
  assert.deepEqual(rows.find((r) => r[0] === 'חלב 3%').slice(1, 4), [0, 700, 740]);
  assert.ok(rows.some((r) => r[0] === 'לימון' && r[3] === 0) && rows.some((r) => r[0] === 'בננה' && r[2] === 0));
  assert.ok(!rows.some((r) => r[0] === 'רק כאן'));
});

test('מחיר צפוי: מוצר יומיומי, כמות, משקל ואריזה', () => {
  book(row('חלב טרי 3% 1 ליטר', 0, [700, 740], 'm'), row('שוקולד חלב פרה 100 גרם', 0, [850, 850], 's'), row('עגבניה', 1, [800, 1000], 't'), row('ביצים 12 יח גדול L', 0, [1450, 1450], 'e'));
  assert.equal(estimate({ name: 'חלב', qty: '' }).total, 720);
  assert.equal(estimate({ name: 'חלב', qty: '3 ליטר' }).total, 2160);
  assert.equal(estimate({ name: 'עגבניות', qty: 'חצי קילו' }).total, 450);
  assert.equal(estimate({ name: 'עגבניות', qty: '' }).perKg, true);
  assert.equal(estimate({ name: 'ביצים', qty: '12' }).total, 1450);
  assert.equal(estimate({ name: 'ביצים', qty: '2' }).total, 2900);
});

test('אין התאמה: לא ממציאים מחיר', () => {
  book(row('נורמל 26 יח', 0, [1790, 1790], 'n'));
  for (const name of ['נורה', 'מברג', '']) assert.equal(estimate({ name, qty: '' }), null);
  assert.deepEqual(estimateList([{ name: 'מברג', qty: '' }]), { total: 0, known: 0, missing: 1 });
  setBook(null);
  assert.equal(estimate({ name: 'חלב', qty: '' }), null);
});

test('בחירה ידנית של מוצר גוברת, ואפשר לבחור בלי מחיר', () => {
  book(row('גבינה צהובה 200 גרם', 0, [1900, 1900], 'a'), row('גבינה צהובה 400 גרם', 0, [2650, 2650], 'b'));
  assert.equal(estimate({ name: 'גבינה צהובה', qty: '', sku: 'b' }).total, 2650);
  assert.equal(estimate({ name: 'גבינה צהובה', qty: '', sku: '-' }), null);
  assert.ok(matches('גבינה צהובה').length === 2);
  assert.equal(stem('עגבניות'), stem('עגבניה'));
});
