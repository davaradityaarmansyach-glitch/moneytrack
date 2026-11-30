import { randomUUID } from 'node:crypto';
/** Repo data di memori yang meniru kontrak lib/data-repo.js (termasuk filter user_id dan soft delete). */
export function fakeDataRepo(todayFn = () => new Date().toISOString().slice(0, 10)) {
  const W = [], T = [], CATS = [], audit = [], B = [], G = [], GL = [], RC = [];
  ['Gaji', 'Bonus'].forEach(n => CATS.push({ id: randomUUID(), name: n, kind: 'income', user_id: null }));
  ['Makanan & Minuman', 'Hiburan', 'Tagihan'].forEach(n => CATS.push({ id: randomUUID(), name: n, kind: 'expense', user_id: null }));
  const catName = id => (CATS.find(c => c.id === id) || {}).name || '';
  const view = t => ({ id: t.id, type: t.type, amount: t.amount, date: t.date, cat: catName(t.category_id), wallet: t.wallet, to: t.to || '', note: t.note });
  const live = (uid, f = {}) => T.filter(t => t.user_id === uid && !t.deleted && (!f.id || t.id === f.id) && (!f.walletId || t.wallet === f.walletId || t.to === f.walletId)
    && (!f.from || t.date >= f.from) && (!f.to || t.date <= f.to) && (!f.cat || catName(t.category_id).toLowerCase() === f.cat.toLowerCase()));
  const self = {
    W, T, audit,
    tx: async fn => fn(self),
    async lockUser() {},
    async wallets(uid) { return W.filter(w => w.user_id === uid).map(({ user_id, ...w }) => ({ ...w })); },
    async insertWallet(uid, w) { W.push({ id: randomUUID(), user_id: uid, name: w.name, type: w.type, balance: w.balance, icon: w.icon, color: w.color, archived: false, primary: !!w.primary }); },
    async updateWallet(uid, id, f) { Object.assign(W.find(w => w.id === id && w.user_id === uid), f); },
    async adjust(uid, id, d) { const w = W.find(x => x.id === id && x.user_id === uid); w.balance = Math.round((w.balance + d) * 100) / 100; },
    async clearPrimary(uid) { W.filter(w => w.user_id === uid).forEach(w => { w.primary = false; }); },
    async deleteWallet(uid, id) { W.splice(W.findIndex(w => w.id === id && w.user_id === uid), 1); },
    async refs(uid, id, dest) {
      const mine = T.filter(t => t.user_id === uid);
      return { tx: mine.filter(t => t.wallet === id || t.to === id).length, rec: RC.filter(r => r.user_id === uid && r.wallet === id).length, gl: GL.filter(l => l.user_id === uid && l.wallet === id).length, pair: dest ? mine.filter(t => (t.wallet === id && t.to === dest) || (t.wallet === dest && t.to === id)).length : 0 };
    },
    async moveRefs(uid, from, to) { T.filter(t => t.user_id === uid).forEach(t => { if (t.wallet === from) t.wallet = to; if (t.to === from) t.to = to; }); RC.filter(r => r.user_id === uid && r.wallet === from).forEach(r => { r.wallet = to; }); GL.filter(l => l.user_id === uid && l.wallet === from).forEach(l => { l.wallet = to; }); },
    async categories(uid) { return CATS.filter(c => !c.user_id || c.user_id === uid).map(({ id, name, kind }) => ({ id, name, kind })); },
    async txList(uid, f = {}) { return live(uid, f).sort((a, b) => a.date < b.date ? 1 : -1).slice(0, f.limit || 300).map(view); },
    async txGet(uid, id) { const t = live(uid, { id })[0]; return t ? view(t) : null; },
    async walletTotals(uid, id, f = {}) {
      const l = live(uid, { ...f, walletId: id }), s = fn => l.filter(fn).reduce((a, t) => a + t.amount, 0);
      return { inc: s(t => t.type === 'income'), exp: s(t => t.type === 'expense'), tin: s(t => t.type === 'transfer' && t.to === id), tout: s(t => t.type === 'transfer' && t.wallet === id), n: l.length };
    },
    async txInsert(uid, t) { const id = randomUUID(); T.push({ id, user_id: uid, ...t }); return id; },
    async txUpdate(uid, id, t) { Object.assign(T.find(x => x.id === id && x.user_id === uid), t); },
    async txSoftDelete(uid, id) { T.find(x => x.id === id && x.user_id === uid).deleted = true; },
    async aggMonthly(uid, since) {
      const o = {}; live(uid).filter(t => t.type !== 'transfer' && t.date >= since).forEach(t => { const k = t.date.slice(0, 7) + '|' + t.type; o[k] = (o[k] || 0) + t.amount; });
      return Object.entries(o).map(([k, s]) => ({ m: k.split('|')[0], type: k.split('|')[1], s }));
    },
    async aggCat(uid, month) {
      const o = {}; live(uid).filter(t => t.type === 'expense' && t.date.startsWith(month)).forEach(t => { const c = catName(t.category_id); o[c] = (o[c] || 0) + t.amount; });
      return Object.entries(o).map(([cat, s]) => ({ cat, s }));
    },
    async dayChanges(uid, from) {
      const o = {}; live(uid).filter(t => t.type !== 'transfer' && t.date >= from).forEach(t => { o[t.date] = (o[t.date] || 0) + (t.type === 'income' ? t.amount : -t.amount); });
      return Object.entries(o).map(([d, v]) => ({ d, v }));
    },
    G, GL, RC,
    async budgets(uid) { return B.filter(b => b.user_id === uid).map(b => ({ id: b.id, cat: catName(b.category_id), limit: b.limit })); },
    async upsertBudget(uid, cid, limit) { const b = B.find(x => x.user_id === uid && x.category_id === cid); if (b) b.limit = limit; else B.push({ id: randomUUID(), user_id: uid, category_id: cid, limit }); },
    async deleteBudget(uid, id) { const i = B.findIndex(b => b.id === id && b.user_id === uid); if (i >= 0) B.splice(i, 1); },
    async goals(uid, id) { return G.filter(g => g.user_id === uid && !g.deleted && (!id || g.id === id)).map(g => ({ id: g.id, name: g.name, desc: g.desc, target: g.target, saved: g.saved, start: g.start, due: g.due || '' })); },
    async insertGoal(uid, g) { G.push({ id: randomUUID(), user_id: uid, name: g.name, desc: g.desc, target: g.target, saved: 0, start: todayFn(), due: g.due }); },
    async updateGoal(uid, id, g) { Object.assign(G.find(x => x.id === id && x.user_id === uid), { name: g.name, desc: g.desc, target: g.target, due: g.due }); },
    async adjustGoal(uid, id, d) { const g = G.find(x => x.id === id && x.user_id === uid); g.saved = Math.round((g.saved + d) * 100) / 100; },
    async softDeleteGoal(uid, id) { const g = G.find(x => x.id === id && x.user_id === uid); g.deleted = true; g.saved = 0; },
    async goalLogInsert(uid, goal, type, amount, wallet) { GL.push({ id: randomUUID(), user_id: uid, goal, type, amount, wallet, date: todayFn() }); },
    async goalLog(uid, goal) { return GL.filter(l => l.user_id === uid && l.goal === goal).reverse().map(({ user_id, ...l }) => l); },
    async goalMoves(uid, from) { const o = {}; GL.filter(l => l.user_id === uid && l.date >= from).forEach(l => { o[l.date] = (o[l.date] || 0) + (l.type === 'add' ? -l.amount : l.amount); }); return Object.entries(o).map(([d, v]) => ({ d, v })); },
    async recList(uid, id) { return RC.filter(r => r.user_id === uid && (!id || r.id === id)).map(r => ({ id: r.id, type: r.type, amount: r.amount, cat: catName(r.category_id), wallet: r.wallet, note: r.note, freq: r.freq, next: r.next, active: r.active })).sort((a, b) => a.next < b.next ? -1 : 1); },
    async recInsert(uid, x) { RC.push({ id: randomUUID(), user_id: uid, active: true, ...x }); },
    async recUpdate(uid, id, x) { Object.assign(RC.find(r => r.id === id && r.user_id === uid), x); },
    async recSetActive(uid, id, a) { RC.find(r => r.id === id && r.user_id === uid).active = a; },
    async recSetNext(uid, id, n) { RC.find(r => r.id === id && r.user_id === uid).next = n; },
    async recDelete(uid, id) { const i = RC.findIndex(r => r.id === id && r.user_id === uid); if (i >= 0) RC.splice(i, 1); },
    async recDueUsers(today) { return [...new Set(RC.filter(r => r.active && r.next <= today).map(r => r.user_id))]; },
    async audit(uid, action, entity, ref) { audit.push({ uid, action, entity, ref }); }
  };
  return self;
}
