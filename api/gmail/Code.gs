// NOEON TOEFL: sends the password letters from the owner's Gmail (up to 100 a day).
// Google Apps Script web app: Execute as «Me», access «Anyone». Its address is the secret MAIL_SCRIPT_URL of the Worker noeon-toefl-api.
// It can send nothing but a letter with a password link of this site, even if the address leaks.
const LINK = /^https:\/\/toefl\.noeon\.org\/#\/reset\?token=[\w-]{30,60}$/;

function doPost(e) {
  const out = r => ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON);
  try {
    const d = JSON.parse(e.postData.contents), to = String(d.to || ''), link = String(d.link || '');
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/.test(to) || !LINK.test(link)) return out({ ok: false, error: 'bad_request' });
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
