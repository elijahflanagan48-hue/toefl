// Web Push on this device: turn on / off, keep the server's record in step with the browser.
import { api, post, get, isLive, session } from './api.js';
import { pref } from './store.js';

const b64uToBytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
/** iPhone/iPad: push works only from the app added to the Home Screen */
export const needsInstall = () => isIOS() && !standalone();

async function reg() {
  const r = await navigator.serviceWorker.getRegistration('./') || await navigator.serviceWorker.register('./sw.js');
  return navigator.serviceWorker.ready.then(() => r);
}
const current = async () => { try { return await (await reg()).pushManager.getSubscription(); } catch (e) { return null; } };
const send = sub => post('/push/subscribe', { ...sub.toJSON(), ua: navigator.userAgent.slice(0, 120) });

/** 'unsupported' | 'install' | 'blocked' | 'on' | 'off' */
export async function pushState() {
  if (needsInstall()) return 'install';
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && (await current()) ? 'on' : 'off';
}

export async function pushOn() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error(perm === 'denied' ? 'Уведомления запрещены в настройках браузера' : 'Разрешение не получено');
  const { key, enabled } = await get('/push/key');
  if (!enabled || !key) throw new Error('Уведомления на сервере ещё не настроены');
  const r = await reg();
  let sub = await r.pushManager.getSubscription();
  // a subscription made with another server key cannot be reused
  if (sub && sub.options?.applicationServerKey) {
    const a = new Uint8Array(sub.options.applicationServerKey), b = b64uToBytes(key);
    if (a.length !== b.length || a.some((x, i) => x !== b[i])) { await sub.unsubscribe(); sub = null; }
  }
  if (!sub) sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(key) });
  await send(sub);
  pref.set('push', true);
}

export async function pushOff() {
  pref.set('push', false);
  const sub = await current();
  if (!sub) return;
  try { await api('DELETE', '/push/subscribe', { endpoint: sub.endpoint }); } catch (e) {}
  try { await sub.unsubscribe(); } catch (e) {}
}

/** before signing out: this device must stop receiving the account's messages */
export async function pushForget() {
  const sub = pushSupported() ? await current() : null;
  if (sub) { try { await api('DELETE', '/push/subscribe', { endpoint: sub.endpoint }); } catch (e) {} }
}

/** on start: if notifications are on here, make sure the server has this device for the signed-in user
 *  (browsers rotate subscriptions; another account may have signed in here before) */
export async function pushSync() {
  try {
    if (!isLive() || !session.token || !pushSupported() || Notification.permission !== 'granted') return;
    const sub = await current();
    if (sub) await send(sub);
    else if (pref.get('push', false)) await pushOn();
  } catch (e) {}
}
