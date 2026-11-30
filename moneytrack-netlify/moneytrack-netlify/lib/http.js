export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
export function json(status, body, cookies = []) {
  const h = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  cookies.forEach(c => h.append('set-cookie', c));
  return new Response(JSON.stringify(body), { status, headers: h });
}
/** Perlindungan CSRF untuk request yang mengubah data: header kustom (memicu preflight CORS yang tidak kita izinkan),
 *  Origin harus sama dengan host, dan body harus JSON. Dipadukan dengan cookie SameSite=Lax. */
export function guard(req, url) {
  const o = req.headers.get('origin');
  if (o) { let h = ''; try { h = new URL(o).host; } catch { /* abaikan */ } if (h !== url.host) return json(403, { error: 'Origin tidak diizinkan.' }); }
  if (req.headers.get('x-mt') !== '1') return json(403, { error: 'Permintaan tidak valid.' });
  if (!(req.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) return json(415, { error: 'Content-Type harus application/json.' });
  return null;
}
export async function readBody(req, max = 10000) {
  const t = await req.text();
  if (t.length > max) throw new HttpError(413, 'Permintaan terlalu besar.');
  try { const b = JSON.parse(t || '{}'); if (b && typeof b === 'object' && !Array.isArray(b)) return b; } catch { /* jatuh ke error */ }
  throw new HttpError(400, 'Body harus berupa JSON object.');
}
