const S = { t: null, u: null, d: null, p: 'ov', mode: 'login', f: { q: '', ty: '', w: '' } };
let CE = [], CI = [];   // diisi dari kategori di database (getData.categories)
const $ = i => document.getElementById(i);
const rp = n => 'Rp ' + Math.round(n || 0).toLocaleString('id-ID');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (a, b) => b ? Math.min(100, Math.round(a / b * 100)) : 0;
const bar = (a, b, c) => `<div class="bar"><i style="width:${pct(a, b)}%;background:${c || 'var(--pr)'}"></i></div>`;
const wn = id => (S.d.wallets.concat(S.d.warch).find(w => w.id == id) || {}).name || '-';
const td = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const opt = (a, v) => a.map(x => `<option value="${esc(x.id || x)}" ${(x.id || x) == v ? 'selected' : ''}>${esc(x.name || x)}</option>`).join('');
const logoIcon = (s = 32) => `<svg class="lgi" width="${s}" height="${s}" viewBox="0 0 48 48" role="img" aria-label="MoneyTrack"><defs><linearGradient id="lg1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0e3822"/><stop offset="1" stop-color="#16a34a"/></linearGradient><linearGradient id="lg2" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#6ee7a0"/><stop offset="1" stop-color="#b4f442"/></linearGradient></defs><rect width="48" height="48" rx="14" fill="url(#lg1)"/><path d="M12 35V20l12 11 12-17v21" fill="none" stroke="url(#lg2)" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="36" cy="14" r="3" fill="#b4f442"/></svg>`;
const logo = (s = 32) => `<span class="lg">${logoIcon(s)}<span class="lgt"><b>Money</b><i>Track</i></span></span>`;
let ch = [];

function theme(t) { document.documentElement.dataset.theme = t; try { localStorage.setItem('mt', t); } catch (e) {} }
function toast(m) { $('ts').innerHTML = `<div>${esc(m)}</div>`; setTimeout(() => $('ts').innerHTML = '', 2500); }
/** Permintaan JSON ke API. Sesi memakai cookie HttpOnly (dikelola browser); header X-MT melindungi dari CSRF. */
async function post(path, body) {
  try {
    const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-MT': '1' }, body: JSON.stringify(body || {}) });
    const d = await r.json().catch(() => ({}));
    return { ...d, ok: r.ok && d.ok !== false, status: r.status, msg: d.msg || d.error || (r.ok ? '' : 'Terjadi kesalahan, coba lagi.') };
  } catch (e) { return { ok: false, status: 0, msg: 'Tidak dapat terhubung ke server.' }; }
}
async function call(fn, ...a) { const r = await post('/api/rpc/' + fn, { args: a }); return r.status === 401 ? { ok: false, msg: 'SESI' } : r; }
async function boot() {
  const q = new URLSearchParams(location.search), rt = q.get('reset'), vt = q.get('verify');
  if (rt || vt) history.replaceState(null, '', location.pathname);   // token tidak tertinggal di bilah alamat/riwayat
  if (rt) return resetView(rt);
  if (vt) return verifyView(vt);
  try { const r = await fetch('/api/auth/me'); if (r.ok) { S.u = (await r.json()).user; return load(); } } catch (e) { /* tampilkan login */ }
  auth();
}

// ---------- Auth ----------
function auth() {
  const r = S.mode == 'reg';
  document.querySelector('#app').innerHTML = `<div class="auth card"><div class="lgx">${logoIcon(68)}</div><h2 style="text-align:center;margin:0">${r ? 'Buat Akun' : 'Welcome Back'}</h2>
  <p class="mu" style="text-align:center">${r ? 'Mulai kelola keuanganmu dengan MoneyTrack.' : 'Masuk untuk melanjutkan ke MoneyTrack.'}</p>
  ${r ? '<input id="nm" placeholder="Nama lengkap" autocomplete="name">' : ''}<input id="em" type="email" placeholder="Email" autocomplete="email"><input id="pw" type="password" placeholder="Password (min. 8 karakter)" autocomplete="${r ? 'new-password' : 'current-password'}" onkeydown="if(event.key==='Enter')go()">
  ${r ? '' : '<a class="lnk" style="text-align:right;margin:6px 0 0" onclick="forgotView()">Forgot Password?</a>'}<button class="btn" style="width:100%;margin-top:10px" onclick="go()">${r ? 'Daftar' : 'Masuk'}</button>
  <a class="lnk" onclick="S.mode='${r ? 'login' : 'reg'}';auth()">${r ? 'Sudah punya akun? Masuk' : 'Belum punya akun? Daftar'}</a><div id="er" class="er"></div></div><div id="ts"></div>`;
}
async function go() {
  const reg = S.mode == 'reg', b = { email: $('em').value, password: $('pw').value };
  if (reg) b.name = $('nm').value;
  const r = await post(reg ? '/api/auth/register' : '/api/auth/login', b);
  if (!r.ok) return $('er').textContent = r.msg;
  S.u = r.user; load();
}
function out() { post('/api/auth/logout'); S.d = null; S.last = null; S.tr = null; S.mode = 'login'; auth(); }

// ---------- Navigasi & render (URL tidak pernah berubah) ----------
async function load() {
  const r = await call('getData');
  if (r.msg == 'SESI') { S.t = null; return auth(); }
  if (!r.ok) {
    if (!S.d) { document.querySelector('#app').innerHTML = `<div class="auth card"><p class="er">${esc(r.msg)}</p><a class="lnk" onclick="load()">Coba lagi</a></div>`; return; }
    return toast(r.msg);
  }
  S.d = r; S.tr = null; CE = r.categories.filter(c => c.kind == 'expense').map(c => c.name); CI = r.categories.filter(c => c.kind == 'income').map(c => c.name); if (S.p == 'wd') return loadW(); if (S.p == 'gd') return loadG(); render();
}
function nav(p) { S.p = p; render(); }
function render() {
  const N = { ov: 'Overview', tx: 'Transactions', wl: 'Wallets', bg: 'Budgets', gl: 'Saving Goals', an: 'Analytics', rt: 'Reports', rc: 'Recurring', st: 'Settings' };
  document.querySelector('#app').innerHTML = `<header class="top">${logo(34)}
  <nav class="nav"><i class="ind"></i>${Object.keys(N).map(k => `<a class="${k == (S.p == 'wd' ? 'wl' : S.p == 'gd' ? 'gl' : S.p) ? 'on' : ''}" onclick="nav('${k}')">${N[k]}</a>`).join('')}</nav>
  <div class="act"><button class="btn g" title="Tema" onclick="theme(document.documentElement.dataset.theme=='dark'?'light':'dark')">&#9680;</button>
  <button class="btn" onclick="txForm()">+ Catat Transaksi</button><button class="btn g" onclick="out()">Keluar</button></div></header>
  <main class="${S.last === S.p ? 'st' : ''}">${{ ov, tx, wl, bg, gl, an, rt, rc, st, wd, gd }[S.p]()}</main><div id="md"></div><div id="ts"></div>`;
  if (S.p == 'ov' || S.p == 'an') charts();
  if (S.p == 'ov') trend();
  if (S.p == 'st') loadPf();
  fx();
}

// ---------- Efek visual: indikator nav, penghitung angka, stagger kartu ----------
function fx() {
  const rm = matchMedia('(prefers-reduced-motion:reduce)').matches, first = S.last !== S.p; S.last = S.p;
  const n = document.querySelector('.nav'), i = n && n.querySelector('.ind'), a = n && n.querySelector('a.on');
  if (i && a) {
    n.scrollLeft = a.offsetLeft - n.clientWidth / 2 + a.offsetWidth / 2;
    if (S.ind && !rm) { i.style.cssText = `left:${S.ind.l}px;width:${S.ind.w}px;transition:none`; i.getBoundingClientRect(); }
    i.style.cssText = `left:${a.offsetLeft}px;width:${a.offsetWidth}px`; S.ind = { l: a.offsetLeft, w: a.offsetWidth };
  }
  if (rm || !first) return;
  document.querySelectorAll('main .grid>*').forEach((e, k) => e.style.animationDelay = k * 60 + 'ms');
  document.querySelectorAll('[data-v]').forEach(e => {
    const v = +e.dataset.v, t0 = performance.now();
    (function f(t) { const k = Math.min(1, (t - t0) / 800); e.textContent = rp(v * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(f); })(t0);
  });
}

// ---------- Halaman ----------
function lines(l, del) {
  return l.length ? l.map(x => `<div class="row"><div><b>${esc(x.note || x.cat || 'Transfer antar-dompet')}</b>
  <div class="mu">${esc(x.cat)} ${x.cat ? '· ' : ''}${esc(wn(x.wallet))}${x.type == 'transfer' ? ' → ' + esc(wn(x.to)) : ''} · ${x.date}</div></div>
  <div style="text-align:right"><b class="${x.type == 'income' ? 'inc' : x.type == 'expense' ? 'exp' : 'mu'}">${x.type == 'income' ? '+' : x.type == 'expense' ? '-' : ''}${rp(x.amount)}</b>
  ${del ? menu('tx', x.id) : ''}</div></div>`).join('') : '<p class="mu">Belum ada transaksi.</p>';
}
function bprog(l) {
  return l.map(b => { const p = pct(b.used, b.limit), c = p >= 100 ? 'var(--exp)' : p >= 80 ? 'var(--warn)' : 'var(--inc)';
    return `<div style="margin-bottom:14px"><div class="row" style="border:0;padding:0"><b>${esc(b.cat)}</b><span class="mu">${rp(b.used)} / ${rp(b.limit)}</span></div>${bar(b.used, b.limit, c)}</div>`; }).join('') || '<p class="mu">Belum ada anggaran.</p>';
}
const gpct = g => pct(g.saved, g.target), grem = g => Math.max(0, g.target - g.saved), gdone = g => g.target > 0 && g.saved >= g.target;
function gmain(l) { const u = l.filter(g => !gdone(g)); return (u.length ? u : l).slice().sort((a, b) => (a.due || '9') < (b.due || '9') ? -1 : 1)[0]; }
function gcard() {
  const l = S.d.goals;
  if (!l.length) return `<div class="card lime"><h3>Saving Goals</h3><p>Belum ada target tabungan.</p><button class="btn" onclick="goalForm()">Create Saving Goal</button></div>`;
  const g = gmain(l), o = l.filter(x => x.id != g.id).slice(0, 3), dn = gdone(g);
  return `<div class="card lime"><h3>Saving Goals</h3><div onclick="goalDet('${g.id}')" style="cursor:pointer"><b style="font-size:18px">${esc(g.name)}</b>
  <div style="font-size:clamp(26px,4vw,34px);font-weight:700;letter-spacing:-.02em;margin:6px 0">${rp(g.saved)}<span style="font-size:16px;font-weight:600;opacity:.75"> / ${rp(g.target)}</span></div>
  ${bar(g.saved, g.target, '#0a2e1c')}<div class="row" style="border:0;padding:0"><b>${dn ? '✓ Target Tercapai' : gpct(g) + '% Terkumpul'}</b><span>${dn ? '' : 'Sisa target: ' + rp(grem(g))}</span></div></div>
  ${o.length ? `<div class="mini" style="display:block">${o.map(x => `<div class="row" style="border:0;padding:4px 0;cursor:pointer" onclick="goalDet('${x.id}')"><span>${esc(x.name)}</span><b>${rp(x.saved)} / ${rp(x.target)}</b></div>`).join('')}</div>` : ''}
  <p style="margin:12px 0 0"><button class="btn s" onclick="nav('gl')">View All (${l.length})</button></p></div>`;
}
function gl() {
  const l = S.d.goals;
  return `<h1>Saving Goals</h1><p><button class="btn" onclick="goalForm()">+ Create Saving Goal</button></p><div class="grid">${l.map(g => `<div class="card" style="cursor:pointer" onclick="goalDet('${g.id}')"><h3>${esc(g.name)}</h3>
  <div style="font-size:24px;font-weight:700">${rp(g.saved)}<span class="mu" style="font-size:14px"> / ${rp(g.target)}</span></div>${bar(g.saved, g.target, gdone(g) ? 'var(--inc)' : 'var(--pr)')}
  <div class="row" style="border:0;padding:0"><b>${gdone(g) ? '✓ Target Tercapai' : gpct(g) + '% Terkumpul'}</b><span class="mu">${gdone(g) ? '' : 'Sisa ' + rp(grem(g))}</span></div></div>`).join('') || '<div class="card"><p class="mu">Belum ada target tabungan.</p><button class="btn" onclick="goalForm()">Create Saving Goal</button></div>'}</div>`;
}
function gd() {
  const r = S.gr; if (!r) return '<div class="card"><p class="mu">Memuat detail target…</p></div>';
  const g = r.g, dn = gdone(g), L = (t, c) => r.log.filter(x => x.type == t).map(x => `<div class="row"><div><b class="${c}">${t == 'add' ? '+' : '-'}${rp(x.amount)}</b><div class="mu">${esc(wn(x.wallet))}</div></div><span class="mu">${x.date}</span></div>`).join('') || '<p class="mu">Belum ada riwayat.</p>';
  return `<p><a class="lnk" style="text-align:left" onclick="nav('gl')">← Kembali ke Saving Goals</a></p><h1>${esc(g.name)}</h1>
  <div class="grid"><div class="card lime c2"><h3>Terkumpul</h3><div class="hero">${rp(g.saved)}</div><span>dari ${rp(g.target)} · ${dn ? '✓ Target Tercapai' : gpct(g) + '% Terkumpul'}</span>${bar(g.saved, g.target, '#0a2e1c')}<b>${dn ? '' : 'Sisa target: ' + rp(grem(g))}</b></div>
  <div class="card"><h3>Informasi</h3><p>${esc(g.desc) || '<span class="mu">Tidak ada deskripsi.</span>'}</p><div class="row"><span class="mu">Tanggal mulai</span><b>${g.start || '-'}</b></div><div class="row"><span class="mu">Target tercapai</span><b>${g.due || '-'}</b></div></div></div>
  <div class="flt" style="margin:1.25rem 0"><button class="btn s" onclick="mvForm('${g.id}','add')">Add Money</button><button class="btn s g" onclick="mvForm('${g.id}','withdraw')">Withdraw Money</button><button class="btn s g" onclick="goalForm('${g.id}')">Edit Goal</button><button class="btn s g" onclick="goalDel('${g.id}')">Delete Goal</button></div>
  <div class="grid"><div class="card"><h3>Riwayat penambahan dana</h3>${L('add', 'inc')}</div><div class="card"><h3>Riwayat penarikan dana</h3>${L('withdraw', 'exp')}</div></div>`;
}
function goalDet(id) { S.gid = id; S.gr = null; S.p = 'gd'; render(); loadG(); }
async function loadG() { const r = await call('getGoal', S.gid); if (!r.ok) { S.p = 'gl'; return render(); } S.gr = r; render(); }
const pw_ = () => (S.d.wallets.find(w => w.primary) || S.d.wallets[0] || {}).id;
function mvForm(id, m) {
  const g = S.d.goals.find(x => x.id == id), ad = m == 'add';
  mdl(ad ? 'Add Money' : 'Withdraw Money', `<p class="mu">${esc(g.name)} · terkumpul ${rp(g.saved)}</p><label class="mu">${ad ? 'Ambil dari dompet' : 'Masukkan ke dompet'}</label><select id="w">${opt(S.d.wallets, pw_())}</select><input id="a" type="number" min="1" placeholder="Nominal (Rp)"><button class="btn" onclick="subMv('${id}','${m}')">Simpan</button>`);
}
function subMv(id, m) { if (!(+$('a').value > 0)) return $('er').textContent = 'Nominal harus lebih dari 0.'; act(m == 'add' ? 'fundGoal' : 'withdrawGoal', id, $('a').value, $('w').value); }
function goalForm(id) {
  const g = id && S.d.goals.find(x => x.id == id);
  mdl(g ? 'Edit Goal' : 'Create Saving Goal', `<input id="n" placeholder="Nama target" value="${g ? esc(g.name) : ''}"><input id="g" type="number" min="1" placeholder="Nominal target (Rp)" value="${g ? g.target : ''}"><input id="d" type="date" value="${g ? g.due || '' : ''}"><input id="ds" placeholder="Deskripsi (opsional)" value="${g ? esc(g.desc) : ''}"><button class="btn" onclick="subG(${g ? `'${id}'` : 'null'})">Simpan</button>`);
}
function subG(id) {
  if (!$('n').value.trim()) return $('er').textContent = 'Nama target wajib diisi.';
  if (!(+$('g').value > 0)) return $('er').textContent = 'Nominal target harus lebih dari 0.';
  id ? act('updGoal', id, { name: $('n').value, target: $('g').value, due: $('d').value, desc: $('ds').value }) : act('addGoal', $('n').value, $('g').value, $('d').value, $('ds').value);
}
function goalDel(id) {
  const g = S.d.goals.find(x => x.id == id), s = g.saved > 0;
  mdl('Delete Goal', `<p><b>${esc(g.name)}</b></p>${s ? `<p class="mu">Dana terkumpul ${rp(g.saved)} akan dikembalikan ke dompet yang dipilih.</p><select id="w">${opt(S.d.wallets, pw_())}</select>` : '<p class="mu">Target ini belum memiliki dana.</p>'}<button class="btn g" style="color:var(--exp)" onclick="act('delGoal','${id}',${s ? "$('w').value" : "''"})">Hapus Target</button>`);
}
function ins() {
  const d = S.d, s = d.sum, k = Object.keys(d.cat).sort((a, b) => d.cat[b] - d.cat[a]), o = [], cur = td().slice(0, 7), pm = Object.keys(d.mon).filter(m => m < cur).sort().pop();
  if (k[0]) o.push(`Pengeluaran terbesar bulan ini berasal dari kategori ${k[0]} (${rp(d.cat[k[0]])}, ${pct(d.cat[k[0]], s.exp)}% dari total).`);
  if (pm && d.mon[pm].e > 0 && s.exp > 0) { const c = Math.round((s.exp - d.mon[pm].e) / d.mon[pm].e * 100); o.push(`Pengeluaran bulan ini ${c >= 0 ? 'naik' : 'turun'} ${Math.abs(c)}% dibanding ${pm}.`); }
  d.budgets.filter(b => b.used >= b.limit * .8).forEach(b => o.push(`Anggaran ${b.cat} sudah terpakai ${Math.round(b.used / b.limit * 100)}%.`));
  if (s.inc > 0) o.push(`Rasio tabungan bulan ini ${Math.round((s.inc - s.exp) / s.inc * 100)}% dari pemasukan.`);
  return o.length ? o : ['Catat beberapa transaksi untuk melihat insight keuangan Anda.'];
}
const insH = () => ins().map(t => `<p>• ${esc(t)}</p>`).join('');
function ov() {
  const d = S.d, s = d.sum, up = d.rec.slice().sort((a, b) => a.next < b.next ? -1 : 1).slice(0, 4);
  return `<h1>Halo, ${esc(S.u.name)}</h1><div class="grid">
  <div class="card c2 glow"><div class="bt"><div><span class="mu">Total saldo (${d.wallets.length} dompet)</span><div class="hero" data-v="${s.balance}">${rp(s.balance)}</div><div class="mu">Bulan ini: <b class="inc">+${rp(s.inc)}</b> · <b class="exp">-${rp(s.exp)}</b></div></div><div id="tr" class="tr"></div></div></div>
  ${gcard()}
  <div class="card"><h3>My Wallets</h3>${d.wallets.map(w => `<div class="row"><div><b>${esc(w.name)}</b><div class="mu">${esc(w.type)}</div></div><b>${rp(w.balance)}</b></div>`).join('')}</div>
  <div class="card"><h3>Budget Overview</h3>${bprog(d.budgets.slice(0, 4))}</div>
  <div class="card"><h3>Upcoming Payments</h3>${up.map(r => `<div class="row"><div><b>${esc(r.note || r.cat || 'Rutin')}</b><div class="mu">${r.next} · ${r.freq}</div></div><b class="${r.type == 'income' ? 'inc' : 'exp'}">${rp(r.amount)}</b></div>`).join('') || '<p class="mu">Belum ada transaksi rutin.</p>'}</div>
  <div class="card"><h3>Pengeluaran per kategori</h3>${Object.keys(d.cat).length ? '<canvas id="c1"></canvas>' : '<p class="mu">Belum ada pengeluaran bulan ini.</p>'}</div>
  <div class="card"><h3>Financial Insights</h3>${insH()}</div>
  <div class="card c2"><h3>Recent Activity</h3>${lines(d.tx.slice(0, 6))}</div></div>`;
}
function lst() {
  const f = S.f;
  return lines(S.d.tx.filter(x => (!f.ty || x.type == f.ty) && (!f.w || x.wallet == f.w || x.to == f.w) &&
    (!f.q || (x.note + ' ' + x.cat).toLowerCase().includes(f.q.toLowerCase()))).slice(0, 80), true);
}
function tx() {
  const f = S.f, T = [['', 'Semua jenis'], ['income', 'Pemasukan'], ['expense', 'Pengeluaran'], ['transfer', 'Transfer']];
  return `<h1>Daftar Transaksi</h1><div class="card"><div class="flt"><input placeholder="Cari catatan atau kategori..." value="${esc(f.q)}" oninput="S.f.q=this.value;$('ls').innerHTML=lst()">
  <select onchange="S.f.ty=this.value;$('ls').innerHTML=lst()">${T.map(a => `<option value="${a[0]}" ${f.ty == a[0] ? 'selected' : ''}>${a[1]}</option>`).join('')}</select>
  <select onchange="S.f.w=this.value;$('ls').innerHTML=lst()"><option value="">Semua dompet</option>${opt(S.d.wallets, f.w)}</select></div><div id="ls">${lst()}</div></div>`;
}
function wcard(w) {
  return `<div class="card" style="border-left:4px solid ${esc(w.color || '#16a34a')};${w.archived ? 'opacity:.65' : ''}"><div class="row" style="border:0;padding:0"><span class="chip">${esc(w.icon || '')} ${esc(w.type)}${w.primary ? ' · Utama' : ''}${w.archived ? ' · Arsip' : ''}</span>${menu('w', w.id)}</div>
  <b style="display:block;margin:10px 0 4px;font-size:16px;cursor:pointer" onclick="wdet('${w.id}')">${esc(w.name)}</b><div class="hero" style="font-size:28px">${rp(w.balance)}</div></div>`;
}
function wl() {
  const d = S.d;
  return `<h1>Kelola Dompet</h1><div class="card lime" style="margin-bottom:1.25rem"><span>Total saldo semua dompet</span><div class="hero" data-v="${d.sum.balance}">${rp(d.sum.balance)}</div>
  <button class="btn" onclick="walForm()">+ Tambah Dompet</button> <button class="btn g" onclick="txForm('transfer')">Transfer Antar-Dompet</button></div>
  <div class="grid">${d.wallets.map(wcard).join('') || '<div class="card"><p class="mu">Belum ada dompet aktif.</p></div>'}</div>
  ${d.warch.length ? `<p><a class="lnk" onclick="S.showArch=!S.showArch;render()">${S.showArch ? 'Sembunyikan' : 'Tampilkan'} dompet diarsipkan (${d.warch.length})</a></p>${S.showArch ? `<div class="grid">${d.warch.map(wcard).join('')}</div>` : ''}` : ''}`;
}
function wd() {
  const r = S.wr; if (!r) return '<div class="card"><p class="mu">Memuat detail dompet…</p></div>';
  const w = r.w, f = S.wf, cats = [...new Set(CE.concat(CI))];
  return `<p><a class="lnk" style="text-align:left" onclick="nav('wl')">← Kembali ke Dompet</a></p>
  <h1>${esc(w.icon || '')} ${esc(w.name)} <span class="chip">${esc(w.type)}${w.primary ? ' · Utama' : ''}${w.archived ? ' · Arsip' : ''}</span></h1>
  <div class="grid"><div class="card glow"><h3>Saldo saat ini</h3><div class="hero">${rp(w.balance)}</div></div>
  <div class="card"><h3>Total pemasukan</h3><b class="inc" style="font-size:26px">${rp(r.inc)}</b><div class="mu">Transfer masuk ${rp(r.tin)}</div></div>
  <div class="card"><h3>Total pengeluaran</h3><b class="exp" style="font-size:26px">${rp(r.exp)}</b><div class="mu">Transfer keluar ${rp(r.tout)}</div></div></div>
  <div class="card" style="margin-top:1.25rem"><div class="flt"><button class="btn s" onclick="walForm('${w.id}')">Edit</button><button class="btn s g" onclick="txForm('transfer')">Transfer</button>${w.archived || w.primary ? '' : `<button class="btn s g" onclick="act('setPrimary','${w.id}')">Jadikan Utama</button>`}<button class="btn s g" onclick="walDel('${w.id}')">Hapus / Arsipkan</button></div>
  <div class="flt"><input type="date" value="${f.from || ''}" onchange="S.wf.from=this.value;loadW()"><input type="date" value="${f.to || ''}" onchange="S.wf.to=this.value;loadW()"><select onchange="S.wf.cat=this.value;loadW()"><option value="">Semua kategori</option>${opt(cats, f.cat)}</select></div>
  <h3>Riwayat transaksi (${r.n})</h3>${lines(r.tx, true)}</div>`;
}
function wdet(id) { S.wid = id; S.wf = {}; S.wr = null; S.p = 'wd'; render(); loadW(); }
async function loadW() { const r = await call('getWallet', S.wid, S.wf); if (!r.ok) { S.p = 'wl'; return render(); } S.wr = r; render(); }
const wfind = id => S.d.wallets.concat(S.d.warch).find(w => w.id == id);
function menu(k, id) {
  const w = k == 'w' ? wfind(id) : null;
  const it = k == 'tx' ? [['Lihat Detail', `txDet('${id}')`], ['Edit', `txForm(null,'${id}')`], ['Duplikat', `act('dupTx','${id}')`], ['Hapus', `delTxC('${id}')`]]
    : [['Lihat Detail', `wdet('${id}')`], ['Edit', `walForm('${id}')`]].concat(w.archived ? [['Pulihkan', `act('restoreWallet','${id}')`]] : w.primary ? [] : [['Jadikan Utama', `act('setPrimary','${id}')`]]).concat([['Hapus / Arsipkan', `walDel('${id}')`]]);
  return `<details class="mn"><summary>⋯</summary>${it.map(i => `<a onclick="${i[1]}">${i[0]}</a>`).join('')}</details>`;
}
function confirmBox(msg, fn) { mdl('Konfirmasi', `<p>${msg}</p><button class="btn" id="cy">Ya, lanjutkan</button><button class="btn g" onclick="cl()">Batal</button>`); $('cy').onclick = fn; }
function delTxC(id) { confirmBox('Hapus transaksi ini? Saldo dompet akan dikembalikan dan riwayatnya tetap tersimpan di log.', () => act('delTx', id)); }
function txDet(id) {
  const x = S.d.tx.concat(S.wr ? S.wr.tx : []).find(v => v.id == id); if (!x) return;
  const J = { income: 'Pemasukan', expense: 'Pengeluaran', transfer: 'Transfer' };
  mdl('Detail Transaksi', `<div class="hero" style="font-size:30px">${rp(x.amount)}</div><div class="row"><span class="mu">Jenis</span><b>${J[x.type]}</b></div><div class="row"><span class="mu">Kategori</span><b>${esc(x.cat) || '-'}</b></div>
  <div class="row"><span class="mu">Dompet</span><b>${esc(wn(x.wallet))}${x.type == 'transfer' ? ' → ' + esc(wn(x.to)) : ''}</b></div><div class="row"><span class="mu">Tanggal</span><b>${x.date}</b></div><div class="row"><span class="mu">Catatan</span><b>${esc(x.note) || '-'}</b></div>
  <button class="btn" onclick="txForm(null,'${x.id}')">Edit</button><button class="btn g" onclick="act('dupTx','${x.id}')">Duplikat</button><button class="btn g" onclick="delTxC('${x.id}')">Hapus</button>`);
}
function bg() { return `<h1>Anggaran</h1><div class="card" style="max-width:720px">${bprog(S.d.budgets)}<button class="btn" onclick="budForm()">Atur Anggaran</button></div>`; }
function an() {
  const d = S.d, ms = Object.keys(d.mon).sort().reverse().slice(0, 6);
  return `<h1>Analytics</h1><div class="grid"><div class="card"><h3>Pengeluaran per kategori</h3>${Object.keys(d.cat).length ? '<canvas id="c1"></canvas>' : '<p class="mu">Belum ada data.</p>'}</div>
  <div class="card c2"><h3>Pemasukan vs pengeluaran</h3><canvas id="c2"></canvas></div><div class="card"><h3>Insight</h3>${insH()}</div>
  <div class="card c2"><h3>Ringkasan bulanan</h3>${ms.map(m => `<div class="row"><b>${m}</b><span><span class="inc">+${rp(d.mon[m].i)}</span> · <span class="exp">-${rp(d.mon[m].e)}</span></span></div>`).join('') || '<p class="mu">Belum ada data.</p>'}</div></div>`;
}
function csv() {
  const m = S.rm || td().slice(0, 7), q = s => { s = String(s == null ? '' : s); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  return ['Tanggal,Jenis,Kategori,Dompet,Tujuan,Nominal,Catatan'].concat(S.d.tx.filter(x => x.date.startsWith(m)).map(x => [x.date, x.type, q(x.cat), q(wn(x.wallet)), x.to ? q(wn(x.to)) : '', x.amount, q(x.note)].join(','))).join('\n');
}
function rt() {
  const m = S.rm || td().slice(0, 7);
  return `<h1>Reports</h1><div class="card" style="max-width:720px"><div class="flt"><input type="month" value="${m}" onchange="S.rm=this.value;render()"></div>
  <textarea id="cv" readonly style="width:100%;height:220px;border-radius:12px;padding:10px;background:var(--soft);color:var(--tx);border:1px solid var(--ln)">${esc(csv())}</textarea>
  <p><button class="btn" onclick="dl()">Unduh CSV</button> <button class="btn g" onclick="$('cv').select();document.execCommand('copy');toast('Tersalin')">Salin</button></p><p class="mu">Ekspor PDF dan Excel belum tersedia.</p></div>`;
}
function dl() { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv()], { type: 'text/csv' })); a.download = 'moneytrack-' + (S.rm || td().slice(0, 7)) + '.csv'; a.click(); }
function recForm() {
  const W = S.d.wallets;
  mdl('Transaksi Rutin', `<select id="ty">${opt([{ id: 'expense', name: 'Pengeluaran' }, { id: 'income', name: 'Pemasukan' }])}</select><input id="am" type="number" min="1" placeholder="Nominal (Rp)"><select id="wl">${opt(W)}</select><select id="ct">${opt(CE.concat(CI))}</select><select id="fq">${opt(['harian', 'mingguan', 'bulanan'])}</select><input id="dt" type="date" value="${td()}"><input id="nt" placeholder="Nama (mis. Internet)"><button class="btn" onclick="act('addRec',{type:$('ty').value,amount:$('am').value,wallet:$('wl').value,cat:$('ct').value,freq:$('fq').value,next:$('dt').value,note:$('nt').value})">Simpan</button>`);
}
function rc() {
  return `<h1>Recurring Transactions</h1><div class="card" style="max-width:720px">${S.d.rec.map(r => `<div class="row"><div><b>${esc(r.note || r.cat)}</b><div class="mu">${r.freq} · berikutnya ${r.next} · ${esc(wn(r.wallet))}</div></div><div style="text-align:right"><b class="${r.type == 'income' ? 'inc' : 'exp'}">${rp(r.amount)}</b><div><button class="btn g s" onclick="delRec('${r.id}')">Hapus</button></div></div></div>`).join('') || '<p class="mu">Belum ada transaksi rutin.</p>'}<button class="btn" onclick="recForm()">+ Tambah Rutin</button></div>`;
}
async function delRec(id) { const r = await call('delRec', id); if (r.ok) load(); else toast(r.msg); }
// ---------- Lupa password, reset password, verifikasi email baru ----------
const pwScore = p => { let s = 0; if (p.length >= 8) s++; if (p.length >= 12) s++; if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++; if (/\d/.test(p)) s++; if (/[^A-Za-z0-9]/.test(p)) s++; return Math.min(4, s); };
function strength(inp, id) { const s = inp.value ? pwScore(inp.value) : 0; $(id).innerHTML = `<i class="s${s}" style="width:${s * 25}%"></i>`; $(id + 't').textContent = ['', 'Lemah', 'Sedang', 'Baik', 'Kuat'][s]; }
function showPw(ids, btn) { const on = $(ids[0]).type == 'password'; ids.forEach(i => { $(i).type = on ? 'text' : 'password'; }); btn.textContent = on ? 'Sembunyikan' : 'Tampilkan'; }
const sbar = id => `<div class="sbar"><div class="sbi" id="${id}"></div><span class="mu" id="${id}t"></span></div>`;
function plain(html) { document.querySelector('#app').innerHTML = `<div class="auth card"><div class="lgx">${logoIcon(68)}</div>${html}</div><div id="ts"></div>`; }
function forgotView() {
  plain(`<h2 style="text-align:center;margin:0">Forgot Your Password?</h2><p class="mu" style="text-align:center">Masukkan email akun Anda. Jika terdaftar, kami akan mengirim tautan untuk mengatur ulang password.</p>
  <input id="fe" type="email" placeholder="Email" autocomplete="email" onkeydown="if(event.key==='Enter')sendForgot()"><button class="btn" id="fb" style="width:100%;margin-top:10px" onclick="sendForgot()">Send Reset Link</button>
  <a class="lnk" onclick="S.mode='login';auth()">← Kembali ke Login</a><div id="er" class="er"></div>`);
}
async function sendForgot() {
  const e = $('fe').value.trim(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) return $('er').textContent = 'Masukkan email yang valid.';
  const b = $('fb'); b.disabled = true; b.textContent = 'Mengirim…'; const r = await post('/api/auth/forgot', { email: e });
  if (!r.ok) { b.disabled = false; b.textContent = 'Send Reset Link'; return $('er').textContent = r.msg; }
  plain(`<h2 style="text-align:center;margin:0">Periksa Email Anda</h2><p class="mu" style="text-align:center">${esc(r.message)}</p><p class="mu" style="text-align:center">Tautan berlaku 30 menit dan hanya bisa dipakai sekali.</p><button class="btn" style="width:100%;margin-top:10px" onclick="S.mode='login';auth()">Kembali ke Login</button>`);
}
function resetView(token) {
  S.rt = token;
  plain(`<h2 style="text-align:center;margin:0">Atur Password Baru</h2><p class="mu" style="text-align:center">Buat password baru untuk akun Anda.</p>
  <input id="np" type="password" placeholder="New Password (min. 8 karakter)" autocomplete="new-password" oninput="strength(this,'sb')">${sbar('sb')}
  <input id="cp" type="password" placeholder="Confirm New Password" autocomplete="new-password" onkeydown="if(event.key==='Enter')doReset()">
  <a class="lnk" style="text-align:right;margin:2px 0 6px" onclick="showPw(['np','cp'],this)">Tampilkan</a><button class="btn" id="rb" style="width:100%" onclick="doReset()">Reset Password</button>
  <a class="lnk" onclick="S.mode='login';auth()">← Kembali ke Login</a><div id="er" class="er"></div>`);
}
async function doReset() {
  const p = $('np').value, c = $('cp').value, er = $('er'); er.textContent = '';
  if (p.length < 8) return er.textContent = 'Password minimal 8 karakter.'; if (p !== c) return er.textContent = 'Konfirmasi password tidak sama.';
  const b = $('rb'); b.disabled = true; b.textContent = 'Memproses…'; const r = await post('/api/auth/reset', { token: S.rt, password: p });
  if (!r.ok) { b.disabled = false; b.textContent = 'Reset Password'; er.innerHTML = esc(r.msg) + (r.status == 400 && /tautan/i.test(r.msg) ? ' <a class="lnk" style="display:inline" onclick="forgotView()">Minta tautan baru</a>' : ''); return; }
  S.rt = null; S.mode = 'login'; auth(); toast('Password berhasil diperbarui. Silakan masuk.');
}
async function verifyView(token) {
  plain('<h2 style="text-align:center;margin:0">Memverifikasi email…</h2>'); const r = await post('/api/auth/verify-email', { token });
  plain(r.ok ? `<h2 style="text-align:center;margin:0">Email Berhasil Diperbarui</h2><p class="mu" style="text-align:center">Mulai sekarang masuk dengan <b>${esc(r.email)}</b>.</p><button class="btn" style="width:100%;margin-top:10px" onclick="location.replace('/')">Lanjutkan</button>`
    : `<h2 style="text-align:center;margin:0">Verifikasi Gagal</h2><p class="er" style="text-align:center">${esc(r.msg)}</p><button class="btn" style="width:100%;margin-top:10px" onclick="location.replace('/')">Kembali</button>`);
}
// ---------- Profil ----------
function avHtml(p, s) { const n = esc((p.name || '?').trim().slice(0, 1).toUpperCase()); return p.avatar ? `<img class="av" style="width:${s}px;height:${s}px" src="${esc(p.avatar)}" alt="Foto profil">` : `<div class="av ini" style="width:${s}px;height:${s}px;font-size:${Math.round(s / 2.4)}px">${n}</div>`; }
function pfHtml() {
  const p = S.pf; if (!p) return '<p class="mu">Memuat profil…</p>';
  return `<div class="pfh">${avHtml(p, 84)}<div><h2 style="margin:0">${esc(p.name)}</h2><div class="mu">${p.username ? '@' + esc(p.username) : 'Belum ada username'}</div></div></div>
  <div class="row"><span class="mu">Email</span><b>${esc(p.email)}</b></div><div class="row"><span class="mu">Nomor telepon</span><b>${esc(p.phone) || '-'}</b></div><div class="row"><span class="mu">Bergabung</span><b>${esc(p.joined)}</b></div>
  <div class="flt" style="margin-top:14px"><button class="btn s" onclick="pfForm()">Edit Profile</button><button class="btn s g" onclick="emForm()">Change Email</button><button class="btn s g" onclick="pwForm()">Change Password</button></div>`;
}
async function loadPf() {
  const r = await call('getProfile'); if (r.msg == 'SESI') { S.t = null; return auth(); } if (!r.ok) return;
  S.pf = r.profile; if (S.p == 'st' && $('pfc')) $('pfc').innerHTML = pfHtml();
}
function st() {
  const t = document.documentElement.dataset.theme;
  return `<h1>Settings</h1><div class="grid"><div class="card c2"><h3>Profile</h3><div id="pfc">${pfHtml()}</div></div>
  <div class="card"><h3>Tema</h3><button class="btn ${t == 'light' ? '' : 'g'}" onclick="theme('light');render()">Terang</button> <button class="btn ${t == 'dark' ? '' : 'g'}" onclick="theme('dark');render()">Gelap</button></div>
  <div class="card"><h3>Impor Data Lama</h3><p class="mu">Pindahkan data dari versi Google Script. Pilih berkas <b>moneytrack-export.json</b> hasil ekspor.</p><input id="imf" type="file" accept=".json,application/json"><button class="btn" style="width:100%;margin-top:10px" onclick="impStart()">Impor</button><div id="ier" class="er"></div></div></div>`;
}
function pfForm() {
  const p = S.pf; S.av = undefined;
  mdl('Edit Profile', `<div class="pfh"><div id="avw">${avHtml(p, 72)}</div><div><input id="avf" type="file" accept="image/jpeg,image/png,image/webp" onchange="pickAv(this)"><a class="lnk" style="text-align:left;margin:2px 0 0" onclick="S.av='';$('avw').innerHTML=avHtml({name:$('pfn').value},72)">Hapus foto</a></div></div>
  <input id="pfn" placeholder="Nama lengkap" maxlength="60" value="${esc(p.name)}"><input id="pfu" placeholder="Username (opsional)" maxlength="20" autocapitalize="none" value="${esc(p.username)}"><input id="pfp" type="tel" placeholder="Nomor telepon (opsional)" value="${esc(p.phone)}">
  <button class="btn" id="pfs" onclick="saveProfile()">Save Changes</button><button class="btn g" onclick="cl()">Cancel</button>`);
}
function pickAv(inp) {
  const f = inp.files && inp.files[0]; if (!f) return; if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return $('er').textContent = 'Format foto harus JPG, PNG, atau WebP.';
  const img = new Image(); img.onerror = () => { $('er').textContent = 'Foto tidak dapat dibaca.'; };
  img.onload = () => {   // dipotong persegi dan dikecilkan ke 256 px agar ringan disimpan
    const c = document.createElement('canvas'), s = Math.min(img.width, img.height); c.width = c.height = 256;
    c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 256, 256); URL.revokeObjectURL(img.src);
    S.av = c.toDataURL('image/jpeg', 0.85); $('er').textContent = ''; $('avw').innerHTML = avHtml({ name: $('pfn').value, avatar: S.av }, 72);
  };
  img.src = URL.createObjectURL(f);
}
async function saveProfile() {
  const n = $('pfn').value.trim(), u = $('pfu').value.trim().toLowerCase(), ph = $('pfp').value.replace(/[\s-]/g, ''), er = $('er');
  if (!n) return er.textContent = 'Nama lengkap wajib diisi.';
  if (u && !/^[a-z0-9_.]{3,20}$/.test(u)) return er.textContent = 'Username 3–20 karakter: huruf kecil, angka, titik, atau garis bawah.';
  if (ph && !/^\+?[0-9]{8,15}$/.test(ph)) return er.textContent = 'Nomor telepon tidak valid (8–15 digit).';
  const b = $('pfs'); b.disabled = true; b.textContent = 'Menyimpan…';
  let r = await call('updProfile', { name: n, username: u, phone: ph }); if (r.ok && S.av !== undefined) r = await call('setAvatar', S.av);
  if (!r.ok) { b.disabled = false; b.textContent = 'Save Changes'; return er.textContent = r.msg; }
  S.u.name = n; cl(); toast('Profil berhasil diperbarui'); loadPf();
}
function emForm() {
  mdl('Change Email', `<p class="mu">Kami mengirim tautan verifikasi ke email baru. Email akun baru berganti setelah Anda membukanya.</p><input id="ne" type="email" placeholder="Email baru" autocomplete="email"><input id="ep" type="password" placeholder="Password saat ini" autocomplete="current-password">
  <button class="btn" id="eb" onclick="subEm()">Send Verification Link</button><button class="btn g" onclick="cl()">Cancel</button>`);
}
async function subEm() {
  const e = $('ne').value.trim(), er = $('er'); if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) return er.textContent = 'Masukkan email yang valid.'; if (!$('ep').value) return er.textContent = 'Password saat ini wajib diisi.';
  const b = $('eb'); b.disabled = true; b.textContent = 'Mengirim…'; const r = await post('/api/auth/email-change', { newEmail: e, password: $('ep').value });
  if (!r.ok) { b.disabled = false; b.textContent = 'Send Verification Link'; return er.textContent = r.msg; }
  mdl('Periksa Email Baru', `<p>${esc(r.message)}</p><button class="btn" onclick="cl()">Mengerti</button>`);
}
function pwForm() {
  mdl('Change Password', `<input id="po" type="password" placeholder="Current Password" autocomplete="current-password"><input id="pn" type="password" placeholder="New Password (min. 8 karakter)" autocomplete="new-password" oninput="strength(this,'psb')">${sbar('psb')}
  <input id="pc" type="password" placeholder="Confirm New Password" autocomplete="new-password"><a class="lnk" style="text-align:right;margin:2px 0 6px" onclick="showPw(['po','pn','pc'],this)">Tampilkan</a>
  <button class="btn" id="pwb" onclick="subPw()">Save Password</button><button class="btn g" onclick="cl()">Cancel</button>`);
}
async function subPw() {
  const er = $('er'), n = $('pn').value; if (!$('po').value) return er.textContent = 'Password saat ini wajib diisi.'; if (n.length < 8) return er.textContent = 'Password baru minimal 8 karakter.'; if (n !== $('pc').value) return er.textContent = 'Konfirmasi password tidak sama.';
  const b = $('pwb'); b.disabled = true; b.textContent = 'Menyimpan…'; const r = await post('/api/auth/password', { oldPassword: $('po').value, newPassword: n });
  if (!r.ok) { b.disabled = false; b.textContent = 'Save Password'; return er.textContent = r.msg; }
  cl(); toast('Password berhasil diubah');
}
async function impStart() {
  const f = $('imf').files && $('imf').files[0], er = $('ier'); er.textContent = '';
  if (!f) return er.textContent = 'Pilih berkas JSON terlebih dahulu.'; if (f.size > 2.5e6) return er.textContent = 'Berkas terlalu besar (maks. 2,5 MB).';
  let d; try { d = JSON.parse(await f.text()); } catch (e) { return er.textContent = 'Berkas bukan JSON yang valid.'; }
  if (!d || d.version !== 1) return er.textContent = 'Berkas bukan hasil ekspor MoneyTrack.';
  confirmBox(`Impor data <b>${esc(d.user && d.user.email)}</b>: ${(d.wallets || []).length} dompet, ${(d.transactions || []).length} transaksi, ${(d.goals || []).length} target. <b>Semua data yang ada di akun ini akan DIGANTI</b> dan tindakan ini tidak bisa dibatalkan. Impor hanya bisa dilakukan sekali.`, async () => {
    const b = $('cy'); b.disabled = true; b.textContent = 'Mengimpor…';
    const r = await call('importLegacy', d, true);
    if (!r.ok) { cl(); return er.textContent = r.msg; }
    const p = r.report; mdl('Impor selesai', `<p>${p.wallets} dompet, ${p.transactions} transaksi, ${p.budgets} anggaran, ${p.goals} target tabungan, ${p.goalLog} riwayat target, ${p.recurring} jadwal rutin berhasil dipindahkan.</p>${p.uncategorized ? `<p class="mu">${p.uncategorized} transaksi tanpa kategori yang cocok.</p>` : ''}${p.skipped.length ? `<p class="mu">Dilewati: ${esc(p.skipped.join('; '))}</p>` : ''}<button class="btn" onclick="cl();nav('ov')">Lihat Dashboard</button>`);
    load();
  });
}

S.td = 7;
async function trend() {
  if (!$('tr')) return;
  S.tr = S.tr || {}; const n = S.td;
  if (!S.tr[n]) {
    $('tr').innerHTML = '<p class="mu">Memuat tren saldo…</p>';
    const r = await call('getTrend', n);
    if (r.msg == 'SESI') { S.t = null; return auth(); }
    if (!$('tr')) return;
    if (!r.ok) { $('tr').innerHTML = '<p class="mu">Tren saldo belum dapat dimuat.</p><a class="lnk" style="text-align:left" onclick="trend()">Coba lagi</a>'; return; }
    S.tr[n] = r; if (n != S.td) return;
  }
  drawTr();
}
function setTd(n) { S.td = n; trend(); }
function drawTr() {
  const r = S.tr[S.td], c = r.change, k = c > 0 ? 'up' : c < 0 ? 'dn' : 'eq', sg = c > 0 ? '+' : c < 0 ? '-' : '';
  const pc = r.pct == null ? '–' : (r.pct > 0 ? '+' : '') + r.pct.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
  $('tr').innerHTML = `<div class="row" style="border:0;padding:0 0 8px"><b class="mu" style="font-size:13px">Tren Saldo</b><span class="tpb">${[7, 30].map(n => `<a class="${n == S.td ? 'on' : ''}" title="${n} Hari Terakhir" onclick="setTd(${n})">${n} Hari</a>`).join('')}</span></div>
  <div class="tcv"><canvas id="tc"></canvas></div><div class="ts4"><div><span class="mu">Saldo awal</span><br><b>${rp(r.start)}</b></div><div><span class="mu">Saldo sekarang</span><br><b>${rp(r.end)}</b></div>
  <div><span class="mu">Perubahan</span><br><b class="chg ${k}">${sg}${rp(Math.abs(c))}</b></div><div><span class="mu">Persentase</span><br><b class="chg ${k}">${pc}</b></div></div>`;
  if (S.tc) S.tc.destroy();
  if (!window.Chart) return;
  const mu = getComputedStyle(document.documentElement).getPropertyValue('--mu').trim() || '#64748b', rm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const dt = s => new Date(s + 'T12:00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }), sd = v => (v > 0 ? '+' : v < 0 ? '-' : '') + rp(Math.abs(v));
  S.tc = new Chart($('tc'), { type: 'line', data: { labels: r.pts.map(p => p.d), datasets: [{ data: r.pts.map(p => p.b), borderColor: '#16a34a', borderWidth: 2.5, tension: .35, fill: true, pointRadius: r.pts.length <= 7 ? 3 : 0, pointHoverRadius: 5, pointBackgroundColor: '#16a34a',
    backgroundColor: x => { const a = x.chart.chartArea; if (!a) return 'transparent'; const g = x.chart.ctx.createLinearGradient(0, a.top, 0, a.bottom); g.addColorStop(0, 'rgba(22,163,74,.35)'); g.addColorStop(1, 'rgba(22,163,74,0)'); return g; } }] },
    options: { responsive: true, maintainAspectRatio: false, animation: rm ? false : { duration: 900, easing: 'easeOutCubic' }, interaction: { mode: 'index', intersect: false },
      plugins: { legend: { display: false }, tooltip: { callbacks: { title: i => dt(r.pts[i[0].dataIndex].d), label: i => 'Saldo: ' + rp(i.raw), afterLabel: i => 'Perubahan: ' + sd(r.pts[i.dataIndex].ch) + ' vs hari sebelumnya' } } },
      scales: { x: { grid: { display: false }, border: { display: false }, ticks: { color: mu, maxTicksLimit: 4, maxRotation: 0, font: { size: 10 }, callback: function (v) { return dt(this.getLabelForValue(v)).replace(/ \d{4}$/, ''); } } }, y: { display: false, grace: '10%' } } } });
}

// ---------- Grafik ----------
function charts() {
  if (!window.Chart) return;
  ch.forEach(c => c.destroy()); ch = [];
  const d = S.d, k = Object.keys(d.cat), ms = Object.keys(d.mon).sort().slice(-6);
  if (k.length) ch.push(new Chart($('c1'), { type: 'doughnut', data: { labels: k, datasets: [{ data: k.map(x => d.cat[x]), backgroundColor: ['#a3e635', '#16a34a', '#0ea5e9', '#f59e0b', '#f43f5e', '#0a2e1c', '#94a3b8', '#c2cab0', '#3e674d', '#565e74'] }] }, options: { cutout: '68%', plugins: { legend: { position: 'bottom' } } } }));
  if ($('c2')) ch.push(new Chart($('c2'), { type: 'bar', data: { labels: ms, datasets: [{ label: 'Pemasukan', data: ms.map(m => d.mon[m].i), backgroundColor: '#16a34a' }, { label: 'Pengeluaran', data: ms.map(m => d.mon[m].e), backgroundColor: '#f43f5e' }] }, options: { plugins: { legend: { position: 'bottom' } } } }));
}

// ---------- Modal & form ----------
function mdl(t, b) { $('md').innerHTML = `<div class="ov" onclick="if(event.target==this)cl()"><div class="card mdl"><h3>${t}</h3>${b}<div id="er" class="er"></div></div></div>`; }
function cl() { $('md').innerHTML = ''; }
async function act(fn, ...a) {
  const b = document.activeElement, bt = b && b.tagName == 'BUTTON' && b.closest('#md') ? b : null;
  if (bt) { bt.disabled = true; bt.dataset.t = bt.textContent; bt.textContent = 'Memproses…'; }
  const r = await call(fn, ...a);
  if (r.msg == 'SESI') { S.t = null; return auth(); }
  if (!r.ok) { if (bt) { bt.disabled = false; bt.textContent = bt.dataset.t; } const e = $('er'); return e ? e.textContent = r.msg : toast(r.msg); }
  cl(); toast('Berhasil'); load();
}
function txForm(ty, id) {
  const x = id && S.d.tx.concat(S.wr ? S.wr.tx : []).find(v => v.id == id), W = S.d.wallets; ty = ty || (x && x.type) || 'expense';
  mdl(x ? 'Edit Transaksi' : 'Catat Transaksi', `<select id="ty" onchange="txForm(this.value,${id ? `'${id}'` : 'null'})">${[['expense', 'Pengeluaran'], ['income', 'Pemasukan'], ['transfer', 'Transfer antar-dompet']].map(a => `<option value="${a[0]}" ${a[0] == ty ? 'selected' : ''}>${a[1]}</option>`).join('')}</select>
  <input id="am" type="number" min="1" placeholder="Nominal (Rp)" value="${x ? x.amount : ''}"><select id="wl">${opt(W, x && x.wallet)}</select>
  ${ty == 'transfer' ? `<select id="to">${opt(x ? W : W.slice().reverse(), x && x.to)}</select>` : `<select id="ct">${opt(ty == 'income' ? CI : CE, x && x.cat)}</select>`}
  <input id="dt" type="date" value="${x ? x.date : td()}"><input id="nt" placeholder="Catatan (opsional)" value="${x ? esc(x.note) : ''}"><button class="btn" onclick="subTx(${id ? `'${id}'` : 'null'})">Simpan</button>`);
}
function subTx(id) {
  const v = i => $(i) ? $(i).value : '', o = { type: v('ty'), amount: v('am'), wallet: v('wl'), to: v('to'), cat: v('ct'), date: v('dt'), note: v('nt') };
  if (!(+o.amount > 0)) return $('er').textContent = 'Nominal harus lebih dari 0.';
  if (!o.wallet) return $('er').textContent = 'Pilih dompet.';
  if (o.type == 'transfer' && o.wallet == o.to) return $('er').textContent = 'Dompet asal dan tujuan harus berbeda.';
  if (!o.date) return $('er').textContent = 'Tanggal wajib diisi.';
  id ? act('updTx', id, o) : act('addTx', o);
}
const WI = ['💵', '🏦', '📱', '🐷', '💳', '📈'];
function walForm(id) {
  const w = id && wfind(id);
  mdl(w ? 'Edit Dompet' : 'Tambah Dompet', `<input id="n" placeholder="Nama (mis. BCA, GoPay)" value="${w ? esc(w.name) : ''}"><select id="y">${opt(['Tunai', 'Bank', 'E-Wallet', 'Tabungan'], w && w.type)}</select>
  <select id="ic">${opt(WI, w ? w.icon : WI[0])}</select><input id="cl" type="color" value="${w && w.color ? esc(w.color) : '#16a34a'}" style="height:44px;padding:4px">${w ? '<p class="mu">Saldo tidak bisa diubah dari sini. Gunakan transaksi atau transfer.</p>' : '<input id="b" type="number" placeholder="Saldo awal (Rp)">'}
  <button class="btn" onclick="subW(${w ? `'${id}'` : 'null'})">Simpan</button>`);
}
function subW(id) {
  if (!$('n').value.trim()) return $('er').textContent = 'Nama dompet wajib diisi.';
  id ? act('updWallet', id, { name: $('n').value, type: $('y').value, icon: $('ic').value, color: $('cl').value }) : act('addWallet', $('n').value, $('y').value, $('b').value, $('ic').value, $('cl').value);
}
function walDel(id) {
  const w = wfind(id);
  mdl('Hapus / Arsipkan Dompet', `<p><b>${esc(w.name)}</b> · saldo ${rp(w.balance)}</p><p class="mu">Dompet dengan riwayat sebaiknya diarsipkan (saldo harus Rp 0). Untuk menghapus permanen, pindahkan transaksi dan saldonya ke dompet lain.</p>
  <button class="btn" onclick="act('archiveWallet','${id}')">Arsipkan</button><select id="mv"><option value="">Tanpa pemindahan (hanya jika tanpa riwayat)</option>${opt(S.d.wallets.filter(v => v.id != id))}</select>
  <button class="btn g" style="color:var(--exp)" onclick="act('deleteWallet','${id}',$('mv').value)">Hapus Permanen</button>`);
}
function budForm() { mdl('Atur Anggaran', `<select id="c">${opt(CE)}</select><input id="l" type="number" min="1" placeholder="Batas per bulan (Rp)"><button class="btn" onclick="act('setBudget',$('c').value,$('l').value)">Simpan</button>`); }
(function () { let t = 'light'; try { t = localStorage.getItem('mt') || 'light'; } catch (e) {} theme(t); boot(); })();
