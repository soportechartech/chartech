// Códigos de barras: generación de códigos internos (EAN-13 con prefijo de uso interno 20/21) y búsqueda por código
import { q } from './db.js';

export function ean13Check(d12) {
  let s = 0;
  for (let i = 0; i < 12; i++) s += Number(d12[i]) * (i % 2 ? 3 : 1);
  return String((10 - (s % 10)) % 10);
}
export const isEan13 = (c) => /^\d{13}$/.test(c) && ean13Check(c.slice(0, 12)) === c[12];

// Prefijos 20-29 de GS1: reservados para uso interno del comercio (no chocan con códigos de fábrica)
const PREFIX = { product: '20', device: '21' };
export function internalCode(type, id) {
  const d12 = PREFIX[type] + String(id).padStart(10, '0');
  return d12 + ean13Check(d12);
}

const clean = (c) => String(c || '').trim();

// ¿Ya lo usa otro producto o equipo?
export function barcodeOwner(code, except = {}) {
  const c = clean(code);
  if (!c) return null;
  const p = q.get('SELECT id,name FROM products WHERE active=1 AND barcode=? AND id<>?', c, except.product || 0);
  if (p) return `el producto “${p.name}”`;
  const d = q.get("SELECT id,code,brand,model FROM devices WHERE barcode=? AND id<>? AND status<>'baja'", c, except.device || 0);
  if (d) return `el equipo ${d.code} (${[d.brand, d.model].filter(Boolean).join(' ')})`;
  return null;
}

// Busca qué es un código escaneado
export function lookupCode(code) {
  const c = clean(code);
  if (!c) return null;
  let r = q.get('SELECT id,kind,name,price,stock FROM products WHERE active=1 AND (barcode=? OR (sku=? AND sku<>\'\')) LIMIT 1', c, c);
  if (r) return { type: 'product', id: r.id, kind: r.kind, name: r.name, price: r.price, stock: r.stock };
  r = q.get("SELECT id,code,brand,model,price,status FROM devices WHERE (barcode=? OR code=? OR imei=? OR imei2=? OR serial=?) AND status<>'baja' ORDER BY (status='vendido') LIMIT 1", c, c.toUpperCase(), c, c, c);
  if (r) return { type: 'device', id: r.id, code: r.code, name: [r.brand, r.model].filter(Boolean).join(' '), price: r.price, status: r.status };
  r = q.get('SELECT id,code,brand,model FROM orders WHERE code=? LIMIT 1', c.toUpperCase());
  if (r) return { type: 'order', id: r.id, code: r.code, name: [r.brand, r.model].filter(Boolean).join(' ') };
  return null;
}
