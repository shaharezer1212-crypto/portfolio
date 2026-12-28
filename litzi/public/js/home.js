import { html } from '../vendor/preact.js';
import { store, list, partner, members, expensesOf, emit } from './store.js';
import { go, open, Icon, Avatar, Who, Check, monthName, dayName } from './ui.js';
import { today, addDays, monthOf, money, nextCharge } from './shared.js';
import { toggleTask, isLate, whenLabel, dueKey } from './tasks.js';
import { PayCard } from './money.js';
import { pushState } from './push.js';
import { art } from './ui.js';

export function Home() {
  const t = today();
  const m = monthOf(t);
  const total = expensesOf(m).reduce((s, e) => s + e.data.amount, 0);
  const budget = store.server.home.budget;
  const shop = list('shop').filter((i) => !i.data.done).sort((a, b) => b.at - a.at);
  const tasks = list('task').filter((i) => !i.data.done);
  const due = tasks.filter((i) => i.data.date && i.data.date <= t).sort((a, b) => dueKey(a).localeCompare(dueKey(b)));
  const pays = list('pay').sort((a, b) => b.at - a.at);
  const soon = list('fix').map((f) => ({ f, d: nextCharge(f.data) })).filter((x) => x.d && x.d > t && x.d <= addDays(t, 3)).sort((a, b) => a.d.localeCompare(b.d));
  const nextTask = due[0] || tasks.filter((i) => i.data.date).sort((a, b) => dueKey(a).localeCompare(dueKey(b)))[0];

  return html`
    <main class="screen home">
      <header class="top">
        <h1>${store.server.home.name}</h1>
        <button class="who-btn" onClick=${() => go('house')} aria-label="הגדרות הבית">
          <span class="avatars">${members().map((p) => html`<${Avatar} id=${p.id} size=${36} />`)}</span>
        </button>
      </header>

      <div class="cards">
        <button class="card money" onClick=${() => go('money')}>
          <img src=${art('pair')} alt="" />
          <span class="label">הוצאות ${monthName(m)}</span>
          <strong class="figure">${money(Math.round(total / 100) * 100)}</strong>
          ${budget > 0 && html`<span class="sub">${total <= budget ? `נשארו ${money(Math.round((budget - total) / 100) * 100)} מתוך ${money(budget)}` : `${money(Math.round((total - budget) / 100) * 100)} מעל התקציב`}</span>`}
        </button>
        <button class="card shop" onClick=${() => go('shop')}>
          <img src=${art('whole')} alt="" />
          <span class="label">קניות</span><strong class="figure">${shop.length}</strong>
          <span class="sub">${shop.length ? shop.slice(0, 3).map((i) => i.data.name).join(', ') : 'הרשימה ריקה'}</span>
        </button>
        <button class="card tasks" onClick=${() => go('tasks')}>
          <img src=${art('half')} alt="" />
          <span class="label">משימות</span><strong class="figure">${tasks.length}</strong>
          <span class="sub">${nextTask ? nextTask.data.title : tasks.length ? 'בלי תאריך יעד' : 'הכול סגור'}</span>
        </button>
      </div>

      <${Setup} />

      ${pays.length > 0 && html`<section><h2>מאפל פיי, של הבית?</h2>${pays.slice(0, 3).map((p) => html`<${PayCard} key=${p.id} item=${p} />`)}
        ${pays.length > 3 && html`<button class="link" onClick=${() => go('money')}>עוד ${pays.length - 3} לאישור</button>`}</section>`}

      ${due.length > 0 && html`<section><h2>להיום</h2><ul class="rows">${due.map((i) => html`
        <li key=${i.id} class="row">
          <${Check} on=${false} label=${`סימון כבוצע: ${i.data.title}`} onToggle=${() => toggleTask(i)} />
          <button class="grow" onClick=${() => open('task', { item: i })}><span>${i.data.title}</span>${whenLabel(i.data) && html`<small class=${isLate(i.data) ? 'late' : ''}>${whenLabel(i.data)}</small>`}</button>
          <${Who} who=${i.data.who} size=${26} />
        </li>`)}</ul></section>`}

      ${soon.length > 0 && html`<section><h2>יורד בקרוב</h2><ul class="rows">${soon.map(({ f, d }) => html`
        <li key=${f.id} class="row"><button class="grow" onClick=${() => open('exp', { item: f })}><span>${f.data.title}</span><small>${dayName(d)}</small></button><span class="amount">${money(f.data.amount)}</span></li>`)}</ul></section>`}

      ${!pays.length && !due.length && !soon.length && html`<p class="calm">אין שום דבר שמחכה לכם היום.</p>`}
    </main>`;
}

// שלבי ההקמה, רק עד שמשלימים אותם.
function Setup() {
  const steps = [];
  if (!partner()) steps.push(['invite', 'לשלוח לבן הזוג', 'קישור וקוד, והכול משותף', () => open('invite')]);
  if (pushState() === 'off') steps.push(['push', 'להפעיל התראות', 'כדי שהתזכורות יגיעו לטלפון', () => open('push')]);
  if (!store.server.payLast) steps.push(['pay', 'לחבר את אפל פיי', 'הגדרה חד־פעמית של כמה דקות', () => go('pay')]);
  const hidden = (() => { try { return localStorage.getItem('litzi:setup') === 'hide'; } catch { return false; } })();
  if (!steps.length || hidden) return null;
  return html`<section><h2>להשלים את ההקמה</h2><ul class="rows">${steps.map(([k, a, b, f]) => html`
    <li key=${k} class="row"><button class="grow" onClick=${f}><span>${a}</span><small>${b}</small></button><${Icon} name="next" size=${20} /></li>`)}</ul>
    <button class="link" onClick=${() => { try { localStorage.setItem('litzi:setup', 'hide'); } catch { /* */ } emit(); }}>להסתיר</button></section>`;
}
