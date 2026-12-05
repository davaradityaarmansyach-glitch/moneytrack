/** Logika bisnis keuangan. Nama dan argumen fungsi sama dengan versi Apps Script (tanpa token), jadi UI lama mudah dipasang.
 *  Semua perubahan data berjalan dalam satu transaksi database, dikunci per pengguna, dan memeriksa kepemilikan lewat user_id. */
const r2 = n => Math.round(n * 100) / 100;
const WT = ['Tunai', 'Bank', 'E-Wallet', 'Tabungan'], UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d;
const fail = msg => ({ ok: false, msg }), ok = (o = {}) => ({ ok: true, ...o }), obj = x => (x && typeof x === 'object' ? x : {});
const NFT = fail('Transaksi tidak ditemukan.'), NFW = fail('Dompet tidak ditemukan.');
const NFG = fail('Target tidak ditemukan.'), NFR = fail('Jadwal tidak ditemukan.'), FREQ = ['harian', 'mingguan', 'bulanan'];
const LEGACY_CAT = { expense: { 'Kebutuhan Harian': 'Kebutuhan Sehari-hari', 'Donasi': 'Sedekah / Donasi', 'Lainnya': 'Kebutuhan Lainnya' }, income: { 'Lainnya': 'Pendapatan Lainnya' } };
const truthy = v => v === true || v === 1 || String(v).toLowerCase() === 'true' || v === '1';
const USER_RE = /^[a-z0-9_.]{3,20}$/, PHONE_RE = /^\+?[0-9]{8,15}$/;
function avatarProblem(v) {   // hanya JPG/PNG/WebP; isi berkas harus cocok dengan jenisnya (SVG ditolak karena bisa memuat skrip)
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(v);
  if (!m || v.length > 150000) return 'Foto harus JPG, PNG, atau WebP dengan ukuran maksimal sekitar 100 KB.';
  const b = Buffer.from(m[2], 'base64'), sig = b.subarray(0, 12);
  const good = m[1] === 'jpeg' ? sig[0] === 0xff && sig[1] === 0xd8 && sig[2] === 0xff : m[1] === 'png' ? sig.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) : sig.subarray(0, 4).toString('ascii') === 'RIFF' && sig.subarray(8, 12).toString('ascii') === 'WEBP';
  return good ? '' : 'Isi berkas tidak sesuai format gambar.';
}
const ARCH = 'Pulihkan dompet yang diarsipkan terlebih dahulu.';

const fmt = (y, m, d) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
export function nextDate(d, f) {   // bulanan: hari yang sama bulan depan, dipangkas bila bulan depan lebih pendek (31 Jan -> 28/29 Feb)
  const [y, m, dd] = d.split('-').map(Number);
  if (f === 'harian') return fmt(y, m - 1, dd + 1); if (f === 'mingguan') return fmt(y, m - 1, dd + 7);
  return fmt(y, m, Math.min(dd, new Date(Date.UTC(y, m + 1, 0)).getUTCDate()));
}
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

  const gf = (name, target, due, desc) => {
    name = String(name || '').trim().slice(0, 60); const g = r2(Number(target));
    if (!name) return { e: 'Nama target wajib diisi.' }; if (!(g > 0) || g > 1e12) return { e: 'Nominal target harus lebih dari 0.' }; if (due && !validDate(due)) return { e: 'Tanggal tidak valid.' };
    return { name, target: g, due: due || null, desc: String(desc || '').slice(0, 300) };
  };
  /** sg=1: tambah dana (saldo dompet berkurang). sg=-1: tarik dana (saldo dompet bertambah). */
  const mvGoal = (uid, id, amt, wid, sg) => {
    const a = r2(Number(amt)); if (!(a > 0) || a > 1e12) return fail('Nominal harus lebih dari 0.'); if (!UUID.test(id)) return NFG;
    return mut(uid, async r => {
      const g = (await r.goals(uid, id))[0], w = (await r.wallets(uid)).find(v => v.id === wid && !v.archived); if (!g || !w) return fail('Target atau dompet tidak ditemukan.');
      if (sg > 0 && w.balance < a) return fail('Saldo dompet tidak cukup.'); if (sg < 0 && g.saved < a) return fail('Dana terkumpul tidak cukup untuk ditarik.');
      await r.adjust(uid, w.id, -sg * a); await r.adjustGoal(uid, id, sg * a); await r.goalLogInsert(uid, id, sg > 0 ? 'add' : 'withdraw', a, w.id);
      await r.audit(uid, sg > 0 ? 'tambah dana' : 'tarik dana', 'target', id, a); return ok();
    });
  };
  async function saveRec(r, uid, id, x) {
    const a = r2(Number(x.amount)), ws = await r.wallets(uid), cats = await r.categories(uid);
    if (!(a > 0) || a > 1e12) return fail('Nominal harus lebih dari 0.'); if (!['income', 'expense'].includes(x.type)) return fail('Jenis tidak valid.');
    if (!FREQ.includes(x.freq)) return fail('Frekuensi tidak valid.'); if (!validDate(x.next)) return fail('Tanggal mulai tidak valid.');
    if (!ws.some(w => w.id === x.wallet && !w.archived)) return fail('Dompet tidak valid.');
    const c = x.cat ? cats.find(v => v.kind === x.type && same(v.name, x.cat)) : null; if (x.cat && !c) return fail('Kategori tidak dikenal.');
    if (id && !(await r.recList(uid, id))[0]) return NFR;
    const row = { type: x.type, amount: a, category_id: c ? c.id : null, wallet: x.wallet, note: String(x.note || '').slice(0, 100), freq: x.freq, next: x.next };
    if (id) await r.recUpdate(uid, id, row); else await r.recInsert(uid, row);
    await r.audit(uid, id ? 'ubah' : 'tambah', 'rutin', id || '', row.note); return ok();
  }

  const self = {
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
    // ---------- Anggaran ----------
    setBudget: (uid, cat, limit) => {
      const l = r2(Number(limit)); if (!(l > 0) || l > 1e12) return fail('Batas harus lebih dari 0.');
      return mut(uid, async r => {
        const c = (await r.categories(uid)).find(v => v.kind === 'expense' && same(v.name, cat || '')); if (!c) return fail('Kategori tidak dikenal.');
        await r.upsertBudget(uid, c.id, l); await r.audit(uid, 'atur', 'anggaran', c.id, c.name + ' ' + l); return ok();
      });
    },
    delBudget: (uid, id) => !UUID.test(id) ? fail('Anggaran tidak ditemukan.') : mut(uid, async r => { await r.deleteBudget(uid, id); await r.audit(uid, 'hapus', 'anggaran', id, ''); return ok(); }),
    // ---------- Target tabungan ----------
    addGoal: (uid, name, target, due, desc) => { const f = gf(name, target, due, desc); return f.e ? fail(f.e) : mut(uid, async r => { await r.insertGoal(uid, f); await r.audit(uid, 'tambah', 'target', '', f.name); return ok(); }); },
    updGoal: (uid, id, x) => {
      x = obj(x); const f = gf(x.name, x.target, x.due, x.desc); if (f.e) return fail(f.e); if (!UUID.test(id)) return NFG;
      return mut(uid, async r => { if (!(await r.goals(uid, id))[0]) return NFG; await r.updateGoal(uid, id, f); await r.audit(uid, 'ubah', 'target', id, f.name); return ok(); });   // dana terkumpul tidak diubah dari sini
    },
    fundGoal: (uid, id, amt, wid) => mvGoal(uid, id, amt, wid, 1),
    withdrawGoal: (uid, id, amt, wid) => mvGoal(uid, id, amt, wid, -1),
    delGoal: (uid, id, wid) => !UUID.test(id) ? NFG : mut(uid, async r => {   // dana terkumpul dikembalikan ke dompet; riwayat setoran tetap tersimpan
      const g = (await r.goals(uid, id))[0]; if (!g) return NFG;
      if (g.saved > 0) {
        const w = (await r.wallets(uid)).find(v => v.id === wid && !v.archived); if (!w) return fail('Pilih dompet untuk menerima dana yang terkumpul.');
        await r.adjust(uid, w.id, g.saved); await r.goalLogInsert(uid, id, 'withdraw', g.saved, w.id);
      }
      await r.softDeleteGoal(uid, id); await r.audit(uid, 'hapus', 'target', id, g.name + ' (' + g.saved + ' dikembalikan)'); return ok();
    }),
    async getGoal(uid, id) { if (!UUID.test(id)) return NFG; const g = (await repo.goals(uid, id))[0]; return g ? ok({ g, log: await repo.goalLog(uid, id) }) : NFG; },
    // ---------- Transaksi rutin ----------
    addRec: (uid, x) => mut(uid, r => saveRec(r, uid, null, obj(x))),
    updRec: (uid, id, x) => !UUID.test(id) ? NFR : mut(uid, r => saveRec(r, uid, id, obj(x))),
    delRec: (uid, id) => !UUID.test(id) ? NFR : mut(uid, async r => { if (!(await r.recList(uid, id))[0]) return NFR; await r.recDelete(uid, id); await r.audit(uid, 'hapus', 'rutin', id, ''); return ok(); }),
    toggleRec: (uid, id) => !UUID.test(id) ? NFR : mut(uid, async r => { const x = (await r.recList(uid, id))[0]; if (!x) return NFR; await r.recSetActive(uid, id, !x.active); await r.audit(uid, x.active ? 'nonaktif' : 'aktif', 'rutin', id, ''); return ok({ active: !x.active }); }),
    /** Membuat transaksi untuk jadwal yang jatuh tempo. Satu transaksi database per pengguna: transaksi dan tanggal berikutnya
     *  disimpan bersamaan, jadi tidak pernah tercatat dua kali meski dijalankan berulang. */
    runRecurring: (uid) => mut(uid, async r => {
      const td = today(); let created = 0;
      for (const x of await r.recList(uid)) {
        if (!x.active) continue; let next = x.next, n = 0;
        while (next <= td && n++ < 31) {
          const res = await addIn(r, uid, { type: x.type, amount: x.amount, date: next, cat: x.cat, wallet: x.wallet, note: x.note || 'Transaksi rutin' });
          if (!res.ok) break;   // mis. dompet diarsipkan: jadwal dibiarkan agar tidak ada transaksi yang hilang
          created++; next = nextDate(next, x.freq); await r.recSetNext(uid, x.id, next);
        }
      }
      return ok({ created });
    }),
    _runAll: async () => { for (const uid of await repo.recDueUsers(today())) await self.runRecurring(uid); },
    /** Impor data dari ekspor Apps Script (berkas JSON). MENGGANTI seluruh data akun ini; hanya bisa sekali. Semua dalam satu transaksi database:
     *  bila ada kesalahan, tidak ada yang berubah. Baris tidak valid dilewati dan dilaporkan. Saldo dompet diambil apa adanya dari data lama. */
    importLegacy: (uid, data, replace) => {
      data = obj(data); const arr = k => (Array.isArray(data[k]) ? data[k] : []);
      if (replace !== true) return fail('Konfirmasi penggantian data diperlukan.');
      if (data.version !== 1) return fail('Berkas bukan hasil ekspor MoneyTrack (versi 1).');
      if (arr('transactions').length > 15000 || arr('wallets').length > 100 || arr('goals').length > 200 || arr('goalLog').length > 15000 || arr('budgets').length > 200 || arr('recurring').length > 200) return fail('Data terlalu besar untuk diimpor sekaligus.');
      return mut(uid, async r => {
        if (await r.auditCount(uid, 'impor')) return fail('Data lama sudah pernah diimpor di akun ini.');
        const cats = await r.categories(uid), sk = {}, skip = m => { sk[m] = (sk[m] || 0) + 1; }, rep = { wallets: 0, transactions: 0, budgets: 0, goals: 0, goalLog: 0, recurring: 0, uncategorized: 0 };
        const cid = (kind, name) => { name = String(name || '').trim(); const c = cats.find(v => v.kind === kind && same(v.name, (LEGACY_CAT[kind] || {})[name] || name)); return c ? c.id : null; };
        await r.resetUserData(uid);
        const wid = {}, names = new Set(); let primary = null, firstActive = null;
        for (const w of arr('wallets')) {
          const base = String(w.name || '').trim().slice(0, 36), bal = Number(w.balance) || 0, arch = truthy(w.archived);
          if (!base) { skip('dompet tanpa nama'); continue; } if (Math.abs(bal) > 1e12) { skip('dompet dengan saldo tidak valid'); continue; }
          let name = base, i = 2; while (!arch && names.has(name.toLowerCase())) name = base + ' (' + i++ + ')'; if (!arch) names.add(name.toLowerCase());
          const id = await r.importWallet(uid, { name, type: WT.includes(w.type) ? w.type : 'Tunai', balance: r2(bal), icon: String(w.icon || '').slice(0, 4), color: /^#[0-9a-fA-F]{6}$/.test(w.color) ? w.color : '#16a34a', archived: arch });
          wid[w.id] = id; rep.wallets++; if (!arch) { firstActive ||= id; if (truthy(w.primary) && !primary) primary = id; }
        }
        if (!firstActive) { firstActive = await r.importWallet(uid, { name: 'Dompet Tunai', type: 'Tunai', balance: 0, icon: '💵', color: '#16a34a', archived: false }); rep.wallets++; }
        await r.updateWallet(uid, primary || firstActive, { primary: true });
        const tx = [];
        for (const t of arr('transactions')) {
          const type = t.type, a = r2(Number(t.amount)), date = String(t.date || '').slice(0, 10), w = wid[t.wallet], to = type === 'transfer' ? wid[t.to] : null;
          if (!['income', 'expense', 'transfer'].includes(type) || !(a > 0) || a > 1e12 || !validDate(date) || !w) { skip('transaksi tidak valid'); continue; }
          if (type === 'transfer' && (!to || to === w)) { skip('transfer tanpa dompet tujuan yang valid'); continue; }
          const c = type === 'transfer' ? null : cid(type, t.cat); if (type !== 'transfer' && t.cat && !c) rep.uncategorized++;
          tx.push({ type, amount: a, date, category_id: c, wallet: w, to, note: String(t.note || '').slice(0, 200), deleted: truthy(t.deleted) });
        }
        await r.importTxBatch(uid, tx); rep.transactions = tx.length;
        for (const b of arr('budgets')) { const c = cid('expense', b.cat), l = r2(Number(b.limit)); if (!c || !(l > 0) || l > 1e12) { skip('anggaran tidak valid'); continue; } await r.upsertBudget(uid, c, l); rep.budgets++; }
        const gid = {};
        for (const g of arr('goals')) {
          const name = String(g.name || '').trim().slice(0, 60), target = r2(Number(g.target)), saved = Math.max(0, r2(Number(g.saved) || 0));
          if (!name || !(target > 0) || target > 1e12 || saved > 1e12) { skip('target tabungan tidak valid'); continue; }
          gid[g.id] = await r.importGoal(uid, { name, desc: String(g.desc || '').slice(0, 300), target, saved, start: validDate(String(g.start || '').slice(0, 10)) ? String(g.start).slice(0, 10) : today(), due: validDate(String(g.due || '').slice(0, 10)) ? String(g.due).slice(0, 10) : null }); rep.goals++;
        }
        const logs = [];
        for (const l of arr('goalLog')) {
          const a = r2(Number(l.amount)), ts = !isNaN(Date.parse(l.time)) ? new Date(l.time).toISOString() : validDate(String(l.date || '').slice(0, 10)) ? String(l.date).slice(0, 10) + 'T12:00:00+07:00' : null;
          if (!['add', 'withdraw'].includes(l.type) || !(a > 0) || !gid[l.goal] || !wid[l.wallet] || !ts) { skip('riwayat target tidak valid'); continue; }
          logs.push({ goal: gid[l.goal], type: l.type, amount: a, wallet: wid[l.wallet], ts });
        }
        await r.importGoalLogBatch(uid, logs); rep.goalLog = logs.length;
        for (const x of arr('recurring')) {
          const a = r2(Number(x.amount)), c = x.cat ? cid(x.type, x.cat) : null, next = String(x.next || '').slice(0, 10);
          if (!['income', 'expense'].includes(x.type) || !(a > 0) || !FREQ.includes(x.freq) || !validDate(next) || !wid[x.wallet]) { skip('jadwal rutin tidak valid'); continue; }
          await r.importRec(uid, { type: x.type, amount: a, category_id: c, wallet: wid[x.wallet], note: String(x.note || '').slice(0, 100), freq: x.freq, next, active: x.active === undefined ? true : truthy(x.active) }); rep.recurring++;
        }
        rep.skipped = Object.entries(sk).map(([k, v]) => v + ' ' + k);
        await r.audit(uid, 'impor', 'data lama', '', `${rep.wallets} dompet, ${rep.transactions} transaksi`); return ok({ report: rep });
      });
    },
    // ---------- Profil (selalu milik pengguna yang login; uid dari sesi) ----------
    async getProfile(uid) { const p = await repo.profile(uid); return p ? ok({ profile: p }) : fail('Pengguna tidak ditemukan.'); },
    async updProfile(uid, x) {
      x = obj(x); const name = String(x.name || '').trim(), username = String(x.username || '').trim().toLowerCase(), phone = String(x.phone || '').replace(/[\s-]/g, '');
      if (!name || name.length > 60) return fail('Nama lengkap wajib diisi (maks. 60 karakter).');
      if (username && !USER_RE.test(username)) return fail('Username 3–20 karakter: huruf kecil, angka, titik, atau garis bawah.');
      if (phone && !PHONE_RE.test(phone)) return fail('Nomor telepon tidak valid (8–15 digit).');
      try { await repo.updateProfile(uid, { name, username: username || null, phone: phone || null }); }
      catch (e) { if (e && e.code === '23505') return fail('Username sudah dipakai.'); throw e; }
      await repo.audit(uid, 'ubah', 'profil', uid, name); return ok();
    },
    async setAvatar(uid, v) {
      if (v === '' || v === null) { await repo.setAvatar(uid, null); return ok(); }
      const e = typeof v === 'string' ? avatarProblem(v) : 'Foto tidak valid.'; if (e) return fail(e);
      await repo.setAvatar(uid, v); await repo.audit(uid, 'ubah', 'foto profil', uid, ''); return ok();
    },
    // ---------- Data dashboard ----------
    async getData(uid) {
      const cur = today().slice(0, 7), ws = await repo.wallets(uid), active = ws.filter(w => !w.archived), mon = {};
      let inc = 0, exp = 0; const cat = {};
      for (const a of await repo.aggMonthly(uid, today().slice(0, 4) + '-01-01')) { mon[a.m] = mon[a.m] || { i: 0, e: 0 }; if (a.type === 'income') mon[a.m].i += a.s; else mon[a.m].e += a.s; }
      if (mon[cur]) { inc = mon[cur].i; exp = mon[cur].e; }
      for (const c of await repo.aggCat(uid, cur)) cat[c.cat] = c.s;
      const cats = (await repo.categories(uid)).map(c => ({ name: c.name, kind: c.kind }));
      return ok({ wallets: active, warch: ws.filter(w => w.archived), tx: await repo.txList(uid, { limit: 300 }), budgets: (await repo.budgets(uid)).map(b => ({ ...b, used: cat[b.cat] || 0 })), goals: await repo.goals(uid), rec: await repo.recList(uid), cat, mon, categories: cats,
        sum: { balance: r2(active.reduce((s, w) => s + w.balance, 0)), inc, exp } });
    },
    async getTrend(uid, days) {
      days = Number(days) === 30 ? 30 : 7; const td = today(), ev = {};
      const cur = r2((await repo.wallets(uid)).filter(w => !w.archived).reduce((s, w) => s + w.balance, 0));
      const day = i => new Date(new Date(td + 'T12:00:00Z').getTime() - i * 864e5).toISOString().slice(0, 10);
      for (const c of await repo.dayChanges(uid, day(days - 1))) { const d = c.d > td ? td : c.d; ev[d] = (ev[d] || 0) + c.v; }   // tanggal masa depan sudah ada di saldo sekarang
      for (const c of await repo.goalMoves(uid, day(days - 1))) { const d = c.d > td ? td : c.d; ev[d] = (ev[d] || 0) + c.v; }   // setoran/penarikan target mengubah saldo dompet
      const pts = []; let bal = cur;
      for (let i = 0; i < days; i++) { const d = day(i), c = r2(ev[d] || 0); pts.unshift({ d, b: r2(bal), ch: c }); bal -= c; }
      const start = r2(bal), change = r2(cur - start);
      return ok({ pts, start, end: cur, change, pct: Math.abs(start) < 0.005 ? null : r2(change / Math.abs(start) * 100) });
    }
  };
  return self;
}
