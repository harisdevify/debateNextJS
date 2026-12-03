export interface EmailContent {
  subject: string;
  text: string;
  html: string;
}

const APP_NAME = 'Debate';

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** Names come from user input: keep them out of the subject and escape them in HTML. */
const firstName = (fullname: string) =>
  fullname.replace(/[\r\n]+/g, ' ').trim().split(/\s+/)[0]?.slice(0, 40) || 'there';

function layout(title: string, name: string, intro: string, button: string, url: string, outro: string) {
  const safeName = escapeHtml(firstName(name));
  const safeUrl = escapeHtml(url);
  const html = `<!doctype html>
<html lang="en"><body style="margin:0;padding:24px;background:#f4f7f6;font-family:Arial,Helvetica,sans-serif;color:#13201c">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">
<table role="presentation" width="100%" style="max-width:520px;background:#ffffff;border-radius:12px;padding:32px" cellspacing="0" cellpadding="0"><tr><td>
<h1 style="margin:0 0 16px;font-size:20px">${escapeHtml(title)}</h1>
<p style="margin:0 0 12px;line-height:1.5">Assalamu alaikum ${safeName},</p>
<p style="margin:0 0 24px;line-height:1.5">${escapeHtml(intro)}</p>
<p style="margin:0 0 24px"><a href="${safeUrl}" style="background:#0f766e;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:8px;display:inline-block;font-weight:bold">${escapeHtml(button)}</a></p>
<p style="margin:0 0 8px;line-height:1.5;font-size:13px;color:#4b5b56">If the button does not work, copy this link into your browser:</p>
<p style="margin:0 0 24px;font-size:13px;word-break:break-all"><a href="${safeUrl}" style="color:#0f766e">${safeUrl}</a></p>
<p style="margin:0;line-height:1.5;font-size:13px;color:#4b5b56">${escapeHtml(outro)}</p>
</td></tr></table></td></tr></table></body></html>`;
  return html;
}

export function verifyEmailContent(fullname: string, url: string): EmailContent {
  const intro = 'Please confirm your email address to finish setting up your account. You need this to join debates.';
  const outro = 'This link works once and expires in 24 hours. If you did not create an account, you can ignore this email.';
  return {
    subject: `Confirm your email for ${APP_NAME}`,
    text: `Assalamu alaikum ${firstName(fullname)},\n\n${intro}\n\nConfirm your email: ${url}\n\n${outro}\n`,
    html: layout('Confirm your email', fullname, intro, 'Confirm email', url, outro),
  };
}

export function resetPasswordContent(fullname: string, url: string): EmailContent {
  const intro = 'We received a request to reset your password. Use the button below to choose a new one.';
  const outro = 'This link works once and expires in 1 hour. If you did not ask for this, you can ignore this email and your password will stay the same.';
  return {
    subject: `Reset your ${APP_NAME} password`,
    text: `Assalamu alaikum ${firstName(fullname)},\n\n${intro}\n\nReset your password: ${url}\n\n${outro}\n`,
    html: layout('Reset your password', fullname, intro, 'Reset password', url, outro),
  };
}
