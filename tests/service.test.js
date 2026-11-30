import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createService, nextDate } from '../lib/service.js';
import { createApi } from '../lib/api.js';
import { fakeDataRepo } from './fake-data-repo.js';

const NOW = Date.UTC(2026, 10, 30, 5, 0, 0);   // 30 Nov 2026, 12:00 WIB
const ds = n => new Date(NOW + 7 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
const A = randomUUID(), B = randomUUID();
const good = r => assert.equal(r.ok, true, r.msg), bad = (r, m) => assert.equal(r.ok, false, 'harus gagal: ' + m);
async function setup() {
  const repo = fakeDataRepo(() => ds(0)), s = createService(repo, () => NOW);
  good(await s.addWallet(A, 'Tunai', 'Tunai', 0, '💵', '#16a34a')); good(await s.addWallet(A, 'Bank', 'Bank', 0)); good(await s.addWallet(B, 'Milik B', 'Bank', 500));
  const ws = (await s.getData(A)).wallets; return { repo, s, w1: ws[0].id, w2: ws[1].id, wB: (await s.getData(B)).wallets[0].id };
}
const bal = async (s, uid) => (await s.getData(uid)).sum.balance;

test('dompet: dompet pertama otomatis utama, validasi dan nama ganda ditolak', async () => {
  const { s } = await setup(), d = await s.getData(A);
  assert.equal(d.wallets[0].primary, true); assert.equal(d.wallets[1].primary, false);
  bad(await s.addWallet(A, 'bank', 'Bank', 0), 'nama ganda'); bad(await s.addWallet(A, '', 'Bank', 0), 'nama kosong'); bad(await s.addWallet(A, 'X', 'Salah', 0), 'jenis salah'); bad(await s.addWallet(A, 'X', 'Bank', 1e15), 'saldo awal absurd');
});
test('transaksi: pemasukan/pengeluaran/transfer menghitung saldo benar, transfer tidak masuk laporan', async () => {
  const { s, w1, w2 } = await setup(), t = ds(0);
  good(await s.addTx(A, { type: 'income', amount: 500000, wallet: w1, cat: 'Gaji', date: t })); good(await s.addTx(A, { type: 'expense', amount: 100000, wallet: w1, cat: 'hiburan', date: t }));
  good(await s.addTx(A, { type: 'transfer', amount: 200000, wallet: w1, to: w2, date: t }));
  const d = await s.getData(A); assert.deepEqual(d.wallets.map(w => w.balance), [200000, 200000]); assert.equal(d.sum.balance, 400000);
  assert.equal(d.sum.inc, 500000); assert.equal(d.sum.exp, 100000); assert.equal(d.cat['Hiburan'], 100000); assert.equal(typeof d.tx[0].amount, 'number');
  assert.ok(d.categories.some(c => c.name === 'Gaji'));
});
test('edit transaksi: saldo disesuaikan (nominal, pindah dompet, edit transfer)', async () => {
  const { s, w1, w2 } = await setup(), t = ds(0);
  good(await s.addTx(A, { type: 'income', amount: 100000, wallet: w1, date: t })); good(await s.addTx(A, { type: 'expense', amount: 20000, wallet: w1, cat: 'Tagihan', date: t }));
  let d = await s.getData(A); const ex = d.tx.find(x => x.type === 'expense');
  good(await s.updTx(A, ex.id, { type: 'expense', amount: 30000, wallet: w1, cat: 'Tagihan', date: t })); assert.equal((await s.getData(A)).wallets[0].balance, 70000);
  good(await s.updTx(A, ex.id, { type: 'expense', amount: 30000, wallet: w2, cat: 'Tagihan', date: t })); d = await s.getData(A); assert.deepEqual(d.wallets.map(w => w.balance), [100000, -30000]);
  good(await s.addTx(A, { type: 'transfer', amount: 10000, wallet: w1, to: w2, date: t })); const tr = (await s.getData(A)).tx.find(x => x.type === 'transfer');
  good(await s.updTx(A, tr.id, { type: 'transfer', amount: 40000, wallet: w1, to: w2, date: t })); d = await s.getData(A); assert.deepEqual(d.wallets.map(w => w.balance), [60000, 10000]); assert.equal(d.sum.balance, 70000);
});
test('duplikat dan hapus (soft delete): saldo kembali, riwayat tetap ada', async () => {
  const { s, repo, w1 } = await setup(), t = ds(0);
  good(await s.addTx(A, { type: 'income', amount: 50000, wallet: w1, date: t })); const o = (await s.getData(A)).tx[0];
  good(await s.dupTx(A, o.id)); assert.equal(await bal(s, A), 100000);
  good(await s.delTx(A, o.id)); assert.equal(await bal(s, A), 50000); assert.ok(!(await s.getData(A)).tx.some(x => x.id === o.id));
  assert.ok(repo.T.some(x => x.id === o.id && x.deleted), 'baris tetap tersimpan'); bad(await s.delTx(A, o.id), 'hapus dua kali'); bad(await s.updTx(A, o.id, { type: 'income', amount: 1, wallet: w1 }), 'ubah yang sudah dihapus');
});
test('validasi server: nominal, tanggal, kategori, id, dompet asing', async () => {
  const { s, w1, w2, wB } = await setup();
  for (const x of [{ type: 'income', amount: -5 }, { type: 'income', amount: 0 }, { type: 'income', amount: 'abc' }, { type: 'income', amount: 5, date: '2026-02-31' }, { type: 'income', amount: 5, date: 'besok' },
    { type: 'expense', amount: 5, cat: 'Tidak Ada' }, { type: 'income', amount: 5, cat: 'Hiburan' }, { type: 'transfer', amount: 5, to: w1 }, { type: 'bayar', amount: 5 }, { type: 'income', amount: 5, wallet: wB }])
    bad(await s.addTx(A, { wallet: w1, ...x }), JSON.stringify(x));
  bad(await s.addTx(A, null), 'argumen bukan objek'); bad(await s.updTx(A, 'bukan-uuid', {}), 'id buruk'); bad(await s.addTx(A, { type: 'transfer', amount: 5, wallet: w1, to: wB }), 'transfer ke dompet orang lain'); assert.equal(w2.length, 36);
});
test('isolasi antar-pengguna: B tidak bisa melihat atau mengubah data A', async () => {
  const { s, w1, w2, wB } = await setup(), t = ds(0);
  good(await s.addTx(A, { type: 'income', amount: 1000, wallet: w1, date: t })); const o = (await s.getData(A)).tx[0];
  bad(await s.updTx(B, o.id, { type: 'income', amount: 1, wallet: wB, date: t }), 'ubah'); bad(await s.delTx(B, o.id), 'hapus'); bad(await s.dupTx(B, o.id), 'duplikat'); bad(await s.getWallet(B, w1), 'detail');
  bad(await s.updWallet(B, w1, { name: 'x', type: 'Bank' }), 'ubah dompet'); bad(await s.deleteWallet(B, w2, ''), 'hapus dompet'); bad(await s.setPrimary(B, w2), 'set utama'); bad(await s.archiveWallet(B, w2), 'arsip');
  const d = await s.getData(B); assert.equal(d.tx.length, 0); assert.equal(d.sum.balance, 500); assert.equal(await bal(s, A), 1000);
});
test('siklus dompet: arsip, pulihkan, hapus, pindah transaksi dan saldo', async () => {
  const { s, repo, w1, w2 } = await setup(), t = ds(0);
  bad(await s.archiveWallet(A, w1), 'dompet utama'); bad(await s.deleteWallet(A, w1, ''), 'hapus utama');
  good(await s.addTx(A, { type: 'income', amount: 1000, wallet: w2, date: t })); bad(await s.archiveWallet(A, w2), 'saldo tidak nol');
  bad(await s.deleteWallet(A, w2, ''), 'ada riwayat tanpa tujuan'); bad(await s.deleteWallet(A, w2, w2), 'tujuan = dirinya');
  good(await s.addTx(A, { type: 'transfer', amount: 1000, wallet: w2, to: w1, date: t })); good(await s.archiveWallet(A, w2)); assert.equal((await s.getData(A)).warch.length, 1);
  bad(await s.addTx(A, { type: 'income', amount: 5, wallet: w2 }), 'tulis ke dompet arsip'); good(await s.addWallet(A, 'Bank', 'Bank', 0));   // nama sama dengan dompet arsip boleh
  bad(await s.restoreWallet(A, w2), 'nama bentrok dengan dompet aktif'); const ws = (await s.getData(A)).wallets, w3 = ws.find(w => w.name === 'Bank' && w.id !== w2).id;
  bad(await s.deleteWallet(A, w2, w1), 'ada transfer antara dompet ini dan tujuan'); good(await s.addTx(A, { type: 'income', amount: 700, wallet: w3, date: t }));
  const total = await bal(s, A); good(await s.deleteWallet(A, w3, w1)); assert.equal(await bal(s, A), total, 'total uang tetap'); assert.ok(repo.T.every(x => ![x.wallet, x.to].includes(w3)), 'relasi dipindah');
  bad(await s.deleteWallet(A, w2, w1), 'transfer antar keduanya tetap memblokir hapus; dompet cukup diarsipkan'); assert.equal((await s.getData(A)).warch.length, 1);
});
test('detail dompet: total dan filter tanggal/kategori', async () => {
  const { s, w1, w2 } = await setup();
  good(await s.addTx(A, { type: 'income', amount: 300, wallet: w1, cat: 'Gaji', date: ds(-5) })); good(await s.addTx(A, { type: 'expense', amount: 100, wallet: w1, cat: 'Hiburan', date: ds(-1) })); good(await s.addTx(A, { type: 'transfer', amount: 50, wallet: w1, to: w2, date: ds(-1) }));
  let r = await s.getWallet(A, w1); good(r); assert.deepEqual([r.inc, r.exp, r.tout, r.tin, r.n], [300, 100, 50, 0, 3]); assert.equal(r.w.balance, 150);
  r = await s.getWallet(A, w2); assert.deepEqual([r.tin, r.n], [50, 1]); r = await s.getWallet(A, w1, { from: ds(-2) }); assert.equal(r.n, 2); r = await s.getWallet(A, w1, { cat: 'gaji' }); assert.equal(r.n, 1);
  r = await s.getWallet(A, w1, { from: 'rusak' }); assert.equal(r.n, 3, 'filter tanggal tidak valid diabaikan');
});
test('tren saldo: sesuai saldo kartu, transfer & transaksi terhapus diabaikan, nol tidak dibagi', async () => {
  const { s, w1, w2 } = await setup(); let r = await s.getTrend(A, 7); assert.equal(r.pts.length, 7); assert.equal(r.pct, null);
  good(await s.addTx(A, { type: 'income', amount: 100000, wallet: w1, date: ds(-10) })); good(await s.addTx(A, { type: 'expense', amount: 20000, wallet: w1, date: ds(-5) })); good(await s.addTx(A, { type: 'income', amount: 50000, wallet: w1, date: ds(-2) }));
  good(await s.addTx(A, { type: 'transfer', amount: 30000, wallet: w1, to: w2, date: ds(-1) })); good(await s.addTx(A, { type: 'expense', amount: 5000, wallet: w1, date: ds(-3) }));
  good(await s.delTx(A, (await s.getData(A)).tx.find(x => x.amount === 5000).id)); good(await s.addTx(A, { type: 'income', amount: 7000, wallet: w1, date: ds(3) }));
  r = await s.getTrend(A, 7); const cur = await bal(s, A), by = Object.fromEntries(r.pts.map(p => [p.d, p]));
  assert.equal(cur, 137000); assert.equal(r.end, cur); assert.equal(r.pts[6].b, cur, 'titik akhir = saldo kartu'); assert.equal(r.start, 100000); assert.equal(r.change, 37000); assert.equal(r.pct, 37);
  assert.equal(by[ds(-5)].ch, -20000); assert.equal(by[ds(-1)].ch, 0); assert.equal(by[ds(0)].ch, 7000, 'transaksi masa depan dihitung hari ini'); assert.equal(by[ds(-4)].b, 80000); assert.equal(by[ds(-3)].b, 80000);
  for (let i = 1; i < 7; i++) assert.equal(Math.round((r.pts[i].b - r.pts[i - 1].b) * 100) / 100, r.pts[i].ch);
  r = await s.getTrend(A, 30); assert.equal(r.pts.length, 30); assert.equal(r.pct, null); assert.equal((await s.getTrend(A, 999)).pts.length, 7); assert.equal((await s.getTrend(B)).end, 500);
});
test('rpc: wajib login, lolos CSRF, fungsi tidak dikenal ditolak, user_id dari sesi', async () => {
  const seen = [], svc = { async ping(uid, ...a) { seen.push([uid, a]); return { ok: true }; } }, uid = randomUUID();
  const repo = { sessionUser: async h => (h ? { id: uid, name: 'A', email: 'a@x', role: 'user' } : null) };
  const api = createApi(repo, {}, svc), H = 'https://app.test';
  const call = (path, o = {}) => api(new Request(H + path, { method: 'POST', headers: { 'content-type': 'application/json', origin: H, 'x-mt': '1', ...(o.cookie ? { cookie: 'mt_session=tok' } : {}) }, body: JSON.stringify(o.body || {}) }));
  assert.equal((await call('/api/rpc/ping')).status, 401);
  const r = await call('/api/rpc/ping', { cookie: 1, body: { args: [1, 2], uid: 'penyerang' } }); assert.equal(r.status, 200); assert.deepEqual(seen[0], [uid, [1, 2]]);
  assert.equal((await call('/api/rpc/constructor', { cookie: 1 })).status, 404); assert.equal((await call('/api/rpc/__proto__', { cookie: 1 })).status, 404);
  assert.equal((await api(new Request(H + '/api/rpc/ping', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }))).status, 403);
});

async function two() { const o = await setup(); good(await o.s.addTx(A, { type: 'income', amount: 3000000, wallet: o.w1, cat: 'Gaji', date: ds(0) })); return o; }
test('anggaran: atur (upsert), terpakai dihitung dari pengeluaran bulan ini, hapus, validasi', async () => {
  const { s, w1 } = await two();
  good(await s.setBudget(A, 'Hiburan', 500000)); good(await s.setBudget(A, 'hiburan', 700000)); good(await s.addTx(A, { type: 'expense', amount: 150000, wallet: w1, cat: 'Hiburan', date: ds(0) }));
  good(await s.addTx(A, { type: 'expense', amount: 99000, wallet: w1, cat: 'Hiburan', date: '2026-10-05' }));   // bulan lain tidak dihitung
  let d = await s.getData(A); assert.equal(d.budgets.length, 1); assert.deepEqual([d.budgets[0].cat, d.budgets[0].limit, d.budgets[0].used], ['Hiburan', 700000, 150000]);
  bad(await s.setBudget(A, 'Gaji', 5), 'kategori pemasukan'); bad(await s.setBudget(A, 'Hiburan', 0), 'nol'); bad(await s.setBudget(A, 'Tidak Ada', 5), 'tak dikenal');
  bad(await s.setBudget(A, 'Hiburan', 'abc'), 'bukan angka'); assert.equal((await s.getData(B)).budgets.length, 0, 'B tidak melihat anggaran A');
  await s.delBudget(B, d.budgets[0].id); assert.equal((await s.getData(A)).budgets.length, 1, 'B tidak bisa menghapus anggaran A'); good(await s.delBudget(A, d.budgets[0].id)); assert.equal((await s.getData(A)).budgets.length, 0);
});
test('target tabungan: tambah/tarik dana menjaga saldo, riwayat, validasi, edit, hapus mengembalikan dana', async () => {
  const { s, w1 } = await two(); bad(await s.addGoal(A, '', 100), 'nama kosong'); bad(await s.addGoal(A, 'X', 0), 'target nol'); bad(await s.addGoal(A, 'X', 100, '31-12-2026'), 'tanggal buruk');
  good(await s.addGoal(A, 'Laptop', 2000000, '2027-03-01', 'Untuk kuliah')); const g = (await s.getData(A)).goals[0]; assert.deepEqual([g.saved, g.desc, g.start], [0, 'Untuk kuliah', ds(0)]);
  good(await s.fundGoal(A, g.id, 500000, w1)); good(await s.withdrawGoal(A, g.id, 100000, w1)); let d = await s.getData(A); assert.equal(d.goals[0].saved, 400000); assert.equal(d.wallets[0].balance + d.goals[0].saved, 3000000);
  bad(await s.withdrawGoal(A, g.id, 999999, w1), 'melebihi terkumpul'); bad(await s.fundGoal(A, g.id, 9e9, w1), 'melebihi saldo'); bad(await s.fundGoal(A, g.id, -5, w1), 'negatif');
  bad(await s.fundGoal(B, g.id, 10, (await s.getData(B)).wallets[0].id), 'B isi target A'); bad(await s.getGoal(B, g.id), 'B lihat'); bad(await s.updGoal(B, g.id, { name: 'x', target: 5 }), 'B ubah'); bad(await s.delGoal(B, g.id, w1), 'B hapus');
  good(await s.updGoal(A, g.id, { name: 'Laptop Baru', target: 1000000, due: '', desc: '' })); assert.equal((await s.getData(A)).goals[0].saved, 400000, 'edit tidak mengubah dana');
  const gt = await s.getGoal(A, g.id); assert.deepEqual([gt.log.filter(x => x.type === 'add').length, gt.log.filter(x => x.type === 'withdraw').length], [1, 1]);
  bad(await s.delGoal(A, g.id, ''), 'hapus tanpa dompet tujuan'); good(await s.delGoal(A, g.id, w1)); d = await s.getData(A); assert.equal(d.goals.length, 0); assert.equal(d.wallets[0].balance, 3000000, 'uang kembali utuh');
});
test('tren saldo memperhitungkan setoran target tabungan dan tetap sama dengan saldo kartu', async () => {
  const { s, w1 } = await two(); good(await s.addGoal(A, 'L', 500000)); good(await s.fundGoal(A, (await s.getData(A)).goals[0].id, 10000, w1));
  const r = await s.getTrend(A, 7); assert.equal(r.end, 2990000); assert.equal(r.pts[6].b, 2990000); assert.equal(r.pts[6].ch, 3000000 - 10000); assert.equal(r.start, 0);
});
test('transaksi rutin: validasi, dijalankan sekali (tanpa duplikat), jadwal bulanan dipangkas, nonaktif & dompet arsip dilewati', async () => {
  const { s, repo, w1, w2 } = await setup(), base = { type: 'expense', amount: 100000, wallet: w1, cat: 'Tagihan', freq: 'harian', next: ds(-2), note: 'Internet' };
  for (const x of [{ amount: 0 }, { type: 'transfer' }, { freq: 'tahunan' }, { next: '2026-02-30' }, { wallet: 'bukan' }, { cat: 'Gaji' }]) bad(await s.addRec(A, { ...base, ...x }), JSON.stringify(x));
  good(await s.addRec(A, base)); const id = (await s.getData(A)).rec[0].id;
  let r = await s.runRecurring(A); assert.equal(r.created, 3); let d = await s.getData(A); assert.equal(d.rec[0].next, ds(1)); assert.equal(d.wallets[0].balance, -300000); assert.equal(d.tx.length, 3);
  r = await s.runRecurring(A); assert.equal(r.created, 0, 'dijalankan lagi tidak menambah transaksi'); assert.equal((await s.getData(A)).tx.length, 3);
  assert.equal(nextDate('2026-01-31', 'bulanan'), '2026-02-28'); assert.equal(nextDate('2028-01-31', 'bulanan'), '2028-02-29'); assert.equal(nextDate('2026-12-15', 'bulanan'), '2027-01-15'); assert.equal(nextDate('2026-12-28', 'mingguan'), '2027-01-04');
  good(await s.toggleRec(A, id)); await repo.recSetNext(A, id, ds(-1)); assert.equal((await s.runRecurring(A)).created, 0, 'nonaktif tidak dijalankan'); good(await s.toggleRec(A, id));
  good(await s.updRec(A, id, { ...base, wallet: w2, next: ds(0), freq: 'bulanan' })); assert.equal((await s.runRecurring(A)).created, 1); assert.equal((await s.getData(A)).wallets[1].balance, -100000);
  bad(await s.delRec(B, id), 'B hapus jadwal A'); bad(await s.updRec(B, id, base), 'B ubah'); bad(await s.toggleRec(B, id), 'B ubah status'); await s.runRecurring(B);
  await s.addWallet(A, 'Cadangan', 'Bank', 0); good(await s.addRec(A, { ...base, wallet: (await s.getData(A)).wallets[2].id, next: ds(0), freq: 'mingguan' }));
  good(await s.updWallet(A, w1, { name: 'Tunai', type: 'Tunai' })); const c = (await s.getData(A)).wallets[2].id; assert.equal((await s.runRecurring(A)).created, 1);
  good(await s.delRec(A, id)); assert.equal((await s.getData(A)).rec.length, 1);
});
test('pekerjaan terjadwal menjalankan semua pengguna yang jatuh tempo; fungsi internal tak bisa dipanggil lewat rpc', async () => {
  const { s, w1, wB } = await setup(); good(await s.addRec(A, { type: 'expense', amount: 5000, wallet: w1, freq: 'harian', next: ds(-1) })); good(await s.addRec(B, { type: 'income', amount: 7000, wallet: wB, freq: 'harian', next: ds(0) }));
  await s._runAll(); assert.equal((await s.getData(A)).tx.length, 2); assert.equal((await s.getData(B)).tx.length, 1); assert.equal((await s.getData(B)).wallets[0].balance, 7500); await s._runAll(); assert.equal((await s.getData(A)).tx.length, 2);
  const uid = randomUUID(), api = createApi({ sessionUser: async () => ({ id: uid }) }, {}, s), H = 'https://app.test';
  const res = await api(new Request(H + '/api/rpc/_runAll', { method: 'POST', headers: { 'content-type': 'application/json', origin: H, 'x-mt': '1', cookie: 'mt_session=t' }, body: '{}' })); assert.equal(res.status, 404);
});
