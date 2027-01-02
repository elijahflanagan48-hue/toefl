// One Speaking answer again: the teacher has opened it in a submitted work (or mock). The student hears only this question and records it once.
import * as src from '../data/source.js';
import { ic } from '../lib/icons.js';
import { esc } from '../lib/util.js';
import { on } from '../lib/ui.js';
import * as rec from '../lib/rec.js';
import { LRP_LIMIT, INT_LIMIT } from '../lib/timing.js';

let R = null, seq = 0;
const wait = ms => new Promise(r => setTimeout(r, ms));
const clip = x => `${x.clips || `audio/S/${x.item_id.replace('S-LRP-', 'SP-LR-').replace('S-INT-', 'SP-INT-')}-`}${x.part + 1}.mp3`;
const word = x => (x.task === 'lrp' ? 'Предложение' : 'Вопрос');

function show() {
  const x = R.x, ph = R.phase, el = document.getElementById('app');
  const card = (icon, h, body, cls = '') => `<div class="spk-card"><div class="spk-ic ${cls}">${ic(icon, 30)}</div><h2>${h}</h2>${body}</div>`;
  const html = ph === 'loading' ? '<div class="skel"></div>'
    : ph === 'none' ? card('check', 'Перезаписывать нечего', '<p>Этот ответ уже записан или учитель закрыл перезапись.</p><div class="spk-btns"><a class="btn pri" href="#/today">На главную</a></div>')
    : ph === 'fail' ? card('mic', 'Не загрузилось', `<p>${esc(R.err)}</p><div class="spk-btns"><button class="btn pri" data-act="rd-load">Повторить</button></div>`)
    : ph === 'mic' ? card('mic', `Один ответ ещё раз: ${word(x).toLowerCase()} ${x.part + 1}`, `<p>${esc([x.mock, x.title].filter(Boolean).join(' · '))}</p>
      <p>Вы услышите ${x.task === 'lrp' ? 'предложение' : 'вопрос'} один раз. После сигнала сразу начнётся запись: ${R.lim} секунд. Остальные ответы менять не нужно.</p>
      <div class="lvl" aria-hidden="true"><i id="lvl"></i></div><div class="spk-hint" id="lvlmsg">${R.mic ? 'Скажите что-нибудь вслух: полоска должна двигаться' : 'Сначала проверьте микрофон'}</div>
      ${R.err ? `<p class="spk-err" role="alert">${esc(R.err)}</p>` : ''}
      <div class="spk-btns">${R.mic ? '<button class="btn pri" data-act="rd-go">Начать</button>' : rec.supported() ? '<button class="btn pri" data-act="rd-mic">Включить микрофон</button>' : '<p>Этот браузер не умеет записывать звук. Откройте приложение в Chrome, Edge, Safari или Firefox.</p>'}<a class="btn" href="#/today">Позже</a></div>`)
    : ph === 'listen' ? card('volume', 'Слушайте', `<p>${word(x)} ${x.part + 1}</p>`, 'say')
    : ph === 'gap' ? card('mic', 'Приготовьтесь', '')
    : ph === 'rec' ? card('mic', 'Говорите', `<div class="lvl" aria-hidden="true"><i id="lvl"></i></div><div class="tbar" role="progressbar" aria-label="Время ответа"><i id="tb"></i></div><div class="spk-hint"><span id="tl">${R.lim}</span> с</div>`, 'rec')
    : ph === 'send' ? card('upload', R.err ? 'Запись не загрузилась' : 'Отправляем ответ…', `<p>${R.err ? esc(R.err) + ' Запись сохранена, пока открыта эта страница.' : 'Не закрывайте страницу.'}</p>${R.err ? '<div class="spk-btns"><button class="btn pri" data-act="rd-send">Повторить</button></div>' : ''}`)
    : card('check', 'Ответ отправлен учителю', `<p>Новая запись заменила прежнюю.</p><div class="spk-list"><div class="it"><audio controls src="${R.url}"></audio></div></div><div class="spk-btns"><a class="btn pri" href="#/today">На главную</a></div>`);
  el.innerHTML = `<div class="exam speaking"><div class="xbar"><div class="xb-l"><a class="xexit" href="#/today" aria-label="Выйти">${ic('x', 18)}</a><span class="xsec">${x ? (x.task === 'lrp' ? 'Listen and Repeat' : 'Take an Interview') : 'Speaking'}</span></div><div class="xb-c">${ph === 'rec' ? '<span class="xq-n">идёт запись</span>' : ''}</div><div class="xb-r"></div></div><div class="spk">${html}</div></div>`;
}
const meter = st => rec.meter(st, v => { const el = document.getElementById('lvl'); if (el) el.style.width = Math.round(v * 100) + '%'; if (v > .2 && R?.phase === 'mic') { const m = document.getElementById('lvlmsg'); if (m) m.textContent = '✓ Вас слышно'; } });

async function load() {
  const me = R; R.phase = 'loading'; R.err = ''; show();
  try { me.x = await src.openRedo(me.id, me.part); } catch (e) { if (R === me) { me.phase = 'fail'; me.err = e.message; show(); } return; }
  if (R !== me) return;
  if (me.x) me.lim = me.x.task === 'lrp' ? LRP_LIMIT[me.x.part] : INT_LIMIT;
  me.phase = me.x ? 'mic' : 'none'; show();
}
on('rd-load', load);
on('rd-mic', async () => {
  const me = R;
  try { me.err = ''; const st = await rec.getMic(); if (R !== me) { rec.releaseMic(); return; } me.mic = true; show(); me.stop = meter(st); }
  catch (e) { if (R === me) { me.err = e.message; show(); } }
});
on('rd-go', async () => {
  const me = R, alive = () => R === me; if (me.phase !== 'mic') return;
  rec.audioCtx(); me.stop?.(); rec.releaseMic();
  me.phase = 'listen'; me.err = ''; show(); rec.preload([clip(me.x)]);
  await rec.warmUp(); if (!alive()) return;
  const back = msg => { me.phase = 'mic'; me.mic = false; me.err = msg; show(); };
  if (await rec.playClip(clip(me.x)) === 'error') { if (alive()) back('Запись вопроса не загрузилась. Проверьте интернет и попробуйте ещё раз.'); return; }
  if (!alive()) return;
  const micP = rec.getMic().then(st => ({ st }), e => ({ e }));
  if (me.x.task === 'lrp') { me.phase = 'gap'; show(); await wait(2000); } else await wait(500);
  const m = await micP;
  if (!alive()) { rec.releaseMic(); return; }
  if (m.e) { back(m.e.message); return; }
  await rec.beep(); if (!alive()) return;
  const r = rec.recorder(m.st); me.phase = 'rec'; show(); r.start(); me.stop = meter(m.st);
  const t0 = performance.now();
  await new Promise(res => { const iv = setInterval(() => {
    const t = (performance.now() - t0) / 1000, tb = document.getElementById('tb'), tl = document.getElementById('tl');
    if (tb) tb.style.width = Math.min(100, t / me.lim * 100) + '%'; if (tl) tl.textContent = Math.max(0, Math.ceil(me.lim - t));
    if (t >= me.lim || !alive()) { clearInterval(iv); res(); }
  }, 100); });
  me.stop?.(); me.out = await r.stop(); rec.releaseMic();
  if (!alive()) return;
  if (me.out.blob.size < 300) { back('Ничего не записалось. Проверьте микрофон и попробуйте ещё раз.'); return; }
  me.url = URL.createObjectURL(me.out.blob); send();
});
async function send() {
  const me = R; me.phase = 'send'; me.err = ''; show();
  try { await src.uploadAudio(me.id, me.part, me.out.blob, me.out.ms); if (R === me) { me.phase = 'done'; show(); } }
  catch (e) { if (R === me) { me.err = e.message || 'Проверьте интернет.'; show(); } }
}
on('rd-send', send);

export default function redo(params) {
  return {
    exam: true, title: 'Перезапись ответа',
    mount() { R = { n: ++seq, id: params[0], part: params[1], phase: 'loading' }; load(); },
    unmount() { const me = R; R = null; try { me?.stop?.(); } catch (e) { /* already stopped */ } rec.stopSpeak(); rec.releaseMic(); if (me?.url) URL.revokeObjectURL(me.url); }
  };
}
