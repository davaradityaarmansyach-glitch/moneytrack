# MoneyTrack di Netlify (Tahap 1: database + login)

## Isi tahap ini
- `db/schema.sql` skema PostgreSQL lengkap (users, sessions, wallets, categories, transactions, budgets, goals, goal_log, recurring, audit)
- `lib/` logika API: `api.js` (router), `security.js` (hash password, token, cookie), `http.js` (CSRF, validasi body), `repo.js` (semua SQL), `db.js` (koneksi)
- `netlify/functions/api.js` pintu masuk `/api/*`
- Endpoint: `POST /api/auth/register`, `/login`, `/logout`, `/password` dan `GET /api/auth/me`

## Memasang
1. **Database.** Buat database PostgreSQL terkelola (mis. Neon atau Supabase) dan salin connection string-nya.
2. **Lokal (sekali).** `npm install`, lalu jalankan skema:
   `DATABASE_URL="postgres://..." npm run migrate`
3. **GitHub.** Unggah folder ini ke repositori.
4. **Netlify.** Add new site > Import from Git. Build command dikosongkan, publish directory `public`.
5. **Environment variables** (Site settings): `DATABASE_URL` (wajib), `ADMIN_EMAIL` (opsional, email yang otomatis menjadi Admin).
6. Deploy, lalu coba:
   ```
   curl -i -X POST https://NAMA-SITUS.netlify.app/api/auth/register \
     -H "Content-Type: application/json" -H "X-MT: 1" \
     -d '{"name":"Ani","email":"ani@contoh.id","password":"rahasia123"}'
   ```
   Respons 201 dengan cookie `mt_session` berarti database dan login berfungsi.

## Menjalankan tes
`npm test` (14 tes keamanan, tidak butuh database).

## Keamanan yang sudah ada
Password di-hash scrypt; token sesi acak 256-bit dan hanya hash-nya yang disimpan; cookie HttpOnly, Secure, SameSite=Lax; sesi baru di setiap login/registrasi/ganti password; pembatasan percobaan login dan registrasi; perlindungan CSRF (header X-MT + cek Origin + JSON saja); semua SQL berparameter; pesan error tidak membocorkan detail server.

## Tahap 2 (bagian 1): dompet, transaksi, tren saldo
Fungsi data dipanggil lewat `POST /api/rpc/<nama>` dengan body `{"args":[...]}` (butuh login). Nama dan argumennya sama dengan versi Apps Script tanpa token:
`getData`, `getTrend`, `addTx`, `updTx`, `dupTx`, `delTx`, `addWallet`, `updWallet`, `setPrimary`, `archiveWallet`, `restoreWallet`, `deleteWallet`, `getWallet`.
`user_id` selalu diambil dari sesi. 
Endpoint diagnosis koneksi: `GET /api/health`.

## Tahap 2 (bagian 2): anggaran, target tabungan, transaksi rutin
Tambahan fungsi rpc: `setBudget`, `delBudget`, `addGoal`, `updGoal`, `fundGoal`, `withdrawGoal`, `delGoal`, `getGoal`, `addRec`, `updRec`, `delRec`, `toggleRec`, `runRecurring`.
- Jalankan ulang `db/schema.sql` di SQL Editor Neon (aman diulang; menambah kolom `deleted_at` pada `goals`).
- `netlify/functions/recurring.js` berjalan otomatis tiap hari pukul 01:00 WIB dan membuat transaksi rutin yang jatuh tempo. Cek di Netlify: Logs > Functions.
