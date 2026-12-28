// Letters through Resend (resend.com, free plan: 100 a day). Switched on by the Worker secret RESEND_API_KEY;
// without it nothing is sent and «Забыли пароль?» goes to the teacher. MAIL_FROM must be on a domain confirmed in Resend.
export const mailEnabled = env => !!env.RESEND_API_KEY;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** true when the service has accepted the letter */
export async function sendMail(env, { to, subject, text, html }) {
  if (!mailEnabled(env)) return false;
  const base = env.PUSH_DEV && env.RESEND_URL ? env.RESEND_URL : 'https://api.resend.com'; // another address only in tests
  try {
    const r = await fetch(base + '/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject, text, html }) });
    if (!r.ok) console.error('mail', r.status, (await r.text()).slice(0, 300));
    return r.ok;
  } catch (e) { console.error('mail', e); return false; }
}

export function resetLetter(name, link) {
  const lead = 'Кто-то (надеемся, вы) попросил восстановить пароль на сайте NOEON TOEFL.', tail = 'Ссылка действует 1 час и срабатывает один раз. Если вы ничего не просили, просто удалите письмо: пароль останется прежним.';
  return {
    subject: 'Новый пароль для NOEON TOEFL',
    text: `Здравствуйте, ${name}!\n\n${lead}\n\nЧтобы придумать новый пароль, откройте ссылку:\n${link}\n\n${tail}`,
    html: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#16213f;max-width:520px"><p>Здравствуйте, ${esc(name)}!</p><p>${lead}</p>
<p><a href="${esc(link)}" style="display:inline-block;background:#16213f;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:bold">Придумать новый пароль</a></p>
<p style="font-size:14px;color:#5b6271">${tail}</p></div>`
  };
}
