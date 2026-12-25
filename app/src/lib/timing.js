// One place for every time limit. Checked against the Official Guide (8th ed.) and the ETS 2026 Blueprint on 25.12.2026.
//   fixed by ETS      Build a Sentence ≈6 min for 10 · Email 7 min · Discussion 10 min · Listen and Repeat 8/8/10/10/10/12/12 s · Interview 45 s per answer
//   module clock only Reading 20 + 9 min · Listening 18 min, then 7 (easier) or 11 min (harder), recordings included.
// ETS sets no limit per Reading / Listening task, so SEC (seconds per question; per paragraph for Complete the Words) is our pace: the module's time
// shared out over its tasks. Reading M1: 2×180 + 5×48 + 10×60 = 1200 s. Listening M1: 12×15 + 12×25 + 8×28 ≈ 700 s + about 370 s of audio ≈ 18 min.
import { pref } from './store.js';
import { ic } from './icons.js';

export const SEC_PER = { ctw: 180, rdl: 48, rap: 60, bas: 36, lcr: 15, lco: 25, lan: 25, lat: 28 };
export const MODULE_SEC = { 'R:M1': 1200, 'R:lower': 540, 'R:upper': 540, 'L:M1': 1080, 'L:lower': 420, 'L:upper': 660, 'W:bas': 360 };
export const WRITE_MIN = { eml: 7, dsc: 10 };
export const LRP_LIMIT = [8, 8, 10, 10, 10, 12, 12];
export const INT_LIMIT = 45;

const R = 'общие часы модуля, 20 мин на 35 вопросов', L = 'общие часы модуля, ≈18 мин на 32 вопроса вместе с записями';
/** [short: for a card, full: what the student should know] */
const INFO = {
  ctw: ['≈3 мин на абзац', `${R}. Ориентир: ≈3 мин на абзац`],
  rdl: ['≈50 с на вопрос', `${R}. Ориентир: ≈50 с на вопрос`],
  rap: ['≈5 мин на текст', `${R}. Ориентир: ≈5 мин на текст с 5 вопросами`],
  lcr: ['≈15 с на ответ', `${L}. Ориентир: ≈15 с на ответ`],
  lco: ['≈25 с на вопрос', `${L}. Ориентир: ≈25 с на вопрос`],
  lan: ['≈25 с на вопрос', `${L}. Ориентир: ≈25 с на вопрос`],
  lat: ['≈30 с на вопрос', `${L}. Ориентир: ≈30 с на вопрос`],
  bas: ['≈6 мин на 10', '≈6 мин на все 10 предложений, это ≈36 с на каждое'],
  eml: ['7 мин', '7 мин на письмо, отдельный таймер'],
  dsc: ['10 мин', '10 мин на ответ, отдельный таймер'],
  lrp: ['8–12 с на ответ', '8 с на предложения 1–2, 10 с на 3–5, 12 с на 6–7'],
  int: ['45 с на ответ', '45 с на каждый из 4 ответов, без подготовки']
};
export const examShort = t => INFO[t]?.[0] || '';
export const examFull = t => INFO[t]?.[1] || '';

/* optional clock of the learning mode: counts the exam pace for one task, waits while the explanation is read, never cuts the work off */
export const learnTimerOn = () => pref.get('learnTimer', false) === true;
export const setLearnTimer = v => pref.set('learnTimer', !!v);
/** 65 → 1:05, -65 → +1:05 (over the exam time) */
export const clock = s => { const a = Math.abs(Math.round(s)); return `${s < 0 ? '+' : ''}${Math.floor(a / 60)}:${String(a % 60).padStart(2, '0')}`; };

/** the line under the toolbar: exam time of this task and, outside the timed mode, the switch */
export function timeLine(task, { toggle = false } = {}) {
  if (!INFO[task]) return '';
  const on = learnTimerOn();
  return `<div class="xinfo">${ic('clock', 15)}<span><b>На экзамене:</b> ${examFull(task)}</span>${toggle ? `<button class="xtog ${on ? 'on' : ''}" data-act="learn-timer" aria-pressed="${on}">${on ? 'Выключить таймер' : 'Включить таймер'}</button>` : ''}</div>`;
}
/** seconds since the last call: in a mock the clock keeps going while the phone is locked or another tab is open */
export function stopwatch() { let t = Date.now(); return () => { const n = Date.now(), d = Math.max(0, Math.round((n - t) / 1000)); t += d * 1000; return d; }; }
