// The email for a big update: its own design, in the app's new look.
// Pictures are on listend.uk/assets/email (listend-web/public/assets/email).

const SITE = 'https://listend.uk';
const IMG  = `${SITE}/assets/email`;
const APP_STORE  = 'https://apps.apple.com/app/id6768100093';
const PLAY_STORE = 'https://play.google.com/store/apps/details?id=com.houman.listend';
const POSTAL = process.env.EMAIL_POSTAL_ADDRESS || '';

const C = { page: '#F2EBE0', gold: '#D4A017', ink: '#1A0F0A', sub: '#6B4C35', card: '#FFFFFF' };
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const PREHEADER_PAD = '&#847;&zwnj;&nbsp;'.repeat(90);

const esc = s => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const SUBJECT   = 'Listend has a whole new look';
const PREHEADER = 'Half ratings, new album pages, and tag people in your reviews.';
const INTRO     = "We've redesigned the whole app, and added some of the things you've been asking for.";
const PRO       = 'Listend Pro members can now use their colour theme across the whole app too.';
const NEWS = [
  { img: 'album', title: 'Pages that match the music', text: 'Album, artist and song pages are redesigned, and each album page takes its colours from the cover.' },
  { img: 'half',  title: 'Half ratings',               text: 'Stuck between an 8 and a 9? Give it an 8.5.' },
  { img: 'tag',   title: 'Tag people in reviews',      text: "Type @ and someone's name in a review, and they'll get a notification." },
  { img: 'flip',  title: 'A new Flip a Record',        text: "New look, more streak levels, and a page for every record you've flipped." },
  { img: 'picks', title: 'Albums picked for you',      text: 'Search now suggests albums based on the ones you rate highly.' },
];

/** `imgBase` is only for previews before the pictures are on the site. */
function renderUpdateEmail(c, unsubUrl, imgBase = IMG) {
  const first = (c.name || '').trim().split(/\s+/)[0];
  const hi  = first ? `Hi ${first},` : 'Hi,';
  const cta = `${SITE}/open?to=home`;

  const rows = NEWS.map(n => `
            <tr>
              <td width="96" valign="middle" style="padding:0 0 18px 0;"><img src="${imgBase}/${n.img}.png" width="96" height="96" alt="" style="display:block;width:96px;height:96px;border-radius:18px;border:0;"></td>
              <td valign="middle" style="padding:0 0 18px 16px;">
                <div style="font-size:17px;line-height:21px;font-weight:800;letter-spacing:-0.3px;color:${C.ink};">${esc(n.title)}</div>
                <div style="font-size:15px;line-height:20px;color:${C.sub};margin-top:3px;">${esc(n.text)}</div>
              </td>
            </tr>`).join('');

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(SUBJECT)}</title></head>
<body style="margin:0;padding:0;background:${C.page};font-family:${FONT};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(PREHEADER)}${PREHEADER_PAD}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.page};">
  <tr><td align="center" style="padding:20px 12px 28px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;">
      <tr><td bgcolor="${C.gold}" style="background:${C.gold};border-radius:26px 26px 0 0;padding:24px 24px 0;">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td><img src="${imgBase}/logo.png" width="34" height="34" alt="" style="display:block;border-radius:9px;border:0;"></td>
          <td style="padding-left:10px;font-size:19px;font-weight:800;letter-spacing:-0.4px;color:${C.ink};">Listend</td>
        </tr></table>
        <div style="font-size:36px;line-height:39px;font-weight:800;letter-spacing:-1.4px;margin-top:22px;color:${C.ink};">Listend has a<br><span style="color:#FFFFFF;">whole new look.</span></div>
      </td></tr>
      <tr><td bgcolor="${C.gold}" style="background:${C.gold};font-size:0;line-height:0;"><img src="${imgBase}/hero.png" width="520" alt="The new Flip a Record, album page and logging screen" style="display:block;width:100%;height:auto;border:0;"></td></tr>
      <tr><td bgcolor="${C.card}" style="background:${C.card};border-radius:0 0 26px 26px;padding:24px 22px 26px;">
        <div style="font-size:16px;line-height:23px;color:${C.ink};padding-bottom:22px;">${esc(hi)}<br>${esc(INTRO)}</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}
        </table>
        <div style="font-size:15px;line-height:21px;color:${C.sub};padding:2px 0 20px;">${esc(PRO)}</div>
        <a href="${cta}" style="display:block;text-align:center;background:${C.ink};color:${C.page};font-size:16px;font-weight:800;text-decoration:none;padding:16px;border-radius:999px;">See the new Listend</a>
        <div style="font-size:13px;line-height:18px;color:${C.sub};text-align:center;padding-top:12px;">Still seeing the old look? Update Listend in the <a href="${APP_STORE}" style="color:${C.sub};text-decoration:underline;">App Store</a> or on <a href="${PLAY_STORE}" style="color:${C.sub};text-decoration:underline;">Google Play</a>.</div>
      </td></tr>
      <tr><td style="padding:18px 8px 0;font-size:12px;line-height:18px;color:${C.sub};">
        You're getting this because you have a Listend account.
        <a href="${esc(unsubUrl)}" style="color:${C.sub};text-decoration:underline;">Unsubscribe from these emails</a>.<br>
        Listend · <a href="${SITE}" style="color:${C.sub};text-decoration:underline;">listend.uk</a>${POSTAL ? ` · ${esc(POSTAL)}` : ''}
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>`;

  const text = [
    SUBJECT, '', hi, INTRO, '',
    ...NEWS.map(n => `- ${n.title}: ${n.text}`), '',
    PRO, '',
    `See the new Listend: ${cta}`,
    `Still seeing the old look? Update it: ${APP_STORE} or ${PLAY_STORE}`, '',
    '---',
    "You're getting this because you have a Listend account.",
    `Unsubscribe: ${unsubUrl}`,
    `Listend · ${SITE}${POSTAL ? ` · ${POSTAL}` : ''}`,
  ].join('\n');

  return { subject: SUBJECT, html, text };
}

module.exports = { renderUpdateEmail };
