// Full mock test runner: Reading (M1 → M2 by score) → Listening (M1 → M2) → Writing → Speaking, one continuous run.
import * as src from '../data/source.js';
import { getFlow, putFlow } from './mockstate.js';
import { toast, on } from './ui.js';
import { ic } from './icons.js';

export const SECTION_NAME = { R: 'Reading', L: 'Listening', W: 'Writing', S: 'Speaking' };
export const MIN = { R: 29, L: 27, W: 23, S: 8 };

/** the nine steps, with the second modules resolved from the routes decided so far */
export const stepsOf = f => [
  { part: 'R:M1', sec: 'R' }, { part: 'R:' + (f.route?.R || 'lower'), sec: 'R' },
  { part: 'L:M1', sec: 'L' }, { part: 'L:' + (f.route?.L || 'lower'), sec: 'L' },
  { part: 'W:bas', sec: 'W' }, { part: 'W:eml', sec: 'W' }, { part: 'W:dsc', sec: 'W' },
  { part: 'S:lrp', sec: 'S' }, { part: 'S:int', sec: 'S' }
];

export function urlOf(f, i) {
  const { part } = stepsOf(f)[i];
  if (part[0] === 'R' || part === 'W:bas') return `#/practice/mock?mock=1&part=${part}`;
  if (part[0] === 'L') return `#/listen/mock?mock=1&part=${part}`;
  if (part[0] === 'W') return `#/write/${part.slice(2)}?mock=1&mode=timed`;
  return `#/speak/${part.slice(2)}?mock=1&mode=timed`;
}

export async function begin(mockId, assignmentId) {
  const a = await src.startAttempt({ kind: 'mock', mode: 'exam', task: mockId, assignment_id: assignmentId });
  if (!a?.id) throw new Error('Пробник доступен только в аккаунте');
  const f = { mock: mockId, attempt: a.id, at: 0, route: {}, t0: Date.now() };
  putFlow(f);
  location.hash = urlOf(f, 0);
}

/** called by a player when its part is finished; moves on to the next part or to the result */
export async function advance(routeUpdate) {
  const f = getFlow();
  if (!f) { location.hash = '#/mock'; return; }
  if (routeUpdate) f.route = { ...f.route, ...routeUpdate };
  const prev = stepsOf(f)[f.at];
  clearPart();
  f.at++;
  const steps = stepsOf(f);
  if (f.at >= steps.length) {
    try { await src.finishAttempt(f.attempt); } catch (e) { toast('Не удалось завершить: ' + e.message); }
    putFlow(null);
    location.hash = `#/mock/result/${f.attempt}`;
    return;
  }
  putFlow(f);
  location.hash = steps[f.at].sec === prev.sec ? urlOf(f, f.at) : '#/mock/next';
}

export const quit = () => { clearPart(); putFlow(null); };

/* The part in progress (answers, place, clock) survives a page reload. Kept in the tab next to the flow, without the texts of the tasks.
   The clock follows real time, so the seconds spent on the reload count, exactly as with a locked phone. */
const PART = 'nt.mockpart';
const partNow = () => { const f = getFlow(); return f ? stepsOf(f)[f.at]?.part : null; };
export function clearPart() { try { sessionStorage.removeItem(PART); } catch (e) { /* private mode */ } }
/** t: the moment `left` was true */
export function savePart(part, data, t = Date.now()) {
  if (part !== partNow()) return; // already moved on
  try { sessionStorage.setItem(PART, JSON.stringify({ attempt: getFlow().attempt, part, t, ...data })); } catch (e) { /* storage blocked: the mock works, it just cannot be restored */ }
}
/** the saved part with the clock brought up to now, or null */
export function takePart(part) {
  try {
    const d = JSON.parse(sessionStorage.getItem(PART));
    if (!d || d.part !== part || d.attempt !== getFlow()?.attempt) return null;
    if (d.left != null) d.left = Math.max(0, d.left - Math.max(0, Math.round((Date.now() - d.t) / 1000)));
    return d;
  } catch (e) { return null; }
}
/** where a mock page (?mock=1) must be instead: the «back» button cannot reopen a finished part */
export function misplaced() {
  if (!/[?&]mock=1(&|$)/.test(location.hash)) return null;
  const f = getFlow();
  if (!f) return '#/mock';
  const u = urlOf(f, f.at);
  return location.hash === u ? null : u;
}
/** no connection: the answers stay on the device, the student tries again */
let retry = null;
export function retryCard(text, fn) {
  retry = fn;
  document.getElementById('app').innerHTML = `<div class="exam"><div class="xres-in"><div class="xres-hero"><div class="k">Нет связи</div><p class="mut" style="margin-top:8px">${text}</p></div>
    <div class="xr-ft"><button class="btn pri" data-act="mock-retry">${ic('repeat', 17)} Повторить</button></div></div></div>`;
}
on('mock-retry', el => { el.disabled = true; const f = retry; retry = null; f?.(); });
export const NOT_SENT = 'Ответы не отправились. Они сохранены на этом устройстве: проверьте интернет и нажмите «Повторить».';
export const NOT_LOADED = 'Задание не загрузилось. Проверьте интернет и нажмите «Повторить». Ваши ответы сохранены.';
export { getFlow };
