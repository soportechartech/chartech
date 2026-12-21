import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { q, tx, UPLOADS_DIR } from '../db.js';
import { HttpError, h, bad, num, str, randToken, waLink, getSettings, money, notify, publicUrl, cleanEmail } from '../util.js';
import { perm, can } from '../auth.js';
import { ORDER_SELECT, encUnlock, withBalance, getOrder, orderItems, addEvent, setStatus, statusByKind, messageFor, orderVars, warrantyDays } from '../orders-core.js';
import { rememberDevice } from '../device-catalog.js';
import { TYPES } from '../data/catalogo-equipos.js';

const cleanDeviceType = (t) => (TYPES.some(([id]) => id === t) ? t : 'celular');
import { sendMail } from '../mailer.js';

const r = Router();
r.use(perm('orders'));

export function ensureCustomer(body, userId) {
  if (body.customer_id) return Number(body.customer_id);
  const c = body.customer || {};
  if (!str(c.name)) throw bad('Falta el nombre del cliente');
  return q.run('INSERT INTO customers(name,phone,email,dni,address) VALUES(?,?,?,?,?)', str(c.name), str(c.phone), cleanEmail(c.email, 'El email del cliente'), str(c.dni), str(c.address)).lastInsertRowid;
}
function ensureModel(brand, model) {
  brand = str(brand); model = str(model);
  if (!brand || !model) return null;
  q.run('INSERT OR IGNORE INTO models(brand,model) VALUES(?,?)', brand, model);
  return q.get('SELECT id FROM models WHERE brand=? AND model=?', brand, model)?.id ?? null;
}
export function registerPayment(order, { amount, method, note }, user) {
  amount = num(amount);
  if (amount <= 0) throw bad('El monto debe ser mayor a 0');
  // Sin sobrepagos: si la orden ya tiene precio, no se puede cobrar más que el saldo.
  // (Con total $0 se permite: es una seña a cuenta antes de presupuestar.)
  if (order.total > 0 && amount > Math.max(0, order.balance) + 0.009) {
    throw bad(order.balance > 0.009 ? `El pago supera el saldo pendiente (${money(order.balance)})` : 'Esta orden no tiene saldo pendiente');
  }
  const delivered = ['delivered', 'cancelled'].includes(order.status_kind);
  const label = order.balance > 0 && amount < order.balance && !delivered ? 'Seña' : 'Pago';
  q.run(`INSERT INTO cash_movements(type,category,method,amount,description,order_id,customer_id,user_id) VALUES('ingreso','Reparaciones',?,?,?,?,?,?)`,
    method || 'Efectivo', amount, `${label} orden ${order.code}${note ? ' — ' + note : ''}`, order.id, order.customer_id, user.id);
  addEvent(order.id, 'payment', `${label} registrado: ${money(amount)} (${method || 'Efectivo'})`, false, user.id);
}
// Quien no tiene el permiso "orders.prices" (técnico) solo puede cargar precios de la lista,
// el precio del producto o $0 (a cotizar). Así nadie puede bajar un precio a mano.
const PRICE_MSG = 'Tu usuario no puede poner precios a mano: elegí el trabajo de la lista de precios o dejalo en $0 para que lo cotice mostrador o administración.';
function checkItemPrice(user, it, product) {
  if (can(user, 'orders.prices')) return;
  const price = num(it.unit_price);
  if (!price) return;
  if (product && Math.abs(price - num(product.price)) < 0.01) return;
  if (it.service_id && q.get('SELECT 1 FROM prices WHERE service_id=? AND ABS(price-?)<0.01', it.service_id, price)) return;
  throw new HttpError(403, PRICE_MSG);
}
function checkStock(product, qty) {
  if (num(product.stock) < qty) throw bad(`No hay stock suficiente de "${product.name}" (hay ${num(product.stock)}). Cargá la compra o ajustá el stock primero.`);
}
function assertOrderOpen(order) {
  if (['delivered', 'cancelled'].includes(order.status_kind)) {
    throw bad('La orden está cerrada: reabrila si necesitás modificar sus ítems');
  }
}
function addItem(order, it, user) {
  const kind = it.kind || 'servicio';
  let description = str(it.description);
  const canSetFreeCost = can(user, 'finance') || can(user, 'orders.prices');
  let unitCost = canSetFreeCost ? num(it.unit_cost) : 0;
  const productId = it.product_id ? Number(it.product_id) : null;
  let product = null;
  if (productId) {
    product = q.get('SELECT * FROM products WHERE id=?', productId);
    if (!product) throw bad('Producto no encontrado');
    description = description || product.name;
    unitCost = can(user, 'finance') && (it.unit_cost || it.unit_cost === 0) ? num(it.unit_cost) : product.cost;
  }
  if (!description) throw bad('Falta la descripción del ítem');
  const qty = num(it.qty, 1) || 1;
  if (qty <= 0) throw bad('La cantidad debe ser mayor a 0');
  if (num(it.unit_price) < 0) throw bad('El precio no puede ser negativo');
  if (unitCost < 0) throw bad('El costo no puede ser negativo');
  checkItemPrice(user, it, product);
  if (product) checkStock(product, qty);
  const id = q.run('INSERT INTO order_items(order_id,kind,description,service_id,product_id,qty,unit_price,unit_cost,stock_applied) VALUES(?,?,?,?,?,?,?,?,?)',
    order.id, kind, description, it.service_id || null, productId, qty, num(it.unit_price), unitCost, product ? 1 : 0).lastInsertRowid;
  if (product) {
    q.run('UPDATE products SET stock=stock-? WHERE id=?', qty, product.id);
    q.run("INSERT INTO stock_movements(product_id,qty,type,ref,user_id) VALUES(?,?,'uso_reparacion',?,?)", product.id, -qty, order.code, user.id);
  }
  return id;
}
function removeItem(order, item, user) {
  if (item.stock_applied && item.product_id) {
    q.run('UPDATE products SET stock=stock+? WHERE id=?', item.qty, item.product_id);
    q.run("INSERT INTO stock_movements(product_id,qty,type,ref,note,user_id) VALUES(?,?,'devolucion',?,'Quitado de la orden',?)", item.product_id, item.qty, order.code, user.id);
  }
  q.run('DELETE FROM order_items WHERE id=?', item.id);
}

r.get('/', h((req) => {
  const { state, status_id, q: search, technician_id, customer_id, limit, offset, paged } = req.query;
  const where = []; const p = [];
  if (state === 'open') where.push("s.kind NOT IN ('delivered','cancelled')");
  if (state === 'ready') where.push("s.kind='ready'");
  if (state === 'closed') where.push("s.kind IN ('delivered','cancelled')");
  if (status_id) { where.push('o.status_id=?'); p.push(status_id); }
  if (technician_id) { where.push('o.technician_id=?'); p.push(technician_id); }
  if (customer_id) { where.push('o.customer_id=?'); p.push(customer_id); }
  if (search) {
    where.push('(o.code LIKE ? OR c.name LIKE ? OR c.phone LIKE ? OR o.imei LIKE ? OR o.model LIKE ? OR o.brand LIKE ? OR o.problem LIKE ?)');
    const like = `%${search}%`; p.push(like, like, like, like, like, like, like);
  }
  const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const lim = Math.min(Math.max(Number(limit) || (paged === '1' ? 50 : 300), 1), 2000);
  const off = Math.max(Number(offset) || 0, 0);
  const rows = q.all(`${ORDER_SELECT} ${clause} ORDER BY o.id DESC LIMIT ? OFFSET ?`, ...p, lim, off).map(withBalance);
  if (paged === '1') {
    const total = q.get(`SELECT COUNT(*) n FROM orders o JOIN customers c ON c.id=o.customer_id LEFT JOIN statuses s ON s.id=o.status_id ${clause}`, ...p).n;
    return { rows, total, limit: lim, offset: off };
  }
  return rows;
}));

r.get('/:id', h((req) => {
  const o = getOrder(req.params.id);
  o.items = orderItems(o.id);
  o.events = q.all('SELECT e.*, u.name user_name FROM order_events e LEFT JOIN users u ON u.id=e.user_id WHERE order_id=? ORDER BY e.id DESC', o.id);
  o.photos = q.all('SELECT * FROM order_photos WHERE order_id=? ORDER BY id', o.id);
  o.payments = q.all('SELECT * FROM cash_movements WHERE order_id=? ORDER BY id', o.id);
  o.public_link = `${publicUrl(req)}/t/${o.token}`;
  o.warranty_parent = o.warranty_of ? q.get('SELECT id,code FROM orders WHERE id=?', o.warranty_of) : null;
  o.customer = q.get('SELECT * FROM customers WHERE id=?', o.customer_id);
  o.customer.history = q.all('SELECT id,code,brand,model,created_at FROM orders WHERE customer_id=? AND id<>? ORDER BY id DESC LIMIT 10', o.customer_id, o.id);
  if (!can(req.user, 'cash')) o.payments = [];
  return o;
}));

r.post('/', h((req) => {
  const b = req.body || {};
  const id = tx(() => {
    const customerId = ensureCustomer(b, req.user.id);
    const first = q.get('SELECT id FROM statuses ORDER BY sort LIMIT 1');
    const modelId = ensureModel(b.brand, b.model);
    const res = q.run(`INSERT INTO orders(token,customer_id,device_type,brand,model,model_id,imei,color,unlock_type,unlock_code,problem,accessories,checklist_in,damages,status_id,technician_id,priority,due_date,internal_notes,warranty_of,appointment_id,created_by)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      randToken(14), customerId, cleanDeviceType(b.device_type), str(b.brand), str(b.model), modelId, str(b.imei), str(b.color), str(b.unlock_type), encUnlock(b.unlock_code), str(b.problem), str(b.accessories),
      JSON.stringify(b.checklist_in || {}), JSON.stringify(cleanDamages(b.damages)), first.id, b.technician_id || null, b.priority || 'normal', str(b.due_date) || null,
      str(b.internal_notes), b.warranty_of || null, b.appointment_id || null, req.user.id);
    const oid = res.lastInsertRowid;
    q.run('UPDATE orders SET code=? WHERE id=?', `CT-${String(oid).padStart(5, '0')}`, oid);
    const order = getOrder(oid);
    addEvent(oid, 'created', b.warranty_of ? 'Equipo ingresado por garantía' : 'Equipo ingresado', true, req.user.id);
    for (const it of b.items || []) addItem(order, it, req.user);
    if (b.warranty_of) {
      const parent = q.get('SELECT code FROM orders WHERE id=?', b.warranty_of);
      addEvent(oid, 'note', `Reclamo de garantía de la orden ${parent?.code || ''}`, false, req.user.id);
    }
    if (b.appointment_id) q.run("UPDATE appointments SET status='cumplido', order_id=? WHERE id=?", oid, b.appointment_id);
    if (b.deposit && num(b.deposit.amount) > 0) {
      if (!can(req.user, 'cash')) throw bad('No tenés permiso para registrar cobros');
      registerPayment(getOrder(oid), b.deposit, req.user);
    }
    return oid;
  });
  rememberDevice({ imei: b.imei, type: cleanDeviceType(b.device_type), brand: b.brand, model: b.model });
  return getOrder(id);
}));

const DAMAGE_SIDES = ['front', 'back'];
const DAMAGE_TYPES = ['rayon', 'golpe', 'roto', 'otro'];
function cleanDamages(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 60).map((m) => ({
    side: DAMAGE_SIDES.includes(m?.side) ? m.side : 'front',
    x: Math.min(100, Math.max(0, Math.round(num(m?.x)))),
    y: Math.min(100, Math.max(0, Math.round(num(m?.y)))),
    type: DAMAGE_TYPES.includes(m?.type) ? m.type : 'otro',
    ...(str(m?.note) ? { note: str(m.note).slice(0, 200) } : {}),
  }));
}

const EDITABLE = ['device_type', 'brand', 'model', 'imei', 'color', 'unlock_type', 'unlock_code', 'problem', 'accessories', 'technician_id', 'priority', 'due_date', 'diagnosis', 'internal_notes', 'warranty_days', 'customer_id'];
r.put('/:id', h((req) => {
  const o = getOrder(req.params.id);
  const b = req.body || {};
  if ('customer_id' in b) {
    const cid = Number(b.customer_id);
    if (!cid || !q.get('SELECT id FROM customers WHERE id=?', cid)) throw bad('Cliente no encontrado');
  }
  if ('warranty_days' in b && b.warranty_days !== '' && b.warranty_days !== null) {
    if (num(b.warranty_days, -1) < 0) throw bad('Los días de garantía no pueden ser negativos');
  }
  const sets = []; const p = [];
  for (const k of EDITABLE) if (k in b) { sets.push(`${k}=?`); p.push(b[k] === '' ? null : b[k]); }
  for (const k of ['checklist_in', 'checklist_out']) if (k in b) { sets.push(`${k}=?`); p.push(JSON.stringify(b[k])); }
  if ('damages' in b) { sets.push('damages=?'); p.push(JSON.stringify(cleanDamages(b.damages))); }
  if ('brand' in b || 'model' in b) { sets.push('model_id=?'); p.push(ensureModel(b.brand ?? o.brand, b.model ?? o.model)); }
  if ('device_type' in b) p[sets.indexOf('device_type=?')] = cleanDeviceType(b.device_type);
  if ('unlock_code' in b) p[sets.indexOf('unlock_code=?')] = encUnlock(b.unlock_code);
  if ('warranty_days' in b && b.warranty_days !== '' && b.warranty_days !== null) p[sets.indexOf('warranty_days=?')] = Math.round(num(b.warranty_days));
  if (!sets.length) return getOrder(o.id);
  tx(() => {
    q.run(`UPDATE orders SET ${sets.join(',')}, updated_at=datetime('now','localtime') WHERE id=?`, ...p, o.id);
    if ('customer_id' in b && Number(b.customer_id) !== o.customer_id) {
      const cid = Number(b.customer_id);
      q.run('UPDATE cash_movements SET customer_id=? WHERE order_id=?', cid, o.id);
      q.run('UPDATE account_movements SET customer_id=? WHERE order_id=?', cid, o.id);
    }
  });
  if ('imei' in b || 'brand' in b || 'model' in b) rememberDevice({ imei: b.imei ?? o.imei, type: b.device_type ?? o.device_type, brand: b.brand ?? o.brand, model: b.model ?? o.model });
  if ('diagnosis' in b && b.diagnosis !== o.diagnosis && b.diagnosis) addEvent(o.id, 'diagnosis', `Diagnóstico: ${b.diagnosis}`, true, req.user.id);
  if ('technician_id' in b && Number(b.technician_id) !== o.technician_id && b.technician_id) {
    const t = q.get('SELECT name FROM users WHERE id=?', b.technician_id);
    addEvent(o.id, 'assign', `Asignada a ${t?.name}`, false, req.user.id);
  }
  return getOrder(o.id);
}));

r.delete('/:id', perm('orders.delete'), h((req) => {
  const o = getOrder(req.params.id);
  tx(() => {
    for (const it of orderItems(o.id)) removeItem(o, it, req.user);
    for (const ph of q.all('SELECT filename FROM order_photos WHERE order_id=?', o.id)) fs.rmSync(path.join(UPLOADS_DIR, ph.filename), { force: true });
    q.run('UPDATE cash_movements SET order_id=NULL WHERE order_id=?', o.id);
    q.run('DELETE FROM account_movements WHERE order_id=?', o.id);
    q.run('UPDATE appointments SET order_id=NULL WHERE order_id=?', o.id);
    q.run('UPDATE orders SET warranty_of=NULL WHERE warranty_of=?', o.id);
    q.run('DELETE FROM orders WHERE id=?', o.id);
  });
  return { ok: true };
}));

r.post('/:id/status', h((req) => {
  const o = getOrder(req.params.id);
  const b = req.body || {};
  setStatus(o, b.status_id, req.user, str(b.note), b.public !== false);
  return getOrder(o.id);
}));

r.post('/:id/items', h((req) => {
  const o = getOrder(req.params.id);
  assertOrderOpen(o);
  const b = req.body || {};
  const list = Array.isArray(b.items) ? b.items : [b];
  if (!list.length) throw bad('Faltan ítems para agregar');
  tx(() => {
    for (const it of list) {
      addItem(o, it || {}, req.user);
      addEvent(o.id, 'item', `Ítem agregado: ${it?.description || 'producto'}`, false, req.user.id);
    }
  });
  return getOrder(o.id);
}));
r.put('/:id/items/:itemId', h((req) => {
  const o = getOrder(req.params.id);
  assertOrderOpen(o);
  const it = q.get('SELECT * FROM order_items WHERE id=? AND order_id=?', req.params.itemId, o.id);
  if (!it) throw bad('Ítem no encontrado');
  const b = req.body || {};
  if ('unit_price' in b && Math.abs(num(b.unit_price) - it.unit_price) > 0.009 && !can(req.user, 'orders.prices')) throw new HttpError(403, PRICE_MSG);
  if ('unit_price' in b && num(b.unit_price) < 0) throw bad('El precio no puede ser negativo');
  const allowCost = can(req.user, 'finance');
  const nextCost = allowCost && 'unit_cost' in b ? num(b.unit_cost) : it.unit_cost;
  if (nextCost < 0) throw bad('El costo no puede ser negativo');
  tx(() => {
    const qty = 'qty' in b ? num(b.qty, 1) : it.qty;
    if (qty <= 0) throw bad('La cantidad debe ser mayor a 0');
    if (it.stock_applied && it.product_id && qty !== it.qty) {
      const delta = qty - it.qty;
      if (delta > 0) checkStock(q.get('SELECT * FROM products WHERE id=?', it.product_id), delta);
      q.run('UPDATE products SET stock=stock-? WHERE id=?', delta, it.product_id);
      q.run("INSERT INTO stock_movements(product_id,qty,type,ref,user_id) VALUES(?,?,'uso_reparacion',?,?)", it.product_id, -delta, o.code, req.user.id);
    }
    q.run('UPDATE order_items SET description=?, qty=?, unit_price=?, unit_cost=? WHERE id=?',
      str(b.description) || it.description, qty, 'unit_price' in b ? num(b.unit_price) : it.unit_price, nextCost, it.id);
  });
  return getOrder(o.id);
}));
r.delete('/:id/items/:itemId', h((req) => {
  const o = getOrder(req.params.id);
  assertOrderOpen(o);
  const it = q.get('SELECT * FROM order_items WHERE id=? AND order_id=?', req.params.itemId, o.id);
  if (!it) throw bad('Ítem no encontrado');
  if (it.unit_price > 0 && ['enviado', 'aprobado'].includes(o.budget_status) && !can(req.user, 'orders.prices')) throw new HttpError(403, 'El presupuesto ya se envió al cliente: pedile a mostrador o administración que lo modifique.');
  tx(() => removeItem(o, it, req.user));
  addEvent(o.id, 'item', `Ítem quitado: ${it.description}`, false, req.user.id);
  return getOrder(o.id);
}));

r.post('/:id/events', h((req) => {
  const o = getOrder(req.params.id);
  const msg = str(req.body?.message);
  if (!msg) throw bad('Escribí una nota');
  addEvent(o.id, 'note', msg, !!req.body.public, req.user.id);
  return { ok: true };
}));

const IMG_MAGIC = { jpg: [0xff, 0xd8, 0xff], png: [0x89, 0x50, 0x4e, 0x47], webp: [0x52, 0x49, 0x46, 0x46] };
const WEBP_SIG = [0x57, 0x45, 0x50, 0x42];
const MAX_ORDER_PHOTOS = 16;
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
r.post('/:id/photos', h((req) => {
  const o = getOrder(req.params.id);
  const m = /^data:image\/(png|jpe?g|webp);base64,(.+)$/.exec(req.body?.data || '');
  if (!m) throw bad('Imagen inválida');
  const ext = m[1] === 'png' ? 'png' : m[1] === 'webp' ? 'webp' : 'jpg';
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length < 12 || buf.length > MAX_PHOTO_BYTES) throw bad('La imagen es inválida o supera los 10 MB');
  const magicOk = IMG_MAGIC[ext].every((byte, i) => buf[i] === byte) && (ext !== 'webp' || WEBP_SIG.every((byte, i) => buf[8 + i] === byte));
  if (!magicOk) throw bad('El archivo no es una imagen válida');
  if (q.get('SELECT COUNT(*) n FROM order_photos WHERE order_id=?', o.id).n >= MAX_ORDER_PHOTOS) throw bad(`Máximo ${MAX_ORDER_PHOTOS} fotos por orden`);
  const filename = `${o.code}-${randToken(16)}.${ext}`;
  fs.writeFileSync(path.join(UPLOADS_DIR, filename), buf);
  q.run('INSERT INTO order_photos(order_id,filename,caption,public) VALUES(?,?,?,?)', o.id, filename, str(req.body.caption), req.body.public ? 1 : 0);
  addEvent(o.id, 'photo', 'Foto agregada', false, req.user.id);
  return { ok: true };
}));
r.put('/:id/photos/:pid', h((req) => {
  q.run('UPDATE order_photos SET public=?, caption=COALESCE(?,caption) WHERE id=? AND order_id=?', req.body?.public ? 1 : 0, str(req.body?.caption), req.params.pid, req.params.id);
  return { ok: true };
}));
r.delete('/:id/photos/:pid', h((req) => {
  const ph = q.get('SELECT * FROM order_photos WHERE id=? AND order_id=?', req.params.pid, req.params.id);
  if (ph) { fs.rmSync(path.join(UPLOADS_DIR, ph.filename), { force: true }); q.run('DELETE FROM order_photos WHERE id=?', ph.id); }
  return { ok: true };
}));

r.post('/:id/payments', perm('cash'), h((req) => {
  const o = getOrder(req.params.id);
  tx(() => registerPayment(o, req.body || {}, req.user));
  return getOrder(o.id);
}));

// Mensajes: vista previa y envío (WhatsApp devuelve el link, email se envía desde el servidor)
r.get('/:id/message', h((req) => {
  const o = getOrder(req.params.id);
  const text = messageFor(o, req.query.type === 'budget' ? 'budget' : 'status', req);
  return { text, wa_url: waLink(o.customer_phone, text, getSettings().wa_country), phone: o.customer_phone, email: o.customer_email };
}));

r.post('/:id/notify', h(async (req) => {
  const o = getOrder(req.params.id);
  const b = req.body || {};
  const type = b.type === 'budget' ? 'budget' : 'status';
  const text = str(b.text) || messageFor(o, type, req);
  const vars = orderVars(o, req);
  const markBudget = () => {
    if (type !== 'budget') return;
    q.run("UPDATE orders SET budget_status='enviado', budget_sent_at=datetime('now','localtime') WHERE id=?", o.id);
    const bs = statusByKind('budget');
    if (bs && ['open'].includes(o.status_kind)) setStatus(o, bs.id, req.user, '', true);
  };
  const what = type === 'budget' ? 'Presupuesto enviado' : `Aviso de estado "${o.status_name}" enviado`;
  if (b.channel === 'email') {
    const s = getSettings();
    // Primero se envía; el presupuesto se marca como enviado solo si el email salió bien
    await sendMail({ to: o.customer_email, subject: `${s.business_name} · ${type === 'budget' ? 'Presupuesto' : o.status_name} · Orden ${o.code}`, text, buttonLabel: type === 'budget' ? 'Ver y aprobar presupuesto' : 'Ver estado de mi orden', buttonUrl: vars.link, by: req.user.id });
    markBudget();
    addEvent(o.id, 'notify', `${what} por email`, type === 'budget', req.user.id);
    return { ok: true };
  }
  if (!o.customer_phone) throw bad('El cliente no tiene teléfono cargado');
  markBudget();
  addEvent(o.id, 'notify', `${what} por WhatsApp`, type === 'budget', req.user.id);
  return { ok: true, wa_url: waLink(o.customer_phone, text, getSettings().wa_country) };
}));

r.post('/:id/budget/answer', h((req) => {
  const o = getOrder(req.params.id);
  const ok = !!req.body?.approved;
  q.run("UPDATE orders SET budget_status=?, budget_answered_at=datetime('now','localtime') WHERE id=?", ok ? 'aprobado' : 'rechazado', o.id);
  addEvent(o.id, 'budget', ok ? 'Presupuesto aprobado' : 'Presupuesto rechazado', true, req.user.id);
  if (ok && ['open', 'budget'].includes(o.status_kind)) { const rs = statusByKind('repair'); if (rs) setStatus(o, rs.id, req.user, '', true); }
  return getOrder(o.id);
}));

r.post('/:id/deliver', h((req) => {
  const o = getOrder(req.params.id);
  if (o.status_kind === 'delivered') throw bad('Esta orden ya fue entregada');
  const b = req.body || {};
  if (b.warranty_days !== undefined && b.warranty_days !== '' && b.warranty_days !== null && num(b.warranty_days, -1) < 0) {
    throw bad('Los días de garantía no pueden ser negativos');
  }
  tx(() => {
    if (b.checklist_out) q.run('UPDATE orders SET checklist_out=? WHERE id=?', JSON.stringify(b.checklist_out), o.id);
    if (b.warranty_days !== undefined && b.warranty_days !== '' && b.warranty_days !== null) q.run('UPDATE orders SET warranty_days=? WHERE id=?', Math.round(num(b.warranty_days)), o.id);
    if (b.payment && num(b.payment.amount) > 0) {
      if (!can(req.user, 'cash')) throw bad('No tenés permiso para registrar cobros');
      registerPayment(o, b.payment, req.user);
    }
    const fresh = getOrder(o.id);
    if (b.to_account && fresh.balance > 0) {
      if (!can(req.user, 'accounts')) throw bad('No tenés permiso para cuentas corrientes');
      q.run("INSERT INTO account_movements(customer_id,type,amount,description,order_id,user_id) VALUES(?, 'cargo', ?, ?, ?, ?)", o.customer_id, fresh.balance, `Saldo orden ${o.code}`, o.id, req.user.id);
      addEvent(o.id, 'payment', `Saldo ${money(fresh.balance)} a cuenta corriente`, false, req.user.id);
    }
    const ds = statusByKind('delivered');
    setStatus(getOrder(o.id), ds.id, req.user, str(b.note), true);
  });
  return getOrder(o.id);
}));

export default r;
