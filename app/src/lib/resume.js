// An unfinished task is kept on the device so the student can come back after leaving or minimising the app.
// One run per person (the latest one). A view saves a snapshot while it works and clears it when the task is finished or left on purpose.
// No imports from api.js here (api.js and the views import this file); the person comes from the session token in storage.
const MAX_AGE = 3 * 864e5;
let uid = 'demo';
/** the views call this once they know who is signed in (main.js after the profile loads) */
export const setResumeUser = id => { uid = id == null ? 'demo' : String(id); };
const key = () => 'nt.run:' + uid;

/** the page was just opened (not reached by tapping inside the app): a task route may then restore itself */
let boot = true;
window.addEventListener('hashchange', () => { boot = false; });

const bare = h => h.replace(/([?&])resume=1(&|$)/, (m, a, b) => (b ? a : '')).replace(/[?&]$/, '');

export function saveRun(run) {
  try { localStorage.setItem(key(), JSON.stringify({ ...run, t: Date.now() })); } catch (e) { /* storage full or blocked: the task still works, it just cannot be resumed */ }
}
export function getRun() {
  try {
    const r = JSON.parse(localStorage.getItem(key()));
    if (!r || Date.now() - r.t > MAX_AGE) { if (r) localStorage.removeItem(key()); return null; }
    return r;
  } catch (e) { return null; }
}
export function clearRun(kind) {
  try { const r = JSON.parse(localStorage.getItem(key())); if (!kind || (r && r.kind === kind)) localStorage.removeItem(key()); } catch (e) {}
}
/** link that reopens the saved task and restores it */
export const resumeLink = r => r.hash + (r.hash.includes('?') ? '&' : '?') + 'resume=1';
/** the snapshot for this exact screen, when the person asked to continue (button on «Сегодня») or the page was reloaded onto it */
export function takeRun(kind) {
  const r = getRun();
  if (!r || r.kind !== kind) return null;
  const here = bare(location.hash);
  if (bare(r.hash) !== here) return null;
  const asked = /[?&]resume=1(&|$)/.test(location.hash);
  if (!asked && !boot) return null;
  boot = false;
  return r.snap;
}
/** write the snapshot when the app goes to the background or is closed */
export function onLeave(fn) {
  const f = () => { if (document.visibilityState === 'hidden') fn(); };
  document.addEventListener('visibilitychange', f);
  window.addEventListener('pagehide', fn);
  return () => { document.removeEventListener('visibilitychange', f); window.removeEventListener('pagehide', fn); };
}
export const currentHash = () => bare(location.hash);
