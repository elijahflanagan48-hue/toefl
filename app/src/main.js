import { misplaced } from './lib/mockflow.js';
import { ic, mark } from './lib/icons.js';
import { actions, role, closeModal, toast } from './lib/ui.js';
import { pref, applyTheme } from './lib/store.js';
import { hasApi, isDemo, isLive, session, loadMe, post } from './lib/api.js';
import { me as demoMe, teacher as demoTeacher, queue as demoQueue } from './data/mock.js';
import { navCache, navData } from './data/source.js';
import { esc } from './lib/util.js';
import { initNavGlass } from './lib/navglass.js';
import { pushSync, pushForget } from './lib/push.js';

import today from './views/today.js';
import train from './views/train.js';
import mock, { mockNext, mockResult } from './views/mock.js';
import progress from './views/progress.js';
import profile from './views/profile.js';
import { home as tHome, studentsView, reviewList, reviewItem, content } from './views/teacher.js';
import examReading from './views/exam-reading.js';
import practice from './views/practice.js';
import write from './views/write.js';
import work from './views/work.js';
import speak from './views/speak.js';
import redo from './views/redo.js';
import listen from './views/listen.js';
import { studentLog, studentHistory, studentMocks } from './views/slog.js';
import { studentCard, assignView, bankView, assignResults, calibrationView } from './views/tcab.js';
import { teacherMockView } from './views/tmocks.js';
import { login, join, setup, password, forgot, reset } from './views/auth.js';

/* ---------- routes ---------- */
const ROUTES = {
  today, train, mock, progress, profile,
  't/home': tHome, 't/students': studentsView, 't/review': reviewList, 't/content': content, 't/assign': assignView, 't/bank': bankView, 't/calibration': calibrationView,
  'exam/reading': examReading, 'mock/next': mockNext,
  login, join, setup, password, forgot, reset
};
const PUBLIC = new Set(['login', 'join', 'setup', 'forgot', 'reset']);
const PARAM_ROUTES = [['mock/result/', mockResult], ['t/mock/', teacherMockView], ['train/', train], ['t/review/', reviewItem], ['practice/', practice], ['write/', write], ['speak/', speak], ['redo/', redo], ['listen/', listen], ['t/student/', params => (params[1] === 'mocks' ? studentMocks(params) : params[1] === 'history' ? studentHistory(params) : params[1] === 'log' || params[1] === 'attempt' ? studentLog(params) : studentCard(params))], ['t/assign/', assignResults], ['work/', work]];

const NAV = {
  // «Пробники»: results of the passed mocks, apart from trainings. A new mock still opens only when the teacher assigns it.
  student: [['today', 'today', 'Сегодня'], ['train', 'layers', 'Тренировка'], ['mock', 'timer', 'Пробники'], ['progress', 'trend', 'Прогресс'], ['profile', 'user', 'Профиль']],
  // the teacher's own practice / mock pages live inside «Контент» (seen through the student's eyes); profile = avatar
  teacher: [['t/home', 'grid', 'Обзор'], ['t/review', 'inbox', 'Проверка'], ['t/students', 'users', 'Ученики'], ['t/assign', 'cal', 'Назначения'], ['t/content', 'db', 'Контент']]
};
/** which tab a screen belongs to */
function activeTab(path, r) {
  const T = r === 'teacher';
  const rules = [
    [/^t\/student\//, 't/students'], [/^t\/(bank|calibration|mock)/, 't/content'], [/^t\/assign/, 't/assign'], [/^t\/review/, 't/review'],
    [/^(train|practice|write|speak|redo|listen|exam)/, T ? 't/content' : 'train'], [/^mock\/result/, T ? 't/students' : 'mock'], [/^mock/, T ? 't/content' : 'mock'],
    [/^work\//, 'progress'], [/^profile/, T ? '' : 'profile']
  ];
  const own = NAV[r].find(([p]) => path === p || path.startsWith(p + '/'));
  if (own) return own[0];
  for (const [re, tab] of rules) if (re.test(path)) return tab;
  return NAV[r][0][0];
}

function resolve(path) {
  if (ROUTES[path]) return [ROUTES[path], []];
  for (const [pre, fn] of PARAM_ROUTES) if (path.startsWith(pre)) return [fn, path.slice(pre.length).split('/')];
  return null;
}

/** role for navigation: real role when signed in, prototype switch in demo */
export const navRole = () => (isLive() && session.user ? (session.user.role === 'student' ? 'student' : 'teacher') : role());
const home = () => (navRole() === 'teacher' ? 't/home' : 'today');

let newVersion = false;
let current = null, seq = 0, lastPath = null, pushSynced = null;

function renderNav(path) {
  const r = navRole(), items = NAV[r];
  const active = activeTab(path, r);
  const live = isLive(), u = live ? session.user : null;
  // demo names and numbers only in real demo mode: a signed-in person whose profile has not loaded yet gets a blank, never someone else's name
  const name = u ? u.name : live ? '' : r === 'teacher' ? demoTeacher.name : demoMe.full;
  const reviewCnt = r === 'teacher' ? (u ? navCache.queue || 0 : live ? 0 : demoQueue.length) : 0;
  // refresh the counters in the background (at most every 30 s), then redraw the menu once
  if (u) navData(r === 'teacher').then(c => { if (c && lastPath === path) renderNav(path); });
  const next = r === 'student' ? (u ? navCache.tasks?.[0] : live ? null : demoMe.tasks?.[0]) : null;
  const pill = document.getElementById('pill'), key = r + ':' + items.length;
  if (pill.dataset.key !== key) { // build the tabs once per role; afterwards only switch the active one so the pill animates instead of flashing
    pill.dataset.key = key;
    pill.querySelectorAll('a.tab').forEach(a => a.remove());
    pill.insertAdjacentHTML('beforeend', items.map(([p, i, l]) => `<a class="tab" href="#/${p}" data-p="${p}" aria-label="${l}">${ic(i, 22)}<span class="tl">${l}</span></a>`).join(''));
  }
  pill.querySelectorAll('.tab').forEach(a => {
    const on = a.dataset.p === active; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    if (a.dataset.p === 't/review') { let b = a.querySelector('.pcnt'); if (reviewCnt) { if (!b) { b = document.createElement('span'); b.className = 'pcnt'; a.appendChild(b); } b.textContent = reviewCnt > 99 ? '99+' : reviewCnt; } else b?.remove(); }
  });
  document.getElementById('rail').innerHTML = `
    <div class="brand"><span class="mk">${mark(32)}</span><div><b>TOEFL</b><span>by NOEON</span></div></div>
    <nav class="nav">${items.map(([p, i, l]) => `<a class="tab ${p === active ? 'on' : ''}" href="#/${p}">${ic(i, 21)}${l}${p === 't/review' && reviewCnt ? `<span class="cnt">${reviewCnt}</span>` : ''}</a>`).join('')}</nav>
    <div class="foot">
      ${isDemo() && hasApi() ? `<a class="railcta" href="#/login">${ic('user', 19)}<div><b>Демо-режим</b><span>войти в аккаунт</span></div></a>`
        : next ? `<a class="railcta" href="${next.to}">${ic(next.mock ? 'timer' : 'clip', 19)}<div><b>${esc(next.nm)}</b><span>от учителя · ${esc(next.due)}</span></div></a>` : ''}
      ${r === 'teacher' ? `<a class="who ${path === 'profile' ? 'on' : ''}" href="#/profile" title="Профиль и настройки">` : '<div class="who">'}<span class="av">${esc((name || '?')[0])}</span><div><b>${esc(name)}</b><span>${r === 'teacher' ? 'учитель · профиль' : 'ученик'}</span></div>${r === 'teacher' ? '</a>' : '</div>'}
    </div>`;
}

/* Screens of the main tabs are remembered: tapping a tab paints the last version at once, fresh data replaces it in the background.
   Scroll position is remembered per screen as well, so switching tabs feels like switching apps. */
const TAB_PATHS = new Set([...NAV.student, ...NAV.teacher].map(x => x[0]));
const vcache = new Map(), scrollMem = new Map();
const vkey = path => (session.user?.id || 'demo') + ':' + path;
const busy = () => { const a = document.activeElement; return !!(a && a !== document.body && a.matches && a.matches('input,textarea,select,[contenteditable]') && a.closest('#app')); };

function offlineScreen(my) {
  const app = document.getElementById('app');
  document.getElementById('pill').classList.add('hide');
  document.getElementById('rail').innerHTML = '';
  app.className = 'app';
  app.innerHTML = '<div class="empty"><b>Нет связи с сервером</b>Пробуем подключиться ещё раз…<br><br><button class="btn" data-act="retry">Повторить</button></div>';
  clearTimeout(offlineScreen.t);
  offlineScreen.t = setTimeout(() => { if (my === seq) route(); }, 3000);
}

async function route() {
  const my = ++seq;
  let path = (location.hash.replace(/^#\/?/, '').split('?')[0] || '').replace(/\/$/, '');

  // auth gate: with an API configured, everything except the sign-in screens needs a session (or demo mode)
  if (hasApi() && !isDemo()) {
    if (session.token && !session.user) {
      try { await loadMe(); }
      catch (e) {
        // 401 → the token is gone and the sign-in screen follows; anything else (lag, no connection) must not render the app without knowing who this is
        if (e.status !== 401 && session.token) { offlineScreen(my); return; }
      }
    }
    if (!isLive() && !PUBLIC.has(path)) { location.replace('#/login'); return; }
    if (isLive() && session.user?.must_reset && path !== 'password') { location.replace('#/password'); return; }
    if (isLive() && PUBLIC.has(path) && path !== 'reset') { // a link from the letter works on a signed-in device too
      location.replace('#/' + home()); return; }
    if (isLive() && pushSynced !== session.token) { pushSynced = session.token; pushSync(); } // this device ↔ the signed-in account
  }
  const back = misplaced(); if (back) { location.replace(back); return; } // a finished part of a mock cannot be reopened
  if (!path) path = home();
  document.body.dataset.role = navRole();
  const hit = resolve(path);
  if (!hit) { location.replace('#/' + home()); return; }
  const [fn, params] = hit;

  const soft = !!route.soft;
  if (!soft && lastPath !== null && TAB_PATHS.has(lastPath)) scrollMem.set(vkey(lastPath), window.scrollY);
  if (current && current.unmount) current.unmount();
  current = null;
  closeModal();
  const app = document.getElementById('app');

  // the menu answers the touch immediately, before any data is loaded
  if (!soft && !document.body.classList.contains('examing')) renderNav(path);

  const paint = (view, { keep, restore } = {}) => {
    current = view;
    document.body.classList.toggle('examing', !!view.exam);
    document.body.classList.toggle('authing', !!view.auth);
    document.getElementById('pill').classList.toggle('hide', !!view.exam || !!view.auth);
    if (!view.exam && !view.auth) renderNav(path);
    app.className = 'app' + (view.wide ? ' wide' : '');
    if (view.html != null) app.innerHTML = view.html;
    if (view.mount) view.mount(app);
    document.title = (view.title ? view.title + ' · ' : '') + 'NOEON TOEFL';
    if (!keep) window.scrollTo(0, restore || 0);
  };

  // a new version of the site has been installed in the background: moving between tabs is the moment to switch to it
  if (newVersion && !soft && lastPath !== null && TAB_PATHS.has(path)) { location.reload(); return; }

  const key = vkey(path), canCache = TAB_PATHS.has(path);
  const stale = canCache && !soft ? vcache.get(key) : null;
  if (stale) paint(stale, { restore: scrollMem.get(key) || 0 });

  let view, skelT = 0;
  try {
    view = fn(params);
    if (view && typeof view.then === 'function') {
      // nothing cached yet: show the skeleton only if the data takes noticeably long
      if (!soft && !stale) skelT = setTimeout(() => { if (my === seq) app.innerHTML = '<div class="skel"></div><div class="skel"></div>'; }, 140);
      view = await view;
    }
    clearTimeout(skelT);
  } catch (e) {
    clearTimeout(skelT);
    if (e.status === 401) { location.replace('#/login'); return; }
    if (stale) return; // keep showing the last good screen when the refresh fails
    view = { title: 'Ошибка', html: `<div class="empty"><b>Не получилось загрузить</b>${e.message || ''}<br><br><button class="btn" data-act="retry">Повторить</button></div>` };
  }
  if (my !== seq) return; // a newer navigation won

  if (canCache && view.html != null && !view.exam && !view.auth) vcache.set(key, view);
  if (stale) {
    if (view.html === stale.html) return; // nothing changed: leave the screen alone
    if (busy()) return; // do not wipe what the person is typing; the fresh version shows on the next visit
    const y = window.scrollY;
    if (stale.unmount) stale.unmount();
    paint(view, { keep: true });
    window.scrollTo(0, y);
    lastPath = path;
    return;
  }

  paint(view, { keep: soft });
  if (!soft && !matchMedia('(prefers-reduced-motion:reduce)').matches) {
    app.classList.remove('viewin'); void app.offsetWidth; app.classList.add('viewin'); setTimeout(() => app.classList.remove('viewin'), 200);
  }
  lastPath = path;
}

/* warm the data the moment a finger touches a tab, ~100 ms before the click fires */
const warm = e => {
  const a = e.target.closest && e.target.closest('#pill .tab, #rail .tab'); if (!a) return;
  const path = (a.getAttribute('href') || '').replace(/^#\/?/, '');
  const hit = path && resolve(path); if (!hit) return;
  try { const v = hit[0](hit[1]); if (v && v.then) v.catch(() => {}); } catch (e) {}
};
document.addEventListener('pointerdown', warm, { passive: true });

/* re-render on hashchange; same-path re-renders (state toggles) keep scroll and skip the animation */
let lastHash = location.hash;
window.addEventListener('hashchange', async () => {
  route.soft = location.hash === lastHash;
  const y = window.scrollY;
  lastHash = location.hash;
  await route();
  if (route.soft) window.scrollTo(0, y);
  route.soft = false;
});
export const rerender = () => window.dispatchEvent(new Event('hashchange'));
/* a screen opened from saved data: swap in the fresh data when it arrives (only on the main tabs, never while typing) */
window.addEventListener('nt-fresh', () => { const p = (location.hash.replace(/^#\/?/, '').split('?')[0] || '').replace(/\/$/, ''); if (TAB_PATHS.has(p) && !busy()) rerender(); });

/* ---------- event delegation ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const name = el.dataset.act;
  if (name === 'modal-close-bg') { if (e.target === el) closeModal(); return; }
  if (name === 'modal-close') { closeModal(); return; }
  if (name === 'retry') { rerender(); return; }
  if (name === 'theme-toggle') {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    pref.set('themeMode', next); applyTheme(next); rerender(); return;
  }
  if (name === 'notif') { location.hash = '#/progress'; return; }
  if (name === 'logout') {
    (async () => {
      if (isLive()) { await pushForget(); try { await post('/auth/logout'); } catch (e) {} }
      session.set(null); session.user = null; pref.set('demo', false);
      location.hash = '#/login'; rerender();
    })();
    return;
  }
  const fn = actions[name];
  if (fn) { e.preventDefault(); fn(el, e); }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && document.querySelector('.scrim')) { closeModal(); return; }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role="button"][data-act]')) { e.preventDefault(); e.target.click(); return; }
  if (current && current.keys) current.keys(e);
});
document.addEventListener('input', e => {
  if (e.target.dataset.actInput === 'filter-students') {
    const q = e.target.value.trim().toLowerCase();
    document.querySelectorAll('.scard').forEach(c => { c.hidden = q && !c.dataset.name.includes(q); });
  }
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (pref.get('themeMode', 'auto') === 'auto') { applyTheme('auto'); rerender(); }
});
window.addEventListener('nt-toast', e => toast(e.detail));

applyTheme(pref.get('themeMode', 'auto'));
initNavGlass();
route();

/* installable app: offline shell via the service worker; the install prompt is kept for the profile page */
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); window.__installEvt = e; });
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => { try { navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(r => {
    // an app left open for days looks for a new version when it comes back to the screen
    let at = Date.now(); document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - at > 36e5) { at = Date.now(); r.update().catch(() => {}); } });
  }).catch(() => {}); } catch (e) {} });
  if (navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener('controllerchange', () => { newVersion = true; });
  // … or to switch unseen, while the app is in the background on one of the main tabs
  document.addEventListener('visibilitychange', () => { if (document.hidden && newVersion && TAB_PATHS.has(lastPath) && !document.body.classList.contains('examing') && !document.querySelector('.scrim') && !busy()) location.reload(); });
  // a tapped notification asks an open window to show its screen
  navigator.serviceWorker.addEventListener('message', e => { const n = e.data && e.data.nav; if (typeof n === 'string' && n.startsWith('#/')) location.hash = n; });
}
