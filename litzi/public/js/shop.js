import { html, useState } from '../vendor/preact.js';
import { list, commit, put, patch, del, me, partner, toast, uid, get } from './store.js';
import { open, close, Check, Sheet, Field, Group, Select, Segment, Empty, Icon, Avatar, art } from './ui.js';
import { AISLES, guessAisle, parseItem, splitItems } from './catalog.js';
import { parseAmount, today, money } from './shared.js';
import { estimate, estimateList, matches, bookInfo, NO_PRICE } from './prices.js';

// 7.13 → ₪7.10, 96.4 → ₪96. זו הערכה, אז לא מציגים דיוק שאין.
const about = (a) => money(a >= 5000 ? Math.round(a / 100) * 100 : Math.round(a / 10) * 10);
const histId = (name) => `h:${name.toLowerCase()}`.slice(0, 120);

export function addItems(raw) {
  const existing = list('shop');
  const ops = [];
  const dup = [];
  for (const part of splitItems(raw)) {
    const { name, qty } = parseItem(part);
    const same = existing.find((i) => i.data.name === name) || ops.find((o) => o.data.name === name);
    if (same?.data.done) ops.push(patch('shop', same.id, { done: false, qty, at: 0 }));
    else if (same) { dup.push(name); if (qty && same.kind) ops.push(patch('shop', same.id, { qty })); } else {
      const known = get(histId(name));
      ops.push(put('shop', uid(), { name, qty, aisle: known?.data.aisle || guessAisle(name), sku: known?.data.sku || '', done: false, by: me().id, at: 0 }));
    }
  }
  if (ops.length) commit(...ops);
  if (dup.length) toast(`${dup.join(', ')} כבר ברשימה`);
}

export function Shop() {
  const items = list('shop');
  const todo = items.filter((i) => !i.data.done);
  const done = items.filter((i) => i.data.done).sort((a, b) => b.data.at - a.data.at);
  const groups = AISLES.map(([k, name]) => [k, name, todo.filter((i) => i.data.aisle === k || (k === 'other' && !AISLES.some(([a]) => a === i.data.aisle))).sort((a, b) => a.at - b.at)]).filter(([, , l]) => l.length);
  const names = new Set(items.map((i) => i.data.name));
  const usual = list('hist').filter((h) => h.data.n > 1 && !names.has(h.data.name)).sort((a, b) => b.data.n - a.data.n).slice(0, 8);
  const sum = estimateList(todo.map((i) => i.data));
  const toggle = (i) => commit(patch('shop', i.id, { done: !i.data.done, at: Date.now() }));

  return html`
    <main class="screen shop with-composer">
      <header class="band shop"><img src=${art('whole')} alt="" /><h1>קניות</h1><p>${todo.length === 0 ? (done.length ? 'הכול בעגלה' : 'הרשימה ריקה') : todo.length === 1 ? 'נשאר דבר אחד' : `${todo.length} דברים ברשימה`}${sum.total > 0 ? `, בערך ${about(sum.total)}` : ''}</p></header>

      ${usual.length > 0 && html`<section class="usual"><h2>קונים בדרך כלל</h2><div class="scroller">${usual.map((h) => html`<button key=${h.id} class="chip" onClick=${() => addItems(h.data.name)}><${Icon} name="plus" size=${16} />${h.data.name}</button>`)}</div></section>`}

      ${!items.length && html`<${Empty} title="מה חסר בבית?" text="כתבו למטה, גם כמה דברים ביחד: חלב, ביצים, 2 לחם. הפריטים מסתדרים לבד לפי המחלקות בסופר." />`}

      ${groups.map(([k, name, l]) => html`<section key=${k}><h2>${name}</h2><ul class="rows">${l.map((i) => html`<${ShopRow} key=${i.id} item=${i} onToggle=${() => toggle(i)} />`)}</ul></section>`)}

      ${done.length > 0 && html`<section class="cart"><h2>בעגלה</h2><ul class="rows">${done.map((i) => html`<${ShopRow} key=${i.id} item=${i} onToggle=${() => toggle(i)} />`)}</ul>
        <button class="btn turq wide" onClick=${() => open('finish')}>סיימנו לקנות</button></section>`}
      <${Composer} />
    </main>`;
}

function ShopRow({ item, onToggle }) {
  const e = !item.data.done && estimate(item.data);
  return html`
  <li class="row ${item.data.done ? 'done' : ''}">
    <${Check} on=${item.data.done} label=${item.data.name} onToggle=${onToggle} />
    <button class="grow inline" onClick=${() => open('shop', { item })}><span>${item.data.name}</span>${item.data.qty && html`<b class="qty">${/^\d+$/.test(item.data.qty) ? `×${item.data.qty}` : item.data.qty}</b>`}</button>
    ${e && html`<span class="guess" aria-label=${`מחיר צפוי ${about(e.total)}`}>${about(e.total)}${e.perKg ? ' לק״ג' : ''}</span>`}
    ${partner() && item.data.by !== me().id && html`<${Avatar} id=${item.data.by} size=${22} />`}
  </li>`;
}

function Composer() {
  const [v, set] = useState('');
  const submit = (e) => { e.preventDefault(); if (v.trim()) { addItems(v); set(''); } };
  // מחיר צפוי תוך כדי הקלדה
  const typed = splitItems(v).map(parseItem).map((p) => ({ ...p, sku: get(histId(p.name))?.data.sku })).filter((p) => p.name.length > 1);
  const sum = estimateList(typed);
  const one = typed.length === 1 && estimate(typed[0]);
  return html`<form class="composer" onSubmit=${submit}>
    ${sum.total > 0 && html`<p class="live" aria-live="polite">${one ? html`<span>${one.label}</span>` : html`<span>${sum.known} מוצרים</span>`}<b>בערך ${about(sum.total)}${one?.perKg ? ' לק״ג' : ''}</b></p>`}
    <input value=${v} onInput=${(e) => set(e.target.value)} placeholder="מה חסר? חלב, ביצים, 2 לחם" aria-label="הוספה לרשימת הקניות" enterkeyhint="send" autocomplete="off" />
    <button class="round turq" aria-label="להוסיף לרשימה" disabled=${!v.trim()} onMouseDown=${(e) => e.preventDefault()}><${Icon} name="plus" size=${22} /></button>
  </form>`;
}

export function ShopSheet({ item }) {
  const [d, set] = useState(item.data);
  const e = estimate(d);
  const book = bookInfo();
  const options = book ? matches(d.name) : [];
  const save = (ev) => {
    ev.preventDefault();
    const name = d.name.trim();
    if (!name) return;
    const sku = d.sku || '';
    const ops = [patch('shop', item.id, { name, qty: d.qty, aisle: d.aisle, sku })];
    // זוכרים את המחלקה ואת המוצר שנבחרו, גם לפעם הבאה.
    if (d.aisle !== item.data.aisle || sku !== (item.data.sku || '')) ops.push(put('hist', histId(name), { name, aisle: d.aisle, sku, n: get(histId(name))?.data.n || 0, at: Date.now() }));
    commit(...ops);
    close();
  };
  return html`<${Sheet} title="עריכת מוצר" tone="shop"><form onSubmit=${save}>
    <${Field} label="מוצר"><input value=${d.name} onInput=${(ev) => set({ ...d, name: ev.target.value, sku: '' })} maxlength="80" /></${Field}>
    <div class="pair"><${Field} label="כמות"><input value=${d.qty} onInput=${(ev) => set({ ...d, qty: ev.target.value })} placeholder="2, חצי קילו" maxlength="20" /></${Field}>
    <${Field} label="מחלקה"><${Select} value=${d.aisle} options=${AISLES} onChange=${(aisle) => set({ ...d, aisle })} /></${Field}></div>
    ${book && html`<div class="price">
      <div class="price-top"><span>מחיר צפוי</span><strong>${e ? `${about(e.total)}${e.perKg ? ' לק״ג' : ''}` : 'לא ידוע'}</strong></div>
      ${options.length > 0 && html`<${Select} value=${d.sku || ''} onChange=${(sku) => set({ ...d, sku })}
        options=${[['', e && !d.sku ? e.label : 'בחירה אוטומטית'], ...options.map((o) => [o.id, `${o.name}, ${money(o.price)}${o.kg ? ' לק״ג' : ''}`]), [NO_PRICE, 'בלי מחיר']]} />`}
      ${e && html`<ul class="chains">${e.chains.map((c) => html`<li key=${c.name}><span>${c.name}</span><span>${money(c.price)}${e.kg ? ' לק״ג' : ''}</span></li>`)}</ul>`}
      <p class="hint">מחירי מדף מ־${book.date.split('-').reverse().map(Number).join('.')}, בלי מבצעים. המחיר בסניף שלכם יכול להיות אחר.</p>
    </div>`}
    <div class="actions"><button class="btn turq grow">שמירה</button><button type="button" class="btn plain" onClick=${() => { commit(del(item)); close(); toast(`${item.data.name} נמחק`, { label: 'ביטול', run: () => commit(put('shop', item.id, item.data)) }); }}>מחיקה</button></div>
  </form></${Sheet}>`;
}

export function FinishSheet() {
  const done = list('shop').filter((i) => i.data.done);
  const [amount, setAmount] = useState('');
  const [by, setBy] = useState(me().id);
  const value = parseAmount(amount);
  const guess = estimateList(done.map((i) => i.data));
  const finish = (withExpense) => {
    const ops = done.flatMap((i) => {
      const id = histId(i.data.name);
      return [put('hist', id, { name: i.data.name, aisle: i.data.aisle, sku: i.data.sku || '', n: (get(id)?.data.n || 0) + 1, at: Date.now() }), del(i)];
    });
    if (withExpense) ops.unshift(put('exp', uid(), { title: 'קניות', amount: value, cat: 'super', date: today(), by, src: 'manual', merchant: '' }));
    commit(...ops);
    close();
    toast(withExpense ? `${money(value)} נוספו להוצאות, והעגלה התרוקנה` : 'העגלה התרוקנה');
  };
  return html`<${Sheet} title="כמה יצא?" tone="shop"><form onSubmit=${(e) => { e.preventDefault(); if (value) finish(true); }}>
    <label class="money-input"><span>₪</span><input inputmode="decimal" style=${{ width: `${Math.max(1, amount.length) + 0.15}ch` }} maxlength="10" value=${amount} onInput=${(e) => setAmount(e.target.value)} placeholder="0" aria-label="סכום הקנייה" autofocus /></label>
    ${guess.total > 0 && html`<p class="hint center">לפי המחירון, העגלה שווה בערך ${about(guess.total)}${guess.missing ? `, בלי ${guess.missing === 1 ? 'מוצר אחד' : `${guess.missing} מוצרים`} שלא זיהינו` : ''}.</p>`}
    ${partner() && html`<${Group} label="מי שילם"><${Segment} label="מי שילם" value=${by} onChange=${setBy} options=${[me(), partner()].map((m) => [m.id, m.name])} /></${Group}>`}
    <p class="hint">שילמתם באפל פיי והתשלום נקלט לבד? אפשר רק לרוקן את העגלה.</p>
    <div class="actions"><button class="btn turq grow" disabled=${!value}>להוסיף להוצאות</button><button type="button" class="btn plain" onClick=${() => finish(false)}>רק לרוקן</button></div>
  </form></${Sheet}>`;
}
