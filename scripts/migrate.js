import pg from 'pg';
import { readFileSync } from 'node:fs';
if (!process.env.DATABASE_URL) { console.error('Set DATABASE_URL terlebih dahulu.'); process.exit(1); }
const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
try { await c.query(readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8')); console.log('Skema siap.'); }
finally { await c.end(); }
