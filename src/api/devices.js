// Equipos en venta: celulares nuevos y usados, computadoras, etc. Costos, ganancia, reservas con seña, venta con permuta y garantía.
import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { q, tx, UPLOADS_DIR } from '../db.js';
import { h, bad, notFound, num, str, money, fdate, getSettings, randToken, fill, waLink, publicUrl } from '../util.js';
import { perm, can } from '../auth.js';
import { internalCode, barcodeOwner } from '../barcode.js';

const r = Router();
export default r;

const today = () => q.get("SELECT date('now','localtime') d").d;
export const ORIGINS = { proveedor: 'Compra a proveedor', particular: 'Compra a particular', permuta: 'Parte de pago (permuta)', abandonado: 'Abandonado en el taller' };
export const DSTATUS = { preparacion: 'En preparación', venta: 'A la venta', reservado: 'Reservado', vendido: 'Vendido', baja: 'Dado de baja' };
const KINDS = ['celular', 'computadora', 'notebook', 'tablet', 'otro'];
const FIELDS = ['kind', 'condition', 'brand', 'model', 'imei', 'imei2', 'serial', 'storage', 'ram', 'color', 'battery', 'grade', 'cpu', 'disk', 'screen', 'specs', 'includes', 'notes', 'public_notes', 'location', 'price', 'warranty_days', 'barcode'];
const COST_FIELDS = ['purchase_cost', 'purchase_cash_id', 'purchase_paid', 'total_cost', 'extra_cost', 'profit', 'margin', 'potential_profit', 'sale_fee', 'sale_cash_ids', 'supplier_id', 'supplier_name', 'seller_name'];

export const deviceName = (d) => [d.brand, d.model].filter(Boolean).join(' ') || 'Equipo';
export function deviceDetailText(d) {
  const parts = [];
  if (d.condition) parts.push(d.condition === 'nuevo' ? 'Nuevo' : `Usado${d.grade ? ' · estado ' + d.grade : ''}`);
  if (d.storage) parts.push(d.storage);
  if (d.ram) parts.push(`${d.ram} RAM`);
  if (d.color) parts.push(d.color);
  if (d.battery) parts.push(`Batería ${d.battery}%`);
  if (d.cpu) parts.push(d.cpu);
  if (d.disk) parts.push(d.disk);
  if (d.screen) parts.push(d.screen);
  return parts.join(' · ');
}
const SELECT = `SELECT d.*, s.name supplier_name, sc.name seller_name, c.name customer_name, rc.name reserved_name,
  COALESCE((SELECT SUM(qty*amount) FROM device_costs WHERE device_id=d.id),0) extra_cost,
  (SELECT filename FROM device_photos WHERE device_id=d.id ORDER BY id LIMIT 1) photo
  FROM devices d LEFT JOIN suppliers s ON s.id=d.supplier_id LEFT JOIN customers sc ON sc.id=d.seller_customer_id
  LEFT JOIN customers c ON c.id=d.customer_id LEFT JOIN customers rc ON rc.id=d.reserved_customer_id`;

export function enrich(d) {
  d.total_cost = (d.purchase_cost || 0) + (d.extra_cost || 0);
  if (d.status === 'vendido') { d.profit = (d.sale_total || 0) - d.total_cost - (d.sale_fee || 0); d.margin = d.total_cost ? Math.round((d.profit / d.total_cost) * 100) : null; }
  else d.potential_profit = (d.price || 0) - d.total_cost;
  const ref = d.status === 'vendido' ? d.sold_at : null;
  const start = d.listed_at || d.created_at;
  d.days = start ? Math.max(0, Math.round(((ref ? new Date(ref.replace(' ', 'T')) : new Date()) - new Date(start.replace(' ', 'T'))) / 86400000)) : 0;
  d.name = deviceName(d);
  return d;
}
const strip = (d, user) => { if (!can(user, 'devices.cost')) for (const k of COST_FIELDS) delete d[k]; return d; };
export const getDevice = (id) => { const d = q.get(`${SELECT} WHERE d.id=?`, id); if (!d) throw notFound('Equipo no encontrado'); return enrich(d); };
const event = (id, type, message, userId) => q.run('INSERT INTO device_events(device_id,type,message,user_id) VALUES(?,?,?,?)', id, type, message, userId);
const cashIn = (o) => q.run('INSERT INTO cash_movements(type,category,method,amount,description,device_id,customer_id,user_id) VALUES(?,?,?,?,?,?,?,?)',
  o.type, o.category, o.method || 'Efectivo', o.amount, o.description, o.device_id, o.customer_id || null, o.user_id).lastInsertRowid;
const feePct = (method) => num((getSettings().payment_fees || {})[method]);

function values(b) {
  return FIELDS.map((k) => {
    if (k === 'kind') return KINDS.includes(String(b.kind || '').toLowerCase()) ? String(b.kind).toLowerCase() : 'celular';
    if (k === 'condition') return b.condition === 'nuevo' ? 'nuevo' : 'usado';
    if (k === 'price') return num(b.price);
    if (k === 'battery') return b.battery === '' || b.battery == null ? null : Math.max(0, Math.min(100, Math.round(num(b.battery))));
    if (k === 'warranty_days') return b.warranty_days === '' || b.warranty_days == null ? null : Math.round(num(b.warranty_days));
    if (k === 'imei' || k === 'imei2') return str(b[k])?.replace(/\s/g, '') || null;
    return str(b[k]) || null;
  });
}

// ---------- Listado y estadísticas ----------
r.get('/', perm('devices.view'), h((req) => {
  const where = ['1=1']; const p = [];
  const st = req.query.status;
  if (st === 'stock') where.push("d.status IN ('preparacion','venta','reservado')");
  else if (st && DSTATUS[st]) { where.push('d.status=?'); p.push(st); }
  else where.push("d.status<>'baja'");
  if (req.query.kind) { where.push('d.kind=?'); p.push(req.query.kind); }
  if (req.query.condition) { where.push('d.condition=?'); p.push(req.query.condition); }
  if (req.query.q) { where.push("(d.code || ' ' || COALESCE(d.brand,'') || ' ' || COALESCE(d.model,'') || ' ' || COALESCE(d.imei,'') || ' ' || COALESCE(d.serial,'') || ' ' || COALESCE(d.barcode,'') || ' ' || COALESCE(d.color,'') || ' ' || COALESCE(d.storage,'')) LIKE ?"); p.push(`%${req.query.q}%`); }
  if (req.query.from) { where.push('date(d.sold_at)>=?'); p.push(req.query.from); }
  if (req.query.to) { where.push('date(d.sold_at)<=?'); p.push(req.query.to); }
  return q.all(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY CASE d.status WHEN 'reservado' THEN 0 WHEN 'venta' THEN 1 WHEN 'preparacion' THEN 2 ELSE 3 END, COALESCE(d.sold_at,d.created_at) DESC LIMIT 2000`, ...p)
    .map((d) => strip(enrich(d), req.user));
}));

export function deviceStats(from, to) {
  const sold = q.all(`${SELECT} WHERE d.status='vendido' AND date(d.sold_at) BETWEEN ? AND ?`, from, to).map(enrich);
  const stock = q.all(`${SELECT} WHERE d.status IN ('preparacion','venta','reservado')`).map(enrich);
  const sum = (a, f) => a.reduce((s, x) => s + (f(x) || 0), 0);
  const group = (list, key, label = (k) => k) => Object.values(list.reduce((m, d) => {
    const k = key(d); m[k] ||= { k: label(k), n: 0, total: 0, profit: 0 }; m[k].n++; m[k].total += d.sale_total || 0; m[k].profit += d.profit || 0; return m;
  }, {})).sort((a, b) => b.profit - a.profit);
  const revenue = sum(sold, (d) => d.sale_total); const cost = sum(sold, (d) => d.total_cost); const fees = sum(sold, (d) => d.sale_fee); const profit = sum(sold, (d) => d.profit);
  return {
    from, to,
    sold: { n: sold.length, revenue, cost, fees, profit, margin: cost ? Math.round((profit / cost) * 100) : null, avg_days: sold.length ? Math.round(sum(sold, (d) => d.days) / sold.length) : null, avg_profit: sold.length ? profit / sold.length : 0 },
    byKind: group(sold, (d) => `${d.kind}|${d.condition}`, (k) => { const [a, b] = k.split('|'); return `${a[0].toUpperCase() + a.slice(1)} ${b}`; }),
    byOrigin: group(sold, (d) => d.origin, (k) => ORIGINS[k] || k),
    top: [...sold].sort((a, b) => b.profit - a.profit).slice(0, 8).map((d) => ({ id: d.id, code: d.code, name: d.name, profit: d.profit, sale_total: d.sale_total, days: d.days })),
    stock: { n: stock.length, for_sale: stock.filter((d) => d.status === 'venta').length, reserved: stock.filter((d) => d.status === 'reservado').length, preparing: stock.filter((d) => d.status === 'preparacion').length,
      cost: sum(stock, (d) => d.total_cost), price: sum(stock.filter((d) => d.status !== 'preparacion'), (d) => d.price), potential: sum(stock.filter((d) => d.status !== 'preparacion'), (d) => d.potential_profit) },
    stale: stock.filter((d) => d.status === 'venta' && d.days >= 45).sort((a, b) => b.days - a.days).slice(0, 15).map((d) => ({ id: d.id, code: d.code, name: d.name, days: d.days, price: d.price, total_cost: d.total_cost })),
    monthly: q.all(`SELECT strftime('%Y-%m', d.sold_at) m, COUNT(*) n, SUM(d.sale_total) total,
      SUM(d.sale_total - d.purchase_cost - COALESCE((SELECT SUM(qty*amount) FROM device_costs WHERE device_id=d.id),0) - COALESCE(d.sale_fee,0)) profit
      FROM devices d WHERE d.status='vendido' AND date(d.sold_at) >= date('now','localtime','start of month','-11 months') GROUP BY m ORDER BY m`),
  };
}
r.get('/stats', perm('devices.cost'), h((req) => deviceStats(req.query.from || today().slice(0, 8) + '01', req.query.to || today())));

r.get('/:id', perm('devices.view'), h((req) => {
  const d = getDevice(req.params.id);
  d.photos = q.all('SELECT * FROM device_photos WHERE device_id=? ORDER BY id', d.id);
  d.events = q.all('SELECT e.*, u.name user_name FROM device_events e LEFT JOIN users u ON u.id=e.user_id WHERE device_id=? ORDER BY e.id DESC', d.id);
  if (can(req.user, 'devices.cost')) {
    d.costs = q.all('SELECT dc.*, u.name user_name FROM device_costs dc LEFT JOIN users u ON u.id=dc.user_id WHERE device_id=? ORDER BY dc.id', d.id);
    d.cash = q.all('SELECT * FROM cash_movements WHERE device_id=? ORDER BY id', d.id);
  }
  d.payments = q.all("SELECT id,type,category,method,amount,description,created_at FROM cash_movements WHERE device_id=? AND category IN ('Venta de equipos','Devolución de seña') ORDER BY id", d.id);
  d.trade_in = d.trade_in_device_id ? q.get('SELECT id,code,brand,model FROM devices WHERE id=?', d.trade_in_device_id) : null;
  d.traded_for = d.origin_device_id ? q.get('SELECT id,code,brand,model FROM devices WHERE id=?', d.origin_device_id) : null;
  d.origin_order = d.origin_order_id ? q.get('SELECT id,code FROM orders WHERE id=?', d.origin_order_id) : null;
  d.link = `${publicUrl(req)}/e/${d.token}`;
  return strip(d, req.user);
}));

// ---------- Alta / edición ----------
r.post('/', perm('devices.edit'), h((req) => {
  const b = req.body || {};
  if (!str(b.brand) && !str(b.model)) throw bad('Escribí la marca o el modelo del equipo');
  if (b.barcode) { const own = barcodeOwner(b.barcode); if (own) throw bad(`Ese código de barras ya lo usa ${own}`); }
  const origin = ORIGINS[b.origin] ? b.origin : 'proveedor';
  const cost = num(b.purchase_cost);
  const id = tx(() => {
    const id = q.run(`INSERT INTO devices(${FIELDS.join(',')},token,origin,supplier_id,seller_customer_id,origin_order_id,purchase_cost,purchase_date,status,listed_at,user_id)
      VALUES(${FIELDS.map(() => '?').join(',')},?,?,?,?,?,?,?,?,?,?)`, ...values(b), randToken(14), origin, b.supplier_id || null, b.seller_customer_id || null, b.origin_order_id || null,
      cost, str(b.purchase_date) || today(), b.status === 'venta' ? 'venta' : 'preparacion', b.status === 'venta' ? q.get("SELECT datetime('now','localtime') d").d : null, req.user.id).lastInsertRowid;
    q.run('UPDATE devices SET code=?, barcode=COALESCE(barcode,?) WHERE id=?', `EQ-${String(id).padStart(5, '0')}`, internalCode('device', id), id);
    if (cost > 0 && b.purchase_paid && ['proveedor', 'particular'].includes(origin)) {
      const cid = cashIn({ type: 'egreso', category: 'Compra de equipos', method: b.purchase_method, amount: cost, description: `Compra equipo EQ-${String(id).padStart(5, '0')} ${[b.brand, b.model].filter(Boolean).join(' ')}`, device_id: id, user_id: req.user.id });
      q.run('UPDATE devices SET purchase_paid=1, purchase_cash_id=? WHERE id=?', cid, id);
    }
    event(id, 'created', `Equipo cargado · ${ORIGINS[origin]}`, req.user.id);
    if (b.origin_order_id) {
      const o = q.get('SELECT code FROM orders WHERE id=?', b.origin_order_id);
      if (o) q.run("INSERT INTO order_events(order_id,type,message,public,user_id) VALUES(?,'note',?,0,?)", b.origin_order_id, `Equipo pasado a la venta como EQ-${String(id).padStart(5, '0')}`, req.user.id);
    }
    return id;
  });
  return strip(getDevice(id), req.user);
}));

r.put('/:id', perm('devices.edit'), h((req) => {
  const d = getDevice(req.params.id);
  const b = req.body || {};
  if (b.barcode) { const own = barcodeOwner(b.barcode, { device: d.id }); if (own) throw bad(`Ese código de barras ya lo usa ${own}`); }
  tx(() => {
    q.run(`UPDATE devices SET ${FIELDS.map((k) => `${k}=?`).join(',')}, updated_at=datetime('now','localtime') WHERE id=?`, ...values({ ...d, ...b }), d.id);
    if (can(req.user, 'devices.cost') && b.purchase_cost !== undefined) {
      const cost = num(b.purchase_cost);
      q.run('UPDATE devices SET purchase_cost=?, origin=?, supplier_id=?, seller_customer_id=?, purchase_date=? WHERE id=?', cost, ORIGINS[b.origin] ? b.origin : d.origin,
        b.supplier_id === undefined ? d.supplier_id : b.supplier_id || null, b.seller_customer_id === undefined ? d.seller_customer_id : b.seller_customer_id || null, str(b.purchase_date) || d.purchase_date, d.id);
      if (d.purchase_cash_id) q.run('UPDATE cash_movements SET amount=? WHERE id=?', cost, d.purchase_cash_id);
      if (cost !== d.purchase_cost) event(d.id, 'edit', `Costo de compra: ${money(d.purchase_cost)} → ${money(cost)}`, req.user.id);
    }
    if (num(b.price) !== d.price && b.price !== undefined) event(d.id, 'price', `Precio de venta: ${money(d.price)} → ${money(num(b.price))}`, req.user.id);
  });
  return strip(getDevice(d.id), req.user);
}));

r.post('/:id/status', perm('devices.edit'), h((req) => {
  const d = getDevice(req.params.id);
  const st = req.body?.status;
  if (!['preparacion', 'venta', 'baja'].includes(st)) throw bad('Estado inválido');
  if (['vendido', 'reservado'].includes(d.status)) throw bad(d.status === 'vendido' ? 'El equipo ya está vendido. Para volver atrás anulá la venta.' : 'El equipo está reservado. Primero cancelá la reserva.');
  q.run(`UPDATE devices SET status=?, listed_at=COALESCE(listed_at, CASE WHEN ?='venta' THEN datetime('now','localtime') END), updated_at=datetime('now','localtime') WHERE id=?`, st, st, d.id);
  event(d.id, 'status', `Estado: ${DSTATUS[st]}${req.body?.note ? ' · ' + str(req.body.note) : ''}`, req.user.id);
  return strip(getDevice(d.id), req.user);
}));

r.post('/:id/barcode', perm('devices.edit'), h((req) => {
  const d = getDevice(req.params.id);
  const code = str(req.body?.barcode) || internalCode('device', d.id);
  const own = barcodeOwner(code, { device: d.id });
  if (own) throw bad(`Ese código de barras ya lo usa ${own}`);
  q.run('UPDATE devices SET barcode=? WHERE id=?', code, d.id);
  return { barcode: code };
}));

r.delete('/:id', perm('devices.edit'), h((req) => {
  const d = getDevice(req.params.id);
  if (d.status === 'vendido') throw bad('No se puede borrar un equipo vendido. Anulá la venta primero.');
  if (d.deposit > 0) throw bad('El equipo tiene una seña. Cancelá la reserva primero.');
  tx(() => {
    for (const c of q.all('SELECT * FROM device_costs WHERE device_id=?', d.id)) undoCost(c, d, req.user.id);
    if (d.purchase_cash_id) q.run('DELETE FROM cash_movements WHERE id=?', d.purchase_cash_id);
    for (const ph of q.all('SELECT filename FROM device_photos WHERE device_id=?', d.id)) fs.rmSync(path.join(UPLOADS_DIR, ph.filename), { force: true });
    q.run('UPDATE devices SET trade_in_device_id=NULL WHERE trade_in_device_id=?', d.id);
    q.run('DELETE FROM devices WHERE id=?', d.id);
  });
  return { ok: true };
}));

// ---------- Costos: repuestos del stock, mano de obra de la lista de precios, servicios y gastos ----------
function undoCost(c, d, userId) {
  if (c.product_id && c.stock_applied) {
    q.run('UPDATE products SET stock=stock+? WHERE id=?', c.qty, c.product_id);
    q.run("INSERT INTO stock_movements(product_id,qty,type,ref,note,user_id) VALUES(?,?,'devolucion',?,'Quitado del equipo',?)", c.product_id, c.qty, `Equipo ${d.code}`, userId);
  }
  if (c.cash_id) q.run('DELETE FROM cash_movements WHERE id=?', c.cash_id);
  q.run('DELETE FROM device_costs WHERE id=?', c.id);
}
r.post('/:id/costs', perm('devices.cost'), h((req) => {
  const d = getDevice(req.params.id);
  if (d.status === 'vendido') throw bad('El equipo ya está vendido');
  const b = req.body || {};
  tx(() => {
    if (b.kind === 'repuesto' && b.product_id) {
      const pr = q.get('SELECT * FROM products WHERE id=?', b.product_id);
      if (!pr) throw bad('Repuesto no encontrado');
      const qty = num(b.qty, 1) || 1; const apply = b.apply_stock !== false;
      q.run("INSERT INTO device_costs(device_id,kind,description,product_id,qty,amount,stock_applied,user_id) VALUES(?,'repuesto',?,?,?,?,?,?)", d.id, str(b.description) || pr.name, pr.id, qty, b.amount !== undefined && b.amount !== '' ? num(b.amount) : pr.cost, apply ? 1 : 0, req.user.id);
      if (apply) {
        q.run('UPDATE products SET stock=stock-? WHERE id=?', qty, pr.id);
        q.run("INSERT INTO stock_movements(product_id,qty,type,ref,user_id) VALUES(?,?,'uso_reparacion',?,?)", pr.id, -qty, `Equipo ${d.code}`, req.user.id);
      }
      event(d.id, 'cost', `Repuesto: ${pr.name}${qty !== 1 ? ' x' + qty : ''}`, req.user.id);
    } else if (b.kind === 'mano_obra' && b.price_id) {
      const pr = q.get('SELECT p.*, s.name service_name FROM prices p JOIN services s ON s.id=p.service_id WHERE p.id=?', b.price_id);
      if (!pr) throw bad('Precio no encontrado en la lista');
      const desc = `${pr.service_name}${pr.variant ? ' (' + pr.variant + ')' : ''}`;
      q.run("INSERT INTO device_costs(device_id,kind,description,price_id,qty,amount,user_id) VALUES(?,'mano_obra',?,?,1,?,?)", d.id, desc, pr.id, b.amount !== undefined && b.amount !== '' ? num(b.amount) : pr.price, req.user.id);
      event(d.id, 'cost', `Mano de obra: ${desc}`, req.user.id);
    } else {
      const kind = ['mano_obra', 'servicio', 'otro'].includes(b.kind) ? b.kind : 'otro';
      if (!str(b.description)) throw bad('Escribí una descripción');
      const amount = num(b.amount);
      let cashId = null;
      if (b.paid_cash && amount > 0) cashId = cashIn({ type: 'egreso', category: 'Compra de equipos', method: b.method, amount, description: `Gasto equipo ${d.code}: ${str(b.description)}`, device_id: d.id, user_id: req.user.id });
      q.run('INSERT INTO device_costs(device_id,kind,description,qty,amount,cash_id,user_id) VALUES(?,?,?,1,?,?,?)', d.id, kind, str(b.description), amount, cashId, req.user.id);
      event(d.id, 'cost', `${kind === 'servicio' ? 'Servicio' : kind === 'mano_obra' ? 'Mano de obra' : 'Gasto'}: ${str(b.description)}`, req.user.id);
    }
  });
  return strip(getDevice(d.id), req.user);
}));
r.delete('/:id/costs/:cid', perm('devices.cost'), h((req) => {
  const d = getDevice(req.params.id);
  if (d.status === 'vendido') throw bad('El equipo ya está vendido');
  const c = q.get('SELECT * FROM device_costs WHERE id=? AND device_id=?', req.params.cid, d.id);
  if (!c) throw notFound('Costo no encontrado');
  tx(() => { undoCost(c, d, req.user.id); event(d.id, 'cost', `Quitado: ${c.description}`, req.user.id); });
  return { ok: true };
}));

// ---------- Fotos ----------
r.post('/:id/photos', perm('devices.edit'), h((req) => {
  const d = getDevice(req.params.id);
  const m = /^data:image\/(png|jpe?g|webp);base64,(.+)$/.exec(req.body?.data || '');
  if (!m) throw bad('Imagen inválida');
  const ext = m[1] === 'png' ? 'png' : m[1] === 'webp' ? 'webp' : 'jpg';
  const filename = `${d.code}-${randToken(16)}.${ext}`;
  fs.writeFileSync(path.join(UPLOADS_DIR, filename), Buffer.from(m[2], 'base64'));
  q.run('INSERT INTO device_photos(device_id,filename) VALUES(?,?)', d.id, filename);
  return { ok: true };
}));
r.delete('/:id/photos/:pid', perm('devices.edit'), h((req) => {
  const ph = q.get('SELECT * FROM device_photos WHERE id=? AND device_id=?', req.params.pid, req.params.id);
  if (ph) { fs.rmSync(path.join(UPLOADS_DIR, ph.filename), { force: true }); q.run('DELETE FROM device_photos WHERE id=?', ph.id); }
  return { ok: true };
}));

// ---------- Reserva con seña ----------
r.post('/:id/reserve', perm('devices.sell'), h((req) => {
  const d = getDevice(req.params.id);
  const b = req.body || {};
  if (!['venta', 'preparacion', 'reservado'].includes(d.status)) throw bad('Este equipo no se puede reservar');
  if (!b.customer_id) throw bad('Elegí el cliente que reserva');
  if (d.status === 'reservado' && d.reserved_customer_id && Number(b.customer_id) !== d.reserved_customer_id) throw bad('El equipo ya está reservado por otro cliente');
  const amount = num(b.deposit);
  const cus = q.get('SELECT name FROM customers WHERE id=?', b.customer_id);
  if (!cus) throw bad('Cliente no encontrado');
  tx(() => {
    q.run("UPDATE devices SET status='reservado', reserved_customer_id=?, reserved_until=?, reserved_note=?, deposit=deposit+?, updated_at=datetime('now','localtime') WHERE id=?", b.customer_id, str(b.until), str(b.note), amount, d.id);
    if (amount > 0) {
      cashIn({ type: 'ingreso', category: 'Venta de equipos', method: b.method, amount, description: `Seña equipo ${d.code} ${d.name}`, device_id: d.id, customer_id: b.customer_id, user_id: req.user.id });
      const fee = Math.round(amount * feePct(b.method)) / 100;
      if (fee > 0) {
        cashIn({ type: 'egreso', category: 'Comisiones de cobro', method: b.method, amount: fee, description: `Comisión ${b.method} · seña ${d.code}`, device_id: d.id, user_id: req.user.id });
        q.run('UPDATE devices SET sale_fee=COALESCE(sale_fee,0)+? WHERE id=?', fee, d.id);
      }
    }
    event(d.id, 'reserve', `Reservado por ${cus.name}${amount ? ' · seña ' + money(amount) + ' (' + (b.method || 'Efectivo') + ')' : ''}${b.until ? ' · hasta el ' + fdate(b.until) : ''}`, req.user.id);
  });
  return strip(getDevice(d.id), req.user);
}));
r.post('/:id/unreserve', perm('devices.sell'), h((req) => {
  const d = getDevice(req.params.id);
  if (d.status !== 'reservado') throw bad('El equipo no está reservado');
  const b = req.body || {};
  tx(() => {
    if (d.deposit > 0 && b.refund) {
      cashIn({ type: 'egreso', category: 'Devolución de seña', method: b.method, amount: d.deposit, description: `Devolución de seña equipo ${d.code}`, device_id: d.id, customer_id: d.reserved_customer_id, user_id: req.user.id });
    }
    q.run("UPDATE devices SET status='venta', reserved_customer_id=NULL, reserved_until=NULL, reserved_note=NULL, deposit=0, updated_at=datetime('now','localtime') WHERE id=?", d.id);
    event(d.id, 'reserve', `Reserva cancelada${d.deposit > 0 ? (b.refund ? ` · se devolvió la seña de ${money(d.deposit)}` : ` · la seña de ${money(d.deposit)} quedó para el negocio`) : ''}`, req.user.id);
  });
  return strip(getDevice(d.id), req.user);
}));

// ---------- Venta (con permuta, comisión y garantía) ----------
r.post('/:id/sell', perm('devices.sell'), h((req) => {
  const d = getDevice(req.params.id);
  const b = req.body || {};
  const s = getSettings();
  if (!['venta', 'reservado', 'preparacion'].includes(d.status)) throw bad('Este equipo no está disponible para vender');
  const customerId = b.customer_id || d.reserved_customer_id || null;
  const price = b.price !== undefined && b.price !== '' ? num(b.price) : d.price;
  const discount = num(b.discount);
  const total = Math.max(0, price - discount);
  if (!total) throw bad('Falta el precio de venta');
  const ti = b.trade_in && (str(b.trade_in.brand) || str(b.trade_in.model)) ? b.trade_in : null;
  const tiValue = ti ? num(ti.value) : 0;
  if (ti && !customerId) throw bad('Para recibir un equipo en parte de pago elegí el cliente');
  const method = b.method || 'Efectivo';
  const rest = total - (d.deposit || 0) - tiValue;
  const wdays = b.warranty_days !== undefined && b.warranty_days !== '' ? Math.round(num(b.warranty_days)) : (d.warranty_days ?? (d.condition === 'nuevo' ? s.device_warranty_new : s.device_warranty_used) ?? 0);
  const id = tx(() => {
    const cashIds = [];
    let tiId = null;
    if (ti) {
      tiId = q.run(`INSERT INTO devices(${FIELDS.join(',')},token,origin,seller_customer_id,origin_device_id,purchase_cost,purchase_date,status,user_id) VALUES(${FIELDS.map(() => '?').join(',')},?,'permuta',?,?,?,?,'preparacion',?)`,
        ...values({ condition: 'usado', ...ti, price: ti.price || 0 }), randToken(14), customerId, d.id, tiValue, today(), req.user.id).lastInsertRowid;
      q.run('UPDATE devices SET code=?, barcode=COALESCE(barcode,?) WHERE id=?', `EQ-${String(tiId).padStart(5, '0')}`, internalCode('device', tiId), tiId);
      event(tiId, 'created', `Recibido en parte de pago por ${d.code} ${d.name} · ${money(tiValue)}`, req.user.id);
    }
    let fee = 0;
    if (rest > 0) {
      cashIds.push(cashIn({ type: 'ingreso', category: 'Venta de equipos', method, amount: rest, description: `Venta equipo ${d.code} ${d.name}`, device_id: d.id, customer_id: customerId, user_id: req.user.id }));
      fee = b.fee !== undefined && b.fee !== '' ? num(b.fee) : Math.round(rest * feePct(method)) / 100;
      if (fee > 0) cashIds.push(cashIn({ type: 'egreso', category: 'Comisiones de cobro', method, amount: fee, description: `Comisión ${method} · venta ${d.code}`, device_id: d.id, user_id: req.user.id }));
    } else if (rest < 0) {
      cashIds.push(cashIn({ type: 'egreso', category: 'Compra de equipos', method, amount: -rest, description: `Diferencia de permuta · venta ${d.code}`, device_id: d.id, customer_id: customerId, user_id: req.user.id }));
    }
    q.run(`UPDATE devices SET status='vendido', customer_id=?, sold_at=datetime('now','localtime'), sale_price=?, sale_discount=?, sale_total=?, sale_method=?, sale_fee=COALESCE(sale_fee,0)+?,
      trade_in_value=?, trade_in_device_id=?, warranty_days=?, warranty_until=CASE WHEN ?>0 THEN date('now','localtime','+' || ? || ' days') END, sold_by=?, sale_cash_ids=?, sale_note=?, updated_at=datetime('now','localtime') WHERE id=?`,
      customerId, price, discount, total, method, fee, tiValue, tiId, wdays, wdays, wdays, req.user.id, JSON.stringify(cashIds), str(b.note), d.id);
    const cus = customerId ? q.get('SELECT name FROM customers WHERE id=?', customerId) : null;
    event(d.id, 'sold', `Vendido${cus ? ' a ' + cus.name : ''} · ${money(total)}${d.deposit ? ' (seña ' + money(d.deposit) + ')' : ''}${tiValue ? ' · permuta ' + money(tiValue) : ''} · ${method}`, req.user.id);
    return d.id;
  });
  return strip(getDevice(id), req.user);
}));

r.post('/:id/cancel-sale', perm('finance'), h((req) => {
  const d = getDevice(req.params.id);
  if (d.status !== 'vendido') throw bad('El equipo no está vendido');
  tx(() => {
    for (const cid of JSON.parse(d.sale_cash_ids || '[]')) q.run('DELETE FROM cash_movements WHERE id=?', cid);
    if (d.trade_in_device_id) {
      const t = q.get('SELECT status FROM devices WHERE id=?', d.trade_in_device_id);
      if (t && ['preparacion', 'venta'].includes(t.status)) {
        for (const c of q.all('SELECT * FROM device_costs WHERE device_id=?', d.trade_in_device_id)) undoCost(c, { code: 'permuta' }, req.user.id);
        q.run('DELETE FROM devices WHERE id=?', d.trade_in_device_id);
      } else if (t) throw bad('El equipo recibido en parte de pago ya fue vendido o reservado: no se puede anular automáticamente.');
    }
    const fees = q.get("SELECT COALESCE(SUM(amount),0) v FROM cash_movements WHERE device_id=? AND category='Comisiones de cobro'", d.id).v;
    const back = d.deposit > 0 && d.reserved_customer_id ? 'reservado' : 'venta';
    q.run(`UPDATE devices SET status=?, customer_id=NULL, sold_at=NULL, sale_price=NULL, sale_discount=0, sale_total=NULL, sale_method=NULL, sale_fee=?, trade_in_value=0, trade_in_device_id=NULL,
      warranty_until=NULL, sold_by=NULL, sale_cash_ids=NULL, sale_note=NULL WHERE id=?`, back, fees, d.id);
    event(d.id, 'sold', 'Venta anulada', req.user.id);
  });
  return strip(getDevice(d.id), req.user);
}));

// ---------- Ficha por WhatsApp ----------
export function deviceVars(d, req) {
  const s = getSettings();
  const wd = d.warranty_days ?? (d.condition === 'nuevo' ? s.device_warranty_new : s.device_warranty_used) ?? 0;
  return { equipo: d.name, detalle: deviceDetailText(d), precio: money(d.price), garantia_dias: wd, link: `${publicUrl(req)}/e/${d.token}`, negocio: s.business_name, direccion: s.address || '', horario: s.hours || '', codigo: d.code };
}
r.get('/:id/whatsapp', perm('devices.view'), h((req) => {
  const d = getDevice(req.params.id);
  const s = getSettings();
  const text = fill(s.tpl_device, deviceVars(d, req)).replace(/\n{2,}/g, '\n').trim();
  const phone = str(req.query.phone);
  return { text, url: phone ? waLink(phone, text, s.wa_country) : `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}` };
}));
