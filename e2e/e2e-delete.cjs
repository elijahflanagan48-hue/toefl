// Teacher deletes a student's work. Run after e2e.cjs, e2e-write.cjs and e2e-speak.cjs (they leave works).
const { chromium } = require('playwright');
const APP = 'http://localhost:4173/';
let pass = 0, fail = 0;
const ok = (c, n, x = '') => { c ? pass++ : fail++; console.log(c ? '  ✓' : '  ✗', n, c ? '' : x); };
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(APP + '#/login'); await p.waitForTimeout(800);
  await p.fill('#email', 'teacher@example.com'); await p.fill('#password', 'teacher-pass-1'); await p.click('button[type=submit]'); await p.waitForTimeout(2000);
  for (const [sec, who] of [['S', 'Борис Говоров'], ['W', 'Анна Письмова']]) {
    await p.goto(APP + '#/t/students'); await p.waitForTimeout(1500);
    await p.click(`text=${who} >> visible=true`); await p.waitForTimeout(1500);
    const sid = p.url().split('/').pop();
    const list = APP + `#/t/student/${sid}/history/all/${sec}`;
    await p.goto(list); await p.waitForTimeout(1500);
    const hrefs = () => p.$$eval('#hlist a.row[href*="t/review/"]', r => r.map(x => x.getAttribute('href')));
    const before = await hrefs();
    ok(before.length > 0, sec + ': there are works', String(before.length));
    await p.click(`#hlist a.row[href="${before[0]}"]`); await p.waitForTimeout(1500);
    await p.click('[data-act="work-del"]'); await p.waitForTimeout(300);
    ok(/навсегда/.test(await p.textContent('#layer')), sec + ': asks before deleting');
    if (sec === 'S') await p.screenshot({ path: '/tmp/del.png' });
    await p.click('#layer [data-act="modal-close"]'); await p.waitForTimeout(300);
    ok(p.url().endsWith(before[0]), sec + ': cancel keeps the work open');
    await p.click('[data-act="work-del"]'); await p.waitForTimeout(300);
    await p.click('[data-act="work-del-yes"]'); await p.waitForTimeout(1800);
    ok(!/review\/\d/.test(p.url()), sec + ': leaves the deleted work', p.url());
    ok(!(await p.content()).includes(before[0] + '"'), sec + ': not on the screen we return to');
    await p.goto(list); await p.waitForTimeout(1500);
    const after = await hrefs();
    ok(after.length === before.length - 1 && !after.includes(before[0]), sec + ': gone from the history', `${before.length} → ${after.length}`);
  }
  console.log(errs.length ? 'page errors: ' + errs.join(' | ') : 'no page errors', '\n' + `${pass} passed, ${fail} failed`);
  await b.close(); process.exit(fail || errs.length ? 1 : 0);
})();
