// How reliable the forecast of each section is: score, likely range, what it is based on and what is still missing.
import { band, cefr, esc, plural, SEC } from './util.js';

const T = { ctw: 'Complete the Words', rdl: 'Daily Life', rap: 'Academic Passage', lcr: 'Choose a Response', lco: 'Conversation', lan: 'Announcement', lat: 'Academic Talk',
  bas: 'Build a Sentence', eml: 'Email', dsc: 'Academic Discussion', lrp: 'Listen and Repeat', int: 'Interview' };
export const isPrelim = r => r?.status === 'prelim';
export const rangeText = r => (r?.band == null ? '' : r.lo === r.hi ? band(r.band) : `${band(r.lo)}–${band(r.hi)}`);

/** what would make this forecast firm (short, for a person) */
export function needText(k, r) {
  if (!r) return '';
  const rl = k === 'R' || k === 'L', miss = (r.missing || []).map(t => T[t]).join(', ');
  if (r.status === 'ok') return '';
  if (r.status === 'none') return rl ? 'Новых заданий ещё не было' : 'Проверенных работ ещё нет';
  if (r.status === 'few') return rl ? 'Пока мало новых заданий' : 'Нужны проверенные письма';
  if (miss) return `Нет данных: ${miss}`;
  if (rl && r.exam < 20) return `Нужно больше заданий «На время» (сейчас ${r.exam} из 20 ответов)`;
  return rl ? 'Нужно больше новых заданий' : 'Нужно больше проверенных работ';
}
const basis = (k, r) => {
  const a = [];
  if (k === 'R' || k === 'L') { if (r.n) a.push(`${r.n} ${plural(r.n, 'ответ', 'ответа', 'ответов')} с первого раза, из них ${r.exam} на время`); }
  else { if (r.n) a.push(`${r.n} ${plural(r.n, 'проверенная работа', 'проверенные работы', 'проверенных работ')}`); if (r.bas) a.push(`${r.bas} × Build a Sentence`); }
  return a.join(' · ');
};

export function readyCard(readiness, target) {
  if (!readiness) return '';
  const pos = v => ((v - 1) / 5 * 100).toFixed(1);
  return `<div class="card pad ready">${['R', 'L', 'W', 'S'].map(k => {
    const r = readiness[k] || { status: 'none' }, has = r.band != null, need = needText(k, r);
    return `<div class="rdy c${k}"><div class="ry-h"><span class="ry-n"><i class="dot"></i>${SEC[k].name}</span>
        ${has ? `<b class="serif">${band(r.band)}</b><span class="mut">${cefr(r.band)}</span><span class="chip ${r.status === 'ok' ? 'ok' : 'warn'}">${r.status === 'ok' ? 'надёжно' : 'предварительно'}</span>` : '<b class="serif na">—</b><span class="chip">нет прогноза</span>'}</div>
      <div class="ry-bar" role="img" aria-label="${has ? `Вероятный диапазон ${rangeText(r)}, цель ${band(target)}` : 'Прогноза нет'}">${has ? `<i style="left:${pos(r.lo)}%;width:${Math.max(2, pos(r.hi) - pos(r.lo))}%"></i><u style="left:${pos(r.band)}%"></u>` : ''}<em style="left:${pos(target)}%"></em></div>
      <div class="mut sm">${[has ? `вероятно ${rangeText(r)}` : '', esc(basis(k, r)), esc(need)].filter(Boolean).join(' · ')}</div></div>`;
  }).join('')}
  <details class="ry-how"><summary>Как считается прогноз</summary><ul>
    <li>Считаются только задания, выполненные <b>впервые</b>. «Работа над ошибками» и повторный пробник прогноз не меняют.</li>
    <li>Трудное задание весит больше лёгкого, а типы заданий берутся в той же пропорции, что на экзамене.</li>
    <li>Условия экзамена важнее: пробник весит больше всего, затем «На время», меньше всего режим «Учиться».</li>
    <li>Свежие результаты важнее старых: вес падает вдвое за 30 дней.</li>
    <li>Writing — Build a Sentence (половина балла) и оценки учителя за Email и Discussion. Speaking — оценки учителя.</li>
    <li>Полоса показывает вероятный диапазон, чёрточка — цель. Это оценка приложения, а не официальный балл ETS.</li></ul></details></div>`;
}
