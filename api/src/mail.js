// Password letters go out from the owner's Gmail through a small Google Apps Script (api/gmail/Code.gs), which also holds the text of the letter.
// The script gets only the one-time token and asks POST /auth/letter for the address.
// Switched on by MAIL_SCRIPT_URL (wrangler.toml); without it «Забыли пароль?» goes to the teacher.
const scriptUrl = env => {
  const u = String(env.MAIL_SCRIPT_URL || '').trim();
  return /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(u) || (env.PUSH_DEV && u.startsWith('http://127.0.0.1')) ? u : null; // the local address only in tests
};
export const mailEnabled = env => !!scriptUrl(env);

/** true when Gmail has accepted the letter */
export async function sendResetLetter(env, token) {
  const url = scriptUrl(env);
  if (!url) return false;
  try {
    // Google answers with a redirect to the result: fetch follows it by itself
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }), signal: AbortSignal.timeout(25000) });
    const t = await r.text(); let d = null; try { d = JSON.parse(t); } catch (e) { /* an HTML page = the script is not published or lost its permission */ }
    if (!d?.ok) console.error('mail', r.status, d?.error || t.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 200));
    return !!d?.ok;
  } catch (e) { console.error('mail', String(e)); return false; }
}
