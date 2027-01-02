// NOEON TOEFL API — Cloudflare Worker (D1 + R2). No framework: a small router below.

import { HttpError, bad, forbidden, notFound, corsHeaders, json, body, str, num, now, parse } from './http.js';
import {
  hashPassword, verifyPassword, createSession, currentUser, requireUser, requireTeacher,
  publicUser, inviteCode, tempPassword, randomToken, sha256
} from './auth.js';
import { derive } from './evidence.js';
import { readinessRL, readinessWS } from './readiness.js';
import { bandRL, bandWS, overall, route as routeOf, grade, cefr } from './scoring.js';
import { calibrate, MIN_N } from './calibration.js';
import { mailEnabled, sendResetLetter } from './mail.js';
import { notify, pushEnabled, validEndpoint, vapidKeys } from './push.js';

const DEFAULT_SETTINGS = { route_threshold: 0.6 };
const TASKS = {
  R: ['ctw', 'rdl', 'rap'], L: ['lcr', 'lco', 'lan', 'lat'], W: ['bas', 'eml', 'dsc'], S: ['lrp', 'int']
};
const AUDIO_TYPES = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/aac'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/* ------------------------------------------------------------------ router */
const routes = [];
const on = (method, pattern, handler) => {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
  routes.push({ method, re, keys, handler });
};

function find(method, path) {
  for (const r of routes) {
    if (r.method !== method) continue;
    const m = path.match(r.re);
    if (m) return { handler: r.handler, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
  }
  return null;
}

export default {
  /** hourly: remind students of deadlines within the next 24 h */
  async scheduled(_ev, env, ctx) { ctx.waitUntil(remindDeadlines(env)); },
  async fetch(req, env, ctx) {
    const cors = corsHeaders(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const url = new URL(req.url);
    try {
      const hit = find(req.method, url.pathname);
      if (!hit) throw notFound('no_route');
      const user = await currentUser(req, env);
      const later = p => { const q = Promise.resolve(p).catch(e => console.error('bg', e)); if (ctx?.waitUntil) ctx.waitUntil(q); };
      const renv = Object.create(env, { memo: { value: new Map() } }); // what one request has already computed is not computed twice
      const res = await hit.handler({ req, env: renv, url, params: hit.params, user, later });
      if (user && req.method !== 'GET') {
        if (CHANGES.test(url.pathname)) await touchUser(env, user.id);
        else if (/^\/teacher\/(items|calibration)/.test(url.pathname)) await touchBank(env);
      }
      const out = res instanceof Response ? res : json(res);
      for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
      return out;
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.code, message: e.message, ...(e.details ? { details: e.details } : {}) }, e.status, cors);
      console.error(e);
      return json({ error: 'server_error', message: 'Ошибка сервера' }, 500, cors);
    }
  }
};

/** Several reads in one request: { get: ['/me', '/me/summary', …] } → { results: [{ status, data }] }, each as if asked alone.
 *  The browser sends a CORS preflight for every new address, so a screen with four reads used to cost eight round trips; this is one address. */
on('POST', '/batch', async ({ req, env, user, later }) => {
  const list = (await body(req)).get;
  if (!Array.isArray(list) || !list.length || list.length > 12 || !list.every(p => typeof p === 'string' && p.startsWith('/') && p.length < 4000)) throw bad('get');
  return { results: await Promise.all(list.map(async p => {
    try {
      const url = new URL(p, 'https://api.local'), hit = find('GET', url.pathname);
      if (!hit || /\/audio\//.test(url.pathname)) throw notFound('no_route');
      return { status: 200, data: await hit.handler({ req, env, url, params: hit.params, user, later }) };
    } catch (e) {
      if (e instanceof HttpError) return { status: e.status, data: { error: e.code, message: e.message } };
      console.error(e);
      return { status: 500, data: { error: 'server_error', message: 'Ошибка сервера' } };
    }
  })) };
});

/* ------------------------------------------------------------------ helpers */
const db = env => env.DB;
const one = (env, sql, ...b) => db(env).prepare(sql).bind(...b).first();
const all = async (env, sql, ...b) => (await db(env).prepare(sql).bind(...b).all()).results;
const run = (env, sql, ...b) => db(env).prepare(sql).bind(...b).run();
/** SELECT … IN (ids) in portions (D1 binds at most 100 values) */
const inList = async (env, ids, sql) => {
  const parts = [];
  for (let i = 0; i < ids.length; i += 90) { const c = ids.slice(i, i + 90); parts.push(all(env, sql(c.map(() => '?').join(',')), ...c)); }
  return (await Promise.all(parts)).flat();
};
/** id → parsed bank item, read in one query instead of one per item */
async function itemsById(env, ids) {
  const rows = await inList(env, [...new Set(ids)].filter(Boolean), q => `SELECT id, section, task, level, body, key, explain, qtypes, status FROM items WHERE id IN (${q})`);
  return new Map(rows.map(it => [it.id, { ...it, body: parse(it.body), key: parse(it.key), explain: parse(it.explain), qtypes: parse(it.qtypes) }]));
}
/** Moscow calendar day (UTC+3, no DST): a lesson after midnight belongs to the new day */
const MSK = 3 * 36e5;
const mskDay = ms => new Date(ms + MSK).toISOString().slice(0, 10);

async function settingsFor(env, teacherId) {
  if (!teacherId) return { ...DEFAULT_SETTINGS };
  const row = await one(env, 'SELECT data FROM settings WHERE teacher_id = ?', teacherId);
  return { ...DEFAULT_SETTINGS, ...(parse(row?.data) || {}) };
}
const teacherOf = u => (u.role === 'student' ? u.teacher_id : u.id);

/** may `u` see data of student `sid`? (self, or their teacher, or admin) */
async function canSeeStudent(env, u, sid) {
  if (u.id === sid || u.role === 'admin') return true;
  if (u.role !== 'teacher') return false;
  const s = await one(env, 'SELECT teacher_id FROM users WHERE id = ?', sid);
  return !!s && s.teacher_id === u.id;
}

async function newGroup(env, teacherId, name) {
  for (let i = 0; i < 5; i++) {
    const code = inviteCode();
    try {
      const r = await run(env, 'INSERT INTO groups (teacher_id, name, code, created_at) VALUES (?, ?, ?, ?)', teacherId, name, code, now());
      return { id: r.meta.last_row_id, name, code, active: 1 };
    } catch (e) { if (!String(e).includes('UNIQUE')) throw e; }
  }
  throw new Error('could not allocate invite code');
}

function validatePassword(p) {
  if (typeof p !== 'string' || p.length < 8 || p.length > 200) throw bad('weak_password', 'Пароль — минимум 8 символов');
  return p;
}
function validateEmail(o) {
  const e = str(o, 'email', { min: 5, max: 160 }).toLowerCase();
  if (!EMAIL.test(e)) throw bad('bad_email', 'Неверный email');
  return e;
}

/* ------------------------------------------------------------------ health & setup */
on('GET', '/health', () => ({ ok: true, time: now() }));

on('GET', '/auth/status', async ({ env }) => {
  const c = await one(env, 'SELECT COUNT(*) AS n FROM users');
  return { needs_setup: c.n === 0, mail: mailEnabled(env) };
});

/** First account ever becomes the admin-teacher. Closed once any user exists. */
on('POST', '/auth/setup', async ({ req, env }) => {
  const b = await body(req);
  const c = await one(env, 'SELECT COUNT(*) AS n FROM users');
  if (c.n > 0) throw forbidden();
  const email = validateEmail(b), name = str(b, 'name', { min: 1, max: 80 }), pw = validatePassword(b.password);
  const h = await hashPassword(pw);
  const r = await run(env, `INSERT INTO users (email, name, role, pass_hash, pass_salt, pass_iter, created_at) VALUES (?, ?, 'admin', ?, ?, ?, ?)`,
    email, name, h.hash, h.salt, h.iter, now());
  const id = r.meta.last_row_id;
  const g = await newGroup(env, id, 'Мои ученики');
  const token = await createSession(env, id);
  return { token, user: publicUser(await one(env, 'SELECT * FROM users WHERE id = ?', id)), group: g };
});

/* ------------------------------------------------------------------ auth */
on('POST', '/auth/register', async ({ req, env }) => {
  const b = await body(req);
  const email = validateEmail(b), name = str(b, 'name', { min: 1, max: 80 }), pw = validatePassword(b.password);
  const code = str(b, 'code', { min: 4, max: 20 }).toUpperCase();
  const g = await one(env, 'SELECT * FROM groups WHERE code = ? AND active = 1', code);
  if (!g) throw bad('bad_code', 'Код приглашения не найден');
  if (await one(env, 'SELECT id FROM users WHERE email = ?', email)) throw bad('email_taken', 'Этот email уже зарегистрирован');
  const h = await hashPassword(pw);
  const r = await run(env, `INSERT INTO users (email, name, role, pass_hash, pass_salt, pass_iter, teacher_id, group_id, created_at)
    VALUES (?, ?, 'student', ?, ?, ?, ?, ?, ?)`, email, name, h.hash, h.salt, h.iter, g.teacher_id, g.id, now());
  const id = r.meta.last_row_id;
  return { token: await createSession(env, id), user: publicUser(await one(env, 'SELECT * FROM users WHERE id = ?', id)) };
});

on('POST', '/auth/login', async ({ req, env }) => {
  const b = await body(req);
  const email = String(b.email || '').trim().toLowerCase(), pw = String(b.password || '');
  const u = await one(env, 'SELECT * FROM users WHERE email = ?', email);
  // same work whether or not the user exists
  let ok = u ? await verifyPassword(pw, u) : (await hashPassword(pw), false);
  if (!ok && u?.must_reset) { // a temporary password copied with spaces, in capitals or without the dash
    const p = pw.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (p.length === 10) ok = await verifyPassword(p.slice(0, 5) + '-' + p.slice(5), u);
  }
  if (!ok) throw new HttpError(401, 'bad_credentials', 'Неверный email или пароль');
  return { token: await createSession(env, u.id), user: publicUser(u) };
});

on('POST', '/auth/logout', async ({ req, env, user }) => {
  requireUser(user);
  await run(env, 'DELETE FROM sessions WHERE token_hash = ?', user.token_hash);
  return { ok: true };
});

on('POST', '/auth/password', async ({ req, env, user }) => {
  requireUser(user);
  const b = await body(req);
  // must_reset: the temporary password was just typed to sign in (the reset had closed all other sessions), so it is not asked again
  if (!user.must_reset && !(await verifyPassword(String(b.old || ''), user))) throw new HttpError(401, 'bad_credentials', 'Старый пароль неверный');
  const h = await hashPassword(validatePassword(b.new));
  await run(env, 'UPDATE users SET pass_hash = ?, pass_salt = ?, pass_iter = ?, must_reset = 0 WHERE id = ?', h.hash, h.salt, h.iter, user.id);
  await run(env, 'DELETE FROM sessions WHERE user_id = ? AND token_hash != ?', user.id, user.token_hash);
  return { ok: true };
});

/* Forgotten password. The one-time link lives in `sessions` as 'reset:' + sha256(token): a bearer token can never match such a row.
   The answer is the same whether or not the account exists. At most one request a minute and five a day per account. */
const RESET_MS = 36e5;
on('POST', '/auth/forgot', async ({ req, env, later }) => {
  const email = validateEmail(await body(req));
  later((async () => {
    const u = await one(env, 'SELECT * FROM users WHERE email = ?', email);
    if (!u) return;
    const t = now();
    await run(env, "DELETE FROM sessions WHERE user_id = ? AND token_hash LIKE 'reset:%' AND created_at < ?", u.id, t - 864e5);
    const c = await one(env, "SELECT COUNT(*) AS n, MAX(created_at) AS last FROM sessions WHERE user_id = ? AND token_hash LIKE 'reset:%'", u.id);
    if (c.n >= 5 || (c.last && t - c.last < 6e4)) return;
    const token = randomToken();
    await run(env, 'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)', 'reset:' + await sha256(token), u.id, t, t + RESET_MS);
    const sent = await sendResetLetter(env, token);
    if (!sent) await notifyTeacherOf(env, u, { title: 'Ученик забыл пароль', body: `${u.name}: откройте профиль и нажмите «Сбросить пароль»`, url: '#/t/student/' + u.id, tag: 'forgot-' + u.id });
  })());
  return { ok: true, via: mailEnabled(env) ? 'mail' : 'teacher' };
});

/** the Gmail script asks whom to write to: only for a link made in the last two minutes */
on('POST', '/auth/letter', async ({ req, env }) => {
  const s = await one(env, 'SELECT u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.created_at > ?', 'reset:' + await sha256(String((await body(req)).token || '')), now() - 12e4);
  if (!s) throw notFound();
  return { to: s.email };
});

/** the page of the letter asks first, so a stale link is explained before a password is typed; nothing is used up */
on('POST', '/auth/reset/check', async ({ req, env }) => {
  const s = await one(env, 'SELECT 1 AS x FROM sessions WHERE token_hash = ? AND expires_at > ?', 'reset:' + await sha256(String((await body(req)).token || '')), now());
  return { ok: !!s };
});

on('POST', '/auth/reset', async ({ req, env }) => {
  const b = await body(req);
  const pw = validatePassword(b.password);
  const key = 'reset:' + await sha256(String(b.token || ''));
  const s = await one(env, 'SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > ?', key, now());
  const del = s && await run(env, 'DELETE FROM sessions WHERE token_hash = ?', key); // the link works once, even for two clicks at the same moment
  if (!s || !del.meta.changes) throw bad('bad_link', 'Ссылка устарела или уже использована. Запросите новую');
  const h = await hashPassword(pw);
  await run(env, 'UPDATE users SET pass_hash = ?, pass_salt = ?, pass_iter = ?, must_reset = 0 WHERE id = ?', h.hash, h.salt, h.iter, s.user_id);
  await run(env, 'DELETE FROM sessions WHERE user_id = ?', s.user_id); // signed out everywhere
  return { token: await createSession(env, s.user_id), user: publicUser(await one(env, 'SELECT * FROM users WHERE id = ?', s.user_id)) };
});

/* ------------------------------------------------------------------ me */
on('GET', '/me', async ({ env, user }) => {
  requireUser(user);
  const [teacher, group] = await Promise.all([
    user.teacher_id ? one(env, 'SELECT id, name FROM users WHERE id = ?', user.teacher_id) : null,
    user.group_id ? one(env, 'SELECT id, name FROM groups WHERE id = ?', user.group_id) : null]);
  return { user: publicUser(user), teacher, group };
});

on('PATCH', '/me', async ({ req, env, user }) => {
  requireUser(user);
  const b = await body(req);
  const name = b.name != null ? str(b, 'name', { min: 1, max: 80 }) : user.name;
  let target = user.target;
  if (b.target != null) { target = num(b, 'target', { min: 1, max: 6 }); if (target * 2 % 1) throw bad('bad_target'); }
  let exam = user.exam_date;
  if (b.exam_date !== undefined) {
    exam = b.exam_date || null;
    if (exam && !/^\d{4}-\d{2}-\d{2}$/.test(exam)) throw bad('bad_exam_date');
  }
  await run(env, 'UPDATE users SET name = ?, target = ?, exam_date = ? WHERE id = ?', name, target, exam, user.id);
  return { user: publicUser({ ...user, name, target, exam_date: exam }) };
});

/** minutes a sent Writing / Speaking work counts in the week chart (exam timing) */
const TASK_MIN = { eml: 7, dsc: 10, int: 4, lrp: 3 };
/** What follows from the student's answers and works: forecast, statistics, adaptive levels, mistakes. One read of his answers, then the result is
 *  kept until something changes (touchUser / touchBank). Rules (first tries only etc.) live in evidence.js. */
const DERIVED_TTL = 864e5;
const DERIVED_V = 2; // raise when derive() changes: saved results of the previous version are not used
/** cached: rows of user_cache already read for this person and the bank (user_id 0) */
function derivedFor(env, uid, cached) {
  const k = 'd' + uid;
  if (!env.memo) return derivedNow(env, uid, cached);
  if (!env.memo.has(k)) env.memo.set(k, derivedNow(env, uid, cached));
  return env.memo.get(k);
}
async function derivedNow(env, uid, cached) {
  let row = null, stamp = null;
  try {
    const rs = cached || await all(env, 'SELECT user_id, rev, stamp, at, data FROM user_cache WHERE user_id IN (?, 0)', uid);
    row = rs.find(r => r.user_id === uid);
    stamp = `v${DERIVED_V}.${row?.rev || 0}.${rs.find(r => r.user_id === 0)?.rev || 0}`;
    if (row?.data && row.stamp === stamp && now() - row.at < DERIVED_TTL) return JSON.parse(row.data);
  } catch (e) { console.error('cache read', e); }
  const rows = await all(env, `SELECT r.id, r.attempt_id, r.item_id, r.section, r.q, r.qtype, r.correct, r.scored, r.created_at AS at, a.kind, a.mode, i.task, i.section AS isec, i.status,
      COALESCE(i.cal_b, i.b, CASE i.level WHEN 'A' THEN -1 WHEN 'C' THEN 1 ELSE 0 END) AS b
    FROM attempts a JOIN responses r ON r.attempt_id = a.id LEFT JOIN items i ON i.id = r.item_id WHERE a.user_id = ?`, uid);
  const { evidence, ...rest } = derive(rows);
  const data = { readiness: await readinessFor(env, uid, evidence), ...rest };
  // the stamp was read before the answers: if one arrived meanwhile, rev has moved on and this result is not used again
  if (stamp) try {
    await run(env, `INSERT INTO user_cache (user_id, rev, stamp, at, data) VALUES (?, 0, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET stamp = excluded.stamp, at = excluded.at, data = excluded.data`, uid, stamp, now(), JSON.stringify(data));
  } catch (e) { console.error('cache write', e); }
  return data;
}
const touchUser = async (env, uid) => { try { await run(env, 'INSERT INTO user_cache (user_id, rev) VALUES (?, 1) ON CONFLICT(user_id) DO UPDATE SET rev = rev + 1', uid); } catch (e) { console.error('cache touch', e); } };
const touchBank = env => touchUser(env, 0);
/** requests of a student after which his results may differ */
const CHANGES = /^\/(attempts\/\d+\/(responses|finish)|submissions(\/\d+\/submit)?)$/;

/** readiness per section: see readiness.js */
async function readinessFor(env, uid, ev) {
  // teacher-scored work: the first submission of each task, with its latest final rating
  const works = (await all(env, `SELECT * FROM (SELECT s.section, s.task, s.mode, a.kind, COALESCE(s.submitted_at, s.created_at) AS at,
        (SELECT score FROM ratings r WHERE r.submission_id = s.id AND r.is_final = 1 ORDER BY r.created_at DESC, r.id DESC LIMIT 1) AS score,
        ROW_NUMBER() OVER (PARTITION BY COALESCE(s.item_id, 's' || s.id) ORDER BY s.id) AS nth
      FROM submissions s LEFT JOIN attempts a ON a.id = s.attempt_id WHERE s.user_id = ? AND s.status != 'draft')
    WHERE nth = 1 AND score IS NOT NULL`, uid)).map(w => ({ ...w, mode: w.kind === 'mock' ? 'mock' : w.mode }));
  return {
    R: readinessRL('R', ev.R), L: readinessRL('L', ev.L),
    W: readinessWS('W', works.filter(w => w.section === 'W'), ev.W), S: readinessWS('S', works.filter(w => w.section === 'S'))
  };
}

const summaryFor = async (env, uid) => (await summariesFor(env, [uid])).get(uid);
/** forecast, week and streak for several people at once: the number of queries does not grow with the number of students */
async function summariesFor(env, uids) {
  const t = now(), since = t - 8 * 864e5, from = t - 400 * 864e5;
  const by = (rows, k = 'user_id') => { const m = new Map(uids.map(id => [id, []])); for (const r of rows) m.get(r[k])?.push(r); return m; };
  const [cache, bank, recent, sent, active] = await Promise.all([
    inList(env, uids, q => `SELECT user_id, rev, stamp, at, data FROM user_cache WHERE user_id IN (${q})`).catch(() => null),
    all(env, 'SELECT user_id, rev, stamp, at, data FROM user_cache WHERE user_id = 0').catch(() => null),
    inList(env, uids, q => `SELECT user_id, section, started_at, COALESCE(finished_at, started_at) AS f FROM attempts WHERE user_id IN (${q}) AND started_at > ${since}`),
    inList(env, uids, q => `SELECT user_id, section, task, submitted_at FROM submissions WHERE user_id IN (${q}) AND submitted_at > ${since} AND status != 'draft'`),
    inList(env, uids, q => `WITH u AS (SELECT id FROM users WHERE id IN (${q}))
      SELECT DISTINCT user_id, date((started_at + ${MSK}) / 1000, 'unixepoch') AS d FROM attempts WHERE user_id IN (SELECT id FROM u) AND started_at > ${from}
      UNION SELECT DISTINCT user_id, date((submitted_at + ${MSK}) / 1000, 'unixepoch') FROM submissions WHERE user_id IN (SELECT id FROM u) AND submitted_at > ${from} AND status != 'draft'`)
  ]);
  const cached = cache && bank && by(cache), R = by(recent), S = by(sent), A = by(active), out = new Map();
  await Promise.all(uids.map(async uid => {
    const { readiness } = await derivedFor(env, uid, cached ? [...cached.get(uid), ...bank] : undefined);
    const forecast = Object.fromEntries(['R', 'L', 'W', 'S'].map(k => [k, readiness[k].band]));
    // week activity: minutes per day per section from attempts (capped at 90 min each) and sent Writing/Speaking works
    const days = {};
    const add = (ms, k, min) => { const d = mskDay(ms); (days[d] ||= {})[k] = (days[d][k] || 0) + min; };
    for (const a of R.get(uid)) add(a.started_at, a.section || 'R', Math.min(90, Math.max(1, Math.round((a.f - a.started_at) / 6e4))));
    for (const x of S.get(uid)) add(x.submitted_at, x.section, TASK_MIN[x.task] || 5);
    // streak: consecutive days with any attempt or sent work, ending today or yesterday
    const act = new Set(A.get(uid).map(r => r.d));
    let streak = 0, cur = t;
    if (!act.has(mskDay(cur))) cur -= 864e5;
    while (act.has(mskDay(cur))) { streak++; cur -= 864e5; }
    // overall score only when all four sections have a forecast (one section is not a TOEFL score)
    const vals = Object.values(forecast), sections = vals.filter(v => v != null).length;
    const ov = sections === 4 ? overall(vals) : null;
    out.set(uid, { forecast, readiness, overall: ov, cefr: cefr(ov), sections, week: days, streak });
  }));
  return out;
}

on('GET', '/me/summary', async ({ env, user }) => { requireUser(user); return summaryFor(env, user.id); });

on('GET', '/me/attempts', async ({ env, user }) => {
  requireUser(user);
  const rows = await all(env, `SELECT id, kind, mode, section, task, route, raw, bands, started_at, finished_at FROM attempts
    WHERE user_id = ? ORDER BY started_at DESC LIMIT 100`, user.id);
  return { attempts: rows.map(r => ({ ...r, route: parse(r.route), raw: parse(r.raw), bands: parse(r.bands) })) };
});

on('GET', '/me/submissions', async ({ env, user }) => {
  requireUser(user);
  return { submissions: await submissionsList(env, 'WHERE s.user_id = ?', user.id) };
});

on('GET', '/me/assignments', async ({ env, user }) => {
  requireUser(user);
  const [rows, fin, redo] = await Promise.all([
    all(env, `SELECT a.*, u.name AS teacher_name FROM assignments a JOIN users u ON u.id = a.teacher_id
      WHERE a.student_id = ? OR (a.group_id IS NOT NULL AND a.group_id = ?) ORDER BY a.id DESC LIMIT 100`, user.id, user.group_id ?? -1),
    all(env, `SELECT assignment_id AS id FROM attempts WHERE user_id = ? AND assignment_id IS NOT NULL AND finished_at IS NOT NULL
      UNION SELECT assignment_id FROM submissions WHERE user_id = ? AND assignment_id IS NOT NULL AND status != 'draft'`, user.id, user.id),
    openRedos(env, user.id)]);
  rows.sort((x, y) => (x.due_at ?? x.created_at) - (y.due_at ?? y.created_at));
  const done = new Set(fin.map(r => r.id));
  return { assignments: rows.map(r => ({ ...r, spec: parse(r.spec), done: done.has(r.id) })), redo };
});

/* ------------------------------------------------------------------ push notifications */
const TASK_NAME = { eml: 'Email', dsc: 'Academic Discussion', lrp: 'Listen and Repeat', int: 'Interview' };
const firstName = n => String(n || '').trim().split(/\s+/)[0] || 'Ученик';
/** Moscow time (UTC+3, no DST): «сегодня в 18:00» / «завтра в 09:30» / «12.12 в 18:00» */
function dueText(ms) {
  const M = 3 * 36e5, d = new Date(ms + M), n = new Date(now() + M);
  const hm = String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0');
  const day = x => Math.floor(x.getTime() / 864e5), diff = day(d) - day(n);
  const dd = diff === 0 ? 'сегодня' : diff === 1 ? 'завтра' : String(d.getUTCDate()).padStart(2, '0') + '.' + String(d.getUTCMonth() + 1).padStart(2, '0');
  return dd + ' в ' + hm;
}
/** a student's event goes to his teacher; the teacher's own test runs notify nobody */
async function notifyTeacherOf(env, student, msg) {
  if (!student || student.role !== 'student' || !student.teacher_id) return;
  await notify(env, [student.teacher_id], msg);
}
async function workSent(env, student, s) {
  const att = s.attempt_id ? await one(env, 'SELECT kind FROM attempts WHERE id = ?', s.attempt_id) : null;
  if (att?.kind === 'mock') return; // a whole mock is announced once, when it is finished
  await notifyTeacherOf(env, student, { title: 'Новая работа на проверку', body: `${student.name} · ${TASK_NAME[s.task] || s.task}`, url: '#/t/review/' + s.id, tag: 'sub-' + s.id });
}

on('GET', '/push/key', async ({ env }) => ({ key: (await vapidKeys(env)).pub, enabled: true }));

on('POST', '/push/subscribe', async ({ req, env, user }) => {
  requireUser(user);
  const b = await body(req);
  const endpoint = str(b, 'endpoint', { min: 10, max: 1000 });
  if (!validEndpoint(env, endpoint)) throw bad('bad_endpoint', 'Неверный адрес подписки');
  const p256dh = str(b.keys ?? {}, 'p256dh', { min: 80, max: 100 }), auth = str(b.keys ?? {}, 'auth', { min: 16, max: 30 });
  const ua = typeof b.ua === 'string' ? b.ua.slice(0, 120) : null;
  // the device belongs to whoever is signed in on it now
  await run(env, `INSERT INTO push_subs (user_id, endpoint, p256dh, auth, ua, created_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, ua = excluded.ua, fails = 0`,
  user.id, endpoint, p256dh, auth, ua, now());
  const c = await one(env, 'SELECT COUNT(*) AS n FROM push_subs WHERE user_id = ?', user.id);
  return { ok: true, devices: c.n };
});

on('DELETE', '/push/subscribe', async ({ req, env, user }) => {
  requireUser(user);
  const b = await body(req);
  await run(env, 'DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?', String(b.endpoint || ''), user.id);
  return { ok: true };
});

/** a test message to every device of the signed-in user */
on('POST', '/push/test', async ({ env, user }) => {
  requireUser(user);
  if (!pushEnabled(env)) throw bad('push_off', 'Уведомления на сервере не настроены');
  return notify(env, [user.id], { title: 'NOEON TOEFL', body: 'Уведомления работают', url: user.role === 'student' ? '#/today' : '#/t/home', tag: 'test' });
});

/** deadline reminders: assignments due within 24 h that the student has not done yet, once per assignment and student */
async function remindDeadlines(env) {
  if (!pushEnabled(env)) return { students: 0 };
  const t = now();
  const rows = await all(env, `SELECT a.id, a.title, a.spec, a.due_at, u.id AS uid FROM assignments a
    JOIN users u ON u.role = 'student' AND (u.id = a.student_id OR (a.group_id IS NOT NULL AND u.group_id = a.group_id))
    WHERE a.due_at > ? AND a.due_at <= ? AND u.id IN (SELECT user_id FROM push_subs)
      AND NOT EXISTS (SELECT 1 FROM push_reminders r WHERE r.assignment_id = a.id AND r.user_id = u.id)
      AND NOT EXISTS (SELECT 1 FROM attempts x WHERE x.assignment_id = a.id AND x.user_id = u.id AND x.finished_at IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM submissions x WHERE x.assignment_id = a.id AND x.user_id = u.id AND x.status != 'draft')
    ORDER BY a.due_at LIMIT 500`, t, t + 864e5);
  const per = new Map();
  for (const r of rows) (per.get(r.uid) || per.set(r.uid, []).get(r.uid)).push(r);
  for (const [uid, list] of per) {
    const first = list[0], sets = new Set(list.map(x => parse(x.spec)?.set || 'a' + x.id));
    const what = sets.size === 1 ? (parse(first.spec)?.setLabel || first.title) : `${list.length} заданий`;
    await notify(env, [uid], { title: 'Скоро срок', body: `${what} — до ${dueText(first.due_at)}`, url: '#/today', tag: 'due' });
    await db(env).batch(list.map(x => db(env).prepare('INSERT OR IGNORE INTO push_reminders (assignment_id, user_id, sent_at) VALUES (?, ?, ?)').bind(x.id, uid, t)));
  }
  return { students: per.size };
}
/** run the reminder pass by hand (teacher; also used by the tests) */
on('POST', '/teacher/push/remind', async ({ env, user }) => { requireTeacher(user); return remindDeadlines(env); });

/* ------------------------------------------------------------------ teacher: groups & students */
on('GET', '/teacher/groups', async ({ env, user }) => {
  requireTeacher(user);
  return { groups: await all(env, `SELECT g.*, (SELECT COUNT(*) FROM users u WHERE u.group_id = g.id) AS students FROM groups g WHERE teacher_id = ? ORDER BY id`, user.id) };
});

on('POST', '/teacher/groups', async ({ req, env, user }) => {
  requireTeacher(user);
  const b = await body(req);
  return { group: await newGroup(env, user.id, str(b, 'name', { min: 1, max: 60 })) };
});

on('PATCH', '/teacher/groups/:id', async ({ req, env, user, params }) => {
  requireTeacher(user);
  const g = await one(env, 'SELECT * FROM groups WHERE id = ? AND teacher_id = ?', Number(params.id), user.id);
  if (!g) throw notFound();
  const b = await body(req);
  const name = b.name != null ? str(b, 'name', { min: 1, max: 60 }) : g.name;
  const active = b.active != null ? (b.active ? 1 : 0) : g.active;
  let code = g.code;
  if (b.new_code) {
    for (let i = 0; i < 5; i++) { const c = inviteCode(); if (!(await one(env, 'SELECT id FROM groups WHERE code = ?', c))) { code = c; break; } }
  }
  await run(env, 'UPDATE groups SET name = ?, active = ?, code = ? WHERE id = ?', name, active, code, g.id);
  return { group: { ...g, name, active, code } };
});

on('GET', '/teacher/students', async ({ env, user }) => {
  requireTeacher(user);
  const rows = await all(env, `SELECT u.id, u.name, u.email, u.group_id, g.name AS group_name, u.target, u.exam_date, u.last_seen_at, u.created_at
    FROM users u LEFT JOIN groups g ON g.id = u.group_id WHERE u.teacher_id = ? ORDER BY u.name`, user.id);
  const ids = rows.map(r => r.id);
  const [sum, pend] = await Promise.all([summariesFor(env, ids),
    inList(env, ids, q => `SELECT user_id, COUNT(*) AS n FROM submissions WHERE user_id IN (${q}) AND status = 'pending' GROUP BY user_id`)]);
  const pending = new Map(pend.map(p => [p.user_id, p.n]));
  const out = rows.map(r => {
    const s = sum.get(r.id);
    return { ...r, forecast: s.forecast, prelim: Object.keys(s.readiness).filter(k => s.readiness[k].status === 'prelim'), overall: s.overall, streak: s.streak, pending: pending.get(r.id) || 0 };
  });
  return { students: out };
});

on('GET', '/teacher/students/:id', async ({ env, user, params }) => {
  requireTeacher(user);
  const sid = Number(params.id);
  if (!(await canSeeStudent(env, user, sid))) throw notFound();
  const s = await one(env, 'SELECT * FROM users WHERE id = ?', sid);
  // everything assigned to this student (personally or through his group) and where he stands: new / in progress / done
  const [summary, submissions, attempts, asg, met] = await Promise.all([
    summaryFor(env, sid), submissionsList(env, 'WHERE s.user_id = ?', sid),
    all(env, 'SELECT id, kind, mode, section, task, route, raw, bands, started_at, finished_at FROM attempts WHERE user_id = ? ORDER BY started_at DESC LIMIT 100', sid),
    all(env, `SELECT a.id, a.title, a.spec, a.due_at, a.created_at, a.group_id, a.student_id FROM assignments a
    WHERE (a.student_id = ? OR (a.group_id IS NOT NULL AND a.group_id = ?))${user.role === 'admin' ? '' : ' AND a.teacher_id = ?'}
    ORDER BY a.created_at DESC LIMIT 200`, ...(user.role === 'admin' ? [sid, s.group_id ?? -1] : [sid, s.group_id ?? -1, user.id])),
    all(env, `SELECT assignment_id AS id, finished_at IS NOT NULL AS done FROM attempts WHERE user_id = ? AND assignment_id IS NOT NULL
      UNION SELECT assignment_id, status != 'draft' FROM submissions WHERE user_id = ? AND assignment_id IS NOT NULL`, sid, sid)]);
  const startedIds = new Set(met.map(r => r.id)), doneIds = new Set(met.filter(r => r.done).map(r => r.id));
  return {
    student: publicUser(s), summary,
    attempts: attempts.map(a => ({ ...a, route: parse(a.route), raw: parse(a.raw), bands: parse(a.bands) })),
    submissions,
    assignments: asg.map(a => ({ ...a, spec: parse(a.spec), status: doneIds.has(a.id) ? 'done' : startedIds.has(a.id) ? 'progress' : 'new' }))
  };
});

/** answer log for a teacher: every item the student worked on, with the student's answers next to the key.
 *  filters: ?attempt=ID | ?section=R&qtype=Factual | ?section=R&task=ctw (any combination); newest first */
on('GET', '/teacher/students/:id/log', async ({ env, user, params, url }) => {
  requireTeacher(user);
  const sid = Number(params.id);
  if (!(await canSeeStudent(env, user, sid))) throw notFound();
  const q = url.searchParams, where = ['a.user_id = ?'], b = [sid];
  const attempt = q.get('attempt'), section = q.get('section'), task = q.get('task'), qtype = q.get('qtype');
  const limit = Math.min(60, Math.max(1, Number(q.get('limit')) || 30)), offset = Math.max(0, Number(q.get('offset')) || 0);
  if (attempt) { where.push('a.id = ?'); b.push(Number(attempt)); }
  if (section) { where.push('r.section = ?'); b.push(section); }
  if (task) { where.push('i.task = ?'); b.push(task); }
  if (qtype) { where.push('r.qtype = ?'); b.push(qtype); }
  // the plain journal is about trainings; a mock's answers open from the mock itself, and a question type shows everything its percentage is made of
  if (!attempt && !qtype && !task) where.push("a.kind != 'mock'");
  // newest (attempt, item) pairs that match the filter, one page; then all their responses
  const pairs = await all(env, `SELECT a.id AS attempt_id, r.item_id, MAX(r.created_at) AS at
    FROM responses r JOIN attempts a ON a.id = r.attempt_id LEFT JOIN items i ON i.id = r.item_id
    WHERE ${where.join(' AND ')} AND r.item_id != '' AND r.correct IS NOT NULL GROUP BY a.id, r.item_id ORDER BY at DESC LIMIT ? OFFSET ?`, ...b, limit, offset);
  const aids = [...new Set(pairs.map(p => p.attempt_id))], iids = new Set(pairs.map(p => p.item_id)), groups = [];
  const [bankItems, atts, resp] = await Promise.all([itemsById(env, [...iids]),
    inList(env, aids, q => `SELECT id, kind, mode, section, task, assignment_id, started_at, finished_at FROM attempts WHERE id IN (${q})`),
    inList(env, aids, q => `SELECT attempt_id, item_id, q, module, qtype, answer, correct, ms FROM responses WHERE attempt_id IN (${q}) ORDER BY module, q`)]);
  const attOf = new Map(atts.map(a => [a.id, a])), rsOf = new Map();
  for (const { attempt_id, item_id, ...r } of resp) { if (!iids.has(item_id)) continue; const k = attempt_id + '|' + item_id; if (!rsOf.has(k)) rsOf.set(k, []); rsOf.get(k).push({ ...r, answer: parse(r.answer) }); }
  for (const p of pairs) {
    const it = bankItems.get(p.item_id);
    if (!it) continue;
    const { status, ...item } = it;
    groups.push({ attempt: attOf.get(p.attempt_id), item, at: p.at, rs: rsOf.get(p.attempt_id + '|' + p.item_id) || [] });
  }
  const st = await one(env, 'SELECT id, name FROM users WHERE id = ?', sid);
  // teacher-graded work (Writing / Speaking) belongs to the same history; sent with the first page only
  const works = !offset && !attempt && !qtype && !task && (!section || section === 'W' || section === 'S')
    ? await submissionsList(env, `WHERE s.user_id = ?${section ? ' AND s.section = ?' : ''}`, ...(section ? [sid, section] : [sid])) : [];
  const subs = works.filter(s => !s.mock);
  return { student: st, filter: { attempt: attempt ? Number(attempt) : null, section, task, qtype }, groups, subs, more: pairs.length === limit };
});

/** one list with everything the student has done, newest first: Writing / Speaking works (with the teacher's check) and finished trainings (checked automatically).
 *  ?filter=all|graded|pending|auto  ?section=R|L|W|S  ?q=text (searches the student's text and the task prompt)  ?limit=&offset= */
on('GET', '/teacher/students/:id/history', async ({ env, user, params, url }) => {
  requireTeacher(user);
  const sid = Number(params.id);
  if (!(await canSeeStudent(env, user, sid))) throw notFound();
  const q = url.searchParams;
  const filter = ['graded', 'pending', 'auto'].includes(q.get('filter')) ? q.get('filter') : 'all';
  const section = ['R', 'L', 'W', 'S'].includes(q.get('section')) ? q.get('section') : null;
  const text = (q.get('q') || '').trim().slice(0, 80);
  const limit = Math.min(60, Math.max(1, Number(q.get('limit')) || 30)), offset = Math.max(0, Number(q.get('offset')) || 0);
  const need = offset + limit + 1;
  const NOT_MOCK = ` AND NOT EXISTS (SELECT 1 FROM attempts ma WHERE ma.id = s.attempt_id AND ma.kind = 'mock')`; // mock tests have their own list

  const subSql = (extra, ...b) => `SELECT s.id, s.section, s.task, s.prompt, s.words, s.status, s.assignment_id, COALESCE(s.submitted_at, s.created_at) AS sent_at,
      r.score, r.comment, r.created_at AS rated_at, r.rater_id, ru.name AS rater, ag.title AS assignment
    FROM submissions s
    LEFT JOIN ratings r ON r.id = (SELECT id FROM ratings WHERE submission_id = s.id AND is_final = 1 ORDER BY created_at DESC LIMIT 1)
    LEFT JOIN users ru ON ru.id = r.rater_id LEFT JOIN assignments ag ON ag.id = s.assignment_id
    WHERE s.user_id = ? AND s.status != 'draft'${NOT_MOCK}${extra}`;
  const subWhere = [], sb = [];
  if (section) { subWhere.push('s.section = ?'); sb.push(section); }
  if (text) { subWhere.push('(s.text LIKE ? OR s.prompt LIKE ? OR s.task LIKE ?)'); sb.push(`%${text}%`, `%${text}%`, `%${text}%`); }
  const subStatus = filter === 'graded' ? ` AND s.status = 'graded'` : filter === 'pending' ? ` AND s.status = 'pending'` : '';
  const wantSubs = filter !== 'auto' && (!section || section === 'W' || section === 'S');
  const wantAtt = (filter === 'all' || filter === 'auto') && !text;

  const subs = wantSubs ? await all(env, subSql(subStatus + (subWhere.length ? ' AND ' + subWhere.join(' AND ') : '')) + ` ORDER BY ${filter === 'graded' ? 'COALESCE(r.created_at, 0)' : 'sent_at'} DESC LIMIT ?`, sid, ...sb, need) : [];
  let atts = [];
  if (wantAtt) {
    atts = await all(env, `SELECT a.id, a.kind, a.mode, a.section, a.task, a.bands, a.finished_at AS sent_at, ag.title AS assignment
      FROM attempts a LEFT JOIN assignments ag ON ag.id = a.assignment_id
      WHERE a.user_id = ? AND a.kind != 'mock' AND a.finished_at IS NOT NULL${section ? ' AND a.section = ?' : ''} ORDER BY a.finished_at DESC LIMIT ?`, ...(section ? [sid, section, need] : [sid, need]));
    if (atts.length) {
      const ids = atts.map(a => a.id);
      const cnt = await all(env, `SELECT attempt_id, COUNT(*) AS n, SUM(correct) AS c FROM responses WHERE attempt_id IN (${ids.map(() => '?').join(',')}) AND correct IS NOT NULL GROUP BY attempt_id`, ...ids);
      const by = Object.fromEntries(cnt.map(c => [c.attempt_id, c]));
      atts = atts.filter(a => by[a.id]?.n).map(a => ({ ...a, bands: parse(a.bands), n: by[a.id]?.n || 0, got: by[a.id]?.c || 0 }));
    }
  }
  const rows = [
    ...subs.map(r => ({ type: 'sub', id: r.id, section: r.section, task: r.task, title: parse(r.prompt)?.title || parse(r.prompt)?.subject || parse(r.prompt)?.course || '', words: r.words,
      at: filter === 'graded' && r.rated_at ? r.rated_at : r.sent_at, sent_at: r.sent_at, status: r.status, score: r.score, comment: (r.comment || '').slice(0, 160), rated_at: r.rated_at,
      rater: r.rater, mine: r.rater_id === user.id, assignment: r.assignment })),
    ...atts.map(a => ({ type: 'att', id: a.id, kind: a.kind, mode: a.mode, section: a.section, task: a.task, at: a.sent_at, n: a.n, got: a.got, bands: a.bands, assignment: a.assignment }))
  ].sort((x, y) => y.at - x.at);
  // tab counters ignore the tab itself but respect the section
  const cs = await all(env, `SELECT s.status, COUNT(*) AS n FROM submissions s WHERE s.user_id = ? AND s.status != 'draft'${NOT_MOCK}${section ? ' AND s.section = ?' : ''} GROUP BY s.status`, ...(section ? [sid, section] : [sid]));
  const ca = await one(env, `SELECT COUNT(*) AS n FROM attempts a WHERE a.user_id = ? AND a.kind != 'mock' AND a.finished_at IS NOT NULL${section ? ' AND a.section = ?' : ''}`, ...(section ? [sid, section] : [sid]));
  const cnt = { graded: cs.find(x => x.status === 'graded')?.n || 0, pending: cs.find(x => x.status === 'pending')?.n || 0, auto: ca?.n || 0 };
  const mocks = (await one(env, `SELECT COUNT(*) AS n FROM attempts WHERE user_id = ? AND kind = 'mock' AND finished_at IS NOT NULL`, sid))?.n || 0;
  const st = await one(env, 'SELECT id, name FROM users WHERE id = ?', sid);
  return { student: st, filter, section, q: text, mocks, counts: { ...cnt, all: cnt.graded + cnt.pending + cnt.auto }, rows: rows.slice(offset, offset + limit), more: rows.length > offset + limit };
});

on('POST', '/teacher/students/:id/reset-password', async ({ env, user, params }) => {
  requireTeacher(user);
  const sid = Number(params.id);
  const s = await one(env, 'SELECT * FROM users WHERE id = ?', sid);
  if (!s || s.role !== 'student' || !(await canSeeStudent(env, user, sid))) throw notFound();
  const temp = tempPassword();
  const h = await hashPassword(temp);
  await run(env, 'UPDATE users SET pass_hash = ?, pass_salt = ?, pass_iter = ?, must_reset = 1 WHERE id = ?', h.hash, h.salt, h.iter, sid);
  await run(env, 'DELETE FROM sessions WHERE user_id = ?', sid);
  return { temp_password: temp };
});

on('GET', '/teacher/settings', async ({ env, user }) => { requireTeacher(user); return { settings: await settingsFor(env, user.id) }; });
on('PUT', '/teacher/settings', async ({ req, env, user }) => {
  requireTeacher(user);
  const b = await body(req);
  const cur = await settingsFor(env, user.id);
  if (b.route_threshold != null) cur.route_threshold = num(b, 'route_threshold', { min: 0.3, max: 0.9 });
  await run(env, 'INSERT INTO settings (teacher_id, data) VALUES (?, ?) ON CONFLICT(teacher_id) DO UPDATE SET data = excluded.data', user.id, JSON.stringify(cur));
  return { settings: cur };
});

/* ------------------------------------------------------------------ assignments */
on('GET', '/teacher/assignments', async ({ env, user }) => {
  requireTeacher(user);
  const rows = await all(env, `SELECT a.*, g.name AS group_name, u.name AS student_name,
      (SELECT COUNT(*) FROM users s WHERE s.role = 'student' AND ((a.group_id IS NOT NULL AND s.group_id = a.group_id) OR (a.student_id IS NOT NULL AND s.id = a.student_id))) AS targets,
      (SELECT COUNT(*) FROM (SELECT user_id FROM attempts WHERE assignment_id = a.id AND finished_at IS NOT NULL
        UNION SELECT user_id FROM submissions WHERE assignment_id = a.id AND status != 'draft')) AS done
    FROM assignments a LEFT JOIN groups g ON g.id = a.group_id LEFT JOIN users u ON u.id = a.student_id
    WHERE a.teacher_id = ? ORDER BY a.created_at DESC LIMIT 100`, user.id);
  return { assignments: rows.map(r => ({ ...r, spec: parse(r.spec) })) };
});
/** full results of one assignment: who did it, every answer, keys and explanations (for discussing mistakes in class) */
on('GET', '/teacher/assignments/:id/results', async ({ env, user, params }) => {
  requireTeacher(user);
  const a = await one(env, `SELECT a.*, g.name AS group_name, u.name AS student_name FROM assignments a LEFT JOIN groups g ON g.id = a.group_id
    LEFT JOIN users u ON u.id = a.student_id WHERE a.id = ? AND a.teacher_id = ?`, Number(params.id), user.id);
  if (!a) throw notFound();
  const students = await all(env, `SELECT id, name FROM users WHERE role = 'student' AND ((? IS NOT NULL AND group_id = ?) OR (? IS NOT NULL AND id = ?)) ORDER BY name`, a.group_id, a.group_id, a.student_id, a.student_id);
  const atts = await all(env, 'SELECT id, user_id, mode, started_at, finished_at FROM attempts WHERE assignment_id = ? ORDER BY id', a.id);
  const rs = await all(env, `SELECT r.attempt_id, r.item_id, r.q, r.qtype, r.answer, r.correct, r.scored, t.user_id FROM responses r JOIN attempts t ON t.id = r.attempt_id
    WHERE t.assignment_id = ? AND r.item_id IS NOT NULL ORDER BY r.id`, a.id);
  const subs = await all(env, `SELECT s.id, s.user_id, s.section, s.task, s.status, s.words, s.parts, s.submitted_at, s.prompt,
    (SELECT score FROM ratings r WHERE r.submission_id = s.id AND r.is_final = 1 ORDER BY r.created_at DESC LIMIT 1) AS score
    FROM submissions s WHERE s.assignment_id = ? AND s.status != 'draft' ORDER BY s.id`, a.id);
  const items = {};
  for (const [id, it] of await itemsById(env, rs.map(r => r.item_id))) items[id] = { id, task: it.task, level: it.level, body: it.body, key: it.key, explain: it.explain, qtypes: it.qtypes };
  const per = Object.fromEntries(students.map(s => [s.id, { id: s.id, name: s.name, attempts: 0, finished: false, n: 0, got: 0, subs: [] }]));
  for (const t of atts) { const p = per[t.user_id]; if (p) { p.attempts++; if (t.finished_at) p.finished = true; } }
  for (const r of rs) { const p = per[r.user_id]; if (p && r.correct != null && r.scored) { p.n++; p.got += r.correct; } }
  for (const x of subs) { const p = per[x.user_id]; if (p) p.subs.push({ id: x.id, task: x.task, section: x.section, status: x.status, score: x.score, words: x.words, title: parse(x.prompt)?.title || parse(x.prompt)?.subject || '' }); }
  return {
    assignment: { ...a, spec: parse(a.spec) }, students: Object.values(per), items,
    responses: rs.map(r => ({ user_id: r.user_id, item_id: r.item_id, q: r.q, answer: parse(r.answer), correct: r.correct }))
  };
});
on('DELETE', '/teacher/assignments/:id', async ({ env, user, params }) => {
  requireTeacher(user);
  const a = await one(env, 'SELECT id FROM assignments WHERE id = ? AND teacher_id = ?', Number(params.id), user.id);
  if (!a) throw notFound();
  await run(env, 'UPDATE attempts SET assignment_id = NULL WHERE assignment_id = ?', a.id);
  await run(env, 'UPDATE submissions SET assignment_id = NULL WHERE assignment_id = ?', a.id);
  await run(env, 'DELETE FROM assignments WHERE id = ?', a.id);
  return { ok: true };
});
/** change the deadline of one assignment (`/:id`) or of several at once (`ids`, e.g. every task of a set); `due_at: null` removes it */
async function setDue(env, user, ids, b) {
  if (!('due_at' in b)) throw bad('missing_due_at', 'Не указан срок');
  const due = b.due_at === null ? null : num(b, 'due_at', { min: 0 });
  const mine = (await inList(env, ids, q => `SELECT id, teacher_id FROM assignments WHERE id IN (${q})`)).filter(a => a.teacher_id === user.id).map(a => a.id);
  if (mine.length !== ids.length) throw notFound();
  await db(env).batch(ids.map(id => db(env).prepare('UPDATE assignments SET due_at = ? WHERE id = ?').bind(due, id)));
  return { ok: true, due_at: due, ids };
}
on('PATCH', '/teacher/assignments/:id', async ({ req, env, user, params }) => {
  requireTeacher(user);
  return setDue(env, user, [Number(params.id)], await body(req));
});
on('PATCH', '/teacher/assignments', async ({ req, env, user }) => {
  requireTeacher(user);
  const b = await body(req);
  if (!Array.isArray(b.ids) || b.ids.length < 1 || b.ids.length > 20 || !b.ids.every(Number.isInteger)) throw bad('ids', 'Нужен список назначений (1–20)');
  return setDue(env, user, [...new Set(b.ids)], b);
});
on('POST', '/teacher/assignments', async ({ req, env, user, later }) => {
  requireTeacher(user);
  const b = await body(req);
  /* one request may carry several tasks: `items: [{title, spec}]` → one assignment row per task, all with the same
     target and deadline; when there is more than one they share spec.set / spec.setLabel so the teacher's list can group them */
  let list;
  if (Array.isArray(b.items)) {
    if (b.items.length < 1 || b.items.length > 20) throw bad('items', 'В одном назначении — от 1 до 20 заданий');
    list = b.items.map(it => {
      const title = str(it ?? {}, 'title', { min: 1, max: 120 });
      if (!it.spec || typeof it.spec !== 'object' || Array.isArray(it.spec)) throw bad('missing_spec');
      return { title, spec: it.spec };
    });
  } else {
    const title = str(b, 'title', { min: 1, max: 120 });
    const spec = b.spec && typeof b.spec === 'object' ? b.spec : null;
    if (!spec) throw bad('missing_spec');
    list = [{ title, spec }];
  }
  const gid = b.group_id != null ? Number(b.group_id) : null, sid = b.student_id != null ? Number(b.student_id) : null;
  if (!gid === !sid) throw bad('target', 'Укажите группу или ученика');
  if (gid && !(await one(env, 'SELECT id FROM groups WHERE id = ? AND teacher_id = ?', gid, user.id))) throw notFound();
  if (sid && !(await canSeeStudent(env, user, sid))) throw notFound();
  const due = b.due_at != null ? num(b, 'due_at', { min: 0 }) : null;
  const set = list.length > 1 ? now().toString(36) + Math.random().toString(36).slice(2, 6) : null;
  const setLabel = set ? (typeof b.set_label === 'string' && b.set_label.trim() ? b.set_label.trim().slice(0, 120) : `Набор: ${list.length} заданий`) : null;
  const ids = [];
  for (const { title, spec } of list) {
    const r = await run(env, 'INSERT INTO assignments (teacher_id, group_id, student_id, title, spec, due_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      user.id, gid, sid, title, JSON.stringify(set ? { ...spec, set, setLabel } : spec), due, now());
    ids.push(r.meta.last_row_id);
  }
  const studs = (await all(env, `SELECT id FROM users WHERE role = 'student' AND ${gid ? 'group_id = ?' : 'id = ?'}`, gid || sid)).map(x => x.id);
  const what = list.length > 1 ? setLabel : list[0].title;
  later(notify(env, studs, { title: list.length > 1 ? 'Новые задания от учителя' : 'Новое задание от учителя', body: what + (due ? ` · до ${dueText(due)}` : ''), url: '#/today', tag: 'asg-' + ids[0] }));
  return { id: ids[0], ids };
});

/* ------------------------------------------------------------------ practice stats */
/** level for adaptive practice, from the student's LAST THREE completed items of this task (evidence.js); no history → B */
const autoLevel = async (env, uid, task) => (await derivedFor(env, uid)).levels[task] || 'B';

on('GET', '/me/stats', async ({ env, user, url }) => {
  requireUser(user);
  const uid = url.searchParams.get('user') ? Number(url.searchParams.get('user')) : user.id;
  if (!(await canSeeStudent(env, user, uid))) throw notFound();
  const section = url.searchParams.get('section') || 'R';
  const [d, bank] = await Promise.all([derivedFor(env, uid), all(env, `SELECT task, COUNT(*) AS n FROM items WHERE section = ? AND status = 'active' GROUP BY task`, section)]);
  const st = d.stats[section] || { tasks: {}, types: {}, done: {} };
  const levels = {};
  for (const t of TASKS[section] || []) if (!LINEAR.has(t)) levels[t] = d.levels[t] || 'B';
  return { ...st, levels, bank: Object.fromEntries(bank.map(r => [r.task, r.n])) };
});

/** mistakes to repeat: (item, question) pairs whose latest answer was wrong */
on('GET', '/me/mistakes', async ({ env, user, url }) => {
  requireUser(user);
  const section = url.searchParams.get('section') || 'R', task = url.searchParams.get('task');
  const rows = ((await derivedFor(env, user.id)).mistakes[section] || []).filter(m => !task || m[1] === task).slice(0, 300)
    .map(([item_id, t, q, qtype]) => ({ item_id, task: t, q, qtype }));
  const byItem = {};
  for (const r of rows) (byItem[r.item_id] ||= { item_id: r.item_id, task: r.task, qs: [], types: [] }).qs.push(r.q), byItem[r.item_id].types.push(r.qtype);
  return { count: rows.length, items: Object.values(byItem) };
});

/* ------------------------------------------------------------------ items */
const publicItem = it => ({ id: it.id, section: it.section, task: it.task, level: it.level, body: parse(it.body), qtypes: parse(it.qtypes) });

/** items the student has already met (answered in any attempt, or submitted for teacher review) — never served again */
const SEEN = `SELECT r.item_id FROM responses r JOIN attempts a ON a.id = r.attempt_id WHERE a.user_id = ? AND r.item_id != ''
  UNION SELECT item_id FROM submissions WHERE user_id = ? AND item_id IS NOT NULL AND item_id != ''`;
/** Only Reading and Listening are adaptive in TOEFL. Writing is linear: Build a Sentence always comes as one mixed set, 3 easy, 4 medium and
 *  3 hard per ten in random order, the same for everybody. */
const LINEAR = new Set(['bas']);
const shuffled = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function levelMix(n) {
  const out = [];
  // each ten starts with one of every level, so a short set is mixed too
  while (out.length < n) out.push(...shuffled(['A', 'B', 'C']), ...shuffled(['A', 'A', 'B', 'B', 'B', 'C', 'C']));
  return out.slice(0, n);
}
const LEVEL_ORDER = { A: ['A', 'B', 'C'], B: ['B', 'A', 'C'], C: ['C', 'B', 'A'] };

on('GET', '/items', async ({ env, user, url }) => {
  requireUser(user);
  const section = url.searchParams.get('section'), task = url.searchParams.get('task'), level = url.searchParams.get('level');
  const limit = Math.min(20, Math.max(1, Number(url.searchParams.get('limit') || 5)));
  const teacher = user.role === 'admin' || user.role === 'teacher';
  const where = [url.searchParams.get('bank') === 'test' && teacher ? `status IN ('active','pretest')` : `status = 'active'`], b = [];
  if (section) { where.push('section = ?'); b.push(section); }
  if (task) { where.push('task = ?'); b.push(task); }
  if (!teacher) { where.push(`id NOT IN (${SEEN})`); b.push(user.id, user.id); } // every task is new to the student, always
  const qtype = url.searchParams.get('qtype');
  if (qtype) { where.push('qtypes LIKE ?'); b.push('%"' + qtype.replace(/[%_"]/g, '') + '"%'); }
  const exclude = (url.searchParams.get('exclude') || '').split(',').filter(Boolean).slice(0, 50);
  if (exclude.length) { where.push(`id NOT IN (${exclude.map(() => '?').join(',')})`); b.push(...exclude); }
  let lv = level, order = [level || null];
  if (lv === 'auto' && LINEAR.has(task)) {
    const mix = levelMix(limit), rows = [];
    // in the Official Guide tests the sentence to build is a question in about six cases out of ten
    const asks = task === 'bas' ? ` AND body LIKE '%?"],"chunks"%'` : '';
    const take = async (l, n, q = '') => {
      if (n < 1) return;
      const got = rows.map(r => r.id);
      rows.push(...await all(env, `SELECT * FROM items WHERE ${where.join(' AND ')}${l ? ' AND level = ?' : ''}${q}${got.length ? ` AND id NOT IN (${got.map(() => '?').join(',')})` : ''}
        ORDER BY RANDOM() LIMIT ${n}`, ...b, ...(l ? [l] : []), ...got));
    };
    for (const l of ['A', 'B', 'C']) {
      const n = mix.filter(x => x === l).length, had = rows.length;
      if (asks) await take(l, Math.round(n * 0.6), asks);
      await take(l, n - (rows.length - had), asks && asks.replace('LIKE', 'NOT LIKE'));
    }
    await take(null, limit - rows.length); // a level has run out of new sentences: the others fill the set
    return { items: shuffled(rows).map(publicItem), level: null };
  }
  if (lv === 'auto') { lv = await autoLevel(env, user.id, task); order = LEVEL_ORDER[lv]; } // own level first; when its fresh tasks run out, the nearest level
  const rows = [];
  for (const l of order) {
    if (rows.length >= limit) break;
    const w = [...where], bb = [...b];
    if (l) { w.push('level = ?'); bb.push(l); }
    if (rows.length) { w.push(`id NOT IN (${rows.map(() => '?').join(',')})`); bb.push(...rows.map(r => r.id)); }
    rows.push(...await all(env, `SELECT * FROM items WHERE ${w.join(' AND ')} ORDER BY RANDOM() LIMIT ${limit - rows.length}`, ...bb));
  }
  return { items: rows.map(publicItem), level: lv || null };
});

on('GET', '/items/:id', async ({ env, user, params }) => {
  requireUser(user);
  const it = await one(env, `SELECT * FROM items WHERE id = ? AND status != 'retired'`, params.id);
  if (!it || (user.role === 'student' && it.status !== 'active')) throw notFound(); // mock tests are opened only through the mock
  return { item: publicItem(it) };
});

/** learn mode: check one answer and reveal its key + explanation */
on('POST', '/items/:id/check', async ({ req, env, user, params }) => {
  requireUser(user);
  const it = await one(env, 'SELECT * FROM items WHERE id = ?', params.id);
  if (!it || (user.role === 'student' && it.status !== 'active')) throw notFound(); // never the key of a mock test
  const b = await body(req);
  const q = Number(b.q || 0), key = parse(it.key), ex = parse(it.explain);
  return { correct: grade(it.task, key, q, b.answer), key: Array.isArray(key) ? key[q] : key, explain: Array.isArray(ex) ? ex[q] : ex };
});

on('POST', '/teacher/items', async ({ req, env, user }) => {
  requireTeacher(user);
  const b = await body(req);
  const list = Array.isArray(b.items) ? b.items : null;
  if (!list || !list.length || list.length > 500) throw bad('items', 'Нужен массив items (1–500)');
  const errors = [];
  const stmts = [];
  list.forEach((it, i) => {
    const e = [];
    if (!it.id || typeof it.id !== 'string' || it.id.length > 40) e.push('id');
    if (!TASKS[it.section]) e.push('section');
    else if (!TASKS[it.section].includes(it.task)) e.push('task');
    if (!['A', 'B', 'C'].includes(it.level)) e.push('level');
    if (!it.body || typeof it.body !== 'object') e.push('body');
    if (e.length) { errors.push({ index: i, id: it.id, fields: e }); return; }
    const bval = it.b ?? { A: -1, B: 0, C: 1 }[it.level];
    stmts.push(db(env).prepare(`INSERT INTO items (id, section, task, level, body, key, explain, qtypes, b, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET section = excluded.section, task = excluded.task, level = excluded.level, body = excluded.body,
        key = excluded.key, explain = excluded.explain, qtypes = excluded.qtypes, status = excluded.status, updated_at = excluded.updated_at`)
      .bind(it.id, it.section, it.task, it.level, JSON.stringify(it.body), it.key == null ? null : JSON.stringify(it.key),
        it.explain == null ? null : JSON.stringify(it.explain), it.qtypes == null ? null : JSON.stringify(it.qtypes),
        bval, it.status || 'active', now(), now()));
  });
  if (errors.length) throw Object.assign(bad('invalid_items', 'Есть ошибки в заданиях'), { details: errors });
  await db(env).batch(stmts);
  return { imported: stmts.length };
});

on('GET', '/teacher/items/stats', async ({ env, user }) => {
  requireTeacher(user);
  const rows = await all(env, `SELECT i.section, i.task, i.level, COUNT(*) AS n,
      SUM(CASE WHEN COALESCE(st.n, 0) >= 30 THEN 1 ELSE 0 END) AS calibrated
    FROM items i LEFT JOIN item_stats st ON st.item_id = i.id WHERE i.status != 'retired' GROUP BY i.section, i.task, i.level`);
  return { stats: rows };
});

/** calibration: difficulty / discrimination of bank items from the first answers of students */
async function calibrationRows(env) {
  const items = (await all(env, `SELECT id, section, task, level, status, key, cal_b, cal_level FROM items
    WHERE status != 'retired' AND (section IN ('R','L') OR task = 'bas')`)).map(i => ({ ...i, key: parse(i.key) }));
  const rows = (await all(env, `SELECT u, item, q, c, a FROM (
      SELECT at.user_id AS u, r.item_id AS item, r.q AS q, r.correct AS c, r.answer AS a,
             ROW_NUMBER() OVER (PARTITION BY at.user_id, r.item_id, r.q ORDER BY r.id) AS rn
      FROM responses r JOIN attempts at ON at.id = r.attempt_id JOIN users us ON us.id = at.user_id
      WHERE us.role = 'student' AND r.correct IS NOT NULL AND r.item_id IS NOT NULL AND r.item_id != '') WHERE rn = 1`)).map(r => ({ ...r, a: parse(r.a) }));
  const byId = new Map(items.map(i => [i.id, i]));
  return calibrate(rows, items).map(x => ({ ...x, cal_level: byId.get(x.id).cal_level }));
}
on('GET', '/teacher/calibration', async ({ env, user, url }) => {
  requireTeacher(user);
  const all_ = await calibrationRows(env), task = url.searchParams.get('task');
  const withData = all_.filter(x => x.n > 0 && (!task || x.task === task));
  const ready = all_.filter(x => x.rec);
  return {
    min_n: MIN_N, total: all_.length, with_data: all_.filter(x => x.n > 0).length, ready: ready.length,
    to_move: ready.filter(x => x.rec !== x.level).length, flagged: ready.filter(x => x.flags.length).length,
    items: withData.sort((a, b) => (b.flags.length - a.flags.length) || ((a.rec !== a.level) === (b.rec !== b.level) ? b.n - a.n : (a.rec !== a.level ? -1 : 1))).slice(0, 300)
  };
});
/** apply the recommended level (and store the estimated b): for the given ids, or every item with enough data */
on('POST', '/teacher/calibration/apply', async ({ req, env, user }) => {
  requireTeacher(user);
  const b = await body(req);
  const ids = Array.isArray(b.ids) ? new Set(b.ids.map(String)) : null;
  const list = (await calibrationRows(env)).filter(x => x.rec && (!ids || ids.has(x.id)));
  let moved = 0;
  const stmts = [];
  for (const x of list) {
    const lvl = b.levels === false ? x.level : x.rec;
    if (lvl !== x.level) moved++;
    stmts.push(db(env).prepare('UPDATE items SET cal_b = ?, cal_n = ?, cal_level = ?, level = ?, b = ?, updated_at = ? WHERE id = ?').bind(x.b, x.n, lvl, lvl, x.b, now(), x.id));
  }
  for (let i = 0; i < stmts.length; i += 100) await db(env).batch(stmts.slice(i, i + 100));
  return { updated: list.length, moved };
});

/** bank browser: list with status, calibration counters and a short preview */
on('GET', '/teacher/items', async ({ env, user, url }) => {
  requireTeacher(user);
  const p = url.searchParams, where = [], b = [];
  for (const k of ['section', 'task', 'level', 'status']) if (p.get(k)) { where.push(`i.${k} = ?`); b.push(p.get(k)); }
  const q = (p.get('q') || '').trim().slice(0, 60);
  if (q) { where.push('(i.id LIKE ? OR i.body LIKE ?)'); b.push('%' + q.replace(/[%_]/g, '') + '%', '%' + q.replace(/[%_"\\]/g, '') + '%'); }
  const lim = Math.min(300, Math.max(1, Number(p.get('limit') || 100))), off = Math.max(0, Number(p.get('offset') || 0));
  const rows = await all(env, `SELECT i.id, i.section, i.task, i.level, i.status, i.qtypes, i.b, substr(i.body, 1, 220) AS head, COALESCE(st.n, 0) AS n, COALESCE(st.correct, 0) AS got
    FROM items i LEFT JOIN item_stats st ON st.item_id = i.id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY i.section, i.task, i.id LIMIT ? OFFSET ?`, ...b, lim, off);
  const total = await one(env, `SELECT COUNT(*) AS n FROM items i ${where.length ? 'WHERE ' + where.join(' AND ') : ''}`, ...b);
  return { total: total.n, items: rows.map(r => ({ ...r, qtypes: parse(r.qtypes) })) };
});
on('GET', '/teacher/items/:id', async ({ env, user, params }) => {
  requireTeacher(user);
  const it = await one(env, 'SELECT * FROM items WHERE id = ?', params.id);
  if (!it) throw notFound();
  const st = await one(env, 'SELECT n, correct FROM item_stats WHERE item_id = ?', it.id);
  return { item: { id: it.id, section: it.section, task: it.task, level: it.level, status: it.status, b: it.b, body: parse(it.body), key: parse(it.key), explain: parse(it.explain), qtypes: parse(it.qtypes) }, stats: st || { n: 0, correct: 0 } };
});
on('PATCH', '/teacher/items/:id', async ({ req, env, user, params }) => {
  requireTeacher(user);
  const b = await body(req);
  if (!['draft', 'active', 'pretest', 'retired'].includes(b.status)) throw bad('status');
  const r = await run(env, 'UPDATE items SET status = ?, updated_at = ? WHERE id = ?', b.status, now(), params.id);
  if (!r.meta.changes) throw notFound();
  return { ok: true };
});

/* ------------------------------------------------------------------ attempts */
/* ------------------------------------------------------------------ full mock tests */
const MOCK_PARTS = { 'R:M1': ['R', 'M1'], 'R:lower': ['R', 'lower'], 'R:upper': ['R', 'upper'], 'L:M1': ['L', 'M1'], 'L:lower': ['L', 'lower'], 'L:upper': ['L', 'upper'],
  'W:bas': ['W', 'bas'], 'W:eml': ['W', 'eml'], 'W:dsc': ['W', 'dsc'], 'S:lrp': ['S', 'lrp'], 'S:int': ['S', 'int'] };

/** mocks a student may take: only those the teacher assigned (to them or to their group); teachers see all */
async function mockAssignments(env, user) {
  const [rows, fin] = await Promise.all([
    all(env, `SELECT a.id, a.title, a.spec, a.due_at FROM assignments a
      WHERE a.student_id = ? OR (a.group_id IS NOT NULL AND a.group_id = ?) ORDER BY a.id DESC`, user.id, user.group_id ?? -1),
    all(env, `SELECT assignment_id AS id FROM attempts WHERE user_id = ? AND kind = 'mock' AND finished_at IS NOT NULL AND assignment_id IS NOT NULL`, user.id)]);
  const done = new Set(fin.map(r => r.id));
  return rows.map(r => ({ ...r, spec: parse(r.spec), done: done.has(r.id) })).filter(r => r.spec && r.spec.section === 'M');
}

on('GET', '/mocks', async ({ env, user }) => {
  requireUser(user);
  const rows = await all(env, 'SELECT id, title FROM mocks ORDER BY length(id), id');
  if (user.role !== 'student') return { mocks: rows };
  const mine = await mockAssignments(env, user), out = [];
  for (const a of mine) { const m = rows.find(r => r.id === a.spec.task); if (m) out.push({ ...m, assignment_id: a.id, due_at: a.due_at, done: a.done }); }
  return { mocks: out };
});

/** items of one part of a mock, in the defined order, without keys (the mock keeps them out of practice) */
on('GET', '/mocks/:id/part', async ({ env, user, params, url }) => {
  requireUser(user);
  if (user.role === 'student' && !(await mockAssignments(env, user)).some(a => a.spec.task === params.id)) throw forbidden();
  const spec = MOCK_PARTS[url.searchParams.get('part')];
  if (!spec) throw bad('bad_part');
  const m = await one(env, 'SELECT def FROM mocks WHERE id = ?', params.id);
  if (!m) throw notFound();
  const def = parse(m.def);
  let ids = def[spec[0]][spec[1]];
  if (!Array.isArray(ids)) ids = [ids];
  const by = await itemsById(env, ids);
  return { items: ids.map(id => by.get(id)).filter(Boolean).map(({ id, section, task, level, body, qtypes }) => ({ id, section, task, level, body, qtypes })) };
});

/** teacher's overview: what is inside every mock and who has it */
const mockIds = def => [...new Set(Object.values(def).flatMap(s => Object.values(s)).flat())];
async function mockGiven(env, user, only) {
  const rows = await all(env, `SELECT a.id, a.due_at, json_extract(a.spec, '$.task') AS task, g.name AS group_name, u.name AS student_name,
      (SELECT COUNT(DISTINCT t.user_id) FROM attempts t WHERE t.assignment_id = a.id AND t.finished_at IS NOT NULL) AS done
    FROM assignments a LEFT JOIN groups g ON g.id = a.group_id LEFT JOIN users u ON u.id = a.student_id
    WHERE a.teacher_id = ? AND json_extract(a.spec, '$.section') = 'M' ORDER BY a.id DESC`, user.id);
  return rows.filter(r => !only || r.task === only).map(r => ({ id: r.id, task: r.task, to: r.student_name || r.group_name || '—', group: !r.student_name, due_at: r.due_at, done: r.done }));
}
on('GET', '/teacher/mocks', async ({ env, user }) => {
  requireTeacher(user);
  const mocks = (await all(env, 'SELECT id, title, def FROM mocks ORDER BY length(id), id')).map(m => ({ id: m.id, title: m.title, def: parse(m.def) }));
  const themed = m => mockIds({ R: m.def.R, W: { a: m.def.W.eml, b: m.def.W.dsc }, S: m.def.S }).filter(id => /-(RAP|EML|DSC|LRP|INT)-/.test(id));
  const rows = await inList(env, [...new Set(mocks.flatMap(themed))], q => `SELECT id, task, COALESCE(json_extract(body, '$.title'), json_extract(body, '$.subject'), json_extract(body, '$.course')) AS title FROM items WHERE id IN (${q})`);
  const by = new Map(rows.map(r => [r.id, r])), given = await mockGiven(env, user);
  return { mocks: mocks.map(m => ({ id: m.id, title: m.title, tasks: mockIds(m.def).length, topics: themed(m).map(id => by.get(id)).filter(Boolean).map(r => ({ task: r.task, title: r.title })), given: given.filter(g => g.task === m.id) })) };
});
/** the whole mock with keys and explanations: the teacher reads it before assigning */
on('GET', '/teacher/mocks/:id', async ({ env, user, params }) => {
  requireTeacher(user);
  const m = await one(env, 'SELECT id, title, def FROM mocks WHERE id = ?', params.id);
  if (!m) throw notFound();
  const def = parse(m.def), items = {};
  for (const it of await inList(env, mockIds(def), q => `SELECT id, section, task, level, body, key, explain, qtypes FROM items WHERE id IN (${q})`))
    items[it.id] = { ...it, body: parse(it.body), key: parse(it.key), explain: parse(it.explain), qtypes: parse(it.qtypes) };
  return { mock: { id: m.id, title: m.title, def }, items, given: await mockGiven(env, user, m.id) };
});

/** closed recording of a mock (R2 closed/<mock>/<file>): teachers, and students who have this mock assigned */
on('GET', '/mocks/:id/audio/:file', async ({ env, user, params }) => {
  requireUser(user);
  if (!/^T\d+$/.test(params.id) || !/^[A-Z0-9-]+\.mp3$/.test(params.file)) throw notFound();
  if (user.role === 'student' && !(await mockAssignments(env, user)).some(a => a.spec.task === params.id)) throw forbidden();
  const obj = await env.AUDIO.get(`closed/${params.id}/${params.file}`);
  if (!obj) throw notFound();
  return new Response(obj.body, { headers: { 'Content-Type': 'audio/mpeg', 'Content-Length': String(obj.size), 'Cache-Control': 'private, max-age=3600' } });
});

/** result of a mock attempt: R/L bands from the attempt, W/S from teacher ratings once they exist */
on('GET', '/attempts/:id/summary', async ({ env, user, params }) => {
  requireUser(user);
  const a = await one(env, 'SELECT * FROM attempts WHERE id = ?', Number(params.id));
  if (!a || !(await canSeeStudent(env, user, a.user_id))) throw notFound();
  const m = a.kind === 'mock' && a.task ? await one(env, 'SELECT title FROM mocks WHERE id = ?', a.task) : null;
  const st = user.id !== a.user_id ? await one(env, 'SELECT id, name FROM users WHERE id = ?', a.user_id) : null;
  return { ...(await attemptSummary(env, a)), title: m?.title || null, student: st };
});

/** every full mock of one person, newest first, with the bands of all four sections (Writing / Speaking once the teacher has checked them) */
async function mocksOf(env, uid) {
  const rows = await all(env, `SELECT a.*, m.title FROM attempts a LEFT JOIN mocks m ON m.id = a.task WHERE a.user_id = ? AND a.kind = 'mock'
      AND (a.finished_at IS NOT NULL OR EXISTS (SELECT 1 FROM responses r WHERE r.attempt_id = a.id) OR EXISTS (SELECT 1 FROM submissions s WHERE s.attempt_id = a.id AND s.status != 'draft'))
    ORDER BY a.started_at DESC, a.id DESC LIMIT 60`, uid);
  const out = [], met = new Set(), data = await attemptsData(env, rows.map(a => a.id));
  for (const a of rows.reverse()) { // oldest first: a later run of the same mock has familiar tasks
    const s = attemptSummaryOf(a, data);
    out.unshift({ id: a.id, task: a.task, title: a.title || 'Mock test ' + String(a.task || '').replace(/^T/, ''), at: a.finished_at || a.started_at, finished: !!a.finished_at, repeat: met.has(a.task), route: s.route, bands: s.bands, modules: s.modules, W: s.W, S: s.S });
    met.add(a.task);
  }
  return out;
}
on('GET', '/me/mocks', async ({ env, user }) => { requireUser(user); return { mocks: await mocksOf(env, user.id) }; });
on('GET', '/teacher/students/:id/mocks', async ({ env, user, params }) => {
  requireTeacher(user);
  const sid = Number(params.id);
  if (!(await canSeeStudent(env, user, sid))) throw notFound();
  return { student: await one(env, 'SELECT id, name FROM users WHERE id = ?', sid), mocks: await mocksOf(env, sid) };
});

const attemptSummary = async (env, a) => attemptSummaryOf(a, await attemptsData(env, [a.id]));
/** graded answers and works of several attempts, in two queries */
async function attemptsData(env, ids) {
  const [secs, subs] = await Promise.all([
    inList(env, ids, q => `SELECT attempt_id, section, module, COUNT(*) AS n, SUM(correct) AS got FROM responses WHERE attempt_id IN (${q}) AND correct IS NOT NULL GROUP BY attempt_id, section, module`),
    inList(env, ids, q => `SELECT s.attempt_id, s.id, s.section, s.task, s.status, s.item_id,
        (SELECT score FROM ratings r WHERE r.submission_id = s.id AND r.is_final = 1 ORDER BY id DESC LIMIT 1) AS score,
        (SELECT parts FROM ratings r WHERE r.submission_id = s.id AND r.is_final = 1 ORDER BY id DESC LIMIT 1) AS parts
      FROM submissions s WHERE s.attempt_id IN (${q}) ORDER BY s.id`)]);
  return { secs, subs };
}
function attemptSummaryOf(a, data) {
  const secs = data.secs.filter(x => x.attempt_id === a.id), subs = data.subs.filter(x => x.attempt_id === a.id);
  const bands = parse(a.bands) || {};
  const route = parse(a.route) || {};
  const bas = secs.filter(x => x.section === 'W').reduce((t, x) => ({ got: t.got + (x.got || 0), n: t.n + x.n }), { got: 0, n: 0 });
  const eml = subs.find(x => x.task === 'eml'), dsc = subs.find(x => x.task === 'dsc'), lrp = subs.find(x => x.task === 'lrp'), int = subs.find(x => x.task === 'int');
  const W = { bas, eml: eml && { id: eml.id, status: eml.status, score: eml.score }, dsc: dsc && { id: dsc.id, status: dsc.status, score: dsc.score } };
  if (bas.n && eml?.score != null && dsc?.score != null) { W.raw = bas.got + eml.score + dsc.score; W.band = bandWS(W.raw, 20); bands.W = W.band; }
  const sum = x => { const p = parse(x?.parts); return Array.isArray(p) ? p.reduce((t, v) => t + Number(v), 0) : x?.score != null ? x.score : null; };
  const S = { lrp: lrp && { id: lrp.id, status: lrp.status, score: lrp.score }, int: int && { id: int.id, status: int.status, score: int.score } };
  if (lrp?.score != null && int?.score != null) {
    S.raw = (parse(lrp.parts) ? sum(lrp) : lrp.score * 7) + (parse(int.parts) ? sum(int) : int.score * 4);
    S.band = bandWS(S.raw, 55); bands.S = S.band;
  }
  const all4 = ['R', 'L', 'W', 'S'].map(k => bands[k]);
  delete bands.overall; // finish() stores a partial overall (R and L only): the full one needs all four sections
  if (all4.every(x => x != null)) bands.overall = overall(all4);
  const modules = {};
  for (const x of secs) if (x.section === 'R' || x.section === 'L') (modules[x.section] ||= {})[x.module] = { got: x.got || 0, of: x.n };
  return { attempt: { id: a.id, kind: a.kind, task: a.task, started_at: a.started_at, finished_at: a.finished_at }, route, bands, modules, W, S };
}

async function ownAttempt(env, user, id) {
  const a = await one(env, 'SELECT * FROM attempts WHERE id = ?', Number(id));
  if (!a || a.user_id !== user.id) throw notFound();
  return a;
}

on('POST', '/attempts', async ({ req, env, user }) => {
  requireUser(user);
  const b = await body(req);
  const kind = b.kind || 'practice', mode = b.mode || 'learn';
  if (!['practice', 'module', 'section', 'mock', 'diagnostic'].includes(kind)) throw bad('bad_kind');
  if (!['learn', 'timed', 'mistakes', 'exam'].includes(mode)) throw bad('bad_mode');
  const section = b.section ?? null;
  if (section && !TASKS[section]) throw bad('bad_section');
  if (kind === 'mock' && user.role === 'student') {
    const a = (await mockAssignments(env, user)).find(x => x.id === Number(b.assignment_id) && x.spec.task === b.task);
    if (!a) throw forbidden();
    if (a.done) throw bad('mock_done', 'Этот пробник уже пройден. Новое назначение даёт только учитель.');
  }
  const st = await settingsFor(env, teacherOf(user));
  const r = await run(env, `INSERT INTO attempts (user_id, kind, mode, section, task, assignment_id, threshold, started_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, user.id, kind, mode, section, b.task ?? null, b.assignment_id ?? null, st.route_threshold, now());
  return { id: r.meta.last_row_id, threshold: st.route_threshold };
});

/** Listening: the last explain element is the transcript (shown only after answering) */
const transcriptOf = (task, key, ex) => (task && task[0] === 'l' && Array.isArray(ex) && Array.isArray(key) && ex.length > key.length) ? ex[ex.length - 1] : undefined;

on('POST', '/attempts/:id/responses', async ({ req, env, user, params }) => {
  requireUser(user);
  const a = await ownAttempt(env, user, params.id);
  if (a.finished_at) throw bad('finished', 'Попытка уже завершена');
  const b = await body(req);
  const list = Array.isArray(b.responses) ? b.responses : null;
  if (!list || list.length > 200) throw bad('responses');
  const keys = await itemsById(env, list.map(x => x.item_id).filter(x => typeof x === 'string'));
  const stmts = [];
  const results = [];
  const reveal = a.mode === 'learn' || a.mode === 'mistakes';
  let graded = 0;
  for (const x of list) {
    const itemId = typeof x.item_id === 'string' ? x.item_id : '';
    const q = Number(x.q || 0), module = Number(x.module || 1) === 2 ? 2 : 1;
    let section = TASKS[x.section] ? x.section : (a.section || '');
    let qtype = x.qtype ?? null;
    let correct = null;
    if (itemId) {
      const k = keys.get(itemId);
      if (k) {
        section = k.section;
        if (Array.isArray(k.qtypes) && k.qtypes[q]) qtype = k.qtypes[q];
        correct = grade(k.task, k.key, q, x.answer);
        if (reveal && !(k.status === 'pretest' && user.role === 'student')) results.push({ item_id: itemId, q, correct, key: Array.isArray(k.key) ? k.key[q] : k.key, explain: Array.isArray(k.explain) ? k.explain[q] : k.explain, transcript: transcriptOf(k.task, k.key, k.explain) });
      }
    }
    if (!itemId && correct == null && (x.correct === 0 || x.correct === 1 || x.correct === true || x.correct === false)) correct = x.correct ? 1 : 0; // built-in demo content
    if (correct != null) graded++;
    stmts.push(db(env).prepare(`INSERT INTO responses (attempt_id, item_id, section, q, module, qtype, answer, correct, scored, ms, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(attempt_id, section, item_id, q, module) ${a.mode === 'learn' ? 'DO NOTHING' /* the key was already shown: the first answer stays */ : 'DO UPDATE SET answer = excluded.answer, correct = excluded.correct, ms = excluded.ms'}`)
      .bind(a.id, itemId, section, q, module, qtype, JSON.stringify(x.answer ?? null), correct, x.scored === false ? 0 : 1,
        Number.isFinite(x.ms) ? Math.round(x.ms) : null, now()));
  }
  if (stmts.length) await db(env).batch(stmts);
  return reveal ? { saved: stmts.length, graded, results } : { saved: stmts.length, graded };
});

/** MST: after module 1 the server decides upper/lower. Only scored module-1 responses count. */
on('POST', '/attempts/:id/route', async ({ req, env, user, params }) => {
  requireUser(user);
  const a = await ownAttempt(env, user, params.id);
  const b = await body(req);
  const section = b.section || a.section;
  if (section !== 'R' && section !== 'L') throw bad('bad_section', 'Маршрут есть только у Reading и Listening');
  const r = await one(env, `SELECT COUNT(*) AS n, SUM(correct) AS got FROM responses
    WHERE attempt_id = ? AND section = ? AND module = 1 AND scored = 1 AND correct IS NOT NULL`, a.id, section);
  const decision = routeOf(r.got || 0, r.n, a.threshold ?? DEFAULT_SETTINGS.route_threshold);
  const cur = parse(a.route) || {};
  cur[section] = decision;
  await run(env, 'UPDATE attempts SET route = ? WHERE id = ?', JSON.stringify(cur), a.id);
  return { route: decision, got: r.got || 0, of: r.n, threshold: a.threshold };
});

on('POST', '/attempts/:id/finish', async ({ env, user, params, later }) => {
  requireUser(user);
  const a = await ownAttempt(env, user, params.id);
  if (a.finished_at) return { id: a.id, raw: parse(a.raw), bands: parse(a.bands) };
  const rows = await all(env, `SELECT section, COUNT(*) AS n, SUM(correct) AS got FROM responses
    WHERE attempt_id = ? AND scored = 1 AND correct IS NOT NULL GROUP BY section`, a.id);
  const raw = {}, bands = {};
  for (const r of rows) {
    raw[r.section] = { got: r.got || 0, of: r.n };
    if (a.mode !== 'mistakes' && (r.section === 'R' || r.section === 'L')) bands[r.section] = bandRL(r.section, r.got || 0, r.n);
  }
  const ov = overall(Object.values(bands));
  if (ov != null) bands.overall = ov;
  await run(env, 'UPDATE attempts SET raw = ?, bands = ?, finished_at = ? WHERE id = ?', JSON.stringify(raw), JSON.stringify(bands), now(), a.id);
  // calibration counters for bank items (repeating mistakes says nothing about difficulty)
  if (a.mode !== 'mistakes') await run(env, `INSERT INTO item_stats (item_id, n, correct, updated_at)
      SELECT item_id, COUNT(*), SUM(correct), ? FROM responses WHERE attempt_id = ? AND item_id != '' AND correct IS NOT NULL GROUP BY item_id
    ON CONFLICT(item_id) DO UPDATE SET n = item_stats.n + excluded.n, correct = item_stats.correct + excluded.correct, updated_at = excluded.updated_at`,
  now(), a.id);
  if (a.kind === 'mock') {
    const m = a.task ? await one(env, 'SELECT title FROM mocks WHERE id = ?', a.task) : null;
    const sc = ['R', 'L'].filter(k => bands[k] != null).map(k => `${k} ${bands[k]}`).join(' · ');
    later(notifyTeacherOf(env, user, { title: 'Пробник пройден', body: `${user.name} · ${m?.title || 'пробник'}${sc ? ' · ' + sc : ''}`, url: '#/mock/result/' + a.id, tag: 'mock-' + a.id }));
  }
  return { id: a.id, raw, bands };
});

on('GET', '/attempts/:id', async ({ env, user, params }) => {
  requireUser(user);
  const a = await one(env, 'SELECT * FROM attempts WHERE id = ?', Number(params.id));
  if (!a || !(await canSeeStudent(env, user, a.user_id))) throw notFound();
  const rs = await all(env, 'SELECT item_id, section, q, module, qtype, answer, correct, scored, ms FROM responses WHERE attempt_id = ? ORDER BY id', a.id);
  // after the attempt is finished (or in learn mode) the keys and explanations can be shown
  const reveal = a.finished_at || a.mode === 'learn' || a.mode === 'mistakes';
  const cache = reveal ? await itemsById(env, rs.map(r => r.item_id)) : new Map();
  const out = [];
  for (const r of rs) {
    const x = { ...r, answer: parse(r.answer) };
    if (reveal && r.item_id) {
      const c = cache.get(r.item_id);
      if (c) { x.key = Array.isArray(c.key) ? c.key[r.q] : c.key; x.explain = Array.isArray(c.explain) ? c.explain[r.q] : c.explain; x.transcript = transcriptOf(c.task, c.key, c.explain); }
    }
    out.push(x);
  }
  return { attempt: { ...a, route: parse(a.route), raw: parse(a.raw), bands: parse(a.bands) }, responses: out };
});

/* ------------------------------------------------------------------ submissions (W/S, teacher-graded) */
async function submissionsList(env, where, ...b) {
  const rows = await all(env, `SELECT s.id, s.user_id, u.name AS student, s.section, s.task, s.item_id, s.prompt, s.words, s.parts, s.status,
      s.created_at, s.submitted_at, s.assignment_id, (SELECT 1 FROM attempts a WHERE a.id = s.attempt_id AND a.kind = 'mock') AS mock,
      (SELECT score FROM ratings r WHERE r.submission_id = s.id AND r.is_final = 1 ORDER BY r.created_at DESC LIMIT 1) AS score
    FROM submissions s JOIN users u ON u.id = s.user_id ${where} ORDER BY COALESCE(s.submitted_at, s.created_at) DESC LIMIT 200`, ...b);
  return rows.map(r => ({ ...r, prompt: parse(r.prompt) }));
}

on('POST', '/submissions', async ({ req, env, user, later }) => {
  requireUser(user);
  const b = await body(req);
  const section = b.section;
  if (section !== 'W' && section !== 'S') throw bad('bad_section');
  const task = b.task;
  if (!['eml', 'dsc', 'lrp', 'int'].includes(task) || !TASKS[section].includes(task)) throw bad('bad_task');
  const text = section === 'W' ? str(b, 'text', { min: 1, max: 20000 }) : null;
  const words = text ? (text.match(/[A-Za-z0-9'’-]+/g) || []).length : null;
  const parts = section === 'S' ? num(b, 'parts', { min: 1, max: 12 }) : 0;
  if (b.attempt_id != null) await ownAttempt(env, user, b.attempt_id);
  const status = section === 'W' ? 'pending' : 'draft';
  const prompt = b.prompt && typeof b.prompt === 'object' ? JSON.stringify(b.prompt).slice(0, 20000) : null;
  const r = await run(env, `INSERT INTO submissions (user_id, attempt_id, section, task, item_id, prompt, text, words, parts, status, assignment_id, created_at, submitted_at, mode)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, user.id, b.attempt_id ?? null, section, task, b.item_id ?? null, prompt, text, words, parts, status,
    b.assignment_id ?? null, now(), status === 'pending' ? now() : null, ['learn', 'timed'].includes(b.mode) ? b.mode : null);
  if (status === 'pending') later(workSent(env, user, { id: r.meta.last_row_id, task, attempt_id: b.attempt_id ?? null }));
  return { id: r.meta.last_row_id, status };
});

async function ownSubmission(env, user, id) {
  const s = await one(env, 'SELECT * FROM submissions WHERE id = ?', Number(id));
  if (!s || s.user_id !== user.id) throw notFound();
  return s;
}

/** Speaking answers the teacher has opened for one more recording, not recorded yet */
const openRedos = (env, uid) => all(env, `SELECT r.submission_id AS id, r.part, s.task, s.item_id, s.parts, json_extract(s.prompt, '$.title') AS title, json_extract(i.body, '$.clips') AS clips, m.title AS mock
  FROM submissions s JOIN redos r ON r.submission_id = s.id LEFT JOIN items i ON i.id = s.item_id
    LEFT JOIN attempts a ON a.id = s.attempt_id AND a.kind = 'mock' LEFT JOIN mocks m ON m.id = a.task
  WHERE s.user_id = ? AND r.done_at IS NULL ORDER BY r.created_at, r.part`, uid);

/** the teacher opens one answer of a submitted Speaking work again; the rest of the work (and of the mock) stays as it is */
on('POST', '/teacher/submissions/:id/redo/:part', async ({ env, user, params, later }) => {
  requireTeacher(user);
  const s = await one(env, 'SELECT id, user_id, section, task, parts, status FROM submissions WHERE id = ?', Number(params.id));
  if (!s || !(await canSeeStudent(env, user, s.user_id))) throw notFound();
  const part = Number(params.part);
  if (s.section !== 'S' || s.status === 'draft') throw bad('not_submitted', 'Переписать можно только ответ из отправленной работы Speaking');
  if (!Number.isInteger(part) || part < 0 || part >= s.parts) throw bad('bad_part');
  await run(env, `INSERT INTO redos (submission_id, part, created_at) VALUES (?, ?, ?)
    ON CONFLICT(submission_id, part) DO UPDATE SET created_at = excluded.created_at, done_at = NULL`, s.id, part, now());
  later(notify(env, [s.user_id], { title: 'Перезапишите один ответ', body: `${TASK_NAME[s.task] || s.task} · ${s.task === 'lrp' ? 'предложение' : 'вопрос'} ${part + 1}`, url: `#/redo/${s.id}/${part}`, tag: `redo-${s.id}-${part}` }));
  return { ok: true };
});
on('DELETE', '/teacher/submissions/:id/redo/:part', async ({ env, user, params }) => {
  requireTeacher(user);
  const s = await one(env, 'SELECT id, user_id FROM submissions WHERE id = ?', Number(params.id));
  if (!s || !(await canSeeStudent(env, user, s.user_id))) throw notFound();
  await run(env, 'DELETE FROM redos WHERE submission_id = ? AND part = ? AND done_at IS NULL', s.id, Number(params.part));
  return { ok: true };
});

on('PUT', '/submissions/:id/audio/:part', async ({ req, env, user, params, later }) => {
  requireUser(user);
  const s = await ownSubmission(env, user, params.id);
  // a submitted work is closed, except for an answer the teacher has opened again
  const redo = s.status === 'draft' ? null : await one(env, 'SELECT part FROM redos WHERE submission_id = ? AND part = ? AND done_at IS NULL', s.id, Number(params.part));
  if (s.status !== 'draft' && !redo) throw bad('locked', 'Работа уже отправлена');
  const part = Number(params.part);
  if (!Number.isInteger(part) || part < 0 || part >= s.parts) throw bad('bad_part');
  const mime = (req.headers.get('Content-Type') || '').split(';')[0].trim();
  if (!AUDIO_TYPES.includes(mime)) throw bad('bad_audio_type', 'Неподдерживаемый формат аудио');
  const max = Number(env.AUDIO_MAX_MB || 8) * 1024 * 1024;
  const len = Number(req.headers.get('Content-Length') || 0);
  if (len > max) throw new HttpError(413, 'too_large', 'Файл слишком большой');
  const buf = await req.arrayBuffer();
  if (!buf.byteLength) throw bad('empty_audio');
  if (buf.byteLength > max) throw new HttpError(413, 'too_large', 'Файл слишком большой');
  const key = `u${user.id}/s${s.id}/p${part}-${(await sha256(String(now()) + Math.random())).replace(/[^A-Za-z0-9]/g, '').slice(0, 10)}`;
  await env.AUDIO.put(key, buf, { httpMetadata: { contentType: mime } });
  const old = await one(env, 'SELECT r2_key FROM audio WHERE submission_id = ? AND part = ?', s.id, part);
  const dur = Number(req.headers.get('X-Duration-Ms') || 0) || null;
  await run(env, `INSERT INTO audio (submission_id, part, r2_key, mime, bytes, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(submission_id, part) DO UPDATE SET r2_key = excluded.r2_key, mime = excluded.mime, bytes = excluded.bytes, duration_ms = excluded.duration_ms, created_at = excluded.created_at`,
  s.id, part, key, mime, buf.byteLength, dur, now());
  if (redo) { // back to the teacher's queue; the submission time stays, so the work does not become late
    await env.DB.batch([
      env.DB.prepare('UPDATE redos SET done_at = ? WHERE submission_id = ? AND part = ?').bind(now(), s.id, part),
      env.DB.prepare(`UPDATE submissions SET status = 'pending' WHERE id = ?`).bind(s.id)]);
    await touchUser(env, user.id);
    later(notifyTeacherOf(env, user, { title: 'Ответ перезаписан', body: `${user.name} · ${TASK_NAME[s.task] || s.task} · ${s.task === 'lrp' ? 'предложение' : 'вопрос'} ${part + 1}`, url: '#/t/review/' + s.id, tag: `redo-${s.id}-${part}` }));
  }
  if (old) { try { await env.AUDIO.delete(old.r2_key); } catch (e) { console.error('orphan audio', old.r2_key, e); } } // only after the new one is in place
  return { ok: true, part, bytes: buf.byteLength };
});

on('POST', '/submissions/:id/submit', async ({ env, user, params, later }) => {
  requireUser(user);
  const s = await ownSubmission(env, user, params.id);
  if (s.status !== 'draft') return { status: s.status };
  const c = await one(env, 'SELECT COUNT(*) AS n FROM audio WHERE submission_id = ?', s.id);
  if (c.n === 0) throw bad('no_audio', 'Нет ни одной записи');
  await run(env, `UPDATE submissions SET status = 'pending', submitted_at = ? WHERE id = ?`, now(), s.id);
  later(workSent(env, user, s));
  return { status: 'pending', parts_uploaded: c.n };
});

on('GET', '/submissions/:id', async ({ env, user, params }) => {
  requireUser(user);
  const s = await one(env, 'SELECT s.*, u.name AS student FROM submissions s JOIN users u ON u.id = s.user_id WHERE s.id = ?', Number(params.id));
  if (!s || !(await canSeeStudent(env, user, s.user_id))) throw notFound();
  const [audio, redo, ratings] = await Promise.all([
    all(env, 'SELECT part, mime, bytes, duration_ms FROM audio WHERE submission_id = ? ORDER BY part', s.id),
    s.section === 'S' ? all(env, 'SELECT part, done_at FROM redos WHERE submission_id = ? ORDER BY part', s.id) : [],
    all(env, 'SELECT id, source, rater_id, score, parts, criteria, comment, marks, is_final, created_at FROM ratings WHERE submission_id = ? ORDER BY created_at DESC', s.id)]);
  return {
    submission: { ...s, prompt: parse(s.prompt) }, audio, redo,
    ratings: ratings.map(r => ({ ...r, parts: parse(r.parts), criteria: parse(r.criteria), marks: parse(r.marks) }))
  };
});

on('GET', '/submissions/:id/audio/:part', async ({ env, user, params }) => {
  requireUser(user);
  const s = await one(env, 'SELECT * FROM submissions WHERE id = ?', Number(params.id));
  if (!s || !(await canSeeStudent(env, user, s.user_id))) throw notFound();
  const a = await one(env, 'SELECT * FROM audio WHERE submission_id = ? AND part = ?', s.id, Number(params.part));
  if (!a) throw notFound();
  const obj = await env.AUDIO.get(a.r2_key);
  if (!obj) throw notFound();
  return new Response(obj.body, { headers: { 'Content-Type': a.mime, 'Content-Length': String(a.bytes), 'Cache-Control': 'private, no-store' } } /* an answer may be recorded again under the same address */);
});

on('GET', '/teacher/queue', async ({ env, user, url }) => {
  requireTeacher(user);
  const section = url.searchParams.get('section');
  const extra = section === 'W' || section === 'S' ? ' AND s.section = ?' : '';
  const b = extra ? [user.id, section] : [user.id];
  const rows = await all(env, `SELECT s.id, s.user_id, u.name AS student, s.section, s.task, s.prompt, s.words, s.parts, s.submitted_at, s.assignment_id,
      a.due_at, at.task AS mock_task, m.title AS mock FROM submissions s JOIN users u ON u.id = s.user_id LEFT JOIN assignments a ON a.id = s.assignment_id
      LEFT JOIN attempts at ON at.id = s.attempt_id AND at.kind = 'mock' LEFT JOIN mocks m ON m.id = at.task
    WHERE u.teacher_id = ? AND s.status = 'pending'${extra} ORDER BY s.submitted_at ASC LIMIT 200`, ...b);
  return { queue: rows.map(r => ({ ...r, prompt: parse(r.prompt), mock: r.mock || (r.mock_task ? 'Пробник' : null), late: !!(r.due_at && r.submitted_at > r.due_at) })) };
});

/** remove a work for good (e.g. a recording with no sound): text, recordings, ratings. Everything computed from works (forecast, history, activity)
 *  forgets it, the assignment is open again and the student may get the same task once more. */
on('DELETE', '/teacher/submissions/:id', async ({ env, user, params }) => {
  requireTeacher(user);
  const s = await one(env, 'SELECT id, user_id, status FROM submissions WHERE id = ?', Number(params.id));
  if (!s || !(await canSeeStudent(env, user, s.user_id))) throw notFound();
  if (s.status === 'draft') throw bad('not_submitted', 'Ученик ещё записывает эту работу');
  const keys = (await all(env, 'SELECT r2_key FROM audio WHERE submission_id = ?', s.id)).map(a => a.r2_key);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM ratings WHERE submission_id = ?').bind(s.id),
    env.DB.prepare('DELETE FROM audio WHERE submission_id = ?').bind(s.id),
    env.DB.prepare('DELETE FROM redos WHERE submission_id = ?').bind(s.id),
    env.DB.prepare('DELETE FROM submissions WHERE id = ?').bind(s.id)
  ]);
  await touchUser(env, s.user_id);
  if (keys.length) { try { await env.AUDIO.delete(keys); } catch (e) { console.error('orphan audio', keys, e); } } // the work is gone either way
  return { ok: true };
});

const MARK_TYPES = new Set(['hl-y', 'hl-g', 'hl-p', 'u', 'wav', 'x', 'ins', 'cm']);
on('POST', '/teacher/submissions/:id/rating', async ({ req, env, user, params, later }) => {
  requireTeacher(user);
  const s = await one(env, 'SELECT * FROM submissions WHERE id = ?', Number(params.id));
  if (!s || !(await canSeeStudent(env, user, s.user_id)) || s.user_id === user.id) throw notFound();
  if (s.status === 'draft') throw bad('not_submitted', 'Работа ещё не отправлена');
  const b = await body(req);
  let parts = null;
  if (Array.isArray(b.parts)) {
    parts = b.parts.map(x => Number(x));
    if (parts.some(x => !Number.isFinite(x) || x < 0 || x > 5)) throw bad('bad_parts');
  }
  const score = b.score != null ? num(b, 'score', { min: 0, max: 5 }) : parts && parts.length ? Math.round((parts.reduce((x, y) => x + y, 0) / parts.length) * 10) / 10 : null;
  if (score == null) throw bad('missing_score', 'Поставьте балл');
  const comment = b.comment != null ? str(b, 'comment', { max: 4000, required: false }) : null;
  // teacher marks on the text: whitelisted kinds, offsets inside the student's text (the text itself is never changed)
  let marks = null;
  if (Array.isArray(b.marks)) {
    const L = String(s.text || '').length;
    marks = b.marks.slice(0, 500).map(m => {
      const t = MARK_TYPES.has(m?.t) ? m.t : 'cm', o = { s: Math.trunc(Number(m?.s)), e: Math.trunc(Number(m?.e)), t };
      if (m?.note) o.note = String(m.note).slice(0, 600);
      if (m?.q) o.q = String(m.q).slice(0, 120);
      return o;
    }).filter(m => Number.isFinite(m.s) && Number.isFinite(m.e) && m.s >= 0 && m.e <= L && (m.e > m.s || (m.t === 'ins' && m.e === m.s)) && (m.t !== 'cm' || m.note));
  }
  await run(env, 'UPDATE ratings SET is_final = 0 WHERE submission_id = ?', s.id);
  const r = await run(env, `INSERT INTO ratings (submission_id, source, rater_id, score, parts, criteria, comment, marks, is_final, created_at)
    VALUES (?, 'teacher', ?, ?, ?, ?, ?, ?, 1, ?)`, s.id, user.id, score,
  parts ? JSON.stringify(parts) : null, b.criteria ? JSON.stringify(b.criteria).slice(0, 8000) : null, comment,
  marks ? JSON.stringify(marks) : null, now());
  await run(env, `UPDATE submissions SET status = 'graded' WHERE id = ?`, s.id);
  await touchUser(env, s.user_id);
  // the student hears about the first grade only; later corrections are silent
  if (s.status === 'pending' && !s.attempt_id) later(notify(env, [s.user_id], { title: 'Работа проверена', body: `${TASK_NAME[s.task] || s.task} · ${score} из 5`, url: '#/work/' + s.id, tag: 'graded-' + s.id }));
  else if (s.status === 'pending') later(notify(env, [s.user_id], { title: 'Пробник: работа проверена', body: `${TASK_NAME[s.task] || s.task} · ${score} из 5`, url: '#/mock/result/' + s.attempt_id, tag: 'graded-' + s.id }));
  return { id: r.meta.last_row_id, score };
});
