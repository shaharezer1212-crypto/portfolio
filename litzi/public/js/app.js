import { html, render } from '../vendor/preact.js';
import { store, onChange, boot, clearToast, list } from './store.js';
import { route, syncRoute, go, open, close, Icon, Sheet } from './ui.js';
import { Home } from './home.js';
import { Shop, ShopSheet, FinishSheet } from './shop.js';
import { Money, ExpSheet } from './money.js';
import { Tasks, TaskSheet } from './tasks.js';
import { Settings, PaySetup, EditSheet, MeSheet, InviteSheet, PushSheet, LogoutSheet } from './settings.js';
import { Welcome } from './welcome.js';
import { refreshPush } from './push.js';
import { loadBook } from './prices.js';

const SCREENS = { home: Home, shop: Shop, money: Money, tasks: Tasks, house: Settings, pay: PaySetup };
const SHEETS = { shop: ShopSheet, finish: FinishSheet, exp: ExpSheet, task: TaskSheet, edit: EditSheet, me: MeSheet, invite: InviteSheet, push: PushSheet, logout: LogoutSheet, add: AddSheet };
const TABS = [['home', 'ליצ׳י'], ['shop', 'קניות'], null, ['money', 'הוצאות'], ['tasks', 'משימות']];

function add() {
  const r = route();
  if (r === 'money') open('exp');
  else if (r === 'tasks') open('task');
  else if (r === 'shop') document.querySelector('.composer input')?.focus();
  else open('add');
}

function AddSheet() {
  return html`<${Sheet} title="מה להוסיף?"><div class="add">
    <button class="tile shop" onClick=${() => { close(); go('shop'); setTimeout(() => document.querySelector('.composer input')?.focus(), 80); }}><${Icon} name="shop" size=${28} />לקניות</button>
    <button class="tile money" onClick=${() => open('exp')}><${Icon} name="money" size=${28} />הוצאה</button>
    <button class="tile tasks" onClick=${() => open('task')}><${Icon} name="tasks" size=${28} />משימה</button>
  </div></${Sheet}>`;
}

function App() {
  if (store.phase === 'boot') return html`<div class="boot" aria-busy="true"></div>`;
  if (store.phase === 'welcome') return html`<${Welcome} />`;
  const r = route();
  const Screen = SCREENS[r];
  const s = store.sheet;
  const S = s && SHEETS[s.type];
  const pays = list('pay').length;
  return html`
    ${store.demo && html`<div class="demo">הדגמה. שום דבר כאן לא נשמר.</div>`}
    ${store.offline && html`<div class="offline" role="status">אין חיבור. השינויים יישלחו כשתחזור הרשת.</div>`}
    <${Screen} key=${r} />
    <nav class="tabs" aria-label="ניווט">${TABS.map((t) => (t
      ? html`<button key=${t[0]} class="tab ${t[0]}" aria-current=${r === t[0] ? 'page' : undefined} onClick=${() => go(t[0])}><${Icon} name=${t[0]} />${t[1]}${t[0] === 'money' && pays > 0 && html`<span class="dot" aria-label=${`${pays} תשלומים לאישור`}></span>`}</button>`
      : html`<button key="add" class="tab-add" aria-label="הוספה" onClick=${add}><${Icon} name="plus" size=${26} /></button>`))}</nav>
    ${S && html`<${S} key=${s.key} ...${s.props} />`}
    ${store.toast && html`<div class="toast" role="status" key=${store.toast.key} popover="manual" ref=${(el) => { try { el && !el.matches(':popover-open') && el.showPopover(); } catch { /* דפדפן ישן */ } }}><span>${store.toast.text}</span>${store.toast.action && html`<button onClick=${() => { const { run } = store.toast.action; clearToast(); run(); }}>${store.toast.action.label}</button>`}</div>`}`;
}

const root = document.getElementById('app');
const draw = () => render(html`<${App} t=${{}} />`, root);
onChange(draw);
addEventListener('popstate', () => { store.sheet = null; syncRoute(); draw(); });
addEventListener('hashchange', () => { syncRoute(); draw(); });

// המקלדת באייפון מכסה אלמנטים צמודים לתחתית. מודדים אותה ומעלים אותם.
const vv = window.visualViewport;
if (vv) {
  const fit = () => {
    const kb = Math.max(0, innerHeight - vv.height - vv.offsetTop);
    document.documentElement.style.setProperty('--kb', `${kb > 80 ? kb : 0}px`);
    document.documentElement.classList.toggle('typing', kb > 80);
  };
  vv.addEventListener('resize', fit);
  vv.addEventListener('scroll', fit);
}

// מעבר יום בזמן שהאפליקציה פתוחה
setInterval(draw, 60e3);

if (!window.LITZI_DEMO && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.go) { location.hash = e.data.go; } });
}
draw();
loadBook().then(draw);
boot().then(() => { if (store.phase === 'ready') refreshPush(); });
