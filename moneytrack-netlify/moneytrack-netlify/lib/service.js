/** Logika bisnis keuangan. Nama dan argumen fungsi sama dengan versi Apps Script (tanpa token), jadi UI lama mudah dipasang.
 *  Semua perubahan data berjalan dalam satu transaksi database, dikunci per pengguna, dan memeriksa kepemilikan lewat user_id. */
const r2 = n => Math.round(n * 100) / 100;
const WT = ['Tunai', 'Bank', 'E-Wallet', 'Tabungan'], UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d;
const fail = msg => ({ ok: false, msg }), ok = (o = {}) => ({ ok: true, ...o }), obj = x => (x && typeof x === 'object' ? x : {});
const NFT = fail('Transaksi tidak ditemukan.'), NFW = fail('Dompet tidak ditemukan.');
const ARCH = 'Pulihkan dompet yang diarsipkan terlebih dahulu.';

export function createService(repo, clock = Date.now) {
  const today = () => new Date(clock() + 7 * 3600e3).toISOString().slice(0, 10);
  const mut = (uid, fn) => repo.tx(async r => { await r.lockUser(uid); return fn(r); });
  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
  async function eff(r, uid, x, sg) {   // transfer hanya memindahkan saldo; income/expense mengubah total
    const a = Number(x.amount);
    if (x.type === 'income') await r.adjust(uid, x.wallet, sg * a);
    else if (x.type === 'expense') await r.adjust(uid, x.wallet, -sg * a);
    else if (x.type === 'transfer') { await r.adjust(uid, x.wallet, -sg * a); await r.adjust(uid, x.to, sg * a); }
  }
  function check(ws, cats, x) {
    const a = Number(x.amount), w = ws.find(v => v.id === x.wallet && !v.archived), d = ws.find(v => v.id === x.to && !v.archived);
    if (!(r2(a) > 0) || a > 1e12) return 'Nominal harus lebih dari 0.';
    if (!['income', 'expense', 'transfer'].includes(x.type)) return 'Jenis tidak valid.';
    if (!w) return 'Dompet tidak ditemukan atau sudah diarsipkan.';
    if (x.type === 'transfer' && (!d || d.id === w.id)) return 'Dompet tujuan tidak valid.';
    if (!validDate(x.date || today())) return 'Tanggal tidak valid.';
    if (x.type !== 'transfer' && x.cat && !cats.some(c => c.kind === x.type && same(c.name, x.cat))) return 'Kategori tidak dikenal.';
    return '';
  }
  const norm = (cats, x) => {
    const c = x.type === 'transfer' ? null : cats.find(v => v.kind === x.type && same(v.name, x.cat || ''));
    return { type: x.type, amount: r2(Number(x.amount)), date: x.date || today(), category_id: c ? c.id : null, wallet: x.wallet, to: x.type === 'transfer' ? x.to : null, note: String(x.note || '').slice(0, 200) };
  };
  async function addIn(r, uid, x) {
    const ws = await r.wallets(uid), cats = await r.categories(uid), e = check(ws, cats, x); if (e) return fail(e);
    const n = norm(cats, x); await eff(r, uid, n, 1);
    await r.audit(uid, 'tambah', 'transaksi', await r.txInsert(uid, n), n.type + ' ' + n.amount); return ok();
  }
  const wf = (name, type, icon, color) => {
    name = String(name || '').trim().slice(0, 40);
    if (!name) return { e: 'Nama dompet wajib diisi.' };
    if (!WT.includes(type)) return { e: 'Jenis dompet tidak valid.' };
    return { name, type, icon: String(icon || '').slice(0, 4), color: /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#16a34a' };
  };

  return {
    // ---------- Transaksi ----------
    addTx: (uid, x) => mut(uid, r => addIn(r, uid, obj(x))),
    updTx: (uid, id, x) => !UUID.test(id) ? NFT : mut(uid, async r => {
      x = obj(x); const o = await r.txGet(uid, id); if (!o) return NFT;
      const ws = await r.wallets(uid), cats = await r.categories(uid), e = check(ws, cats, x); if (e) return fail(e);
      if (ws.some(w => w.archived && (w.id === o.wallet || w.id === o.to))) return fail(ARCH);
      const n = norm(cats, x); await eff(r, uid, o, -1); await eff(r, uid, n, 1); await r.txUpdate(uid, id, n);
      await r.audit(uid, 'ubah', 'transaksi', id, o.amount + ' -> ' + n.amount); return ok();
    }),
    dupTx: (uid, id) => !UUID.test(id) ? NFT : mut(uid, async r => {
      const o = await r.txGet(uid, id); if (!o) return NFT;
      return addIn(r, uid, { type: o.type, amount: o.amount, date: today(), cat: o.cat, wallet: o.wallet, to: o.to || null, note: o.note });
    }),
    delTx: (uid, id) => !UUID.test(id) ? NFT : mut(uid, async r => {   // soft delete: baris tetap ada, saldo dikembalikan
      const o = await r.txGet(uid, id); if (!o) return NFT;
      if ((await r.wallets(uid)).some(w => w.archived && (w.id === o.wallet || w.id === o.to))) return fail(ARCH);
      await eff(r, uid, o, -1); await r.txSoftDelete(uid, id); await r.audit(uid, 'hapus', 'transaksi', id, o.type + ' ' + o.amount); return ok();
    }),
    // ---------- Dompet ----------
    addWallet: (uid, name, type, bal, icon, color) => {
      const f = wf(name, type, icon, color), b = r2(Number(bal) || 0); if (f.e) return fail(f.e); if (Math.abs(b) > 1e12) return fail('Saldo awal tidak valid.');
      return mut(uid, async r => {
        const ws = await r.wallets(uid); if (ws.some(w => !w.archived && same(w.name, f.name))) return fail('Nama dompet sudah dipakai.');
        await r.insertWallet(uid, { ...f, balance: b, primary: !ws.some(w => !w.archived) }); await r.audit(uid, 'tambah', 'dompet', '', f.name); return ok();
      });
    },
    updWallet: (uid, id, x) => {
      x = obj(x); const f = wf(x.name, x.type, x.icon, x.color); if (f.e) return fail(f.e); if (!UUID.test(id)) return NFW;
      return mut(uid, async r => {
        const ws = await r.wallets(uid); if (!ws.some(w => w.id === id)) return NFW;
        if (ws.some(w => w.id !== id && !w.archived && same(w.name, f.name))) return fail('Nama dompet sudah dipakai.');
        await r.updateWallet(uid, id, f); await r.audit(uid, 'ubah', 'dompet', id, f.name); return ok();   // saldo tidak pernah diubah dari sini
      });
    },
    setPrimary: (uid, id) => !UUID.test(id) ? NFW : mut(uid, async r => {
      const w = (await r.wallets(uid)).find(v => v.id === id && !v.archived); if (!w) return NFW;
      await r.clearPrimary(uid); await r.updateWallet(uid, id, { primary: true }); await r.audit(uid, 'utama', 'dompet', id, w.name); return ok();
    }),
    archiveWallet: (uid, id) => !UUID.test(id) ? NFW : mut(uid, async r => {
      const w = (await r.wallets(uid)).find(v => v.id === id); if (!w) return NFW;
      if (w.archived) return fail('Dompet sudah diarsipkan.');
      if (w.primary) return fail('Dompet utama tidak bisa diarsipkan. Jadikan dompet lain sebagai utama dahulu.');
      if (Math.abs(w.balance) > 0.004) return fail('Saldo harus Rp 0. Pindahkan saldo lewat Transfer terlebih dahulu.');
      await r.updateWallet(uid, id, { archived: true }); await r.audit(uid, 'arsip', 'dompet', id, w.name); return ok();
    }),
    restoreWallet: (uid, id) => !UUID.test(id) ? NFW : mut(uid, async r => {
      const ws = await r.wallets(uid), w = ws.find(v => v.id === id); if (!w) return NFW;
      if (ws.some(v => v.id !== id && !v.archived && same(v.name, w.name))) return fail('Nama dompet sudah dipakai dompet aktif. Ubah salah satu namanya dahulu.');
      await r.updateWallet(uid, id, { archived: false }); await r.audit(uid, 'pulihkan', 'dompet', id, w.name); return ok();
    }),
    /** Hapus permanen. Bila punya riwayat/jadwal, transaksi dan saldonya dipindahkan ke dompet tujuan agar total uang tetap. */
    deleteWallet: (uid, id, moveTo) => !UUID.test(id) ? NFW : mut(uid, async r => {
      const ws = await r.wallets(uid), w = ws.find(v => v.id === id); if (!w) return NFW;
      if (w.primary) return fail('Dompet utama tidak bisa dihapus. Jadikan dompet lain sebagai utama dahulu.');
      const d = ws.find(v => v.id === moveTo && v.id !== id && !v.archived), refs = await r.refs(uid, id, d && d.id);
      if (refs.tx || refs.rec || refs.gl) {
        if (!d) return fail('Dompet punya riwayat transaksi. Arsipkan, atau pilih dompet tujuan untuk memindahkan transaksi dan saldonya.');
        if (refs.pair) return fail('Ada transfer antara dompet ini dan dompet tujuan. Pilih dompet tujuan lain atau arsipkan dompet ini.');
        await r.moveRefs(uid, id, d.id); await r.adjust(uid, d.id, w.balance); await r.audit(uid, 'pindah', 'dompet', id, refs.tx + ' transaksi -> ' + d.name);
      }
      await r.audit(uid, 'hapus', 'dompet', id, w.name); await r.deleteWallet(uid, id); return ok();
    }),
    async getWallet(uid, id, f) {
      if (!UUID.test(id)) return NFW; f = obj(f);
      const q = { from: validDate(f.from) ? f.from : '', to: validDate(f.to) ? f.to : '', cat: String(f.cat || '').slice(0, 40) };
      const w = (await repo.wallets(uid)).find(v => v.id === id); if (!w) return NFW;
      const t = await repo.walletTotals(uid, id, q);
      return ok({ w, inc: t.inc, exp: t.exp, tin: t.tin, tout: t.tout, n: t.n, tx: await repo.txList(uid, { ...q, walletId: id, limit: 200 }) });
    },
    // ---------- Data dashboard ----------
    async getData(uid) {
      const cur = today().slice(0, 7), ws = await repo.wallets(uid), active = ws.filter(w => !w.archived), mon = {};
      let inc = 0, exp = 0; const cat = {};
      for (const a of await repo.aggMonthly(uid, today().slice(0, 4) + '-01-01')) { mon[a.m] = mon[a.m] || { i: 0, e: 0 }; if (a.type === 'income') mon[a.m].i += a.s; else mon[a.m].e += a.s; }
      if (mon[cur]) { inc = mon[cur].i; exp = mon[cur].e; }
      for (const c of await repo.aggCat(uid, cur)) cat[c.cat] = c.s;
      const cats = (await repo.categories(uid)).map(c => ({ name: c.name, kind: c.kind }));
      return ok({ wallets: active, warch: ws.filter(w => w.archived), tx: await repo.txList(uid, { limit: 300 }), budgets: [], goals: [], rec: [], cat, mon, categories: cats,
        sum: { balance: r2(active.reduce((s, w) => s + w.balance, 0)), inc, exp } });
    },
    async getTrend(uid, days) {
      days = Number(days) === 30 ? 30 : 7; const td = today(), ev = {};
      const cur = r2((await repo.wallets(uid)).filter(w => !w.archived).reduce((s, w) => s + w.balance, 0));
      const day = i => new Date(new Date(td + 'T12:00:00Z').getTime() - i * 864e5).toISOString().slice(0, 10);
      for (const c of await repo.dayChanges(uid, day(days - 1))) { const d = c.d > td ? td : c.d; ev[d] = (ev[d] || 0) + c.v; }   // tanggal masa depan sudah ada di saldo sekarang
      const pts = []; let bal = cur;
      for (let i = 0; i < days; i++) { const d = day(i), c = r2(ev[d] || 0); pts.unshift({ d, b: r2(bal), ch: c }); bal -= c; }
      const start = r2(bal), change = r2(cur - start);
      return ok({ pts, start, end: cur, change, pct: Math.abs(start) < 0.005 ? null : r2(change / Math.abs(start) * 100) });
    }
  };
}
