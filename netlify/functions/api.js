import { db } from '../../lib/db.js';
import { makeRepo } from '../../lib/repo.js';
import { createApi } from '../../lib/api.js';
const handle = createApi(makeRepo(db), process.env);
export default (req, context) => handle(req, context);
export const config = { path: '/api/*' };
