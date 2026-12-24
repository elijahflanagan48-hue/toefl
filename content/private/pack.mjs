// Closed mocks (T6, T7 …). Plaintext lives only in content/private/src (git-ignored); the repo holds content/private/bundle.enc.
// AES-256-GCM key: D1 table private_keys, name 'content' (hex).
//   CONTENT_KEY=… node content/private/pack.mjs pack     src/*.mjs → validate with content/build.mjs in a temp copy → bundle.enc
//   CONTENT_KEY=… node content/private/pack.mjs unpack   bundle.enc → src/
//   node content/private/pack.mjs seed                   (CI, cwd = api) key from D1 → SQL → D1; prints no content
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, cpSync, symlinkSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '../..'), SRC = join(HERE, 'src'), ENC = join(HERE, 'bundle.enc');
const enc = (key, s) => { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', Buffer.from(key, 'hex'), iv); const d = Buffer.concat([c.update(s, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), d]).toString('base64'); };
const dec = (key, s) => { const b = Buffer.from(s, 'base64'), d = createDecipheriv('aes-256-gcm', Buffer.from(key, 'hex'), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); };
const mode = process.argv[2];
if (mode === 'pack') {
  const M = await import(pathToFileURL(join(SRC, 'rw.mjs')));
  const tmp = mkdtempSync(join(tmpdir(), 'noeon-'));
  cpSync(join(ROOT, 'content'), join(tmp, 'content'), { recursive: true, filter: p => !p.includes('private') });
  cpSync(join(ROOT, 'app/src'), join(tmp, 'app/src'), { recursive: true });
  symlinkSync(join(ROOT, 'app/public'), join(tmp, 'app/public'));
  const add = (p, a) => { const f = join(tmp, 'content', p); writeFileSync(f, JSON.stringify([...JSON.parse(readFileSync(f)), ...a])); };
  add('reading/ctw.json', M.CTW); add('reading/rdl.json', M.RDL); add('reading/rap.json', M.RAP);
  add('writing/bas.json', M.BAS); add('writing/email.json', M.EML); add('writing/discussion.json', M.DSC);
  const mf = join(tmp, 'content/mocks/mocks.json'); writeFileSync(mf, JSON.stringify({ ...JSON.parse(readFileSync(mf)), ...M.MOCKS }));
  console.log(execFileSync('node', ['content/build.mjs'], { cwd: tmp, encoding: 'utf8' }).split('\n').filter(l => /-9\d\d\b|^mocks|T6|T7/.test(l)).join('\n'));
  const own = new Set([...M.CTW, ...M.RDL, ...M.RAP, ...M.BAS, ...M.EML, ...M.DSC].map(x => x.id)), sql = [];
  for (const f of ['reading', 'writing', 'mocks']) for (const st of readFileSync(join(tmp, `api/seed/${f}.sql`), 'utf8').split(/\n(?=INSERT INTO)/)) {
    const id = /VALUES \('([^']+)'/.exec(st)?.[1]; if (own.has(id) || Object.keys(M.MOCKS).includes(id)) sql.push(st.trim()); }
  if (sql.filter(s => s.startsWith('INSERT INTO items')).length !== own.size) throw new Error('row count');
  if (sql.some(s => s.startsWith('INSERT INTO items') && !s.includes("'pretest'"))) throw new Error('not reserved');
  const src = Object.fromEntries(readdirSync(SRC).map(f => [f, readFileSync(join(SRC, f), 'utf8')]));
  writeFileSync(ENC, enc(process.env.CONTENT_KEY, JSON.stringify({ sql: sql.join('\n') + '\n', src })) + '\n');
  writeFileSync('/tmp/private-check.sql', sql.join('\n') + '\n');
  rmSync(tmp, { recursive: true }); console.log('packed', sql.length, 'statements');
} else if (mode === 'unpack') {
  mkdirSync(SRC, { recursive: true });
  for (const [f, t] of Object.entries(JSON.parse(dec(process.env.CONTENT_KEY, readFileSync(ENC, 'utf8'))).src)) writeFileSync(join(SRC, f), t);
} else if (mode === 'seed') {
  const wr = a => execFileSync('npx', ['wrangler', 'd1', 'execute', 'noeon-toefl', '--remote', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1e8 });
  const f = join(tmpdir(), 'closed.sql');
  try {
    if (!existsSync(ENC)) { console.log('no closed content'); process.exit(0); }
    const out = wr(['--json', '--command', "SELECT v FROM private_keys WHERE name = 'content'"]);
    const key = JSON.parse(out.slice(out.indexOf('[')))[0]?.results?.[0]?.v;
    if (!key) { console.log('closed content: no key in D1, skipped'); process.exit(0); }
    const { sql } = JSON.parse(dec(key, readFileSync(ENC, 'utf8')));
    writeFileSync(f, sql); wr(['--file', f]); console.log('closed content seeded:', sql.split(/^INSERT INTO/m).length - 1);
  } catch { console.error('::error title=closed content::seeding failed'); process.exitCode = 1; } // never print details: they may contain the key or items
  finally { if (existsSync(f)) rmSync(f); }
}
