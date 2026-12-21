// Clientes, lista de precios (modelos, servicios, precios) y cotizador
import { Router } from 'express';
import { q, tx } from '../db.js';
import { h, bad, num, str, cleanEmail, getSettings } from '../util.js';
import { calcPrice } from '../pricing.js';
import { perm, can } from '../auth.js';
import { searchDevices, deviceBrands, useDevice, lookupImei } from '../device-catalog.js';
import { QUICK, TYPES } from '../data/catalogo-equipos.js';

export const customers = Router();
customers.use(perm('customers'));
const BAL = `COALESCE((SELECT SUM(CASE WHEN type='cargo' THEN amount ELSE -amount END) FROM account_movements WHERE customer_id=c.id),0)`;
customers.get('/', h((req) => {
  const seeAcc = can(req.user, 'accounts');
  if (req.query.debt && !seeAcc) throw Object.assign(new Error('No tenés permiso para esta acción'), { status: 403, expose: true });
  const s = req.query.q ? `%${req.query.q}%` : null;
  const where = s ? 'WHERE c.name LIKE ? OR c.phone LIKE ? OR c.email LIKE ? OR c.dni LIKE ?' : (req.query.debt ? `WHERE ${BAL} > 0.009` : '');
  const p = s ? [s, s, s, s] : [];
  const paged = req.query.paged === '1';
  const lim = Math.min(Math.max(Number(req.query.limit) || (paged ? 50 : 300), 1), 2000);
  const off = Math.max(Number(req.query.offset) || 0, 0);
  const rows = q.all(`SELECT c.*, (SELECT COUNT(*) FROM orders WHERE customer_id=c.id) orders_count, ${seeAcc ? BAL : '0'} balance,
    (SELECT MAX(created_at) FROM orders WHERE customer_id=c.id) last_order FROM customers c ${where} ORDER BY ${req.query.debt ? 'balance DESC' : 'c.id DESC'} LIMIT ? OFFSET ?`,
    ...p, lim, off);
  if (!seeAcc) for (const r of rows) delete r.balance;
  if (paged) {
    const total = q.get(`SELECT COUNT(*) n FROM customers c ${where}`, ...p).n;
    return { rows, total, limit: lim, offset: off };
  }
  return rows;
}));
customers.get('/:id', h((req) => {
  const seeAcc = can(req.user, 'accounts');
  const c = q.get(`SELECT c.*, ${seeAcc ? BAL : '0'} balance FROM customers c WHERE id=?`, req.params.id);
  if (!c) throw bad('Cliente no encontrado');
  if (!seeAcc) delete c.balance;
  c.orders = q.all(`SELECT o.id,o.code,o.brand,o.model,o.problem,o.created_at,o.delivered_at,o.warranty_until,s.name status_name,s.color status_color,
    COALESCE((SELECT SUM(qty*unit_price) FROM order_items WHERE order_id=o.id),0) total FROM orders o LEFT JOIN statuses s ON s.id=o.status_id WHERE customer_id=? ORDER BY o.id DESC`, c.id);
  c.account = seeAcc ? q.all('SELECT a.*, u.name user_name FROM account_movements a LEFT JOIN users u ON u.id=a.user_id WHERE customer_id=? ORDER BY a.id DESC', c.id) : [];
  c.sales = can(req.user, 'sales') ? q.all('SELECT * FROM sales WHERE customer_id=? ORDER BY id DESC LIMIT 50', c.id) : [];
  c.appointments = q.all('SELECT * FROM appointments WHERE customer_id=? ORDER BY date DESC LIMIT 20', c.id);
  return c;
}));
const C_FIELDS = ['name', 'phone', 'email', 'dni', 'address', 'notes'];
customers.post('/', h((req) => {
  const b = req.body || {};
  if (!str(b.name)) throw bad('Falta el nombre');
  b.email = cleanEmail(b.email);
  const id = q.run(`INSERT INTO customers(${C_FIELDS.join(',')}) VALUES(?,?,?,?,?,?)`, ...C_FIELDS.map((k) => str(b[k]))).lastInsertRowid;
  return q.get('SELECT * FROM customers WHERE id=?', id);
}));
customers.put('/:id', h((req) => {
  const b = req.body || {};
  if (!str(b.name)) throw bad('Falta el nombre');
  // Solo se valida si el email cambió: un registro viejo con email mal cargado se puede seguir editando
  const prev = q.get('SELECT email FROM customers WHERE id=?', req.params.id);
  if (str(b.email) !== (prev?.email ?? null)) b.email = cleanEmail(b.email);
  q.run(`UPDATE customers SET ${C_FIELDS.map((k) => `${k}=?`).join(',')} WHERE id=?`, ...C_FIELDS.map((k) => str(b[k])), req.params.id);
  return q.get('SELECT * FROM customers WHERE id=?', req.params.id);
}));
customers.delete('/:id', perm('customers.delete'), h((req) => {
  const id = req.params.id;
  if (q.get('SELECT COUNT(*) n FROM orders WHERE customer_id=?', id).n) throw bad('No se puede borrar: el cliente tiene órdenes');
  if (q.get('SELECT COUNT(*) n FROM account_movements WHERE customer_id=?', id).n) throw bad('No se puede borrar: el cliente tiene movimientos en cuenta corriente');
  if (q.get('SELECT COUNT(*) n FROM sales WHERE customer_id=?', id).n) throw bad('No se puede borrar: el cliente tiene ventas registradas');
  const hasDevices = q.get("SELECT 1 x FROM sqlite_master WHERE type='table' AND name='devices'");
  if (hasDevices) {
    if (q.get('SELECT COUNT(*) n FROM device_reservations WHERE customer_id=?', id).n) throw bad('No se puede borrar: el cliente tiene reservas de equipos');
    if (q.get('SELECT COUNT(*) n FROM devices WHERE customer_id=? AND deleted_at IS NULL', id).n) throw bad('No se puede borrar: el cliente tiene equipos comprados registrados');
  }
  q.run('DELETE FROM customers WHERE id=?', id);
  return { ok: true };
}));
customers.post('/:id/account', perm('accounts'), h((req) => {
  const b = req.body || {};
  if (!['cargo', 'pago'].includes(b.type)) throw bad('Tipo de movimiento inválido (debe ser cargo o pago)');
  const amount = num(b.amount);
  if (amount <= 0) throw bad('Monto inválido');
  const c = q.get('SELECT * FROM customers WHERE id=?', req.params.id);
  if (!c) throw bad('Cliente no encontrado');
  tx(() => {
    if (b.type === 'cargo') {
      q.run("INSERT INTO account_movements(customer_id,type,amount,description,user_id) VALUES(?,'cargo',?,?,?)", c.id, amount, str(b.description) || 'Cargo manual', req.user.id);
    } else {
      if (!can(req.user, 'cash')) throw bad('Sin permiso de caja');
      q.run("INSERT INTO account_movements(customer_id,type,amount,description,user_id) VALUES(?,'pago',?,?,?)", c.id, amount, str(b.description) || 'Pago a cuenta', req.user.id);
      q.run("INSERT INTO cash_movements(type,category,method,amount,description,customer_id,user_id) VALUES('ingreso','Cobro cuenta corriente',?,?,?,?,?)",
        b.method || 'Efectivo', amount, `Cobro cta. cte. ${c.name}`, c.id, req.user.id);
    }
  });
  return { ok: true };
}));

// ---------- Lista de precios ----------
export const catalog = Router();
catalog.get('/models', perm('prices.view'), h((req) => {
  const s = req.query.q ? `%${req.query.q}%` : '%';
  return q.all(`SELECT m.*, (SELECT COUNT(*) FROM prices WHERE model_id=m.id) prices_count FROM models m
    WHERE (m.brand || ' ' || m.model) LIKE ? ${req.query.brand ? 'AND m.brand=?' : ''} ORDER BY m.brand, m.model`, s, ...(req.query.brand ? [req.query.brand] : []));
}));
catalog.post('/models', perm('orders'), h((req) => {
  const brand = str(req.body?.brand); const model = str(req.body?.model);
  if (!brand || !model) throw bad('Completá marca y modelo');
  q.run('INSERT OR IGNORE INTO models(brand,model) VALUES(?,?)', brand, model);
  return q.get('SELECT * FROM models WHERE brand=? AND model=?', brand, model);
}));
catalog.put('/models/:id', perm('prices.edit'), h((req) => {
  q.run('UPDATE models SET brand=?, model=? WHERE id=?', str(req.body?.brand), str(req.body?.model), req.params.id);
  return { ok: true };
}));
catalog.delete('/models/:id', perm('prices.edit'), h((req) => { q.run('DELETE FROM models WHERE id=?', req.params.id); return { ok: true }; }));

catalog.get('/services', perm('prices.view'), h(() => q.all('SELECT * FROM services ORDER BY active DESC, name')));
catalog.post('/services', perm('prices.edit'), h((req) => {
  const b = req.body || {};
  if (!str(b.name)) throw bad('Falta el nombre');
  const id = q.run('INSERT INTO services(name,warranty_days,minutes,active) VALUES(?,?,?,1)', str(b.name), num(b.warranty_days, 30), num(b.minutes, 60)).lastInsertRowid;
  return q.get('SELECT * FROM services WHERE id=?', id);
}));
catalog.put('/services/:id', perm('prices.edit'), h((req) => {
  const b = req.body || {};
  q.run('UPDATE services SET name=?, warranty_days=?, minutes=?, active=? WHERE id=?', str(b.name), num(b.warranty_days), num(b.minutes), b.active === false || b.active === 0 ? 0 : 1, req.params.id);
  return { ok: true };
}));
catalog.delete('/services/:id', perm('prices.edit'), h((req) => { q.run('DELETE FROM services WHERE id=?', req.params.id); return { ok: true }; }));

const PRICE_SELECT = `SELECT p.*, m.brand, m.model, s.name service_name, s.warranty_days, pr.name product_name, pr.stock product_stock, pr.cost product_cost
  FROM prices p LEFT JOIN models m ON m.id=p.model_id JOIN services s ON s.id=p.service_id LEFT JOIN products pr ON pr.id=p.product_id`;
catalog.get('/prices', perm('prices.view'), h((req) => {
  const where = []; const p = [];
  if (req.query.model_id) { where.push('p.model_id=?'); p.push(req.query.model_id); }
  if (req.query.brand) { where.push('m.brand=?'); p.push(req.query.brand); }
  if (req.query.service_id) { where.push('p.service_id=?'); p.push(req.query.service_id); }
  if (req.query.q) { where.push("(m.brand || ' ' || m.model || ' ' || s.name) LIKE ?"); p.push(`%${req.query.q}%`); }
  return q.all(`${PRICE_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY m.brand, m.model, s.name, p.variant LIMIT 3000`, ...p);
}));
// ---- Cálculo automático: repuesto + envío + mano de obra % (redondeo hacia arriba) ----
const pricingDefaults = () => { const s = getSettings(); return { labor_pct: num(s.labor_pct, 100), shipping_cost: num(s.shipping_cost), price_round_step: num(s.price_round_step) }; };
// Devuelve los campos de cálculo a guardar o null si el pedido no trae cálculo.
// part_cost: número → precio calculado; null o '' → vuelve a precio manual.
function calcFields(b, cur = {}) {
  if (!('part_cost' in b)) return null;
  if (b.part_cost === null || b.part_cost === '') return { part_cost: null, shipping_cost: null, labor_pct: null, price: undefined };
  const part = num(b.part_cost);
  if (part < 0) throw bad('El costo del repuesto no puede ser negativo');
  const shipping = 'shipping_cost' in b ? (b.shipping_cost === '' || b.shipping_cost === null ? null : num(b.shipping_cost)) : cur.shipping_cost ?? null;
  const pct = 'labor_pct' in b ? (b.labor_pct === '' || b.labor_pct === null ? null : num(b.labor_pct)) : cur.labor_pct ?? null;
  if (pct !== null && (pct < 0 || pct > 1000)) throw bad('El porcentaje de mano de obra debe estar entre 0 y 1000');
  return { part_cost: part, shipping_cost: shipping, labor_pct: pct, price: computePrice({ part_cost: part, shipping_cost: shipping, labor_pct: pct }) };
}
function computePrice(row, d = pricingDefaults()) {
  return calcPrice({ part: row.part_cost, shipping: row.shipping_cost ?? d.shipping_cost, pct: row.labor_pct ?? d.labor_pct, step: d.price_round_step }).price;
}
catalog.get('/pricing', perm('prices.edit'), h(() => pricingDefaults()));
catalog.post('/pricing/preview', perm('prices.edit'), h((req) => {
  const b = req.body || {}; const d = pricingDefaults();
  return { ...calcPrice({ part: num(b.part_cost), shipping: b.shipping_cost === '' || b.shipping_cost == null ? d.shipping_cost : num(b.shipping_cost), pct: b.labor_pct === '' || b.labor_pct == null ? d.labor_pct : num(b.labor_pct), step: d.price_round_step }), defaults: d };
}));
// Recalcula los precios automáticos (por ejemplo, después de cambiar el % de mano de obra o el envío)
catalog.post('/prices/recalc', perm('prices.edit'), h((req) => {
  const b = req.body || {};
  const where = ['part_cost IS NOT NULL']; const p = [];
  if (b.brand) { where.push('model_id IN (SELECT id FROM models WHERE brand=?)'); p.push(b.brand); }
  if (b.service_id) { where.push('service_id=?'); p.push(b.service_id); }
  const setPct = b.labor_pct !== undefined && b.labor_pct !== '' && b.labor_pct !== null ? num(b.labor_pct) : undefined;
  const setShip = b.shipping_cost !== undefined && b.shipping_cost !== '' && b.shipping_cost !== null ? num(b.shipping_cost) : undefined;
  if (setPct !== undefined && (setPct < 0 || setPct > 1000)) throw bad('El porcentaje de mano de obra debe estar entre 0 y 1000');
  const partPct = num(b.part_pct); // actualizar el costo de los repuestos (inflación, dólar)
  if (partPct <= -100) throw bad('El ajuste del costo del repuesto debe ser mayor a -100 %');
  const rows = q.all(`SELECT * FROM prices WHERE ${where.join(' AND ')}`, ...p);
  const d = pricingDefaults(); let changed = 0;
  tx(() => {
    for (const row of rows) {
      if (setPct !== undefined) row.labor_pct = setPct;
      if (setShip !== undefined) row.shipping_cost = setShip;
      if (partPct) row.part_cost = Math.round(row.part_cost * (1 + partPct / 100) * 100) / 100;
      const np = computePrice(row, d);
      if (np !== row.price) changed++;
      q.run("UPDATE prices SET price=?, part_cost=?, labor_pct=?, shipping_cost=?, updated_at=datetime('now','localtime') WHERE id=?", np, row.part_cost, row.labor_pct, row.shipping_cost, row.id);
    }
  });
  return { updated: rows.length, changed };
}));
catalog.post('/prices', perm('prices.edit'), h((req) => {
  const b = req.body || {};
  if (!b.service_id) throw bad('Elegí un servicio');
  const c = calcFields(b);
  if (c && c.price !== undefined) b.price = c.price;
  const ex = q.get('SELECT id FROM prices WHERE model_id IS ? AND service_id=? AND variant=?', b.model_id || null, b.service_id, str(b.variant) || '');
  let id = ex?.id;
  if (ex) q.run("UPDATE prices SET price=?, product_id=?, updated_at=datetime('now','localtime') WHERE id=?", num(b.price), b.product_id || null, ex.id);
  else id = q.run('INSERT INTO prices(model_id,service_id,variant,price,product_id) VALUES(?,?,?,?,?)', b.model_id || null, b.service_id, str(b.variant) || '', num(b.price), b.product_id || null).lastInsertRowid;
  if (c) q.run('UPDATE prices SET part_cost=?, shipping_cost=?, labor_pct=? WHERE id=?', c.part_cost, c.shipping_cost, c.labor_pct, id);
  return { ok: true, id: Number(id), price: num(b.price) };
}));
catalog.put('/prices/:id', perm('prices.edit'), h((req) => {
  const b = req.body || {};
  const cur = q.get('SELECT * FROM prices WHERE id=?', req.params.id);
  if (!cur) throw bad('Precio no encontrado');
  const c = calcFields(b, cur);
  if (c) {
    q.run('UPDATE prices SET part_cost=?, shipping_cost=?, labor_pct=? WHERE id=?', c.part_cost, c.shipping_cost, c.labor_pct, cur.id);
    if (c.price !== undefined) b.price = c.price;
  } else if ('price' in b && cur.part_cost !== null) {
    // precio escrito a mano sobre uno calculado: pasa a ser manual
    q.run('UPDATE prices SET part_cost=NULL, shipping_cost=NULL, labor_pct=NULL WHERE id=?', cur.id);
  }
  q.run("UPDATE prices SET price=?, variant=?, product_id=?, updated_at=datetime('now','localtime') WHERE id=?",
    'price' in b ? num(b.price) : cur.price, 'variant' in b ? str(b.variant) || '' : cur.variant, 'product_id' in b ? b.product_id || null : cur.product_id, cur.id);
  return { ok: true, price: 'price' in b ? num(b.price) : cur.price };
}));
catalog.delete('/prices/:id', perm('prices.edit'), h((req) => { q.run('DELETE FROM prices WHERE id=?', req.params.id); return { ok: true }; }));
catalog.post('/prices/adjust', perm('prices.edit'), h((req) => {
  const b = req.body || {};
  const pct = num(b.percent);
  if (!pct) throw bad('Indicá un porcentaje');
  const round = num(b.round_to, 0);
  const where = []; const p = [];
  if (b.brand) { where.push('model_id IN (SELECT id FROM models WHERE brand=?)'); p.push(b.brand); }
  if (b.service_id) { where.push('service_id=?'); p.push(b.service_id); }
  if (!b.include_auto) where.push('part_cost IS NULL'); // los calculados se actualizan con "Recalcular"
  const rows = q.all(`SELECT id, price FROM prices ${where.length ? 'WHERE ' + where.join(' AND ') : ''}`, ...p);
  tx(() => {
    for (const row of rows) {
      let np = row.price * (1 + pct / 100);
      if (round > 0) np = Math.round(np / round) * round;
      q.run("UPDATE prices SET price=?, updated_at=datetime('now','localtime') WHERE id=?", Math.round(np * 100) / 100, row.id);
    }
  });
  return { updated: rows.length };
}));
// Cotizador: precios del modelo + precios generales (sin modelo)
catalog.get('/quote', perm('prices.view'), h((req) => {
  const mid = req.query.model_id;
  if (!mid) throw bad('Elegí un modelo');
  return q.all(`${PRICE_SELECT} WHERE p.model_id=? OR (p.model_id IS NULL AND NOT EXISTS (SELECT 1 FROM prices p2 WHERE p2.model_id=? AND p2.service_id=p.service_id))
    ORDER BY s.name, p.price`, mid, mid);
}));
catalog.get('/brands', h((req) => [...new Set([...deviceBrands(req.query.type || 'celular').map((r) => r.brand), ...q.all('SELECT DISTINCT brand FROM models ORDER BY brand').map((r) => r.brand)])]));

// ---------- Catálogo de equipos (marcas y modelos para elegir de una lista) ----------
const DEVICE_TYPES = TYPES.map(([id]) => id);
const cleanType = (t) => (DEVICE_TYPES.includes(t) ? t : 'celular');
catalog.get('/devices', h((req) => searchDevices({ text: req.query.q, type: req.query.type, brand: req.query.brand, limit: req.query.limit,
  includeHidden: !!req.query.hidden && can(req.user, 'settings') })));
catalog.get('/device-brands', h((req) => deviceBrands(req.query.type)));
catalog.get('/device-quick', h(() => {
  const s = getSettings();
  // Cada lista se puede personalizar desde Configuración (si está vacía se usa la de fábrica)
  const pick = (k, d) => (Array.isArray(s[k]) && s[k].length ? s[k] : d);
  return {
    types: TYPES, colors: pick('quick_colors', QUICK.colors), storage: QUICK.storage, ram: QUICK.ram,
    accessories: Object.fromEntries(Object.entries(QUICK.accessories).map(([t, l]) => [t, pick(`quick_accessories_${t}`, l)])),
    problems: Object.fromEntries(Object.entries(QUICK.problems).map(([t, l]) => [t, pick(`quick_problems_${t}`, l)])),
    part_categories: QUICK.part_categories, accessory_categories: QUICK.accessory_categories, part_quality: QUICK.part_quality,
  };
}));
catalog.get('/imei/:imei', h((req) => lookupImei(req.params.imei) || {}));
// Agregar un modelo que no está en la lista (desde cualquier pantalla de carga)
catalog.post('/devices', h((req) => {
  const b = req.body || {};
  const brand = str(b.brand); const model = str(b.model); const type = cleanType(b.type);
  if (!brand || !model) throw bad('Completá marca y modelo');
  q.run("INSERT OR IGNORE INTO device_catalog(type,brand,model,aliases,source) VALUES(?,?,?,?,'usuario')", type, brand, model, str(b.aliases) || null);
  q.run('UPDATE device_catalog SET hidden=0 WHERE type=? AND brand=? AND model=?', type, brand, model);
  return q.get('SELECT * FROM device_catalog WHERE type=? AND brand=? AND model=?', type, brand, model);
}));
catalog.post('/devices/use', h((req) => { const b = req.body || {}; useDevice({ type: cleanType(b.type), brand: b.brand, model: b.model }); return { ok: true }; }));
catalog.put('/devices/:id', perm('settings'), h((req) => {
  const b = req.body || {};
  const cur = q.get('SELECT * FROM device_catalog WHERE id=?', req.params.id);
  if (!cur) throw bad('Modelo inexistente');
  const brand = str(b.brand) || cur.brand; const model = str(b.model) || cur.model;
  if (q.get('SELECT 1 FROM device_catalog WHERE type=? AND brand=? AND model=? AND id<>?', cleanType(b.type || cur.type), brand, model, cur.id)) throw bad('Ya existe ese modelo');
  const type = cleanType(b.type || cur.type);
  if (cur.source === 'base' && (type !== cur.type || brand !== cur.brand || model !== cur.model)) {
    // Renombrar uno de fábrica: se oculta el original (si no, volvería con la próxima actualización) y queda una copia propia
    q.run('UPDATE device_catalog SET hidden=1 WHERE id=?', cur.id);
    const r = q.run("INSERT INTO device_catalog(type,brand,model,aliases,source,uses,brand_rank) VALUES(?,?,?,?,'usuario',?,?)", type, brand, model,
      b.aliases !== undefined ? str(b.aliases) || null : cur.aliases, cur.uses || 0, cur.brand_rank ?? 99);
    return q.get('SELECT * FROM device_catalog WHERE id=?', r.lastInsertRowid);
  }
  q.run('UPDATE device_catalog SET type=?, brand=?, model=?, aliases=?, hidden=? WHERE id=?', type, brand, model,
    b.aliases !== undefined ? str(b.aliases) || null : cur.aliases, b.hidden !== undefined ? (b.hidden ? 1 : 0) : cur.hidden, cur.id);
  return q.get('SELECT * FROM device_catalog WHERE id=?', cur.id);
}));
catalog.delete('/devices/:id', perm('settings'), h((req) => {
  // Los de fábrica se ocultan (si se borraran volverían en la próxima actualización); los propios se borran
  const cur = q.get('SELECT * FROM device_catalog WHERE id=?', req.params.id);
  if (!cur) throw bad('Modelo inexistente');
  if (cur.source === 'base') q.run('UPDATE device_catalog SET hidden=1 WHERE id=?', cur.id); else q.run('DELETE FROM device_catalog WHERE id=?', cur.id);
  return { ok: true };
}));
