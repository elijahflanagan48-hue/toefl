// Web Push (RFC 8030 / 8291 / 8292) with Web Crypto only: VAPID-signed, aes128gcm-encrypted payloads.
// Keys: the Worker creates its VAPID key pair on first use and keeps it in D1 (push_keys); no manual secret is needed.
// VAPID_PUBLIC / VAPID_PRIVATE in env (api/.dev.vars) override it for local tests.

const enc = new TextEncoder();
export const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64u = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(s).length + 3) % 4)), c => c.charCodeAt(0));
const cat = (...parts) => { const n = parts.reduce((t, p) => t + p.length, 0), out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };

async function hmac(key, data) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}

/** { pub, d } — from env, else from D1, else created now (INSERT OR IGNORE: two first requests agree on one pair) */
let keys = null;
export async function vapidKeys(env) {
  if (env.VAPID_PUBLIC && env.VAPID_PRIVATE) return { pub: env.VAPID_PUBLIC, d: env.VAPID_PRIVATE };
  if (keys) return keys;
  let row = await env.DB.prepare('SELECT pub, d FROM push_keys WHERE id = 1').first();
  if (!row) {
    const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const pub = b64u(await crypto.subtle.exportKey('raw', k.publicKey)), d = (await crypto.subtle.exportKey('jwk', k.privateKey)).d;
    await env.DB.prepare('INSERT OR IGNORE INTO push_keys (id, pub, d, created_at) VALUES (1, ?, ?, ?)').bind(pub, d, Date.now()).run();
    row = await env.DB.prepare('SELECT pub, d FROM push_keys WHERE id = 1').first();
  }
  return (keys = { pub: row.pub, d: row.d });
}
export const pushEnabled = () => true;

let signKey = null, signKeyFor = '';
async function vapidKey(k) {
  if (signKey && signKeyFor === k.d) return signKey;
  const pub = unb64u(k.pub);
  signKey = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', d: k.d, x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), ext: true },
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  signKeyFor = k.d;
  return signKey;
}

/** VAPID JWT for the push service of this endpoint (RFC 8292) */
export async function vapidAuth(env, endpoint) {
  const aud = new URL(endpoint).origin;
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.VAPID_SUBJECT || 'https://toefl.noeon.org' })));
  const k = await vapidKeys(env);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, await vapidKey(k), enc.encode(head + '.' + claims));
  return `vapid t=${head}.${claims}.${b64u(sig)}, k=${k.pub}`;
}

/** encrypt a payload for one subscription (RFC 8291, aes128gcm, a single record) */
export async function encryptPayload(p256dh, auth, text) {
  const uaPub = unb64u(p256dh), secret = unb64u(auth);
  const as = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256));
  const prkKey = await hmac(secret, shared);
  const ikm = await hmac(prkKey, cat(enc.encode('WebPush: info\0'), uaPub, asPub, new Uint8Array([1])));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, enc.encode('Content-Encoding: aes128gcm\0\x01'))).slice(0, 16);
  const nonce = (await hmac(prk, enc.encode('Content-Encoding: nonce\0\x01'))).slice(0, 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, cat(enc.encode(text), new Uint8Array([2]))));
  const head = new Uint8Array(21); head.set(salt); new DataView(head.buffer).setUint32(16, 4096); head[20] = 65;
  return cat(head, asPub, ct);
}

/** may this URL be stored as a push endpoint? https only (plain http to 127.0.0.1 is allowed in local tests) */
export function validEndpoint(env, s) {
  let u; try { u = new URL(s); } catch { return false; }
  if (u.protocol === 'https:') return !/^(localhost|127\.|10\.|192\.168\.|\[)/.test(u.hostname);
  return env.PUSH_DEV === '1' && u.protocol === 'http:' && u.hostname === '127.0.0.1';
}

/** send one message to one subscription; returns the HTTP status (0 = network error) */
export async function sendOne(env, sub, msg) {
  const body = await encryptPayload(sub.p256dh, sub.auth, JSON.stringify(msg));
  const r = await fetch(sub.endpoint, {
    method: 'POST', body,
    headers: { Authorization: await vapidAuth(env, sub.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
      TTL: String(msg.ttl || 2 * 86400), Urgency: 'normal', ...(msg.tag ? { Topic: String(msg.tag).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) } : {}) }
  }).catch(() => null);
  return r ? r.status : 0;
}

/** notify every device of these users. msg = { title, body, url, tag }. Dead subscriptions (404/410) are removed. */
export async function notify(env, userIds, msg) {
  if (!pushEnabled(env)) return { sent: 0, failed: 0, devices: 0 };
  const ids = [...new Set(userIds.filter(Number.isInteger))];
  if (!ids.length) return { sent: 0, failed: 0, devices: 0 };
  const subs = (await env.DB.prepare(`SELECT * FROM push_subs WHERE user_id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results;
  let sent = 0, failed = 0;
  await Promise.all(subs.map(async s => {
    let st = 0;
    try { st = await sendOne(env, s, msg); } catch (e) { console.error('push', e); }
    if (st >= 200 && st < 300) { sent++; await env.DB.prepare('UPDATE push_subs SET last_ok_at = ?, fails = 0 WHERE id = ?').bind(Date.now(), s.id).run(); return; }
    failed++;
    if (st === 404 || st === 410 || (st === 403 && s.fails >= 2) || s.fails >= 9) await env.DB.prepare('DELETE FROM push_subs WHERE id = ?').bind(s.id).run();
    else await env.DB.prepare('UPDATE push_subs SET fails = fails + 1 WHERE id = ?').bind(s.id).run();
  }));
  return { sent, failed, devices: subs.length };
}
