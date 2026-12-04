import { HttpError, json, guard, readBody } from './http.js';
import { hashPassword, verifyPassword, newToken, sha256, sessionCookie, clearCookie, readCookie, COOKIE } from './security.js';
const EMAIL = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;

/** Router API. Semua akses data lewat `repo`, jadi logika keamanan bisa diuji tanpa database. */
export function createApi(repo, env = {}, service = {}) {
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
        try { await repo.ping(); return json(200, { status: 'ok' }); }
        catch (e) { return json(200, { status: e && e.code === '42P01' ? 'Tabel belum dibuat: jalankan db/schema.sql di SQL Editor Neon' : 'Gagal terhubung ke database: periksa nilai DATABASE_URL' }); }
      }
      if (req.method !== 'POST') return json(404, { error: 'Tidak ditemukan.' });
      const bad = guard(req, url); if (bad) return bad;

      if (path.startsWith('/api/rpc/')) {   // fungsi data keuangan; selalu butuh sesi, user_id diambil dari sesi (bukan dari klien)
        const name = path.slice(9), u = await current(req);
        if (!u) return json(401, { ok: false, msg: 'SESI' });
        if (name.startsWith('_') || !Object.prototype.hasOwnProperty.call(service, name)) return json(404, { ok: false, msg: 'Fungsi tidak ditemukan.' });
        const b = await readBody(req, name === 'importLegacy' ? 3e6 : 20000), args = Array.isArray(b.args) ? b.args.slice(0, 6) : [];
        return json(200, await service[name](u.id, ...args));
      }
      if (path === '/api/auth/register') {
        const b = await readBody(req), name = String(b.name || '').trim(), email = String(b.email || '').trim().toLowerCase(), pw = String(b.password || '');
        if (await limited('register_ip', ip, 10, 60)) throw busy();
        if (!name || name.length > 60 || email.length > 254 || !EMAIL.test(email) || pw.length < 8 || pw.length > 128)
          throw new HttpError(400, 'Data tidak valid (nama wajib, email valid, password 8–128 karakter).');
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
        if (nw.length < 8 || nw.length > 128) throw new HttpError(400, 'Password baru harus 8–128 karakter.');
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
