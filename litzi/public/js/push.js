import { store, call, setServer, emit } from './store.js';

export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isInstalled = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

let subscribed = null; // האם הטלפון הזה רשום
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// on | off | denied | install | none
export function pushState() {
  if (store.demo) return 'on';
  if (!supported()) return isIOS() && !isInstalled() ? 'install' : 'none';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.permission === 'granted' && subscribed !== false ? 'on' : 'off';
}

const key = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function subscribe() {
  const reg = await navigator.serviceWorker.ready;
  const old = await reg.pushManager.getSubscription();
  const sub = old || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(store.server.vapid) });
  setServer(await call('POST', '/push/subscribe', { sub: sub.toJSON() }));
  subscribed = true;
  emit();
}

export async function enablePush() {
  if ((await Notification.requestPermission()) !== 'granted') { emit(); return false; }
  await subscribe();
  return true;
}

// בכל פתיחה: אם ההרשאה קיימת, מוודאים שהמנוי עדיין רשום בשרת. אייפון מחליף מנויים מדי פעם.
export async function refreshPush() {
  if (store.demo || !supported() || Notification.permission !== 'granted') return;
  try { await subscribe(); } catch { subscribed = false; emit(); }
}
export const testPush = () => call('POST', '/push/test', {});
