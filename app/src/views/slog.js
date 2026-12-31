// Teacher: what exactly a student did — items served, answers given, key and explanation (opened from the student card).
import * as src from '../data/source.js';
import { isLive, audioTag } from '../lib/api.js';
import { SEC, esc, plural } from '../lib/util.js';
import { hdr, on } from '../lib/ui.js';
import { ic } from '../lib/icons.js';
import { band } from '../lib/util.js';
import { mockCards } from '../lib/mocklist.js';
import { docHtml } from './practice.js';

const NAMES = { lcr: 'Listen and Choose a Response', lco: 'Listen to a Conversation', lan: 'Listen to an Announcement', lat: 'Listen to an Academic Talk' };
const KIND = { practice: 'Тренировка', module: 'Модуль', section: 'Секция', mock: 'Пробник', diagnostic: 'Диагностика' };
const MODE = { learn: 'обучение', timed: 'на время', mistakes: 'ошибки', exam: 'экзамен' };
const when = ms => new Date(ms).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const L = i => 'ABCD'[i] ?? String(i);
const mark = r => (r == null ? '' : r.correct ? '<span class="lgm ok">✓</span>' : '<span class="lgm bad">✗</span>');

/** Complete the Words: the paragraph with the student's letters in the gaps */
function ctwHtml(it, rs) {
  const by = Object.fromEntries(rs.map(r => [r.q, r]));
  let g = 0;
  const text = it.body.parts.map(p => {
    if (!p.n) return esc(p.t);
    const r = by[g], key = it.key?.[g] ?? '', typed = r ? String(r.answer ?? '') : '';
    g++;
    const cell = !r ? `<span class="gp skip">${'_'.repeat(p.n)}</span>`
      : r.correct ? `<span class="gp ok">${esc(typed)}</span>`
      : `<span class="gp bad">${esc(typed) || '—'}</span><span class="gp key">${esc(key)}</span>`;
    return `${esc(p.pre)}${esc(p.keep)}${cell}${esc(p.post)}`;
  }).join('');
  return `<p class="lgtext">${esc(it.body.first)}${text}</p><p class="mut sm">Зелёным — верно; красным — ответ ученика, рядом правильные буквы.</p>`;
}

/** Build a Sentence: the sentence as the student built it vs the right one */
function basHtml(it, rs) {
  const r = rs[0], slots = it.key?.[0] || [];
  const fill = chunks => it.body.parts.map(p => (p == null ? (chunks.shift() ?? '…') : p)).join(' ').replace(/\s+([.,!?])/g, '$1');
  const got = Array.isArray(r?.answer) ? r.answer : [];
  return `<p class="lgq"><b>${esc(it.body.a)}</b></p>
    <div class="lgrow ${r?.correct ? 'ok' : 'bad'}"><span class="lgl">Ответ ученика</span> ${mark(r)} ${esc(fill([...got]))}</div>
    ${r?.correct ? '' : `<div class="lgrow ok"><span class="lgl">Верно</span> ${esc(fill([...slots]))}</div>`}
    ${it.explain?.[0] ? `<p class="mut sm">${esc(it.explain[0])}</p>` : ''}`;
}

/** the text the questions are about: Reading document / passage, Listening transcript + audio */
function sourceHtml(it) {
  const b = it.body || {};
  if (it.task === 'rdl' && b.doc) return `<details class="lgsrc" open><summary>Текст</summary>${docHtml(b.doc)}</details>`;
  if (it.task === 'rap' && b.paras) return `<details class="lgsrc" open><summary>Текст</summary><div class="xpass"><h3>${esc(b.title || '')}</h3>${b.paras.map(p => `<p>${p.map(esc).join(' ')}</p>`).join('')}</div>${b.insert ? `<p class="mut sm">Для вопроса о вставке: «${esc(b.insert.sentence)}» — квадраты стоят перед предложениями ${b.insert.slots.map(k => k + 1).join(', ')} абзаца ${b.insert.p + 1}.</p>` : ''}</details>`;
  if (it.section === 'L') {
    const ex = Array.isArray(it.explain) ? it.explain : [], tr = ex.length > (it.key?.length || 0) ? ex[ex.length - 1] : '';
    return `<details class="lgsrc" open><summary>Запись</summary>${b.audio ? audioTag(b.audio) : ''}${tr ? `<p class="lgtr">${esc(tr).replace(/\n/g, '<br>')}</p>` : ''}</details>`;
  }
  return '';
}

/** multiple choice (Reading / Listening): stem, options, student's pick and the key */
function mcqHtml(it, rs) {
  return rs.map(r => {
    const q = it.body.qs?.[r.q] || {}, key = Array.isArray(it.key) ? it.key[r.q] : it.key, ex = Array.isArray(it.explain) ? it.explain[r.q] : null;
    const pick = r.answer == null || r.answer === '' ? null : Number(r.answer);
    const txt = i => (q.sel ? it.body.paras?.[q.sel.p]?.[i] : null);
    const opts = !(q.opts || []).length && q.sel ? [] : (q.opts || []).map((o, i) => `<li class="${i === key ? 'ok' : ''} ${i === pick ? (i === key ? 'pick' : 'pick bad') : ''}"><b>${L(i)}</b> ${esc(o)}${i === pick ? ' <em>← ответ ученика</em>' : ''}${i === key && i !== pick ? ' <em>← верно</em>' : ''}</li>`).join('');
    return `<div class="lgq"><div class="lgqh">${mark(r)} <span class="chip">${esc(r.qtype || '')}</span>${r.ms ? ` <span class="mut sm">${Math.round(r.ms / 1000)} с</span>` : ''}</div>
      <p><b>${esc(q.stem || (q.sel ? 'Выбор предложения' : q.insert != null ? 'Вставка предложения' : 'Вопрос ' + (r.q + 1)))}</b></p>
      ${opts ? `<ul class="lgopts">${opts}</ul>` : q.sel ? `<div class="lgrow ${r.correct ? 'ok' : 'bad'}"><span class="lgl">Ответ ученика</span> ${pick == null ? '—' : '«' + esc(txt(pick) ?? '#' + (pick + 1)) + '»'}</div>${r.correct ? '' : `<div class="lgrow ok"><span class="lgl">Верно</span> «${esc(txt(key) ?? '#' + (key + 1))}»</div>`}`
        : q.insert ? `<div class="lgrow ${r.correct ? 'ok' : 'bad'}"><span class="lgl">Ответ ученика</span> квадрат ${pick == null ? '—' : pick + 1}</div>${r.correct ? '' : `<div class="lgrow ok"><span class="lgl">Верно</span> квадрат ${key + 1}</div>`}${q.insert ? `<p class="mut sm">Вставляемое предложение: ${esc(it.body.insert?.sentence || '')}</p>` : ''}`
        : `<p>Ответ: ${esc(JSON.stringify(r.answer))} · верно: ${esc(JSON.stringify(key))}</p>`}
      ${q.hl ? `<p class="mut sm">Выделено в тексте: «${esc(q.hl.w)}»</p>` : ''}
      ${pick == null ? '<p class="mut sm">Ученик не ответил.</p>' : ''}${ex ? `<p class="mut sm">${esc(ex)}</p>` : ''}</div>`;
  }).join('');
}

function group(g) {
  const { attempt: a, item: it, rs } = g;
  const got = rs.filter(r => r.correct).length;
  const body = it.task === 'ctw' ? ctwHtml(it, rs) : it.task === 'bas' ? basHtml(it, rs) : mcqHtml(it, rs);
  const title = it.body?.title || it.body?.topic || it.body?.genre || '';
  return `<article class="card pad lg"><header class="lgh"><div><b>${esc(src.TASK_NAMES[it.task] || NAMES[it.task] || it.task)}</b> <span class="chip lvl">уровень ${esc(it.level || '—')}</span> <span class="mut">· ${esc(it.id)}${title ? ' · ' + esc(title) : ''}</span></div>
    <div class="mut sm">${when(g.at)} · ${KIND[a.kind] || a.kind}${a.mode ? ', ' + (MODE[a.mode] || a.mode) : ''}${a.assignment_id ? ' · по заданию' : ''}</div>
    <span class="chip ${got === rs.length ? 'ok' : got === 0 ? 'bad' : 'warn'}">${got} из ${rs.length}</span></header>${sourceHtml(it)}${body}</article>`;
}

const SUBST = { pending: 'ждёт проверки', done: 'проверено', rated: 'проверено' };
const subRow = x => `<a class="row c${x.section}" href="#/t/review/${x.id}"><span class="sq">${(SEC[x.section]?.name || '')[0] || ''}</span>
  <div class="t"><div class="nm">${esc(src.TASK_NAMES[x.task] || x.task)}</div><div class="mt">${esc(x.prompt?.title || x.prompt?.subject || x.prompt?.course || '')} · ${when(x.submitted_at || x.created_at)}</div></div>
  <div class="end">${x.status === 'pending' ? '<span class="chip warn">ждёт</span>' : x.score != null ? `<b class="serif">${String(x.score).replace('.', ',')}</b>` : ''}</div></a>`;

const TABS = [['all', 'Все'], ['R', 'Reading'], ['L', 'Listening'], ['W', 'Writing'], ['S', 'Speaking']];

/** params: [studentId, 'log', section|all, qtype?]  |  [studentId, 'attempt', attemptId] */
export async function studentLog(params) {
  if (!isLive()) return { title: 'Ответы', html: '<div class="card empty"><b>В демо-режиме журнал недоступен</b></div>' };
  const [sid, mode, a1, a2] = params;
  const f = mode === 'attempt' ? { attempt: a1 } : { section: a1 && a1 !== 'all' ? a1 : undefined, qtype: a2 ? decodeURIComponent(a2) : undefined };
  const d = await src.studentLog(sid, f);
  const what = f.qtype ? `${f.qtype}${f.section ? ' · ' + SEC[f.section]?.name : ''}` : f.attempt ? 'Попытка №' + f.attempt : f.section ? SEC[f.section]?.name : 'Все выполненные задания';
  const n = d.groups.length + (d.subs?.length || 0);
  const tabs = mode === 'attempt' ? '' : `<div class="lgtabs">${TABS.map(([k, l]) => `<a class="${(f.section || 'all') === k && !f.qtype ? 'on' : ''}" href="#/t/student/${sid}/log/${k}">${l}</a>`).join('')}</div>`;
  const subs = d.subs?.length ? `<div class="lbl">Работы Writing и Speaking</div><div class="card rows" style="margin-bottom:14px">${d.subs.map(subRow).join('')}</div>` : '';
  const filt = JSON.stringify(f).replace(/"/g, '&quot;');
  return {
    title: 'Ответы', wide: true,
    html: `${hdr(what, { back: '#/t/student/' + sid, sub: `${d.student?.name || ''}` })}${tabs}${subs}
    ${d.groups.length || d.subs?.length ? `<div id="lglist">${d.groups.map(group).join('')}</div>` : '<div class="card empty"><b>Выполненных заданий пока нет</b></div>'}
    ${d.more ? `<div class="row-btns" style="justify-content:center"><button class="btn" id="lgmore" data-act="log-more" data-sid="${sid}" data-f="${filt}" data-off="${d.groups.length}">Показать ещё</button></div>` : ''}`
  };
}

on('log-more', async el => {
  el.disabled = true;
  try {
    const d = await src.studentLog(el.dataset.sid, { ...JSON.parse(el.dataset.f), offset: el.dataset.off });
    document.getElementById('lglist').insertAdjacentHTML('beforeend', d.groups.map(group).join(''));
    el.dataset.off = Number(el.dataset.off) + d.groups.length;
    if (d.more) el.disabled = false; else el.closest('.row-btns').remove();
  } catch { el.disabled = false; }
});


/* ---------------- history: everything the student has done, with the teacher's checks, searchable ---------------- */
const HTABS = [['all', 'Все'], ['graded', 'Проверено'], ['pending', 'Ждут проверки'], ['auto', 'Тренировки']];
const monthOf = ms => new Date(ms).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' }).replace(/\s*г\.?$/, '');
const dayOf = ms => new Date(ms).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function histRow(r, sid) {
  const sec = SEC[r.section];
  const sq = `<span class="sq">${sec ? ic(sec.ic, 19) : ic('trend', 19)}</span>`;
  if (r.type === 'sub') {
    const done = r.status === 'graded';
    const who = done ? (r.mine ? 'проверено вами' : r.rater ? 'проверил(а) ' + esc(r.rater) : 'проверено') : '';
    return `<a class="row c${r.section}" href="#/t/review/${r.id}">${sq}
      <div class="t"><div class="nm">${esc(src.TASK_NAMES[r.task] || r.task)}${r.title ? ` <span class="mut">· ${esc(r.title)}</span>` : ''}</div>
        <div class="mt">${dayOf(r.sent_at)}${r.words ? ` · ${r.words} ${plural(r.words, 'слово', 'слова', 'слов')}` : ''}${r.assignment ? ` · «${esc(r.assignment)}»` : ''}${done ? ` · ${who}${r.rated_at ? ', ' + dayOf(r.rated_at) : ''}` : ''}</div>
        ${done && r.comment ? `<div class="mt hcm">«${esc(r.comment)}»</div>` : ''}</div>
      <div class="end">${done ? `<b class="serif">${band(r.score)}</b>` : '<span class="chip warn">ждёт проверки</span>'}${ic('right', 18)}</div></a>`;
  }
  const what = r.kind === 'mock' ? `Mock test ${esc(String(r.task || '').replace(/^T/, ''))}` : `${KIND[r.kind] || r.kind}${r.section ? ' · ' + (SEC[r.section]?.name || '') : ''}${r.task ? ' · ' + esc(src.TASK_NAMES[r.task] || NAMES[r.task] || r.task) : ''}`;
  const bands = ['R', 'L', 'W', 'S'].filter(k => r.bands?.[k] != null).map(k => `${k} ${band(r.bands[k])}`).join(' · ');
  return `<a class="row c${r.section || ''}" href="#/t/student/${sid}/attempt/${r.id}">${sq}
    <div class="t"><div class="nm">${what}</div><div class="mt">${dayOf(r.at)}${r.mode ? ' · ' + (MODE[r.mode] || r.mode) : ''}${r.assignment ? ` · «${esc(r.assignment)}»` : ''}</div></div>
    <div class="end">${r.n ? `<span class="chip ${r.got === r.n ? 'ok' : r.got === 0 ? 'bad' : 'warn'}">${r.got} из ${r.n}</span>` : bands ? `<span class="mut sm">${bands}</span>` : ''}${ic('right', 18)}</div></a>`;
}
/** rows + month headings; `last` is the month already on screen (for "show more") */
function histRows(rows, sid, last = '') {
  let m = last;
  return rows.map(r => { const h = monthOf(r.at); const head = h !== m ? `<div class="lbl hmon">${esc(h)}</div>` : ''; m = h; return head + histRow(r, sid); }).join('');
}
const hlink = (sid, f, sec) => `#/t/student/${sid}/history/${f}${sec && sec !== 'all' ? '/' + sec : ''}`;

/** params: [studentId, 'history', filter?, section?] */
export async function studentHistory(params) {
  if (!isLive()) return { title: 'История', html: '<div class="card empty"><b>В демо-режиме история недоступна</b></div>' };
  const [sid, , f0, s0] = params;
  const filter = HTABS.some(([k]) => k === f0) ? f0 : 'all', section = ['R', 'L', 'W', 'S'].includes(s0) ? s0 : '';
  const d = await src.studentHistory(sid, { filter, section });
  const tabs = HTABS.map(([k, l]) => `<a class="${filter === k ? 'on' : ''}" href="${hlink(sid, k, section)}">${l}${d.counts[k] != null ? ` <span class="hn">${d.counts[k]}</span>` : ''}</a>`).join('');
  const secs = [['all', 'Все секции'], ...['R', 'L', 'W', 'S'].map(k => [k, SEC[k].name])].map(([k, l]) => `<a class="${(section || 'all') === k ? 'on' : ''}" href="${hlink(sid, filter, k)}">${l}</a>`).join('');
  const f = JSON.stringify({ filter, section }).replace(/"/g, '&quot;');
  return {
    title: 'История заданий', wide: true,
    html: `${hdr('Все задания', { back: '#/t/student/' + sid, sub: d.student?.name || '' })}
    <div class="lgtabs">${tabs}<a href="#/t/student/${sid}/mocks">Пробники${d.mocks ? ` <span class="hn">${d.mocks}</span>` : ''} ›</a></div>
    <div class="lgtabs sec">${secs}</div>
    <div class="hsearch"><input id="hq" type="search" placeholder="Поиск по тексту ученика и по заданию" autocomplete="off" data-sid="${sid}" data-f="${f}"></div>
    <div id="hlist">${histBody(d, sid, '')}</div>`
  };
}
/** every mock test of one student, apart from trainings */
export async function studentMocks(params) {
  if (!isLive()) return { title: 'Пробники', html: '<div class="card empty"><b>В демо-режиме недоступно</b></div>' };
  const sid = params[0], d = await src.studentMocks(sid);
  return {
    title: 'Пробники', wide: true,
    html: `${hdr('Пробники', { back: '#/t/student/' + sid, sub: d.student?.name || '' })}
    ${d.mocks.length ? mockCards(d.mocks) : '<div class="card empty"><b>Пройденных пробников пока нет</b>Назначьте пробник — результат появится здесь</div>'}`
  };
}
function histBody(d, sid, last) {
  if (!d.rows.length) return `<div class="card empty"><b>${d.q ? 'Ничего не найдено' : 'Здесь пока пусто'}</b></div>`;
  return `<div class="card rows hrows">${histRows(d.rows, sid, last)}</div>${d.more ? `<div class="row-btns" style="justify-content:center;margin-top:12px"><button class="btn" data-act="hist-more" data-off="${d.rows.length}">Показать ещё</button></div>` : ''}`;
}
let hT = 0;
async function hLoad(box, off) {
  const input = document.getElementById('hq'), f = JSON.parse(input.dataset.f), sid = input.dataset.sid;
  return { d: await src.studentHistory(sid, { ...f, q: input.value.trim(), offset: off }), sid };
}
document.addEventListener('input', e => {
  if (e.target.id !== 'hq') return;
  clearTimeout(hT);
  hT = setTimeout(async () => {
    try { const { d, sid } = await hLoad(null, 0); const box = document.getElementById('hlist'); if (box) box.innerHTML = histBody(d, sid, ''); } catch (err) { /* keep what is shown */ }
  }, 300);
});
on('hist-more', async el => {
  el.disabled = true;
  try {
    const { d, sid } = await hLoad(null, Number(el.dataset.off));
    const rows = document.querySelector('#hlist .hrows'), lastHead = [...rows.querySelectorAll('.hmon')].pop()?.textContent || '';
    rows.insertAdjacentHTML('beforeend', histRows(d.rows, sid, lastHead));
    el.dataset.off = Number(el.dataset.off) + d.rows.length;
    if (d.more) el.disabled = false; else el.closest('.row-btns').remove();
  } catch { el.disabled = false; }
});
