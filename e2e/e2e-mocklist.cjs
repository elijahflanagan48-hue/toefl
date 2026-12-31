// Passed mocks are apart from trainings, for the student and the teacher. Run after e2e.cjs and e2e-write.cjs. The mock itself is made over the API.
const { chromium } = require('playwright');
const APP = 'http://localhost:4173/', API = 'http://127.0.0.1:8787', OUT = process.argv[2] || '/tmp';
let pass = 0, fail = 0;
const ok = (c, n, x = '') => { c ? pass++ : fail++; console.log(c ? '  ✓' : '  ✗', n, c ? '' : x); };
const call = async (tok, m, p, b, raw) => { const r = await fetch(API + p, { method: m, headers: { Authorization: 'Bearer ' + tok, ...(raw ? { 'Content-Type': 'audio/webm' } : b ? { 'Content-Type': 'application/json' } : {}) }, body: raw || (b ? JSON.stringify(b) : undefined) }); return r.json(); };
(async () => {
  const b = await chromium.launch(), errs = [];
  const enter = async (email, pw, w, h) => { const p = await (await b.newContext({ viewport: { width: w, height: h } })).newPage(); p.on('pageerror', e => errs.push(e.message));
    await p.goto(APP + '#/login'); await p.waitForTimeout(700); await p.fill('#email', email); await p.fill('#password', pw); await p.click('button[type=submit]'); await p.waitForTimeout(1800); return p; };
  const t = await enter('teacher@example.com', 'teacher-pass-1', 1280, 1000), s = await enter('anna@example.com', 'student-pass-1', 390, 844);
  const tok = p => p.evaluate(() => localStorage.getItem('nt.token')), T = await tok(t), S = await tok(s);
  const sid = (await call(S, 'GET', '/me')).user.id;
  const go = async (p, h) => { await p.goto(APP + h); await p.waitForTimeout(1500); return p.textContent('#app'); };
  const run = async task => {
    const asg = (await call(T, 'POST', '/teacher/assignments', { title: 'Полный пробник', student_id: sid, spec: { section: 'M', task } })).id;
    const at = (await call(S, 'POST', '/attempts', { kind: 'mock', mode: 'exam', task, assignment_id: asg })).id;
    for (const sec of ['R', 'L']) { const it = (await call(T, 'GET', `/mocks/${task}/part?part=${sec}:M1`)).items; const rs = [];
      for (const x of it) { const k = (await call(T, 'GET', '/teacher/items/' + x.id)).item.key; k.forEach((v, q) => rs.push({ item_id: x.id, q, answer: q % 4 ? v : 'zz', module: 1 })); }
      await call(S, 'POST', `/attempts/${at}/responses`, { responses: rs }); }
    const bas = (await call(T, 'GET', `/mocks/${task}/part?part=W:bas`)).items, rs = [];
    for (const x of bas) rs.push({ item_id: x.id, q: 0, answer: (await call(T, 'GET', '/teacher/items/' + x.id)).item.key[0] });
    await call(S, 'POST', `/attempts/${at}/responses`, { responses: rs });
    const w = [];
    for (const k of ['eml', 'dsc']) w.push((await call(S, 'POST', '/submissions', { section: 'W', task: k, item_id: 'M-' + task + k, text: 'Mock text here', attempt_id: at, prompt: { title: 'MOCKWORK' } })).id);
    for (const k of ['lrp', 'int']) { const id = (await call(S, 'POST', '/submissions', { section: 'S', task: k, item_id: 'M-' + task + k, parts: 1, attempt_id: at, prompt: { title: 'MOCKWORK' } })).id; await call(S, 'PUT', `/submissions/${id}/audio/0`, null, Buffer.alloc(1000, 1)); await call(S, 'POST', `/submissions/${id}/submit`); w.push(id); }
    await call(S, 'POST', `/attempts/${at}/finish`, {});
    return { at, w };
  };
  ok(/Пройденных пробников пока нет/.test(await go(s, '#/mock')), 'student: empty list before the first mock');
  const m1 = await run('T1'), m2 = await run('T2');
  for (const id of m1.w) await call(T, 'POST', `/teacher/submissions/${id}/rating`, { score: 4 });

  await s.goto('about:blank'); await go(s, '#/today');
  await s.click('#pill a.tab[href="#/mock"]'); await s.waitForTimeout(1500);
  const rows = p => p.$$eval('.mockrow', r => r.map(x => x.textContent.replace(/\s+/g, ' ')));
  let r = await rows(s);
  ok(r.length === 2 && /Mock test 2.*ждёт проверки: 4 работы/.test(r[0]) && /Mock test 1.*проверен/.test(r[1]), 'student: tab «Пробники» lists both, newest first', JSON.stringify(r));
  ok(/Reading \d,\d\s*Listening \d,\d\s*Writing \d,\d\s*Speaking \d,\d/.test(r[1]), 'all four bands of the checked mock are shown', r[1]);
  ok(await s.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'fits the phone width');
  await s.screenshot({ path: OUT + '/ml-student.png' });
  const overall = await s.$eval(`.mockrow[href$="/${m1.at}"] .big`, e => e.textContent);
  await s.click(`.mockrow[href$="/${m1.at}"]`); await s.waitForTimeout(1500);
  let x = await s.textContent('#app');
  ok(x.includes('Mock test 1') && (await s.textContent('.mock-hero h2')) === overall, 'student: result opens with the same overall', overall);
  ok((await s.$$('.rs-card a[href^="#/work/"]')).length === 4, 'student: works open from the result');
  x = await go(s, '#/progress');
  ok(!x.includes('MOCKWORK'), 'student: mock works are not among training works');

  x = await go(t, '#/t/student/' + sid);
  ok((await rows(t)).length === 2, 'teacher: card has its own block of mocks');
  ok((await t.$$('.tbl a[href^="#/mock/result/"]')).length === 0 && !x.includes('MOCKWORK'), 'teacher: no mocks among trainings and works');
  await t.screenshot({ path: OUT + '/ml-card.png', fullPage: true });
  x = await go(t, `#/t/student/${sid}/history/all`);
  ok(!x.includes('MOCKWORK') && !(await t.$('#hlist a[href*="/attempt/' + m1.at + '"]')), 'teacher: history of trainings is free of mocks');
  await t.click('.lgtabs a[href$="/mocks"]'); await t.waitForTimeout(1500);
  ok((await rows(t)).length === 2, 'teacher: page of all mocks of the student');
  await t.click(`.mockrow[href$="/${m2.at}"]`); await t.waitForTimeout(1500);
  ok((await t.$$('.rs-card a[href^="#/t/review/"]')).length === 4 && (await t.textContent('#app')).includes('Анна Соколова'), 'teacher: works to check open from the result');
  await t.screenshot({ path: OUT + '/ml-result.png' });
  await t.click('a:has-text("Ответы по вопросам")'); await t.waitForTimeout(1500);
  ok((await t.$$('.card')).length > 3, 'teacher: answers of the mock open');
  await go(t, '#/t/review'); await t.click('.qseg [data-v="M"]'); await t.waitForTimeout(1000);
  ok((await t.$$('.qlist .row')).length === 4 && /Mock test 2/.test(await t.textContent('.qlist')), 'queue: filter «Пробники» and a label on each work');
  await t.click('.qseg [data-v="all"]');
  ok(!errs.length, 'no page errors', errs.join(' | '));
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail ? 1 : 0);
})();
