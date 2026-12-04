import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { q } from './db.js';
import { HttpError } from './util.js';

// Permisos por rol. El admin puede todo.
export const ROLE_PERMS = {
  tecnico: ['orders', 'customers', 'agenda', 'prices.view', 'stock.view', 'warranties', 'devices.view', 'devices.prep'],
  mostrador: ['orders', 'orders.prices', 'customers', 'agenda', 'prices.view', 'stock.view', 'warranties', 'sales', 'cash', 'accounts', 'suppliers.view', 'devices.view', 'devices.sell'],
};
export const ROLES = { admin: 'Administrador', tecnico: 'Técnico', mostrador: 'Mostrador' };
export const can = (u, p) => !!u && (u.role === 'admin' || (ROLE_PERMS[u.role] || []).includes(p));
export const permsOf = (u) => (u.role === 'admin' ? ['*'] : ROLE_PERMS[u.role] || []);

const hashTok = (t) => crypto.createHash('sha256').update(t).digest('hex');
export function parseCookies(req) {
  const o = {};
  (req.headers.cookie || '').split(';').forEach((c) => { const i = c.indexOf('='); if (i > 0) o[c.slice(0, i).trim()] = decodeURIComponent(c.slice(i + 1).trim()); });
  return o;
}
export function authMiddleware(req, res, next) {
  const t = parseCookies(req).ct_session;
  if (t) {
    const u = q.get(`SELECT u.id,u.name,u.username,u.role FROM sessions s JOIN users u ON u.id=s.user_id
      WHERE s.token=? AND s.expires_at>datetime('now','localtime') AND u.active=1`, hashTok(t));
    if (u) req.user = { ...u };
  }
  next();
}
export const requireAuth = (req, res, next) => (req.user ? next() : next(new HttpError(401, 'Sesión expirada. Volvé a ingresar.')));
export const perm = (p) => (req, res, next) => (can(req.user, p) ? next() : next(new HttpError(403, 'No tenés permiso para esta acción')));

export function createSession(req, res, userId) {
  const t = crypto.randomBytes(32).toString('hex');
  q.run(`INSERT INTO sessions(token,user_id,expires_at) VALUES(?,?,datetime('now','localtime','+30 days'))`, hashTok(t), userId);
  res.setHeader('Set-Cookie', `ct_session=${t}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${30 * 86400}${req.secure ? '; Secure' : ''}`);
}
export function destroySession(req, res) {
  const t = parseCookies(req).ct_session;
  if (t) q.run('DELETE FROM sessions WHERE token=?', hashTok(t));
  res.setHeader('Set-Cookie', 'ct_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
}
export const hashPw = (pw) => bcrypt.hashSync(String(pw), 10);
export const checkPw = (pw, hash) => bcrypt.compareSync(String(pw), hash);

// Bloqueo simple ante intentos fallidos de login
const attempts = new Map();
export function loginGuard(key) {
  const a = attempts.get(key);
  if (a && a.until > Date.now()) throw new HttpError(429, 'Demasiados intentos. Esperá unos minutos e intentá de nuevo.');
}
export function loginFailed(key, max = 5, minutes = 5) {
  const a = attempts.get(key) || { n: 0, until: 0 };
  a.n++; if (a.n >= max) { a.until = Date.now() + minutes * 60 * 1000; a.n = 0; }
  attempts.set(key, a);
  if (attempts.size > 5000) for (const [k, v] of attempts) if (v.until < Date.now() && !v.n) attempts.delete(k);
}
export const loginOk = (key) => attempts.delete(key);

// ---------- Costos internos ----------
// Solo quien tiene el permiso "finance" (administrador) ve costos, ganancias y rentabilidad.
// Este middleware elimina esos campos de TODAS las respuestas JSON de la API para el resto de los roles,
// así no dependen de que cada pantalla los oculte.
export const COST_KEYS = new Set(['cost', 'unit_cost', 'product_cost', 'part_cost', 'shipping_cost', 'labor_pct', 'labor_amount', 'price_calc', 'purchase_cost', 'total_cost', 'profit', 'margin', 'fee_absorbed', 'pending_costs']);
export const seesCosts = (u) => can(u, 'finance');
export function stripKeys(v, keys = COST_KEYS) {
  if (Array.isArray(v)) return v.map((x) => stripKeys(x, keys));
  // Las filas de node:sqlite son objetos sin prototipo: se aceptan ambos tipos de objeto "plano"
  const proto = v && typeof v === 'object' ? Object.getPrototypeOf(v) : undefined;
  if (proto === Object.prototype || proto === null) {
    const out = {};
    for (const [k, x] of Object.entries(v)) if (!keys.has(k)) out[k] = stripKeys(x, keys);
    return out;
  }
  return v;
}
export function hideCosts(req, res, next) {
  if (seesCosts(req.user)) return next();
  const json = res.json.bind(res);
  res.json = (body) => json(stripKeys(body));
  next();
}
