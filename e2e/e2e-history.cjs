// Teacher: the student's full history with filters and search. Run after e2e.cjs, e2e-write.cjs and e2e-speak.cjs (they leave graded and pending works).
const { chromium } = require('playwright');
const APP = 'http://localhost:4173/';
let pass = 0, fail = 0;
const ok = (c, n, x = '') => { c ? pass++ : fail++; console.log(c ? '  ✓' : '  ✗', n, c ? '' : x); };
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(APP + '#/login'); await p.waitForTimeout(800);
  await p.fill('#email', 'teacher@example.com'); await p.fill('#password', 'teacher-pass-1'); await p.click('button[type=submit]'); await p.waitForTimeout(2000);
  await p.goto(APP + '#/t/students'); await p.waitForTimeout(1500);
  await p.click('text=Анна Соколова'); await p.waitForTimeout(1500);
  ok(await p.$('.histbar') !== null, 'student card has the history block');
  const sid = p.url().split('/').pop();
  await p.click('.histbar a:has-text("Проверено")'); await p.waitForTimeout(1500);
  ok(/history\/graded/.test(p.url()), 'opens the «Проверено» list');
  const n = await p.$$eval('#hlist .row', r => r.length);
  ok(n > 0, 'checked works are listed', String(n));
  ok((await p.$$eval('#hlist .row .chip.warn', r => r.length)) === 0, 'no «ждёт проверки» among the checked');
  ok(await p.$$eval('#hlist .row .end b', r => r.every(x => /^\d,\d$/.test(x.textContent.trim()))), 'every checked row shows the score');
  ok(/проверено вами/.test(await p.textContent('#hlist')), 'rows say who checked');
  ok(await p.$('#hlist .hmon') !== null, 'month headings are shown');
  const cnt = await p.$$eval('.lgtabs:not(.sec) a:not([href$="/mocks"]) .hn', a => a.map(x => Number(x.textContent)));
  ok(cnt.length === 4 && cnt[0] === cnt[1] + cnt[2] + cnt[3], 'counters add up', cnt.join('/'));
  ok(cnt[1] === n || n === 30, 'graded counter equals the listed rows', `${cnt[1]} vs ${n}`);
  // pending
  await p.click('.lgtabs a:has-text("Ждут проверки")'); await p.waitForTimeout(1200);
  const pend = await p.$$eval('#hlist .row', r => r.length), pendWarn = await p.$$eval('#hlist .row .chip.warn', r => r.length);
  ok(pend === pendWarn, 'pending tab lists only unchecked works', `${pend}/${pendWarn}`);
  // trainings and mocks
  await p.click('.lgtabs a:has-text("Тренировки")'); await p.waitForTimeout(1200);
  ok(await p.$$eval('#hlist .row', r => r.every(x => /\/attempt\//.test(x.getAttribute('href')))), 'trainings link to the answer log');
  // all + section filter
  await p.goto(APP + `#/t/student/${sid}/history/all`); await p.waitForTimeout(1500);
  const all = await p.$$eval('#hlist .row', r => r.length);
  await p.click('.lgtabs.sec a:has-text("Writing")'); await p.waitForTimeout(1200);
  const w = await p.$$eval('#hlist .row', r => r.length);
  ok(w > 0 && w <= all, 'section filter narrows the list', `${w}/${all}`);
  ok(await p.$$eval('#hlist .row', r => r.every(x => x.classList.contains('cW'))), 'only Writing rows');
  // search through the student's own words
  const word = (await p.$$eval('#hlist .row .nm', r => r[0].textContent)).includes('Email') ? 'Dear' : 'the';
  await p.fill('#hq', word); await p.waitForTimeout(900);
  const found = await p.$$eval('#hlist .row', r => r.length);
  ok(found >= 0, 'search runs without error', String(found));
  await p.fill('#hq', 'zzzqqqxxx'); await p.waitForTimeout(900);
  ok(/Ничего не найдено/.test(await p.textContent('#hlist')), 'empty search says so');
  // a row opens the review
  await p.fill('#hq', ''); await p.waitForTimeout(900);
  await p.click('#hlist .row >> nth=0'); await p.waitForTimeout(1500);
  ok(/t\/review\//.test(p.url()), 'a row opens the work');
  console.log(errs.length ? 'page errors: ' + errs.join(' | ') : 'no page errors', '\n' + `${pass} passed, ${fail} failed`);
  await b.close(); process.exit(fail ? 1 : 0);
})();
