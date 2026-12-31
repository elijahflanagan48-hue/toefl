// Teacher: every mock test from the inside («Контент» → Mock tests): texts, recordings, questions, keys and explanations, before it is assigned.
import * as src from '../data/source.js';
import { isLive, audioTag } from '../lib/api.js';
import { ic } from '../lib/icons.js';
import { SEC, esc, plural } from '../lib/util.js';
import { hdr, on } from '../lib/ui.js';
import { docHtml } from './practice.js';

const NAME = { ctw: 'Complete the Words', rdl: 'Read in Daily Life', rap: 'Academic Passage', lcr: 'Choose a Response', lco: 'Conversation', lan: 'Announcement', lat: 'Academic Talk', bas: 'Build a Sentence', eml: 'Write an Email', dsc: 'Academic Discussion', lrp: 'Listen and Repeat', int: 'Take an Interview' };
const L = i => 'ABCD'[i];
const nq = n => `${n} ${plural(n, 'вопрос', 'вопроса', 'вопросов')}`;
const day = ms => new Date(ms).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });

/** who has this mock: «Виктор · сдан» */
const givenHtml = list => (list.length ? list.map(g => `<span class="chip ${g.done ? 'ok' : ''}">${esc(g.to)}${g.done ? ` · ${g.group ? 'сдали: ' + g.done : 'сдан'}` : ' · выдан'}</span>`).join(' ') : '<span class="fade small">никому не выдан</span>');

/** list on the «Контент» page */
export function mocksCard(mocks) {
  if (!mocks.length) return '';
  const topics = m => m.topics.filter(t => t.task === 'rap').map(t => t.title).join(' · ');
  return `<div class="lbl">Mock tests <b>${mocks.length}</b></div>
    <div class="card rows mklist">${mocks.map(m => `<a class="row" href="#/t/mock/${m.id}"><div class="t"><div class="nm">${esc(m.title)}</div><div class="mt">${esc(topics(m))}</div><div class="mk-g">${givenHtml(m.given)}</div></div>${ic('right', 18)}</a>`).join('')}</div>`;
}

/* ---------- one task ---------- */
const italic = s => esc(String(s)).replace(/\*([^*]+)\*/g, '<i>$1</i>').replace(/\n/g, '<br>');
const expl = s => (s ? `<div class="rq-e mk-key">${italic(s)}</div>` : '');
const opts = (list, key) => `<ul class="rq-o">${list.map((o, i) => `<li class="${i === key ? 'key' : ''}"><b>${L(i)}</b> <span>${esc(o)}</span></li>`).join('')}</ul>`;
const count = it => (it.task === 'ctw' ? it.body.parts.filter(p => p.keep != null).length : it.body.qs?.length || 1);
const play = p => audioTag(p, 'style="width:100%;margin:6px 0"');
const words = it => String(it.explain?.[it.body.qs.length] || '');

function passage(b) {
  const ins = b.insert;
  const sq = (i, k) => (ins && ins.p === i && ins.slots.includes(k) ? `<b class="mk-sq" title="Место для предложения">[${L(ins.slots.indexOf(k))}]</b> ` : ''); // k = how many sentences stand before the square
  return `<div class="mk-text">${b.paras.map((p, i) => `<p>${p.map((s, j) => sq(i, j) + esc(s)).join(' ')} ${sq(i, p.length)}</p>`).join('')}</div>`;
}
function gaps(it) {
  let n = 0;
  return `<div class="mk-text"><p>${esc(it.body.first || '')} ${it.body.parts.map(p => (p.keep == null ? esc(p.t) : `${esc(p.pre || '')}<b class="mk-gap">${esc(p.keep)}<span class="mk-key">${esc(it.key[n++])}</span><span class="mk-line">${'_'.repeat(p.n)}</span></b>${esc(p.post || '')}`)).join('')}</p></div>`;
}
const questions = it => it.body.qs.map((q, i) => `<div class="rq"><p class="rq-s"><b>${i + 1}.</b> ${esc(q.stem)} <span class="fade small">${esc(it.qtypes?.[i] || '')}</span></p>
  ${q.opts ? opts(q.opts, it.key[i]) : `<p class="mk-text">${esc(it.body.insert?.sentence || '')}</p><p class="mk-key"><b>Ответ: ${L(it.key[i])}</b></p>`}${expl(it.explain?.[i])}</div>`).join('');
const clips = (b, list) => `<div class="mk-text"><p>${esc(b.scenario)}</p></div>${b.clips ? play(b.clips + '0.mp3') : ''}<ol class="mk-ol">${list.map((s, i) => `<li>${esc(s)}${b.clips ? play(b.clips + (i + 1) + '.mp3') : ''}</li>`).join('')}</ol>`;

const BODY = {
  ctw: it => gaps(it),
  rdl: it => `<div class="mk-doc">${docHtml(it.body.doc)}</div>${questions(it)}`,
  rap: it => passage(it.body) + questions(it),
  lcr: it => `${play(it.body.audio)}<p class="mk-text">${esc(words(it))}</p>${opts(it.body.qs[0].opts, it.key[0])}${expl(it.explain?.[0])}`,
  lco: it => heard(it), lan: it => heard(it), lat: it => heard(it),
  bas: it => `<p class="rq-s"><b>${esc(it.body.a)}</b></p><p class="rq-s">${it.body.parts.map(p => (p == null ? '____' : esc(p))).join(' ')}</p><p class="mk-chunks">${it.body.chunks.map(c => `<span class="chip">${esc(c)}</span>`).join(' ')}</p>
    <p class="mk-key"><b>Ответ:</b> ${sentence(it)}</p>${expl(it.explain?.[0])}`,
  eml: it => `<div class="mk-text"><p>${esc(it.body.situation)}</p><ul>${it.body.bullets.map(b => `<li>${esc(b)}</li>`).join('')}</ul><p class="fade">Кому: ${esc(it.body.to)} · Тема: ${esc(it.body.subject)}</p></div>`,
  dsc: it => `<div class="mk-text"><p><b>${esc(it.body.professor.name)}.</b> ${esc(it.body.professor.text)}</p>${it.body.students.map(s => `<p><b>${esc(s.name)}.</b> ${esc(s.text)}</p>`).join('')}</div>`,
  lrp: it => clips(it.body, it.body.sentences), int: it => clips(it.body, it.body.questions)
};
const heard = it => `${play(it.body.audio)}<details class="rq-ctx"><summary>Расшифровка</summary><p>${italic(words(it))}</p></details>${questions(it)}`;
function sentence(it) {
  const key = Array.isArray(it.key[0]) ? it.key[0] : it.key; let n = 0;
  const s = it.body.parts.map(p => (p == null ? key[n++] : p)).join(' ').replace(/ ([.,?!])/g, '$1');
  return esc(s[0].toUpperCase() + s.slice(1));
}
/** what the closed row says: the title or the first words */
function headline(it) {
  const b = it.body, cut = s => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > 90 ? t.slice(0, 88).replace(/\s\S*$/, '') + '…' : t; };
  if (it.task === 'ctw') return cut(b.first);
  if (it.task === 'rdl') return cut(b.doc.subject || b.doc.head || b.doc.title || (b.doc.who ? b.doc.who + ': ' : '') + (b.doc.paras?.[0] || b.doc.msgs?.[0]?.text || ''));
  if (['lco', 'lan', 'lat'].includes(it.task)) return cut(words(it).replace(/^(Man|Woman|Narrator|Speaker)[^:]{0,12}: /, ''));
  return cut(b.title || b.subject || b.course);
}

/** short tasks of one kind (replies, sentences) share a row, everything else has its own */
function rows(ids, items) {
  const out = [];
  for (const id of ids) {
    const it = items[id]; if (!it) continue;
    const last = out[out.length - 1];
    if (['lcr', 'bas'].includes(it.task) && last?.task === it.task) last.list.push(it); else out.push({ task: it.task, list: [it] });
  }
  return out.map(g => {
    const it = g.list[0], many = ['lcr', 'bas'].includes(g.task), n = g.list.reduce((a, x) => a + count(x), 0);
    const info = many ? `${g.list.length} ${g.task === 'lcr' ? plural(g.list.length, 'реплика', 'реплики', 'реплик') : plural(g.list.length, 'предложение', 'предложения', 'предложений')}`
      : g.task === 'ctw' ? `${n} ${plural(n, 'пропуск', 'пропуска', 'пропусков')}` : g.task === 'lrp' ? `${it.body.sentences.length} предложений` : g.task === 'int' ? nq(it.body.questions.length) : it.body.qs ? nq(n) : '';
    return `<details class="card pad mk-it"><summary><div class="t"><div class="nm">${NAME[g.task]}</div>${many ? '' : `<div class="mt">${esc(headline(it))}</div>`}</div><span class="fade small">${info}</span></summary>
      ${g.list.map((x, i) => `<div class="mk-one">${many ? `<div class="fade small"><b>${i + 1}</b></div>` : ''}${BODY[x.task](x)}<div class="mk-id fade small">${esc(x.id)} · уровень ${x.level}</div></div>`).join('')}</details>`;
  }).join('');
}

const MODS = { M1: ['Модуль 1', 'одинаковый для всех'], lower: ['Модуль 2, лёгкий', 'после слабого первого модуля'], upper: ['Модуль 2, сложный', 'после сильного первого модуля'] };
const itemsIn = (def, sec) => [...new Set(Object.values(def[sec]).flat())];

export async function teacherMockView(params) {
  if (!isLive()) return { title: 'Mock test', html: `${hdr('Mock test', { back: '#/t/content' })}<div class="card empty"><b>Доступно в аккаунте</b></div>` };
  const [id, tab] = params, sec = 'RLWS'.includes(tab) && tab ? tab : 'R';
  const { mock, items, given } = await src.teacherMock(id), def = mock.def;
  const part = (title, note, ids) => { const q = ids.reduce((a, x) => a + (items[x] ? count(items[x]) : 0), 0); return `<div class="lbl">${title} <b>${nq(q)}</b>${note ? ` <span class="fade small mk-note">${note}</span>` : ''}</div>${rows(ids, items)}`; };
  const body = 'RL'.includes(sec) ? Object.keys(MODS).map(m => part(...MODS[m], def[sec][m])).join('')
    : rows(sec === 'W' ? [...def.W.bas, def.W.eml, def.W.dsc].flat() : [def.S.lrp, def.S.int].flat(), items);
  return {
    title: mock.title, wide: true,
    html: `${hdr(mock.title, { back: '#/t/content', sub: `${Object.keys(items).length} заданий с ответами и пояснениями`, right: `<button class="btn sm pri" data-act="assign" data-task="M:${esc(mock.id)}">${ic('plus', 16)} Назначить</button>` })}
    <div class="mk-g" style="margin-bottom:12px">${givenHtml(given)}</div>
    <div class="lgtabs">${['R', 'L', 'W', 'S'].map(k => `<a href="#/t/mock/${esc(mock.id)}/${k}" class="${k === sec ? 'on' : ''}">${SEC[k].name} <span class="hn">${itemsIn(def, k).length}</span></a>`).join('')}</div>
    <div class="row-btns mk-tools"><button class="btn sm" data-act="mk-open">Развернуть всё</button><button class="btn sm" data-act="mk-keys">Скрыть ответы</button><button class="btn sm" data-act="mock-go" data-id="${esc(mock.id)}">${ic('play', 16)} Пройти самому</button></div>
    <div id="mk-body">${body}</div>`
  };
}
on('mk-open', el => {
  const all = [...document.querySelectorAll('#mk-body .mk-it')], open = !all.every(d => d.open);
  all.forEach(d => { d.open = open; }); el.textContent = open ? 'Свернуть всё' : 'Развернуть всё';
});
on('mk-keys', el => { const off = document.getElementById('mk-body').classList.toggle('nokeys'); el.textContent = off ? 'Показать ответы' : 'Скрыть ответы'; });
// one recording at a time
if (typeof document !== 'undefined') document.addEventListener('play', e => { if (e.target.closest?.('#mk-body')) document.querySelectorAll('#mk-body audio').forEach(a => { if (a !== e.target) a.pause(); }); }, true);
