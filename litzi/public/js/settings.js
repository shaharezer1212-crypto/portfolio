import { html, useState, useEffect } from '../vendor/preact.js';
import { store, me, partner, members, call, setServer, toast, logout, demoPay, demoUpdate } from './store.js';
import { go, open, close, Sheet, Field, Switch, Icon, Avatar, CopyRow } from './ui.js';
import { money, parseAmount } from './shared.js';
import { pushState, enablePush, testPush } from './push.js';

const fail = (e) => toast(e.status === 0 ? 'אין חיבור כרגע. כדאי לנסות שוב כשתהיה רשת.' : 'משהו לא עבד בשרת. כדאי לנסות שוב.');

const PUSH_TEXT = {
  on: 'פועלות בטלפון הזה', off: 'כבויות בטלפון הזה', denied: 'חסומות בהגדרות הטלפון',
  install: 'צריך קודם להוסיף למסך הבית', none: 'הדפדפן הזה לא תומך',
};

export function Settings() {
  const h = store.server.home;
  const row = (title, sub, run) => html`<li class="row"><button class="grow" onClick=${run}><span>${title}</span>${sub && html`<small>${sub}</small>`}</button><${Icon} name="next" size=${20} /></li>`;
  const save = async (fields) => {
    const body = { name: h.name, budget: h.budget, settle: h.settle, ...fields };
    if (store.demo) return demoUpdate({ home: { ...h, ...fields } });
    try { setServer(await call('POST', '/home/update', body)); } catch (e) { fail(e); }
  };
  return html`
    <main class="screen settings">
      <header class="sub-top"><button class="round" aria-label="חזרה לבית" onClick=${() => go('home')}><${Icon} name="prev" size=${22} /></button><h1>${h.name}</h1></header>
      <section><h2>מי בבית</h2><ul class="rows">
        ${members().map((m) => html`<li key=${m.id} class="row"><${Avatar} id=${m.id} size=${36} />
          <button class="grow" onClick=${() => open(m.id === me().id ? 'me' : 'invite', { member: m.id })}><span>${m.name}</span><small>${m.id === me().id ? 'שם, וקוד כניסה למכשיר נוסף' : 'קוד כניסה למכשיר נוסף'}</small></button><${Icon} name="next" size=${20} /></li>`)}
        ${!partner() && row('לשלוח לבן הזוג', 'קישור וקוד, בוואטסאפ או בהודעה', () => open('invite'))}
      </ul></section>
      <section><h2>הטלפון הזה</h2><ul class="rows">
        ${row('התראות', PUSH_TEXT[pushState()], () => open('push'))}
        ${row('תשלומים באפל פיי', store.server.payLast ? `התשלום האחרון נקלט ${ago(store.server.payLast)}` : 'עוד לא מחובר', () => go('pay'))}
      </ul></section>
      <section><h2>הבית</h2><ul class="rows">
        ${row('שם הבית', h.name, () => open('edit', { title: 'שם הבית', label: 'שם', value: h.name, save: (name) => name.trim() && save({ name: name.trim() }) }))}
        ${row('תקציב חודשי', h.budget ? money(h.budget) : 'לא הוגדר', () => open('edit', { title: 'תקציב חודשי', label: 'סכום בשקלים. ריק = בלי תקציב', value: h.budget ? String(h.budget / 100) : '', numeric: true, save: (v) => save({ budget: parseAmount(v) || 0 }) }))}
        <li class="row"><${Switch} label="להציג מי חייב למי" hint="חלוקה חצי־חצי של הוצאות החודש" on=${h.settle} onChange=${(settle) => save({ settle })} /></li>
      </ul></section>
      <button class="link danger" onClick=${() => open('logout')}>${store.demo ? 'יציאה מההדגמה' : 'ניתוק הטלפון הזה'}</button>
    </main>`;
}

function ago(t) {
  const min = Math.round((Date.now() - t) / 60e3);
  if (min < 1) return 'עכשיו';
  if (min < 60) return `לפני ${min} דק׳`;
  if (min < 1440) return `לפני ${Math.round(min / 60)} שע׳`;
  return `לפני ${Math.round(min / 1440)} ימים`;
}

export function EditSheet({ title, label, value, numeric, save }) {
  const [v, set] = useState(value);
  return html`<${Sheet} title=${title}><form onSubmit=${(e) => { e.preventDefault(); save(v); close(); }}>
    <${Field} label=${label}><input value=${v} inputmode=${numeric ? 'decimal' : 'text'} onInput=${(e) => set(e.target.value)} maxlength="40" autofocus /></${Field}>
    <div class="actions"><button class="btn ink grow">שמירה</button></div></form></${Sheet}>`;
}

export function MeSheet() {
  const [v, set] = useState(me().name);
  const save = async (e) => {
    e.preventDefault();
    if (!v.trim()) return;
    close();
    if (store.demo) return demoUpdate({ members: members().map((m) => (m.id === me().id ? { ...m, name: v.trim() } : m)) });
    try { setServer(await call('POST', '/me/update', { name: v })); } catch (err) { fail(err); }
  };
  return html`<${Sheet} title="הפרטים שלי"><form onSubmit=${save}>
    <${Field} label="שם"><input value=${v} onInput=${(e) => set(e.target.value)} maxlength="24" /></${Field}>
    <div class="actions"><button class="btn ink grow">שמירה</button></div>
    <button type="button" class="link" onClick=${() => open('invite', { member: me().id })}>קוד כניסה למכשיר נוסף שלי</button></form></${Sheet}>`;
}

export function InviteSheet({ member }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const m = members().find((x) => x.id === member);
  useEffect(() => {
    if (store.demo) { setCode('12345678'); return; }
    call('POST', '/invite', member ? { member } : {}).then((r) => setCode(r.code)).catch((e) => setError(e.status === 0 ? 'אין חיבור כרגע. סגרו ונסו שוב כשתהיה רשת.' : 'לא הצלחנו ליצור קוד. סגרו ונסו שוב.'));
  }, []);
  const url = store.demo ? 'https://litzi.example.workers.dev' : location.origin + location.pathname;
  const pretty = `${code.slice(0, 4)} ${code.slice(4)}`;
  const text = `ליצ׳י, האפליקציה לניהול הבית שלנו.\n1. פותחים בספארי (באנדרואיד: בכרום): ${url}\n2. בתפריט השיתוף בוחרים "הוספה למסך הבית"\n3. פותחים מהמסך הראשי ומקלידים את הקוד: ${code}`;
  const share = async () => {
    try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); toast('ההזמנה הועתקה'); } } catch { /* ביטול */ }
  };
  return html`<${Sheet} title=${m ? `קוד כניסה: ${m.name}` : 'לשלוח לבן הזוג'}>
    ${error ? html`<p class="error">${error}</p>` : html`
      <p class="lead">${m ? 'מקלידים את הקוד במכשיר החדש, והוא מתחבר לאותו שם.' : 'ההודעה כוללת קישור, הוראות התקנה וקוד. אחרי שמקלידים את הקוד, הכול משותף לשניכם.'}</p>
      <div class="code" dir="ltr" aria-label="קוד">${code ? pretty : '····'}</div>
      <p class="hint">הקוד תקף ליומיים ולשימוש אחד.</p>
      <div class="actions"><button class="btn ink grow" disabled=${!code} onClick=${share}>לשלוח בוואטסאפ או בהודעה</button></div>`}
  </${Sheet}>`;
}

export function PushSheet() {
  const [state, setState] = useState(pushState());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const enable = async () => {
    setBusy(true); setMsg('');
    try { await enablePush(); setState(pushState()); } catch (e) { setMsg('ההפעלה לא הצליחה. כדאי לבדוק שיש רשת ולנסות שוב.'); }
    setBusy(false);
  };
  const test = async () => {
    if (store.demo) return setMsg('בהדגמה לא נשלחות התראות אמיתיות.');
    setBusy(true);
    try { const { sent } = await testPush(); setMsg(sent ? 'נשלחה. היא אמורה להופיע תוך כמה שניות.' : 'ההתראה לא יצאה. נסו לכבות ולהפעיל את ההתראות בהגדרות הטלפון.'); } catch { setMsg('אין חיבור כרגע.'); }
    setBusy(false);
  };
  return html`<${Sheet} title="התראות">
    ${state === 'on' && html`<p class="lead">ההתראות פועלות. נשלח אליך תזכורות למשימות, משימה חדשה שקיבלת, מה שהתווסף לרשימת הקניות, ותשלום באפל פיי שמחכה לאישור.</p>
      <div class="actions"><button class="btn soft grow" disabled=${busy} onClick=${test}>לשלוח התראת ניסיון</button></div>`}
    ${state === 'off' && html`<p class="lead">תזכורות למשימות, משימה חדשה שקיבלת, מה שהתווסף לרשימת הקניות, ותשלום באפל פיי שמחכה לאישור. בלי פרסומות ובלי הצפה.</p>
      <div class="actions"><button class="btn ink grow" disabled=${busy} onClick=${enable}>${busy ? 'מפעיל…' : 'להפעיל התראות'}</button></div>`}
    ${state === 'denied' && html`<p class="lead">ההתראות נחסמו בטלפון הזה. פותחים את הגדרות הטלפון, אחר כך "התראות", בוחרים את "ליצ׳י" ומאשרים.</p>`}
    ${state === 'install' && html`<p class="lead">באייפון, התראות עובדות רק כשהאפליקציה נמצאת במסך הבית.</p><${InstallSteps} />`}
    ${state === 'none' && html`<p class="lead">הדפדפן הזה לא תומך בהתראות. באייפון צריך iOS 16.4 ומעלה, באנדרואיד מומלץ כרום.</p>`}
    ${msg && html`<p class="hint" role="status">${msg}</p>`}
  </${Sheet}>`;
}

export function LogoutSheet() {
  return html`<${Sheet} title=${store.demo ? 'יציאה מההדגמה' : 'לנתק את הטלפון הזה?'}>
    <p class="lead">${store.demo ? 'השינויים שעשית כאן לא נשמרים.' : 'הנתונים של הבית נשארים שמורים. כדי לחזור תצטרכו קוד כניסה, שאפשר להוציא רק ממכשיר מחובר אחר.'}</p>
    <div class="actions"><button class="btn ink grow" onClick=${async () => { close(); try { await logout(); } catch (e) { fail(e); } }}>${store.demo ? 'יציאה' : 'לנתק'}</button><button class="btn plain" onClick=${close}>להישאר</button></div>
  </${Sheet}>`;
}

export const InstallSteps = () => html`<ol class="steps">
  <li><span>לוחצים על <${Icon} name="share" size=${20} /> <b>שיתוף</b> בספארי. אם הוא לא מופיע בסרגל, הוא בתפריט שלוש הנקודות</span></li>
  <li><span>גוללים ובוחרים <${Icon} name="addbox" size=${20} /> <b>הוספה למסך הבית</b></span></li>
  <li><span>פותחים את <b>ליצ׳י</b> מהמסך הראשי</span></li>
</ol>`;

/* ---------- חיבור אפל פיי ---------- */

export function PaySetup() {
  const [msg, setMsg] = useState('');
  const url = store.demo ? 'https://litzi.example.workers.dev/hook/demo' : `${location.origin}/hook/${store.server.payToken}`;
  const test = async () => {
    if (store.demo) { demoPay('קפה לדוגמה', 1800, 'eat'); setMsg('הגיע. התשלום מחכה לאישור במסך הבית.'); return; }
    try {
      await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ merchant: 'קפה לדוגמה', amount: '₪18.00' }) }).then((r) => { if (!r.ok) throw new Error(); });
      setMsg('הגיע. התשלום מחכה לאישור במסך הבית, ואפשר לסמן "לא של הבית".');
    } catch { setMsg('הבדיקה לא עברה. כדאי לבדוק שיש רשת ולנסות שוב.'); }
  };
  const rotate = async () => {
    if (store.demo) return;
    try { setServer(await call('POST', '/pay/rotate', {})); setMsg('נוצרה כתובת חדשה. צריך לעדכן אותה גם בקיצור.'); } catch (e) { fail(e); }
  };
  return html`
    <main class="screen settings">
      <header class="sub-top"><button class="round" aria-label="חזרה" onClick=${() => go('house')}><${Icon} name="prev" size=${22} /></button><h1>חיבור אפל פיי</h1></header>
      <p class="lead">האייפון יודע להפעיל קיצור בכל פעם שמשלמים בהצמדה. הקיצור שולח לכאן את שם העסק והסכום, בלי גישה לבנק או לכרטיס. מגדירים פעם אחת בכל טלפון (iOS 17 ומעלה).</p>
      <ol class="steps long">
        <li><span>פותחים את האפליקציה <b>קיצורי דרך</b>, ועוברים ללשונית <b>אוטומציה</b>.</span></li>
        <li><span>לוחצים על <b>+</b> ובוחרים <b>ארנק</b> (Wallet). ב־iOS 17 ו־18 זה נקרא <b>עסקה</b> (Transaction).</span></li>
        <li><span>מסמנים את הכרטיסים שמשלמים איתם על הבית, בוחרים <b>הפעלה מיידית</b> (Run Immediately), וממשיכים.</span></li>
        <li><span>בוחרים <b>אוטומציה ריקה חדשה</b>, ומוסיפים את הפעולה <b>קבלת תוכן של URL</b> (Get Contents of URL).</span></li>
        <li><span>מדביקים בשדה ה־URL את הכתובת האישית שלך:</span><${CopyRow} value=${url} label="הכתובת האישית" /></li>
        <li><span>פותחים את פרטי הפעולה. שיטה (Method): <b>POST</b>. גוף הבקשה (Request Body): <b>JSON</b>.</span></li>
        <li><span>מוסיפים שני שדות מסוג <b>טקסט</b>. בערך של כל אחד בוחרים <b>קלט הקיצור</b> (Shortcut Input), לוחצים עליו ובוחרים מה לשלוח:</span>
          <table class="map"><tr><th>שם השדה</th><th>מה לבחור</th></tr><tr><td><code>merchant</code></td><td>עסק (Merchant)</td></tr><tr><td><code>amount</code></td><td>סכום (Amount)</td></tr></table></li>
        <li><span>שומרים. בתשלום הבא בקופה תגיע התראה: "זו הוצאה של הבית?"</span></li>
      </ol>
      <button class="btn soft wide" onClick=${test}>לשלוח תשלום לדוגמה</button>
      ${msg && html`<p class="hint" role="status">${msg}</p>`}
      <section><h2>טוב לדעת</h2><ul class="notes">
        <li>זה עובד בהצמדה בקופה. קניות באתרים ובאפליקציות לא מפעילות את הקיצור, ואותן מוסיפים ידנית.</li>
        <li>לפעמים אפל לא מוסרת את הסכום. התשלום יופיע בכל זאת, ונשאל כמה זה היה.</li>
        <li>גם תשלום שנדחה יכול להופיע. לכן שום דבר לא נכנס להוצאות בלי אישור, אלא אם בחרתם אחרת לעסק מסוים.</li>
        <li>תשלומים שמחכים לאישור רואים רק אצלך.</li>
        <li>הרצה ידנית של הקיצור שולחת תשלום ריק. לבדיקה אמיתית צריך לשלם בקופה.</li>
      </ul></section>
      <button class="link" onClick=${rotate}>להחליף את הכתובת האישית</button>
    </main>`;
}

