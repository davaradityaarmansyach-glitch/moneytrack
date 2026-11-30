import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createService } from '../lib/service.js';
import { createApi } from '../lib/api.js';
import { fakeDataRepo } from './fake-data-repo.js';

const NOW = Date.UTC(2026, 10, 30, 5, 0, 0);   // 30 Nov 2026, 12:00 WIB
const ds = n => new Date(NOW + 7 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
const A = randomUUID(), B = randomUUID();
const good = r => assert.equal(r.ok, true, r.msg), bad = (r, m) => assert.equal(r.ok, false, 'harus gagal: ' + m);
async function setup() {
  const repo = fakeDataRepo(), s = createService(repo, () => NOW);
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
