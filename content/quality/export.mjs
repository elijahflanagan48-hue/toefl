// Files for a blind review: items without keys. node content/quality/export.mjs <empty folder> [--all] [--per=70]
// By default only items that are not in reviewed.json (new or changed). Give each reviewer RULES.md + one file; they write <name>.json into <folder>/out.
import { writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { makeCtw } from '../../app/src/lib/ctw.js';
import { loadBank, loadReviewed, loadReserved, fingerprint } from './lib.mjs';
const dir = process.argv[2]; if (!dir) throw new Error('folder?');
const all = process.argv.includes('--all'), per = +(process.argv.find(a => a.startsWith('--per=')) || '--per=70').slice(6);
const bank = loadBank(), rev = loadReviewed(), skip = loadReserved(), L = 'ABCD';
const need = t => bank[t].filter(x => !skip.has(x.id)).filter(x => all || rev[x.id] !== fingerprint(t, x));
const opt = q => q.opts.map((o, i) => `   ${L[i]}) ${o}`).join('\n');
const doc = d => [d.from && `From: ${d.from}  To: ${d.to}  Subject: ${d.subject}`, d.who && `${d.who} · ${d.handle || ''} (author of the post)`, d.group && `[group chat: ${d.group}]`, d.head, d.meta, ...(d.rows || []).map(r => [].concat(r).join(' | ')), ...(d.paras || []), ...(d.msgs || []).map(m => `${m.who} (${m.time}): ${m.text}`), d.foot].filter(Boolean).join('\n');
const out = {
  rdl: x => `### ${x.id}\n${doc(x.doc)}\n\n` + x.qs.map((q, i) => `Q${i + 1}. ${q.stem}${q.hlw ? ` [highlighted: "${q.hlw}"]` : ''}\n${opt(q)}`).join('\n'),
  rap: x => {
    const ins = x.insert, sq = (p, s) => { const k = ins && ins.p === p ? ins.slots.indexOf(s) : -1; return k >= 0 ? `[■${L[k]}] ` : ''; };
    return `### ${x.id} — ${x.title}\n` + x.paras.map((p, i) => `(${i + 1}) ` + p.map((s, k) => sq(i, k) + s).join(' ') + ' ' + sq(i, p.length)).join('\n') + '\n\n' + x.qs.map((q, i) => {
      let s = `Q${i + 1}. ${q.stem}`;
      if (q.insert) return s + `\n   Sentence to insert: "${ins.sentence}"\n   answer A/B/C/D = square`;
      if (q.sel) return s + `\n   Choose one sentence of paragraph ${q.sel.p + 1} (answer with the number):\n` + x.paras[q.sel.p].map((t, k) => `   ${k + 1}) ${t}`).join('\n');
      if (q.hl) s += ` [word "${q.hl.w}" in: "${x.paras[q.hl.p][q.hl.s]}"]`;
      if (q.simp) s += `\n   Highlighted sentence: "${x.paras[q.simp.p][q.simp.s]}"`;
      return s + '\n' + opt(q);
    }).join('\n');
  },
  bas: x => `### ${x.id}\nA: ${x.a}\nB: ${x.parts.map(p => (p === null ? '___' : p)).join(' ')}\nChunks: ${[...x.slots, ...(x.extra ? [x.extra] : [])].sort((a, b) => a.localeCompare(b)).join(' / ')}${x.extra ? '   (ONE chunk is extra)' : ''}`,
  ctw: x => { let n = 0; const c = makeCtw(x.text, 10); return `### ${x.id}\n${c.first}` + c.parts.map(p => p.t ?? `${p.pre}{${++n}:${p.keep}${'_'.repeat(p.miss.length)}}${p.post}`).join(''); }
};
mkdirSync(dir + '/out', { recursive: true }); copyFileSync(new URL('RULES.md', import.meta.url), dir + '/RULES.md');
for (const t of ['rdl', 'rap', 'bas', 'ctw']) {
  const a = need(t), size = t === 'bas' ? per * 2 : t === 'rap' ? Math.ceil(per / 2) : per, k = Math.ceil(a.length / size);
  for (let i = 0; i < k; i++) writeFileSync(`${dir}/${t}${i + 1}.txt`, a.filter((_, j) => j % k === i).map(out[t]).join('\n\n'));
  console.log(t, a.length, 'items,', k, 'files');
}
