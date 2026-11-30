import { randomUUID } from 'node:crypto';
/** Repo data di memori yang meniru kontrak lib/data-repo.js (termasuk filter user_id dan soft delete). */
export function fakeDataRepo() {
  const W = [], T = [], CATS = [], audit = [], R = {};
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
      return { tx: mine.filter(t => t.wallet === id || t.to === id).length, rec: 0, gl: 0, pair: dest ? mine.filter(t => (t.wallet === id && t.to === dest) || (t.wallet === dest && t.to === id)).length : 0 };
    },
    async moveRefs(uid, from, to) { T.filter(t => t.user_id === uid).forEach(t => { if (t.wallet === from) t.wallet = to; if (t.to === from) t.to = to; }); },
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
    async audit(uid, action, entity, ref) { audit.push({ uid, action, entity, ref }); }
  };
  return self;
}
