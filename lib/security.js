import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
const sc = promisify(scrypt), P = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export const COOKIE = 'mt_session', TTL = 14 * 86400;
export const sha256 = s => createHash('sha256').update(s).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');
export async function hashPassword(pw) {
  const salt = randomBytes(16), h = await sc(pw, salt, 64, P);
  return ['scrypt', P.N, P.r, P.p, salt.toString('base64'), h.toString('base64')].join('$');
}
export async function verifyPassword(pw, stored) {
  const [alg, N, r, p, s, h] = String(stored).split('$'); if (alg !== 'scrypt' || !h) return false;
  const exp = Buffer.from(h, 'base64'), got = await sc(pw, Buffer.from(s, 'base64'), exp.length, { N: +N, r: +r, p: +p, maxmem: P.maxmem });
  return got.length === exp.length && timingSafeEqual(got, exp);
}
export const sessionCookie = (t, secure) => `${COOKIE}=${t}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${TTL}${secure ? '; Secure' : ''}`;
export const clearCookie = secure => `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure ? '; Secure' : ''}`;
export function readCookie(req, name) {
  for (const part of (req.headers.get('cookie') || '').split(';')) { const i = part.indexOf('='); if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim(); }
  return '';
}
