// Everything the app derives from a student's answers, computed from ONE read of those answers (pure functions, no I/O).
// Before this, each screen ran 6–8 window queries over the same rows and used up D1's daily read allowance. Limits: 5M rows read per day on the free plan, shared by the whole account.
// rows: { id, attempt_id, item_id, section, q, qtype, correct (0|1|null), scored, at, kind, mode, task, isec, status, b } — task / isec / b come from the bank item

const PER_SECTION = 500; // the latest answers that take part in the forecast
const tally = (o, k, ok) => { const t = (o[k] ||= { n: 0, got: 0 }); t.n++; t.got += ok ? 1 : 0; };
const acc = o => Object.fromEntries(Object.entries(o).map(([k, t]) => [k, { ...t, acc: Math.round(t.got / t.n * 100) }]));
const newer = (a, b) => b.at - a.at || b.id - a.id;

export function derive(rows, sections = ['R', 'L', 'W', 'S']) {
  const graded = rows.filter(r => r.correct != null);
  // first tries: answers from the first attempt in which the task was met; «Работа над ошибками» never counts
  const first = new Map(), k1 = r => r.section + '|' + r.item_id;
  for (const r of graded) if (!first.has(k1(r)) || r.attempt_id < first.get(k1(r))) first.set(k1(r), r.attempt_id);
  const firsts = graded.filter(r => r.attempt_id === first.get(k1(r)) && r.mode !== 'mistakes');

  // forecast evidence
  const evidence = { R: [], L: [], W: [] };
  for (const s of Object.keys(evidence)) {
    evidence[s] = firsts.filter(r => r.section === s && (r.item_id !== '' || (r.kind === 'module' && r.scored))).sort(newer).slice(0, PER_SECTION).map(r => ({
      task: r.task || (s === 'R' ? (/^(ctw|complete the words)$/i.test(r.qtype || '') ? 'ctw' : 'rap') : null),
      b: r.b ?? 0, correct: r.correct, at: r.at, mode: r.kind === 'mock' ? 'mock' : r.mode === 'learn' ? 'learn' : 'timed'
    })).filter(r => r.task);
  }

  // adaptive level: the last three tasks of a type (<55% → A, <80% → B, else C)
  const items = new Map();
  for (const r of graded) {
    if (r.mode === 'mistakes' || !r.task) continue;
    const k = r.attempt_id + '|' + r.item_id, x = items.get(k) || { task: r.task, n: 0, got: 0, at: 0, id: 0 };
    x.n++; x.got += r.correct; x.at = Math.max(x.at, r.at); x.id = Math.max(x.id, r.id); items.set(k, x);
  }
  const byTask = {};
  for (const x of items.values()) (byTask[x.task] ||= []).push(x);
  const levels = {};
  for (const [t, l] of Object.entries(byTask)) {
    const last = l.sort(newer).slice(0, 3), n = last.reduce((s, x) => s + x.n, 0), a = last.reduce((s, x) => s + x.got, 0) / n;
    levels[t] = n < 3 ? 'B' : a < 0.55 ? 'A' : a < 0.8 ? 'B' : 'C';
  }

  const stats = {}, mistakes = {};
  for (const s of sections) {
    const tasks = {}, types = {}, done = {};
    for (const r of firsts) {
      if (r.isec === s) tally(tasks, r.task, r.correct);
      if (r.section === s && r.qtype != null) tally(types, r.qtype, r.correct);
    }
    for (const r of rows) if (r.isec === s) (done[r.task] ||= new Set()).add(r.item_id);
    stats[s] = { tasks: acc(tasks), types: acc(types), done: Object.fromEntries(Object.entries(done).map(([t, x]) => [t, x.size])) };
    // questions whose latest answer is wrong
    const last = new Map();
    for (const r of graded) { if (r.isec !== s) continue; const k = r.item_id + '|' + r.q, p = last.get(k); if (!p || newer(p, r) > 0) last.set(k, r); }
    // closed tasks (mock tests) and withdrawn ones cannot be repeated: a student may not open them
    mistakes[s] = [...last.values()].filter(r => !r.correct && (r.status == null || r.status === 'active')).sort((a, b) => (a.item_id < b.item_id ? -1 : a.item_id > b.item_id ? 1 : a.q - b.q)).map(r => [r.item_id, r.task, r.q, r.qtype]);
  }
  return { evidence, levels, stats, mistakes };
}
