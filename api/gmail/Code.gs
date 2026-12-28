// NOEON TOEFL: sends the password letters from the owner's Gmail (up to 100 a day).
// Google Apps Script web app: Execute as «Me», access «Anyone». Its address is MAIL_SCRIPT_URL in api/wrangler.toml and is not a secret:
// the script gets only a one-time token and asks the site itself whom to write to, so nobody else can make it send anything.
const API = 'https://toefl-api.noeon.org', SITE = 'https://toefl.noeon.org';
const TOKEN = /^[\w-]{30,60}$/;

function doPost(e) {
  const out = r => ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON);
  try {
    const token = String(JSON.parse(e.postData.contents).token || '');
    if (!TOKEN.test(token)) return out({ ok: false, error: 'bad_token' });
    const r = UrlFetchApp.fetch(API + '/auth/letter', { method: 'post', contentType: 'application/json', payload: JSON.stringify({ token: token }), muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) return out({ ok: false, error: 'site ' + r.getResponseCode() });
    const to = JSON.parse(r.getContentText()).to, link = SITE + '/#/reset?token=' + token;
    const lead = 'Кто-то (надеемся, вы) попросил восстановить пароль на сайте NOEON TOEFL.';
    const tail = 'Ссылка действует 1 час и срабатывает один раз. Если вы ничего не просили, просто удалите письмо: пароль останется прежним.';
    MailApp.sendEmail({
      to: to, name: 'NOEON TOEFL', subject: 'Новый пароль для NOEON TOEFL',
      body: 'Здравствуйте!\n\n' + lead + '\n\nЧтобы придумать новый пароль, откройте ссылку:\n' + link + '\n\n' + tail,
      htmlBody: '<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#16213f;max-width:520px"><p>Здравствуйте!</p><p>' + lead + '</p>' +
        '<p><a href="' + link + '" style="display:inline-block;background:#16213f;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:bold">Придумать новый пароль</a></p>' +
        '<p style="font-size:14px;color:#5b6271">' + tail + '</p></div>'
    });
    return out({ ok: true, left: MailApp.getRemainingDailyQuota() });
  } catch (err) { return out({ ok: false, error: String(err).slice(0, 200) }); }
}
