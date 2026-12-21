import { Router } from 'express';
import { q } from '../db.js';
import { h, bad, getSettings } from '../util.js';
import { aiConfig, aiAllowed, aiReady } from '../ai/llm.js';
import { createSession, destroySession, revokeOtherSessions, hashPw, checkPw, permsOf, requireAuth, loginGuard, loginFailed, loginOk, ROLES, IDLE_MINUTES } from '../auth.js';

const r = Router();
const PUBLIC_SETTINGS = ['business_name', 'business_tagline', 'phone', 'whatsapp', 'email', 'address', 'instagram', 'hours', 'public_url', 'wa_country',
  'default_warranty_days', 'budget_validity_days', 'checklist_items', 'checklist_items_tablet', 'checklist_items_notebook', 'checklist_items_pc', 'checklist_items_otro', 'payment_methods', 'income_categories', 'expense_categories',
  'part_categories', 'accessory_categories', 'variants', 'tpl_quote', 'tpl_appointment', 'tpl_budget',
  'payment_fees', 'device_warranty_new', 'device_warranty_used', 'device_stale_days', 'reservation_days',
  'ticket_width', 'label_size'];

r.get('/status', h(() => ({ setup: !q.get('SELECT COUNT(*) n FROM users').n, business_name: getSettings().business_name })));

// La primera cuenta (administrador) solo se puede crear desde la misma PC o la red del local,
// nunca a través de un túnel público (Tailscale Funnel, Cloudflare Tunnel, etc.).
const PRIVATE_IP = /^(::1|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|169\.254\.|fe80:|f[cd][0-9a-f]{2}:)/i;
const cleanIp = (ip) => String(ip || '').replace(/^::ffff:/, '');
function setupAllowed(req) {
  if (process.env.ALLOW_REMOTE_SETUP === '1') return true;
  if (req.get('tailscale-funnel-request') || req.get('cf-connecting-ip') || req.get('cf-ray')) return false;
  const hops = [req.socket.remoteAddress, ...String(req.get('x-forwarded-for') || '').split(',')].map((x) => cleanIp(x.trim())).filter(Boolean);
  if (!hops.every((ip) => PRIVATE_IP.test(ip))) return false;
  const host = String(req.hostname || '').toLowerCase();
  return host === 'localhost' || PRIVATE_IP.test(host) || /^[a-z0-9-]+$/.test(host) || host.endsWith('.local') || host.endsWith('.lan');
}
r.post('/setup', h((req, res) => {
  if (q.get('SELECT COUNT(*) n FROM users').n) throw bad('El sistema ya tiene usuarios');
  if (!setupAllowed(req)) throw bad('Por seguridad, la primera cuenta se crea desde la PC del local (abrí http://localhost:3000) o desde la red wifi del local, no desde internet.');
  const { name, username, password } = req.body || {};
  if (!name || !username || !password || String(password).length < 6) throw bad('Completá nombre, usuario y una contraseña de al menos 6 caracteres');
  const id = q.run("INSERT INTO users(name,username,password_hash,role) VALUES(?,?,?,'admin')", name.trim(), username.trim(), hashPw(password)).lastInsertRowid;
  createSession(req, res, id);
  return { ok: true };
}));

r.post('/login', h((req, res) => {
  const { username, password } = req.body || {};
  const name = String(username || '').trim().toLowerCase();
  // Dos límites: por IP+usuario (5 intentos → 5 min) y por usuario solo (10 intentos → 15 min).
  // El segundo no depende de la IP, así que no se puede saltear inventando X-Forwarded-For detrás de un túnel.
  const key = `${req.ip}|${name}`; const userKey = `user|${name}`;
  loginGuard(key); loginGuard(userKey);
  const u = q.get('SELECT * FROM users WHERE username=? AND active=1', String(username || '').trim());
  if (!u || !checkPw(password || '', u.password_hash)) { loginFailed(key); loginFailed(userKey, 10, 15); throw bad('Usuario o contraseña incorrectos'); }
  loginOk(key); loginOk(userKey);
  createSession(req, res, u.id);
  return { ok: true };
}));

r.post('/logout', h((req, res) => { destroySession(req, res); return { ok: true }; }));

r.get('/me', requireAuth, h((req) => {
  const all = getSettings();
  const settings = Object.fromEntries(PUBLIC_SETTINGS.map((k) => [k, all[k]]));
  return {
    user: { ...req.user, role_name: ROLES[req.user.role] }, perms: permsOf(req.user), settings, session_idle_minutes: IDLE_MINUTES,
    statuses: q.all('SELECT id,name,color,sort,kind FROM statuses ORDER BY sort'),
    users: q.all('SELECT id,name,role FROM users WHERE active=1 ORDER BY name'),
    ai: (() => { const c = aiConfig(); return { ready: aiReady(c), allowed: aiAllowed(req.user, c), provider: c.provider, provider_label: c.providerLabel, vision: c.vision }; })(),
  };
}));

r.post('/password', requireAuth, h((req) => {
  const { current, password } = req.body || {};
  const u = q.get('SELECT * FROM users WHERE id=?', req.user.id);
  if (!checkPw(current || '', u.password_hash)) throw bad('La contraseña actual no es correcta');
  if (!password || String(password).length < 6) throw bad('La nueva contraseña debe tener al menos 6 caracteres');
  q.run('UPDATE users SET password_hash=? WHERE id=?', hashPw(password), u.id);
  revokeOtherSessions(req, u.id);
  return { ok: true };
}));
export default r;
