// E2E: «Забыли пароль?» on a computer and a phone. Setup: same as e2e.cjs. A fake mail service listens on :8899 (api/test/dev-vars.mjs).
const { chromium } = require('playwright'); const http = require('http');
const APP = 'http://localhost:4173/'; let pass = 0, fail = 0;
const ok = (c, n, x = '') => { c ? pass++ : fail++; console.log(c ? '  ✓' : '  ✗', n, c ? '' : x); };
(async () => {
  const got = []; const srv = http.createServer((q, r) => { let b = ''; q.on('data', d => b += d); q.on('end', () => { got.push(JSON.parse(b)); r.end('{"ok":true}'); }); }).listen(8899, '127.0.0.1');
  const b = await chromium.launch(), errs = [];
  for (const [w, h, email, home] of [[1440, 900, 'anna@example.com', 'today'], [390, 844, 'teacher@example.com', 't/home']]) {
    const p = await (await b.newContext({ viewport: { width: w, height: h } })).newPage(); p.on('pageerror', e => errs.push(e.message));
    await p.goto(APP + '#/login'); await p.waitForTimeout(1000);
    await p.fill('#email', email); await p.screenshot({ path: `/tmp/forgot-1-${w}.png` }); await p.click('a[href="#/forgot"]'); await p.waitForTimeout(500);
    ok(await p.inputValue('#email') === email, w + ': email is carried over');
    await p.click('button[type=submit]'); await p.waitForSelector('.auth-sent'); await p.waitForTimeout(700);
    ok(/Проверьте почту/.test(await p.textContent('.auth-sent')), w + ': confirmation'); ok(/через \d+ с/.test(await p.textContent('#again')) && await p.isDisabled('#again'), w + ': «ещё раз» after a minute'); await p.screenshot({ path: `/tmp/forgot-2-${w}.png` });
    const link = /#\/reset\?token=[\w-]+/.exec(got.shift()?.link || '')?.[0]; ok(!!link, w + ': letter sent');
    await p.goto(APP + link); await p.waitForTimeout(500); await p.fill('#password', 'brand-new-1'); await p.screenshot({ path: `/tmp/forgot-3-${w}.png` });
    await p.click('button[type=submit]'); await p.waitForTimeout(1800);
    ok(p.url().endsWith('#/' + home), w + ': signed in with the new password', p.url());
    await p.goto(APP + link); await p.waitForTimeout(700); await p.waitForTimeout(600);
    ok(/устарела/.test(await p.textContent('.auth-sent').catch(() => '')), w + ': a used link is refused, also when signed in', p.url());
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), w + ': no horizontal scroll');
  }
  ok(!errs.length, 'no page errors', errs.join('|')); await b.close(); srv.close(); console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
