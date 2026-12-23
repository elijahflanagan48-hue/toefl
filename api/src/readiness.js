// Exam readiness per section (pure functions, no I/O).
// Question answered: "what band would this student get today on a full exam section?"
//
// Evidence   only the FIRST meeting with a task (the caller filters: no «работа над ошибками», no repeated tasks or repeated mocks).
// Reading / Listening / Build a Sentence
//   Ability θ on the bank's difficulty scale (A ≈ -1, B ≈ 0, C ≈ +1, or the calibrated value), with a guessing floor for multiple choice.
//   Hierarchical: a section ability plus a per-task deviation, so a task the student never tried borrows from the section and widens the range.
//   Then the expected share correct on an average exam form with the real mix of tasks → the Official Guide raw-to-band table.
//   So 80% on easy tasks is worth less than 80% on hard ones, and drilling one task type cannot stand for the whole section.
// Email / Discussion / Speaking   weighted mean of the teacher's scores, combined in the exam's proportions.
// Weights    exam conditions count most (mock 1, timed 0.75, learning mode 0.4); recent work counts more (half-life 30 days, measured from the
//            latest work, so the score never moves just because time passes).
import { bandRL, bandWS } from './scoring.js';

const DAY = 864e5, HALF_LIFE = 30 * DAY;
export const MODE_W = { mock: 1, timed: 0.75, learn: 0.4 };
/** questions about one text are not independent: ten gaps of one paragraph tell less than ten separate questions */
const DEP = { ctw: 0.5, rdl: 0.8, rap: 0.8, lco: 0.8, lan: 0.8, lat: 0.8 };
const GUESS = { ctw: 0, bas: 0 };                                  // others: 4 options
/** share of each task in the exam's Reading / Listening (guide §4) */
export const MIX = { R: { ctw: 30, rdl: 5, rap: 15 }, L: { lcr: 17, lco: 10, lan: 8, lat: 12 } };
const FORM = [[-1, 0.25], [0, 0.5], [1, 0.25]];                    // difficulty of an average form
const PRIOR = { m: 0.4, sd: 1.5 }, TAU = 0.5, STEP = 0.2;

const c0 = t => GUESS[t] ?? 0.25;
const prob = (x, b, c) => c + (1 - c) / (1 + Math.exp(b - x));
const grid = (a, z) => Array.from({ length: Math.round((z - a) / STEP) + 1 }, (_, i) => a + i * STEP);
const G = grid(-4, 5), D = grid(-1.2, 1.2), X0 = G[0] + D[0], X = grid(X0, G[G.length - 1] + D[D.length - 1]);
const PD = (() => { const w = D.map(d => Math.exp(-d * d / (2 * TAU * TAU))), s = w.reduce((a, b) => a + b, 0); return w.map(v => v / s); })();
const formP = Object.fromEntries([0, 0.25].map(c => [c, X.map(x => FORM.reduce((s, [b, w]) => s + w * prob(x, b, c), 0))]));

const recency = (at, last) => Math.pow(0.5, Math.max(0, last - at) / HALF_LIFE);

/** rows: [{ task, b, correct, mode: mock|timed|learn, at }] → { e, sd, n, info, byTask } : expected share on the exam mix and its uncertainty */
export function ability(rows, mix) {
  const last = rows.reduce((m, r) => Math.max(m, r.at), 0);
  const cells = {}, byTask = {};
  let info = 0, exam = 0;
  for (const r of rows) {
    if (!(r.task in mix)) continue;
    const w = (MODE_W[r.mode] ?? 0.4) * (DEP[r.task] ?? 1) * recency(r.at, last), b = Number(r.b) || 0;
    const c = ((cells[r.task] ||= {})[b] ||= { b, ok: 0, no: 0 });
    c[r.correct ? 'ok' : 'no'] += w;
    (byTask[r.task] ||= { n: 0 }).n++;
    info += w; if (r.mode !== 'learn') exam++;
  }
  const tasks = Object.keys(mix), total = tasks.reduce((s, t) => s + mix[t], 0);
  // log-likelihood of each task's answers on the common lattice
  const LL = {};
  for (const t of tasks) if (cells[t]) LL[t] = X.map(x => Object.values(cells[t]).reduce((s, c) => { const p = Math.min(0.995, prob(x, c.b, c0(t))); return s + c.ok * Math.log(p) + c.no * Math.log(1 - p); }, 0));
  const post = [], Eg = [], Vg = [];
  for (let i = 0; i < G.length; i++) {
    let lp = -((G[i] - PRIOR.m) ** 2) / (2 * PRIOR.sd ** 2), e = 0, v = 0;
    for (const t of tasks) {
      const ll = LL[t], f = formP[c0(t)];
      let mx = 0;
      if (ll) { mx = -Infinity; for (let j = 0; j < D.length; j++) mx = Math.max(mx, ll[i + j]); }
      let s0 = 0, s1 = 0, s2 = 0;
      for (let j = 0; j < D.length; j++) { const w = PD[j] * (ll ? Math.exp(ll[i + j] - mx) : 1), p = f[i + j]; s0 += w; s1 += w * p; s2 += w * p * p; }
      const share = mix[t] / total, m = s1 / s0;
      lp += mx + Math.log(s0); e += share * m; v += share * share * Math.max(0, s2 / s0 - m * m);
    }
    post.push(lp); Eg.push(e); Vg.push(v);
  }
  const top = Math.max(...post), w = post.map(x => Math.exp(x - top)), W = w.reduce((a, b) => a + b, 0);
  const e = w.reduce((s, x, i) => s + x * Eg[i], 0) / W;
  const varr = w.reduce((s, x, i) => s + x * (Vg[i] + (Eg[i] - e) ** 2), 0) / W;
  return { e, sd: Math.sqrt(varr), n: rows.length, exam, info, byTask, last: last || null };
}

const Z = 1.28;                                                     // the range holds the true level about 8 times out of 10
const clamp = x => Math.min(1, Math.max(0, x));
const pack = (e, sd, toBand) => ({ band: toBand(clamp(e)), lo: toBand(clamp(e - Z * sd)), hi: toBand(clamp(e + Z * sd)) });

/** Reading / Listening */
export function readinessRL(sec, rows) {
  const mix = MIX[sec], a = ability(rows, mix), missing = Object.keys(mix).filter(t => !a.byTask[t]);
  const base = { n: a.n, exam: a.exam, last: a.last, missing };
  if (a.n < 10 || a.info < 3.5) return { ...base, status: a.n ? 'few' : 'none', band: null, lo: null, hi: null };
  const r = pack(a.e, a.sd, p => bandRL(sec, p, 1));
  const solid = !missing.length && a.exam >= 20 && r.hi - r.lo <= 1;
  return { ...base, ...r, status: solid ? 'ok' : 'prelim' };
}

/** teacher-scored task: works [{ score 0–5, mode, at }] → weighted share of the maximum and its uncertainty */
function scored(works, last) {
  if (!works.length) return null;
  let s = 0, w = 0, w2 = 0;
  for (const x of works) { const k = (MODE_W[x.mode] ?? 0.75) * recency(x.at, last); s += k * x.score; w += k; w2 += k * k; }
  const nEff = w * w / w2;
  return { e: s / w / 5, sd: Math.sqrt(0.7 * 0.7 / nEff + 0.25 * 0.25) / 5, n: works.length };
}

/** parts: [{ key, max, e, sd } | null]: raw score out of the section maximum; a part without evidence borrows the average of the others */
function combine(parts) {
  const have = parts.filter(p => p.r), max = parts.reduce((s, p) => s + p.max, 0), mh = have.reduce((s, p) => s + p.max, 0);
  const avg = have.reduce((s, p) => s + p.max * p.r.e, 0) / mh;
  let e = 0, v = 0;
  for (const p of parts) { const q = p.r || { e: avg, sd: 0.15 }; e += p.max / max * q.e; v += (p.max / max * q.sd) ** 2; }
  return { e, sd: Math.sqrt(v) };
}

/** Writing = 10 Build a Sentence + Email (5) + Discussion (5); Speaking = 7 × 5 Listen and Repeat + 4 × 5 Interview */
export function readinessWS(sec, works, basRows = []) {
  const last = Math.max(0, ...works.map(x => x.at), ...basRows.map(x => x.at));
  const of = t => scored(works.filter(x => x.task === t), last);
  const bas = sec === 'W' && basRows.length >= 5 ? ability(basRows, { bas: 1 }) : null;
  const parts = sec === 'W' ? [{ key: 'bas', max: 10, r: bas }, { key: 'eml', max: 5, r: of('eml') }, { key: 'dsc', max: 5, r: of('dsc') }]
    : [{ key: 'lrp', max: 35, r: of('lrp') }, { key: 'int', max: 20, r: of('int') }];
  const missing = parts.filter(p => !p.r).map(p => p.key);
  const base = { n: works.length, bas: basRows.length, last: last || null, missing };
  if (!works.length) return { ...base, status: basRows.length ? 'few' : 'none', band: null, lo: null, hi: null };  // grammar alone is not a Writing score
  const { e, sd } = combine(parts), r = pack(e, sd, p => bandWS(p, 1));
  const solid = !missing.length && works.length >= 4 && r.hi - r.lo <= 1.5;
  return { ...base, ...r, status: solid ? 'ok' : 'prelim' };
}
