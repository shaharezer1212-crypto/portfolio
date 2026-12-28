import { html, useState, useEffect } from '../vendor/preact.js';
import { store, list, commit, put, patch, del, undo, me, partner, members, nameOf, toast, uid, get, expensesOf, loadMonth } from './store.js';
import { open, close, Sheet, Field, Group, Select, Segment, Chips, Switch, Empty, Icon, Avatar, monthName, dayName, shortDate, art } from './ui.js';
import { CATS, catName, guessCat } from './catalog.js';
import { today, addMonth, monthOf, money, parseAmount, nextCharge, settle, shares, filterExp, ruleId } from './shared.js';

const EVERY = [[1, 'כל חודש'], [2, 'כל חודשיים'], [3, 'כל שלושה חודשים'], [6, 'כל חצי שנה'], [12, 'פעם בשנה']];
const everyName = (n) => (EVERY.find(([v]) => v === n) || EVERY[0])[1];
const view = { month: null, tab: 'month', by: '', cat: '', q: '' };

/* ---------- תשלומים שמחכים לאישור ---------- */

function approve(item, rule) {
  const { merchant, title, amount, cat, date } = item.data;
  const id = uid();
  const data = { title: title || merchant || 'תשלום באפל פיי', amount, cat, date, by: me().id, src: 'pay', merchant };
  commit(put('exp', id, data), del(item), ...(rule ? [rule] : []));
  toast(`${money(amount)} נוספו ל${catName(cat)}`, { label: 'עריכה', run: () => open('exp', { item: get(id) }) });
}

export function PayCard({ item }) {
  const { merchant, amount } = item.data;
  return html`<div class="pay">
    <div class="pay-top"><span class="grow">${merchant || 'תשלום באפל פיי'}<small>${dayName(item.data.date)}</small></span>${amount ? html`<strong>${money(amount)}</strong>` : html`<small>הסכום לא הגיע</small>`}</div>
    <div class="pay-actions">
      <button class="btn pink" onClick=${() => (amount ? approve(item) : open('exp', { item }))}>${amount ? 'של הבית' : 'להוסיף סכום'}</button>
      <button class="btn soft" onClick=${() => { commit(del(item)); toast('התשלום הוסר', { label: 'ביטול', run: () => commit(put('pay', item.id, item.data)) }); }}>לא של הבית</button>
    </div>
  </div>`;
}

/* ---------- מסך ---------- */

export function Money() {
  const [, force] = useState(0);
  const set = (o) => { Object.assign(view, o); force((n) => n + 1); };
  const now = monthOf(today());
  const month = view.month || now;
  useEffect(() => { loadMonth(month); }, [month]);
  const items = expensesOf(month).sort((a, b) => b.data.date.localeCompare(a.data.date) || b.at - a.at);
  const mine = filterExp(items, { by: view.by });
  const shown = filterExp(mine, view);
  const total = sum(mine);
  const filtering = !!(view.cat || view.q.trim());
  const cats = CATS.filter(([k]) => k === view.cat || mine.some((e) => e.data.cat === k));
  const loading = !store.demo && month < store.server.from && !store.months[month];
  // לחיצה על קטגוריה ב"לאן זה הלך" קופצת לרשימה המסוננת.
  const pick = (cat) => {
    set({ cat, q: '' });
    requestAnimationFrame(() => document.querySelector('.find')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }));
  };
  const pays = list('pay').sort((a, b) => b.at - a.at);

  return html`
    <main class="screen money">
      <header class="band money"><img src=${art('whole')} alt="" />
        <div class="band-in">
          <h1>הוצאות</h1>
          <div class="months">
            <button class="round" aria-label="לחודש הקודם" onClick=${() => set({ month: addMonth(month, -1) })}><${Icon} name="prev" size=${20} /></button>
            <span>${monthName(month)}</span>
            <button class="round" aria-label="לחודש הבא" disabled=${month >= now} onClick=${() => set({ month: addMonth(month, 1) })}><${Icon} name="next" size=${20} /></button>
          </div>
          ${partner() ? html`<${Gauge} items=${items} by=${view.by} figure=${loading ? '…' : money(total)} />` : html`<strong class="figure">${loading ? '…' : money(total)}</strong>`}
        </div>
      </header>

      <${Segment} label="תצוגה" value=${view.tab} onChange=${(tab) => set({ tab })} options=${[['month', 'החודש'], ['fix', 'הורדות קבועות']]} />
      ${partner() && html`<div class="people" role="radiogroup" aria-label="של מי">
        ${[['', 'של שנינו'], ...[me(), partner()].map((m) => [m.id, m.name])].map(([id, name]) => html`
          <button key=${id} class="chip" role="radio" aria-checked=${view.by === id ? 'true' : 'false'} onClick=${() => set({ by: id })}>${id && html`<${Avatar} id=${id} size=${24} />`}<span>${name}</span></button>`)}
      </div>`}

      ${view.tab === 'fix' ? html`<${Fixed} by=${view.by} />` : html`
        ${pays.length > 0 && month === now && html`<section><h2>מאפל פיי, של הבית?</h2>${pays.map((p) => html`<${PayCard} key=${p.id} item=${p} />`)}</section>`}
        ${mine.length > 0 && html`<${Breakdown} items=${mine} total=${total} onPick=${pick} />`}
        ${!view.by && items.length > 0 && html`<${Settle} items=${items} />`}
        ${month === now && html`<${Upcoming} by=${view.by} />`}
        ${(mine.length > 0 || filtering) && html`<section class="find">
          <h2>כל ההוצאות</h2>
          <div class="search"><input type="search" enterkeyhint="search" value=${view.q} onInput=${(e) => set({ q: e.target.value })} onKeyDown=${(e) => e.key === 'Enter' && e.target.blur()} placeholder="חיפוש חברה או בית עסק" aria-label="חיפוש חברה או בית עסק" maxlength="60" autocomplete="off" />
            ${view.q && html`<button class="round" aria-label="ניקוי החיפוש" onClick=${() => set({ q: '' })}><${Icon} name="close" size=${18} /></button>`}</div>
          <div class="scroller" role="radiogroup" aria-label="סוג ההוצאה">${[['', 'הכול'], ...cats].map(([k, name]) => html`
            <button key=${k} class="chip" role="radio" aria-checked=${view.cat === k ? 'true' : 'false'} onClick=${() => set({ cat: k })}>${name}</button>`)}</div>
          ${filtering && html`<p class="found" role="status">${shown.length ? html`<span>${shown.length === 1 ? 'הוצאה אחת' : `${shown.length} הוצאות`}</span><strong>${money(sum(shown))}</strong>` : html`<span>אין הוצאות כאלה ב${monthName(month)}</span><button class="link" onClick=${() => set({ q: '', cat: '' })}>לנקות סינון</button>`}</p>`}
        </section>`}
        ${!mine.length && !filtering && !loading && html`<${Empty} title="${view.by ? `אין תשלומים של ${nameOf(view.by)} ב` : 'אין הוצאות ב'}${monthName(month)}" text=${month === now ? 'מוסיפים ידנית, או מחברים את אפל פיי ותשלומים בקופה יופיעו כאן לאישור.' : 'לא נרשמו הוצאות בחודש הזה.'} action=${month === now && 'להוסיף הוצאה'} onAction=${() => open('exp')} />`}
        ${byDay(shown).map(([d, l]) => html`<section key=${d} class="day"><h2>${dayName(d)}</h2><ul class="rows">${l.map((e) => html`
          <li key=${e.id} class="row"><button class="grow" onClick=${() => open('exp', { item: e })}><span>${e.data.title}</span><small>${catName(e.data.cat)}${e.data.src === 'fix' ? ', הורדה קבועה' : ''}</small></button>
            <span class="amount">${money(e.data.amount)}</span>${partner() && html`<${Avatar} id=${e.data.by} size=${26} />`}</li>`)}</ul></section>`)}`}
    </main>`;
}

const sum = (items) => items.reduce((s, e) => s + e.data.amount, 0);

// חצי עיגול שמתחלק לפי מי משלם כמה. הצבע של כל אחד זהה בעיגול עם האות, כאן ובשורות.
const GAP = 9; // הקצוות מעוגלים, אז צריך רווח ביניהם
function Gauge({ items, by, figure }) {
  const people = members();
  const s = shares(items.map((e) => e.data), people);
  const a = s.paid[1] ? (s.all ? (s.paid[0] / s.all) * (100 - GAP) : 0) : 100;
  const arcs = [[s.paid[0], 0, a], [s.paid[1], s.paid[0] ? a + GAP : 0, 100]];
  const arc = 'M222 116A102 102 0 0 0 18 116';
  return html`<div class="gauge">
    <div class="dial">
      <svg viewBox="0 0 240 132" role="img" aria-label=${s.all ? people.map((p, i) => `${p.name} ${s.pct[i]}%`).join(', ') : 'אין עדיין הוצאות'}>
        <path class="track" d=${arc} />
        ${arcs.map(([paid, from, to], i) => paid > 0 && html`<path key=${i} class="p${i} ${by && by !== people[i].id ? 'dim' : ''}" d=${arc} pathLength="100" stroke-dasharray=${`${Math.max(.01, to - from)} 200`} stroke-dashoffset=${-from} />`)}
      </svg>
      <p><span>${by ? nameOf(by) : 'ביחד'}</span><strong class="figure ${figure.length > 8 ? 'long' : ''}">${figure}</strong></p>
    </div>
    <div class="split">${people.map((p, i) => html`<div key=${p.id}><${Avatar} id=${p.id} size=${32} /><span><b>${p.name}${s.all > 0 && ` ${s.pct[i]}%`}</b>${money(Math.round(s.paid[i] / 100) * 100)}</span></div>`)}</div>
  </div>`;
}

const byDay = (items) => { const m = new Map(); for (const e of items) m.set(e.data.date, [...(m.get(e.data.date) || []), e]); return [...m]; };

function Breakdown({ items, total, onPick }) {
  const sums = CATS.map(([k, name]) => [k, name, items.filter((e) => e.data.cat === k || (k === 'other' && !CATS.some(([c]) => c === e.data.cat))).reduce((s, e) => s + e.data.amount, 0)])
    .filter(([, , v]) => v).sort((a, b) => b[2] - a[2]);
  const max = sums[0][2];
  return html`<section><h2>לאן זה הלך</h2><ul class="bars">${sums.map(([k, name, v]) => html`
    <li key=${k}><button onClick=${() => onPick(k)}><span class="bar-name">${name}</span><span class="bar" aria-hidden="true"><span style=${{ inlineSize: `${Math.max(1.5, (v / max) * 100)}%` }}></span></span>
      <span class="amount">${money(Math.round(v / 100) * 100)}<small>${Math.round((v / total) * 100)}%</small></span></button></li>`)}</ul></section>`;
}

function Settle({ items }) {
  const s = store.server.home.settle && settle(items.map((e) => e.data), members());
  if (!s) return null;
  return html`<section><h2>ביניכם</h2><p>${s.amount < 100 ? 'שילמתם שווה בשווה.' : html`לאיזון חצי־חצי: <b>${money(Math.round(s.amount / 100) * 100)}</b> מ${s.from.name} ל${s.to.name}`}</p></section>`;
}

function Upcoming({ by }) {
  const m = monthOf(today());
  const next = filterExp(list('fix'), { by }).map((f) => ({ f, d: nextCharge(f.data) })).filter((x) => x.d && monthOf(x.d) === m).sort((a, b) => a.d.localeCompare(b.d));
  if (!next.length) return null;
  return html`<section><h2>עוד יירדו החודש ${money(sum(next.map((x) => x.f)))}</h2><ul class="rows">${next.map(({ f, d }) => html`
    <li key=${f.id} class="row soft"><button class="grow" onClick=${() => open('exp', { item: f })}><span>${f.data.title}</span><small>${dayName(d)}</small></button><span class="amount">${money(f.data.amount)}</span></li>`)}</ul></section>`;
}

function Fixed({ by }) {
  const all = filterExp(list('fix'), { by }).map((f) => ({ f, d: nextCharge(f.data) })).sort((a, b) => (a.d || '9').localeCompare(b.d || '9'));
  const monthly = all.filter((x) => x.d).reduce((s, x) => s + x.f.data.amount / x.f.data.every, 0);
  if (!all.length && by) return html`<${Empty} title="אין הורדות קבועות של ${nameOf(by)}" text="בכל הורדה קבועה אפשר לבחור מי משלם." action="להוסיף הורדה קבועה" onAction=${() => open('exp', { fixed: true })} />`;
  if (!all.length) return html`<${Empty} title="אין עדיין הורדות קבועות" text="שכירות, ארנונה, אינטרנט. מזינים פעם אחת, וההוצאה נרשמת לבד בכל פעם שהיא יורדת." action="להוסיף הורדה קבועה" onAction=${() => open('exp', { fixed: true })} />`;
  return html`<section><h2>בממוצע ${money(Math.round(monthly / 100) * 100)} בחודש</h2><ul class="rows">${all.map(({ f, d }) => html`
    <li key=${f.id} class="row ${d ? '' : 'soft'}"><button class="grow" onClick=${() => open('exp', { item: f })}><span>${f.data.title}</span>
      <small>${everyName(f.data.every)}${d ? `, הבאה ב־${shortDate(d)}` : f.data.paused ? ', מושהית' : ', הסתיימה'}</small></button>
      <span class="amount">${money(f.data.amount)}</span>${partner() && html`<${Avatar} id=${f.data.by} size=${26} />`}</li>`)}</ul>
    <button class="btn soft wide" onClick=${() => open('exp', { fixed: true })}>להוסיף הורדה קבועה</button></section>`;
}

/* ---------- טופס ---------- */

const shekels = (a) => (a ? String(a / 100) : '');

export function ExpSheet({ item, fixed }) {
  const kind = item?.kind;
  const src = item?.data || {};
  const [type, setType] = useState(kind === 'fix' || fixed ? 'fix' : 'once');
  const [amount, setAmount] = useState(shekels(src.amount));
  const [title, setTitle] = useState(src.title || '');
  const [cat, setCat] = useState(src.cat || '');
  const [by, setBy] = useState(src.by || me().id);
  const [date, setDate] = useState(kind === 'fix' ? nextCharge(src) || src.start : src.date || today());
  const [every, setEvery] = useState(src.every || 1);
  const [until, setUntil] = useState(src.until || '');
  const [paused, setPaused] = useState(!!src.paused);
  const merchant = kind === 'pay' || src.src === 'pay' ? src.merchant : '';
  const rule = merchant ? get(ruleId(me().id, merchant)) : null;
  const [auto, setAuto] = useState(!!rule?.data.auto);
  const value = parseAmount(amount);
  const chosen = cat || guessCat(title);
  const isFix = type === 'fix';
  const mine = kind === 'pay' || src.by === me().id;

  const save = (e) => {
    e.preventDefault();
    if (!value || !date) return;
    const base = { title: title.trim() || catName(chosen), amount: value, cat: chosen, by };
    const ops = [];
    if (isFix) {
      const moved = kind !== 'fix' || date !== (nextCharge(src) || src.start);
      const data = { ...base, every: Number(every), until, paused, start: moved ? date : src.start, last: moved ? '' : src.last || '' };
      // שינוי תאריך לא רושם שוב הורדה שכבר נרשמה.
      if (kind === 'fix' && moved && src.last && date <= src.last) data.last = src.last;
      ops.push(kind === 'fix' ? patch('fix', item.id, data) : put('fix', uid(), data));
    } else if (kind === 'exp') ops.push(patch('exp', item.id, { ...base, date }));
    else ops.push(put('exp', uid(), { ...base, date, src: kind === 'pay' ? 'pay' : 'manual', merchant: merchant || '' }));
    if (kind === 'pay') ops.push(del(item));
    if (merchant && mine) ops.push(put('rule', ruleId(me().id, merchant), { merchant, title: base.title, cat: chosen, auto, by: me().id }));
    commit(...ops);
    close();
    if (!item) toast(isFix ? `${base.title} נוספה להורדות הקבועות` : `${money(value)} נוספו להוצאות`);
  };
  const remove = () => {
    commit(del(item)); close();
    toast(kind === 'fix' ? 'ההורדה הקבועה נמחקה. מה שכבר נרשם נשאר.' : 'ההוצאה נמחקה', { label: 'ביטול', run: () => commit(undo(item)) });
  };

  return html`<${Sheet} title=${kind === 'fix' ? 'הורדה קבועה' : kind === 'exp' ? 'עריכת הוצאה' : kind === 'pay' ? 'תשלום באפל פיי' : 'הוצאה חדשה'} tone="money"><form onSubmit=${save}>
    ${!item && html`<${Segment} label="סוג" value=${type} onChange=${setType} options=${[['once', 'חד־פעמית'], ['fix', 'קבועה']]} />`}
    <label class="money-input"><span>₪</span><input inputmode="decimal" style=${{ width: `${Math.max(1, amount.length) + 0.15}ch` }} maxlength="10" value=${amount} onInput=${(e) => setAmount(e.target.value)} placeholder="0" aria-label="סכום" autofocus=${!item || !src.amount} /></label>
    <${Field} label="על מה"><input value=${title} onInput=${(e) => setTitle(e.target.value)} placeholder=${isFix ? 'שכירות, ארנונה, אינטרנט' : 'סופר, ארומה, דלק'} maxlength="80" autocomplete="off" /></${Field}>
    <${Group} label="קטגוריה"><${Chips} label="קטגוריה" value=${chosen} onChange=${setCat} options=${CATS} /></${Group}>
    ${partner() && html`<${Group} label="מי משלם"><${Segment} label="מי משלם" value=${by} onChange=${setBy} options=${[me(), partner()].map((m) => [m.id, m.name])} /></${Group}>`}
    ${isFix ? html`
      <div class="pair"><${Field} label="ההורדה הבאה"><input type="date" value=${date} min=${`${monthOf(today())}-01`} onInput=${(e) => setDate(e.target.value)} required /></${Field}>
      <${Field} label="כל כמה זמן"><${Select} value=${every} options=${EVERY} onChange=${setEvery} /></${Field}></div>
      <${Field} label="עד מתי (לא חובה)"><input type="date" value=${until} min=${date} onInput=${(e) => setUntil(e.target.value)} /></${Field}>
      ${kind === 'fix' && html`<${Switch} label="להשהות" hint="לא יירשמו הוצאות עד שמפעילים שוב" on=${paused} onChange=${setPaused} />`}`
    : html`<${Field} label="תאריך"><input type="date" value=${date} onInput=${(e) => setDate(e.target.value)} required /></${Field}>`}
    ${merchant && mine && html`<${Switch} label=${`להוסיף לבד תשלומים מ${merchant}`} hint="בפעם הבאה בלי לשאול, רק התראה" on=${auto} onChange=${setAuto} />`}
    <div class="actions"><button class="btn pink grow" disabled=${!value}>${item && kind !== 'pay' ? 'שמירה' : 'להוסיף'}</button>${item && kind !== 'pay' && html`<button type="button" class="btn plain" onClick=${remove}>מחיקה</button>`}</div>
  </form></${Sheet}>`;
}
