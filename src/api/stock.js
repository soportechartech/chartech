// Stock (repuestos y accesorios), ventas de mostrador, proveedores y compras
import { Router } from 'express';
import { q, tx, fold } from '../db.js';
import { h, bad, num, str, money } from '../util.js';
import { perm, can } from '../auth.js';
import { cleanBarcode, internalCode } from '../barcode.js';

// Código de fábrica: único entre productos y equipos activos
function checkBarcode(code, productId = null) {
  if (!code) return null;
  const p = q.get('SELECT id,name FROM products WHERE active=1 AND (barcode=? OR code=?) AND id IS NOT ?', code, code, productId);
  if (p) throw Object.assign(new Error(`Ese código ya está asignado al producto "${p.name}"`), { status: 409, expose: true });
  const hasDevices = q.get("SELECT 1 x FROM sqlite_master WHERE type='table' AND name='devices'");
  const d = hasDevices && q.get('SELECT id,brand,model FROM devices WHERE deleted_at IS NULL AND (barcode=? OR code=?)', code, code);
  if (d) throw Object.assign(new Error(`Ese código ya está asignado al equipo ${d.brand} ${d.model}`), { status: 409, expose: true });
  return code;
}

export const products = Router();
const P_FIELDS = ['kind', 'name', 'sku', 'category', 'brand', 'compatible', 'cost', 'price', 'min_stock', 'location', 'supplier_id'];
products.get('/', perm('stock.view'), h((req) => {
  const where = ['p.active=1']; const p = [];
  if (req.query.kind) { where.push('p.kind=?'); p.push(req.query.kind); }
  if (req.query.category) { where.push('p.category=?'); p.push(req.query.category); }
  if (req.query.low) where.push('p.stock<=p.min_stock');
  // Cada palabra tiene que aparecer en algún lado (así "a15 modulo" encuentra "Módulo Samsung Galaxy A15")
  const hay = "(p.name || ' ' || COALESCE(p.sku,'') || ' ' || COALESCE(p.code,'') || ' ' || COALESCE(p.barcode,'') || ' ' || COALESCE(p.compatible,'') || ' ' || COALESCE(p.brand,'') || ' ' || COALESCE(p.category,''))";
  for (const t of fold(String(req.query.q || '').trim()).split(/\s+/).filter(Boolean).slice(0, 8)) { where.push(`fold(${hay}) LIKE ?`); p.push(`%${t}%`); }
  // for=<modelo del equipo>: primero los repuestos compatibles con ese modelo
  let order = 'p.name'; const op = [];
  const fm = String(req.query.for || '').trim();
  if (fm) {
    const words = fm.split(/\s+/);
    const keys = [fm, words.length > 1 && /\d/.test(words.slice(1).join(' ')) ? words.slice(1).join(' ') : null].filter(Boolean);
    order = `(${keys.map(() => "fold(COALESCE(p.compatible,'') || ' ' || p.name) LIKE ?").join(' OR ')}) DESC, p.name`;
    op.push(...keys.map((k) => `%${fold(k)}%`));
  }
  const paged = req.query.paged === '1';
  const lim = Math.min(Math.max(Number(req.query.limit) || (paged ? 60 : 3000), 1), 3000);
  const off = Math.max(Number(req.query.offset) || 0, 0);
  const rows = q.all(`SELECT p.*, s.name supplier_name FROM products p LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ? OFFSET ?`, ...p, ...op, lim, off);
  if (paged) {
    const total = q.get(`SELECT COUNT(*) n FROM products p WHERE ${where.join(' AND ')}`, ...p).n;
    const baseWhere = ['active=1']; const bp = [];
    if (req.query.kind) { baseWhere.push('kind=?'); bp.push(req.query.kind); }
    const st = q.get(`SELECT COUNT(*) count, COALESCE(SUM(CASE WHEN stock>0 THEN stock ELSE 0 END),0) units,
      COALESCE(SUM(CASE WHEN stock>0 THEN stock*cost ELSE 0 END),0) value,
      COALESCE(SUM(CASE WHEN stock<=min_stock THEN 1 ELSE 0 END),0) low
      FROM products WHERE ${baseWhere.join(' AND ')}`, ...bp);
    const stats = { count: st.count, units: st.units, low: st.low, ...(can(req.user, 'finance') ? { value: st.value } : {}) };
    return { rows, total, limit: lim, offset: off, stats };
  }
  return rows;
}));
products.get('/:id', perm('stock.view'), h((req) => {
  const pr = q.get('SELECT * FROM products WHERE id=?', req.params.id);
  if (!pr) throw bad('Producto no encontrado');
  pr.movements = q.all('SELECT m.*, u.name user_name FROM stock_movements m LEFT JOIN users u ON u.id=m.user_id WHERE product_id=? ORDER BY m.id DESC LIMIT 200', pr.id);
  return pr;
}));
products.post('/', perm('stock.edit'), h((req) => {
  const b = req.body || {};
  if (!str(b.name)) throw bad('Falta el nombre');
  const vals = P_FIELDS.map((k) => (['cost', 'price', 'min_stock'].includes(k) ? num(b[k]) : k === 'supplier_id' ? b[k] || null : k === 'kind' ? (b.kind === 'accesorio' ? 'accesorio' : 'repuesto') : str(b[k])));
  const barcode = checkBarcode(cleanBarcode(b.barcode));
  const id = tx(() => {
    const id = q.run(`INSERT INTO products(${P_FIELDS.join(',')},stock,barcode) VALUES(${P_FIELDS.map(() => '?').join(',')},?,?)`, ...vals, num(b.stock), barcode).lastInsertRowid;
    q.run('UPDATE products SET code=? WHERE id=?', internalCode('product', id), id); // código interno permanente
    if (num(b.stock)) q.run("INSERT INTO stock_movements(product_id,qty,type,note,user_id) VALUES(?,?,'inicial','Stock inicial',?)", id, num(b.stock), req.user.id);
    return id;
  });
  return q.get('SELECT * FROM products WHERE id=?', id);
}));
products.put('/:id', perm('stock.edit'), h((req) => {
  const b = req.body || {};
  if (!str(b.name)) throw bad('Falta el nombre');
  const vals = P_FIELDS.map((k) => (['cost', 'price', 'min_stock'].includes(k) ? num(b[k]) : k === 'supplier_id' ? b[k] || null : k === 'kind' ? (b.kind === 'accesorio' ? 'accesorio' : 'repuesto') : str(b[k])));
  // barcode solo se modifica si viene en el pedido (así las pantallas viejas no lo borran)
  if ('barcode' in b) q.run('UPDATE products SET barcode=? WHERE id=?', checkBarcode(cleanBarcode(b.barcode), Number(req.params.id)), req.params.id);
  q.run(`UPDATE products SET ${P_FIELDS.map((k) => `${k}=?`).join(',')} WHERE id=?`, ...vals, req.params.id);
  return q.get('SELECT * FROM products WHERE id=?', req.params.id);
}));
products.delete('/:id', perm('stock.edit'), h((req) => { q.run('UPDATE products SET active=0 WHERE id=?', req.params.id); return { ok: true }; }));
products.post('/:id/adjust', perm('stock.edit'), h((req) => {
  const b = req.body || {};
  const pr = q.get('SELECT * FROM products WHERE id=?', req.params.id);
  if (!pr) throw bad('Producto no encontrado');
  let delta = num(b.qty);
  if (b.mode === 'set') delta = num(b.qty) - pr.stock;
  if (!delta) throw bad('No hay cambios de stock');
  tx(() => {
    q.run('UPDATE products SET stock=stock+? WHERE id=?', delta, pr.id);
    q.run("INSERT INTO stock_movements(product_id,qty,type,note,user_id) VALUES(?,?,'ajuste',?,?)", pr.id, delta, str(b.note) || 'Ajuste manual', req.user.id);
  });
  return q.get('SELECT * FROM products WHERE id=?', pr.id);
}));

// ---------- Ventas de mostrador ----------
export const sales = Router();
sales.use(perm('sales'));
sales.get('/', h((req) => {
  const from = req.query.from || '0000-01-01'; const to = req.query.to || '9999-12-31';
  const where = ['date(s.created_at) BETWEEN ? AND ?']; const p = [from, to];
  if (req.query.method) { where.push('s.method=?'); p.push(req.query.method); }
  if (req.query.kind === 'equipos') where.push('EXISTS (SELECT 1 FROM sale_items si WHERE si.sale_id=s.id AND si.device_id IS NOT NULL)');
  if (req.query.kind === 'accesorios') where.push('NOT EXISTS (SELECT 1 FROM sale_items si WHERE si.sale_id=s.id AND si.device_id IS NOT NULL)');
  if (req.query.q) {
    const raw = String(req.query.q).trim().replace(/^#/, '');
    const like = `%${raw}%`;
    where.push("(CAST(s.id AS TEXT)=? OR COALESCE(c.name,'') LIKE ? OR COALESCE(s.note,'') LIKE ? OR EXISTS (SELECT 1 FROM sale_items si WHERE si.sale_id=s.id AND si.description LIKE ?))");
    p.push(raw, like, like, like);
  }
  const clause = where.join(' AND ');
  const paged = req.query.paged === '1';
  const lim = Math.min(Math.max(Number(req.query.limit) || (paged ? 50 : 500), 1), 2000);
  const off = Math.max(Number(req.query.offset) || 0, 0);
  const rows = q.all(`SELECT s.*, c.name customer_name, u.name user_name,
    (SELECT GROUP_CONCAT(description || ' x' || qty, ', ') FROM sale_items WHERE sale_id=s.id) detail,
    (SELECT MIN(device_id) FROM sale_items WHERE sale_id=s.id AND device_id IS NOT NULL) device_id
    FROM sales s LEFT JOIN customers c ON c.id=s.customer_id LEFT JOIN users u ON u.id=s.user_id
    WHERE ${clause} ORDER BY s.id DESC LIMIT ? OFFSET ?`, ...p, lim, off);
  if (paged) {
    const sum = q.get(`SELECT COUNT(*) count, COALESCE(SUM(s.total),0) total_amount FROM sales s LEFT JOIN customers c ON c.id=s.customer_id WHERE ${clause}`, ...p);
    return { rows, total: sum.count, limit: lim, offset: off, summary: { count: sum.count, total_amount: sum.total_amount } };
  }
  return rows;
}));
sales.get('/:id', h((req) => {
  const s = q.get('SELECT s.*, c.name customer_name, c.phone customer_phone, u.name user_name FROM sales s LEFT JOIN customers c ON c.id=s.customer_id LEFT JOIN users u ON u.id=s.user_id WHERE s.id=?', req.params.id);
  if (!s) throw bad('Venta no encontrada');
  s.items = q.all('SELECT * FROM sale_items WHERE sale_id=? ORDER BY id', s.id);
  s.device_id = s.items.find((i) => i.device_id)?.device_id || null;
  return s;
}));
sales.post('/', h((req) => {
  const b = req.body || {};
  const items = (b.items || []).filter((i) => num(i.qty) > 0);
  if (!items.length) throw bad('Agregá al menos un producto');
  if (b.on_account && !b.customer_id) throw bad('Para vender a cuenta corriente elegí un cliente');
  const id = tx(() => {
    let subtotal = 0;
    const rows = items.map((i) => {
      const pr = i.product_id ? q.get('SELECT * FROM products WHERE id=?', i.product_id) : null;
      if (i.product_id && !pr) throw bad('Producto no encontrado');
      const row = { product_id: pr?.id || null, description: str(i.description) || pr?.name || 'Producto', qty: num(i.qty), unit_price: 'unit_price' in i ? num(i.unit_price) : pr?.price || 0, unit_cost: pr?.cost || 0 };
      if (row.unit_price < 0) throw bad(`El precio de "${row.description}" no puede ser negativo`);
      subtotal += row.qty * row.unit_price; return row;
    });
    // Stock: se suma lo pedido de cada producto (por si aparece dos veces en la venta)
    const need = new Map();
    for (const r of rows) if (r.product_id) need.set(r.product_id, (need.get(r.product_id) || 0) + r.qty);
    for (const [pid, qty] of need) {
      const pr = q.get('SELECT name, stock FROM products WHERE id=?', pid);
      if (num(pr.stock) < qty) throw bad(`No hay stock suficiente de "${pr.name}" (hay ${num(pr.stock)})`);
    }
    const discount = num(b.discount);
    if (discount < 0) throw bad('El descuento no puede ser negativo');
    if (discount > subtotal + 0.009) throw bad(`El descuento no puede superar el subtotal (${money(subtotal)})`);
    const total = Math.max(0, subtotal - discount);
    const sid = q.run('INSERT INTO sales(customer_id,subtotal,discount,total,method,on_account,user_id,note) VALUES(?,?,?,?,?,?,?,?)',
      b.customer_id || null, subtotal, discount, total, b.on_account ? 'Cuenta corriente' : b.method || 'Efectivo', b.on_account ? 1 : 0, req.user.id, str(b.note)).lastInsertRowid;
    for (const r of rows) {
      q.run('INSERT INTO sale_items(sale_id,product_id,description,qty,unit_price,unit_cost) VALUES(?,?,?,?,?,?)', sid, r.product_id, r.description, r.qty, r.unit_price, r.unit_cost);
      if (r.product_id) {
        q.run('UPDATE products SET stock=stock-? WHERE id=?', r.qty, r.product_id);
        q.run("INSERT INTO stock_movements(product_id,qty,type,ref,user_id) VALUES(?,?,'venta',?,?)", r.product_id, -r.qty, `Venta #${sid}`, req.user.id);
      }
    }
    if (b.on_account) q.run("INSERT INTO account_movements(customer_id,type,amount,description,sale_id,user_id) VALUES(?,'cargo',?,?,?,?)", b.customer_id, total, `Venta #${sid}`, sid, req.user.id);
    else q.run("INSERT INTO cash_movements(type,category,method,amount,description,sale_id,customer_id,user_id) VALUES('ingreso','Venta de accesorios',?,?,?,?,?,?)",
      b.method || 'Efectivo', total, `Venta #${sid}`, sid, b.customer_id || null, req.user.id);
    return sid;
  });
  return q.get('SELECT * FROM sales WHERE id=?', id);
}));
sales.delete('/:id', perm('finance'), h((req) => {
  const s = q.get('SELECT * FROM sales WHERE id=?', req.params.id);
  if (!s) throw bad('Venta no encontrada');
  tx(() => {
    const items = q.all('SELECT * FROM sale_items WHERE sale_id=?', s.id);
    for (const it of items) if (it.product_id) {
      q.run('UPDATE products SET stock=stock+? WHERE id=?', it.qty, it.product_id);
      q.run("INSERT INTO stock_movements(product_id,qty,type,ref,note,user_id) VALUES(?,?,'devolucion',?,'Venta anulada',?)", it.product_id, it.qty, `Venta #${s.id}`, req.user.id);
    }
    const devIds = [...new Set(items.map((it) => it.device_id).filter(Boolean))];
    for (const did of devIds) {
      const conv = q.get("SELECT id FROM device_reservations WHERE device_id=? AND status='convertida' ORDER BY id DESC LIMIT 1", did);
      if (conv) q.run("UPDATE device_reservations SET status='activa', closed_at=NULL WHERE id=?", conv.id);
      q.run(`UPDATE devices SET status=?, sold_price=NULL, sold_at=NULL, sale_id=NULL, customer_id=NULL, fee_absorbed=0, warranty_until=NULL, updated_at=datetime('now','localtime')
        WHERE id=? AND sale_id=?`, conv ? 'reservado' : 'disponible', did, s.id);
    }
    q.run('DELETE FROM sales WHERE id=?', s.id);
  });
  return { ok: true };
}));

// ---------- Proveedores y compras ----------
export const suppliers = Router();
suppliers.get('/', perm('suppliers.view'), h(() => q.all(`SELECT s.*, (SELECT COUNT(*) FROM products WHERE supplier_id=s.id AND active=1) products_count,
  (SELECT COUNT(*) FROM purchases WHERE supplier_id=s.id) purchases_count FROM suppliers s ORDER BY s.name`)));
const S_FIELDS = ['name', 'phone', 'email', 'contact', 'notes'];
suppliers.post('/', perm('purchases'), h((req) => {
  if (!str(req.body?.name)) throw bad('Falta el nombre');
  const id = q.run(`INSERT INTO suppliers(${S_FIELDS.join(',')}) VALUES(?,?,?,?,?)`, ...S_FIELDS.map((k) => str(req.body[k]))).lastInsertRowid;
  return q.get('SELECT * FROM suppliers WHERE id=?', id);
}));
suppliers.put('/:id', perm('purchases'), h((req) => {
  q.run(`UPDATE suppliers SET ${S_FIELDS.map((k) => `${k}=?`).join(',')} WHERE id=?`, ...S_FIELDS.map((k) => str(req.body?.[k])), req.params.id);
  return { ok: true };
}));
suppliers.delete('/:id', perm('purchases'), h((req) => { q.run('DELETE FROM suppliers WHERE id=?', req.params.id); return { ok: true }; }));

export const purchases = Router();
purchases.use(perm('purchases'));
const PU_SELECT = `SELECT pu.*, s.name supplier_name, s.phone supplier_phone, (SELECT COUNT(*) FROM purchase_items WHERE purchase_id=pu.id) items_count FROM purchases pu LEFT JOIN suppliers s ON s.id=pu.supplier_id`;
purchases.get('/', h(() => q.all(`${PU_SELECT} ORDER BY pu.id DESC LIMIT 500`)));
purchases.get('/:id', h((req) => {
  const pu = q.get(`${PU_SELECT} WHERE pu.id=?`, req.params.id);
  if (!pu) throw bad('Compra no encontrada');
  pu.items = q.all('SELECT i.*, p.name product_name, p.stock product_stock FROM purchase_items i LEFT JOIN products p ON p.id=i.product_id WHERE purchase_id=?', pu.id);
  return pu;
}));
function saveItems(id, items) {
  q.run('DELETE FROM purchase_items WHERE purchase_id=?', id);
  let total = 0;
  for (const it of items || []) {
    if (num(it.qty) <= 0) continue;
    const pr = it.product_id ? q.get('SELECT name FROM products WHERE id=?', it.product_id) : null;
    q.run('INSERT INTO purchase_items(purchase_id,product_id,description,qty,unit_cost) VALUES(?,?,?,?,?)', id, it.product_id || null, str(it.description) || pr?.name || 'Ítem', num(it.qty), num(it.unit_cost));
    total += num(it.qty) * num(it.unit_cost);
  }
  q.run('UPDATE purchases SET total=? WHERE id=?', total, id);
}
purchases.post('/', h((req) => {
  const b = req.body || {};
  const id = tx(() => {
    const id = q.run('INSERT INTO purchases(supplier_id,note,user_id) VALUES(?,?,?)', b.supplier_id || null, str(b.note), req.user.id).lastInsertRowid;
    saveItems(id, b.items); return id;
  });
  return { id };
}));
purchases.put('/:id', h((req) => {
  const pu = q.get('SELECT * FROM purchases WHERE id=?', req.params.id);
  if (!pu) throw bad('Compra no encontrada');
  if (pu.status === 'recibida') throw bad('La compra ya fue recibida');
  const b = req.body || {};
  tx(() => { q.run('UPDATE purchases SET supplier_id=?, note=? WHERE id=?', b.supplier_id || null, str(b.note), pu.id); saveItems(pu.id, b.items); });
  return { ok: true };
}));
purchases.post('/:id/status', h((req) => {
  const pu = q.get('SELECT * FROM purchases WHERE id=?', req.params.id);
  if (!pu) throw bad('Compra no encontrada');
  const b = req.body || {};
  if (pu.status === 'recibida') throw bad('La compra ya fue recibida');
  if (b.status === 'recibida') {
    tx(() => {
      for (const it of q.all('SELECT * FROM purchase_items WHERE purchase_id=?', pu.id)) if (it.product_id) {
        if (num(it.unit_cost) > 0) q.run('UPDATE products SET stock=stock+?, cost=? WHERE id=?', it.qty, it.unit_cost, it.product_id);
        else q.run('UPDATE products SET stock=stock+? WHERE id=?', it.qty, it.product_id);
        q.run("INSERT INTO stock_movements(product_id,qty,type,ref,user_id) VALUES(?,?,'compra',?,?)", it.product_id, it.qty, `Compra #${pu.id}`, req.user.id);
      }
      q.run("UPDATE purchases SET status='recibida', received_at=datetime('now','localtime'), paid=? WHERE id=?", b.pay ? 1 : 0, pu.id);
      if (b.pay) {
        const sup = q.get('SELECT name FROM suppliers WHERE id=?', pu.supplier_id);
        q.run("INSERT INTO cash_movements(type,category,method,amount,description,purchase_id,expense_kind,user_id) VALUES('egreso',?,?,?,?,?,'variable',?)",
          b.category || 'Compra de repuestos', b.method || 'Efectivo', pu.total, `Compra #${pu.id}${sup ? ' a ' + sup.name : ''}`, pu.id, req.user.id);
      }
    });
  } else if (['borrador', 'pedida', 'cancelada'].includes(b.status)) q.run('UPDATE purchases SET status=? WHERE id=?', b.status, pu.id);
  else throw bad('Estado inválido');
  return { ok: true };
}));
purchases.delete('/:id', h((req) => {
  const pu = q.get('SELECT * FROM purchases WHERE id=?', req.params.id);
  if (pu?.status === 'recibida') throw bad('No se puede borrar una compra recibida');
  q.run('DELETE FROM purchases WHERE id=?', req.params.id);
  return { ok: true };
}));
