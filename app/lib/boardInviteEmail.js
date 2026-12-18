/**
 * Whiteboard invitation email. Same table layout and inline styles as the
 * playground invite, so it renders the same in Gmail, Outlook and Apple Mail.
 */

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const initial = (name) => esc((name || '?').trim().charAt(0).toUpperCase() || '?');

const ROLE_TEXT = {
  EDITOR: 'edit',
  COMMENTER: 'comment on',
  VIEWER: 'view',
};

export function boardInviteSubject({ inviterName, title }) {
  return `${inviterName} shared the whiteboard “${title}” with you`;
}

export function boardInviteText({ inviterName, title, role, link, message, needsAccount }) {
  return [
    `${inviterName} invited you to ${ROLE_TEXT[role] || 'view'} the whiteboard “${title}” on BroCode.`,
    message ? `\nMessage from ${inviterName}:\n"${message}"\n` : '',
    `Open the board: ${link}`,
    '',
    needsAccount
      ? 'Create a free BroCode account with this email address, then open the link to join.'
      : 'Sign in to BroCode with this email address to open it.',
  ].join('\n');
}

export function boardInviteHtml({ inviterName, inviterEmail, title, role, link, message, needsAccount }) {
  const year = new Date().getFullYear();
  const font = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const can = ROLE_TEXT[role] || 'view';
  const preheader = `${inviterName} invited you to ${can} “${title}”. Live cursors, comments and an AI facilitator.`;

  const messageBlock = message
    ? `
                <tr>
                  <td style="padding:0 24px 24px 24px;" class="px">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td style="border-left:3px solid #6366f1;padding:4px 0 4px 14px;font-family:${font};font-size:15px;line-height:1.6;color:#374151;">
                          “${esc(message).replace(/\n/g, '<br>')}”
                          <div style="margin-top:6px;font-size:13px;color:#6b7280;">— ${esc(inviterName)}</div>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="x-apple-disable-message-reformatting">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>${esc(boardInviteSubject({ inviterName, title }))}</title>
  <style>
    @media only screen and (max-width: 600px) {
      .container { width: 100% !important; }
      .px { padding-left: 20px !important; padding-right: 20px !important; }
      .h1 { font-size: 22px !important; }
      .outer { padding: 20px 8px !important; }
    }
    a { color: #4f46e5; }
  </style>
</head>
<body style="margin:0;padding:0;background:#f3f4f6;-webkit-text-size-adjust:100%;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${esc(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f3f4f6;">
    <tr>
      <td align="center" style="padding:32px 12px;" class="outer">
        <table role="presentation" class="container" width="560" cellpadding="0" cellspacing="0" border="0" style="width:560px;max-width:560px;">
          <tr>
            <td style="padding:0 4px 16px 4px;font-family:${font};">
              <span style="display:inline-block;width:28px;height:28px;line-height:28px;text-align:center;border-radius:7px;background:#111827;color:#a5b4fc;font-weight:800;font-size:12px;letter-spacing:0.5px;vertical-align:middle;">BC</span>
              <span style="font-size:15px;font-weight:700;color:#111827;vertical-align:middle;margin-left:8px;">BroCode</span>
              <span style="font-size:13px;color:#9ca3af;vertical-align:middle;margin-left:6px;">Boards</span>
            </td>
          </tr>
          <tr>
            <td style="background:#ffffff;border:1px solid #e5e7eb;border-radius:14px;overflow:hidden;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr><td style="height:4px;background:#4f46e5;font-size:0;line-height:0;">&nbsp;</td></tr>
                <tr>
                  <td style="padding:28px 24px 8px 24px;" class="px">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td style="width:44px;height:44px;border-radius:22px;background:#6366f1;color:#ffffff;font-family:${font};font-size:18px;font-weight:700;text-align:center;vertical-align:middle;">${initial(inviterName)}</td>
                        <td style="padding-left:12px;font-family:${font};">
                          <div style="font-size:14px;font-weight:600;color:#111827;">${esc(inviterName)}</div>
                          <div style="font-size:13px;color:#6b7280;">${esc(inviterEmail || '')}</div>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td style="padding:16px 24px 8px 24px;font-family:${font};" class="px">
                    <div style="font-size:12px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#6366f1;">You're invited</div>
                    <h1 class="h1" style="margin:6px 0 0 0;font-size:26px;line-height:1.25;font-weight:700;color:#111827;letter-spacing:-0.02em;">${esc(title)}</h1>
                    <p style="margin:10px 0 0 0;font-size:15px;line-height:1.6;color:#4b5563;">${esc(inviterName)} invited you to <strong style="color:#111827;">${can}</strong> this whiteboard. Everyone sees edits and cursors live, and you can leave comments on anything on the board.</p>
                  </td>
                </tr>
                <tr><td style="height:16px;font-size:0;line-height:0;">&nbsp;</td></tr>
                ${messageBlock}
                <tr>
                  <td style="padding:0 24px 12px 24px;" class="px">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td align="center" bgcolor="#4f46e5" style="border-radius:9px;background:#4f46e5;">
                          <a href="${esc(link)}" style="display:block;padding:14px 20px;font-family:${font};font-size:15px;font-weight:600;line-height:1.2;color:#ffffff;text-decoration:none;text-align:center;border-radius:9px;">Open the board &rarr;</a>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td style="padding:0 24px 24px 24px;font-family:${font};font-size:12px;line-height:1.6;color:#9ca3af;" class="px">
                    Or open this link: <a href="${esc(link)}" style="color:#4f46e5;word-break:break-all;">${esc(link)}</a>
                  </td>
                </tr>
                <tr>
                  <td style="padding:16px 24px 22px 24px;border-top:1px solid #f3f4f6;font-family:${font};font-size:12px;line-height:1.7;color:#6b7280;" class="px">
                    Live cursors &nbsp;&middot;&nbsp; Comments &amp; mentions &nbsp;&middot;&nbsp; Version history &nbsp;&middot;&nbsp; AI facilitator
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 8px 0 8px;font-family:${font};font-size:12px;line-height:1.6;color:#9ca3af;text-align:center;">
              ${needsAccount ? 'Create a free BroCode account with this email address, then open the link to join.' : 'Sign in to BroCode with this email address to open the board.'}<br>
              &copy; ${year} BroCode
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export const emailConfigured = () => Boolean(process.env.EMAIL_USER && process.env.EMAIL_PASSWORD);

let transporter = null;
async function getTransport() {
  if (transporter) return transporter;
  const nodemailer = (await import('nodemailer')).default;
  transporter = nodemailer.createTransport({
    service: 'gmail',
    pool: true,
    auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASSWORD },
  });
  return transporter;
}

/** One email per recipient so addresses aren't shared. */
export async function sendBoardInvite({ to, replyTo, ...data }) {
  const t = await getTransport();
  await t.sendMail({
    from: `"${String(data.inviterName).replace(/["\r\n]/g, '')} via BroCode" <${process.env.EMAIL_USER}>`,
    to,
    replyTo: replyTo || undefined,
    subject: boardInviteSubject(data),
    text: boardInviteText(data),
    html: boardInviteHtml(data),
  });
}
