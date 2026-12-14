// Vendedores: personas a las que el taller les compra equipos usados (particulares).
// Agenda separada de Clientes: no aparecen en clientes, órdenes ni cuentas corrientes.
// Solo el nombre es obligatorio; DNI y teléfono son opcionales pero recomendados para la trazabilidad del IMEI.
import { Router } from 'express';
import { q } from '../db.js';
import { h, bad, str } from '../util.js';
import { perm } from '../auth.js';

const r = Router();
const FIELDS = ['name', 'dni', 'phone', 'email', 'address', 'notes'];
const clean = (b) => {
  const o = Object.fromEntries(FIELDS.map((k) => [k, str(b[k]) || null]));
  if (o.dni) o.dni = o.dni.replace(/[.\s]/g, '');
  return o;
};
const exists = (id) => q.get('SELECT * FROM sellers WHERE id=?', id);

// Crea un vendedor (o reutiliza uno con el mismo DNI). Lo usa también el ingreso de equipos.
export function createSeller(b) {
  const s = clean(b || {});
  if (!s.name) throw bad('Falta el nombre del vendedor');
  if (s.dni) { const dup = q.get('SELECT * FROM sellers WHERE dni=?', s.dni); if (dup) return dup; }
  const id = q.run(`INSERT INTO sellers(${FIELDS.join(',')}) VALUES(${FIELDS.map(() => '?').join(',')})`, ...FIELDS.map((k) => s[k])).lastInsertRowid;
  return exists(id);
}

r.get('/', perm('devices.edit'), h((req) => {
  const t = str(req.query.q); const limit = Math.min(Number(req.query.limit) || 200, 500);
  const where = t ? 'WHERE s.name LIKE ? OR s.dni LIKE ? OR s.phone LIKE ?' : '';
  const p = t ? [`%${t}%`, `%${t.replace(/[.\s]/g, '')}%`, `%${t}%`] : [];
  return q.all(`SELECT s.*, (SELECT COUNT(*) FROM devices d WHERE d.seller_id=s.id AND d.deleted_at IS NULL) devices_count
    FROM sellers s ${where} ORDER BY s.name COLLATE NOCASE LIMIT ${limit}`, ...p);
}));
r.get('/:id', perm('devices.edit'), h((req) => {
  const s = exists(req.params.id); if (!s) throw Object.assign(new Error('Vendedor inexistente'), { status: 404, expose: true });
  s.devices = q.all(`SELECT d.id, d.code, d.type, d.brand, d.model, d.storage, d.imei, d.status, d.created_at,
      (SELECT amount FROM device_costs c WHERE c.device_id=d.id AND c.kind='compra' AND c.voided_at IS NULL LIMIT 1) purchase_cost
    FROM devices d WHERE d.seller_id=? AND d.deleted_at IS NULL ORDER BY d.id DESC`, s.id);
  return s;
}));
r.post('/', perm('devices.edit'), h((req) => createSeller(req.body)));
r.put('/:id', perm('devices.edit'), h((req) => {
  if (!exists(req.params.id)) throw bad('Vendedor inexistente');
  const s = clean(req.body || {});
  if (!s.name) throw bad('Falta el nombre del vendedor');
  q.run(`UPDATE sellers SET ${FIELDS.map((k) => `${k}=?`).join(',')}, updated_at=datetime('now','localtime') WHERE id=?`, ...FIELDS.map((k) => s[k]), req.params.id);
  return exists(req.params.id);
}));
r.delete('/:id', perm('devices.edit'), h((req) => {
  if (q.get('SELECT 1 FROM devices WHERE seller_id=?', req.params.id)) throw bad('No se puede borrar: tiene equipos comprados registrados');
  q.run('DELETE FROM sellers WHERE id=?', req.params.id);
  return { ok: true };
}));
export default r;
