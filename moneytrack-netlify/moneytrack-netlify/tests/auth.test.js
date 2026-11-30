import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi } from '../lib/api.js';
import { hashPassword, verifyPassword, sha256 } from '../lib/security.js';

/** Repo palsu di memori: meniru kontrak lib/repo.js agar logika keamanan bisa diuji tanpa database. */
function fakeRepo() {
  const users = [], sessions = new Map(), att = [];
  return {
    users, sessions,
    ping: async () => { if (fakeRepo.pingError) throw fakeRepo.pingError; },
    async userByEmail(e) { return users.find(u => u.email === e) || null; },
    async createUser({ name, email, hash, role }) {
      if (users.some(u => u.email === email)) throw Object.assign(new Error('dup'), { code: '23505' });
      const u = { id: 'u' + (users.length + 1), name, email, password_hash: hash, role, status: 'aktif' }; users.push(u); return u;
    },
    async createSession(uid, h) { sessions.set(h, uid); },
    async sessionUser(h) { const u = users.find(x => x.id === sessions.get(h)); return u && u.status === 'aktif' ? u : null; },
    async deleteSession(h) { sessions.delete(h); },
    async deleteAllSessions(uid) { for (const [h, v] of sessions) if (v === uid) sessions.delete(h); },
    async passwordHash(uid) { return users.find(u => u.id === uid).password_hash; },
    async setPassword(uid, h) { users.find(u => u.id === uid).password_hash = h; },
    async attempts(k, key) { return att.filter(a => a.k === k && a.key === key).length; },
    async addAttempt(k, key) { att.push({ k, key }); },
    async clearAttempts(k, key) { for (let i = att.length - 1; i >= 0; i--) if (att[i].k === k && att[i].key === key) att.splice(i, 1); }
  };
}
const H = 'https://app.test';
function client(repo, env = {}) {
  const api = createApi(repo, env);
  return async (path, { method = 'POST', body, cookie, headers = {}, ip = '1.1.1.1', host = H } = {}) => {
    const h = { 'content-type': 'application/json', origin: host, 'x-mt': '1', ...headers }; if (cookie) h.cookie = cookie;
    const res = await api(new Request(host + path, { method, headers: h, body: method === 'GET' ? undefined : (typeof body === 'string' ? body : JSON.stringify(body ?? {})) }), { ip });
    const sc = res.headers.get('set-cookie'); return { res, status: res.status, data: await res.json(), setCookie: sc, cookie: sc ? sc.split(';')[0] : '' };
  };
}
const reg = (c, extra = {}) => c('/api/auth/register', { body: { name: 'Ani', email: 'ani@x.id', password: 'rahasia123', ...extra } });

test('hash password: format scrypt, bukan teks biasa, verifikasi benar/salah', async () => {
  const h = await hashPassword('rahasia123'); assert.ok(h.startsWith('scrypt$')); assert.ok(!h.includes('rahasia123'));
  assert.equal(await verifyPassword('rahasia123', h), true); assert.equal(await verifyPassword('salah', h), false); assert.equal(await verifyPassword('x', 'bukan-hash'), false);
});
test('registrasi: sesi dibuat, cookie HttpOnly+Secure+SameSite, token hanya disimpan sebagai hash', async () => {
  const r = fakeRepo(), c = client(r), x = await reg(c);
  assert.equal(x.status, 201); assert.match(x.setCookie, /HttpOnly/); assert.match(x.setCookie, /Secure/); assert.match(x.setCookie, /SameSite=Lax/);
  const token = x.cookie.split('=')[1]; assert.ok(!r.sessions.has(token) && r.sessions.has(sha256(token)));
  assert.ok(!JSON.stringify(x.data).includes('hash')); assert.equal((await c('/api/auth/me', { method: 'GET', cookie: x.cookie })).status, 200);
});
test('registrasi: validasi server dan email ganda', async () => {
  const c = client(fakeRepo());
  for (const bad of [{ password: '123' }, { email: 'bukan-email' }, { name: '  ' }, { password: 'x'.repeat(200) }]) assert.equal((await reg(c, bad)).status, 400);
  assert.equal((await reg(c)).status, 201); assert.equal((await reg(c)).status, 409); assert.equal((await reg(c, { email: 'ANI@x.id' })).status, 409, 'email tidak sensitif huruf besar');
});
test('ADMIN_EMAIL otomatis menjadi admin, lainnya user', async () => {
  const r = fakeRepo(), c = client(r, { ADMIN_EMAIL: 'Boss@x.id' });
  assert.equal((await reg(c, { email: 'boss@x.id' })).data.user.role, 'admin'); assert.equal((await reg(c, { email: 'lain@x.id' })).data.user.role, 'user');
});
test('login: sukses, dan pesan gagal sama untuk email salah maupun password salah', async () => {
  const c = client(fakeRepo()); await reg(c);
  assert.equal((await c('/api/auth/login', { body: { email: 'ani@x.id', password: 'rahasia123' } })).status, 200);
  const a = await c('/api/auth/login', { body: { email: 'ani@x.id', password: 'salah-salah' } }), b = await c('/api/auth/login', { body: { email: 'tidak@ada.id', password: 'salah-salah' } });
  assert.equal(a.status, 401); assert.equal(b.status, 401); assert.equal(a.data.error, b.data.error);
});
test('login: dibatasi setelah 5 kegagalan, bahkan password benar ikut ditolak', async () => {
  const c = client(fakeRepo()); await reg(c);
  for (let i = 0; i < 5; i++) assert.equal((await c('/api/auth/login', { body: { email: 'ani@x.id', password: 'salah-salah' } })).status, 401);
  assert.equal((await c('/api/auth/login', { body: { email: 'ani@x.id', password: 'rahasia123' } })).status, 429);
});
test('akun nonaktif ditolak saat login dan sesi lamanya tidak berlaku', async () => {
  const r = fakeRepo(), c = client(r), x = await reg(c); r.users[0].status = 'nonaktif';
  assert.equal((await c('/api/auth/login', { body: { email: 'ani@x.id', password: 'rahasia123' } })).status, 403);
  assert.equal((await c('/api/auth/me', { method: 'GET', cookie: x.cookie })).status, 401);
});
test('regenerasi sesi: login mencabut sesi lama dan memberi token baru', async () => {
  const r = fakeRepo(), c = client(r), x = await reg(c);
  const y = await c('/api/auth/login', { body: { email: 'ani@x.id', password: 'rahasia123' }, cookie: x.cookie });
  assert.notEqual(y.cookie, x.cookie); assert.equal((await c('/api/auth/me', { method: 'GET', cookie: x.cookie })).status, 401); assert.equal((await c('/api/auth/me', { method: 'GET', cookie: y.cookie })).status, 200);
});
test('logout mengakhiri sesi di server dan menghapus cookie', async () => {
  const c = client(fakeRepo()), x = await reg(c), o = await c('/api/auth/logout', { cookie: x.cookie });
  assert.match(o.setCookie, /Max-Age=0/); assert.equal((await c('/api/auth/me', { method: 'GET', cookie: x.cookie })).status, 401);
});
test('tanpa cookie atau cookie palsu: tidak terautentikasi', async () => {
  const c = client(fakeRepo()); assert.equal((await c('/api/auth/me', { method: 'GET' })).status, 401); assert.equal((await c('/api/auth/me', { method: 'GET', cookie: 'mt_session=palsu' })).status, 401);
});
test('CSRF: tanpa header X-MT, Origin asing, atau bukan JSON ditolak', async () => {
  const c = client(fakeRepo());
  assert.equal((await c('/api/auth/logout', { headers: { 'x-mt': '0' } })).status, 403);
  assert.equal((await c('/api/auth/logout', { headers: { origin: 'https://jahat.example' } })).status, 403);
  assert.equal((await c('/api/auth/logout', { headers: { 'content-type': 'text/plain' } })).status, 415);
});
test('body terlalu besar atau bukan JSON object ditolak', async () => {
  const c = client(fakeRepo());
  assert.equal((await c('/api/auth/login', { body: JSON.stringify({ email: 'x'.repeat(20000) }) })).status, 413);
  assert.equal((await c('/api/auth/login', { body: '[1,2]' })).status, 400); assert.equal((await c('/api/auth/login', { body: '{rusak' })).status, 400);
});
test('ganti password: butuh login & password lama, mencabut sesi lain, token baru diterbitkan', async () => {
  const r = fakeRepo(), c = client(r), x = await reg(c), y = await c('/api/auth/login', { body: { email: 'ani@x.id', password: 'rahasia123' } });
  assert.equal((await c('/api/auth/password', { body: { oldPassword: 'rahasia123', newPassword: 'baru-12345' } })).status, 401, 'tanpa sesi');
  assert.equal((await c('/api/auth/password', { cookie: y.cookie, body: { oldPassword: 'salah', newPassword: 'baru-12345' } })).status, 403);
  const z = await c('/api/auth/password', { cookie: y.cookie, body: { oldPassword: 'rahasia123', newPassword: 'baru-12345' } });
  assert.equal(z.status, 200); assert.equal((await c('/api/auth/me', { method: 'GET', cookie: x.cookie })).status, 401, 'sesi lain dicabut'); assert.equal((await c('/api/auth/me', { method: 'GET', cookie: z.cookie })).status, 200);
  assert.equal((await c('/api/auth/login', { body: { email: 'ani@x.id', password: 'rahasia123' } })).status, 401); assert.equal((await c('/api/auth/login', { body: { email: 'ani@x.id', password: 'baru-12345' } })).status, 200);
});
test('localhost: cookie tanpa Secure agar bisa diuji lokal; error server tidak membocorkan detail', async () => {
  const c = client(fakeRepo()), x = await c('/api/auth/register', { host: 'http://localhost:8888', body: { name: 'A', email: 'a@b.id', password: 'rahasia123' } });
  assert.doesNotMatch(x.setCookie, /Secure/);
  const bad = createApi({ async userByEmail() { throw new Error('rahasia internal'); }, async attempts() { return 0; } }), res = await bad(new Request(H + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-mt': '1' }, body: '{"email":"a@b.id","password":"x"}' }));
  assert.equal(res.status, 500); assert.ok(!JSON.stringify(await res.json()).includes('rahasia'));
});

test('health: membedakan DATABASE_URL kosong, tabel belum ada, gagal konek, dan ok', async () => {
  const get = (env, err) => { fakeRepo.pingError = err; return client(fakeRepo(), env)('/api/health', { method: 'GET' }); };
  assert.match((await get({})).data.status, /DATABASE_URL belum diisi/);
  assert.match((await get({ DATABASE_URL: 'x' }, Object.assign(new Error('x'), { code: '42P01' }))).data.status, /Tabel belum dibuat/);
  assert.match((await get({ DATABASE_URL: 'x' }, Object.assign(new Error('rahasia'), { code: 'ECONNREFUSED' }))).data.status, /Gagal terhubung/);
  const ok = await get({ DATABASE_URL: 'x' }, null); assert.equal(ok.data.status, 'ok'); fakeRepo.pingError = null;
  assert.ok(!JSON.stringify((await get({ DATABASE_URL: 'x' }, new Error('rahasia'))).data).includes('rahasia'), 'tidak membocorkan detail error'); fakeRepo.pingError = null;
});
