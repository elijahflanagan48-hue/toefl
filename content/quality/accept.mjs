// Compares blind answers with the keys and records what passed. node content/quality/accept.mjs <folder>/out [--ok=ID,ID] [--write]
// An item passes when every answer equals the key and there is no "high" flag / second arrangement. The rest is printed: fix the item and
// review it again, or, when the reviewer is plainly wrong, accept it by hand with --ok=ID. Without --write nothing is saved.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { loadBank, loadReviewed, fingerprint, gapsOf, sentence } from './lib.mjs';
const [dir, ...rest] = process.argv.slice(2);
const ok = new Set((rest.find(a => a.startsWith('--ok=')) || '--ok=').slice(5).split(',').filter(Boolean));
const bank = loadBank(), rev = loadReviewed(), got = {};
if (dir && dir !== '-') for (const f of readdirSync(dir).filter(f => f.endsWith('.json'))) Object.assign(got, JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')));
let pass = 0, stop = 0; const norm = s => String(s).trim().toLowerCase();
for (const t of ['rdl', 'rap', 'bas', 'ctw']) for (const x of bank[t]) {
  const r = got[x.id]; if (!r && !ok.has(x.id)) continue;
  const key = t === 'bas' ? x.slots : t === 'ctw' ? gapsOf(x.text).map(g => g.w) : x.qs.map(q => (q.sel ? String(q.a + 1) : 'ABCD'[q.a]));
  const bad = [];
  if (r) {
    if (t === 'bas') { if (JSON.stringify((r.ans || []).map(norm)) !== JSON.stringify(key.map(norm))) bad.push(`answer: ${(r.ans || []).join(' ')}`); for (const a of r.alts || []) if (JSON.stringify(a.map(norm)) !== JSON.stringify(key.map(norm))) bad.push(`also possible: ${a.join(' ')}`); }
    else key.forEach((k, i) => { if (norm(r.ans?.[i]) !== norm(k)) bad.push(`${t === 'ctw' ? 'gap' : 'Q'}${i + 1}: key ${k}, reviewer ${r.ans?.[i]}`); });
    for (const f of r.flags || []) if (f.sev !== 'low') bad.push(`flag ${f.q ? 'Q' + f.q : f.gap !== undefined ? 'gap' + f.gap : ''} ${f.also ? 'also ' + f.also : ''} ${f.why || ''}`);
  }
  if (!bad.length || ok.has(x.id)) { rev[x.id] = fingerprint(t, x); pass++; } else { stop++; console.log(`${x.id}${t === 'bas' ? ` | ${x.a} → ${sentence(x)}` : ''}\n   ${bad.join('\n   ')}`); }
}
console.log(`passed ${pass}, to check ${stop}`);
if (rest.includes('--write')) { writeFileSync(new URL('reviewed.json', import.meta.url), JSON.stringify(Object.fromEntries(Object.entries(rev).sort(([a], [b]) => (a < b ? -1 : 1))), null, 0).replace(/,"/g, ',\n"') + '\n'); console.log('reviewed.json saved'); }
