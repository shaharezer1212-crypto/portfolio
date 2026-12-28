import { html, useEffect, useRef, useState } from '../vendor/preact.js';
import { store, emit, members, nameOf } from './store.js';
import { today, addDays, weekday } from './shared.js';

/* ---------- ניווט ---------- */

const ROUTES = ['home', 'shop', 'money', 'tasks', 'house', 'pay'];
const read = () => { const r = location.hash.slice(1); return ROUTES.includes(r) ? r : 'home'; };
let current = read();
export const route = () => current;
export const syncRoute = () => { current = read(); };

export function go(to) {
  if (current === to) { scrollTo({ top: 0, behavior: 'smooth' }); return; }
  const move = () => {
    current = to;
    try { history.pushState(null, '', `#${to}`); } catch { /* מסגרת שחוסמת היסטוריה */ }
    emit();
    scrollTo(0, 0);
  };
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(move);
  else move();
}

export function open(type, props = {}) { store.sheet = { type, props, key: Date.now() }; emit(); }
export function close() { store.sheet = null; emit(); }

/* ---------- אייקונים ---------- */

const PATHS = {
  home: 'M12 8.2a6.4 6.4 0 1 1 0 12.8 6.4 6.4 0 0 1 0-12.8ZM12 8.2C12 4.6 14.6 2.8 19 3c.1 3.6-2.6 5.6-7 5.2ZM12 12.6c1.3 0 2.1 1 2.1 2.3S13.300 17.200 12 17.200s-2.100-1-2.100-2.300.8-2.300 2.100-2.300Z',
  shop: 'M3.5 9.5h17l-1.7 9.2a1.6 1.6 0 0 1-1.6 1.3H6.8a1.6 1.6 0 0 1-1.6-1.3L3.5 9.5ZM8 9.5 11 4M16 9.5 13 4',
  money: 'M6 3.5h12v17l-3-2-3 2-3-2-3 2v-17ZM9.5 8.5h5M9.5 12.5h5',
  tasks: 'M5.5 4h13A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-13A1.5 1.5 0 0 1 5.5 4ZM8.3 12.3l2.6 2.6 4.8-5.4',
  plus: 'M12 5v14M5 12h14',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  close: 'M6 6l12 12M18 6 6 18',
  next: 'M14.5 5.5 8 12l6.5 6.5',
  prev: 'M9.5 5.5 16 12l-6.5 6.5',
  bell: 'M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 1.5h-15L6 16.5ZM10 20.5h4',
  repeat: 'M5 11a6 6 0 0 1 6-6h7M15 2l3 3-3 3M19 13a6 6 0 0 1-6 6H6M9 22l-3-3 3-3',
  share: 'M12 15V3.5M8 7l4-3.5L16 7M7 11H5.5v9.5h13V11H17',
  addbox: 'M5.5 4h13A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-13A1.5 1.5 0 0 1 5.5 4ZM12 8.5v7M8.5 12h7',
};
// ציורי הליצ׳י. בקובץ ההדגמה הם מוטמעים בתוך הדף.
export const art = (name) => window.LITZI_ART?.[name] || `art/${name}.webp`;
export const Icon = ({ name, size = 24 }) => html`<svg class="icon" width=${size} height=${size} viewBox="0 0 24 24" aria-hidden="true"><path d=${PATHS[name]} /></svg>`;

/* ---------- רכיבים ---------- */

// שני אנשים, שתי צורות: אחד מלא ואחד קו. הצבעים שמורים לחדרים.
export function Avatar({ id, size = 28 }) {
  const i = members().findIndex((m) => m.id === id);
  const name = nameOf(id);
  return html`<span class="avatar ${i === 1 ? 'line' : ''}" style=${{ width: `${size}px`, height: `${size}px`, fontSize: `${size * 0.46}px` }} title=${name} aria-label=${name}>${name.slice(0, 1)}</span>`;
}
export const Who = ({ who, size }) => (who === 'both'
  ? html`<span class="avatars">${members().map((m) => html`<${Avatar} id=${m.id} size=${size} />`)}</span>`
  : html`<${Avatar} id=${who} size=${size} />`);

export const Check = ({ on, label, onToggle }) => html`
  <button type="button" class="check ${on ? 'on' : ''}" role="checkbox" aria-checked=${on ? 'true' : 'false'} aria-label=${label} onClick=${onToggle}>
    <span><${Icon} name="check" size=${18} /></span>
  </button>`;

export const Segment = ({ value, options, onChange, label }) => html`
  <div class="segment" role="radiogroup" aria-label=${label}>
    ${options.map(([v, text]) => html`<button type="button" role="radio" aria-checked=${v === value ? 'true' : 'false'} onClick=${() => onChange(v)}>${text}</button>`)}
  </div>`;

export const Chips = ({ value, options, onChange, label }) => html`
  <div class="chips" role="radiogroup" aria-label=${label}>
    ${options.map(([v, text]) => html`<button type="button" class="chip" role="radio" aria-checked=${v === value ? 'true' : 'false'} onClick=${() => onChange(v)}>${text}</button>`)}
  </div>`;

export const Switch = ({ on, onChange, label, hint }) => html`
  <button type="button" class="switch-row" role="switch" aria-checked=${on ? 'true' : 'false'} onClick=${() => onChange(!on)}>
    <span class="grow"><span>${label}</span>${hint && html`<small>${hint}</small>`}</span>
    <span class="switch ${on ? 'on' : ''}" aria-hidden="true"></span>
  </button>`;

export const Field = ({ label, children }) => html`<label class="field"><span>${label}</span>${children}</label>`;
export const Group = ({ label, children }) => html`<div class="field"><span>${label}</span>${children}</div>`;

export const Select = ({ value, options, onChange }) => html`
  <span class="select"><select value=${value} onChange=${(e) => onChange(e.target.value)}>
    ${options.map(([v, text]) => html`<option value=${v} selected=${String(v) === String(value)}>${text}</option>`)}
  </select><${Icon} name="next" size=${18} /></span>`;

export const Empty = ({ title, text, action, onAction }) => html`
  <div class="empty"><h2>${title}</h2><p>${text}</p>${action && html`<button class="btn soft" onClick=${onAction}>${action}</button>`}</div>`;

export function Sheet({ title, tone, children, onClose = close }) {
  const ref = useRef();
  const drag = useRef(null);
  useEffect(() => {
    const d = ref.current;
    d.showModal();
    document.documentElement.classList.add('locked');
    return () => { document.documentElement.classList.remove('locked'); if (d.open) d.close(); };
  }, []);
  const leave = () => {
    const d = ref.current;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return onClose();
    d.classList.add('leaving');
    setTimeout(onClose, 180);
  };
  const start = (e) => { drag.current = e.touches[0].clientY; };
  const move = (e) => { ref.current.style.translate = `0 ${Math.max(0, e.touches[0].clientY - drag.current)}px`; };
  const end = (e) => {
    const dy = e.changedTouches[0].clientY - drag.current;
    if (dy > 90) leave(); else ref.current.style.translate = '';
  };
  return html`
    <dialog ref=${ref} class="sheet ${tone || ''}" aria-label=${title} onCancel=${(e) => { e.preventDefault(); leave(); }}
      onClick=${(e) => { if (e.target === ref.current) leave(); }}>
      <div class="sheet-in">
        <header onTouchStart=${start} onTouchMove=${move} onTouchEnd=${end}>
          <h2>${title}</h2>
          <button type="button" class="round" aria-label="סגירה" onClick=${leave}><${Icon} name="close" size=${20} /></button>
        </header>
        ${children}
      </div>
    </dialog>`;
}

export function CopyRow({ value, label }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); } catch {
      const t = document.createElement('textarea'); t.value = value; document.body.append(t); t.select(); document.execCommand('copy'); t.remove();
    }
    setDone(true); setTimeout(() => setDone(false), 1800);
  };
  return html`<div class="copy"><code dir="ltr">${value}</code><button type="button" class="btn small" onClick=${copy} aria-label=${`העתקה: ${label}`}>${done ? 'הועתק' : 'העתקה'}</button></div>`;
}

/* ---------- תאריכים במילים ---------- */

const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
export const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
export const monthName = (m) => MONTHS[Number(m.slice(5, 7)) - 1] + (m.slice(0, 4) === today().slice(0, 4) ? '' : ` ${m.slice(0, 4)}`);
export const shortDate = (d) => `${Number(d.slice(8))}.${Number(d.slice(5, 7))}`;

export function dayName(d) {
  const t = today();
  if (d === t) return 'היום';
  if (d === addDays(t, 1)) return 'מחר';
  if (d === addDays(t, -1)) return 'אתמול';
  const wd = weekday(d);
  const name = wd === 6 ? 'שבת' : `יום ${DAYS[wd]}`;
  return d > t && d < addDays(t, 7) ? name : `${name}, ${shortDate(d)}`;
}
