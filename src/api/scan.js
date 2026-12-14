// Lectura de códigos de barras (lector USB, cámara o tipeado): identifica órdenes, productos y equipos.
// Respeta los permisos de cada rol; los costos los quita el middleware hideCosts.
import { Router } from 'express';
import { q } from '../db.js';
import { h, bad } from '../util.js';
import { can } from '../auth.js';
import { svg, normalizeScan, ORDER_CODE_RE } from '../barcode.js';

const r = Router();
const hasTable = (t) => !!q.get("SELECT 1 x FROM sqlite_master WHERE type='table' AND name=?", t);

// Variantes equivalentes de un mismo código (UPC-A de 12 dígitos = EAN-13 con 0 adelante)
function variants(code) {
  const v = new Set([code]);
  if (/^\d{12}$/.test(code)) v.add('0' + code);
  if (/^0\d{12}$/.test(code)) v.add(code.slice(1));
  return [...v];
}

export function lookup(code, user) {
  const matches = [];
  const vs = variants(code); const ph = vs.map(() => '?').join(',');
  if (can(user, 'orders')) {
    const byCode = ORDER_CODE_RE.test(code) ? q.all(`SELECT o.id,o.code,o.brand,o.model,o.imei,s.name status_name,s.kind status_kind FROM orders o LEFT JOIN statuses s ON s.id=o.status_id WHERE upper(o.code)=?`, code.toUpperCase()) : [];
    // IMEI de equipos en reparación (solo órdenes no entregadas)
    const byImei = /^\d{14,16}$/.test(code) ? q.all(`SELECT o.id,o.code,o.brand,o.model,o.imei,s.name status_name,s.kind status_kind FROM orders o LEFT JOIN statuses s ON s.id=o.status_id WHERE o.imei=? AND s.kind NOT IN ('delivered','cancelled') ORDER BY o.id DESC LIMIT 5`, code) : [];
    for (const o of [...byCode, ...byImei]) {
      if (matches.some((m) => m.type === 'order' && m.id === o.id)) continue;
      matches.push({ type: 'order', id: o.id, title: `Orden ${o.code}`, subtitle: `${o.brand || ''} ${o.model || ''} · ${o.status_name || ''}`.trim(), url: `#/ordenes/${o.id}`, by: byCode.includes(o) ? 'código' : 'IMEI' });
    }
  }
  if (can(user, 'stock.view')) {
    const rows = q.all(`SELECT id,kind,name,code,barcode,sku,price,stock,location FROM products WHERE active=1 AND (code IN (${ph}) OR barcode IN (${ph}) OR sku IN (${ph}) COLLATE NOCASE) LIMIT 10`, ...vs, ...vs, ...vs);
    for (const p of rows) matches.push({ type: 'product', id: p.id, kind: p.kind, title: p.name, subtitle: `${p.kind === 'accesorio' ? 'Accesorio' : 'Repuesto'} · stock ${p.stock}${p.location ? ` · ${p.location}` : ''}`, price: p.price, stock: p.stock, code: p.code, barcode: p.barcode, url: `#/${p.kind === 'accesorio' ? 'accesorios' : 'repuestos'}?q=${encodeURIComponent(p.code)}`, by: p.code === code ? 'código interno' : p.barcode && vs.includes(p.barcode) ? 'código de fábrica' : 'SKU' });
  }
  if (hasTable('devices') && can(user, 'devices.view')) {
    const rows = q.all(`SELECT id,code,barcode,type,brand,model,imei,serial,status,price FROM devices WHERE deleted_at IS NULL AND (code IN (${ph}) OR barcode IN (${ph}) OR imei IN (${ph}) OR imei2 IN (${ph}) OR serial IN (${ph}) COLLATE NOCASE) ORDER BY (status='vendido'), id DESC LIMIT 10`, ...vs, ...vs, ...vs, ...vs, ...vs);
    for (const d of rows) matches.push({ type: 'device', id: d.id, title: `${d.brand} ${d.model}`, subtitle: `Equipo en venta · ${d.status}`, price: d.price, status: d.status, code: d.code, url: `#/equipos/${d.id}`, by: d.code === code || d.barcode === code ? 'código' : d.serial === code ? 'número de serie' : 'IMEI' });
  }
  return matches;
}

r.get('/scan', h((req) => {
  const code = normalizeScan(req.query.code);
  if (code.length < 2) throw bad('Código vacío');
  return { code, matches: lookup(code, req.user) };
}));

// Imagen SVG del código (para mostrar en pantalla y en etiquetas)
r.get('/barcode.svg', (req, res, next) => {
  try {
    const text = normalizeScan(req.query.text);
    if (!text) throw bad('Falta el texto');
    const out = svg(text, { format: ['ean13', 'ean8', 'upca', 'code128'].includes(req.query.format) ? req.query.format : 'auto', height: Math.min(Math.max(Number(req.query.h) || 50, 10), 200), showText: req.query.text_off !== '1' });
    res.type('image/svg+xml').set('Cache-Control', 'private, max-age=86400').send(out);
  } catch (e) { next(e.status ? e : bad(e.message)); }
});

export default r;
