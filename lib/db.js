import pg from 'pg';
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3, idleTimeoutMillis: 10000, connectionTimeoutMillis: 8000 });
export const db = {
  query: (text, params) => pool.query(text, params),
  /** Menjalankan fn dalam satu transaksi database (commit bila sukses, rollback bila gagal). */
  async tx(fn) {
    const c = await pool.connect();
    try { await c.query('begin'); const r = await fn(c); await c.query('commit'); return r; }
    catch (e) { await c.query('rollback').catch(() => {}); throw e; }
    finally { c.release(); }
  }
};
