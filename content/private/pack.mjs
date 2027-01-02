// Closed mocks (T6–T10 and the remade parts of T1–T5, whose definitions are in content/mocks/mocks.json with "closed": true). Plaintext lives only in content/private/src and content/private/media (git-ignored);
// the public repo holds bundle.enc (items) and audio-<mock>.enc (recordings).
// AES-256-GCM key: D1 table private_keys, name 'content' (hex). Recordings go to R2 closed/<mock>/<file>, served by GET /mocks/:id/audio/:file.
//   CONTENT_KEY=… node content/private/pack.mjs pack     src/*.mjs + media/<mock>/audio/*.mp3 → checked by content/build.mjs in a temp copy → *.enc
//   CONTENT_KEY=… node content/private/pack.mjs unpack   *.enc → src/, media/
//   node content/private/pack.mjs seed                   (CI, cwd = api) key from D1 → recordings to R2 (only when changed) → SQL to D1; prints no content
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, cpSync, symlinkSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { execFileSync, execFile } from 'node:child_process';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '../..'), SRC = join(HERE, 'src'), MEDIA = join(HERE, 'media'), ENC = join(HERE, 'bundle.enc');
const encB = (key, buf) => { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', Buffer.from(key, 'hex'), iv); const d = Buffer.concat([c.update(buf), c.final()]); return Buffer.concat([iv, c.getAuthTag(), d]); };
const decB = (key, b) => { const d = createDecipheriv('aes-256-gcm', Buffer.from(key, 'hex'), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]); };
const enc = (key, s) => encB(key, Buffer.from(s, 'utf8')).toString('base64'), dec = (key, s) => decB(key, Buffer.from(s, 'base64')).toString('utf8');
// recordings archive: [4-byte header length][JSON {file: size}][bytes…]
const join1 = files => { const h = Buffer.from(JSON.stringify(Object.fromEntries(files.map(([n, b]) => [n, b.length])))), l = Buffer.alloc(4); l.writeUInt32BE(h.length); return Buffer.concat([l, h, ...files.map(f => f[1])]); };
const split1 = b => { const n = b.readUInt32BE(0), h = JSON.parse(b.subarray(4, 4 + n)); let at = 4 + n; return Object.entries(h).map(([f, s]) => [f, b.subarray(at, at += s)]); };
const audioPacks = () => readdirSync(HERE).filter(f => /^audio-T\d+\.enc$/.test(f)).map(f => [f.slice(6, -4), join(HERE, f)]);
const mode = process.argv[2], KEY = process.env.CONTENT_KEY;
if (mode === 'pack') {
  process.env.NOEON_ROOT = ROOT; // the T1–T5 sources take passages and transcripts from the public files
  const [R0, L0, R1, L1, R2, L2, R3, L3] = await Promise.all(['rw', 'ls', 't15_reading', 't15_rest', 't89_rw', 't89_ls', 't10_rw', 't10_ls'].map(f => import(pathToFileURL(join(SRC, f + '.mjs')))));
  const cat = (k, ...m) => m.flatMap(x => x[k]);
  const R = { MOCKS: { ...R0.MOCKS, ...R2.MOCKS, ...R3.MOCKS }, CTW: cat('CTW', R0, R2, R3), RDL: cat('RDL', R0, R1, R2, R3), RAP: cat('RAP', R0, R1, R2, R3), BAS: cat('BAS', R0, L1, R2, R3), EML: cat('EML', R0, L1, R2, R3), DSC: cat('DSC', R0, L1, R2, R3) };
  const L = { MOD: { ...L0.MOD, ...L2.MOD, ...L3.MOD }, LRP: cat('LRP', L0, L2, L3), INT: cat('INT', L0, L2, L3), LIS: cat('LIS', L0, L1, L2, L3) };
  const spk = a => a.map(({ voice, test, ...x }) => ({ ...x, clips: `mocks/${test}/audio/${x.id.replace('S-LRP-', 'SP-LR-').replace('S-INT-', 'SP-INT-')}-` }));
  const LRP = spk(L.LRP), INT = spk(L.INT), sp = Object.fromEntries([...L.LRP.map(x => [x.test + 'lrp', x.id]), ...L.INT.map(x => [x.test + 'int', x.id])]);
  const MOCKS = Object.fromEntries(Object.entries(R.MOCKS).map(([t, m]) => [t, { ...m, L: L.MOD[t], S: { lrp: sp[t + 'lrp'], int: sp[t + 'int'] } }]));
  const tmp = mkdtempSync(join(tmpdir(), 'noeon-'));
  cpSync(join(ROOT, 'content'), join(tmp, 'content'), { recursive: true, filter: p => !p.includes('private') });
  cpSync(join(ROOT, 'app/src'), join(tmp, 'app/src'), { recursive: true });
  mkdirSync(join(tmp, 'app/public')); symlinkSync(join(ROOT, 'app/public/audio'), join(tmp, 'app/public/audio')); symlinkSync(MEDIA, join(tmp, 'app/public/mocks'));
  const add = (p, a) => { const f = join(tmp, 'content', p); writeFileSync(f, JSON.stringify([...JSON.parse(readFileSync(f)), ...a])); };
  add('reading/ctw.json', R.CTW); add('reading/rdl.json', R.RDL); add('reading/rap.json', R.RAP);
  add('writing/bas.json', R.BAS); add('writing/email.json', R.EML); add('writing/discussion.json', R.DSC);
  add('listening/items.json', L.LIS); add('speaking/lrp.json', LRP); add('speaking/int.json', INT);
  for (const [t] of Object.entries(MOCKS)) for (const x of [...LRP.map(x => [x, 8]), ...INT.map(x => [x, 5])]) for (let k = 0; k < x[1]; k++)
    if (x[0].clips.startsWith(`mocks/${t}/`) && !existsSync(join(tmp, 'app/public', `${x[0].clips}${k}.mp3`))) throw new Error('no clip ' + x[0].clips + k);
  const mf = join(tmp, 'content/mocks/mocks.json'), pub = JSON.parse(readFileSync(mf));
  for (const [t, { closed, ...m }] of Object.entries(pub)) if (closed) MOCKS[t] = m;
  writeFileSync(mf, JSON.stringify({ ...pub, ...MOCKS }));
  console.log(execFileSync('node', ['content/build.mjs'], { cwd: tmp, encoding: 'utf8' }).split('\n').filter(l => /-[789]\d\d\b|^mocks|T\d/.test(l)).join('\n'));
  const own = new Set([...R.CTW, ...R.RDL, ...R.RAP, ...R.BAS, ...R.EML, ...R.DSC, ...L.LIS, ...LRP, ...INT].map(x => x.id)), sql = [];
  for (const f of ['reading', 'writing', 'listening', 'speaking', 'mocks']) for (const st of readFileSync(join(tmp, `api/seed/${f}.sql`), 'utf8').split(/\n(?=INSERT INTO)/)) {
    const id = /VALUES \('([^']+)'/.exec(st)?.[1]; if (own.has(id) || Object.keys(MOCKS).includes(id)) sql.push(st.trim()); }
  if (sql.filter(s => s.startsWith('INSERT INTO items')).length !== own.size) throw new Error('row count');
  if (sql.some(s => s.startsWith('INSERT INTO items') && !s.includes("'pretest'"))) throw new Error('not reserved');
  const src = Object.fromEntries(readdirSync(SRC).map(f => [f, readFileSync(join(SRC, f), 'utf8')]));
  writeFileSync(ENC, enc(KEY, JSON.stringify({ sql: sql.join('\n') + '\n', src })) + '\n');
  writeFileSync(join(tmpdir(), 'private-check.sql'), sql.join('\n') + '\n');
  for (const t of Object.keys(MOCKS)) {
    const d = join(MEDIA, t, 'audio'), raw = join1(readdirSync(d).filter(f => f.endsWith('.mp3')).sort().map(f => [f, readFileSync(join(d, f))])), p = join(HERE, `audio-${t}.enc`);
    if (!existsSync(p) || !decB(KEY, readFileSync(p)).equals(raw)) { writeFileSync(p, encB(KEY, raw)); console.log(t, 'recordings', (raw.length / 1e6).toFixed(1), 'MB'); }
  }
  rmSync(tmp, { recursive: true }); console.log('packed', sql.length, 'statements');
} else if (mode === 'unpack') {
  mkdirSync(SRC, { recursive: true });
  for (const [f, t] of Object.entries(JSON.parse(dec(KEY, readFileSync(ENC, 'utf8'))).src)) writeFileSync(join(SRC, f), t);
  for (const [t, p] of audioPacks()) { const d = join(MEDIA, t, 'audio'); mkdirSync(d, { recursive: true }); for (const [f, b] of split1(decB(KEY, readFileSync(p)))) writeFileSync(join(d, f), b); }
} else if (mode === 'seed') {
  const opt = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1e8 };
  const wr = a => execFileSync('npx', ['wrangler', 'd1', 'execute', 'noeon-toefl', '--remote', ...a], opt);
  const row = n => { const out = wr(['--json', '--command', `SELECT v FROM private_keys WHERE name = '${n}'`]); return JSON.parse(out.slice(out.indexOf('[')))[0]?.results?.[0]?.v; };
  const tmp = mkdtempSync(join(tmpdir(), 'closed-')); let step = 'key';
  try {
    const key = existsSync(ENC) && row('content');
    if (!key) { console.log('closed content: no bundle or no key in D1, skipped'); process.exit(0); }
    for (const [t, p] of audioPacks()) {
      const file = readFileSync(p), sha = createHash('sha256').update(file).digest('hex'); step = 'recordings ' + t;
      if (row('audio-' + t) === sha) { console.log(t, 'recordings unchanged'); continue; }
      const q = split1(decB(key, file)), total = q.length;
      const put = async ([f, b]) => { const x = join(tmp, f); writeFileSync(x, b);
        for (let k = 0; ; k++) try { await new Promise((ok, no) => execFile('npx', ['wrangler', 'r2', 'object', 'put', `noeon-toefl-audio/closed/${t}/${f}`, '--file', x, '--content-type', 'audio/mpeg', '--remote'], opt, e => (e ? no(e) : ok()))); break; } catch (e) { if (k >= 2) throw e; } };
      await Promise.all(Array.from({ length: 6 }, async () => { while (q.length) await put(q.shift()); }));
      wr(['--command', `INSERT INTO private_keys (name, v) VALUES ('audio-${t}', '${sha}') ON CONFLICT(name) DO UPDATE SET v = excluded.v`]);
      console.log(t, 'recordings uploaded:', total);
    }
    step = 'items';
    const { sql } = JSON.parse(dec(key, readFileSync(ENC, 'utf8'))), f = join(tmp, 'closed.sql');
    writeFileSync(f, sql); wr(['--file', f]); console.log('closed content seeded:', sql.split(/^INSERT INTO/m).length - 1);
  } catch { console.error(`::error title=closed content::failed at: ${step}`); process.exitCode = 1; } // never print details: they may contain the key or items
  finally { rmSync(tmp, { recursive: true, force: true }); }
}
