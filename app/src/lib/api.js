// API client. Base URL comes from the build (VITE_API_URL). Without it the app runs in demo mode.
// The session token lives in localStorage (guarded): the API is on another site, so no cookies.

import { pref } from './store.js';
import { setResumeUser } from './resume.js';

export const API_URL = (import.meta.env && import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
export const hasApi = () => !!API_URL;

let token = null;
try { token = localStorage.getItem('nt.token'); } catch (e) {}
export const session = {
  get token() { return token; },
  set(t) { token = t; try { t ? localStorage.setItem('nt.token', t) : localStorage.removeItem('nt.token'); } catch (e) {} if (!t) { dropStore(); setResumeUser(null); } },
  user: null
};

/** demo mode: no API configured, or the visitor chose "посмотреть демо" */
export const isDemo = () => !hasApi() || pref.get('demo', false) === true;
export const isLive = () => !isDemo() && !!session.token;

export class ApiError extends Error {
  constructor(status, code, message) { super(message || code); this.status = status; this.code = code; }
}

/* Fallback addresses for reads: if the main address is blocked or slow for a provider, another route may work. */
const ALT = API_URL.includes('toefl-data.noeon.org') ? ['https://toefl-api.noeon.org'] : [];

async function once(base, method, path, h, body, ms) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(base + path, { method, headers: h, body, signal: ctl.signal }); }
  finally { clearTimeout(timer); }
}

export async function api(method, path, data, { raw, type, headers = {}, read = method === 'GET' } = {}) {
  if (!read) { dropCache(); dropStore(/^\/(me|auth)\b/.test(path)); }
  const h = { ...headers };
  if (session.token) h.Authorization = 'Bearer ' + session.token;
  let body;
  if (raw !== undefined) { h['Content-Type'] = type; body = raw; }
  else if (data !== undefined) { h['Content-Type'] = 'application/json'; body = JSON.stringify(data); }
  let r, dead = false;
  if (read) {
    // reads are safe to repeat: 8 s on the main address, again on it, then on the spare one
    const tries = [[API_URL, 8000], [API_URL, 12000], ...ALT.map(u => [u, 10000])];
    for (const [base, ms] of tries) {
      try { r = await once(base, method, path, h, body, ms); break; } catch (e) { dead = true; }
    }
  } else {
    // writes are never repeated (a second try could save twice): 15 s, 60 s for audio uploads
    try { r = await once(API_URL, method, path, h, body, raw !== undefined ? 60000 : 15000); }
    catch (e) { dead = true; if (e && e.name === 'AbortError') throw new ApiError(0, 'offline', 'Сервер не отвечает. Проверьте интернет и попробуйте ещё раз'); }
  }
  if (!r) throw new ApiError(0, 'offline', dead ? 'Нет связи с сервером' : 'Ошибка');
  const ct = r.headers.get('Content-Type') || '';
  const out = ct.includes('json') ? await r.json().catch(() => ({})) : r;
  if (!r.ok) fail(r.status, out);
  return out;
}
function fail(status, out) {
  if (status === 401 && out.error !== 'bad_credentials') { session.set(null); session.user = null; }
  throw new ApiError(status, out.error || 'error', out.message || 'Ошибка');
}

/* Reads asked for at the same moment travel in one request (POST /batch). The browser sends an extra check request (CORS preflight) before every
   new address and remembers the answer per address; one shared address is checked once, so a screen costs one round trip instead of two per read. */
let waiting = null, noBatch = false;
function read(path) {
  if (!session.token || noBatch) return api('GET', path);
  if (!waiting || waiting.length >= 12) { const list = waiting = []; queueMicrotask(() => setTimeout(() => { if (waiting === list) waiting = null; flush(list); }, 0)); }
  return new Promise((ok, no) => waiting.push({ path, ok, no }));
}
async function flush(list) {
  const sent = session.token;
  let res;
  try { res = (await api('POST', '/batch', { get: list.map(x => x.path) }, { read: true })).results; }
  catch (e) {
    if (e.status !== 404) { list.forEach(x => x.no(e)); return; }
    noBatch = true; // an older server: ask one by one
    list.forEach(x => api('GET', x.path).then(x.ok, x.no)); return;
  }
  list.forEach((x, i) => {
    const r = res[i];
    if (r.status === 200) { x.ok(r.data); return; }
    try { if (r.status === 401 && session.token !== sent) throw new ApiError(401, r.data.error, r.data.message); fail(r.status, r.data); } catch (e) { x.no(e); }
  });
}

/* Last good answers are kept on the phone. On a slow network a screen opens from them (after 0.25 s of waiting)
   and refreshes itself when the real answer arrives. Any write or sign-out clears them, so nothing stale survives an action
   (the profile /me stays: only its own changes touch it). Tasks are never kept: each must be new, and mock tests are closed. */
const PFX = 'nt.c:', STALE_MS = 250, MAX_AGE = 3 * 864e5;
const pkey = p => PFX + (session.token || '').slice(-8) + ':' + p;
const KEEP = /^\/(me|mocks|teacher\/(students|queue|groups|settings|assignments|mocks|items\/stats))$|^\/me\/|^\/teacher\/(students\/\d+$|queue\?)/;
function dropStore(all = true) { const me = pkey('/me'); try { Object.keys(localStorage).filter(k => k.startsWith(PFX) && (all || k !== me)).forEach(k => localStorage.removeItem(k)); } catch (e) {} }
const pread = p => { if (!KEEP.test(p)) return null; try { const x = JSON.parse(localStorage.getItem(pkey(p))); return x && Date.now() - x.t < MAX_AGE ? x : null; } catch (e) { return null; } };
function pwrite(p, v) { if (!KEEP.test(p)) return; try { const j = JSON.stringify({ t: Date.now(), v }); if (j.length < 250000) localStorage.setItem(pkey(p), j); } catch (e) {} }

/* GET cache: identical requests within 3 s share one answer (and one in-flight request), so switching between sections is instant
   and the nav can warm the data on touch-down. Any write clears everything, so screens never show stale results after an action. */
const cache = new Map(), TTL = 3000;
const clone = v => { try { return structuredClone(v); } catch (e) { return JSON.parse(JSON.stringify(v)); } };
export const dropCache = () => cache.clear();
/** fresh: wait for the server, never the saved answer */
export function get(p, { fresh = false } = {}) {
  let ent = cache.get(p);
  if (!(ent && Date.now() - ent.t < TTL)) {
    const old = session.token ? pread(p) : null;
    ent = { t: Date.now(), old, done: false, shown: false };
    ent.p = read(p).then(v => {
      ent.done = true;
      if (!(v instanceof Response)) {
        const same = old && JSON.stringify(old.v) === JSON.stringify(v);
        pwrite(p, v);
        if (old && !same && ent.shown) setTimeout(() => window.dispatchEvent(new Event('nt-fresh')), 0);
      }
      return v;
    });
    const e = ent;
    cache.set(p, e);
    e.p.then(v => { if (v instanceof Response) cache.delete(p); }, () => { if (cache.get(p) === e) cache.delete(p); });
  }
  // a second caller sharing a request that is still in flight gets the saved answer after the same short wait
  let out = ent.p;
  if (ent.old && !ent.done && !fresh) { const e = ent; out = Promise.race([e.p.catch(err => { if (err.status) throw err; return e.old.v; }) /* no connection: the saved answer */, new Promise(res => setTimeout(() => { if (!e.done) { e.shown = true; res(e.old.v); } }, Math.max(0, STALE_MS - (Date.now() - e.t))))]); }
  return out.then(v => (v instanceof Response ? v : clone(v)));
}
const write = (m, p, d) => api(m, p, d);
export const post = (p, d = {}) => write('POST', p, d);
export const patch = (p, d) => write('PATCH', p, d);
export const put = (p, d) => write('PUT', p, d);

/** load the current user once per page load (or after login) */
export async function loadMe(force = false) {
  if (!isLive()) return null;
  if (session.user && !force) return session.user;
  const use = r => { session.user = { ...r.user, teacher: r.teacher, group: r.group }; setResumeUser(session.user.id); return session.user; };
  // who this is was saved on this device for this very sign-in: open at once and check in the background (rights are checked by the server anyway)
  const saved = !force && pread('/me')?.v, tk = session.token;
  if (saved?.user) {
    use(saved);
    get('/me', { fresh: true }).then(r => { if (session.token === tk && JSON.stringify(r) !== JSON.stringify(saved)) { use(r); window.dispatchEvent(new Event('nt-fresh')); } },
      e => { if (e.status === 401) window.dispatchEvent(new Event('hashchange')); });
    return session.user;
  }
  return use(await get('/me', { fresh: true }));
}

/** authenticated audio URL → object URL for <audio> */
export async function audioUrl(subId, part) {
  const r = await api('GET', `/submissions/${subId}/audio/${part}`);
  return URL.createObjectURL(await r.blob());
}

/* Recordings load on the first press of play. Chromium on a computer fires no `play` event for an <audio controls> that has no source at all
   (Safari and phones do), so the player starts with a silent placeholder: the press is seen, the real file is fetched with the sign-in and played. */
const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
/* Closed recordings (mocks T6–T10): not on the public site. body.audio = 'mocks/<id>/audio/<file>' is an API path; the server gives the file
   only to a teacher or to a student who has that mock assigned. Each file is fetched once per page load and played from memory. */
export const isClosed = p => /^mocks\//.test(p || '');
const media = new Map(), mediaReady = new Map();
export const readyUrl = p => (isClosed(p) ? mediaReady.get(p) || null : p);
export function mediaUrl(p) {
  if (!isClosed(p)) return Promise.resolve(p);
  if (!media.has(p)) media.set(p, (async () => {
    for (let k = 0; ; k++) {
      try { const u = URL.createObjectURL(await (await api('GET', '/' + p)).blob()); mediaReady.set(p, u); return u; }
      catch (e) { if (k >= 1 || (e.status >= 400 && e.status < 500)) { media.delete(p); throw e; } }
    }
  })());
  return media.get(p);
}
/** loads recordings one after another ahead of time, so the next one starts at once */
export async function preloadMedia(paths) { for (const p of paths.filter(isClosed)) { try { await mediaUrl(p); } catch (e) { /* tried again when it is needed */ } } }
/** <audio controls> for a public or a closed recording */
export const audioTag = (p, attrs = '') => (isClosed(p) ? `<audio controls preload="none" src="${SILENT}" data-closed="${p.replace(/[^\w./-]/g, '')}" ${attrs}></audio>` : `<audio controls ${/preload=/.test(attrs) ? '' : 'preload="none" '}src="${String(p).replace(/"/g, '&quot;')}" ${attrs}></audio>`);
if (typeof document !== 'undefined') document.addEventListener('play', async e => {
  const a = e.target, p = a?.dataset?.closed;
  if (!p || a.dataset.state) return;
  a.dataset.state = 'load'; a.pause();
  try { a.src = await mediaUrl(p); a.dataset.state = 'ready'; await a.play(); }
  catch (err) { if (a.dataset.state !== 'ready') { a.src = SILENT; delete a.dataset.state; } }
}, true);

export function lazyAudio(root, onError) {
  root.querySelectorAll('audio[data-sub]').forEach(a => {
    let ready = false, loading = false;
    a.src = SILENT;
    a.addEventListener('play', async () => {
      if (ready || loading) return;
      loading = true; a.pause();
      try { a.src = await audioUrl(a.dataset.sub, a.dataset.part); ready = true; await a.play(); }
      catch (e) { if (!ready) { a.src = SILENT; onError?.(e); } }
      finally { loading = false; }
    });
  });
}
