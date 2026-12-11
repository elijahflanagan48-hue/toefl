// E2E: notifications. The browser's push service is replaced by a fake one on 127.0.0.1 (real keys, real encryption);
// the service worker's push handler is driven through CDP. Needs: API with .dev.vars (node api/test/dev-vars.mjs), vite preview on :4173.
const { chromium, devices } = require('playwright');
const http = require('http'), crypto = require('crypto'), fs = require('fs');
const APP = 'http://localhost:4173/', API = 'http://127.0.0.1:8787', OUT = process.argv[2] || '/tmp/e2e-push';
let pass = 0, fail = 0;
const ok = (c, n, x = '') => { c ? pass++ : fail++; console.log(c ? '  ✓' : '  ✗', n, c ? '' : x); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
function decrypt(dev, buf) {
  const salt = buf.subarray(0, 16), idlen = buf[20], asPub = buf.subarray(21, 21 + idlen), ct = buf.subarray(21 + idlen);
  const ikm = hmac(hmac(dev.auth, dev.ecdh.computeSecret(asPub)), Buffer.concat([Buffer.from('WebPush: info\0'), dev.pub, asPub, Buffer.from([1])]));
  const prk = hmac(salt, ikm), d = crypto.createDecipheriv('aes-128-gcm', hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16), hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12));
  d.setAuthTag(ct.subarray(ct.length - 16));
  const pt = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  return JSON.parse(pt.subarray(0, pt.lastIndexOf(2)).toString());
}
const call = async (m, p, tok, b) => { const r = await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: b ? JSON.stringify(b) : undefined }); return r.json().catch(() => ({})); };

/* replaces PushManager with one that "subscribes" to the fake push service; state survives reloads */
function stub({ ep, keys }) {
  const K = 'stub.sub';
  const make = () => ({ endpoint: ep, options: { applicationServerKey: null }, toJSON: () => ({ endpoint: ep, keys }), unsubscribe: async () => { localStorage.removeItem(K); return true; } });
  PushManager.prototype.getSubscription = async function () { return localStorage.getItem(K) ? make() : null; };
  PushManager.prototype.subscribe = async function () { localStorage.setItem(K, '1'); return make(); };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const got = [];
  const srv = http.createServer((req, res) => { const p = []; req.on('data', d => p.push(d)); req.on('end', () => { got.push({ path: req.url, body: Buffer.concat(p) }); res.writeHead(201); res.end(); }); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port;
  const take = async (path, ms = 5000) => { const t0 = Date.now(); for (;;) { const i = got.findIndex(g => g.path === path); if (i >= 0) return got.splice(i, 1)[0]; if (Date.now() - t0 > ms) return null; await sleep(60); } };

  // teacher (first account on a fresh database, or the usual e2e one)
  let T;
  if ((await call('GET', '/auth/status')).needs_setup) T = (await call('POST', '/auth/setup', null, { name: 'Илья', email: 'teacher@example.com', password: 'teacher-pass-1' })).token;
  else T = (await call('POST', '/auth/login', null, { email: process.env.TEACHER || 'teacher@example.com', password: 'teacher-pass-1' })).token;
  const code = (await call('GET', '/teacher/groups', T)).groups[0].code;

  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const dev = { ecdh, pub: ecdh.getPublicKey(), auth: crypto.randomBytes(16) };
  const keys = { p256dh: dev.pub.toString('base64url'), auth: dev.auth.toString('base64url') };

  const b = await chromium.launch({ channel: 'chromium' }); const errs = []; // full Chromium: the headless shell always reports notifications as denied
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.grantPermissions(['notifications'], { origin: APP.replace(/\/$/, '') });
  await ctx.addInitScript(stub, { ep: base + '/s', keys });
  const s = await ctx.newPage(); s.on('pageerror', e => errs.push(e.message));
  await s.goto(APP + '#/join?code=' + code); await s.waitForTimeout(700);
  await s.fill('#name', 'Пуш Тестов'); await s.fill('#email', 'push' + Date.now() + '@example.com'); await s.fill('#password', 'student-pass-1');
  await s.click('button[type=submit]'); await s.waitForTimeout(1500);
  const sid = (await s.evaluate(() => fetch('http://127.0.0.1:8787/me', { headers: { Authorization: 'Bearer ' + localStorage.getItem('nt.token') } }).then(r => r.json()))).user.id;

  await s.goto(APP + '#/today'); await s.waitForSelector('.pushask', { timeout: 8000 }).catch(() => {});
  ok(!!(await s.$('.pushask [data-act="push-ask"]')), 'today: invitation to turn notifications on');
  await s.screenshot({ path: OUT + '/today-ask.png' });
  await s.click('.pushask [data-act="push-ask"]'); await s.waitForTimeout(1200);
  ok(!(await s.$('.pushask')), 'today: invitation gone once turned on');

  await call('POST', '/teacher/assignments', T, { title: 'Read in Daily Life', spec: { section: 'R', task: 'rdl', mode: 'learn' }, student_id: sid, due_at: Date.now() + 864e5 * 2 });
  let g = await take('/s'), m = g && decrypt(dev, g.body);
  ok(m && m.title === 'Новое задание от учителя' && m.body.startsWith('Read in Daily Life'), 'device subscribed from the page receives the new assignment', JSON.stringify(m));

  await s.goto(APP + '#/profile'); await s.waitForTimeout(1200);
  ok((await s.textContent('[data-act="push-off"]'))?.includes('включены'), 'profile: notifications shown as on');
  await s.screenshot({ path: OUT + '/profile-on.png', fullPage: true });
  await s.click('[data-act="push-test"]'); g = await take('/s'); m = g && decrypt(dev, g.body);
  ok(m && m.body === 'Уведомления работают', 'profile: test message arrives', JSON.stringify(m));

  // the service worker shows what arrives
  const cdp = await ctx.newCDPSession(s);
  await cdp.send('ServiceWorker.enable');
  let regId = null; cdp.on('ServiceWorker.workerRegistrationUpdated', e => { for (const r of e.registrations) if (!r.isDeleted) regId = r.registrationId; });
  await s.reload(); await s.waitForTimeout(1500);
  if (regId) {
    await cdp.send('ServiceWorker.deliverPushMessage', { origin: APP.replace(/\/$/, ''), registrationId: regId, data: JSON.stringify({ title: 'Работа проверена', body: 'Email · 4 из 5', url: '#/work/1', tag: 'graded-1' }) });
    await s.waitForTimeout(800);
    const shown = await s.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map(n => ({ t: n.title, b: n.body, u: n.data && n.data.url })));
    ok(shown.some(n => n.t === 'Работа проверена' && n.b === 'Email · 4 из 5' && n.u === '#/work/1'), 'service worker shows the notification with its link', JSON.stringify(shown));
  } else ok(false, 'service worker registration found');

  // off → the server forgets the device
  await s.click('[data-act="push-off"]'); await s.waitForTimeout(900);
  ok(!!(await s.$('[data-act="push-on"]')), 'profile: turned off, button to turn on again');
  const tr = await s.evaluate(() => fetch('http://127.0.0.1:8787/push/test', { method: 'POST', headers: { Authorization: 'Bearer ' + localStorage.getItem('nt.token') } }).then(r => r.json()));
  ok(tr.devices === 0, 'server has no device after turning off', JSON.stringify(tr));

  // on again, then sign out → the device stops receiving this account
  await s.click('[data-act="push-on"]'); await s.waitForTimeout(1000);
  await s.click('[data-act="logout"]'); await s.waitForTimeout(1200);
  await call('POST', '/teacher/assignments', T, { title: 'CtW', spec: { section: 'R', task: 'ctw', mode: 'learn' }, student_id: sid });
  ok(!(await take('/s', 1500)), 'signed out: no more messages on this device');

  // iPhone in Safari (not added to the Home Screen): explain how to get notifications
  const ictx = await b.newContext({ ...devices['iPhone 13'] });
  const ip = await ictx.newPage(); ip.on('pageerror', e => errs.push(e.message));
  const reg2 = await call('POST', '/auth/register', null, { email: 'ios' + Date.now() + '@example.com', name: 'Айфон', password: 'student-pass-1', code });
  await ip.goto(APP); await ip.evaluate(t => localStorage.setItem('nt.token', t), reg2.token);
  await ip.goto(APP + '#/today'); await ip.reload(); await ip.waitForTimeout(1500);
  ok((await ip.textContent('.pushask').catch(() => ''))?.includes('экран «Домой»'), 'iPhone: hint to add to the Home Screen');
  await ip.goto(APP + '#/profile'); await ip.waitForTimeout(1200);
  ok((await ip.textContent('.g-prof'))?.includes('На iPhone и iPad уведомления приходят только'), 'iPhone: profile explains the Home Screen step');
  await ip.screenshot({ path: OUT + '/iphone-profile.png', fullPage: true });

  // teacher on a desktop: the block is there too
  const tc = await b.newContext({ viewport: { width: 1440, height: 900 } });
  await tc.grantPermissions(['notifications'], { origin: APP.replace(/\/$/, '') });
  await tc.addInitScript(stub, { ep: base + '/t', keys });
  const tp = await tc.newPage(); tp.on('pageerror', e => errs.push(e.message));
  await tp.goto(APP); await tp.evaluate(t => localStorage.setItem('nt.token', t), T);
  await tp.reload(); await tp.waitForTimeout(1200); await tp.evaluate(() => { location.hash = '#/profile'; }); await tp.waitForTimeout(1500);
  if (process.env.DBG) { console.log(tp.url(), (await tp.evaluate(() => document.getElementById('app').innerText)).slice(0, 300)); await tp.screenshot({ path: OUT + '/dbg.png' }); }
  ok((await tp.textContent('.g-prof'))?.includes('Ученик сдал работу на проверку'), 'teacher profile: notifications block');
  await tp.click('[data-act="push-on"]'); await tp.waitForTimeout(1000);
  await tp.screenshot({ path: OUT + '/teacher-profile.png' });
  const st2 = await call('POST', '/auth/register', null, { email: 'w' + Date.now() + '@example.com', name: 'Пишущий', password: 'student-pass-1', code });
  await call('POST', '/submissions', st2.token, { section: 'W', task: 'dsc', text: 'I agree.' });
  g = await take('/t'); m = g && decrypt(dev, g.body);
  ok(m && m.title === 'Новая работа на проверку' && m.body === 'Пишущий · Academic Discussion', 'teacher receives a sent work', JSON.stringify(m));

  ok(!errs.length, 'no page errors', errs.join(' | '));
  await b.close(); srv.close();
  console.log(`\npush e2e: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
