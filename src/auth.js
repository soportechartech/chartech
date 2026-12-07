import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { q, DATA_DIR } from './db.js';
import { HttpError } from './util.js';

// Permisos por rol. El admin puede todo.
export const ROLE_PERMS = {
  tecnico: ['orders', 'customers', 'agenda', 'prices.view', 'stock.view', 'warranties'],
  mostrador: ['orders', 'customers', 'agenda', 'prices.view', 'stock.view', 'warranties', 'sales', 'cash', 'accounts', 'suppliers.view'],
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
export function loginFailed(key) {
  const a = attempts.get(key) || { n: 0, until: 0 };
  a.n++; if (a.n >= 5) { a.until = Date.now() + 5 * 60 * 1000; a.n = 0; }
  attempts.set(key, a);
}
export const loginOk = (key) => attempts.delete(key);

// Bloqueo adicional por usuario, sin importar la IP (la IP se puede falsear si el sistema está expuesto a internet)
const userAttempts = new Map();
export function userGuard(username) {
  const a = userAttempts.get(String(username || '').toLowerCase());
  if (a && a.until > Date.now()) throw new HttpError(429, 'Demasiados intentos. Esperá unos minutos e intentá de nuevo.');
}
export function userFailed(username) {
  const k = String(username || '').toLowerCase();
  const a = userAttempts.get(k) || { n: 0, until: 0 };
  a.n++; if (a.n >= 10) { a.until = Date.now() + 5 * 60 * 1000; a.n = 0; }
  userAttempts.set(k, a);
}
export const userOk = (username) => userAttempts.delete(String(username || '').toLowerCase());

// Configuración inicial: desde la misma PC no hace falta código; desde otro equipo o desde internet sí.
export const isLocalRequest = (req) => /^(::1|127\.|::ffff:127\.)/.test(req.socket?.remoteAddress || '') && !req.headers['x-forwarded-for'];
const CODE_FILE = path.join(DATA_DIR, '.setup-code');
export function setupCode() {
  if (q.get('SELECT COUNT(*) n FROM users').n) return null;
  try { return fs.readFileSync(CODE_FILE, 'utf8').trim(); } catch { /* se crea */ }
  const code = crypto.randomBytes(4).toString('hex').toUpperCase();
  fs.writeFileSync(CODE_FILE, code + '\n', { mode: 0o600 });
  return code;
}
export const clearSetupCode = () => { try { fs.rmSync(CODE_FILE, { force: true }); } catch { /* nada */ } };
export const setupCodeOk = (req, given) => {
  if (isLocalRequest(req)) return true;
  const code = setupCode();
  return !!code && String(given || '').trim().toUpperCase() === code;
};
