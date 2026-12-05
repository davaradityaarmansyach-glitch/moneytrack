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
  async createReset(userId, tokenHash, minutes) {
    await db.query('delete from password_resets where user_id = $1 and used_at is null', [userId]);   // token lama tidak berlaku lagi
    await db.query("insert into password_resets (user_id, token_hash, expires_at) values ($1, $2, now() + make_interval(mins => $3))", [userId, tokenHash, minutes]);
  },
  /** Satu transaksi: tandai token terpakai (satu kali, atomik), ganti password, cabut semua sesi. Mengembalikan pengguna atau null. */
  async resetPassword(tokenHash, hash) {
    return db.tx(async c => {
      const t = (await c.query('update password_resets set used_at = now() where token_hash = $1 and used_at is null and expires_at > now() returning user_id', [tokenHash])).rows[0];
      if (!t) return null;
      const u = (await c.query("update users set password_hash = $2 where id = $1 and status = 'aktif' returning id, name, email", [t.user_id, hash])).rows[0] || null;
      if (!u) return null;
      await c.query('delete from sessions where user_id = $1', [u.id]);
      await c.query('update password_resets set used_at = now() where user_id = $1 and used_at is null', [u.id]);
      await c.query("insert into audit (user_id, action, entity, ref) values ($1, 'reset password', 'pengguna', $2)", [u.id, u.id]);
      return u;
    });
  },
  async createEmailChange(userId, newEmail, tokenHash, minutes) {
    await db.query('delete from email_changes where user_id = $1', [userId]);
    await db.query('insert into email_changes (user_id, new_email, token_hash, expires_at) values ($1, $2, $3, now() + make_interval(mins => $4))', [userId, newEmail, tokenHash, minutes]);
  },
  /** Satu transaksi: pakai token (sekali), ganti email, tandai terverifikasi. Bentrok email -> error 23505 dan token dikembalikan. */
  async confirmEmailChange(tokenHash) {
    return db.tx(async c => {
      const t = (await c.query('delete from email_changes where token_hash = $1 and expires_at > now() returning user_id, new_email', [tokenHash])).rows[0];
      if (!t) return null;
      const old = (await c.query('select name, email from users where id = $1', [t.user_id])).rows[0]; if (!old) return null;
      await c.query('update users set email = $2, email_verified = true where id = $1', [t.user_id, t.new_email]);
      await c.query('delete from email_changes where user_id = $1', [t.user_id]);
      await c.query("insert into audit (user_id, action, entity, ref) values ($1, 'ganti email', 'pengguna', $2)", [t.user_id, t.user_id]);
      return { userId: t.user_id, name: old.name, oldEmail: old.email, newEmail: t.new_email };
    });
  },
  async attempts(kind, key, minutes) {
    return (await db.query('select count(*)::int as n from login_attempts where kind = $1 and key = $2 and created_at > now() - make_interval(mins => $3)', [kind, key, minutes])).rows[0].n;
  },
  async addAttempt(kind, key) {
    await db.query('insert into login_attempts (kind, key) values ($1, $2)', [kind, key]);
    if (Math.random() < 0.05) await db.query("delete from login_attempts where created_at < now() - interval '1 day'");
  },
  async clearAttempts(kind, key) { await db.query('delete from login_attempts where kind = $1 and key = $2', [kind, key]); }
});
