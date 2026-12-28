// Forgotten password: a fake mail service on 127.0.0.1:8899 (see dev-vars.mjs) receives the letters.
import http from 'node:http';
import fs from 'node:fs';
// the same rule as in the script: a token that Code.gs would refuse must fail here
const TOKEN = new RegExp(/const TOKEN = \/(.+)\/;/.exec(fs.readFileSync(new URL('../gmail/Code.gs', import.meta.url), 'utf8'))[1]);
const sleep = ms => new Promise(r => setTimeout(r, ms));
export async function resetTests({ call, ok, T, code, tag }) {
  console.log('\n— forgotten password');
  const got = []; let status = 200;
  // like Google: runs the script, then redirects to its answer
  const srv = http.createServer((req, res) => {
    if (req.url === '/answer') { res.end(JSON.stringify({ ok: status === 200 })); return; }
    let b = ''; req.on('data', d => b += d); req.on('end', () => { got.push(JSON.parse(b)); res.writeHead(302, { Location: '/answer' }); res.end(); });
  });
  await new Promise(r => srv.listen(8899, '127.0.0.1', r));
  const take = async (ms = 4000) => { const t = Date.now(); while (!got.length && Date.now() - t < ms) await sleep(50); return got.shift(); };
  try {
    const email = `f-${tag}@x.io`;
    let r = await call('POST', '/auth/register', { json: { name: 'Забывчивый <b>', email, password: 'old-pass-123', code } });
    const old = r.data.token;
    const a = await call('POST', '/auth/forgot', { json: { email: email.toUpperCase() } }), n = await call('POST', '/auth/forgot', { json: { email: 'nobody-' + email } });
    ok(a.status === 200 && JSON.stringify(a.data) === JSON.stringify(n.data), 'same answer for a real and an unknown email');
    const m = await take(), token = m?.token, whom = await call('POST', '/auth/letter', { json: { token } });
    ok(TOKEN.test(token) && Object.keys(m).length === 1 && whom.data.to === email, 'the script gets a token and learns the address from the site');
    ok((await call('POST', '/auth/letter', { json: { token: 'x'.repeat(43) } })).status === 404, 'an unknown token gives no address');
    await sleep(400); ok(!got.length, 'nothing is sent to an unknown address');
    await call('POST', '/auth/forgot', { json: { email } }); await sleep(500); ok(!got.length, 'second request within a minute sends nothing');
    ok((await call('GET', '/me', { token })).status === 401, 'the link token is not a session');
    ok((await call('POST', '/auth/reset/check', { json: { token } })).data.ok === true && (await call('POST', '/auth/reset/check', { json: { token: 'x' } })).data.ok === false, 'a link can be checked without using it up');
    ok((await call('POST', '/auth/reset', { json: { token, password: 'short' } })).status === 400, 'weak password rejected, link still alive');
    ok((await call('POST', '/auth/reset', { json: { token: token + 'x', password: 'new-pass-123' } })).data.error === 'bad_link', 'wrong link rejected');
    ok((await call('POST', '/auth/login', { json: { email, password: 'old-pass-123' } })).status === 200, 'old password works until the change');
    r = await call('POST', '/auth/reset', { json: { token, password: 'new-pass-123' } });
    ok(r.status === 200 && (await call('GET', '/me', { token: r.data.token })).data.user?.email === email, 'new password set, signed in');
    ok((await call('GET', '/me', { token: old })).status === 401, 'other devices are signed out');
    ok((await call('POST', '/auth/login', { json: { email, password: 'old-pass-123' } })).status === 401 && (await call('POST', '/auth/login', { json: { email, password: 'new-pass-123' } })).status === 200, 'only the new password works');
    ok((await call('POST', '/auth/reset', { json: { token, password: 'third-pass-1' } })).data.error === 'bad_link', 'the link works once');
    // the teacher's reset: temporary password, then the student's own
    const uid = (await call('POST', '/auth/login', { json: { email, password: 'new-pass-123' } })).data;
    const tmp = (await call('POST', `/teacher/students/${uid.user.id}/reset-password`, { token: T })).data.temp_password;
    ok((await call('GET', '/me', { token: uid.token })).status === 401, 'teacher reset closes the sessions');
    r = await call('POST', '/auth/login', { json: { email, password: ' ' + tmp.replace('-', '').toUpperCase() + ' ' } });
    ok(r.status === 200 && r.data.user.must_reset, 'temporary password works without the dash and in capitals');
    ok((await call('POST', '/auth/password', { token: r.data.token, json: { old: 'autofilled-old', new: 'own-pass-123' } })).status === 200, 'own password is set, the temporary one is not asked again');
    ok((await call('POST', '/auth/login', { json: { email, password: tmp } })).status === 401, 'temporary password no longer works');
    ok((await call('POST', '/auth/password', { token: r.data.token, json: { old: 'wrong', new: 'other-pass-1' } })).status === 401, 'an ordinary change still needs the current password');
    const te = (await call('GET', '/me', { token: T })).data.user.email;
    await call('POST', '/auth/forgot', { json: { email: te } }); ok((await call('POST', '/auth/letter', { json: { token: (await take())?.token } })).data.to === te, 'the teacher can restore his own password');
    ok((await call('GET', '/me', { token: T })).status === 200, 'asking for a letter signs nobody out');
  } finally { srv.close(); }
}
