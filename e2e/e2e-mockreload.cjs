// E2E: a page reload in the middle of a mock. Answers, place and clock go on; the time of the reload counts; finished parts cannot be reopened.
// Setup: same as e2e.cjs (run it first).
const { chromium } = require('playwright');
const APP = 'http://localhost:4173/';
let pass = 0, fail = 0;
const ok = (c, n, x = '') => { c ? pass++ : fail++; console.log(c ? '  ✓' : '  ✗', n, c ? '' : x); };
const FAKE_AUDIO = () => { window.__len = 7000; window.Audio = class { constructor(src) { this.src = src; this.paused = true; this.off = 0; this.t0 = 0; this.duration = 7; }
  get currentTime() { return this.off + (this.paused ? 0 : (Date.now() - this.t0) / 1000); } set currentTime(v) { this.off = v; window.__seek = v; }
  play() { this.paused = false; this.t0 = Date.now(); this.h = setTimeout(() => { this.paused = true; this.onended && this.onended(); }, window.__len - this.off * 1000); return Promise.resolve(); } pause() { this.off = this.currentTime; this.paused = true; clearTimeout(this.h); } }; };
const sec = t => { const m = /^(\d+):(\d\d)$/.exec((t || '').trim()); return m ? +m[1] * 60 + +m[2] : NaN; };
(async () => {
  const b = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] }), errs = [];
  const c = await b.newContext({ viewport: { width: 1200, height: 850 }, permissions: ['microphone'] });
  await c.addInitScript(FAKE_AUDIO);
  const p = await c.newPage(); p.on('pageerror', e => errs.push(e.message));
  const left = async () => sec(await p.evaluate(() => document.querySelector('.xtime')?.textContent));
  const txt = s => p.evaluate(s => document.querySelector(s)?.textContent || '', s);
  const ss = k => p.evaluate(k => JSON.parse(sessionStorage.getItem(k)), k);
  const until = async (fn, ms = 40000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await p.evaluate(fn).catch(() => false)) return true; await p.waitForTimeout(100); } return false; };
  const reload = async (away = 0) => { await p.goto('about:blank'); if (away) await p.waitForTimeout(away); await p.goBack(); await p.waitForTimeout(1500); };
  const jump = async (at, route, h) => { await p.goto(APP + '#/today'); await p.waitForTimeout(300); await p.evaluate(([at, route]) => { const f = JSON.parse(sessionStorage.getItem('nt.mockflow')); f.at = at; f.route = route; sessionStorage.setItem('nt.mockflow', JSON.stringify(f)); }, [at, route]); await p.goto(APP + h); await p.waitForTimeout(1500); };
  await p.goto(APP + '#/login'); await p.waitForTimeout(700);
  await p.fill('#email', 'teacher@example.com'); await p.fill('#password', 'teacher-pass-1'); await p.click('button[type=submit]'); await p.waitForTimeout(1500);
  await p.goto(APP + '#/mock'); await p.waitForTimeout(900); await p.click('[data-act="mock-start"]'); await p.waitForTimeout(600); await p.click('[data-act="mock-go"][data-id="T1"]'); await p.waitForTimeout(1500);

  // Reading: letters typed, moved on, reload, back
  await p.locator('.lb').first().focus(); await p.keyboard.type('abc'); const typed = await p.$$eval('.lb', e => e.map(x => x.value).join(''));
  await p.click('[data-act="pr-next"]'); await p.waitForTimeout(3200);
  const scr = await txt('.xq-n'), r0 = await left();
  await p.reload(); await p.waitForTimeout(1500);
  const r1 = await left();
  ok(await txt('.xq-n') === scr, 'Reading: same screen after a reload', await txt('.xq-n'));
  ok(r1 <= r0 && r1 >= r0 - 5, 'Reading: the clock goes on, no fresh 20 minutes', `${r0} → ${r1}`);
  await reload(6000); const r2 = await left();
  ok(r1 - r2 >= 6 && r1 - r2 <= 11, 'Reading: time away counts', `${r1} → ${r2}`);
  await p.click('[data-act="pr-back"]'); await p.waitForTimeout(300);
  ok(typed.length === 3 && await p.$$eval('.lb', e => e.map(x => x.value).join('')) === typed, 'Reading: typed letters are kept', typed);
  ok(!/"stem"|"text"/.test(JSON.stringify(await ss('nt.mockpart'))), 'task texts are not kept on the device');

  // no connection when the module is sent
  await p.route('**/attempts/*/responses', r => r.abort());
  await p.evaluate(() => { const d = JSON.parse(sessionStorage.getItem('nt.mockpart')); const f = () => { d.left = 1; d.t = Date.now() - 5000; sessionStorage.setItem('nt.mockpart', JSON.stringify(d)); }; window.addEventListener('pagehide', f); document.addEventListener('visibilitychange', f); });
  await p.reload(); await p.waitForTimeout(1500);
  ok(!!(await p.$('[data-act="mock-retry"]')), 'time ran out while away + no connection: answers wait, «Повторить»', (await txt('#app')).slice(0, 80));
  await p.unroute('**/attempts/*/responses'); await p.click('[data-act="mock-retry"]'); await p.waitForTimeout(1800);
  ok((await p.evaluate(() => location.hash)).includes('R:lower') && await left() >= 535, 'module sent, next one starts with its own time', await p.evaluate(() => location.hash));
  await p.goto(APP + '#/practice/mock?mock=1&part=R:M1'); await p.waitForTimeout(1200);
  ok((await p.evaluate(() => location.hash)).includes('R:lower'), 'a finished module cannot be reopened');

  // Listening
  await jump(2, {}, '#/listen/mock?mock=1&part=L:M1'); await p.waitForTimeout(2500);
  const l0 = await left(); await p.reload(); await p.waitForTimeout(1200);
  const sk = await p.evaluate(() => window.__seek);
  ok(sk >= 2 && sk <= 6, 'Listening: the recording goes on from the same second', String(sk));
  await until(() => !!document.querySelector('.opts .opt'), 9000); await p.click('.opts .opt >> nth=1'); await p.waitForTimeout(1200);
  const q = await txt('.xq-n'), l1 = await left(); await p.reload(); await p.waitForTimeout(1500); const l2 = await left();
  ok(await txt('.xq-n') === q && !!(await p.$('.opts .opt.sel, .opts .opt.on, .opts .opt[aria-checked="true"], .opts .opt[aria-pressed="true"]')), 'Listening: same question, answer kept, recording not replayed', await p.evaluate(() => document.querySelector('.opts')?.innerHTML.slice(0, 200)));
  ok(l0 < 1080 && l2 <= l1 && l2 >= l1 - 5, 'Listening: the clock goes on', `${l0} ${l1} → ${l2}`);

  // Writing
  await jump(5, {}, '#/write/eml?mock=1&mode=timed'); await p.fill('#wtext', 'Dear Professor, I am writing to ask'); await p.waitForTimeout(3000);
  const w0 = await left(); await p.reload(); await p.waitForTimeout(1500); const w1 = await left();
  ok(await p.inputValue('#wtext') === 'Dear Professor, I am writing to ask' && w1 <= w0 && w1 >= w0 - 5 && w0 < 419, 'Email: text and clock go on', `${w0} → ${w1}`);
  await jump(4, {}, '#/practice/mock?mock=1&part=W:bas'); await p.waitForTimeout(3000); const b0 = await left(); await p.reload(); await p.waitForTimeout(1500);
  ok(await left() <= b0 && b0 < 358, 'Build a Sentence: the clock goes on', `${b0} → ${await left()}`);

  // Speaking
  await jump(7, {}, '#/speak/lrp?mock=1&mode=timed');
  const goOn = async () => { await p.click('[data-act="s-mic"]'); await p.waitForSelector('[data-act="s-go"]'); await p.click('[data-act="s-go"]'); const t = await txt('[data-act="s-start"]'); await p.click('[data-act="s-start"]'); return t; };
  await goOn();
  ok(await until(() => { const d = JSON.parse(sessionStorage.getItem('nt.mockpart') || 'null'); return d?.parts?.[0] === 'u' && /Предложение 2 из 7/.test(document.body.innerText); }, 60000), 'Speaking: first answer is on the server');
  const sub = (await ss('nt.mockpart')).subId; await p.reload(); await p.waitForTimeout(1500);
  ok(/предложения 2/.test(await goOn()), 'Speaking: goes on from sentence 2');
  ok(await until(() => /Говорите/.test(document.body.innerText) && /Предложение 2 из 7/.test(document.body.innerText), 30000), 'sentence 2 is being recorded');
  await p.reload(); await p.waitForTimeout(1500);
  ok(/предложения 3/.test(await goOn()), 'an answer cut off while recording cannot be redone');
  ok((await ss('nt.mockpart')).subId === sub, 'the same work is continued');
  ok(await until(() => /speak\/int/.test(location.hash), 150000), 'the part is sent and the interview starts', await txt('.spk'));
  ok(errs.length === 0, 'no page errors', errs.join(' | '));
  await b.close(); console.log(`\nmock reload e2e: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
