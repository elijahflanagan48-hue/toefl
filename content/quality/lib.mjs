// Quality gate for Reading and Build a Sentence items. Used by content/build.mjs, export.mjs and accept.mjs.
// 1) riskCheck: automatic rules for items that are new or changed (not in reviewed.json with the same fingerprint).
// 2) reviewed.json: fingerprint of every item that passed a blind review. Items without it are built as 'pretest' (students do not see them).
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { makeCtw } from '../../app/src/lib/ctw.js';

const at = p => new URL(p, import.meta.url);
const J = p => JSON.parse(readFileSync(at(p), 'utf8'));
export const GATED = new Set(['ctw', 'rdl', 'rap', 'bas']);
/** items used in mock tests or withdrawn with them: practice never shows them, the gate skips them */
export const loadReserved = () => new Set([...JSON.stringify(J('../mocks/mocks.json')).matchAll(/[RW]-[A-Z]+-[ABC]-\d{3}/g)].map(m => m[0]).concat(J('../mocks/old.json')));
export const loadReviewed = () => (existsSync(at('reviewed.json')) ? J('reviewed.json') : {});
export const loadBank = () => ({ ctw: J('../reading/ctw.json'), rdl: J('../reading/rdl.json'), rap: J('../reading/rap.json'), bas: J('../writing/bas.json') });

/** fingerprint of what the student sees plus the key (explanations and tags may change freely) */
export function fingerprint(task, x) {
  const q = q => [q.stem, q.opts, q.a, q.hl, q.hlw, q.sel, q.simp, q.insert];
  const v = task === 'ctw' ? x.text : task === 'rdl' ? [x.doc, x.qs.map(q)] : task === 'rap' ? [x.paras, x.insert, x.qs.map(q)] : [x.a, x.parts, x.slots, x.extra || null];
  return createHash('sha1').update(JSON.stringify(v)).digest('hex').slice(0, 12);
}
export const docText = d => [d.from, d.to, d.subject, d.who, d.group, d.head, d.meta, ...(d.paras || []), ...(d.msgs || []).map(m => m.text), ...(d.rows || []).flat(), d.foot].filter(Boolean).join(' ');
export const sentence = x => { let i = 0; return x.parts.map(p => (p === null ? x.slots[i++] : p)).join(' ').replace(/\s+([.,?!])/g, '$1'); };
export const gapsOf = text => { const c = makeCtw(text, 10), out = []; c.parts.forEach((p, i) => { if (p.gap !== undefined) out.push({ w: p.keep + p.miss, keep: p.keep, miss: p.miss, before: c.parts.slice(0, i).map(q => q.t ?? q.pre + q.keep + q.miss + q.post).join(''), after: c.parts.slice(i + 1, i + 7).map(q => q.t ?? q.pre + q.keep + q.miss + q.post).join('') }); }); return out; };

/** words of the whole bank with frequencies: candidates for a second answer */
export function vocabulary(bank) {
  const f = {}; const t = [...bank.ctw.map(x => x.text), ...bank.rap.flatMap(x => x.paras.flat()), ...bank.rdl.map(x => docText(x.doc))].join(' ');
  for (const w of t.match(/\b[a-zA-Z]+\b/g)) { const k = w.toLowerCase(); f[k] = (f[k] || 0) + 1; }
  return f;
}
export const rivals = (g, f, min = 6) => Object.keys(f).filter(v => f[v] >= min && v !== g.w.toLowerCase() && v.length === g.w.length && v.startsWith(g.keep.toLowerCase())).sort((a, b) => f[b] - f[a]).slice(0, 6);

/** automatic rules. fresh = items that are not reviewed yet: [{ task, x, isNew }]. Batch statistics count only new ids, not edits of old ones. Returns { errors, warns } as [id, text] */
export function riskCheck(fresh, bank) {
  const errors = [], warns = []; const e = (id, m) => errors.push([id, m]), w = (id, m) => warns.push([id, m]);
  for (const { x } of fresh.filter(i => i.task === 'ctw')) for (const g of gapsOf(x.text)) {
    const prev = (g.before.trim().match(/(\S+)$/) || [''])[1], low = g.w.toLowerCase(), start = g.before === '' || /[.!?]\s*$/.test(g.before) || g.before.trim() === '';
    if (/^(that|this)$/.test(low) && /^(before|after|at|by|since|until)$/i.test(prev)) e(x.id, `gap "${prev} ${g.w}": that and this both fit`);
    if (/^(this|these|those)$/.test(low)) e(x.id, `gap "${g.w}": this/that (these/those) both fit; use the, such, their or move the gap`);
    if (/^(two|ten)$/.test(low)) e(x.id, `gap "${g.w}": two and ten both fit`);
    if (/^(more|most)$/.test(low) && start) e(x.id, `gap "${g.w}" opens a sentence: more and most both fit`);
    if (low === 'that' && start) e(x.id, 'gap "That" opens a sentence: this and that both fit');
    if (/^[A-Z]/.test(g.w) && !start) e(x.id, `gap in a proper name: ${g.w}`);
  }
  const mc = fresh.filter(i => i.task === 'rdl' || i.task === 'rap').flatMap(({ x }) => x.qs.filter(q => q.opts).map(q => ({ id: x.id, q })));
  const newIds = new Set(fresh.filter(i => i.isNew).map(i => i.x.id));
  let longest = 0, total = 0; const pos = [0, 0, 0, 0];
  for (const { id, q } of mc) {
    const L = q.opts.map(o => o.length);
    if (newIds.has(id)) { total++; pos[q.a]++; }
    if (newIds.has(id) && L.every((l, i) => i === q.a || l < L[q.a])) longest++;
    if (/(перв|втор|трет|четв[её]рт|последн)\S* вариант|вариант\S* [A-D]\b/i.test(q.ex)) e(id, 'explanation refers to an option by its place (quote the option instead)');
    if (/all of (these|the above)|none of the above/i.test(q.opts.join('|'))) e(id, 'option of the type "all/none of the above"');
    if (/\b(EXCEPT|NOT)\b/.test(q.stem) !== (q.type === 'Negative Factual') && q.type === 'Negative Factual') e(id, 'Negative Factual without NOT/EXCEPT in the question');
  }
  if (total >= 20) {
    if (longest / total > 0.3) e('batch', `the key is the longest option in ${longest} of ${total} questions (limit 30%)`);
    pos.forEach((n, i) => { if (n / total < 0.15 || n / total > 0.35) e('batch', `answer position ${'ABCD'[i]}: ${n} of ${total} (allowed 15–35%)`); });
  }
  const bas = fresh.filter(i => i.task === 'bas').map(i => i.x);
  const seen = new Map();
  for (const x of bank.bas) { const k = sentence(x).toLowerCase(); if (seen.has(k)) seen.get(k).push(x.id); else seen.set(k, [x.id]); }
  for (const x of bas) {
    if (x.slots.length < 4) e(x.id, 'fewer than 4 blanks (not used in training)');
    const d = seen.get(sentence(x).toLowerCase()); if (d.length > 1) e(x.id, `same sentence as ${d.filter(i => i !== x.id).join(', ')}`);
    if (new Set(x.slots.map(s => s.toLowerCase())).size !== x.slots.length) w(x.id, 'two identical chunks');
  }
  const nb = bas.filter(x => newIds.has(x.id));
  if (nb.length >= 20) {
    const qs = nb.filter(x => sentence(x).endsWith('?')).length / nb.length, ex = nb.filter(x => x.extra).length / nb.length;
    if (qs < 0.45) e('batch', `questions ${Math.round(qs * 100)}% of new sentences (Official Guide tests: 60%)`);
    if (ex > 0.5) e('batch', `extra chunk in ${Math.round(ex * 100)}% of new sentences (Official Guide tests: 35%)`);
  }
  return { errors, warns };
}

/** open tasks (Email, Discussion): the same topic must not come twice. Compares the content words of the question / situation. */
const STOP = new Set('should would could think which what with that this their them they have from about your more most some many people students student university universities better idea explain opinion view position other others because into than when where between being also does very much only just there these those will were been good allow allowed require required choose'.split(' '));
const stem = w => w.replace(/(ing|ed|es|s)$/, '');
const bag = t => new Set((t.toLowerCase().match(/[a-z]{4,}/g) || []).filter(w => !STOP.has(w)).map(stem));
const sim = (a, b) => { const n = [...a].filter(x => b.has(x)).length; return n / Math.max(1, Math.min(a.size, b.size)); };
export function topicPairs(list, text, min) {
  const b = list.map(x => [x.id, bag(text(x))]), out = [];
  for (let i = 0; i < b.length; i++) for (let j = 0; j < i; j++) { const s = sim(b[i][1], b[j][1]); if (s >= min && [...b[i][1]].filter(w => b[j][1].has(w)).length >= 2) out.push([b[j][0], b[i][0], +s.toFixed(2)]); }
  return out.sort((x, y) => y[2] - x[2]);
}
export const discussionQuestion = x => (x.professor.text.match(/[^.!?]*\?/g) || []).filter(q => !/^\s*why/i.test(q)).join(' ');
