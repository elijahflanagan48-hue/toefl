// E2E: teacher → «Контент» → Mock tests: list, every mock opens in all four sections with keys, assign from the page.
const { chromium } = require('playwright');
const fs = require('fs');
const APP = 'http://localhost:4173/', API = 'http://127.0.0.1:8787', OUT = process.argv[2] || '/tmp/e2e-tmocks';
let pass = 0, fail = 0;
const ok = (c, n, x = '') => { c ? pass++ : fail++; console.log(c ? '  ✓' : '  ✗', n, c ? '' : x); };
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch(), errs = [];
  const p = await (await b.newContext({ viewport: { width: 1200, height: 900 } })).newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto(APP + '#/login'); await p.waitForTimeout(800);
  await p.fill('#email', 'teacher@example.com'); await p.fill('#password', 'teacher-pass-1'); await p.click('button[type=submit]'); await p.waitForTimeout(1200);
  const tok = await p.evaluate(() => localStorage.getItem('nt.token'));
  const api = async path => { const r = await fetch(API + path, { headers: { Authorization: 'Bearer ' + tok } }); return { s: r.status, j: await r.json() }; };
  const list = (await api('/teacher/mocks')).j.mocks;
  await p.goto(APP + '#/t/content'); await p.waitForTimeout(1200);
  ok((await p.$$('.mklist .row')).length === list.length && list.length >= 9, 'content page lists every mock', list.length);
  await p.screenshot({ path: OUT + '/content.png' });
  for (const m of list) {
    const full = (await api('/teacher/mocks/' + m.id)).j; let n = 0; const seen = {};
    for (const s of ['R', 'L', 'W', 'S']) {
      await p.goto(APP + `#/t/mock/${m.id}/${s}`); await p.waitForTimeout(350);
      await p.waitForSelector('#mk-body .mk-it', { timeout: 5000 });
      await p.click('[data-act="mk-open"]');
      seen[s] = await p.evaluate(() => ({ ids: document.querySelectorAll('#mk-body .mk-id').length, key: document.querySelectorAll('#mk-body li.key').length, bad: (document.querySelector('#mk-body').innerText.match(/undefined|NaN|\[object|null/) || [''])[0] }));
      n += seen[s].ids;
      if (['T1', 'T8'].includes(m.id)) await p.screenshot({ path: `${OUT}/${m.id}-${s}.png`, fullPage: true });
    }
    const total = Object.values(full.items).length;
    const mc = Object.values(full.items).reduce((a, i) => a + (i.body.qs || []).filter(q => q.opts).length, 0);
    ok(n === total && seen.R.key + seen.L.key === mc && !Object.values(seen).some(x => x.bad), `${m.id}: ${total} tasks shown, ${mc} keys marked`, JSON.stringify({ n, seen }));
  }
  await p.goto(APP + '#/t/mock/T8/R'); await p.waitForTimeout(600);
  await p.click('[data-act="mk-open"]'); await p.click('[data-act="mk-keys"]');
  ok(await p.evaluate(() => [...document.querySelectorAll('.mk-key')].every(e => !e.offsetParent)), 'answers can be hidden');
  await p.click('[data-act="assign"]'); await p.waitForTimeout(600);
  ok(await p.evaluate(() => { const c = [...document.querySelectorAll('input[name="a-task"]:checked')]; return c.length === 1 && c[0].value === 'M:T8' && !document.querySelector('[data-act="assign-go"]').disabled; }), 'assign opens with this mock ticked');
  await p.screenshot({ path: OUT + '/assign.png' });
  await p.selectOption('#a-to', { index: 0 }); await p.click('[data-act="assign-go"]'); await p.waitForTimeout(900);
  ok((await api('/teacher/mocks/T8')).j.given.length > 0, 'the mock shows who has it');
  await p.setViewportSize({ width: 390, height: 800 });
  for (const h of ['#/t/content', '#/t/mock/T8/R', '#/t/mock/T1/L']) { await p.goto(APP + h); await p.waitForTimeout(700); if (h.includes('mock')) await p.click('[data-act="mk-open"]'); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'phone: no sideways scroll ' + h); await p.screenshot({ path: OUT + '/m' + h.replace(/\W+/g, '-') + '.png' }); }
  const r = await fetch(API + '/teacher/mocks/T8'); ok(r.status === 401, 'closed without sign-in', r.status);
  ok(!errs.length, 'no page errors', errs.join(' | '));
  console.log(`\n${pass} passed, ${fail} failed`); await b.close(); process.exit(fail ? 1 : 0);
})();
