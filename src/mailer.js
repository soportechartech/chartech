// Envío de emails con Nodemailer (SMTP).
// Seguridad (actualización 1.2):
//  - Nodemailer 10.6.3 (las versiones <= 10.1.3 tienen vulnerabilidades conocidas en el análisis de direcciones,
//    inyección de encabezados/comandos SMTP y denegación de servicio).
//  - Un solo destinatario por mensaje, validado estrictamente (src/util.js → isEmail).
//  - Remitente como objeto { name, address } y asunto sin saltos de línea.
//  - STARTTLS obligatorio en el puerto 587: la contraseña nunca viaja sin cifrar.
//  - Límite de envíos para evitar abuso de la cuenta de correo.
//  - Errores genéricos al navegador y registros sin datos sensibles.
//  - Credenciales SMTP opcionales en config.env (SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, SMTP_FROM),
//    que tienen prioridad sobre las guardadas en Configuración → Email.
import nodemailer from 'nodemailer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSettings, setSetting, esc, bad, isEmail, cleanHeader, HttpError } from './util.js';
import { encrypt, decrypt, isEncrypted } from './ai/secret.js';
import { take } from './ratelimit.js';

const LOGO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'img', 'logo-violeta.png');
let logoBuf = null;
const logo = () => (logoBuf ??= fs.readFileSync(LOGO));

// Límites de envío (en memoria; se reinician al reiniciar el servicio)
export const MAIL_LIMITS = {
  perRecipient: { limit: 5, windowMs: 10 * 60_000 }, // mismo destinatario: 5 cada 10 minutos
  perUser: { limit: 30, windowMs: 60 * 60_000 }, // cada usuario: 30 por hora
  global: { limit: 120, windowMs: 60 * 60_000 }, // todo el sistema: 120 por hora
};

const ENV_KEYS = { smtp_host: 'SMTP_HOST', smtp_port: 'SMTP_PORT', smtp_secure: 'SMTP_SECURE', smtp_user: 'SMTP_USER', smtp_pass: 'SMTP_PASS', smtp_from: 'SMTP_FROM' };
export const smtpFromEnv = () => Object.values(ENV_KEYS).some((k) => process.env[k]);

// Cifra la contraseña SMTP si quedó en texto plano de versiones anteriores
try {
  const curPass = getSettings().smtp_pass;
  if (curPass && typeof curPass === 'string' && !isEncrypted(curPass)) setSetting('smtp_pass', encrypt(curPass));
} catch (e) { console.error('No se pudo cifrar la contraseña SMTP:', e.message); }

export function mailConfig() {
  const s = getSettings();
  const dbPass = s.smtp_pass ? (decrypt(s.smtp_pass) || '') : '';
  const c = { host: s.smtp_host, port: s.smtp_port, secure: s.smtp_secure, user: s.smtp_user, pass: dbPass, from: s.smtp_from, business: s.business_name };
  for (const [k, env] of Object.entries(ENV_KEYS)) {
    const v = process.env[env];
    if (v === undefined || v === '') continue;
    const key = k.replace('smtp_', '');
    c[key] = key === 'secure' ? ['1', 'true', 'si', 'sí', 'yes'].includes(v.toLowerCase()) : v;
  }
  c.host = String(c.host || '').trim(); c.user = String(c.user || '').trim();
  c.port = Number(c.port) || (c.secure ? 465 : 587);
  return c;
}

export function emailConfigured() { const c = mailConfig(); return !!(c.host && c.user && c.pass); }

// "Nombre <correo@dominio>" o "correo@dominio" → { name, address }
function parseFrom(c) {
  const raw = String(c.from || '').trim();
  let name = c.business || 'CharTech'; let address = c.user;
  if (raw) {
    const m = /^\s*"?([^"<>]*?)"?\s*<([^<>\s]+)>\s*$/.exec(raw);
    if (m) { name = m[1] || name; address = m[2]; } else address = raw;
  }
  if (!isEmail(address)) throw bad('El remitente configurado en Configuración → Email no es una dirección válida.');
  return { name: cleanHeader(name, 100) || 'CharTech', address };
}

function friendlyError(e) {
  const code = e?.code || '';
  if (code === 'EAUTH') return 'El servidor de correo rechazó el usuario o la contraseña. Revisá la contraseña de aplicación en Configuración → Email.';
  if (code === 'ETLS' || /STARTTLS/i.test(e?.message || '')) return 'El servidor de correo no ofrece una conexión cifrada (STARTTLS). Por seguridad no se envió la contraseña. Revisá el servidor y el puerto (587 o 465).';
  if (['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS', 'ECONNREFUSED'].includes(code)) return 'No se pudo conectar con el servidor de correo. Revisá el servidor, el puerto y la conexión a internet.';
  if (code === 'EENVELOPE') return 'El servidor de correo rechazó el destinatario o el remitente.';
  if (code === 'EMESSAGE') return 'El servidor de correo rechazó el mensaje.';
  return 'No se pudo enviar el email. Revisá la configuración en Configuración → Email.';
}

export async function sendMail({ to, subject, text, buttonLabel, buttonUrl, by = 'sistema' }) {
  if (!emailConfigured()) throw bad('El email no está configurado. Cargá los datos SMTP en Configuración → Email.');
  const dest = String(to ?? '').trim();
  if (!dest) throw bad('El cliente no tiene email cargado.');
  if (!isEmail(dest)) throw bad('La dirección de email no es válida. Debe ser una sola dirección, por ejemplo nombre@gmail.com');
  const c = mailConfig();
  const from = parseFrom(c);
  const s = getSettings();
  const body = String(text ?? '').slice(0, 5000);
  const link = buttonUrl && /^https?:\/\//i.test(String(buttonUrl)) ? String(buttonUrl) : '';

  const lim = MAIL_LIMITS;
  if (!take([
    { key: `mail:to:${dest.toLowerCase()}`, ...lim.perRecipient },
    { key: `mail:user:${by}`, ...lim.perUser },
    { key: 'mail:global', ...lim.global },
  ])) throw new HttpError(429, 'Se alcanzó el límite de envío de emails. Esperá unos minutos antes de volver a enviar.');

  const transport = nodemailer.createTransport({
    host: c.host, port: c.port, secure: !!c.secure,
    requireTLS: !c.secure && process.env.SMTP_ALLOW_INSECURE !== '1', // STARTTLS obligatorio salvo excepción explícita en config.env
    auth: { user: c.user, pass: c.pass },
    tls: { minVersion: 'TLSv1.2' },
    connectionTimeout: 15_000, greetingTimeout: 10_000, socketTimeout: 30_000,
    disableFileAccess: true, disableUrlAccess: true, // nada del mensaje puede leer archivos ni URLs
    logger: false, debug: false,
  });
  const paragraphs = body.split('\n').map((l) => `<p style="margin:0 0 10px">${esc(l).replace(/\*(.+?)\*/g, '<b>$1</b>')}</p>`).join('');
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:Segoe UI,Arial,sans-serif;color:#18181b">
  <div style="max-width:560px;margin:24px auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #e4e4e7">
    <div style="background:#5B21B6;padding:20px 24px;color:#fff;display:flex;align-items:center">
      <img src="cid:logo" alt="" style="height:40px;margin-right:12px;background:#fff;border-radius:10px;padding:4px">
      <div><div style="font-size:20px;font-weight:700">${esc(s.business_name)}</div><div style="opacity:.85;font-size:13px">${esc(s.business_tagline || '')}</div></div>
    </div>
    <div style="padding:24px;font-size:15px;line-height:1.5">${paragraphs}
      ${link ? `<p style="margin:22px 0"><a href="${esc(link)}" style="background:#5B21B6;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:600;display:inline-block">${esc(buttonLabel || 'Ver mi orden')}</a></p>` : ''}
    </div>
    <div style="padding:16px 24px;background:#fafafa;color:#71717a;font-size:12px;border-top:1px solid #e4e4e7">
      ${esc(s.email_footer || '')}<br>${esc([s.address, s.phone, s.hours].filter(Boolean).join(' · '))}
    </div>
  </div></body></html>`;
  try {
    await transport.sendMail({
      from, to: [{ name: '', address: dest }], subject: cleanHeader(subject, 200) || 'Mensaje',
      text: `${body}\n\n${link}`.trim(), html,
      attachments: [{ filename: 'logo.png', content: logo(), contentType: 'image/png', cid: 'logo' }],
    });
  } catch (e) {
    // Solo el código del error: nunca la respuesta completa del servidor ni datos de autenticación
    console.error(`[email] Falló el envío (código ${e?.code || 'desconocido'}${e?.responseCode ? `, SMTP ${e.responseCode}` : ''})`);
    throw new HttpError(502, friendlyError(e));
  } finally { transport.close(); }
}

