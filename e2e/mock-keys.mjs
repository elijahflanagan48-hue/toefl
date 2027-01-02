// Every mock, both routes: answers equal to the keys must give full marks, wrong answers none. Run after e2e.cjs on the local API.
const API = 'http://127.0.0.1:8787';
const call = async (tok, m, p, b) => { const r = await fetch(API + p, { method: m, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: b && JSON.stringify(b) }); return r.json(); };
const T = (await call(null, 'POST', '/auth/login', { email: 'teacher@example.com', password: 'teacher-pass-1' })).token, S = (await call(null, 'POST', '/auth/login', { email: 'anna@example.com', password: 'student-pass-1' })).token;
if (!T || !S) throw Error('no login');
const sid = (await call(S, 'GET', '/me')).user.id; let bad = 0;
for (const t of (process.env.MOCKS || 'T1,T2,T3,T4,T5,T6,T7,T8,T9,T10').split(',')) for (const right of [true, false]) {
  const asg = (await call(T, 'POST', '/teacher/assignments', { title: t, student_id: sid, spec: { section: 'M', task: t } })).id;
  const at = (await call(S, 'POST', '/attempts', { kind: 'mock', mode: 'exam', task: t, assignment_id: asg })).id;
  const send = async (part, module) => { const its = (await call(S, 'GET', `/mocks/${t}/part?part=${part}`)).items, rs = [];
    for (const x of its) { const k = (await call(T, 'GET', '/teacher/items/' + x.id)).item.key; k.forEach((v, q) => rs.push({ item_id: x.id, q, answer: right ? v : typeof v === 'number' ? (v + 1) % 4 : Array.isArray(v) ? [...v].reverse() : 'zz', module })); }
    await call(S, 'POST', `/attempts/${at}/responses`, { responses: rs }); return its.length; };
  const routes = [];
  for (const sec of ['R', 'L']) { await send(sec + ':M1', 1); const r = (await call(S, 'POST', `/attempts/${at}/route`, { section: sec })).route; routes.push(r); await send(`${sec}:${r}`, 2); }
  await send('W:bas', 1); await call(S, 'POST', `/attempts/${at}/finish`, {});
  const s = await call(S, "GET", `/attempts/${at}/summary`), full = n => n.of > 0 && n.got === (right ? n.of : 0);
  if (![s.modules.R, s.modules.L].every(o => [1, 2].every(k => full(o[k]))) || s.W.bas.n !== 10 || s.W.bas.got !== (right ? 10 : 0)) bad++;
  const m = JSON.stringify(s.modules) + ' bas ' + JSON.stringify(s.W?.bas) + ' ' + JSON.stringify(s.bands);
  console.log(t, right ? 'all right' : 'all wrong', routes.join('/'), m);
}
console.log(bad ? 'FAILED: ' + bad : 'all mocks scored correctly'); process.exit(bad ? 1 : 0);
