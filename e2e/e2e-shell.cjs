// E2E: start of the app. Offline shell, one request per screen, switching to a new version. Setup: same as e2e.cjs (run it first).
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const APP = 'http://localhost:4173/', DIST = path.join(__dirname, '../app/dist'); let pass = 0, fail = 0;
const ok = (c, n, x = '') => { c ? pass++ : fail++; console.log(c ? '  ✓' : '  ✗', n, c ? '' : x); };
(async () => {
  const b = await chromium.launch(), errs = [], c = await b.newContext({ viewport: { width: 390, height: 844 } }), p = await c.newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto(APP + '#/login'); await p.waitForTimeout(900); await p.fill('#email', 'anna@example.com'); await p.fill('#password', 'student-pass-1'); await p.click('button[type=submit]'); await p.waitForTimeout(2500);
  await p.reload(); await p.waitForTimeout(1500);
  ok(await p.evaluate(() => !!navigator.serviceWorker.controller), 'service worker controls the page');
  const calls = []; p.on('request', r => { if (/:8787/.test(r.url())) calls.push(r.method() + ' ' + new URL(r.url()).pathname); });
  await p.reload(); await p.waitForSelector('.today-hero'); await p.waitForTimeout(1200);
  ok(calls.length <= 3 && calls.every(x => x === 'POST /batch' || /push/.test(x)), 'the first screen needs one or two requests', calls.join(', '));
  ok(!(await p.evaluate(() => Object.keys(localStorage).some(k => /\/(items|mocks\/|attempts)/.test(k)))), 'tasks are not kept on the device');
  await c.setOffline(true); await p.reload(); await p.waitForTimeout(1800);
  ok(!!(await p.$('.today-hero')) && !/undefined|Анна Соколова/.test(await p.textContent('#app')), 'offline: the app opens with the last data', (await p.textContent('body')).slice(0, 120));
  await c.setOffline(false); await p.reload(); await p.waitForSelector('.today-hero');
  // a new build
  const keep = {}; for (const f of ['sw.js', 'index.html']) keep[f] = fs.readFileSync(path.join(DIST, f), 'utf8');
  try {
    fs.writeFileSync(path.join(DIST, 'index.html'), keep['index.html'].replace('<body>', '<body data-build="next">'));
    fs.writeFileSync(path.join(DIST, 'sw.js'), keep['sw.js'].replace(/VERSION = '\w+'/, "VERSION = 'next'"));
    await p.reload(); await p.waitForSelector('.today-hero'); await p.waitForTimeout(2500);
    ok(await p.evaluate(() => document.body.dataset.build) === undefined, 'the new version installs quietly, the page is not interrupted');
    await p.goto(APP + '#/practice/ctw?mode=learn'); await p.waitForTimeout(1500);
    ok(await p.evaluate(() => document.body.dataset.build) === undefined && !!(await p.$('.exam')), 'never in the middle of a task');
    await p.goto(APP + '#/progress'); await p.waitForTimeout(2500);
    ok(await p.evaluate(() => document.body.dataset.build) === 'next' && p.url().endsWith('#/progress'), 'moving between tabs switches to it', p.url());
  } finally { for (const f in keep) fs.writeFileSync(path.join(DIST, f), keep[f]); }
  ok(!errs.length, 'no page errors', errs.join('|')); await b.close(); console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
