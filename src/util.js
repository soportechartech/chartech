import os from 'node:os';
import crypto from 'node:crypto';
import { q } from './db.js';

// expose=true: el mensaje fue escrito para el usuario y se puede mostrar tal cual (también en errores 5xx)
export class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; this.expose = true; } }
export const bad = (msg) => new HttpError(400, msg);
export const notFound = (msg = 'No encontrado') => new HttpError(404, msg);

// Wraps a handler: returned values are sent as JSON, thrown errors go to the error handler.
export const h = (fn) => (req, res, next) => {
  try {
    const r = fn(req, res, next);
    if (r && typeof r.then === 'function') r.then((v) => { if (v !== undefined && !res.headersSent) res.json(v); }).catch(next);
    else if (r !== undefined && !res.headersSent) res.json(r);
  } catch (e) { next(e); }
};

export function randToken(n = 12) {
  const a = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return [...crypto.randomBytes(n)].map((x) => a[x % a.length]).join('');
}

export function getSettings() {
  const o = {};
  for (const r of q.all('SELECT key,value FROM settings')) { try { o[r.key] = JSON.parse(r.value); } catch { o[r.key] = r.value; } }
  return o;
}
export function setSetting(k, v) {
  q.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, JSON.stringify(v));
}

export const num = (v, d = 0) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : d; };
export const str = (v) => (v === undefined || v === null ? null : String(v).trim());
export const money = (n) => '$ ' + Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const fdate = (s) => { if (!s) return ''; const [y, m, d] = String(s).slice(0, 10).split('-'); return `${d}/${m}/${y}`; };
export const fdatetime = (s) => (s ? `${fdate(s)} ${String(s).slice(11, 16)}` : '');
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fill = (tpl, vars) => String(tpl || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m));

export function normalizePhone(phone, cc = '549') {
  let d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) d = d.slice(2);
  if (cc === '549') {
    if (d.startsWith('549')) d = d.slice(3);
    else if (d.startsWith('54')) d = d.slice(2);
    if (d.startsWith('0')) d = d.slice(1);
    // Quita el "15" móvil argentino tras el código de área de 2 (11), 3 o 4 dígitos (total 12 dígitos -> 10)
    if (d.length === 12) {
      if (d.startsWith('1115')) d = '11' + d.slice(4);
      else if (/^\d{3}15\d{7}$/.test(d)) d = d.slice(0, 3) + d.slice(5);
      else if (/^\d{4}15\d{6}$/.test(d)) d = d.slice(0, 4) + d.slice(6);
    }
    return '549' + d;
  }
  if (d.startsWith(cc)) return d;
  if (d.startsWith('0')) d = d.slice(1);
  return cc + d;
}
export function waLink(phone, text, cc) {
  const p = normalizePhone(phone, cc);
  return `https://api.whatsapp.com/send?phone=${p}&text=${encodeURIComponent(text)}`;
}
// IP de la red local (para que el link funcione en el WiFi del local aunque se use "localhost")
export function lanIp() {
  const all = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.'));
  return (all.find((i) => /^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(i.address)) || all[0])?.address || null;
}
export function publicUrl(req) {
  const s = getSettings();
  if (s.public_url) return s.public_url.replace(/\/+$/, '');
  const host = req.get('host') || 'localhost';
  const ip = /^(localhost|127\.|\[::1\])/.test(host) ? lanIp() : null;
  return `${req.protocol}://${ip ? host.replace(/^(localhost|127\.[\d.]+|\[::1\])/, ip) : host}`;
}
export const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || '';
export const notify = (message, link) => q.run('INSERT INTO notifications(message,link) VALUES(?,?)', message, link);

// ---------- Email: validación estricta de una única dirección ----------
// Acepta solo "usuario@dominio.tld" en ASCII (los dominios internacionales se cargan en formato xn--).
// Rechaza listas (coma/punto y coma), nombres con <>, comentarios (), comillas, grupos, espacios y saltos de línea:
// así ninguna dirección puede terminar enviándose a otro destinatario o dominio.
const LOCAL_RE = /^[A-Za-z0-9!#$%&*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&*+/=?^_`{|}~-]+)*$/;
const DOMAIN_RE = /^(?=.{4,253}$)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z][A-Za-z0-9-]{0,61}[A-Za-z0-9]$/;
export function isEmail(v) {
  if (typeof v !== 'string' || v.length > 254) return false;
  const at = v.lastIndexOf('@');
  if (at < 1 || v.indexOf('@') !== at) return false;
  const local = v.slice(0, at); const domain = v.slice(at + 1);
  return local.length <= 64 && LOCAL_RE.test(local) && DOMAIN_RE.test(domain);
}
// Para formularios: '' → null; inválido → error 400; válido → dirección con el dominio en minúsculas.
export function cleanEmail(v, label = 'El email') {
  const s = String(v ?? '').trim();
  if (!s) return null;
  if (!isEmail(s)) throw bad(`${label} no es válido. Cargá una sola dirección, por ejemplo nombre@gmail.com`);
  const at = s.lastIndexOf('@');
  return s.slice(0, at) + '@' + s.slice(at + 1).toLowerCase();
}
// Texto para encabezados (asunto, nombre del remitente): sin saltos de línea ni caracteres de control.
export function cleanHeader(v, max = 200) {
  return String(v ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, max);
}
