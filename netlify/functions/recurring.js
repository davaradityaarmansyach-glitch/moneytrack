import { db } from '../../lib/db.js';
import { makeDataRepo } from '../../lib/data-repo.js';
import { createService } from '../../lib/service.js';
const svc = createService(makeDataRepo(db));
/** Berjalan otomatis setiap hari pukul 01:00 WIB (18:00 UTC): membuat transaksi rutin yang jatuh tempo. */
export default async () => { await svc._runAll(); return new Response('ok'); };
export const config = { schedule: '0 18 * * *' };
