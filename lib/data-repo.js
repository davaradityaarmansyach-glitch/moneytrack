/** SQL data keuangan. Semua kueri berparameter dan selalu difilter user_id. `tx(fn)` menjalankan fn dalam satu transaksi database. */
const WCOL = { name: 'name', type: 'type', icon: 'icon', color: 'color', archived: 'archived', primary: 'is_primary' };
const SEL = `t.id, t.type, t.amount::float8 as amount, to_char(t.occurred_on, 'YYYY-MM-DD') as date, coalesce(c.name, '') as cat,
  t.wallet_id as wallet, coalesce(t.to_wallet_id::text, '') as "to", t.note`;
const FROM = 'from transactions t left join categories c on c.id = t.category_id';
function where(uid, f = {}) {
  const p = [uid], w = ['t.user_id = $1', 't.deleted_at is null'], add = (sql, v) => { p.push(v); w.push(sql.split('?').join('$' + p.length)); };
  if (f.id) add('t.id = ?', f.id);
  if (f.walletId) add('(t.wallet_id = ? or t.to_wallet_id = ?)', f.walletId);
  if (f.from) add('t.occurred_on >= ?::date', f.from);
  if (f.to) add('t.occurred_on <= ?::date', f.to);
  if (f.cat) add('lower(c.name) = lower(?)', f.cat);
  return { sql: w.join(' and '), p };
}
export const makeDataRepo = db => ({
  tx: fn => db.tx(c => fn(makeDataRepo({ query: (t, p) => c.query(t, p), tx: f => f(null) }))),
  async lockUser(uid) { await db.query('select pg_advisory_xact_lock(hashtext($1))', [uid]); },
  async wallets(uid) { return (await db.query('select id, name, type, balance::float8 as balance, icon, color, archived, is_primary as "primary" from wallets where user_id = $1 order by created_at, id', [uid])).rows; },
  async insertWallet(uid, w) { await db.query('insert into wallets (user_id, name, type, balance, icon, color, is_primary) values ($1, $2, $3, $4, $5, $6, $7)', [uid, w.name, w.type, w.balance, w.icon, w.color, !!w.primary]); },
  async updateWallet(uid, id, f) {
    const k = Object.keys(f).filter(x => WCOL[x]); if (!k.length) return;
    await db.query(`update wallets set ${k.map((x, i) => WCOL[x] + ' = $' + (i + 3)).join(', ')} where id = $1 and user_id = $2`, [id, uid, ...k.map(x => f[x])]);
  },
  async adjust(uid, id, delta) { await db.query('update wallets set balance = balance + $3 where id = $1 and user_id = $2', [id, uid, delta]); },
  async clearPrimary(uid) { await db.query('update wallets set is_primary = false where user_id = $1 and is_primary', [uid]); },
  async deleteWallet(uid, id) { await db.query('delete from wallets where id = $1 and user_id = $2', [id, uid]); },
  async refs(uid, id, dest) {
    return (await db.query(`select (select count(*) from transactions where user_id = $1 and (wallet_id = $2 or to_wallet_id = $2))::int as tx,
      (select count(*) from recurring where user_id = $1 and wallet_id = $2)::int as rec, (select count(*) from goal_log where user_id = $1 and wallet_id = $2)::int as gl,
      (select count(*) from transactions where user_id = $1 and $3::uuid is not null and ((wallet_id = $2 and to_wallet_id = $3::uuid) or (wallet_id = $3::uuid and to_wallet_id = $2)))::int as pair`, [uid, id, dest || null])).rows[0];
  },
  async moveRefs(uid, from, to) {
    await db.query('update transactions set wallet_id = $3 where user_id = $1 and wallet_id = $2', [uid, from, to]);
    await db.query('update transactions set to_wallet_id = $3 where user_id = $1 and to_wallet_id = $2', [uid, from, to]);
    await db.query('update recurring set wallet_id = $3 where user_id = $1 and wallet_id = $2', [uid, from, to]);
    await db.query('update goal_log set wallet_id = $3 where user_id = $1 and wallet_id = $2', [uid, from, to]);
  },
  async categories(uid) { return (await db.query('select id, name, kind from categories where user_id = $1 or user_id is null', [uid])).rows; },
  async txList(uid, f = {}) {
    const q = where(uid, f); q.p.push(f.limit || 300);
    return (await db.query(`select ${SEL} ${FROM} where ${q.sql} order by t.occurred_on desc, t.created_at desc limit $${q.p.length}`, q.p)).rows;
  },
  async txGet(uid, id) { const q = where(uid, { id }); return (await db.query(`select ${SEL} ${FROM} where ${q.sql}`, q.p)).rows[0] || null; },
  async walletTotals(uid, id, f = {}) {
    const q = where(uid, { ...f, walletId: id }), i = q.p.length + 1; q.p.push(id);
    return (await db.query(`select coalesce(sum(case when t.type = 'income' then t.amount end), 0)::float8 as inc, coalesce(sum(case when t.type = 'expense' then t.amount end), 0)::float8 as exp,
      coalesce(sum(case when t.type = 'transfer' and t.to_wallet_id = $${i} then t.amount end), 0)::float8 as tin, coalesce(sum(case when t.type = 'transfer' and t.wallet_id = $${i} then t.amount end), 0)::float8 as tout,
      count(*)::int as n ${FROM} where ${q.sql}`, q.p)).rows[0];
  },
  async txInsert(uid, t) {
    return (await db.query('insert into transactions (user_id, type, amount, occurred_on, category_id, wallet_id, to_wallet_id, note) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id', [uid, t.type, t.amount, t.date, t.category_id, t.wallet, t.to, t.note])).rows[0].id;
  },
  async txUpdate(uid, id, t) {
    await db.query('update transactions set type = $3, amount = $4, occurred_on = $5, category_id = $6, wallet_id = $7, to_wallet_id = $8, note = $9, updated_at = now() where id = $1 and user_id = $2', [id, uid, t.type, t.amount, t.date, t.category_id, t.wallet, t.to, t.note]);
  },
  async txSoftDelete(uid, id) { await db.query('update transactions set deleted_at = now(), updated_at = now() where id = $1 and user_id = $2', [id, uid]); },
  async aggMonthly(uid, since) {
    return (await db.query(`select to_char(occurred_on, 'YYYY-MM') as m, type, sum(amount)::float8 as s from transactions where user_id = $1 and deleted_at is null and type <> 'transfer' and occurred_on >= $2::date group by 1, 2`, [uid, since])).rows;
  },
  async aggCat(uid, month) {
    return (await db.query(`select coalesce(c.name, '') as cat, sum(t.amount)::float8 as s ${FROM} where t.user_id = $1 and t.deleted_at is null and t.type = 'expense' and to_char(t.occurred_on, 'YYYY-MM') = $2 group by 1`, [uid, month])).rows;
  },
  async dayChanges(uid, from) {
    return (await db.query(`select to_char(occurred_on, 'YYYY-MM-DD') as d, sum(case when type = 'income' then amount else -amount end)::float8 as v from transactions where user_id = $1 and deleted_at is null and type <> 'transfer' and occurred_on >= $2::date group by 1`, [uid, from])).rows;
  },
  async budgets(uid) { return (await db.query('select b.id, c.name as cat, b.monthly_limit::float8 as "limit" from budgets b join categories c on c.id = b.category_id where b.user_id = $1 order by c.name', [uid])).rows; },
  async upsertBudget(uid, categoryId, limit) { await db.query('insert into budgets (user_id, category_id, monthly_limit) values ($1, $2, $3) on conflict (user_id, category_id) do update set monthly_limit = excluded.monthly_limit', [uid, categoryId, limit]); },
  async deleteBudget(uid, id) { await db.query('delete from budgets where id = $1 and user_id = $2', [id, uid]); },
  async goals(uid, id) {
    return (await db.query(`select id, name, description as "desc", target::float8 as target, saved::float8 as saved, to_char(started_on, 'YYYY-MM-DD') as start, coalesce(to_char(due_on, 'YYYY-MM-DD'), '') as due
      from goals where user_id = $1 and deleted_at is null and ($2::uuid is null or id = $2::uuid) order by started_on, id`, [uid, id || null])).rows;
  },
  async insertGoal(uid, g) { await db.query('insert into goals (user_id, name, description, target, due_on) values ($1, $2, $3, $4, $5)', [uid, g.name, g.desc, g.target, g.due]); },
  async updateGoal(uid, id, g) { await db.query('update goals set name = $3, description = $4, target = $5, due_on = $6 where id = $1 and user_id = $2 and deleted_at is null', [id, uid, g.name, g.desc, g.target, g.due]); },
  async adjustGoal(uid, id, delta) { await db.query('update goals set saved = saved + $3 where id = $1 and user_id = $2 and deleted_at is null', [id, uid, delta]); },
  async softDeleteGoal(uid, id) { await db.query('update goals set deleted_at = now(), saved = 0 where id = $1 and user_id = $2', [id, uid]); },
  async goalLogInsert(uid, goalId, type, amount, wallet) { await db.query('insert into goal_log (user_id, goal_id, type, amount, wallet_id) values ($1, $2, $3, $4, $5)', [uid, goalId, type, amount, wallet]); },
  async goalLog(uid, goalId) {
    return (await db.query(`select id, type, amount::float8 as amount, wallet_id as wallet, to_char(created_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD') as date, created_at as time
      from goal_log where user_id = $1 and goal_id = $2 order by created_at desc limit 200`, [uid, goalId])).rows;
  },
  async goalMoves(uid, from) {
    return (await db.query(`select to_char(created_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD') as d, sum(case when type = 'add' then -amount else amount end)::float8 as v
      from goal_log where user_id = $1 and (created_at at time zone 'Asia/Jakarta')::date >= $2::date group by 1`, [uid, from])).rows;
  },
  async recList(uid, id) {
    return (await db.query(`select r.id, r.type, r.amount::float8 as amount, coalesce(c.name, '') as cat, r.wallet_id as wallet, r.note, r.frequency as freq, to_char(r.next_on, 'YYYY-MM-DD') as next, r.active
      from recurring r left join categories c on c.id = r.category_id where r.user_id = $1 and ($2::uuid is null or r.id = $2::uuid) order by r.next_on, r.id`, [uid, id || null])).rows;
  },
  async recInsert(uid, x) { await db.query('insert into recurring (user_id, type, amount, category_id, wallet_id, note, frequency, next_on) values ($1, $2, $3, $4, $5, $6, $7, $8)', [uid, x.type, x.amount, x.category_id, x.wallet, x.note, x.freq, x.next]); },
  async recUpdate(uid, id, x) { await db.query('update recurring set type = $3, amount = $4, category_id = $5, wallet_id = $6, note = $7, frequency = $8, next_on = $9 where id = $1 and user_id = $2', [id, uid, x.type, x.amount, x.category_id, x.wallet, x.note, x.freq, x.next]); },
  async recSetActive(uid, id, active) { await db.query('update recurring set active = $3 where id = $1 and user_id = $2', [id, uid, active]); },
  async recSetNext(uid, id, next) { await db.query('update recurring set next_on = $3 where id = $1 and user_id = $2', [id, uid, next]); },
  async recDelete(uid, id) { await db.query('delete from recurring where id = $1 and user_id = $2', [id, uid]); },
  async recDueUsers(today) { return (await db.query('select distinct user_id from recurring where active and next_on <= $1::date', [today])).rows.map(r => r.user_id); },
  async auditCount(uid, action) { return (await db.query('select count(*)::int as n from audit where user_id = $1 and action = $2', [uid, action])).rows[0].n; },
  async resetUserData(uid) {   // urutan mengikuti kunci asing; hanya data milik uid
    for (const t of ['goal_log', 'transactions', 'recurring', 'budgets', 'goals', 'wallets']) await db.query(`delete from ${t} where user_id = $1`, [uid]);
  },
  async importWallet(uid, w) {
    return (await db.query('insert into wallets (user_id, name, type, balance, icon, color, archived, is_primary) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id', [uid, w.name, w.type, w.balance, w.icon, w.color, !!w.archived, !!w.primary])).rows[0].id;
  },
  async importGoal(uid, g) {
    return (await db.query('insert into goals (user_id, name, description, target, saved, started_on, due_on) values ($1, $2, $3, $4, $5, $6, $7) returning id', [uid, g.name, g.desc, g.target, g.saved, g.start, g.due])).rows[0].id;
  },
  async importRec(uid, x) { await db.query('insert into recurring (user_id, type, amount, category_id, wallet_id, note, frequency, next_on, active) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [uid, x.type, x.amount, x.category_id, x.wallet, x.note, x.freq, x.next, !!x.active]); },
  async importTxBatch(uid, rows) {
    for (let i = 0; i < rows.length; i += 3000) {
      const c = rows.slice(i, i + 3000), col = k => c.map(r => r[k] == null ? '' : r[k]);
      await db.query(`insert into transactions (user_id, type, amount, occurred_on, category_id, wallet_id, to_wallet_id, note, deleted_at)
        select $1, t.type, t.amount, t.d::date, nullif(t.cat, '')::uuid, t.w::uuid, nullif(t.tw, '')::uuid, t.note, case when t.del then now() end
        from unnest($2::text[], $3::numeric[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::boolean[]) as t(type, amount, d, cat, w, tw, note, del)`,
      [uid, col('type'), col('amount'), col('date'), col('category_id'), col('wallet'), col('to'), col('note'), c.map(r => !!r.deleted)]);
    }
  },
  async importGoalLogBatch(uid, rows) {
    for (let i = 0; i < rows.length; i += 3000) {
      const c = rows.slice(i, i + 3000), col = k => c.map(r => r[k]);
      await db.query(`insert into goal_log (user_id, goal_id, type, amount, wallet_id, created_at)
        select $1, t.g::uuid, t.type, t.amount, t.w::uuid, t.ts::timestamptz from unnest($2::text[], $3::text[], $4::numeric[], $5::text[], $6::text[]) as t(g, type, amount, w, ts)`,
      [uid, col('goal'), col('type'), col('amount'), col('wallet'), col('ts')]);
    }
  },
  async profile(uid) {
    return (await db.query(`select name, email, coalesce(username, '') as username, coalesce(phone, '') as phone, coalesce(avatar, '') as avatar,
      to_char(created_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD') as joined from users where id = $1`, [uid])).rows[0] || null;
  },
  async updateProfile(uid, f) { await db.query('update users set name = $2, username = $3, phone = $4 where id = $1', [uid, f.name, f.username, f.phone]); },
  async setAvatar(uid, v) { await db.query('update users set avatar = $2 where id = $1', [uid, v]); },
  async audit(uid, action, entity, ref, detail) { await db.query('insert into audit (user_id, action, entity, ref, detail) values ($1, $2, $3, $4, $5)', [uid, action, entity, String(ref || ''), String(detail || '').slice(0, 200)]); }
});
