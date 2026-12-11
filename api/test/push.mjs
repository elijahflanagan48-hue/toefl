// Web Push tests: a fake push service on 127.0.0.1 receives what the Worker sends; every message is decrypted
// here with Node's own crypto (RFC 8291) and the VAPID token is verified (RFC 8292).
import http from 'node:http';
import crypto from 'node:crypto';

const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
const sleep = ms => new Promise(r => setTimeout(r, ms));

function device() {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  return { ecdh, pub: ecdh.getPublicKey(), auth: crypto.randomBytes(16) };
}

function decrypt(dev, buf) {
  const salt = buf.subarray(0, 16), idlen = buf[20], asPub = buf.subarray(21, 21 + idlen), ct = buf.subarray(21 + idlen);
  const shared = dev.ecdh.computeSecret(asPub);
  const ikm = hmac(hmac(dev.auth, shared), Buffer.concat([Buffer.from('WebPush: info\0'), dev.pub, asPub, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12);
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(ct.subarray(ct.length - 16));
  let pt = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  let end = pt.length - 1; while (end > 0 && pt[end] === 0) end--;
  if (pt[end] !== 2) throw new Error('no last-record delimiter');
  return JSON.parse(pt.subarray(0, end).toString());
}

function vapidOk(header, aud) {
  const m = /^vapid t=([^,]+), k=(.+)$/.exec(header || '');
  if (!m) return false;
  const [h, c, s] = m[1].split('.');
  const claims = JSON.parse(Buffer.from(c, 'base64url'));
  if (claims.aud !== aud || !(claims.exp > Date.now() / 1000) || !claims.sub) return false;
  const pub = Buffer.from(m[2], 'base64url');
  const key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') }, format: 'jwk' });
  return crypto.verify('sha256', Buffer.from(h + '.' + c), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'));
}

export async function pushTests({ call, ok, T, code, tag }) {
  console.log('\n— push');
  const got = [];
  const srv = http.createServer((req, res) => {
    const parts = []; req.on('data', d => parts.push(d));
    req.on('end', () => { got.push({ path: req.url, headers: req.headers, body: Buffer.concat(parts) }); res.writeHead(req.url === '/gone' ? 410 : 201); res.end(); });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port;
  const subOf = (dev, path) => ({ endpoint: base + path, keys: { p256dh: dev.pub.toString('base64url'), auth: dev.auth.toString('base64url') } });
  const take = async (path, ms = 4000) => { const t0 = Date.now(); for (;;) { const i = got.findIndex(g => g.path === path); if (i >= 0) return got.splice(i, 1)[0]; if (Date.now() - t0 > ms) return null; await sleep(50); } };
  const msgOf = (dev, g) => { try { return decrypt(dev, g.body); } catch (e) { return { error: String(e) }; } };

  try {
    let r = await call('GET', '/push/key');
    ok(r.data.enabled === true && r.data.key?.length === 87, 'push: public key is served');

    r = await call('POST', '/auth/register', { json: { name: 'Пуш Ученик', email: `p-${tag}@x.io`, password: 'student-pass-9', code } });
    const P = r.data.token, pid = r.data.user.id;
    const sd = device(), td = device();
    r = await call('POST', '/push/subscribe', { token: P, json: { endpoint: 'http://evil.example/x', keys: subOf(sd, '/s').keys } });
    ok(r.status === 400 && r.data.error === 'bad_endpoint', 'push: non-https endpoint rejected');
    r = await call('POST', '/push/subscribe', { json: subOf(sd, '/s') });
    ok(r.status === 401, 'push: subscribing needs a session');
    r = await call('POST', '/push/subscribe', { token: P, json: subOf(sd, '/s') });
    ok(r.status === 200 && r.data.devices === 1, 'push: student device subscribed');
    r = await call('POST', '/push/subscribe', { token: T, json: subOf(td, '/t') });
    ok(r.status === 200, 'push: teacher device subscribed');

    r = await call('POST', '/push/test', { token: P });
    ok(r.data.sent === 1, 'push: test message sent', JSON.stringify(r.data));
    let g = await take('/s');
    ok(g && g.headers['content-encoding'] === 'aes128gcm' && Number(g.headers.ttl) > 0, 'push: aes128gcm + TTL headers');
    ok(g && vapidOk(g.headers.authorization, base), 'push: VAPID token valid for the push service origin');
    ok(g && msgOf(sd, g).body === 'Уведомления работают', 'push: payload decrypts on the device', g && JSON.stringify(msgOf(sd, g)));

    // teacher assigns a task → the student hears about it
    r = await call('POST', '/teacher/assignments', { token: T, json: { title: 'Read in Daily Life', spec: { section: 'R', task: 'rdl', mode: 'learn' }, student_id: pid, due_at: Date.now() + 3 * 36e5 } });
    const asg = r.data.id;
    g = await take('/s');
    let m = g && msgOf(sd, g);
    ok(m && m.title === 'Новое задание от учителя' && m.body.startsWith('Read in Daily Life · до ') && m.url === '#/today', 'push: student gets a new assignment', JSON.stringify(m));

    // student sends a writing → the teacher hears about it
    r = await call('POST', '/submissions', { token: P, json: { section: 'W', task: 'eml', text: 'Dear Professor, thank you.' } });
    const ws = r.data.id;
    g = await take('/t');
    m = g && msgOf(td, g);
    ok(m && m.title === 'Новая работа на проверку' && m.body === 'Пуш Ученик · Email' && m.url === '#/t/review/' + ws, 'push: teacher gets a sent work', JSON.stringify(m));

    // teacher grades → the student hears about the first grade only
    await call('POST', `/teacher/submissions/${ws}/rating`, { token: T, json: { score: 4 } });
    g = await take('/s');
    m = g && msgOf(sd, g);
    ok(m && m.title === 'Работа проверена' && m.body === 'Email · 4 из 5' && m.url === '#/work/' + ws, 'push: student gets the grade', JSON.stringify(m));
    await call('POST', `/teacher/submissions/${ws}/rating`, { token: T, json: { score: 5 } });
    ok(!(await take('/s', 1200)), 'push: a corrected grade is silent');

    // deadline reminder: once per assignment
    r = await call('POST', '/teacher/push/remind', { token: T });
    g = await take('/s');
    m = g && msgOf(sd, g);
    ok(m && m.title === 'Скоро срок' && /^Read in Daily Life — до (сегодня|завтра) в \d\d:\d\d$/.test(m.body), 'push: deadline reminder', JSON.stringify(m));
    await call('POST', '/teacher/push/remind', { token: T });
    ok(!(await take('/s', 1200)), 'push: the reminder is sent only once');
    r = await call('POST', '/teacher/push/remind', { token: P });
    ok(r.status === 403, 'push: students cannot run reminders');

    // a finished assignment gets no reminder
    r = await call('POST', '/teacher/assignments', { token: T, json: { title: 'CtW', spec: { section: 'R', task: 'ctw', mode: 'learn' }, student_id: pid, due_at: Date.now() + 5 * 36e5 } });
    const asg2 = r.data.id; await take('/s');
    const at = (await call('POST', '/attempts', { token: P, json: { kind: 'practice', mode: 'learn', section: 'R', task: 'ctw', assignment_id: asg2 } })).data.id;
    await call('POST', `/attempts/${at}/finish`, { token: P });
    await call('POST', '/teacher/push/remind', { token: T });
    ok(!(await take('/s', 1200)), 'push: no reminder for work already done');

    // a mock: its writing inside is silent, the finished mock is announced once
    r = await call('POST', '/teacher/assignments', { token: T, json: { title: 'Пробник 1', spec: { section: 'M', task: 'T1' }, student_id: pid } });
    const masg = r.data.id; await take('/s');
    const ma = (await call('POST', '/attempts', { token: P, json: { kind: 'mock', mode: 'exam', task: 'T1', assignment_id: masg } })).data.id;
    await call('POST', '/submissions', { token: P, json: { section: 'W', task: 'dsc', text: 'I agree with Claire.', attempt_id: ma, assignment_id: masg } });
    await call('POST', `/attempts/${ma}/finish`, { token: P });
    g = await take('/t');
    m = g && msgOf(td, g);
    ok(m && m.title === 'Пробник пройден' && m.url === '#/mock/result/' + ma, 'push: teacher gets the finished mock', JSON.stringify(m));
    ok(!(await take('/t', 1000)), 'push: writing inside a mock is not announced separately');

    // the teacher's own runs notify nobody
    await call('POST', '/submissions', { token: T, json: { section: 'W', task: 'eml', text: 'Teacher test.' } });
    ok(!(await take('/t', 1000)), 'push: teacher test work is silent');

    // a device signed in by someone else moves to that person; unsubscribing and dead endpoints
    r = await call('POST', '/auth/register', { json: { name: 'Второй', email: `p2-${tag}@x.io`, password: 'student-pass-8', code } });
    const P2 = r.data.token;
    await call('POST', '/push/subscribe', { token: P2, json: subOf(sd, '/s') });
    r = await call('POST', '/push/test', { token: P });
    ok(r.data.devices === 0, 'push: the device now belongs to the second student');
    r = await call('POST', '/push/test', { token: P2 });
    ok(r.data.sent === 1, 'push: and he receives on it'); await take('/s');
    await call('DELETE', '/push/subscribe', { token: P2, json: { endpoint: base + '/s' } });
    r = await call('POST', '/push/test', { token: P2 });
    ok(r.data.devices === 0, 'push: unsubscribe removes the device');
    await call('POST', '/push/subscribe', { token: P2, json: subOf(device(), '/gone') });
    r = await call('POST', '/push/test', { token: P2 });
    await take('/gone');
    const r2 = await call('POST', '/push/test', { token: P2 });
    ok(r.data.failed === 1 && r2.data.devices === 0, 'push: an expired endpoint (410) is dropped');
    void asg;
  } finally { srv.close(); }
}
