import { HttpError, json, guard, readBody } from './http.js';
import { mails } from './mailer.js';
import { hashPassword, verifyPassword, newToken, sha256, sessionCookie, clearCookie, readCookie, COOKIE } from './security.js';
const WEAK = new Set(['12345678', '123456789', '1234567890', 'password', 'password1', 'qwertyui', 'qwerty123', 'abcd1234', '11111111']);
const pwProblem = pw => (pw.length < 8 || pw.length > 128 ? 'Password harus 8–128 karakter.' : WEAK.has(pw.toLowerCase()) || /^(.)\1+$/.test(pw) ? 'Password terlalu mudah ditebak.' : '');
const TOKEN = /^[A-Za-z0-9_-]{20,100}$/, RESET_MIN = 30, VERIFY_MIN = 30, INVALID_LINK = 'Tautan tidak valid atau sudah kedaluwarsa.';
const GENERIC = 'Jika email tersebut terdaftar, tautan untuk mengatur ulang password telah dikirim. Periksa kotak masuk dan folder spam Anda.';
const padTo = async (t0, ms) => { const w = ms - (Date.now() - t0); if (w > 0) await new Promise(r => setTimeout(r, w)); };
const EMAIL = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;

/** Router API. Semua akses data lewat `repo`, jadi logika keamanan bisa diuji tanpa database. */
export function createApi(repo, env = {}, service = {}, mailer = { configured: false, async send() { throw new Error('mailer tidak tersedia'); } }) {
  const admin = String(env.ADMIN_EMAIL || '').trim().toLowerCase();
  let dummy;
  const secure = url => !['localhost', '127.0.0.1'].includes(url.hostname);
  const pub = u => ({ name: u.name, email: u.email, role: u.role });
  const current = async req => { const t = readCookie(req, COOKIE); return t ? repo.sessionUser(sha256(t)) : null; };
  const limited = async (kind, key, max, mins) => (await repo.attempts(kind, key, mins)) >= max;
  const start = async (u, req, url) => {   // token baru di setiap login/registrasi/ganti password (regenerasi sesi)
    const t = newToken(); await repo.createSession(u.id, sha256(t), (req.headers.get('user-agent') || '').slice(0, 200));
    return sessionCookie(t, secure(url));
  };
  const site = url => (env.SITE_URL ? String(env.SITE_URL).replace(/\/+$/, '') : url.origin);
  const mail = async m => { try { await mailer.send(m); } catch (e) { console.error('gagal kirim email:', e && e.message); } };   // kegagalan email tidak boleh membocorkan apa pun ke klien
  const busy = () => new HttpError(429, 'Terlalu banyak percobaan. Coba lagi beberapa menit lagi.');

  return async function handle(req, ctx = {}) {
    const url = new URL(req.url), path = url.pathname.replace(/\/+$/, '');
    const ip = String(ctx.ip || req.headers.get('x-nf-client-connection-ip') || 'unknown').slice(0, 64);
    try {
      if (req.method === 'GET' && path === '/api/auth/me') {
        const u = await current(req); return u ? json(200, { user: pub(u) }) : json(401, { error: 'Belum masuk.' });
      }
      if (req.method === 'GET' && path === '/api/health') {   // diagnosis koneksi; hanya mengembalikan kategori masalah, tanpa detail rahasia
        if (!env.DATABASE_URL) return json(200, { status: 'DATABASE_URL belum diisi di Netlify (atau belum deploy ulang setelah diisi)' });
        try { await repo.ping(); return json(200, { status: 'ok', mail: mailer.configured ? 'siap' : 'belum diatur (SMTP_HOST, SMTP_USER, SMTP_PASS)' }); }
        catch (e) { return json(200, { status: e && e.code === '42P01' ? 'Tabel belum dibuat: jalankan db/schema.sql di SQL Editor Neon' : 'Gagal terhubung ke database: periksa nilai DATABASE_URL' }); }
      }
      if (req.method !== 'POST') return json(404, { error: 'Tidak ditemukan.' });
      const bad = guard(req, url); if (bad) return bad;

      if (path.startsWith('/api/rpc/')) {   // fungsi data keuangan; selalu butuh sesi, user_id diambil dari sesi (bukan dari klien)
        const name = path.slice(9), u = await current(req);
        if (!u) return json(401, { ok: false, msg: 'SESI' });
        if (name.startsWith('_') || !Object.prototype.hasOwnProperty.call(service, name)) return json(404, { ok: false, msg: 'Fungsi tidak ditemukan.' });
        const b = await readBody(req, name === 'importLegacy' ? 3e6 : name === 'setAvatar' ? 2e5 : 20000), args = Array.isArray(b.args) ? b.args.slice(0, 6) : [];
        return json(200, await service[name](u.id, ...args));
      }
      if (path === '/api/auth/forgot') {   // pesan selalu sama, baik email terdaftar maupun tidak
        const t0 = Date.now(), b = await readBody(req), email = String(b.email || '').trim().toLowerCase();
        if (email.length > 254 || !EMAIL.test(email)) throw new HttpError(400, 'Format email tidak valid.');
        if (await limited('forgot_ip', ip, 10, 60) || await limited('forgot_email', email, 3, 60)) throw busy();
        await repo.addAttempt('forgot_ip', ip); await repo.addAttempt('forgot_email', email);
        const u = await repo.userByEmail(email);
        if (u && u.status === 'aktif') {
          const token = newToken(); await repo.createReset(u.id, sha256(token), RESET_MIN);
          await mail({ to: u.email, ...mails.reset(u.name, `${site(url)}/?reset=${token}`, RESET_MIN) });
        }
        await padTo(t0, Number(env.FORGOT_MIN_MS ?? 700));   // waktu respons disamakan agar tidak membocorkan keberadaan akun
        return json(200, { ok: true, message: GENERIC });
      }
      if (path === '/api/auth/reset') {
        const b = await readBody(req), token = String(b.token || ''), pw = String(b.password || '');
        if (await limited('reset_ip', ip, 20, 60)) throw busy();
        const pp = pwProblem(pw); if (pp) throw new HttpError(400, pp);   // divalidasi sebelum token dipakai
        const u = TOKEN.test(token) ? await repo.resetPassword(sha256(token), await hashPassword(pw)) : null;
        if (!u) { await repo.addAttempt('reset_ip', ip); throw new HttpError(400, INVALID_LINK); }
        await repo.clearAttempts('login_email', u.email.toLowerCase());
        await mail({ to: u.email, ...mails.passwordChanged(u.name) });
        return json(200, { ok: true, message: 'Password berhasil diperbarui. Silakan masuk dengan password baru.' });
      }
      if (path === '/api/auth/email-change') {
        const u = await current(req); if (!u) throw new HttpError(401, 'Belum masuk.');
        const b = await readBody(req), ne = String(b.newEmail || '').trim().toLowerCase().slice(0, 255), pw = String(b.password || '').slice(0, 128);
        if (ne.length > 254 || !EMAIL.test(ne)) throw new HttpError(400, 'Format email tidak valid.');
        if (ne === String(u.email).toLowerCase()) throw new HttpError(400, 'Email baru sama dengan email saat ini.');
        if (await limited('email_change', u.id, 3, 60) || await limited('password', u.id, 5, 15)) throw busy();
        if (!(await verifyPassword(pw, await repo.passwordHash(u.id)))) { await repo.addAttempt('password', u.id); throw new HttpError(403, 'Password salah.'); }
        await repo.addAttempt('email_change', u.id);
        if (!(await repo.userByEmail(ne))) {   // email yang sudah dipakai tidak dibocorkan: respons tetap sama
          const token = newToken(); await repo.createEmailChange(u.id, ne, sha256(token), VERIFY_MIN);
          await mail({ to: ne, ...mails.verifyEmail(u.name, `${site(url)}/?verify=${token}`, VERIFY_MIN) });
        }
        return json(200, { ok: true, message: `Jika alamat tersebut tersedia, tautan verifikasi telah dikirim ke ${ne}. Email akun baru berganti setelah diverifikasi.` });
      }
      if (path === '/api/auth/verify-email') {
        const b = await readBody(req), token = String(b.token || '');
        if (await limited('verify_ip', ip, 20, 60)) throw busy();
        let r = null;
        try { r = TOKEN.test(token) ? await repo.confirmEmailChange(sha256(token)) : null; }
        catch (e) { if (e && e.code === '23505') throw new HttpError(409, 'Email tersebut sudah dipakai akun lain.'); throw e; }
        if (!r) { await repo.addAttempt('verify_ip', ip); throw new HttpError(400, INVALID_LINK); }
        await mail({ to: r.oldEmail, ...mails.emailChanged(r.name, r.newEmail) });
        return json(200, { ok: true, message: 'Email berhasil diperbarui.', email: r.newEmail });
      }
      if (path === '/api/auth/register') {
        const b = await readBody(req), name = String(b.name || '').trim(), email = String(b.email || '').trim().toLowerCase(), pw = String(b.password || '');
        if (await limited('register_ip', ip, 10, 60)) throw busy();
        if (!name || name.length > 60 || email.length > 254 || !EMAIL.test(email) || pw.length < 8 || pw.length > 128)
          throw new HttpError(400, 'Data tidak valid (nama wajib, email valid, password 8–128 karakter).');
        { const pp = pwProblem(pw); if (pp) throw new HttpError(400, pp); }
        await repo.addAttempt('register_ip', ip);
        let u;
        try { u = await repo.createUser({ name, email, hash: await hashPassword(pw), role: email === admin ? 'admin' : 'user' }); }
        catch (e) { if (e && e.code === '23505') throw new HttpError(409, 'Email sudah terdaftar.'); throw e; }
        return json(201, { user: pub(u) }, [await start(u, req, url)]);
      }
      if (path === '/api/auth/login') {
        const b = await readBody(req), email = String(b.email || '').trim().toLowerCase().slice(0, 254), pw = String(b.password || '').slice(0, 128);
        if (await limited('login_email', email, 5, 15) || await limited('login_ip', ip, 30, 15)) throw busy();
        const u = await repo.userByEmail(email);
        dummy ||= await hashPassword('dummy-password');   // waktu proses sama baik email ada maupun tidak
        const ok = await verifyPassword(pw, u ? u.password_hash : dummy);
        if (!u || !ok) { await repo.addAttempt('login_email', email); await repo.addAttempt('login_ip', ip); throw new HttpError(401, 'Email atau password salah.'); }
        if (u.status !== 'aktif') throw new HttpError(403, 'Akun dinonaktifkan.');
        await repo.clearAttempts('login_email', email);
        const old = readCookie(req, COOKIE); if (old) await repo.deleteSession(sha256(old));
        return json(200, { user: pub(u) }, [await start(u, req, url)]);
      }
      if (path === '/api/auth/logout') {
        const t = readCookie(req, COOKIE); if (t) await repo.deleteSession(sha256(t));
        return json(200, { ok: true }, [clearCookie(secure(url))]);
      }
      if (path === '/api/auth/password') {
        const u = await current(req); if (!u) throw new HttpError(401, 'Belum masuk.');
        const b = await readBody(req), old = String(b.oldPassword || '').slice(0, 128), nw = String(b.newPassword || '');
        { const pp = pwProblem(nw); if (pp) throw new HttpError(400, pp); }
        if (await limited('password', u.id, 5, 15)) throw busy();
        if (!(await verifyPassword(old, await repo.passwordHash(u.id)))) { await repo.addAttempt('password', u.id); throw new HttpError(403, 'Password lama salah.'); }
        await repo.setPassword(u.id, await hashPassword(nw)); await repo.clearAttempts('password', u.id);
        await repo.deleteAllSessions(u.id);   // sesi lama (termasuk perangkat lain) dicabut
        return json(200, { ok: true }, [await start(u, req, url)]);
      }
      return json(404, { error: 'Tidak ditemukan.' });
    } catch (e) {
      if (e instanceof HttpError) return json(e.status, { error: e.message });
      console.error(e); return json(500, { error: 'Terjadi kesalahan di server.' });
    }
  };
}
