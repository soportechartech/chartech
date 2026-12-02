import nodemailer from 'nodemailer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSettings, esc, bad } from './util.js';

const LOGO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'img', 'logo-violeta.png');

export function emailConfigured() { const s = getSettings(); return !!(s.smtp_host && s.smtp_user && s.smtp_pass); }

export async function sendMail({ to, subject, text, buttonLabel, buttonUrl }) {
  const s = getSettings();
  if (!emailConfigured()) throw bad('El email no está configurado. Cargá los datos SMTP en Configuración → Email.');
  if (!to) throw bad('El cliente no tiene email cargado.');
  const transport = nodemailer.createTransport({
    host: s.smtp_host, port: Number(s.smtp_port) || 587, secure: !!s.smtp_secure,
    auth: { user: s.smtp_user, pass: s.smtp_pass },
  });
  const paragraphs = String(text || '').split('\n').map((l) => `<p style="margin:0 0 10px">${esc(l).replace(/\*(.+?)\*/g, '<b>$1</b>')}</p>`).join('');
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:Segoe UI,Arial,sans-serif;color:#18181b">
  <div style="max-width:560px;margin:24px auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #e4e4e7">
    <div style="background:#5B21B6;padding:20px 24px;color:#fff;display:flex;align-items:center">
      <img src="cid:logo" alt="" style="height:40px;margin-right:12px;background:#fff;border-radius:10px;padding:4px">
      <div><div style="font-size:20px;font-weight:700">${esc(s.business_name)}</div><div style="opacity:.85;font-size:13px">${esc(s.business_tagline || '')}</div></div>
    </div>
    <div style="padding:24px;font-size:15px;line-height:1.5">${paragraphs}
      ${buttonUrl ? `<p style="margin:22px 0"><a href="${esc(buttonUrl)}" style="background:#5B21B6;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:600;display:inline-block">${esc(buttonLabel || 'Ver mi orden')}</a></p>` : ''}
    </div>
    <div style="padding:16px 24px;background:#fafafa;color:#71717a;font-size:12px;border-top:1px solid #e4e4e7">
      ${esc(s.email_footer || '')}<br>${esc([s.address, s.phone, s.hours].filter(Boolean).join(' · '))}
    </div>
  </div></body></html>`;
  await transport.sendMail({
    from: s.smtp_from || `"${s.business_name}" <${s.smtp_user}>`, to, subject,
    text: `${text}\n\n${buttonUrl || ''}`, html,
    attachments: [{ filename: 'logo.png', path: LOGO, cid: 'logo' }],
  });
}
