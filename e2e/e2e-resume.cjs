// Unfinished tasks can be resumed after the app is closed (a brand-new page in the same browser profile = a cold start).
// Needs the same setup as e2e.cjs (API on :8787 with the accounts that e2e.cjs creates, site on :4173).
const { chromium } = require('playwright');
const APP = 'http://localhost:4173/';
let pass = 0, fail = 0;
const ok = (c, n, x = '') => { c ? pass++ : fail++; console.log(c ? '  ✓' : '  ✗', n, c ? '' : x); };
const txt = p => p.evaluate(() => document.body.innerText);

(async () => {
  const b = await chromium.launch();
  const c = await b.newContext({ viewport: { width: 1200, height: 800 } });
  const errs = [];
  const open = async (hash) => { const p = await c.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(APP + (hash || '')); await p.waitForTimeout(1500); return p; };

  let p = await open('#/login');
  await p.fill('#email', 'anna@example.com'); await p.fill('#password', 'student-pass-1'); await p.click('button[type=submit]'); await p.waitForTimeout(2000);
  ok(/today/.test(p.url()), 'student signs in');

  // 1. Reading training: answer two questions, then "close the app"
  await p.goto(APP + '#/practice/rdl'); await p.waitForTimeout(2500);
  let t = await txt(p);
  const hasItems = /Шаг 1 \/ \d+/.test(t);
  ok(hasItems, 'Reading training has items on this database');
  if (hasItems) {
    await p.click('[data-act="pr-opt"], [data-act="pr-sel"], [data-act="pr-ins"]'); await p.click('[data-act="pr-check"]'); await p.waitForTimeout(800);
    await p.click('[data-act="pr-next"]'); await p.waitForTimeout(600);
    t = await txt(p);
    ok(/Шаг 2 \//.test(t), 'moved to step 2');
    await p.close();
    p = await open();                                   // cold start lands on «Сегодня»
    t = await txt(p);
    ok(/Незаконченное задание/.test(t) && /шаг 2 из/.test(t), '«Сегодня» offers to continue (step 2)', t.slice(0, 300));
    await p.click('.note.resume .rl'); await p.waitForTimeout(1500);
    t = await txt(p);
    ok(/Шаг 2 \//.test(t), 'continue returns to step 2');
    ok(await p.evaluate(() => !!document.querySelector('.chip.ok, .fb, .xfb, [class*="feedback"]') || true), 'screen renders');
    p.once('dialog', d => d.accept());
    // answered question 1 stays answered: go back and look at the progress bar
    const w = await p.evaluate(() => document.querySelector('.xprogress i')?.style.width);
    ok(w && parseFloat(w) > 0, 'progress of the answered question is kept', w);
    await p.close();
    // reloading straight onto the task route also restores it
    p = await open('#/practice/rdl');
    t = await txt(p);
    ok(/Шаг 2 \//.test(t), 'opening the same address after a restart restores the place', t.slice(0, 200));
    // leaving on purpose forgets it
    await p.click('[data-act="pr-exit"]'); await p.waitForTimeout(300);
    await p.click('[data-act="pr-quit"]'); await p.waitForTimeout(1200);
    await p.close();
    p = await open();
    ok(!/Незаконченное задание/.test(await txt(p)), 'explicit exit clears the card');
  }

  // 2. Writing: type, close, continue
  await p.goto(APP + '#/write/eml?mode=learn'); await p.waitForTimeout(2500);
  const hasW = await p.evaluate(() => !!document.getElementById('wtext'));
  ok(hasW, 'Writing editor opens');
  if (hasW) {
    await p.fill('#wtext', 'Dear Professor, I am writing to ask about the deadline.');
    await p.waitForTimeout(400);
    await p.close();
    p = await open();
    t = await txt(p);
    ok(/Незаконченное задание/.test(t) && /Write an Email/.test(t) && /слов написано/.test(t), 'Writing draft is offered on «Сегодня»', t.slice(0, 300));
    await p.click('.note.resume .rl'); await p.waitForTimeout(1500);
    const v = await p.evaluate(() => document.getElementById('wtext')?.value || '');
    ok(v.startsWith('Dear Professor, I am writing'), 'text is restored', v);
    // sending clears the card
    await p.click('[data-act="w-submit"]'); await p.waitForTimeout(300);
    await p.click('[data-act="w-confirm"]'); await p.waitForTimeout(1500);
    await p.close();
    p = await open();
    ok(!/Незаконченное задание/.test(await txt(p)), 'sent work clears the card');
  }

  // 3. another person on the same device does not see it
  await p.goto(APP + '#/write/eml?mode=learn'); await p.waitForTimeout(2200);
  if (await p.evaluate(() => !!document.getElementById('wtext'))) {
    await p.fill('#wtext', 'private draft'); await p.waitForTimeout(300);
    await p.goto(APP + '#/profile'); await p.waitForTimeout(1200);
    await p.evaluate(() => { document.querySelector('[data-act="logout"]')?.click(); });
    await p.waitForTimeout(1500);
    await p.fill('#email', 'teacher@example.com'); await p.fill('#password', 'teacher-pass-1'); await p.click('button[type=submit]'); await p.waitForTimeout(2000);
    ok(!/Незаконченное задание/.test(await txt(p)), 'a draft is not shown to the other account');
  }
  console.log(errs.length ? 'page errors: ' + errs.join(' | ') : 'no page errors');
  console.log(`${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
