// Integration tests against a running Worker (default: wrangler dev on :8787 with a fresh local D1).
// Run: npm run migrate:local && npm run dev   (other terminal)   then   npm test
import { pushTests } from './push.mjs';
import { resetTests } from './reset.mjs';
import { batchTests } from './batch.mjs';
const BASE = process.env.API || 'http://127.0.0.1:8787';
let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ✓', name); } else { fail++; console.log('  ✗', name, extra); } };

async function call(method, path, { token, json, raw, type } = {}) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  let bodyx;
  if (json !== undefined) { headers['Content-Type'] = 'application/json'; bodyx = JSON.stringify(json); }
  if (raw !== undefined) { headers['Content-Type'] = type; bodyx = raw; }
  const r = await fetch(BASE + path, { method, headers, body: bodyx });
  const ct = r.headers.get('Content-Type') || '';
  const data = ct.includes('json') ? await r.json() : await r.arrayBuffer();
  return { status: r.status, data, headers: r.headers };
}

const tag = Date.now().toString(36);
console.log('API', BASE);

// --- setup & auth
let r = await call('GET', '/health');
ok(r.status === 200 && r.data.ok, 'health');
r = await call('GET', '/auth/status');
const fresh = r.data.needs_setup;
ok(typeof fresh === 'boolean', 'auth/status');

let T, code;
if (fresh) {
  r = await call('POST', '/auth/setup', { json: { name: 'Илья', email: `t-${tag}@x.io`, password: 'teacher-pass-1' } });
  ok(r.status === 200 && r.data.user.role === 'admin' && r.data.group.code.startsWith('NT-'), 'setup creates admin teacher + group');
  T = r.data.token; code = r.data.group.code;
  r = await call('POST', '/auth/setup', { json: { name: 'X', email: `x-${tag}@x.io`, password: 'whatever-123' } });
  ok(r.status === 403, 'setup closed after first user');
} else { console.log('  (db not fresh — run against a clean local D1)'); process.exit(1); }

r = await call('POST', '/auth/register', { json: { name: 'Аня', email: `a-${tag}@x.io`, password: 'short', code } });
ok(r.status === 400 && r.data.error === 'weak_password', 'weak password rejected');
r = await call('POST', '/auth/register', { json: { name: 'Аня', email: `a-${tag}@x.io`, password: 'student-pass-1', code: 'NT-ZZZZ' } });
ok(r.status === 400 && r.data.error === 'bad_code', 'bad invite code rejected');
r = await call('POST', '/auth/register', { json: { name: 'Аня', email: `A-${tag}@X.io`, password: 'student-pass-1', code: code.toLowerCase() } });
ok(r.status === 200 && r.data.user.role === 'student', 'student registers by invite code (case-insensitive)');
const S = r.data.token, sid = r.data.user.id;
r = await call('POST', '/auth/register', { json: { name: 'Аня2', email: `a-${tag}@x.io`, password: 'student-pass-1', code } });
ok(r.status === 400 && r.data.error === 'email_taken', 'duplicate email rejected');

r = await call('POST', '/auth/login', { json: { email: `a-${tag}@x.io`, password: 'wrong-pass-1' } });
ok(r.status === 401, 'wrong password → 401');
r = await call('POST', '/auth/login', { json: { email: `a-${tag}@x.io`, password: 'student-pass-1' } });
ok(r.status === 200 && r.data.token, 'login');
const S2 = r.data.token;

r = await call('GET', '/me', { token: S });
ok(r.status === 200 && r.data.teacher.name === 'Илья', 'me shows teacher');
r = await call('GET', '/me');
ok(r.status === 401, 'me without token → 401');
r = await call('PATCH', '/me', { token: S, json: { target: 5, exam_date: '2026-12-12' } });
ok(r.status === 200 && r.data.user.target === 5, 'update target/exam date');
r = await call('PATCH', '/me', { token: S, json: { target: 5.3 } });
ok(r.status === 400, 'target must be a .5 step');

// --- permissions
r = await call('GET', '/teacher/students', { token: S });
ok(r.status === 403, 'student cannot open teacher endpoints');
r = await call('GET', '/teacher/students', { token: T });
ok(r.status === 200 && r.data.students.length === 1, 'teacher sees own student');

// --- attempt with demo content + MST routing
r = await call('POST', '/attempts', { token: S, json: { kind: 'module', mode: 'exam', section: 'R' } });
ok(r.status === 200 && r.data.threshold === 0.6, 'attempt created with default threshold');
const att = r.data.id;
const resp = Array.from({ length: 10 }, (_, i) => ({ q: i, module: 1, qtype: 'ctw', answer: 'x', correct: i < 7 }));
resp.push({ q: 10, module: 1, qtype: 'Factual', answer: 1, correct: false, scored: false }); // pretest slot
r = await call('POST', `/attempts/${att}/responses`, { token: S, json: { responses: resp } });
ok(r.status === 200 && r.data.saved === 11, 'responses saved');
r = await call('POST', `/attempts/${att}/responses`, { token: S2, json: { responses: [{ q: 0, correct: 1 }] } });
ok(r.status === 200, 'second session of same user can write');
r = await call('POST', `/attempts/${att}/route`, { token: S, json: {} });
ok(r.data.route === 'upper' && r.data.of === 10 && r.data.got === 7, 'route: 7/10 scored ≥ 60% → upper (pretest ignored)', JSON.stringify(r.data));
r = await call('POST', `/attempts/${att}/route`, { token: T, json: {} });
ok(r.status === 404, 'teacher cannot route a student attempt');
r = await call('POST', `/attempts/${att}/finish`, { token: S });
ok(r.status === 200 && r.data.raw.R.got === 7 && r.data.bands.R === 4.5, 'finish → R raw 7/10 → scaled 25/35 → band 4.5', JSON.stringify(r.data));

// --- teacher threshold setting
r = await call('PUT', '/teacher/settings', { token: T, json: { route_threshold: 0.75 } });
ok(r.status === 200 && r.data.settings.route_threshold === 0.75, 'teacher sets threshold');
r = await call('POST', '/attempts', { token: S, json: { kind: 'module', mode: 'exam', section: 'R' } });
ok(r.data.threshold === 0.75, 'new attempts use teacher threshold');
const att2 = r.data.id;
await call('POST', `/attempts/${att2}/responses`, { token: S, json: { responses: resp.slice(0, 10) } });
r = await call('POST', `/attempts/${att2}/route`, { token: S, json: { section: 'R' } });
ok(r.data.route === 'lower', '7/10 < 75% → lower');

// --- item bank: import, server-side grading, key hidden
r = await call('POST', '/teacher/items', { token: T, json: { items: [
  { id: 'T-RDL-1', section: 'R', task: 'rdl', level: 'B', body: { text: 'Notice', qs: [{ stem: 'Q1', opts: ['a', 'b', 'c', 'd'] }, { stem: 'Q2', opts: ['a', 'b', 'c', 'd'] }] }, key: [1, 2], explain: ['потому что…', '…'], qtypes: ['Factual', 'Inference'] },
  { id: 'T-CTW-1', section: 'R', task: 'ctw', level: 'B', body: { text: '...' }, key: ['lyp', 'rd'] }
] } });
ok(r.status === 200 && r.data.imported === 2, 'teacher imports items');
r = await call('POST', '/teacher/items', { token: T, json: { items: [{ id: 'BAD', section: 'R', task: 'eml', level: 'Z', body: {} }] } });
ok(r.status === 400 && r.data.details?.[0]?.fields.includes('task'), 'invalid items rejected with details');
r = await call('POST', '/teacher/items', { token: S, json: { items: [] } });
ok(r.status === 403, 'student cannot import items');
r = await call('GET', '/items?section=R&task=rdl', { token: S });
ok(r.status === 200 && r.data.items.length === 1 && !('key' in r.data.items[0]), 'items listed without key');
r = await call('POST', '/items/T-RDL-1/check', { token: S, json: { q: 1, answer: 2 } });
ok(r.data.correct === 1 && r.data.key === 2, 'learn-mode check reveals key after answer');
r = await call('POST', '/attempts', { token: S, json: { kind: 'practice', mode: 'timed', section: 'R', task: 'rdl' } });
const att3 = r.data.id;
r = await call('POST', `/attempts/${att3}/responses`, { token: S, json: { responses: [
  { item_id: 'T-RDL-1', q: 0, answer: 1, correct: false }, // server ignores client "correct" when it has a key
  { item_id: 'T-RDL-1', q: 1, answer: 0 },
  { item_id: 'T-CTW-1', q: 0, answer: 'LYP' }
] } });
ok(r.data.graded === 3, 'server grades bank items');
r = await call('GET', `/attempts/${att3}`, { token: S });
const cs = r.data.responses.map(x => x.correct).join('');
ok(cs === '101', 'grades: right, wrong, CtW case-insensitive', cs);
r = await call('POST', `/attempts/${att3}/finish`, { token: S });
ok(r.data.raw.R.got === 2 && r.data.raw.R.of === 3, 'finish counts bank items');
r = await call('GET', `/attempts/${att3}`, { token: T });
ok(r.status === 200, 'teacher can view student attempt');

// --- submissions: writing
r = await call('POST', '/submissions', { token: S, json: { section: 'W', task: 'eml', text: 'Dear Dr. Patel, I cannot come on Thursday.', prompt: { to: 'Dr. Patel' } } });
ok(r.status === 200 && r.data.status === 'pending', 'writing submission is pending at once');
const wsub = r.data.id;
r = await call('POST', '/submissions', { token: S, json: { section: 'W', task: 'int', text: 'x' } });
ok(r.status === 400, 'task must match section');

// --- submissions: speaking + audio
r = await call('POST', '/submissions', { token: S, json: { section: 'S', task: 'int', parts: 4, prompt: { scenario: 'city' } } });
ok(r.data.status === 'draft', 'speaking submission starts as draft');
const ssub = r.data.id;
r = await call('POST', `/submissions/${ssub}/submit`, { token: S });
ok(r.status === 400 && r.data.error === 'no_audio', 'cannot submit speaking without audio');
const fake = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4, 5, 6, 7, 8]);
r = await call('PUT', `/submissions/${ssub}/audio/0`, { token: S, raw: fake, type: 'audio/webm' });
ok(r.status === 200 && r.data.bytes === 12, 'audio part uploaded to R2');
r = await call('PUT', `/submissions/${ssub}/audio/9`, { token: S, raw: fake, type: 'audio/webm' });
ok(r.status === 400, 'part index checked');
r = await call('PUT', `/submissions/${ssub}/audio/1`, { token: S, raw: fake, type: 'text/plain' });
ok(r.status === 400 && r.data.error === 'bad_audio_type', 'non-audio rejected');
r = await call('PUT', `/submissions/${ssub}/audio/1`, { token: T, raw: fake, type: 'audio/webm' });
ok(r.status === 404, 'teacher cannot upload into student work');
r = await call('POST', `/submissions/${ssub}/submit`, { token: S });
ok(r.data.status === 'pending', 'speaking submitted');
r = await call('PUT', `/submissions/${ssub}/audio/1`, { token: S, raw: fake, type: 'audio/webm' });
ok(r.status === 400 && r.data.error === 'locked', 'no uploads after submit');

// --- teacher queue & rating
r = await call('GET', '/teacher/queue', { token: T });
ok(r.status === 200 && r.data.queue.length === 2, 'teacher queue has 2 works');
r = await call('GET', '/teacher/queue?section=S', { token: T });
ok(r.data.queue.length === 1 && r.data.queue[0].task === 'int', 'queue filter by section');
r = await call('GET', `/submissions/${ssub}/audio/0`, { token: T });
ok(r.status === 200 && new Uint8Array(r.data).length === 12 && r.headers.get('Content-Type') === 'audio/webm', 'teacher streams audio');
r = await call('POST', `/teacher/submissions/${wsub}/rating`, { token: T, json: { score: 4, criteria: { p1: true }, comment: 'Хорошо' } });
ok(r.status === 200 && r.data.score === 4, 'teacher rates writing');
r = await call('POST', `/teacher/submissions/${ssub}/rating`, { token: T, json: { parts: [4, 3, 4, 3] } });
ok(r.status === 200 && r.data.score === 3.5, 'speaking score = mean of parts');
r = await call('POST', `/teacher/submissions/${wsub}/rating`, { token: S, json: { score: 5 } });
ok(r.status === 403, 'student cannot rate');
r = await call('GET', '/me/submissions', { token: S });
ok(r.data.submissions.every(x => x.status === 'graded') && r.data.submissions.find(x => x.id === wsub).score === 4, 'student sees grades');
r = await call('GET', `/submissions/${wsub}`, { token: S });
ok(r.data.ratings[0].comment === 'Хорошо', 'student sees comment');

// --- summary
r = await call('GET', '/me/summary', { token: S });
ok(r.status === 200 && r.data.forecast.R != null && r.data.forecast.W === 4.5 && r.data.forecast.S === 4 && r.data.streak >= 1,
  'summary: forecast R + W (4/5=80% → 4.5) + S (3.5/5=70% → 4) + streak', JSON.stringify(r.data.forecast));

// --- reset password
r = await call('POST', `/teacher/students/${sid}/reset-password`, { token: T });
ok(r.status === 200 && r.data.temp_password.length >= 10, 'teacher resets student password');
const temp = r.data.temp_password;
r = await call('GET', '/me', { token: S });
ok(r.status === 401, 'old sessions revoked after reset');
r = await call('POST', '/auth/login', { json: { email: `a-${tag}@x.io`, password: temp } });
ok(r.status === 200 && r.data.user.must_reset === true, 'login with temp password → must_reset');
const S3 = r.data.token;
r = await call('POST', '/auth/password', { token: S3, json: { old: temp, new: 'new-student-pass' } });
ok(r.status === 200, 'student sets new password');

// --- groups & assignments
r = await call('POST', '/teacher/groups', { token: T, json: { name: 'TOEFL · осень' } });
ok(r.status === 200 && r.data.group.code !== code, 'new group with its own code');
const g2 = r.data.group;
r = await call('PATCH', `/teacher/groups/${g2.id}`, { token: T, json: { active: false } });
r = await call('POST', '/auth/register', { json: { name: 'Б', email: `b-${tag}@x.io`, password: 'student-pass-2', code: g2.code } });
ok(r.status === 400, 'inactive group code rejected');
r = await call('POST', '/teacher/assignments', { token: T, json: { title: 'Пробник Reading', spec: { kind: 'module', section: 'R', mode: 'exam' }, student_id: sid, due_at: Date.now() + 864e5 } });
ok(r.status === 200, 'assignment created');
r = await call('GET', '/me/assignments', { token: S3 });
ok(r.data.assignments.length === 1 && r.data.assignments[0].teacher_name === 'Илья', 'student sees assignment');

// several tasks in one request (e.g. a whole section) → one assignment per task, grouped by spec.set
const item = (title, task) => ({ title, spec: { section: 'R', task, mode: 'learn' } });
r = await call('POST', '/teacher/assignments', { token: T, json: { items: [item('Reading: Complete the Words', 'ctw'), item('Reading: Read in Daily Life', 'rdl'), item('Reading: Read an Academic Passage', 'rap')], set_label: 'Весь Reading', student_id: sid, due_at: Date.now() + 864e5 } });
ok(r.status === 200 && r.data.ids.length === 3 && r.data.id === r.data.ids[0], 'several tasks created in one request');
const setIds = r.data.ids;
r = await call('GET', '/me/assignments', { token: S3 });
const setRows = r.data.assignments.filter(a => setIds.includes(a.id));
ok(setRows.length === 3 && setRows[0].spec.set && new Set(setRows.map(a => a.spec.set)).size === 1 && setRows.every(a => a.spec.setLabel === 'Весь Reading'), 'the tasks share one set and label');
ok(setRows.map(a => a.spec.task).sort().join() === 'ctw,rap,rdl' && setRows.every(a => a.spec.section === 'R' && a.spec.mode === 'learn'), 'each task keeps its own spec');
r = await call('GET', '/teacher/assignments', { token: T });
ok(r.data.assignments.filter(a => setIds.includes(a.id)).length === 3, 'teacher list has all three tasks');
r = await call('POST', '/teacher/assignments', { token: T, json: { items: [item('Reading: Complete the Words', 'ctw')], student_id: sid } });
const oneId = r.data.id;
r = await call('GET', '/me/assignments', { token: S3 });
ok(r.data.assignments.find(a => a.id === oneId)?.spec.set === undefined, 'a single task in the items form gets no set');
r = await call('POST', '/teacher/assignments', { token: T, json: { items: [], student_id: sid } });
ok(r.status === 400, 'empty items rejected');
r = await call('POST', '/teacher/assignments', { token: T, json: { items: Array.from({ length: 21 }, () => item('x', 'ctw')), student_id: sid } });
ok(r.status === 400, 'more than 20 tasks rejected');
r = await call('POST', '/teacher/assignments', { token: T, json: { items: [item('ok', 'ctw'), { spec: { section: 'R' } }], student_id: sid } });
ok(r.status === 400, 'an item without a title rejects the whole request');
r = await call('GET', '/me/assignments', { token: S3 });
ok(r.data.assignments.length === 5, 'a rejected request creates nothing', String(r.data.assignments.length));
r = await call('POST', '/teacher/assignments', { token: T, json: { items: [item('ok', 'ctw')] } });
ok(r.status === 400, 'target is still required');
r = await call('POST', '/teacher/assignments', { token: S3, json: { items: [item('ok', 'ctw')], student_id: sid } });
ok(r.status === 403, 'a student cannot assign');
for (const id of [...setIds, oneId]) await call('DELETE', `/teacher/assignments/${id}`, { token: T });
r = await call('GET', '/me/assignments', { token: S3 });
ok(r.data.assignments.length === 1, 'cleanup leaves the original assignment');

// changing a deadline: one assignment, several at once, removing it
r = await call('POST', '/teacher/assignments', { token: T, json: { items: [item('Reading: Complete the Words', 'ctw'), item('Reading: Read in Daily Life', 'rdl')], student_id: sid, due_at: 1000 } });
const dueIds = r.data.ids;
const dueOf = async id => (await call('GET', '/me/assignments', { token: S3 })).data.assignments.find(a => a.id === id)?.due_at;
r = await call('PATCH', `/teacher/assignments/${dueIds[0]}`, { token: T, json: { due_at: 2000 } });
ok(r.status === 200 && r.data.due_at === 2000, 'deadline of one assignment changed');
ok((await dueOf(dueIds[0])) === 2000 && (await dueOf(dueIds[1])) === 1000, 'only that assignment changed');
r = await call('PATCH', '/teacher/assignments', { token: T, json: { ids: dueIds, due_at: 3000 } });
ok(r.status === 200 && (await dueOf(dueIds[0])) === 3000 && (await dueOf(dueIds[1])) === 3000, 'deadline of several assignments changed at once');
r = await call('PATCH', '/teacher/assignments', { token: T, json: { ids: [...dueIds, 99999999], due_at: 4000 } });
ok(r.status === 404 && (await dueOf(dueIds[0])) === 3000, 'an unknown id rejects the whole batch, nothing changes');
r = await call('PATCH', '/teacher/assignments', { token: T, json: { ids: dueIds, due_at: null } });
ok(r.status === 200 && (await dueOf(dueIds[0])) === null && (await dueOf(dueIds[1])) === null, 'null removes the deadline');
r = await call('PATCH', `/teacher/assignments/${dueIds[0]}`, { token: T, json: {} });
ok(r.status === 400, 'deadline is required');
r = await call('PATCH', `/teacher/assignments/${dueIds[0]}`, { token: T, json: { due_at: 'soon' } });
ok(r.status === 400, 'a non-numeric deadline is rejected');
r = await call('PATCH', `/teacher/assignments/${dueIds[0]}`, { token: T, json: { due_at: -5 } });
ok(r.status === 400, 'a negative deadline is rejected');
r = await call('PATCH', '/teacher/assignments', { token: T, json: { ids: [], due_at: 5 } });
ok(r.status === 400, 'empty id list rejected');
r = await call('PATCH', `/teacher/assignments/${dueIds[0]}`, { token: T, json: { due_at: 5 } });
r = await call('PATCH', `/teacher/assignments/${dueIds[0]}`, { token: S3, json: { due_at: 7 } });
ok(r.status === 403 && (await dueOf(dueIds[0])) === 5, 'a student cannot change a deadline');
r = await call('PATCH', '/teacher/assignments/99999999', { token: T, json: { due_at: 5 } });
ok(r.status === 404, 'unknown assignment → 404');
// the student card lists what was assigned and where he stands: new → in progress → done
const asgOf = async id => (await call('GET', `/teacher/students/${sid}`, { token: T })).data.assignments.find(x => x.id === id);
ok((await asgOf(dueIds[0]))?.status === 'new', 'student card: a fresh assignment is «new»');
const atA = (await call('POST', '/attempts', { token: S3, json: { kind: 'practice', mode: 'learn', section: 'R', task: 'ctw', assignment_id: dueIds[0] } })).data.id;
ok((await asgOf(dueIds[0]))?.status === 'progress' && (await asgOf(dueIds[1]))?.status === 'new', 'student card: a started attempt makes it «in progress»');
await call('POST', `/attempts/${atA}/finish`, { token: S3 });
ok((await asgOf(dueIds[0]))?.status === 'done' && (await asgOf(dueIds[1]))?.status === 'new', 'student card: a finished attempt makes it «done»');
ok((await call('GET', `/teacher/students/${sid}`, { token: T })).data.assignments.every(x => x.title && x.spec), 'student card: assignments carry title and spec');
for (const id of dueIds) await call('DELETE', `/teacher/assignments/${id}`, { token: T });

// --- practice: learn-mode feedback, mistakes, stats, adaptive level
r = await call('POST', '/attempts', { token: S3, json: { kind: 'practice', mode: 'learn', section: 'R', task: 'rdl' } });
const lat = r.data.id;
r = await call('POST', `/attempts/${lat}/responses`, { token: S3, json: { responses: [{ item_id: 'T-RDL-1', q: 0, answer: 0 }] } });
ok(r.data.results?.[0]?.correct === 0 && r.data.results[0].key === 1 && r.data.results[0].explain === 'потому что…', 'learn mode returns key + explanation');
r = await call('GET', '/me/mistakes?section=R', { token: S3 });
ok(r.data.count === 2 && r.data.items[0].item_id === 'T-RDL-1', 'mistakes: latest wrong answers per question', JSON.stringify(r.data));
await call('POST', `/attempts/${lat}/responses`, { token: S3, json: { responses: [{ item_id: 'T-RDL-1', q: 1, answer: 2 }] } });
r = await call('GET', '/me/mistakes?section=R', { token: S3 });
ok(r.data.count === 1, 'a correct retry removes the mistake');
r = await call('GET', '/me/stats?section=R', { token: S3 });
ok(r.data.types.Factual && r.data.types.Inference && r.data.tasks.rdl.n === 2 && r.data.bank.rdl === 1, 'stats by task and question type: first tries only', JSON.stringify(r.data));
r = await call('GET', `/me/stats?section=R&user=${sid}`, { token: T });
ok(r.status === 200, 'teacher can read student stats');
r = await call('GET', `/teacher/students/${sid}/log?section=R&qtype=Factual`, { token: T });
ok(r.status === 200 && r.data.groups.length >= 1 && r.data.groups.every(g => g.item.key && g.rs.length && g.rs.some(x => x.qtype === 'Factual')), 'teacher answer log by question type: items + answers + key', JSON.stringify(r.data).slice(0, 300));
r = await call('GET', `/teacher/students/${sid}/log?section=R&task=ctw`, { token: T });
ok(r.status === 200 && r.data.groups.every(g => g.item.task === 'ctw'), 'answer log filtered by task');
const lg = (await call('GET', `/teacher/students/${sid}/log`, { token: T })).data.groups[0];
r = await call('GET', `/teacher/students/${sid}/log?attempt=${lg.attempt.id}`, { token: T });
ok(r.status === 200 && r.data.groups.length >= 1 && r.data.groups.every(g => g.attempt.id === lg.attempt.id), 'answer log of one attempt');
r = await call('GET', `/teacher/students/${sid}/log?limit=1`, { token: T });
ok(r.status === 200 && r.data.groups.length === 1 && Array.isArray(r.data.subs), 'answer log pages (limit) and carries submissions on the first page');
r = await call('GET', `/teacher/students/${sid}/log?limit=1&offset=1`, { token: T });
ok(r.status === 200 && r.data.subs.length === 0 && (r.data.groups.length === 0 || r.data.groups[0].item.id), 'later pages come without submissions');
r = await call('GET', `/teacher/students/${sid}/log`, { token: S3 });
ok(r.status === 403, 'a student cannot open the teacher answer log');
// the level follows the last three completed items (no 30-day window)
const lvl = async () => (await call('GET', '/items?section=R&task=rdl&level=auto&limit=1', { token: S3 })).data.level;
const doItem = async answers => { const at = (await call('POST', '/attempts', { token: S3, json: { kind: 'practice', mode: 'learn', section: 'R', task: 'rdl' } })).data.id; await call('POST', `/attempts/${at}/responses`, { token: S3, json: { responses: answers.map((a, q) => ({ item_id: 'T-RDL-1', q, answer: a })) } }); };
ok((await call('GET', '/items?section=R&task=rap&level=auto&limit=1', { token: S3 })).data.level === 'B', 'level: no history for a task → B');
await doItem([0, 0]);
ok((await lvl()) === 'A', 'level drops to A after a poor item (1 of 4 recently)', await lvl());
await doItem([1, 2]); await doItem([1, 2]);
ok((await lvl()) === 'B', 'level rises to B as results improve (4 of 6)', await lvl());
await doItem([1, 2]);
ok((await lvl()) === 'C', 'level reaches C after three good items in a row', await lvl());
r = await call('GET', '/items?section=R&task=rdl&level=auto', { token: S3 });
ok(['A', 'B', 'C'].includes(r.data.level), 'adaptive level chosen: ' + r.data.level);
r = await call('GET', '/items/T-RDL-1', { token: S3 });
ok(r.status === 200 && !('key' in r.data.item) && r.data.item.body.qs.length === 2, 'single item without key');
r = await call('GET', '/items?section=R&exclude=T-RDL-1,T-CTW-1', { token: S3 });
ok(r.data.items.length === 0, 'exclude parameter');

// --- every task is new: what a student has met is never served to him again; others still get it
r = await call('GET', '/items?section=R&task=rdl', { token: S3 });
ok(r.status === 200 && r.data.items.length === 0, 'a student never gets a task he has already done');
r = await call('GET', '/items?section=R&task=rdl&bank=test', { token: T });
ok(r.data.items.some(i => i.id === 'T-RDL-1'), 'the teacher can still preview any task');
r = await call('POST', '/auth/register', { json: { name: 'Новичок', email: `n-${tag}@x.io`, password: 'student-pass-3', code } });
const S5 = r.data.token;
r = await call('GET', '/items?section=R&task=rdl&level=auto', { token: S5 });
ok(r.data.items.some(i => i.id === 'T-RDL-1'), 'a different student still gets that task');
await call('POST', '/teacher/items', { token: T, json: { items: [{ id: 'T-RDL-C', section: 'R', task: 'rdl', level: 'C', body: { text: 'Notice', qs: [{ stem: 'Q1', opts: ['a', 'b', 'c', 'd'] }] }, key: [1], explain: ['…'], qtypes: ['Factual'] }] } });
const at5 = (await call('POST', '/attempts', { token: S5, json: { kind: 'practice', mode: 'learn', section: 'R', task: 'rdl' } })).data.id;
await call('POST', `/attempts/${at5}/responses`, { token: S5, json: { responses: [{ item_id: 'T-RDL-1', q: 0, answer: 1 }] } });
r = await call('GET', '/items?section=R&task=rdl&level=auto', { token: S5 });
ok(r.data.items.length === 1 && r.data.items[0].id === 'T-RDL-C', 'when the own level has nothing new left, the nearest level supplies it', JSON.stringify(r.data.items.map(i => i.id)));
r = await call('GET', '/items?section=R&task=rdl&level=B', { token: S5 });
ok(r.data.items.length === 0, 'an explicit level stays strict');
r = await call('GET', `/me/stats?section=R&user=${sid}`, { token: T });
ok(r.data.levels && ['A', 'B', 'C'].includes(r.data.levels.rdl), 'stats carry the current level per task for the teacher');

// --- Build a Sentence is not adaptive: a mixed set whatever the results
{
  const B = (l, i) => ({ id: `T-BAS-${l}-${i}`, section: 'W', task: 'bas', level: l, body: { a: 'Hi?', parts: [null, null, '.'], chunks: ['x', 'y'] }, key: [['x', 'y']], explain: ['…'], qtypes: ['Focus'] });
  await call('POST', '/teacher/items', { token: T, json: { items: ['A', 'B', 'C'].flatMap(l => Array.from({ length: 6 }, (_, i) => B(l, i))) } });
  const get = async n => (await call('GET', `/items?section=W&task=bas&level=auto&limit=${n}`, { token: S5 })).data;
  const mix = d => ['A', 'B', 'C'].map(l => d.items.filter(i => i.level === l).length).join('/');
  let d = await get(10);
  ok(mix(d) === '3/4/3' && d.level === null, 'ten sentences: 3 easy, 4 medium, 3 hard', mix(d));
  ok(new Set(d.items.map(i => i.id)).size === 10, 'no repeats in a set');
  ok(mix(await get(3)) === '1/1/1', 'a short set is mixed too');
  const at = (await call('POST', '/attempts', { token: S5, json: { kind: 'practice', mode: 'timed', section: 'W', task: 'bas' } })).data.id;
  await call('POST', `/attempts/${at}/responses`, { token: S5, json: { responses: d.items.filter(i => i.level !== 'C').map(i => ({ item_id: i.id, q: 0, answer: ['y', 'x'] })) } });
  d = await get(8);
  ok(d.items.length === 8 && ['A', 'B', 'C'].every(l => d.items.some(i => i.level === l)), 'after seven wrong answers the set is still mixed', mix(d));
  r = await call('GET', '/me/stats?section=W', { token: S5 });
  ok(!('bas' in r.data.levels), 'no adaptive level is reported for Build a Sentence');
}

// --- push notifications
await pushTests({ call, ok, T, code, tag });

// --- CORS
const pre = await fetch(BASE + '/me', { method: 'OPTIONS', headers: { Origin: 'https://elijahflanagan48-hue.github.io' } });
ok(pre.status === 204 && pre.headers.get('Access-Control-Allow-Origin') === 'https://elijahflanagan48-hue.github.io', 'CORS preflight for Pages origin');
const pre2 = await fetch(BASE + '/me', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } });
ok(!pre2.headers.get('Access-Control-Allow-Origin'), 'other origins get no CORS header');

// --- deleting a work: recording, rating and its effect on the forecast are gone, the task is open again
{
  const seen = async () => (await call('GET', '/me/summary', { token: S3 })).data.readiness.S;
  const before = await seen();
  const asg = (await call('POST', '/teacher/assignments', { token: T, json: { items: [{ title: 'Interview', spec: { section: 'S', task: 'int', mode: 'timed' } }], student_id: sid } })).data.id;
  const id = (await call('POST', '/submissions', { token: S3, json: { section: 'S', task: 'int', item_id: 'T-INT-X', parts: 1, assignment_id: asg } })).data.id;
  await call('PUT', `/submissions/${id}/audio/0`, { token: S3, raw: fake, type: 'audio/webm' });
  r = await call('DELETE', `/teacher/submissions/${id}`, { token: T });
  ok(r.status === 400, 'a recording in progress cannot be deleted');
  await call('POST', `/submissions/${id}/submit`, { token: S3 });
  await call('POST', `/teacher/submissions/${id}/rating`, { token: T, json: { parts: [0] } });
  const asgDone = async () => (await call('GET', `/teacher/students/${sid}`, { token: T })).data.assignments.find(x => x.id === asg)?.status;
  ok((await seen()).n === before.n + 1 && (await asgDone()) === 'done', 'the rated work counts and completes the assignment');
  r = await call('DELETE', `/teacher/submissions/${id}`, { token: S3 });
  ok(r.status === 403, 'a student cannot delete a work');
  r = await call('DELETE', `/teacher/submissions/${id}`, { token: T });
  ok(r.status === 200, 'teacher deletes the work');
  ok(JSON.stringify(await seen()) === JSON.stringify(before), 'the forecast is exactly as before the work');
  ok((await asgDone()) === 'new', 'the assignment is open again');
  ok((await call('GET', `/submissions/${id}`, { token: T })).status === 404 && (await call('GET', `/submissions/${id}/audio/0`, { token: T })).status === 404, 'the work and its recording are gone');
  r = await call('DELETE', `/teacher/submissions/${id}`, { token: T });
  ok(r.status === 404, 'deleting twice → 404');
  await call('DELETE', `/teacher/assignments/${asg}`, { token: T });
}

// --- one Speaking answer again: opened by the teacher, recorded once, the rest of the work stays
{
  const id = (await call('POST', '/submissions', { token: S3, json: { section: 'S', task: 'int', item_id: 'T-INT-R', prompt: { title: 'Redo' }, parts: 2 } })).data.id;
  for (const p of [0, 1]) await call('PUT', `/submissions/${id}/audio/${p}`, { token: S3, raw: fake, type: 'audio/webm' });
  ok((await call('POST', `/teacher/submissions/${id}/redo/1`, { token: T })).status === 400, 'redo: not before the work is sent');
  await call('POST', `/submissions/${id}/submit`, { token: S3 });
  const sent = (await call('GET', `/submissions/${id}`, { token: S3 })).data.submission.submitted_at;
  await call('POST', `/teacher/submissions/${id}/rating`, { token: T, json: { parts: [4, 0] } });
  const open = async () => (await call('GET', '/me/assignments', { token: S3 })).data.redo.filter(x => x.id === id);
  ok((await call('POST', `/teacher/submissions/${id}/redo/1`, { token: S3 })).status === 403, 'redo: a student cannot open it');
  ok((await call('POST', `/teacher/submissions/${id}/redo/2`, { token: T })).status === 400, 'redo: only an existing answer');
  await call('POST', `/teacher/submissions/${id}/redo/1`, { token: T });
  ok((await open()).length === 1, 'redo: the student sees it');
  await call('DELETE', `/teacher/submissions/${id}/redo/1`, { token: T });
  ok(!(await open()).length && (await call('PUT', `/submissions/${id}/audio/1`, { token: S3, raw: fake, type: 'audio/webm' })).status === 400, 'redo: cancelled → closed again');
  await call('POST', `/teacher/submissions/${id}/redo/1`, { token: T });
  const o = (await open())[0];
  ok(o.part === 1 && o.task === 'int' && o.title === 'Redo' && !('questions' in o), 'redo: what the student gets has no text of the question', JSON.stringify(o));
  const other = new Uint8Array([...fake, 9, 9]);
  ok((await call('PUT', `/submissions/${id}/audio/0`, { token: S3, raw: other, type: 'audio/webm' })).status === 400, 'redo: the other answers stay closed');
  ok((await call('PUT', `/submissions/${id}/audio/1`, { token: T, raw: other, type: 'audio/webm' })).status === 404, 'redo: nobody else can record');
  ok((await call('PUT', `/submissions/${id}/audio/1`, { token: S3, raw: other, type: 'audio/webm' })).status === 200, 'redo: the new answer is accepted');
  const a = (await call('GET', `/submissions/${id}`, { token: T })).data;
  ok(a.submission.status === 'pending' && a.submission.submitted_at === sent && a.audio.map(x => x.bytes).join() === '12,14' && a.redo[0].done_at > 0, 'redo: answer replaced, work is back in the queue, time of sending kept', JSON.stringify([a.submission.status, a.audio, a.redo]));
  ok(new Uint8Array((await call('GET', `/submissions/${id}/audio/1`, { token: T })).data).length === 14, 'redo: the teacher hears the new recording');
  ok(!(await open()).length && (await call('PUT', `/submissions/${id}/audio/1`, { token: S3, raw: fake, type: 'audio/webm' })).status === 400, 'redo: only once');
  ok((await call('DELETE', `/teacher/submissions/${id}`, { token: T })).status === 200 && (await call('GET', `/submissions/${id}`, { token: T })).status === 404, 'redo: the work can be deleted');
}

// --- readiness: only first tries count; mistakes, repeats and skipped answers cannot raise it
{
  const opts = ['a', 'b', 'c', 'd'], mk = (id, section, task, n) => ({ id, section, task, level: 'B', body: { qs: Array.from({ length: n }, () => ({ stem: 'Q', opts })) }, key: Array(n).fill(0), explain: Array(n).fill('x'), qtypes: Array(n).fill('Factual') });
  await call('POST', '/teacher/items', { token: T, json: { items: [...[1, 2, 3, 4].map(i => mk('T-LAT-' + i, 'L', 'lat', 4)), mk('T-RAP-9', 'R', 'rap', 5)] } });
  const run = async (mode, section, ids, n, answer) => {
    const at = (await call('POST', '/attempts', { token: S3, json: { kind: 'practice', mode, section } })).data.id;
    await call('POST', `/attempts/${at}/responses`, { token: S3, json: { responses: ids.flatMap(id => Array.from({ length: n }, (_, q) => ({ item_id: id, q, answer }))) } });
    return (await call('POST', `/attempts/${at}/finish`, { token: S3 })).data;
  };
  const rd = async () => (await call('GET', '/me/summary', { token: S3 })).data;
  const lats = [1, 2, 3, 4].map(i => 'T-LAT-' + i);
  let f = await run('timed', 'L', lats, 4, null);
  ok(f.raw.L.got === 0, 'a skipped question is wrong even when the key is option A', JSON.stringify(f.raw));
  const a = await rd();
  ok(a.forecast.L != null && a.forecast.L <= 3 && a.readiness.L.status === 'prelim' && a.readiness.L.missing.length === 3 && a.readiness.L.lo <= a.readiness.L.band && a.readiness.L.band <= a.readiness.L.hi, 'Listening forecast is low, preliminary, with a range and the missing tasks', JSON.stringify(a.readiness.L));
  f = await run('mistakes', 'L', lats, 4, 0);
  ok(f.raw.L.got === 16 && f.bands.L == null, 'repeating mistakes gives no band', JSON.stringify(f));
  let b = await rd();
  ok(JSON.stringify(b.readiness.L) === JSON.stringify(a.readiness.L), 'repeating mistakes does not change the forecast');
  await run('timed', 'L', lats, 4, 0);
  b = await rd();
  ok(JSON.stringify(b.readiness.L) === JSON.stringify(a.readiness.L), 'repeating the same tasks in any mode does not change the forecast');
  ok((await call('GET', '/me/stats?section=L', { token: S3 })).data.tasks.lat.acc === 0, 'accuracy statistics keep the first tries');
  const at = (await call('POST', '/attempts', { token: S3, json: { kind: 'practice', mode: 'learn', section: 'R' } })).data.id;
  for (const answer of [3, 0]) await call('POST', `/attempts/${at}/responses`, { token: S3, json: { responses: [{ item_id: 'T-RAP-9', q: 0, answer }] } });
  ok((await call('GET', `/attempts/${at}`, { token: S3 })).data.responses[0].correct === 0, 'learning mode: an answer given after the key was shown does not replace the first one');
}

// --- mock tests live apart from trainings
{
  const at = (await call('POST', '/attempts', { token: T, json: { kind: 'mock', mode: 'exam', task: 'TX' } }));
  const uidT = (await call('GET', '/me', { token: T })).data.user.id;
  if (at.status === 200) {
    const id = at.data.id;
    ok(!(await call('GET', '/me/mocks', { token: T })).data.mocks.some(m => m.id === id), 'a mock opened by mistake (no answers) is not listed');
    await call('POST', `/attempts/${id}/responses`, { token: T, json: { responses: [{ item_id: 'T-LAT-1', q: 0, answer: 0, module: 1 }] } });
    const w = (await call('POST', '/submissions', { token: T, json: { section: 'W', task: 'eml', item_id: 'T-EML-M', text: 'Dear all', attempt_id: id } })).data.id;
    let m = (await call('GET', '/me/mocks', { token: T })).data.mocks.find(x => x.id === id);
    ok(m && !m.finished && m.W.eml.id === w && m.W.eml.status === 'pending', 'unfinished mock is listed with its works', JSON.stringify(m));
    await call('POST', `/attempts/${id}/finish`, { token: T });
    m = (await call('GET', `/teacher/students/${uidT}/mocks`, { token: T })).data.mocks.find(x => x.id === id);
    ok(m?.finished && m.bands.L != null && m.bands.overall == null, 'finished mock: Listening band, no overall before the check', JSON.stringify(m?.bands));
    const h = (await call('GET', `/teacher/students/${uidT}/history`, { token: T })).data;
    ok(h.mocks === 1 && !h.rows.some(x => x.kind === 'mock' || (x.type === 'sub' && x.id === w)), 'history of trainings has neither the mock nor its works');
    ok((await call('GET', '/me/submissions', { token: T })).data.submissions.find(x => x.id === w)?.mock === 1, 'mock works are marked');
  } else ok(false, 'teacher can start a mock', JSON.stringify(at));
  ok((await call('GET', '/teacher/mocks', { token: S3 })).status === 403 && (await call('GET', '/teacher/mocks/T1', { token: S3 })).status === 403, 'students cannot open the mocks with keys');
  ok((await call('GET', '/teacher/mocks', { token: T })).data?.mocks instanceof Array, 'teacher gets the list of mocks');
  ok((await call('GET', `/teacher/students/${uidT}/mocks`, { token: S3 })).status === 403, 'students cannot read other people\'s mocks');
}

await resetTests({ call, ok, T, code, tag });
await batchTests({ call, ok, T, S: S3 });

r = await call('POST', '/auth/logout', { token: S3 });
r = await call('GET', '/me', { token: S3 });
ok(r.status === 401, 'logout revokes token');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
