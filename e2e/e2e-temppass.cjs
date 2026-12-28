// E2E: teacher resets → student signs in with the temporary password → sets his own. Setup: same as e2e.cjs.
const { chromium } = require('playwright'); const APP = 'http://localhost:4173/', API = 'http://127.0.0.1:8787'; let pass = 0, fail = 0;
const ok = (c, n, x = '') => { c ? pass++ : fail++; console.log(c ? '  ✓' : '  ✗', n, c ? '' : x); };
const call = async (m, p, t, j) => (await fetch(API + p, { method: m, headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: j && JSON.stringify(j) })).json();
(async () => {
  const T = (await call('POST', '/auth/login', null, { email: 'teacher@example.com', password: 'teacher-pass-1' })).token, code = (await call('GET', '/teacher/groups', T)).groups[0].code;
  const email = 'tp' + Date.now() + '@example.com', S = (await call('POST', '/auth/register', null, { email, name: 'Temp Pass', password: 'student-pass-1', code })).user;
  const tmp = (await call('POST', `/teacher/students/${S.id}/reset-password`, T)).temp_password;
  const b = await chromium.launch(), p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const login = async pw => { await p.goto(APP + '#/login'); await p.waitForTimeout(900); await p.fill('#email', email); await p.fill('#password', pw); await p.click('button[type=submit]'); await p.waitForTimeout(1500); };
  await login(tmp);
  ok(p.url().endsWith('#/password') && !(await p.$('#old')) && !!(await p.$('#new')), 'only the new password is asked', p.url()); await p.screenshot({ path: '/tmp/temppass.png' });
  await p.fill('#new', 'my-own-pass'); await p.click('button[type=submit]'); await p.waitForTimeout(1500); ok(p.url().endsWith('#/today'), 'student is in', p.url());
  await p.goto(APP + '#/password'); await p.waitForTimeout(600); await p.fill('#old', 'wrong-one'); await p.fill('#new', 'next-pass-1'); await p.click('button[type=submit]'); await p.waitForTimeout(900);
  ok(/неверный/.test(await p.textContent('.auth-err')), 'wrong current password: message');
  await p.fill('#old', 'my-own-pass'); await p.click('button[type=submit]'); await p.waitForTimeout(1500); ok(p.url().endsWith('#/today'), 'a mistake does not sign out: second try works', p.url());
  ok(!errs.length, 'no page errors', errs.join('|')); await b.close(); console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
