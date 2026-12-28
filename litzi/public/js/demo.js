// נתוני הדגמה. נטענים רק כשאין שרת, או כשבוחרים "להציץ בהדגמה".
import { today, addDays, addMonth, addMonths, monthOf } from './shared.js';

export function demoState() {
  const t = today();
  const m = monthOf(t);
  const prev = addMonth(m, -1);
  const day = Number(t.slice(8));
  const A = 'demo-a'; const B = 'demo-b';
  let n = 0;
  const items = [];
  const add = (kind, data, id) => items.push({ id: id || `d${++n}`, kind, data, at: Date.now() - 1e7 + n * 1e4 });
  const on = (d) => `${m}-${String(Math.min(d, day)).padStart(2, '0')}`;

  for (const [name, qty, aisle, by, done] of [
    ['עגבניות שרי', '2', 'produce', A], ['אבוקדו', '3', 'produce', B], ['לימונים', '', 'produce', A],
    ['חלב', '2', 'dairy', A], ['קוטג׳', '', 'dairy', B], ['לחם מחמצת', '', 'bakery', B],
    ['פסטה', '', 'pantry', A], ['נייר טואלט', '', 'clean', B],
    ['ביצים', '', 'dairy', A, true], ['בננות', '', 'produce', B, true],
  ]) add('shop', { name, qty, aisle, done: !!done, by, at: done ? Date.now() - 6e4 : 0 });

  for (const [name, aisle, c] of [['יוגורט', 'dairy', 9], ['קפה', 'pantry', 8], ['מלפפונים', 'produce', 8], ['טחינה', 'pantry', 6], ['סבון כלים', 'clean', 4], ['חלב', 'dairy', 14]]) add('hist', { name, aisle, n: c, at: 0 }, `h:${name}`);

  for (const [title, shekels, cat, d, by, src] of [
    ['שופרסל דיל', 412.3, 'super', 3, A, 'pay'], ['ארומה', 64, 'eat', 5, B, 'pay'], ['פז', 230, 'car', 8, B, 'pay'],
    ['ירקות בשוק', 118, 'super', 11, B, 'manual'], ['סופר־פארם', 96.8, 'health', 14, A, 'pay'],
    ['מסעדה עם ההורים', 385, 'eat', 17, A, 'manual'], ['איקאה', 540, 'stuff', 20, B, 'pay'], ['יוחננוף', 367.9, 'super', 24, A, 'pay'],
  ]) if (d <= day) add('exp', { title, amount: Math.round(shekels * 100), cat, date: on(d), by, src, merchant: src === 'pay' ? title : '' });
  if (day < 3) add('exp', { title: 'שופרסל דיל', amount: 41230, cat: 'super', date: t, by: A, src: 'pay', merchant: 'שופרסל דיל' });
  for (const [title, shekels, cat, d, by] of [['רמי לוי', 498, 'super', '06', A], ['סינמה סיטי', 92, 'fun', '12', B], ['שופרסל דיל', 331.5, 'super', '19', B]]) add('exp', { title, amount: shekels * 100, cat, date: `${prev}-${d}`, by, src: 'manual', merchant: '' });

  const fix = (title, shekels, cat, by, d, every, first = prev) => add('fix', { title, amount: shekels * 100, cat, by, start: `${first}-${d}`, every, until: '', last: '', paused: false });
  fix('שכר דירה', 5200, 'home', A, '01', 1);
  fix('אינטרנט וטלוויזיה', 149, 'bills', B, '10', 1);
  fix('ועד בית', 180, 'home', B, '05', 1);
  const soon = addDays(t, 3);
  fix('ארנונה', 612, 'bills', A, soon.slice(8), 2, monthOf(soon));
  const next = addDays(t, 9);
  add('fix', { title: 'חשמל', amount: 32000, cat: 'bills', by: B, start: addMonths(next, 0), every: 2, until: '', last: '', paused: false });

  const task = (title, who, date, time, repeat = 'none') => add('task', { title, who, date, time, remind: date ? 'at' : 'none', repeat, done: false, at: 0, by: A });
  task('להוציא מיחזור', B, t, '19:30', 'week');
  task('להתקשר לטכנאי המזגן', A, t, '');
  task('לחדש חוזה שכירות', 'both', addDays(t, 2), '10:00');
  task('להחליף מצעים', 'both', addDays(t, 4), '', '2week');
  task('לתלות את המדף בסלון', B, '', '');

  add('pay', { merchant: 'שופרסל דיל', title: 'שופרסל דיל', amount: 21430, cat: 'super', date: t });

  return {
    rev: 1, from: prev, home: { id: 'demo', name: 'הבית שלנו', budget: 1000000, settle: true },
    me: A, members: [{ id: A, name: 'יובל' }, { id: B, name: 'עומר' }],
    items, payToken: 'demo', payLast: Date.now() - 6e5, subs: 1, vapid: '',
  };
}
