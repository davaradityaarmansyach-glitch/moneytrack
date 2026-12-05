import { db } from '../../lib/db.js';
import { makeRepo } from '../../lib/repo.js';
import { createApi } from '../../lib/api.js';
import { makeDataRepo } from '../../lib/data-repo.js';
import { createMailer } from '../../lib/mailer.js';
import { createService } from '../../lib/service.js';
const handle = createApi(makeRepo(db), process.env, createService(makeDataRepo(db)), createMailer(process.env));
export default (req, context) => handle(req, context);
export const config = { path: '/api/*' };
