// Cifrado de claves guardadas en la base (claves de IA). AES-256-GCM con una clave local
// guardada en data/clave-local.key (se crea sola la primera vez y nunca sale de la PC/servidor).
// Si se restaura una copia de la base en otra instalación, la clave de IA no se puede descifrar:
// el sistema lo avisa y alcanza con volver a pegarla en Configuración → Inteligencia artificial.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../db.js';

const KEY_FILE = path.join(DATA_DIR, 'clave-local.key');
const PREFIX = 'enc:v1:';
let key = null;

function localKey() {
  if (key) return key;
  try {
    const raw = fs.readFileSync(KEY_FILE, 'utf8').trim();
    if (/^[0-9a-f]{64}$/i.test(raw)) { key = Buffer.from(raw, 'hex'); return key; }
  } catch { /* no existe todavía */ }
  key = crypto.randomBytes(32);
  fs.writeFileSync(KEY_FILE, key.toString('hex'), { mode: 0o600 });
  return key;
}

export const isEncrypted = (v) => typeof v === 'string' && v.startsWith(PREFIX);

export function encrypt(plain) {
  const s = String(plain ?? '');
  if (!s) return '';
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', localKey(), iv);
  const data = Buffer.concat([c.update(s, 'utf8'), c.final()]);
  return PREFIX + Buffer.concat([iv, c.getAuthTag(), data]).toString('base64');
}

// Devuelve el texto plano; si el valor no está cifrado (versiones anteriores) lo devuelve tal cual.
// Si no se puede descifrar devuelve null.
export function decrypt(v) {
  if (!v) return '';
  if (!isEncrypted(v)) return String(v);
  try {
    const buf = Buffer.from(v.slice(PREFIX.length), 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', localKey(), buf.subarray(0, 12));
    d.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8');
  } catch { return null; }
}
