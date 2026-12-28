import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../public/js/shared.js';
import { guessAisle, parseItem, splitItems, guessCat } from '../public/js/catalog.js';

test('סכומים מאפל פיי בכל פורמט', () => {
  for (const [raw, want] of [['₪45.90', 4590], ['45.90 ₪', 4590], ['\u200f45,90\u00a0₪', 4590], ['ILS 1,234.50', 123450], ['1,234', 123400], ['1.234,50', 123450], [18, 1800], ['12.5', 1250], ['', null], [null, null], ['0', null], ['ללא', null]]) assert.equal(S.parseAmount(raw), want, String(raw));
  assert.equal(S.money(123450), '₪1,234.50');
  assert.equal(S.money(120000), '₪1,200');
});

test('שעון קיץ וחורף בישראל', () => {
  assert.equal(new Date(S.toEpoch('2026-01-15', '09:00')).toISOString(), '2026-01-15T07:00:00.000Z');
  assert.equal(new Date(S.toEpoch('2026-07-15', '09:00')).toISOString(), '2026-07-15T06:00:00.000Z');
  assert.equal(new Date(S.toEpoch('2026-03-27', '09:00')).toISOString(), '2026-03-27T06:00:00.000Z');
  assert.equal(S.today(Date.parse('2026-01-15T22:30:00Z')), '2026-01-16');
});

test('הורדות קבועות: סוף חודש, דו־חודשי, תאריך סיום, השהיה', () => {
  const f = { start: '2026-01-31', every: 1, last: '' };
  assert.equal(S.nextCharge(f), '2026-01-31');
  assert.equal(S.nextCharge({ ...f, last: '2026-01-31' }), '2026-02-28');
  assert.equal(S.nextCharge({ ...f, last: '2026-02-28' }), '2026-03-31');
  assert.equal(S.nextCharge({ start: '2026-11-15', every: 2, last: '2026-11-15' }), '2027-01-15');
  assert.equal(S.nextCharge({ ...f, last: '2026-02-28', until: '2026-03-15' }), null);
  assert.equal(S.nextCharge({ ...f, paused: true }), null);
});

test('משימה חוזרת תמיד קופצת לעתיד', () => {
  assert.equal(S.nextDate('2026-06-01', 'week', '2026-06-01'), '2026-06-08');
  assert.equal(S.nextDate('2026-06-01', 'week', '2026-06-20'), '2026-06-22');
  assert.equal(S.nextDate('2026-06-10', 'week', '2026-06-01'), '2026-06-17');
  assert.equal(S.nextDate('2026-01-31', 'month', '2026-02-01'), '2026-02-28');
  assert.equal(S.nextDate('2026-06-01', 'none', '2026-06-01'), null);
});

test('זמן התזכורת', () => {
  const t = { date: '2026-06-10', time: '18:00', remind: 'hour' };
  assert.equal(S.remindAt(t), S.toEpoch('2026-06-10', '17:00'));
  assert.equal(S.remindAt({ ...t, remind: 'eve' }), S.toEpoch('2026-06-09', '20:00'));
  assert.equal(S.remindAt({ ...t, time: '', remind: 'at' }), S.toEpoch('2026-06-10', '09:00'));
  assert.equal(S.remindAt({ ...t, done: true }), null);
});

test('איזון חצי־חצי', () => {
  const m = [{ id: 'a' }, { id: 'b' }];
  const r = S.settle([{ by: 'a', amount: 10000 }, { by: 'b', amount: 4000 }], m);
  assert.deepEqual([r.amount, r.from.id, r.to.id], [3000, 'b', 'a']);
  assert.equal(S.settle([], [m[0]]), null);
});

test('סינון הוצאות וחלוקה בין שניים', () => {
  const e = (title, by, cat, amount, merchant = '') => ({ data: { title, by, cat, amount, merchant } });
  const all = [e('חשמל', 'a', 'bills', 300, 'חברת החשמל'), e('סופר־פארם', 'b', 'health', 100), e("צ'יפס", 'b', 'eat', 50)];
  const names = (f) => S.filterExp(all, f).map((x) => x.data.title);
  assert.deepEqual(names({}), ['חשמל', 'סופר־פארם', "צ'יפס"]);
  assert.deepEqual(names({ by: 'b' }), ['סופר־פארם', "צ'יפס"]);
  assert.deepEqual(names({ by: 'b', cat: 'eat' }), ["צ'יפס"]);
  assert.deepEqual(names({ q: ' חברת ' }), ['חשמל']);
  assert.deepEqual(names({ q: 'סופר פארם' }), ['סופר־פארם']);
  assert.deepEqual(names({ q: 'צ׳יפס' }), ["צ'יפס"]);
  assert.deepEqual(names({ q: 'חשמל', by: 'b' }), []);
  const m = [{ id: 'a' }, { id: 'b' }];
  assert.deepEqual(S.shares(all.map((x) => x.data), m), { paid: [300, 150], all: 450, pct: [67, 33] });
  assert.deepEqual(S.shares([], m).pct, [0, 0]);
});

test('אימות דוחה נתונים שבורים ומנקה שדות זרים', () => {
  const ctx = { members: ['a'] };
  assert.throws(() => S.clean('exp', { title: 'x', amount: -5, date: '2026-01-01', by: 'a' }, ctx));
  assert.throws(() => S.clean('exp', { title: 'x', amount: 5, date: '2026-02-30', by: 'a' }, ctx));
  assert.throws(() => S.clean('exp', { title: 'x', amount: 5, date: '2026-01-01', by: 'זר' }, ctx));
  assert.throws(() => S.clean('nope', {}, ctx));
  assert.equal('evil' in S.clean('shop', { name: 'חלב', evil: 1 }, ctx), false);
});

test('מחלקות וכמויות', () => {
  for (const [n, k] of [['חלב', 'dairy'], ['עגבניות שרי', 'produce'], ['רסק עגבניות', 'pantry'], ['סבון כלים', 'clean'], ['סבון', 'care'], ['בננות', 'produce'], ['תפוחי אדמה', 'produce'], ['מים', 'drinks'], ['חלה', 'bakery'], ['נייר טואלט', 'clean'], ['משהו מוזר', 'other'], ['פלפל שחור', 'pantry'], ["צ'יפס", 'snacks'], ['פיתה', 'bakery']]) assert.equal(guessAisle(n), k, n);
  assert.deepEqual(parseItem('2 חלב'), { name: 'חלב', qty: '2' });
  assert.deepEqual(parseItem('חלב x3'), { name: 'חלב', qty: '3' });
  assert.deepEqual(parseItem('חצי קילו גבינה'), { name: 'גבינה', qty: 'חצי קילו' });
  assert.deepEqual(parseItem('עגבניות 1.5 קילו'), { name: 'עגבניות', qty: '1.5 קילו' });
  assert.deepEqual(parseItem('קולה זירו'), { name: 'קולה זירו', qty: '' });
  assert.deepEqual(splitItems('חלב, 1,5 קילו קמח\nביצים'), ['חלב', '1,5 קילו קמח', 'ביצים']);
});

test('קטגוריה לפי שם עסק', () => {
  for (const [n, k] of [['שופרסל דיל', 'super'], ['SHUFERSAL', 'super'], ['Super-Pharm', 'health'], ['סופר פארם', 'health'], ['פז אפליקציה', 'car'], ['פזגז', 'bills'], ['WOLT', 'eat'], ['IKEA', 'stuff'], ['ארנונה', 'bills'], ['שכירות', 'home'], ['???', 'other']]) assert.equal(guessCat(n), k, n);
});
