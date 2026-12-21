// Equipos en venta: celulares, notebooks, PC y tablets.
// Ingreso (proveedor, particular, permuta o abandonado), libro de costos (compra, repuestos de stock,
// mano de obra, servicios), fotos, reservas con seña, venta atómica con caja y garantía, y reportes.
// Los costos y la ganancia solo los ve el administrador (el middleware hideCosts los quita para el resto).
import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { q, tx, UPLOADS_DIR } from '../db.js';
import { h, bad, num, str, getSettings, randToken } from '../util.js';
import { perm, can, seesCosts } from '../auth.js';
import { cleanBarcode, internalCode } from '../barcode.js';
import { rememberDevice } from '../device-catalog.js';
import { createSeller } from './sellers.js';

const r = Router();
export const TYPES = ['celular', 'notebook', 'pc', 'tablet', 'otro'];
export const CONDITIONS = ['nuevo', 'usado', 'reacondicionado'];
export const ORIGINS = ['proveedor', 'particular', 'permuta', 'abandonado'];
export const STATUSES = ['preparacion', 'disponible', 'reservado', 'vendido', 'baja'];
const COST_KINDS = ['compra', 'repuesto', 'mano_obra', 'servicio', 'otro'];
const SPEC_KEYS = ['cpu', 'gpu', 'screen', 'disk_type', 'os', 'battery_cycles', 'keyboard', 'charger', 'other'];
const conflict = (msg) => Object.assign(new Error(msg), { status: 409, expose: true });
const money2 = (n) => Math.round(num(n) * 100) / 100;
const cleanImei = (v) => { const s = String(v ?? '').replace(/\D/g, ''); if (!s) return null; if (s.length < 14 || s.length > 16) throw bad('El IMEI debe tener 15 dígitos'); return s; };
const label = (d) => `${d.brand} ${d.model}${d.storage ? ` ${d.storage}` : ''}`;

function totals(d) {
  const c = q.get("SELECT COALESCE(SUM(amount),0) total, COALESCE(SUM(CASE WHEN kind='compra' THEN amount END),0) purchase, SUM(CASE WHEN amount IS NULL THEN 1 ELSE 0 END) pending FROM device_costs WHERE device_id=? AND voided_at IS NULL", d.id);
  d.total_cost = money2(c.total); d.purchase_cost = money2(c.purchase); d.pending_costs = c.pending || 0;
  const price = d.status === 'vendido' ? num(d.sold_price) : num(d.price);
  d.profit = money2(price - d.total_cost - num(d.fee_absorbed));
  d.margin = price > 0 ? Math.round((d.profit / price) * 1000) / 10 : null;
  d.days_in_stock = Math.max(0, Math.floor((Date.parse(d.sold_at || new Date().toISOString()) - Date.parse(d.created_at.replace(' ', 'T'))) / 86400000));
  return d;
}
function getDevice(id) {
  const d = q.get('SELECT * FROM devices WHERE id=? AND deleted_at IS NULL', id);
  if (!d) throw Object.assign(new Error('Equipo no encontrado'), { status: 404, expose: true });
  return d;
}
const specsOf = (b) => { const o = {}; for (const k of SPEC_KEYS) if (str(b?.[k])) o[k] = str(b[k]).slice(0, 200); return JSON.stringify(o); };

// IMEI / serie: no puede repetirse entre equipos no vendidos; código de barras único en todo el sistema
function checkUnique(d, id = null) {
  for (const [col, val] of [['imei', d.imei], ['imei', d.imei2], ['imei2', d.imei], ['serial', d.serial]]) {
    if (!val) continue;
    const ex = q.get(`SELECT id, code, brand, model FROM devices WHERE ${col}=? AND id IS NOT ? AND deleted_at IS NULL AND status NOT IN ('vendido','baja')`, val, id);
    if (ex) throw conflict(`Ya hay un equipo en venta con ese ${col === 'serial' ? 'número de serie' : 'IMEI'}: ${ex.code} ${ex.brand} ${ex.model}`);
  }
  if (d.barcode) {
    const p = q.get('SELECT name FROM products WHERE active=1 AND (barcode=? OR code=?)', d.barcode, d.barcode);
    const e = q.get('SELECT code FROM devices WHERE deleted_at IS NULL AND (barcode=? OR code=?) AND id IS NOT ?', d.barcode, d.barcode, id);
    if (p || e) throw conflict(`Ese código de barras ya está asignado a ${p ? `"${p.name}"` : e.code}`);
  }
}
function fieldsFrom(b, cur = {}) {
  const pick = (k, f = str) => (k in b ? f(b[k]) : cur[k] ?? null);
  const d = {
    type: TYPES.includes(b.type) ? b.type : cur.type || 'celular',
    condition: CONDITIONS.includes(b.condition) ? b.condition : cur.condition || 'usado',
    brand: pick('brand'), model: pick('model'), color: pick('color'), storage: pick('storage'), ram: pick('ram'),
    battery_health: 'battery_health' in b ? (b.battery_health === '' || b.battery_health == null ? null : Math.min(100, Math.max(0, Math.round(num(b.battery_health))))) : cur.battery_health ?? null,
    imei: pick('imei', cleanImei), imei2: pick('imei2', cleanImei), serial: pick('serial', (v) => (str(v) ? str(v).toUpperCase().slice(0, 60) : null)),
    barcode: pick('barcode', cleanBarcode), specs: 'specs' in b ? specsOf(b.specs) : cur.specs ?? '{}',
    includes: pick('includes'), cosmetic: pick('cosmetic'), notes: pick('notes'), public_description: pick('public_description'),
    price: 'price' in b ? money2(b.price) : cur.price ?? 0,
    warranty_days: 'warranty_days' in b ? (b.warranty_days === '' || b.warranty_days == null ? null : Math.max(0, Math.round(num(b.warranty_days)))) : cur.warranty_days ?? null,
    published: 'published' in b ? (b.published ? 1 : 0) : cur.published ?? 1,
  };
  if (!d.brand || !d.model) throw bad('Completá marca y modelo');
  if (d.price < 0) throw bad('El precio no puede ser negativo');
  return d;
}
const warrantyDays = (d) => d.warranty_days ?? (d.condition === 'nuevo' ? num(getSettings().device_warranty_new, 180) : num(getSettings().device_warranty_used, 90));

// ---------- Listado ----------
r.get('/', perm('devices.view'), h((req) => {
  const where = ['d.deleted_at IS NULL']; const p = [];
  const st = req.query.status || 'stock';
  if (st === 'stock') where.push("d.status IN ('preparacion','disponible','reservado')");
  else if (st !== 'todos') { where.push('d.status=?'); p.push(st); }
  if (req.query.type) { where.push('d.type=?'); p.push(req.query.type); }
  if (req.query.q) { where.push("(d.code || ' ' || d.brand || ' ' || d.model || ' ' || COALESCE(d.imei,'') || ' ' || COALESCE(d.serial,'') || ' ' || COALESCE(d.color,'')) LIKE ?"); p.push(`%${req.query.q}%`); }
  const stale = num(getSettings().device_stale_days, 60);
  return q.all(`SELECT d.*, (SELECT filename FROM device_photos WHERE device_id=d.id ORDER BY sort, id LIMIT 1) photo, c.name customer_name,
      (SELECT c2.name FROM device_reservations r JOIN customers c2 ON c2.id=r.customer_id WHERE r.device_id=d.id AND r.status='activa') reserved_by
    FROM devices d LEFT JOIN customers c ON c.id=d.customer_id WHERE ${where.join(' AND ')} ORDER BY d.id DESC LIMIT 1000`, ...p)
    .map((d) => { totals(d); d.stale = d.status !== 'vendido' && d.days_in_stock >= stale; d.imei_tail = d.imei ? d.imei.slice(-4) : null; return d; });
}));

// ---------- Ficha ----------
r.get('/:id(\\d+)', perm('devices.view'), h((req) => {
  const d = totals(getDevice(req.params.id));
  try { d.specs = JSON.parse(d.specs || '{}'); } catch { d.specs = {}; }
  d.photos = q.all('SELECT id, filename FROM device_photos WHERE device_id=? ORDER BY sort, id', d.id);
  d.costs = q.all(`SELECT k.id, k.kind, k.description, k.amount AS cost, k.qty, k.product_id, k.created_at, k.voided_at, k.void_reason, u.name user_name, p.name product_name, p.code product_code
    FROM device_costs k LEFT JOIN users u ON u.id=k.created_by LEFT JOIN products p ON p.id=k.product_id WHERE k.device_id=? ORDER BY k.id`, d.id);
  d.reservation = q.get(`SELECT r.*, c.name customer_name, c.phone customer_phone FROM device_reservations r JOIN customers c ON c.id=r.customer_id WHERE r.device_id=? AND r.status='activa'`, d.id) || null;
  d.supplier_name = d.supplier_id ? q.get('SELECT name FROM suppliers WHERE id=?', d.supplier_id)?.name : null;
  const sel = d.seller_id ? q.get('SELECT id, name, dni, phone FROM sellers WHERE id=?', d.seller_id) : null;
  d.seller_name = sel ? sel.name : d.seller_customer_id ? q.get('SELECT name FROM customers WHERE id=?', d.seller_customer_id)?.name : null;
  d.seller = sel;
  d.customer_name = d.customer_id ? q.get('SELECT name FROM customers WHERE id=?', d.customer_id)?.name : null;
  d.order_code = d.order_id ? q.get('SELECT code FROM orders WHERE id=?', d.order_id)?.code : null;
  d.warranty_days_effective = warrantyDays(d);
  if (!can(req.user, 'devices.edit') && !can(req.user, 'devices.sell')) { delete d.seller_customer_id; delete d.seller_id; d.seller = null; d.seller_name = d.seller_name ? '(particular)' : null; }
  else if (!can(req.user, 'devices.edit')) d.seller = d.seller ? { id: d.seller.id, name: d.seller.name } : null;
  return d;
}));

// ---------- Ingreso (solo administrador: registra el precio de compra) ----------
r.post('/', perm('devices.edit'), h((req) => {
  const b = req.body || {};
  const d = fieldsFrom(b);
  const origin = ORIGINS.includes(b.origin) ? b.origin : 'proveedor';
  const cost = money2(b.purchase_cost);
  if (cost < 0) throw bad('El precio de compra no puede ser negativo');
  let orderId = null;
  if (origin === 'abandonado') {
    const o = b.order_id ? q.get('SELECT id, code FROM orders WHERE id=? OR upper(code)=upper(?)', b.order_id, String(b.order_id)) : null;
    if (!o) throw bad('Indicá la orden del equipo abandonado (por ejemplo CT-00012)');
    if (q.get('SELECT code FROM devices WHERE order_id=? AND deleted_at IS NULL', o.id)) throw conflict(`La orden ${o.code} ya está vinculada a un equipo en venta`);
    orderId = o.id;
  }
  if (origin === 'proveedor' && b.supplier_id && !q.get('SELECT id FROM suppliers WHERE id=?', b.supplier_id)) throw bad('Proveedor inexistente');
  // Particular: se elige de la agenda de Vendedores (o se crea en el momento). Permuta: es un cliente.
  let sellerId = null;
  if (origin === 'particular') {
    if (b.seller_id) { if (!q.get('SELECT id FROM sellers WHERE id=?', b.seller_id)) throw bad('Vendedor inexistente'); sellerId = Number(b.seller_id); }
    else if (b.seller && str(b.seller.name)) sellerId = null; // se crea dentro de la transacción
    else throw bad('Indicá a quién le compraste el equipo (alcanza con el nombre)');
  }
  if (origin === 'permuta' && (!b.seller_customer_id || !q.get('SELECT id FROM customers WHERE id=?', b.seller_customer_id))) throw bad('Elegí el cliente que entrega el equipo en permuta');
  checkUnique(d);
  const paid = !!b.paid_now && cost > 0 && origin !== 'abandonado';
  const id = tx(() => {
    if (origin === 'particular' && !sellerId) sellerId = createSeller(b.seller).id;
    const id = q.run(`INSERT INTO devices(type,condition,brand,model,color,storage,ram,battery_health,imei,imei2,serial,barcode,specs,includes,cosmetic,notes,public_description,price,warranty_days,published,
        origin,supplier_id,seller_customer_id,seller_id,order_id,status,public_token,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      d.type, d.condition, d.brand, d.model, d.color, d.storage, d.ram, d.battery_health, d.imei, d.imei2, d.serial, d.barcode, d.specs, d.includes, d.cosmetic, d.notes, d.public_description, d.price, d.warranty_days, d.published,
      origin, origin === 'proveedor' ? b.supplier_id || null : null, origin === 'permuta' ? b.seller_customer_id : null, sellerId, orderId,
      b.status === 'disponible' ? 'disponible' : 'preparacion', randToken(16), req.user.id).lastInsertRowid;
    q.run('UPDATE devices SET code=? WHERE id=?', internalCode('device', id), id);
    const desc = { proveedor: 'Compra a proveedor', particular: 'Compra a particular', permuta: 'Tomado en permuta', abandonado: 'Equipo abandonado (sin costo de compra)' }[origin];
    let cm = null;
    if (paid) cm = q.run("INSERT INTO cash_movements(type,category,method,amount,description,device_id,user_id) VALUES('egreso','Compra de equipos',?,?,?,?,?)", b.pay_method || 'Efectivo', cost, `Compra ${internalCode('device', id)} ${label(d)}`, id, req.user.id).lastInsertRowid;
    q.run("INSERT INTO device_costs(device_id,kind,description,amount,cash_movement_id,created_by) VALUES(?,'compra',?,?,?,?)", id, desc, cost, cm, req.user.id);
    if (orderId) q.run("INSERT INTO order_events(order_id,type,message,user_id) VALUES(?,'note',?,?)", orderId, `Equipo abandonado pasado a venta como ${internalCode('device', id)}`, req.user.id);
    return id;
  });
  rememberDevice({ imei: d.imei, type: d.type, brand: d.brand, model: d.model });
  return { id: Number(id), code: internalCode('device', id) };
}));

// ---------- Edición de la ficha ----------
r.put('/:id(\\d+)', perm('devices.edit'), h((req) => {
  const cur = getDevice(req.params.id);
  if (cur.status === 'vendido' && 'price' in (req.body || {}) && money2(req.body.price) !== cur.price) throw bad('El equipo ya se vendió: el precio no se puede cambiar');
  const d = fieldsFrom(req.body || {}, cur);
  checkUnique(d, cur.id);
  q.run(`UPDATE devices SET type=?,condition=?,brand=?,model=?,color=?,storage=?,ram=?,battery_health=?,imei=?,imei2=?,serial=?,barcode=?,specs=?,includes=?,cosmetic=?,notes=?,public_description=?,price=?,warranty_days=?,published=?,updated_at=datetime('now','localtime') WHERE id=?`,
    d.type, d.condition, d.brand, d.model, d.color, d.storage, d.ram, d.battery_health, d.imei, d.imei2, d.serial, d.barcode, d.specs, d.includes, d.cosmetic, d.notes, d.public_description, d.price, d.warranty_days, d.published, cur.id);
  if (d.imei !== cur.imei || d.brand !== cur.brand || d.model !== cur.model) rememberDevice({ imei: d.imei, type: d.type, brand: d.brand, model: d.model });
  return { ok: true };
}));

// Cambio de estado manual (preparación ↔ disponible, baja). Reservar y vender tienen sus propias rutas.
r.post('/:id(\\d+)/status', perm('devices.edit'), h((req) => {
  const d = getDevice(req.params.id); const st = req.body?.status;
  if (!['preparacion', 'disponible', 'baja'].includes(st)) throw bad('Estado inválido');
  if (d.status === 'vendido') throw bad('El equipo ya se vendió');
  if (d.status === 'reservado') throw bad('El equipo está reservado: primero cancelá la reserva');
  q.run("UPDATE devices SET status=?, updated_at=datetime('now','localtime') WHERE id=?", st, d.id);
  return { ok: true };
}));

// ---------- Libro de costos ----------
// Técnico (devices.prep): usa repuestos del stock o registra trabajos sin importe (los valoriza el administrador).
r.post('/:id(\\d+)/costs', h((req) => {
  const admin = can(req.user, 'devices.edit');
  if (!admin && !can(req.user, 'devices.prep')) throw Object.assign(new Error('No tenés permiso para esta acción'), { status: 403, expose: true });
  const d = getDevice(req.params.id); const b = req.body || {};
  if (d.status === 'vendido' && !admin) throw bad('El equipo ya se vendió');
  const kind = COST_KINDS.includes(b.kind) ? b.kind : 'otro';
  if (kind === 'compra') throw bad('La compra se registra al ingresar el equipo; para corregirla anulá la anterior y cargá una nueva desde la ficha');
  return tx(() => {
    if (kind === 'repuesto' && b.product_id) {
      const p = q.get('SELECT * FROM products WHERE id=? AND active=1', b.product_id);
      if (!p) throw bad('Repuesto no encontrado');
      const qty = Math.max(1, Math.round(num(b.qty, 1)));
      if (p.stock < qty) throw bad(`No hay stock suficiente de "${p.name}" (quedan ${p.stock})`);
      q.run('UPDATE products SET stock=stock-? WHERE id=?', qty, p.id);
      q.run("INSERT INTO stock_movements(product_id,qty,type,ref,user_id) VALUES(?,?,'uso_equipo',?,?)", p.id, -qty, `Equipo ${d.code}`, req.user.id);
      const id = q.run('INSERT INTO device_costs(device_id,kind,description,amount,product_id,qty,created_by) VALUES(?,?,?,?,?,?,?)', d.id, 'repuesto', str(b.description) || p.name, money2(p.cost * qty), p.id, qty, req.user.id).lastInsertRowid;
      return { id: Number(id) };
    }
    const desc = str(b.description);
    if (!desc) throw bad('Describí el trabajo o gasto');
    const amount = admin && b.amount !== '' && b.amount != null ? money2(b.amount) : null;
    if (amount !== null && amount < 0) throw bad('El importe no puede ser negativo');
    let cm = null;
    if (admin && amount > 0 && b.paid_now) cm = q.run("INSERT INTO cash_movements(type,category,method,amount,description,device_id,user_id) VALUES('egreso',?,?,?,?,?,?)", kind === 'repuesto' ? 'Compra de repuestos' : 'Otros gastos', b.pay_method || 'Efectivo', amount, `${desc} · ${d.code}`, d.id, req.user.id).lastInsertRowid;
    const id = q.run('INSERT INTO device_costs(device_id,kind,description,amount,cash_movement_id,created_by) VALUES(?,?,?,?,?,?)', d.id, kind, desc, amount, cm, req.user.id).lastInsertRowid;
    return { id: Number(id) };
  });
}));
// Valorizar un trabajo cargado sin importe, o corregir la compra (solo administrador)
r.put('/:id(\\d+)/costs/:cid(\\d+)', perm('devices.edit'), h((req) => {
  const k = q.get('SELECT * FROM device_costs WHERE id=? AND device_id=? AND voided_at IS NULL', req.params.cid, req.params.id);
  if (!k) throw bad('Registro no encontrado');
  if (k.product_id) throw bad('El costo de un repuesto del stock sale del stock; si está mal, anulalo y cargalo de nuevo');
  if (k.cash_movement_id) throw bad('Este gasto ya figura en la caja; anulalo y cargalo de nuevo');
  const amount = money2(req.body?.amount);
  if (amount < 0) throw bad('El importe no puede ser negativo');
  q.run('UPDATE device_costs SET amount=?, description=COALESCE(?,description) WHERE id=?', amount, str(req.body?.description), k.id);
  return { ok: true };
}));
// Anular (nunca se borra): devuelve el repuesto al stock y revierte la caja si correspondía
r.post('/:id(\\d+)/costs/:cid(\\d+)/void', perm('devices.edit'), h((req) => {
  const d = getDevice(req.params.id);
  const k = q.get('SELECT * FROM device_costs WHERE id=? AND device_id=? AND voided_at IS NULL', req.params.cid, d.id);
  if (!k) throw bad('Registro no encontrado o ya anulado');
  tx(() => {
    q.run("UPDATE device_costs SET voided_at=datetime('now','localtime'), voided_by=?, void_reason=? WHERE id=?", req.user.id, str(req.body?.reason), k.id);
    if (k.product_id) {
      q.run('UPDATE products SET stock=stock+? WHERE id=?', k.qty, k.product_id);
      q.run("INSERT INTO stock_movements(product_id,qty,type,ref,user_id) VALUES(?,?,'devolucion_equipo',?,?)", k.product_id, k.qty, `Anulado en equipo ${d.code}`, req.user.id);
    }
    if (k.cash_movement_id) {
      const m = q.get('SELECT * FROM cash_movements WHERE id=?', k.cash_movement_id);
      if (m) q.run("INSERT INTO cash_movements(type,category,method,amount,description,device_id,user_id) VALUES('ingreso','Otros ingresos',?,?,?,?,?)", m.method, m.amount, `Anulación: ${m.description}`, d.id, req.user.id);
    }
  });
  return { ok: true };
}));
// Corregir la compra: anular la anterior y registrar otra (una sola compra activa)
r.post('/:id(\\d+)/purchase', perm('devices.edit'), h((req) => {
  const d = getDevice(req.params.id); const amount = money2(req.body?.amount);
  if (amount < 0) throw bad('El importe no puede ser negativo');
  tx(() => {
    const k = q.get("SELECT * FROM device_costs WHERE device_id=? AND kind='compra' AND voided_at IS NULL", d.id);
    if (k) {
      if (k.cash_movement_id) throw bad('La compra ya figura en la caja: anulala desde el libro de costos y cargala de nuevo');
      q.run("UPDATE device_costs SET voided_at=datetime('now','localtime'), voided_by=?, void_reason='Corrección de compra' WHERE id=?", req.user.id, k.id);
    }
    q.run("INSERT INTO device_costs(device_id,kind,description,amount,created_by) VALUES(?,'compra',?,?,?)", d.id, str(req.body?.description) || 'Compra (corregida)', amount, req.user.id);
  });
  return { ok: true };
}));

// ---------- Borrado lógico (solo borradores/equipos sin venta ni movimientos activos) ----------
r.delete('/:id(\\d+)', perm('devices.edit'), h((req) => {
  const d = getDevice(req.params.id);
  if (d.status === 'vendido') throw bad('No se puede eliminar un equipo vendido: anulá la venta primero');
  if (d.status === 'reservado') throw bad('No se puede eliminar un equipo reservado: cancelá la reserva primero');
  const activeCash = q.get('SELECT COUNT(*) n FROM device_costs WHERE device_id=? AND voided_at IS NULL AND cash_movement_id IS NOT NULL', d.id).n;
  if (activeCash) throw bad('El equipo tiene gastos cargados en la caja: anulalos desde el libro de costos antes de eliminarlo');
  const activeParts = q.get('SELECT COUNT(*) n FROM device_costs WHERE device_id=? AND voided_at IS NULL AND product_id IS NOT NULL', d.id).n;
  if (activeParts) throw bad('El equipo tiene repuestos descontados del stock: anulalos desde el libro de costos antes de eliminarlo');
  q.run("UPDATE devices SET deleted_at=datetime('now','localtime'), published=0, updated_at=datetime('now','localtime') WHERE id=?", d.id);
  return { ok: true };
}));

// ---------- Fotos ----------
const IMG = { jpg: [0xff, 0xd8, 0xff], png: [0x89, 0x50, 0x4e, 0x47], webp: [0x52, 0x49, 0x46, 0x46] };
const WEBP_SIG = [0x57, 0x45, 0x50, 0x42];
r.post('/:id(\\d+)/photos', h((req) => {
  if (!can(req.user, 'devices.edit') && !can(req.user, 'devices.prep')) throw Object.assign(new Error('No tenés permiso para esta acción'), { status: 403, expose: true });
  const d = getDevice(req.params.id);
  const m = /^data:image\/(png|jpe?g|webp);base64,(.+)$/.exec(req.body?.data || '');
  if (!m) throw bad('Imagen inválida');
  const ext = m[1] === 'png' ? 'png' : m[1] === 'webp' ? 'webp' : 'jpg';
  const buf = Buffer.from(m[2], 'base64');
  const magicOk = buf.length >= 12 && IMG[ext].every((b, i) => buf[i] === b) && (ext !== 'webp' || WEBP_SIG.every((b, i) => buf[8 + i] === b));
  if (!magicOk) throw bad('El archivo no es una imagen válida');
  if (q.get('SELECT COUNT(*) n FROM device_photos WHERE device_id=?', d.id).n >= 12) throw bad('Máximo 12 fotos por equipo');
  const filename = `${d.code}-${randToken(16)}.${ext}`;
  fs.writeFileSync(path.join(UPLOADS_DIR, filename), buf);
  const sort = q.get('SELECT COALESCE(MAX(sort),0)+1 s FROM device_photos WHERE device_id=?', d.id).s;
  q.run('INSERT INTO device_photos(device_id,filename,sort) VALUES(?,?,?)', d.id, filename, sort);
  return { ok: true };
}));
r.post('/:id(\\d+)/photos/:pid(\\d+)/first', perm('devices.edit'), h((req) => {
  q.run('UPDATE device_photos SET sort=0 WHERE id=? AND device_id=?', req.params.pid, req.params.id);
  q.run('UPDATE device_photos SET sort=sort+1 WHERE device_id=? AND id<>?', req.params.id, req.params.pid);
  return { ok: true };
}));
r.delete('/:id(\\d+)/photos/:pid(\\d+)', perm('devices.edit'), h((req) => {
  const ph = q.get('SELECT * FROM device_photos WHERE id=? AND device_id=?', req.params.pid, req.params.id);
  if (ph) { q.run('DELETE FROM device_photos WHERE id=?', ph.id); fs.rmSync(path.join(UPLOADS_DIR, ph.filename), { force: true }); }
  return { ok: true };
}));

// ---------- Reserva con seña ----------
r.post('/:id(\\d+)/reserve', perm('devices.sell'), h((req) => {
  const d = getDevice(req.params.id); const b = req.body || {};
  if (d.status !== 'disponible') throw conflict(d.status === 'reservado' ? 'El equipo ya está reservado' : 'Solo se pueden reservar equipos disponibles');
  if (!b.customer_id || !q.get('SELECT id FROM customers WHERE id=?', b.customer_id)) throw bad('Elegí el cliente que reserva');
  const deposit = money2(b.deposit);
  if (deposit < 0 || deposit > d.price) throw bad('La seña debe estar entre 0 y el precio del equipo');
  const days = Math.max(1, Math.round(num(b.days, num(getSettings().reservation_days, 7))));
  tx(() => {
    q.run("INSERT INTO device_reservations(device_id,customer_id,deposit,method,expires_at,note,user_id) VALUES(?,?,?,?,date('now','localtime',?),?,?)", d.id, b.customer_id, deposit, b.method || 'Efectivo', `+${days} days`, str(b.note), req.user.id);
    if (deposit > 0) q.run("INSERT INTO cash_movements(type,category,method,amount,description,customer_id,device_id,user_id) VALUES('ingreso','Señas de equipos',?,?,?,?,?,?)", b.method || 'Efectivo', deposit, `Seña ${d.code} ${label(d)}`, b.customer_id, d.id, req.user.id);
    q.run("UPDATE devices SET status='reservado', updated_at=datetime('now','localtime') WHERE id=?", d.id);
  });
  return { ok: true };
}));
r.post('/:id(\\d+)/reservation/cancel', perm('devices.sell'), h((req) => {
  const d = getDevice(req.params.id);
  const rs = q.get("SELECT * FROM device_reservations WHERE device_id=? AND status='activa'", d.id);
  if (!rs) throw bad('El equipo no tiene una reserva activa');
  const refund = !!req.body?.refund && rs.deposit > 0;
  tx(() => {
    q.run("UPDATE device_reservations SET status=?, closed_at=datetime('now','localtime') WHERE id=?", refund ? 'devuelta' : 'cancelada', rs.id);
    if (refund) q.run("INSERT INTO cash_movements(type,category,method,amount,description,customer_id,device_id,user_id) VALUES('egreso','Devolución de señas',?,?,?,?,?,?)", req.body.method || rs.method || 'Efectivo', rs.deposit, `Devolución de seña ${d.code}`, rs.customer_id, d.id, req.user.id);
    q.run("UPDATE devices SET status='disponible', updated_at=datetime('now','localtime') WHERE id=?", d.id);
  });
  return { ok: true, refunded: refund ? rs.deposit : 0 };
}));

// ---------- Venta (todo o nada) ----------
// Comisión del medio de pago: la paga el cliente como recargo, salvo que se marque "promo" (la absorbe el negocio).
export function feeCalc(price, pct, promo) {
  pct = Math.min(Math.max(num(pct), 0), 50);
  const surcharge = promo || !pct ? 0 : Math.ceil((price * pct) / (100 - pct));
  const total = price + surcharge;
  const commission = Math.round((total * pct) / 100 * 100) / 100;
  return { pct, surcharge, total, commission, absorbed: promo ? commission : 0 };
}
r.post('/:id(\\d+)/sell', perm('devices.sell'), h((req) => {
  const b = req.body || {};
  const key = str(b.idempotency_key);
  if (key) { const ex = q.get('SELECT * FROM sales WHERE idem_key=?', key); if (ex) return { sale_id: ex.id, repeated: true }; }
  const d = getDevice(req.params.id);
  if (d.status === 'vendido') throw conflict('Este equipo ya se vendió');
  if (!['disponible', 'reservado'].includes(d.status)) throw bad('El equipo todavía no está disponible para la venta');
  if (!b.customer_id || !q.get('SELECT id FROM customers WHERE id=?', b.customer_id)) throw bad('Elegí el cliente (hace falta para la garantía)');
  const rs = q.get("SELECT * FROM device_reservations WHERE device_id=? AND status='activa'", d.id);
  if (rs && Number(rs.customer_id) !== Number(b.customer_id) && !b.override_reservation) throw conflict('El equipo está reservado para otro cliente');
  const price = 'price' in b ? money2(b.price) : d.price;
  if (price <= 0) throw bad('Indicá el precio de venta');
  const method = str(b.method) || 'Efectivo';
  const fees = getSettings().payment_fees || {};
  const f = feeCalc(price, fees[method], !!b.promo);
  const deposit = rs && Number(rs.customer_id) === Number(b.customer_id) ? rs.deposit : 0;
  const wd = warrantyDays(d);
  const c = totals({ ...d });
  const saleId = tx(() => {
    const sid = q.run('INSERT INTO sales(customer_id,subtotal,discount,total,method,on_account,user_id,note,idem_key) VALUES(?,?,?,?,?,0,?,?,?)',
      b.customer_id, f.total, 0, f.total, method, req.user.id, `Equipo ${d.code}${b.promo ? ' · promo sin recargo' : ''}${str(b.note) ? ' · ' + str(b.note) : ''}`, key).lastInsertRowid;
    q.run('INSERT INTO sale_items(sale_id,product_id,description,qty,unit_price,unit_cost,device_id) VALUES(?,NULL,?,1,?,?,?)', sid, `${label(d)} (${d.code})${d.imei ? ` IMEI ${d.imei}` : d.serial ? ` S/N ${d.serial}` : ''}`, price, c.total_cost, d.id);
    if (f.surcharge) q.run('INSERT INTO sale_items(sale_id,product_id,description,qty,unit_price,unit_cost,device_id) VALUES(?,NULL,?,1,?,0,?)', sid, `Recargo ${method} (${f.pct}%)`, f.surcharge, d.id);
    const cashIn = Math.round((f.total - deposit) * 100) / 100;
    if (cashIn > 0) q.run("INSERT INTO cash_movements(type,category,method,amount,description,sale_id,customer_id,device_id,user_id) VALUES('ingreso','Venta de equipos',?,?,?,?,?,?,?)", method, cashIn, `Venta ${d.code} ${label(d)}${deposit ? ` (seña ${deposit} ya cobrada)` : ''}`, sid, b.customer_id, d.id, req.user.id);
    if (f.commission > 0) q.run("INSERT INTO cash_movements(type,category,method,amount,description,sale_id,device_id,user_id) VALUES('egreso','Comisiones de medios de pago',?,?,?,?,?,?)", method, f.commission, `Comisión ${method} ${f.pct}% · venta ${d.code}${b.promo ? ' (promo)' : ''}`, sid, d.id, req.user.id);
    if (rs) q.run("UPDATE device_reservations SET status=?, closed_at=datetime('now','localtime') WHERE id=?", Number(rs.customer_id) === Number(b.customer_id) ? 'convertida' : 'cancelada', rs.id);
    const upd = q.run(`UPDATE devices SET status='vendido', sold_price=?, sold_at=datetime('now','localtime'), sale_id=?, customer_id=?, fee_absorbed=?, warranty_until=date('now','localtime',?), updated_at=datetime('now','localtime')
      WHERE id=? AND status IN ('disponible','reservado')`, price, sid, b.customer_id, f.absorbed, `+${wd} days`, d.id);
    if (!upd.changes) throw conflict('Este equipo ya se vendió');
    return sid;
  });
  return { sale_id: Number(saleId), total: f.total, surcharge: f.surcharge, commission: f.commission, deposit, warranty_days: wd };
}));
r.get('/fees', perm('devices.view'), h(() => getSettings().payment_fees || {}));

// ---------- Reporte (solo administrador) ----------
r.get('/report', perm('finance'), h((req) => {
  const from = req.query.from || '0000-01-01'; const to = req.query.to || '9999-12-31';
  const sold = q.all("SELECT * FROM devices WHERE deleted_at IS NULL AND status='vendido' AND date(sold_at) BETWEEN ? AND ? ORDER BY sold_at DESC", from, to).map(totals);
  const stock = q.all("SELECT * FROM devices WHERE deleted_at IS NULL AND status IN ('preparacion','disponible','reservado')").map(totals);
  const stale = num(getSettings().device_stale_days, 60);
  const sum = (a, k) => Math.round(a.reduce((s, x) => s + num(x[k]), 0) * 100) / 100;
  const byType = {};
  for (const d of sold) { const t = (byType[d.type] ||= { type: d.type, count: 0, revenue: 0, profit: 0 }); t.count++; t.revenue += num(d.sold_price); t.profit += d.profit; }
  return {
    sold: { count: sold.length, revenue: sum(sold, 'sold_price'), cost: sum(sold, 'total_cost'), profit: sum(sold, 'profit'), fees_absorbed: sum(sold, 'fee_absorbed'),
      avg_days: sold.length ? Math.round(sold.reduce((s, d) => s + d.days_in_stock, 0) / sold.length) : null },
    by_type: Object.values(byType),
    stock: { count: stock.length, cost: sum(stock, 'total_cost'), price: sum(stock, 'price'), pending_costs: stock.reduce((s, d) => s + d.pending_costs, 0) },
    stale: stock.filter((d) => d.days_in_stock >= stale).map((d) => ({ id: d.id, code: d.code, brand: d.brand, model: d.model, days_in_stock: d.days_in_stock, price: d.price, total_cost: d.total_cost })),
    top: [...sold].sort((a, b) => b.profit - a.profit).slice(0, 10).map((d) => ({ id: d.id, code: d.code, brand: d.brand, model: d.model, sold_price: d.sold_price, total_cost: d.total_cost, profit: d.profit, margin: d.margin, days_in_stock: d.days_in_stock })),
  };
}));

export default r;
