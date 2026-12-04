import { Router } from 'express';
import { q } from '../db.js';
import { h, bad, getSettings } from '../util.js';
import { aiConfig, aiAllowed, aiReady } from '../ai/llm.js';
import { createSession, destroySession, hashPw, checkPw, permsOf, requireAuth, loginGuard, loginFailed, loginOk, ROLES } from '../auth.js';

const r = Router();
const PUBLIC_SETTINGS = ['business_name', 'business_tagline', 'phone', 'whatsapp', 'email', 'address', 'instagram', 'hours', 'public_url', 'wa_country',
  'default_warranty_days', 'budget_validity_days', 'checklist_items', 'checklist_items_tablet', 'checklist_items_notebook', 'checklist_items_pc', 'checklist_items_otro', 'payment_methods', 'income_categories', 'expense_categories',
  'part_categories', 'accessory_categories', 'variants', 'tpl_quote', 'tpl_appointment', 'tpl_budget',
  'payment_fees', 'device_warranty_new', 'device_warranty_used', 'device_stale_days', 'reservation_days'];

r.get('/status', h(() => ({ setup: !q.get('SELECT COUNT(*) n FROM users').n, business_name: getSettings().business_name })));

r.post('/setup', h((req, res) => {
  if (q.get('SELECT COUNT(*) n FROM users').n) throw bad('El sistema ya tiene usuarios');
  const { name, username, password } = req.body || {};
  if (!name || !username || !password || String(password).length < 6) throw bad('Completá nombre, usuario y una contraseña de al menos 6 caracteres');
  const id = q.run("INSERT INTO users(name,username,password_hash,role) VALUES(?,?,?,'admin')", name.trim(), username.trim(), hashPw(password)).lastInsertRowid;
  createSession(req, res, id);
  return { ok: true };
}));

r.post('/login', h((req, res) => {
  const { username, password } = req.body || {};
  const key = `${req.ip}|${String(username || '').toLowerCase()}`;
  loginGuard(key);
  const u = q.get('SELECT * FROM users WHERE username=? AND active=1', String(username || '').trim());
  if (!u || !checkPw(password || '', u.password_hash)) { loginFailed(key); throw bad('Usuario o contraseña incorrectos'); }
  loginOk(key);
  createSession(req, res, u.id);
  return { ok: true };
}));

r.post('/logout', h((req, res) => { destroySession(req, res); return { ok: true }; }));

r.get('/me', requireAuth, h((req) => {
  const all = getSettings();
  const settings = Object.fromEntries(PUBLIC_SETTINGS.map((k) => [k, all[k]]));
  return {
    user: { ...req.user, role_name: ROLES[req.user.role] }, perms: permsOf(req.user), settings,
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
  return { ok: true };
}));
export default r;
