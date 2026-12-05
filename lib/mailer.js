/** Pengiriman email lewat SMTP (Gmail App Password, Brevo, Resend SMTP, dll.). Diatur lewat environment variables:
 *  SMTP_HOST, SMTP_PORT (default 465), SMTP_USER, SMTP_PASS, MAIL_FROM (opsional). */
export class MailNotConfigured extends Error {}
export function createMailer(env = {}) {
  const configured = !!(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);
  return {
    configured,
    async send({ to, subject, text, html }) {
      if (!configured) throw new MailNotConfigured('SMTP belum dikonfigurasi');
      const { default: nodemailer } = await import('nodemailer');
      const port = Number(env.SMTP_PORT || 465);
      const t = nodemailer.createTransport({ host: env.SMTP_HOST, port, secure: port === 465, auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } });
      await t.sendMail({ from: env.MAIL_FROM || `MoneyTrack <${env.SMTP_USER}>`, to, subject, text, html });
    }
  };
}
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const page = (title, intro, btn, link, outro) => `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:460px;margin:auto;padding:24px;color:#0f172a">
<div style="font-size:22px;font-weight:700;margin-bottom:16px"><span style="color:#0e3822">Money</span><span style="color:#16a34a">Track</span></div>
<h2 style="margin:0 0 8px;font-size:20px">${esc(title)}</h2><p style="line-height:1.5">${intro}</p>
${btn ? `<p style="margin:22px 0"><a href="${esc(link)}" style="background:#0e3822;color:#fff;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:600;display:inline-block">${esc(btn)}</a></p>
<p style="font-size:12px;color:#64748b;word-break:break-all">Jika tombol tidak berfungsi, salin tautan ini ke browser:<br>${esc(link)}</p>` : ''}
<p style="font-size:13px;color:#64748b;line-height:1.5">${outro}</p></div>`;
export const mails = {
  reset: (name, link, min) => ({ subject: 'Atur ulang password MoneyTrack',
    text: `Halo ${name},\n\nKami menerima permintaan untuk mengatur ulang password akun MoneyTrack Anda. Buka tautan berikut (berlaku ${min} menit, hanya bisa dipakai sekali):\n${link}\n\nJika Anda tidak merasa memintanya, abaikan email ini. Password Anda tidak berubah.`,
    html: page('Atur ulang password', `Halo ${esc(name)}, kami menerima permintaan untuk mengatur ulang password akun Anda. Tautan berlaku <b>${min} menit</b> dan hanya bisa dipakai sekali.`, 'Atur Password Baru', link, 'Jika Anda tidak merasa memintanya, abaikan email ini. Password Anda tidak berubah.') }),
  verifyEmail: (name, link, min) => ({ subject: 'Verifikasi email baru MoneyTrack',
    text: `Halo ${name},\n\nAnda meminta mengganti email akun MoneyTrack ke alamat ini. Buka tautan berikut untuk memverifikasi (berlaku ${min} menit):\n${link}\n\nJika bukan Anda, abaikan email ini. Email akun tidak akan berubah.`,
    html: page('Verifikasi email baru', `Halo ${esc(name)}, Anda meminta mengganti email akun MoneyTrack ke alamat ini. Email baru aktif setelah Anda memverifikasinya. Tautan berlaku <b>${min} menit</b>.`, 'Verifikasi Email', link, 'Jika bukan Anda, abaikan email ini. Email akun tidak akan berubah.') }),
  passwordChanged: name => ({ subject: 'Password MoneyTrack Anda telah diubah',
    text: `Halo ${name},\n\nPassword akun MoneyTrack Anda baru saja diubah dan semua sesi login dikeluarkan. Jika bukan Anda, segera atur ulang password lewat "Forgot Password".`,
    html: page('Password telah diubah', `Halo ${esc(name)}, password akun Anda baru saja diubah dan semua sesi login dikeluarkan.`, '', '', 'Jika bukan Anda, segera atur ulang password lewat "Forgot Password" di halaman login.') }),
  emailChanged: (name, newEmail) => ({ subject: 'Email akun MoneyTrack Anda telah diganti',
    text: `Halo ${name},\n\nEmail akun MoneyTrack Anda telah diganti menjadi ${newEmail}. Jika bukan Anda, segera hubungi admin.`,
    html: page('Email akun diganti', `Halo ${esc(name)}, email akun MoneyTrack Anda telah diganti menjadi <b>${esc(newEmail)}</b>.`, '', '', 'Jika bukan Anda, segera hubungi admin.') })
};
