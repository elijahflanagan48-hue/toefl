// E2E: time limits. Every task shows its exam time; the learning mode has an optional clock; mock modules get the official time and
// their clock follows real time (locked phone, other tab). Setup: same as e2e.cjs (run it first).
const { chromium } = require('playwright');
const fs = require('fs');
const APP = 'http://localhost:4173/', OUT = process.argv[2] || '/tmp/e2e-timing';
let pass = 0, fail = 0;
const ok = (c, n, x = '') => { c ? pass++ : fail++; console.log(c ? '  ✓' : '  ✗', n, c ? '' : x); };
// a "recording" that lasts window.__len ms and reports its position like the real one
const FAKE_AUDIO = () => { window.__len = 300; window.Audio = class { constructor(src) { this.src = src; this.paused = true; this.t0 = 0; this.duration = 5; }
  get currentTime() { return this.paused ? 0 : (Date.now() - this.t0) / 1000; } play() { this.paused = false; this.t0 = Date.now(); this.h = setTimeout(() => { this.paused = true; this.onended && this.onended(); }, window.__len); return Promise.resolve(); } pause() { this.paused = true; clearTimeout(this.h); } }; };
const sec = t => { const m = /^(\+?)(\d+):(\d\d)$/.exec((t || '').trim()); return m ? (m[1] ? -1 : 1) * (+m[2] * 60 + +m[3]) : NaN; };

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] }), errs = [];
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, permissions: ['microphone'] });
  await c.addInitScript(FAKE_AUDIO);
  const p = await c.newPage(); p.on('pageerror', e => errs.push(e.message));
  const left = async () => sec(await p.evaluate(() => document.querySelector('.xtime')?.textContent));
  const info = () => p.evaluate(() => document.querySelector('.xinfo')?.innerText || '');
  const open = async h => { await p.goto(APP + '#/today'); await p.waitForTimeout(150); await p.goto(APP + h); await p.waitForSelector('.exam .xbar, .empty', { timeout: 8000 }).catch(() => {}); await p.waitForTimeout(700); };
  await p.goto(APP + '#/login'); await p.waitForTimeout(700);
  await p.fill('#email', 'teacher@example.com'); await p.fill('#password', 'teacher-pass-1'); await p.click('button[type=submit]'); await p.waitForTimeout(1500);

  // 1. training pages
  for (const [k, n] of [['R', 3], ['L', 4], ['W', 3], ['S', 2]]) {
    await p.goto(APP + '#/train/' + k); await p.waitForTimeout(900);
    const t = await p.$$eval('.tc-time', e => e.map(x => x.innerText));
    ok(t.length === n && t.every(x => /На экзамене:\s.*\d/.test(x)), `train ${k}: every card shows the exam time`, JSON.stringify(t));
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `train ${k}: no horizontal scroll`);
    ok(!!(await p.$('.tswitch input')) === (k !== 'S'), `train ${k}: timer switch ${k !== 'S' ? 'present' : 'not needed (limits always apply)'}`);
    await p.screenshot({ path: `${OUT}/train-${k}.png` });
  }

  // 2. every task, both modes
  const T = [['practice/ctw', 180, 360], ['practice/rdl', 0, 0], ['practice/rap', 300, 300], ['practice/bas', 36, 360], ['listen/lcr', 15, 0], ['listen/lco', 50, 0], ['listen/lan', 0, 0], ['listen/lat', 0, 0], ['write/eml', 420, 420], ['write/dsc', 600, 600]];
  for (const [r, one, all] of T) {
    await p.evaluate(() => localStorage.setItem('nt.learnTimer', 'false'));
    await open(`#/${r}?mode=learn&bank=test`);
    ok(/На экзамене/.test(await info()), `${r} learn: exam time shown`, await info());
    ok(Number.isNaN(await left()), `${r} learn: no clock by default`);
    await p.click('[data-act="learn-timer"]').catch(() => {}); await p.waitForTimeout(150);
    const a = await left();
    ok(a > 0 && (!one || Math.abs(a - one) <= 1), `${r} learn: clock switched on at the exam pace`, a + ' vs ' + one);
    if (r.startsWith('listen')) { await p.waitForTimeout(1300); ok(await left() === a, `${r}: clock waits for the recording`); await p.evaluate(() => { const x = document.querySelector('.ls-audio'); Object.defineProperty(x, 'paused', { get: () => !window.__on, configurable: true }); window.__on = true; }); await p.waitForTimeout(1300); await p.evaluate(() => { window.__on = false; }); }
    await p.waitForTimeout(2300);
    ok(await left() < a, `${r} learn: clock runs`, await left() + ' / ' + a);
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${r}: no horizontal scroll at 390`);
    await p.screenshot({ path: `${OUT}/${r.replace('/', '-')}.png` });
    await p.click('[data-act="learn-timer"]').catch(() => {}); await p.waitForTimeout(150);
    ok(Number.isNaN(await left()), `${r} learn: clock switched off again`);
    await open(`#/${r}?mode=timed&bank=test`);
    const z = await left();
    ok(z > 0 && (!all || (z <= all && z >= all - 4)), `${r} timed: starts at the exam time`, z + ' vs ' + all);
    ok(/На экзамене/.test(await info()) && !(await p.$('[data-act="learn-timer"]')), `${r} timed: exam time shown, clock is obligatory`);
  }
  for (const [h, n] of [['practice/types?type=Vocabulary', 'Reading drill'], ['listen/types?type=Factual&bank=test', 'Listening drill']]) { await open('#/' + h); ok(/На экзамене/.test(await info()), `${n}: exam time shown`, await info()); }
  for (const r of ['lrp', 'int']) { await open(`#/speak/${r}?mode=learn`); ok(/На экзамене: .*\d+ с/.test(await info()), `speak/${r}: exam time shown`, await info()); await p.screenshot({ path: `${OUT}/speak-${r}.png` }); }

  // 3. over the exam time: goes red, nothing is cut off; stops after «Проверить»
  await p.evaluate(() => localStorage.setItem('nt.learnTimer', 'true'));
  await open('#/listen/lcr?mode=learn&bank=test');
  await p.evaluate(() => { const x = document.querySelector('.ls-audio'); Object.defineProperty(x, 'paused', { get: () => !window.__on, configurable: true }); window.__on = true; }); await p.waitForTimeout(1200); await p.evaluate(() => { window.__on = false; });
  await p.waitForTimeout(17500);
  ok(await left() < 0 && await p.$('.xtime.warn') && !!(await p.$('.opts .opt')), 'over time: red «+», the task goes on', String(await left()));
  await p.click('.opts .opt'); await p.click('[data-act="ls-check"]'); await p.waitForTimeout(800);
  const st = await left(); await p.waitForTimeout(2200); ok(await left() === st, 'the clock stops while the explanation is read');
  await p.evaluate(() => localStorage.setItem('nt.learnTimer', 'false'));

  // 4. mock modules
  await p.goto(APP + '#/mock'); await p.waitForTimeout(900); await p.click('[data-act="mock-start"]'); await p.waitForTimeout(600); await p.click('[data-act="mock-go"][data-id="T1"]'); await p.waitForTimeout(1500);
  const near = (v, w) => v <= w && v >= w - 5;
  ok(near(await left(), 1200), 'mock Reading M1: 20:00', String(await left()));
  ok(!(await p.$('.xinfo')), 'mock: no hints under the toolbar');
  const jump = async (at, route) => { await p.evaluate(([at, route]) => { const k = 'nt.mockflow', f = JSON.parse(sessionStorage.getItem(k)); f.at = at; f.route = route; sessionStorage.setItem(k, JSON.stringify(f)); }, [at, route]); };
  const go = async (at, route, h, want, name, len) => { await jump(at, route); await p.goto(APP + '#/today'); await p.waitForTimeout(300); if (len) await p.evaluate(l => { window.__len = l; }, len); await p.goto(APP + h); await p.waitForTimeout(1500); const v = await left(); ok(near(v, want), name, v + ' vs ' + want); return v; };
  await go(1, { R: 'lower' }, '#/practice/mock?mock=1&part=R:lower', 540, 'mock Reading M2: 9:00');
  await go(1, { R: 'upper' }, '#/practice/mock?mock=1&part=R:upper', 540, 'mock Reading M2 (harder): 9:00');
  await go(3, { L: 'lower' }, '#/listen/mock?mock=1&part=L:lower', 420, 'mock Listening M2 (easier): 7:00');
  await go(3, { L: 'upper' }, '#/listen/mock?mock=1&part=L:upper', 660, 'mock Listening M2 (harder): 11:00');
  const l0 = await go(2, {}, '#/listen/mock?mock=1&part=L:M1', 1080, 'mock Listening M1: 18:00', 6000);
  ok(!(await p.$('.opts .opt')), 'recording is playing'); await p.waitForTimeout(3000);
  ok(await left() <= l0 - 2, 'module clock runs during the recording', `${l0} → ${await left()}`);
  await p.waitForSelector('.opts .opt', { timeout: 9000 }); const q0 = await left(); await p.waitForTimeout(27000);
  ok(!!(await p.$('.opts .opt')) && q0 - await left() >= 25, 'no limit per question: the same question is still open after 27 s', `${q0} → ${await left()}`);
  await p.screenshot({ path: OUT + '/mock-L.png' });
  await go(4, {}, '#/practice/mock?mock=1&part=W:bas', 360, 'mock Build a Sentence: 6:00');
  await go(5, {}, '#/write/eml?mock=1&mode=timed', 420, 'mock Email: 7:00');
  await go(6, {}, '#/write/dsc?mock=1&mode=timed', 600, 'mock Discussion: 10:00');

  // locked phone: timers sleep, the clock must not
  await p.clock.install(); await p.reload(); await p.waitForTimeout(1500); await p.clock.runFor(2000);
  const w0 = await left(); await p.clock.fastForward(120000); await p.clock.runFor(1000); const w1 = await left();
  ok(w0 - w1 >= 119 && w0 - w1 <= 124, 'mock: two minutes with the phone locked cost two minutes', `${w0} → ${w1}`);
  ok(errs.length === 0, 'no page errors', errs.join(' | '));
  await b.close(); console.log(`\ntiming e2e: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
