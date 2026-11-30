/** Semua SQL autentikasi. Seluruhnya memakai parameter ($1, $2, ...), tidak pernah menyambung string. */
export const makeRepo = db => ({
  async ping() { await db.query('select 1 from users limit 1'); },
  async userByEmail(email) {
    return (await db.query('select id, name, email, password_hash, role, status from users where lower(email) = $1', [email])).rows[0] || null;
  },
  async createUser({ name, email, hash, role }) {
    return db.tx(async c => {
      const u = (await c.query('insert into users (name, email, password_hash, role) values ($1, $2, $3, $4) returning id, name, email, role', [name, email, hash, role])).rows[0];
      await c.query("insert into wallets (user_id, name, type, icon, is_primary) values ($1, 'Dompet Tunai', 'Tunai', '💵', true)", [u.id]);
      await c.query("insert into audit (user_id, action, entity, ref) values ($1, 'daftar', 'pengguna', $2)", [u.id, u.id]);
      return u;
    });
  },
  async createSession(userId, tokenHash, ua) {
    await db.query("insert into sessions (user_id, token_hash, user_agent, expires_at) values ($1, $2, $3, now() + interval '14 days')", [userId, tokenHash, ua]);
  },
  async sessionUser(tokenHash) {
    return (await db.query("select u.id, u.name, u.email, u.role from sessions s join users u on u.id = s.user_id where s.token_hash = $1 and s.expires_at > now() and u.status = 'aktif'", [tokenHash])).rows[0] || null;
  },
  async deleteSession(tokenHash) { await db.query('delete from sessions where token_hash = $1', [tokenHash]); },
  async deleteAllSessions(userId) { await db.query('delete from sessions where user_id = $1', [userId]); },
  async passwordHash(userId) { return (await db.query('select password_hash from users where id = $1', [userId])).rows[0]?.password_hash || ''; },
  async setPassword(userId, hash) { await db.query('update users set password_hash = $2 where id = $1', [userId, hash]); },
  async attempts(kind, key, minutes) {
    return (await db.query('select count(*)::int as n from login_attempts where kind = $1 and key = $2 and created_at > now() - make_interval(mins => $3)', [kind, key, minutes])).rows[0].n;
  },
  async addAttempt(kind, key) {
    await db.query('insert into login_attempts (kind, key) values ($1, $2)', [kind, key]);
    if (Math.random() < 0.05) await db.query("delete from login_attempts where created_at < now() - interval '1 day'");
  },
  async clearAttempts(kind, key) { await db.query('delete from login_attempts where kind = $1 and key = $2', [kind, key]); }
});
