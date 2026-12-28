import { html, useState } from '../vendor/preact.js';
import { call, setServer, startDemo } from './store.js';
import { Field, art } from './ui.js';
import { InstallSteps } from './settings.js';
import { isIOS, isInstalled } from './push.js';

const ERR = {
  missing: 'צריך גם שם, כדי שיידעו מי הוסיף מה.',
  code: 'הקוד לא מתאים או שפג תוקפו. אפשר להוציא קוד חדש מהטלפון השני, במסך הגדרות הבית.',
  full: 'אין מקום לבית נוסף בשרת הזה. אם הבית כבר קיים, נכנסים עם קוד.',
  slow: 'היו יותר מדי ניסיונות. אפשר לנסות שוב בעוד שעה.',
  offline: 'אין חיבור לאינטרנט. כדאי לנסות שוב כשתהיה רשת.',
};

export function Welcome() {
  const [step, setStep] = useState(isIOS() && !isInstalled() ? 'install' : 'start');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async (path, body) => {
    setBusy(true); setError('');
    try { setServer(await call('POST', path, body)); } catch (e) { setError(ERR[e.code] || 'משהו לא עבד בשרת. כדאי לנסות שוב.'); setBusy(false); }
  };
  return html`<main class="welcome">
    <img class="mark" src=${art('pair')} width="240" height="202" alt="" />
    <h1>ליצ׳י</h1><p class="tag">אפליקציה לניהול הבית</p>
    ${step === 'install' && html`<p class="lead">קודם מתקינים אותה במסך הבית:</p><${InstallSteps} />
      <button class="link" onClick=${() => setStep('start')}>להמשיך כאן בדפדפן, בלי התראות</button>`}
    ${step === 'start' && html`<p class="lead">קניות, הוצאות ומשימות, בשני הטלפונים.</p>
      <div class="stack"><button class="btn ink wide" onClick=${() => setStep('new')}>לפתוח בית חדש</button><button class="btn soft wide" onClick=${() => setStep('join')}>יש לי קוד</button></div>
      <button class="link" onClick=${startDemo}>להציץ בהדגמה</button>`}
    ${step === 'new' && html`<form onSubmit=${(e) => { e.preventDefault(); if (name.trim()) send('/home', { name }); }}>
      <${Field} label="איך קוראים לך?"><input value=${name} onInput=${(e) => setName(e.target.value)} maxlength="24" autocomplete="given-name" autofocus /></${Field}>
      ${error && html`<p class="error" role="alert">${error}</p>`}
      <button class="btn ink wide" disabled=${busy || !name.trim()}>לפתוח את הבית</button><button type="button" class="link" onClick=${() => setStep('start')}>חזרה</button></form>`}
    ${step === 'join' && html`<form onSubmit=${(e) => { e.preventDefault(); if (code.replace(/\D/g, '').length === 8) send('/join', { code, name }); }}>
      <${Field} label="הקוד שקיבלת, 8 ספרות"><input class="code-input" dir="ltr" inputmode="numeric" value=${code} onInput=${(e) => setCode(e.target.value)} maxlength="10" autocomplete="one-time-code" autofocus /></${Field}>
      <${Field} label="איך קוראים לך?"><input value=${name} onInput=${(e) => setName(e.target.value)} maxlength="24" autocomplete="given-name" /></${Field}>
      <p class="hint">מחברים מכשיר נוסף שלך? אפשר להשאיר את השם ריק.</p>
      ${error && html`<p class="error" role="alert">${error}</p>`}
      <button class="btn ink wide" disabled=${busy || code.replace(/\D/g, '').length !== 8}>להיכנס לבית</button><button type="button" class="link" onClick=${() => setStep('start')}>חזרה</button></form>`}
  </main>`;
}
