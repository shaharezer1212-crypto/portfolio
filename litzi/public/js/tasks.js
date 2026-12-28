import { html, useState } from '../vendor/preact.js';
import { list, commit, put, patch, del, me, partner, toast, uid } from './store.js';
import { open, close, Sheet, Field, Group, Select, Segment, Chips, Check, Empty, Icon, Who, dayName, art } from './ui.js';
import { today, addDays, nextDate, weekday, toEpoch, DEFAULT_TIME } from './shared.js';
import { pushState } from './push.js';

const REPEAT = [['none', 'לא חוזרת'], ['day', 'כל יום'], ['week', 'כל שבוע'], ['2week', 'כל שבועיים'], ['month', 'כל חודש']];
const REMIND = [['at', 'בזמן'], ['hour', 'שעה לפני'], ['eve', 'ערב לפני'], ['none', 'בלי']];

// לפי תאריך ושעה. משימה בלי שעה באה אחרי אלה שיש להן.
export const dueKey = (i) => `${i.data.date} ${i.data.time || '99'}`;
export const isLate = (t) => !!t.date && (t.date < today() || (t.date === today() && !!t.time && toEpoch(t.date, t.time) < Date.now()));
export const whenLabel = (t) => (t.date ? `${t.date === today() ? (t.time ? '' : 'היום') : dayName(t.date)}${t.time ? ` ${t.time}` : ''}`.trim() : '');

export function toggleTask(item) {
  const t = item.data;
  const back = () => commit(patch('task', item.id, { done: false, at: t.at, date: t.date }));
  if (t.done) return back();
  const next = t.repeat !== 'none' && t.date ? nextDate(t.date, t.repeat) : null;
  if (next) {
    commit(patch('task', item.id, { date: next, at: Date.now() }));
    toast(`בוצע. הפעם הבאה: ${dayName(next)}`, { label: 'ביטול', run: back });
  } else {
    commit(patch('task', item.id, { done: true, at: Date.now() }));
    toast('בוצע', { label: 'ביטול', run: back });
  }
}

let filter = 'all';
export function Tasks() {
  const [, force] = useState(0);
  const t = today();
  const all = list('task');
  const open_ = all.filter((i) => !i.data.done && (filter === 'all' || i.data.who !== partner()?.id));
  const dated = open_.filter((i) => i.data.date).sort((a, b) => dueKey(a).localeCompare(dueKey(b)));
  const groups = [
    ['באיחור', dated.filter((i) => i.data.date < t)],
    ['היום', dated.filter((i) => i.data.date === t)],
    ['בהמשך', dated.filter((i) => i.data.date > t)],
    ['בלי תאריך', open_.filter((i) => !i.data.date).sort((a, b) => b.at - a.at)],
    ['בוצעו לאחרונה', all.filter((i) => i.data.done).sort((a, b) => b.data.at - a.data.at).slice(0, 5)],
  ].filter(([, l]) => l.length);
  const n = all.filter((i) => !i.data.done).length;

  return html`
    <main class="screen tasks">
      <header class="band tasks"><img src=${art('half')} alt="" /><h1>משימות</h1><p>${n === 0 ? 'הכול סגור' : n === 1 ? 'משימה אחת פתוחה' : `${n} משימות פתוחות`}</p></header>
      ${partner() && all.length > 0 && html`<${Segment} label="סינון" value=${filter} onChange=${(v) => { filter = v; force((x) => x + 1); }} options=${[['all', 'של שנינו'], ['mine', 'שלי']]} />`}
      ${!open_.length && html`<${Empty} title="אין משימות פתוחות" text="מיחזור ביום שלישי, תור לטכנאי, חידוש חוזה. מוסיפים, בוחרים מתי, והתזכורת מגיעה לטלפון." action="להוסיף משימה" onAction=${() => open('task')} />`}
      ${groups.map(([name, l]) => html`<section key=${name}><h2>${name}</h2><ul class="rows">${l.map((i) => html`
        <li key=${i.id} class="row ${i.data.done ? 'done' : ''}">
          <${Check} on=${i.data.done} label=${i.data.title} onToggle=${() => toggleTask(i)} />
          <button class="grow" onClick=${() => open('task', { item: i })}><span>${i.data.title}</span>
            ${!i.data.done && whenLabel(i.data) && html`<small class=${isLate(i.data) ? 'late' : ''}>${whenLabel(i.data)}${i.data.repeat !== 'none' && html`<${Icon} name="repeat" size=${14} />`}</small>`}</button>
          <${Who} who=${i.data.who} size=${26} />
        </li>`)}</ul></section>`)}
    </main>`;
}

export function TaskSheet({ item }) {
  const [d, setD] = useState(item?.data || { title: '', who: partner() ? 'both' : me().id, date: '', time: '', remind: 'none', repeat: 'none', done: false, at: 0, by: me().id });
  const set = (o) => setD((x) => ({ ...x, ...o }));
  const t = today();
  const sat = addDays(t, (6 - weekday(t) + 7) % 7 || 7);
  const quick = [['', 'בלי תאריך'], [t, 'היום'], [addDays(t, 1), 'מחר']];
  if (!quick.some(([v]) => v === sat)) quick.push([sat, 'שבת']);
  const setDate = (date) => set({ date, remind: date ? (d.remind === 'none' ? 'at' : d.remind) : 'none', ...(date ? {} : { time: '', repeat: 'none' }) });
  const missed = d.date === t && !d.time && d.remind === 'at' && Date.now() > toEpoch(t, DEFAULT_TIME);

  const save = (e) => {
    e.preventDefault();
    if (!d.title.trim()) return;
    const data = { ...d, title: d.title.trim() };
    commit(item ? patch('task', item.id, data) : put('task', uid(), data));
    close();
    if (!item) toast('המשימה נוספה');
  };
  return html`<${Sheet} title=${item ? 'עריכת משימה' : 'משימה חדשה'} tone="tasks"><form onSubmit=${save}>
    <${Field} label="מה צריך לעשות"><input value=${d.title} onInput=${(e) => set({ title: e.target.value })} maxlength="120" autocomplete="off" autofocus=${!item} /></${Field}>
    ${partner() && html`<${Group} label="של מי"><${Segment} label="של מי" value=${d.who} onChange=${(who) => set({ who })} options=${[['both', 'שנינו'], [me().id, me().name], [partner().id, partner().name]]} /></${Group}>`}
    <${Group} label="מתי"><${Chips} label="מתי" value=${d.date} onChange=${setDate} options=${quick} /></${Group}>
    <div class="pair"><${Field} label="תאריך"><input type="date" value=${d.date} onInput=${(e) => setDate(e.target.value)} /></${Field}>
      <${Field} label="שעה"><input type="time" value=${d.time} onInput=${(e) => set({ time: e.target.value })} disabled=${!d.date} /></${Field}></div>
    ${d.date && html`
      <${Group} label="תזכורת"><${Chips} label="תזכורת" value=${d.remind} onChange=${(remind) => set({ remind })} options=${REMIND} /></${Group}>
      ${missed ? html`<p class="hint">כדי לקבל תזכורת היום, בחרו שעה.</p>` : !d.time && (d.remind === 'at' || d.remind === 'hour') && html`<p class="hint">בלי שעה, התזכורת תגיע ב־${d.remind === 'at' ? '09:00' : '08:00'}.</p>`}
      ${d.remind !== 'none' && pushState() === 'off' && html`<button type="button" class="link" onClick=${() => open('push')}>ההתראות כבויות בטלפון הזה. להפעיל</button>`}
      <${Field} label="חזרה"><${Select} value=${d.repeat} options=${REPEAT} onChange=${(repeat) => set({ repeat })} /></${Field}>`}
    <div class="actions"><button class="btn amber grow" disabled=${!d.title.trim()}>${item ? 'שמירה' : 'להוסיף'}</button>
      ${item && html`<button type="button" class="btn plain" onClick=${() => { commit(del(item)); close(); toast('המשימה נמחקה', { label: 'ביטול', run: () => commit(put('task', item.id, item.data)) }); }}>מחיקה</button>`}</div>
  </form></${Sheet}>`;
}
