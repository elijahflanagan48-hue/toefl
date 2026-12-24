// Full mock tests as a list of their own (student: «Пробники», teacher: student card → «Пробники»). Never mixed with trainings.
import { band, cefr, esc, plural, SEC } from './util.js';
import { ic } from './icons.js';

const day = ms => { const d = new Date(ms); return [d.getDate(), d.toLocaleDateString('ru-RU', { month: 'short' }).replace('.', '')]; };
/** what the teacher still has to check in this mock */
export const pendingOf = m => [m.W.eml, m.W.dsc, m.S.lrp, m.S.int].filter(x => x?.status === 'pending');

export function mockRow(m) {
  const wait = pendingOf(m).length, [d, mo] = day(m.at), ov = m.bands.overall;
  const sec = k => {
    const parts = k === 'W' ? [m.W.eml, m.W.dsc] : k === 'S' ? [m.S.lrp, m.S.int] : [];
    const v = m.bands[k] != null ? band(m.bands[k]) : parts.some(x => x?.status === 'pending') ? 'проверяется' : '—';
    return `<span class="c${k}" title="${SEC[k].name}"><i class="dot"></i>${SEC[k].name} ${v}</span>`;
  };
  const st = !m.finished ? '<span class="chip">не закончен</span>' : wait ? `<span class="chip warn">ждёт проверки: ${wait} ${plural(wait, 'работа', 'работы', 'работ')}</span>` : ov != null ? '<span class="chip ok">проверен</span>' : '';
  return `<a class="row mockrow" href="#/mock/result/${m.id}"><div class="hdate"><b>${d}</b><span>${mo}</span></div>
    <div class="t"><div class="nm">${esc(m.title)} ${m.repeat ? '<span class="chip">повторно</span>' : ''} ${st}</div><div class="mt hsec">${['R', 'L', 'W', 'S'].map(sec).join('')}</div></div>
    <div class="end"><b class="serif big">${ov != null ? band(ov) : '—'}</b>${ov != null ? `<span class="cefr">${cefr(ov)}</span>` : ''}</div></a>`;
}
export const mockCards = list => `<div class="card rows hist mocklist">${list.map(mockRow).join('')}</div>`;
