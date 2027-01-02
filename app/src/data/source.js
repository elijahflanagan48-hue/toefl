// Data source for the views: live API when signed in, prototype data in demo mode.
// Every function returns the same shape either way, so the views do not care which one is used.

import * as M from './mock.js';
import { api, get, post, put, patch, isLive, loadMe, session } from '../lib/api.js';
import { overallBand } from '../lib/util.js';
import { assignLink } from '../lib/assign.js';
import { mockAttemptId } from '../lib/mockstate.js';
/** assignment the student arrived from (…?a=ID), stored with attempts and submissions */
const aid = () => Number(new URLSearchParams(location.hash.split('?')[1] || '').get('a')) || undefined;
// demo content is loaded only in demo mode (separate chunk)
let demoCache = null;
const demoBank = async () => demoCache || (demoCache = (await import('./demo-reading.json')).default);

const MON = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const DOW = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
export const dayLabel = d => { d = new Date(d); return `${d.getDate()} ${MON[d.getMonth()]}`; };
const dueLabel = ms => { if (!ms) return 'без срока'; const d = new Date(ms); return `до ${DOW[d.getDay()]}, ${dayLabel(d)}`; };
const ago = ms => {
  if (!ms) return 'ещё не заходил';
  const m = Math.round((Date.now() - ms) / 6e4);
  if (m < 60 * 12 && new Date(ms).toDateString() === new Date().toDateString()) return 'сегодня';
  const d = Math.round(m / 1440);
  return d <= 1 ? 'вчера' : `${d} дн. назад`;
};
export const TASK_NAMES = { eml: 'Write an Email', dsc: 'Academic Discussion', lrp: 'Listen and Repeat', int: 'Take an Interview', bas: 'Build a Sentence', ctw: 'Complete the Words', rdl: 'Read in Daily Life', rap: 'Read an Academic Passage' };
const KIND = { module: 'Модуль', section: 'Секция', mock: 'Пробник', diagnostic: 'Диагностика', practice: 'Тренировка' };

/** suggested plan: weakest sections first, short blocks */
function planFor(f) {
  const blocks = {
    R: { k: 'R', nm: 'Complete the Words', mt: 'Reading · 2 текста', min: 6, to: '#/train/R' },
    W: { k: 'W', nm: 'Academic Discussion', mt: 'Writing · 10 минут, как на экзамене', min: 10, to: '#/train/W' },
    S: { k: 'S', nm: 'Take an Interview', mt: 'Speaking · 4 вопроса', min: 5, to: '#/train/S' }
  };
  return ['R', 'W', 'S'].sort((a, b) => (f[a] ?? 0) - (f[b] ?? 0)).map(k => blocks[k]);
}

/* small cache for the menu: review count (teacher) and open assignments (student); refreshed at most every 30 s */
export let lastForecast = null;
/** current section forecasts and the student's goal (for the section header and the result scale) */
export async function forecastNow() {
  if (!isLive()) return { forecast: M.me.forecast, target: M.me.target };
  const [u, s] = await Promise.all([loadMe(), get('/me/summary')]);
  lastForecast = s.forecast;
  return { forecast: s.forecast, readiness: s.readiness, target: u.target ?? 4.5 };
}
export const navCache = { at: 0, queue: null, tasks: null };
const taskOf = x => ({ nm: x.title, mock: x.spec?.section === 'M', dueAt: x.due_at || null, due: dueLabel(x.due_at), to: assignLink(x.spec, x.id),
  mt: 'от учителя · ' + (x.spec?.mode === 'timed' || x.spec?.mode === 'exam' || x.spec?.section === 'M' ? 'как на экзамене' : 'учебный режим') });
const openTasks = list => list.filter(x => !x.done).map(taskOf).sort((a, b) => (a.dueAt ?? 9e15) - (b.dueAt ?? 9e15));
export async function navData(teacher, force = false) {
  if (!isLive()) return null;
  if (!force && Date.now() - navCache.at < 30000) return null;
  navCache.at = Date.now();
  try {
    if (teacher) navCache.queue = (await get('/teacher/queue')).queue.length;
    else navCache.tasks = openTasks((await get('/me/assignments')).assignments);
    return navCache;
  } catch (e) { return null; }
}

export async function today() {
  if (!isLive()) return M.me;
  const [u, s, a, w] = await Promise.all([loadMe(), get('/me/summary'), get('/me/assignments'), get('/me/submissions')]);
  lastForecast = s.forecast;
  // current week Mon..Sun
  const now = new Date(), mon = new Date(now); mon.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  const names = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
  let weekMin = 0;
  const week = names.map((n, i) => {
    const d = new Date(mon); d.setDate(mon.getDate() + i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; // the calendar day, as on the server (not UTC: after midnight it is still yesterday there)
    const isToday = d.toDateString() === now.toDateString();
    if (d > now && !isToday) return [n, null];
    const m = s.week[key] || {};
    weekMin += Object.values(m).reduce((x, y) => x + y, 0);
    return [n, m, isToday ? 'today' : undefined];
  });
  return {
    name: u.name.split(' ')[0], full: u.name, teacher: u.teacher?.name || '', target: u.target ?? 4.5,
    examDate: u.exam_date, examLabel: u.exam_date ? dayLabel(u.exam_date) : '',
    forecast: s.forecast, readiness: s.readiness, streak: s.streak, weekMin, week, plan: planFor(s.forecast),
    tasks: (navCache.tasks = openTasks(a.assignments)), redo: a.redo || [],
    graded: w.submissions.filter(x => x.status === 'graded').map(x => ({ id: x.id, nm: TASK_NAMES[x.task] || x.task }))
  };
}

export async function mocks() {
  if (!isLive()) return M.mocks;
  const r = await get('/me/attempts');
  // a repeated mock or demo module has familiar tasks: marked, and left out of the score chart
  const met = new Set(), rep = new Set();
  for (const a of [...r.attempts].reverse()) { if (a.kind === 'practice' || !a.finished_at) continue; const key = a.kind + a.section + a.task; if (met.has(key)) rep.add(a.id); met.add(key); }
  return r.attempts.filter(a => a.finished_at && a.kind !== 'practice').reverse().map(a => ({
    repeat: rep.has(a.id),
    id: a.id, isMock: a.kind === 'mock', date: dayLabel(a.finished_at), kind: (a.kind === 'mock' ? 'Пробник ' + String(a.task || '').replace(/^T/, '') : KIND[a.kind]) + (a.section ? ' · ' + ({ R: 'Reading', L: 'Listening', W: 'Writing', S: 'Speaking' })[a.section] : ''),
    R: a.bands?.R ?? null, L: a.bands?.L ?? null, W: a.bands?.W ?? null, S: a.bands?.S ?? null, route: a.route?.R || null
  }));
}

export async function works() {
  if (!isLive()) return M.works;
  const r = await get('/me/submissions');
  return r.submissions.map(s => ({
    id: s.id, task: s.task, k: s.section, nm: TASK_NAMES[s.task] || s.task, mt: s.prompt?.title || s.prompt?.subject || s.prompt?.course || '', when: dayLabel(s.submitted_at || s.created_at),
    status: s.status === 'pending' ? 'review' : s.status === 'draft' ? 'draft' : null, score: s.score, mock: !!s.mock
  }));
}

/* ---------------- teacher ---------------- */
export async function students() {
  if (!isLive()) return M.students;
  const r = await get('/teacher/students');
  return r.students.map(s => ({
    id: s.id, name: s.name, email: s.email, group: s.group_name || '—', ...s.forecast, prelim: s.prelim || [], target: s.target ?? 4.5,
    exam: s.exam_date ? dayLabel(s.exam_date) : 'не назначен', last: ago(s.last_seen_at), streak: s.streak, pending: s.pending
  }));
}

export async function queue(section) {
  if (!isLive()) return M.queue;
  const r = await get('/teacher/queue' + (section ? '?section=' + section : ''));
  if (!section) navCache.queue = r.queue.length;
  return r.queue.map(q => ({
    id: q.id, student: q.student, k: q.section, task: TASK_NAMES[q.task] || q.task, taskCode: q.task,
    title: q.prompt?.title || q.prompt?.subject || '', when: ago(q.submitted_at), words: q.words, dur: q.parts ? q.parts + ' отв.' : null, late: q.late, mock: q.mock
  }));
}

/** item ids of Writing prompts this student already submitted (to offer new ones first) */
export async function myWritingItems() {
  if (!isLive()) return [];
  const r = await get('/me/submissions');
  return [...new Set(r.submissions.filter(s => s.section === 'W' && s.item_id).map(s => s.item_id))].slice(0, 50);
}
/** item ids of Speaking prompts this student already did */
export async function mySpeakingItems() {
  if (!isLive()) return [];
  const r = await get('/me/submissions');
  return [...new Set(r.submissions.filter(s => s.section === 'S' && s.item_id).map(s => s.item_id))].slice(0, 50);
}
export async function createSpeaking({ task, item_id, prompt, parts, mode }) {
  if (!isLive()) return { id: null };
  return post('/submissions', { section: 'S', task, item_id, prompt, parts, mode, assignment_id: aid(), attempt_id: mockAttemptId() });
}
export async function uploadAudio(subId, part, blob, ms) {
  if (!isLive() || !subId) return null;
  return api('PUT', `/submissions/${subId}/audio/${part}`, undefined, { raw: blob, type: String(blob.type || 'audio/webm').split(';')[0], headers: { 'X-Duration-Ms': String(ms || 0) } });
}
/** one answer the teacher has opened for a new recording */
export const openRedo = async (id, part) => ((await get('/me/assignments', { fresh: true })).redo || []).find(x => x.id === Number(id) && x.part === Number(part)) || null;
export const setRedo = (id, part, on) => api(on ? 'POST' : 'DELETE', `/teacher/submissions/${id}/redo/${part}`);
export const submitSpeaking = subId => (isLive() && subId ? post(`/submissions/${subId}/submit`) : null);
export async function submitWriting({ task, item_id, prompt, text, mode }) {
  if (!isLive()) return { id: null, status: 'demo' };
  return post('/submissions', { section: 'W', task, item_id, prompt, text, mode, assignment_id: aid(), attempt_id: mockAttemptId() });
}

export async function submission(id) {
  if (!isLive()) return null;
  return get('/submissions/' + id);
}
export const deleteSubmission = id => api('DELETE', '/teacher/submissions/' + id);
export const rate = (id, payload) => post(`/teacher/submissions/${id}/rating`, payload);

export async function groups() {
  if (!isLive()) return [{ id: 0, name: 'Мои ученики', code: M.teacher.code, active: 1, students: M.students.length }];
  return (await get('/teacher/groups')).groups;
}
export const newGroup = name => post('/teacher/groups', { name });
export const regenCode = id => patch('/teacher/groups/' + id, { new_code: true });
export const resetPassword = sid => post(`/teacher/students/${sid}/reset-password`);

export async function settings() { return isLive() ? (await get('/teacher/settings')).settings : { route_threshold: 0.6 }; }
export const saveSettings = s => put('/teacher/settings', s);

export const saveMe = d => patch('/me', d).then(r => { session.user = { ...session.user, ...r.user }; return r.user; });

/* ---------------- attempts (exam shell) ---------------- */
export async function startAttempt(spec) { if (!isLive()) return null; return post('/attempts', { assignment_id: aid(), ...spec }); }
export async function saveResponses(id, responses) { if (!isLive() || !id) return null; return post(`/attempts/${id}/responses`, { responses }); }
export async function routeAttempt(id, section) { if (!isLive() || !id) return null; return post(`/attempts/${id}/route`, { section }); }
export async function finishAttempt(id) { if (!isLive() || !id) return null; return post(`/attempts/${id}/finish`); }

export { overallBand };

/* ---------------- full mock tests ---------------- */
export async function mockList() { if (!isLive()) return []; return (await get('/mocks')).mocks; }
export async function mockPart(mockId, part) { return (await get(`/mocks/${mockId}/part?part=${encodeURIComponent(part)}`)).items; }
/** full mock tests with all four bands: own ones, or a student's (teacher) */
export async function mockResults() { return isLive() ? (await get('/me/mocks')).mocks : []; }
export async function studentMocks(id) { return get(`/teacher/students/${id}/mocks`); }
export async function mockSummary(attemptId) { return get(`/attempts/${attemptId}/summary`); }

/* ---------------- practice (item bank) ---------------- */
const demoAttempts = {};

export async function practiceItems({ section = 'R', task, level = 'auto', qtype, limit = 3, exclude = [], bank }) {
  if (!isLive()) {
    let list = (await demoBank()).filter(i => i.section === section && (!task || i.task === task) && (!qtype || i.qtypes.includes(qtype)));
    if (exclude.length) list = list.filter(i => !exclude.includes(i.id));
    return { items: list.slice(0, limit).map(({ key, explain, ...pub }) => pub), level: 'demo' };
  }
  const p = new URLSearchParams({ section, limit: String(limit) });
  if (task) p.set('task', task); if (level) p.set('level', level); if (qtype) p.set('qtype', qtype);
  if (exclude.length) p.set('exclude', exclude.join(','));
  if (bank) p.set('bank', bank);
  return get('/items?' + p);
}
export async function item(id) {
  if (!isLive()) { const it = (await demoBank()).find(i => i.id === id); if (!it) throw new Error('not found'); const { key, explain, ...pub } = it; return pub; }
  return (await get('/items/' + id)).item;
}
export async function mistakes(section = 'R', task) {
  if (!isLive()) return { count: 0, items: [] };
  return get('/me/mistakes?section=' + section + (task ? '&task=' + task : ''));
}
export async function stats(section = 'R') {
  if (!isLive()) return null;
  return get('/me/stats?section=' + section);
}

/** practice attempt; in demo mode graded locally against the bundled keys */
export async function practiceStart(spec) {
  if (!isLive()) { const id = 'demo-' + Date.now(); demoAttempts[id] = { spec, res: [] }; return { id }; }
  return post('/attempts', { kind: 'practice', assignment_id: aid(), ...spec });
}
function demoGrade(r) {
  const it = demoCache.find(i => i.id === r.item_id);
  const k = it.key[r.q];
  const correct = it.task === 'ctw' ? (String(r.answer || '').toLowerCase() === String(k).toLowerCase() ? 1 : 0)
    : it.task === 'bas' ? (JSON.stringify(r.answer) === JSON.stringify(k) ? 1 : 0) : (Number(r.answer) === k ? 1 : 0);
  return { item_id: r.item_id, q: r.q, correct, key: k, explain: it.explain[r.q], qtype: it.qtypes[r.q] };
}
export async function practiceAnswer(attemptId, responses) {
  if (String(attemptId).startsWith('demo-')) { const out = responses.map(demoGrade); demoAttempts[attemptId].res.push(...out); return { results: out }; }
  return post(`/attempts/${attemptId}/responses`, { responses });
}
export async function practiceFinish(attemptId, responses) {
  if (String(attemptId).startsWith('demo-')) {
    const out = responses.length ? responses.map(demoGrade) : demoAttempts[attemptId].res;
    return { responses: out.map(r => ({ ...r })) };
  }
  if (responses.length) await post(`/attempts/${attemptId}/responses`, { responses });
  await post(`/attempts/${attemptId}/finish`);
  return get(`/attempts/${attemptId}`);
}

/* ---------------- teacher cabinet: student card, assignments, bank ---------------- */
export async function studentDetail(id) {
  if (!isLive()) return null;
  const r = await get('/teacher/students/' + id);
  const [R, W, L] = await Promise.all(['R', 'W', 'L'].map(k => get(`/me/stats?section=${k}&user=${id}`).catch(() => null)));
  return { ...r, stats: { R, W, L } };
}
export async function studentLog(id, f = {}) {
  const q = Object.entries(f).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return get(`/teacher/students/${id}/log${q ? '?' + q : ''}`);
}
export async function studentHistory(id, f = {}) {
  const q = Object.entries(f).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return get(`/teacher/students/${id}/history${q ? '?' + q : ''}`);
}
export async function assignments() { return isLive() ? (await get('/teacher/assignments')).assignments : []; }
export const createAssignment = d => post('/teacher/assignments', d);
export const deleteAssignment = id => api('DELETE', '/teacher/assignments/' + id);
/** dueAt: ms timestamp or null (no deadline); ids: every task of a set */
export const setAssignmentsDue = (ids, dueAt) => patch('/teacher/assignments', { ids, due_at: dueAt });
export async function bankStats() { return isLive() ? (await get('/teacher/items/stats')).stats : []; }
export const bankList = p => get('/teacher/items?' + new URLSearchParams(p));
export const calibration = (task = '') => get('/teacher/calibration' + (task ? '?task=' + task : ''));
export const applyCalibration = d => post('/teacher/calibration/apply', d);
export const teacherMocks = async () => (await get('/teacher/mocks')).mocks;
export const teacherMock = id => get('/teacher/mocks/' + encodeURIComponent(id));
export const bankItem = id => get('/teacher/items/' + encodeURIComponent(id));
export const setItemStatus = (id, status) => patch('/teacher/items/' + encodeURIComponent(id), { status });
export const importItems = items => post('/teacher/items', { items });
export const assignmentResults = id => get(`/teacher/assignments/${id}/results`);
