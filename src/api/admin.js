// Caja, arqueos, agenda, garantías, panel, reportes, notificaciones, búsqueda, configuración, usuarios, respaldos
import express, { Router } from 'express';
import { encrypt } from '../ai/secret.js';
import { detectProvider } from '../ai/llm.js';
import { PROVIDERS } from '../ai/providers.js';
import { TYPES as DEVICE_CATALOG_TYPES } from '../data/catalogo-equipos.js';
import { q, tx } from '../db.js';
import { h, bad, num, str, getSettings, setSetting, waLink, fill, firstName, fdate } from '../util.js';
import { perm, can, hashPw, ROLES } from '../auth.js';
import { ORDER_SELECT, withBalance } from '../orders-core.js';
import { sendMail, emailConfigured, smtpFromEnv } from '../mailer.js';
import { backupNow, listBackups, backupPath, restoreBackup } from '../backup.js';

const PROVIDER_IDS = Object.keys(PROVIDERS);
const DEVICE_TYPE_IDS = DEVICE_CATALOG_TYPES.map(([id]) => id);
const r = Router();
export { r };
const today = () => q.get("SELECT date('now','localtime') d").d;
const round2 = (n) => Math.round(num(n) * 100) / 100;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// ---------- Caja y arqueos ----------
function cashDaySummary(date) {
  const rows = q.all('SELECT type, COALESCE(method, \'Efectivo\') method, amount FROM cash_movements WHERE date(created_at)=?', date);
  const byMethod = {};
  let cashIn = 0, cashOut = 0;
  for (const m of rows) {
    const k = m.method || 'Efectivo';
    byMethod[k] ||= { ingresos: 0, egresos: 0 };
    if (m.type === 'ingreso') {
      byMethod[k].ingresos = round2(byMethod[k].ingresos + m.amount);
      if (k === 'Efectivo') cashIn = round2(cashIn + m.amount);
    } else {
      byMethod[k].egresos = round2(byMethod[k].egresos + m.amount);
      if (k === 'Efectivo') cashOut = round2(cashOut + m.amount);
    }
  }
  return { cash_ingresos: cashIn, cash_egresos: cashOut, by_method: byMethod };
}

r.get('/cash', perm('cash'), h((req) => {
  let from = req.query.from || today(); let to = req.query.to || today();
  if (!can(req.user, 'finance')) { from = today(); to = today(); }
  const allRows = q.all(`SELECT m.*, u.name user_name, o.code order_code FROM cash_movements m LEFT JOIN users u ON u.id=m.user_id LEFT JOIN orders o ON o.id=m.order_id
    WHERE date(m.created_at) BETWEEN ? AND ? ORDER BY m.id DESC`, from, to);
  const byMethod = {};
  let ingresos = 0, egresos = 0;
  for (const m of allRows) {
    const k = m.method || 'Efectivo';
    byMethod[k] = byMethod[k] || { ingresos: 0, egresos: 0 };
    if (m.type === 'ingreso') { ingresos += m.amount; byMethod[k].ingresos += m.amount; } else { egresos += m.amount; byMethod[k].egresos += m.amount; }
  }
  const total = allRows.length;
  const lim = req.query.limit ? Math.min(Math.max(Number(req.query.limit) || 100, 1), 2000) : null;
  const off = Math.max(Number(req.query.offset) || 0, 0);
  const rows = lim ? allRows.slice(off, off + lim) : allRows;
  return { from, to, rows, total, ...(lim ? { limit: lim, offset: off } : {}), ingresos, egresos, neto: ingresos - egresos, byMethod };
}));

r.get('/cash/closures', perm('cash'), h((req) => {
  const fin = can(req.user, 'finance');
  const date = fin && ISO_DATE_RE.test(String(req.query.date || '')) ? String(req.query.date) : today();
  const sum = cashDaySummary(date);
  const prev = q.get('SELECT counted_cash, date FROM cash_closures WHERE date < ? ORDER BY date DESC, id DESC LIMIT 1', date);
  const closed = q.get('SELECT c.*, u.name user_name FROM cash_closures c LEFT JOIN users u ON u.id=c.closed_by WHERE c.date=? ORDER BY c.id DESC LIMIT 1', date);
  if (closed) { try { closed.by_method = JSON.parse(closed.by_method || '{}'); } catch { closed.by_method = {}; } }
  const opening = prev ? prev.counted_cash : 0;
  const preview = {
    date,
    opening_balance: opening,
    prev_closure_date: prev?.date || null,
    cash_ingresos: sum.cash_ingresos,
    cash_egresos: sum.cash_egresos,
    expected_cash: round2(opening + sum.cash_ingresos - sum.cash_egresos),
    by_method: sum.by_method,
    closed: closed || null,
  };
  let rows;
  if (fin) {
    const from = ISO_DATE_RE.test(String(req.query.from || '')) ? req.query.from : '0000-01-01';
    const to = ISO_DATE_RE.test(String(req.query.to || '')) ? req.query.to : '9999-12-31';
    rows = q.all('SELECT c.*, u.name user_name FROM cash_closures c LEFT JOIN users u ON u.id=c.closed_by WHERE c.date BETWEEN ? AND ? ORDER BY c.date DESC, c.id DESC LIMIT 100', from, to);
  } else {
    rows = q.all("SELECT c.*, u.name user_name FROM cash_closures c LEFT JOIN users u ON u.id=c.closed_by WHERE c.date >= date('now','localtime','-7 days') ORDER BY c.date DESC, c.id DESC LIMIT 10");
  }
  for (const x of rows) { try { x.by_method = JSON.parse(x.by_method || '{}'); } catch { x.by_method = {}; } }
  return { preview, rows };
}));

r.post('/cash/closures', perm('cash'), h((req) => {
  const b = req.body || {};
  const t = today();
  const date = can(req.user, 'finance') && ISO_DATE_RE.test(String(b.date || '')) ? String(b.date) : t;
  if (date > t) throw bad('No se puede cerrar una caja con fecha futura');
  const existing = q.get('SELECT id FROM cash_closures WHERE date=?', date);
  if (existing) throw bad(`Ya existe un cierre de caja para el ${fdate(date)}. Si necesitás rehacerlo, eliminalo primero.`);
  const opening = round2(b.opening_balance);
  const counted = round2(b.counted_cash);
  if (opening < 0) throw bad('El saldo inicial no puede ser negativo');
  if (counted < 0) throw bad('El efectivo contado no puede ser negativo');
  const sum = cashDaySummary(date);
  const expected = round2(opening + sum.cash_ingresos - sum.cash_egresos);
  const diff = round2(counted - expected);
  const id = q.run(`INSERT INTO cash_closures(date,opening_balance,cash_ingresos,cash_egresos,expected_cash,counted_cash,difference,by_method,note,closed_by)
    VALUES(?,?,?,?,?,?,?,?,?,?)`,
    date, opening, sum.cash_ingresos, sum.cash_egresos, expected, counted, diff, JSON.stringify(sum.by_method), str(b.note), req.user.id).lastInsertRowid;
  const row = q.get('SELECT c.*, u.name user_name FROM cash_closures c LEFT JOIN users u ON u.id=c.closed_by WHERE c.id=?', id);
  try { row.by_method = JSON.parse(row.by_method || '{}'); } catch { row.by_method = {}; }
  return row;
}));

r.delete('/cash/closures/:id', perm('finance'), h((req) => {
  const row = q.get('SELECT id FROM cash_closures WHERE id=?', req.params.id);
  if (!row) throw bad('Cierre de caja no encontrado');
  q.run('DELETE FROM cash_closures WHERE id=?', row.id);
  return { ok: true };
}));

const EXPENSE_KINDS = ['variable', 'fijo'];
const APPT_STATUSES = ['pendiente', 'confirmado', 'cumplido', 'cancelado'];
const STATUS_KINDS = ['open', 'budget', 'waiting', 'repair', 'ready', 'delivered', 'cancelled'];
const cleanColor = (c) => (/^#[0-9a-fA-F]{6}$/.test(String(c || '').trim()) ? String(c).trim() : '#71717A');

r.post('/cash', perm('cash'), h((req) => {
  const b = req.body || {};
  const amount = num(b.amount);
  if (amount <= 0) throw bad('Monto inválido');
  if (!['ingreso', 'egreso'].includes(b.type)) throw bad('Tipo inválido');
  const expenseKind = b.type === 'egreso' ? (EXPENSE_KINDS.includes(b.expense_kind) ? b.expense_kind : 'variable') : null;
  q.run('INSERT INTO cash_movements(type,category,method,amount,description,expense_kind,user_id) VALUES(?,?,?,?,?,?,?)',
    b.type, str(b.category) || (b.type === 'ingreso' ? 'Otros ingresos' : 'Otros gastos'), b.method || 'Efectivo', amount, str(b.description), expenseKind, req.user.id);
  return { ok: true };
}));
r.delete('/cash/:id', perm('finance'), h((req) => {
  const m = q.get('SELECT * FROM cash_movements WHERE id=?', req.params.id);
  if (!m) throw bad('Movimiento no encontrado');
  if (m.sale_id) throw bad('Este movimiento pertenece a una venta: anulá la venta');
  if (m.purchase_id) throw bad('Este movimiento pertenece a una compra recibida y no se puede borrar desde caja');
  if (m.device_id) throw bad('Este movimiento pertenece a un equipo: anulalo desde la ficha del equipo');
  if (m.category === 'Cobro cuenta corriente') throw bad('Este movimiento corresponde a un cobro de cuenta corriente y no se puede borrar desde caja');
  q.run('DELETE FROM cash_movements WHERE id=?', m.id);
  return { ok: true };
}));

// ---------- Agenda de turnos ----------
const A_SELECT = `SELECT a.*, COALESCE(c.name,a.name) display_name, COALESCE(c.phone,a.phone) display_phone FROM appointments a LEFT JOIN customers c ON c.id=a.customer_id`;
r.get('/appointments', perm('agenda'), h((req) => {
  const from = req.query.from || today(); const to = req.query.to || from;
  return q.all(`${A_SELECT} WHERE a.date BETWEEN ? AND ? ORDER BY a.date, a.time`, from, to);
}));
const A_FIELDS = ['customer_id', 'name', 'phone', 'date', 'time', 'duration', 'device', 'reason', 'status'];
r.post('/appointments', perm('agenda'), h((req) => {
  const b = req.body || {};
  if (!b.date) throw bad('Elegí una fecha');
  if (!b.customer_id && !str(b.name)) throw bad('Indicá el cliente');
  const st = APPT_STATUSES.includes(b.status) ? b.status : 'pendiente';
  const id = q.run(`INSERT INTO appointments(${A_FIELDS.join(',')},user_id) VALUES(?,?,?,?,?,?,?,?,?,?)`,
    b.customer_id || null, str(b.name), str(b.phone), b.date, str(b.time), num(b.duration, 30), str(b.device), str(b.reason), st, req.user.id).lastInsertRowid;
  return q.get(`${A_SELECT} WHERE a.id=?`, id);
}));
r.put('/appointments/:id', perm('agenda'), h((req) => {
  const cur = q.get('SELECT * FROM appointments WHERE id=?', req.params.id);
  if (!cur) throw bad('Turno no encontrado');
  const b = { ...cur, ...req.body };
  const st = APPT_STATUSES.includes(b.status) ? b.status : cur.status || 'pendiente';
  q.run(`UPDATE appointments SET ${A_FIELDS.map((k) => `${k}=?`).join(',')} WHERE id=?`,
    b.customer_id || null, str(b.name), str(b.phone), b.date, str(b.time), num(b.duration, 30), str(b.device), str(b.reason), st, cur.id);
  return q.get(`${A_SELECT} WHERE a.id=?`, cur.id);
}));
r.delete('/appointments/:id', perm('agenda'), h((req) => { q.run('DELETE FROM appointments WHERE id=?', req.params.id); return { ok: true }; }));
r.get('/appointments/:id/reminder', perm('agenda'), h((req) => {
  const a = q.get(`${A_SELECT} WHERE a.id=?`, req.params.id);
  if (!a) throw bad('Turno no encontrado');
  const s = getSettings();
  const text = fill(s.tpl_appointment, { cliente: firstName(a.display_name), negocio: s.business_name, fecha: fdate(a.date), hora: a.time || '', direccion: s.address, horario: s.hours });
  return { text, wa_url: waLink(a.display_phone, text, s.wa_country) };
}));

// ---------- Garantías ----------
r.get('/warranties', perm('warranties'), h((req) => {
  const st = req.query.state || 'active';
  const cond = st === 'expired' ? "o.warranty_until < date('now','localtime')"
    : st === 'expiring' ? "o.warranty_until BETWEEN date('now','localtime') AND date('now','localtime','+7 days')"
      : st === 'all' ? '1=1' : "o.warranty_until >= date('now','localtime')";
  return q.all(`${ORDER_SELECT} WHERE o.warranty_until IS NOT NULL AND ${cond} ORDER BY o.warranty_until ${st === 'expired' ? 'DESC' : 'ASC'} LIMIT 500`).map((o) => {
    withBalance(o);
    o.claims = q.get('SELECT COUNT(*) n FROM orders WHERE warranty_of=?', o.id).n;
    o.items_desc = q.all('SELECT description FROM order_items WHERE order_id=?', o.id).map((i) => i.description).join(', ');
    return o;
  });
}));

// ---------- Panel de inicio ----------
r.get('/dashboard', h((req) => {
  const t = today();
  const open = q.all("SELECT s.id, s.name, s.color, s.kind, COUNT(o.id) n FROM statuses s LEFT JOIN orders o ON o.status_id=s.id WHERE s.kind NOT IN ('delivered','cancelled') GROUP BY s.id ORDER BY s.sort");
  const ready = q.all(`${ORDER_SELECT} WHERE s.kind='ready' ORDER BY o.updated_at LIMIT 20`).map(withBalance);
  const overdue = q.all(`${ORDER_SELECT} WHERE s.kind NOT IN ('delivered','cancelled','ready') AND o.due_date IS NOT NULL AND o.due_date < ? ORDER BY o.due_date LIMIT 20`, t).map(withBalance);
  const recent = q.all(`${ORDER_SELECT} ORDER BY o.id DESC LIMIT 8`).map(withBalance);
  const appointments = can(req.user, 'agenda') ? q.all(`${A_SELECT} WHERE a.date=? AND a.status<>'cancelado' ORDER BY a.time`, t) : [];
  const lowStock = can(req.user, 'stock.view') ? q.all('SELECT id,name,kind,stock,min_stock FROM products WHERE active=1 AND stock<=min_stock ORDER BY stock LIMIT 15') : [];
  const budgets = q.all(`${ORDER_SELECT} WHERE o.budget_status IN ('aprobado','rechazado') AND o.budget_answered_at >= datetime('now','localtime','-3 days') ORDER BY o.budget_answered_at DESC LIMIT 10`).map(withBalance);
  const expiring = q.get("SELECT COUNT(*) n FROM orders WHERE warranty_until BETWEEN date('now','localtime') AND date('now','localtime','+7 days')").n;
  const out = { open, ready, overdue, recent, appointments, lowStock, budgets, expiring, mine: q.get("SELECT COUNT(*) n FROM orders o JOIN statuses s ON s.id=o.status_id WHERE o.technician_id=? AND s.kind NOT IN ('delivered','cancelled')", req.user.id).n };
  if (can(req.user, 'cash')) {
    out.cashToday = q.get("SELECT COALESCE(SUM(CASE WHEN type='ingreso' THEN amount ELSE 0 END),0) ingresos, COALESCE(SUM(CASE WHEN type='egreso' THEN amount ELSE 0 END),0) egresos FROM cash_movements WHERE date(created_at)=?", t);
  }
  if (can(req.user, 'finance')) {
    out.month = q.get("SELECT COALESCE(SUM(CASE WHEN type='ingreso' THEN amount ELSE 0 END),0) ingresos, COALESCE(SUM(CASE WHEN type='egreso' THEN amount ELSE 0 END),0) egresos FROM cash_movements WHERE strftime('%Y-%m',created_at)=strftime('%Y-%m','now','localtime')");
    out.receivable = q.get("SELECT COALESCE(SUM(CASE WHEN type='cargo' THEN amount ELSE -amount END),0) v FROM account_movements").v;
    out.deliveredMonth = q.get("SELECT COUNT(*) n FROM orders o JOIN statuses s ON s.id=o.status_id WHERE s.kind='delivered' AND o.delivered_at IS NOT NULL AND strftime('%Y-%m',o.delivered_at)=strftime('%Y-%m','now','localtime')").n;
  }
  return out;
}));

// ---------- Reportes ----------
r.get('/reports', perm('finance'), h((req) => computeReport(req.query.from || today().slice(0, 8) + '01', req.query.to || today())));
// Reporte del período (también lo usa el asistente de IA)
export function computeReport(from, to) {
  const R = (sql, ...p) => q.get(sql, from, to, ...p);
  const cash = R("SELECT COALESCE(SUM(CASE WHEN type='ingreso' THEN amount ELSE 0 END),0) ingresos, COALESCE(SUM(CASE WHEN type='egreso' THEN amount ELSE 0 END),0) egresos FROM cash_movements WHERE date(created_at) BETWEEN ? AND ?");
  const delivered = q.all(`SELECT o.id, o.technician_id, COALESCE((SELECT SUM(qty*unit_price) FROM order_items WHERE order_id=o.id),0) total, COALESCE((SELECT SUM(qty*unit_cost) FROM order_items WHERE order_id=o.id),0) cost
    FROM orders o JOIN statuses s ON s.id=o.status_id WHERE s.kind='delivered' AND date(o.delivered_at) BETWEEN ? AND ?`, from, to);
  const repairs = delivered.reduce((a, o) => ({ n: a.n + 1, total: a.total + o.total, cost: a.cost + o.cost }), { n: 0, total: 0, cost: 0 });
  const salesTot = R('SELECT COUNT(*) n, COALESCE(SUM(s.total),0) total, COALESCE(SUM((SELECT SUM(qty*unit_cost) FROM sale_items WHERE sale_id=s.id)),0) cost FROM sales s WHERE date(s.created_at) BETWEEN ? AND ?');
  const counterSales = R(`SELECT COUNT(*) n, COALESCE(SUM(s.total),0) total, COALESCE(SUM((SELECT SUM(qty*unit_cost) FROM sale_items WHERE sale_id=s.id)),0) cost
    FROM sales s WHERE date(s.created_at) BETWEEN ? AND ? AND NOT EXISTS (SELECT 1 FROM sale_items si WHERE si.sale_id=s.id AND si.device_id IS NOT NULL)`);
  const deviceSales = R(`SELECT COUNT(*) n, COALESCE(SUM(s.total),0) total, COALESCE(SUM((SELECT SUM(qty*unit_cost) FROM sale_items WHERE sale_id=s.id)),0) cost
    FROM sales s WHERE date(s.created_at) BETWEEN ? AND ? AND EXISTS (SELECT 1 FROM sale_items si WHERE si.sale_id=s.id AND si.device_id IS NOT NULL)`);
  // Excluye compras de stock/equipos (cuyo costo ya se resta al venderse) y devoluciones de señas; conserva comisiones de cobro.
  const expensesOp = R(`SELECT COALESCE(SUM(amount),0) v FROM cash_movements
    WHERE type='egreso' AND purchase_id IS NULL
      AND (device_id IS NULL OR category='Comisiones de medios de pago')
      AND category NOT IN ('Compra de repuestos','Compra de accesorios','Compra de equipos','Devolución de señas')
      AND date(created_at) BETWEEN ? AND ?`).v;
  const daily = q.all("SELECT date(created_at) d, SUM(CASE WHEN type='ingreso' THEN amount ELSE 0 END) ingresos, SUM(CASE WHEN type='egreso' THEN amount ELSE 0 END) egresos FROM cash_movements WHERE date(created_at) BETWEEN ? AND ? GROUP BY d ORDER BY d", from, to);
  const byMethod = q.all("SELECT COALESCE(method,'Efectivo') k, SUM(amount) v FROM cash_movements WHERE type='ingreso' AND date(created_at) BETWEEN ? AND ? GROUP BY k ORDER BY v DESC", from, to);
  const incomeByCat = q.all("SELECT category k, SUM(amount) v FROM cash_movements WHERE type='ingreso' AND date(created_at) BETWEEN ? AND ? GROUP BY k ORDER BY v DESC", from, to);
  const expByCat = q.all("SELECT category k, SUM(amount) v, expense_kind kind FROM cash_movements WHERE type='egreso' AND date(created_at) BETWEEN ? AND ? GROUP BY k ORDER BY v DESC", from, to);
  const topServices = q.all(`SELECT i.description k, COUNT(*) n, SUM(i.qty*i.unit_price) v FROM order_items i JOIN orders o ON o.id=i.order_id LEFT JOIN statuses s ON s.id=o.status_id
    WHERE i.kind='servicio' AND COALESCE(s.kind,'')<>'cancelled' AND date(o.created_at) BETWEEN ? AND ? GROUP BY i.description ORDER BY n DESC LIMIT 10`, from, to);
  const topProducts = q.all(`SELECT si.description k, SUM(si.qty) n, SUM(si.qty*si.unit_price) v FROM sale_items si JOIN sales s ON s.id=si.sale_id
    WHERE si.device_id IS NULL AND date(s.created_at) BETWEEN ? AND ? GROUP BY si.description ORDER BY n DESC LIMIT 10`, from, to);
  const byTech = q.all(`SELECT COALESCE(u.name,'Sin asignar') k, COUNT(*) n, SUM(COALESCE((SELECT SUM(qty*unit_price) FROM order_items WHERE order_id=o.id),0)) v
    FROM orders o JOIN statuses s ON s.id=o.status_id LEFT JOIN users u ON u.id=o.technician_id WHERE s.kind='delivered' AND date(o.delivered_at) BETWEEN ? AND ? GROUP BY k ORDER BY n DESC`, from, to);
  const created = R('SELECT COUNT(*) n FROM orders WHERE date(created_at) BETWEEN ? AND ?').n;
  const topBrands = q.all("SELECT COALESCE(brand,'—') k, COUNT(*) n FROM orders WHERE date(created_at) BETWEEN ? AND ? GROUP BY k ORDER BY n DESC LIMIT 8", from, to);
  const grossProfit = (repairs.total - repairs.cost) + (salesTot.total - salesTot.cost);
  return {
    from, to, cash, repairs, sales: salesTot, counterSales, deviceSales, expensesOp, grossProfit, netProfit: grossProfit - expensesOp,
    daily, byMethod, incomeByCat, expByCat, topServices, topProducts, byTech, created, topBrands,
    avgTicket: repairs.n ? repairs.total / repairs.n : 0,
  };
}

// ---------- Notificaciones (lectura individual por usuario) y búsqueda ----------
r.get('/notifications', h((req) => {
  const uid = req.user.id;
  const items = q.all(`SELECT n.id, n.message, n.link, n.created_at,
    CASE WHEN n.read=1 OR nr.user_id IS NOT NULL THEN 1 ELSE 0 END AS read
    FROM notifications n LEFT JOIN notification_reads nr ON nr.notification_id=n.id AND nr.user_id=?
    ORDER BY n.id DESC LIMIT 20`, uid);
  const unread = q.get(`SELECT COUNT(*) n FROM notifications n LEFT JOIN notification_reads nr ON nr.notification_id=n.id AND nr.user_id=?
    WHERE n.read=0 AND nr.user_id IS NULL`, uid).n;
  return { unread, items };
}));
r.post('/notifications/read', h((req) => {
  const uid = req.user.id;
  q.run(`INSERT OR IGNORE INTO notification_reads(notification_id, user_id)
    SELECT id, ? FROM notifications WHERE read=0`, uid);
  return { ok: true };
}));
r.get('/search', h((req) => {
  const s = `%${req.query.q || ''}%`;
  if (!req.query.q || String(req.query.q).length < 2) return { orders: [], customers: [], products: [], devices: [] };
  return {
    orders: can(req.user, 'orders') ? q.all(`${ORDER_SELECT} WHERE o.code LIKE ? OR c.name LIKE ? OR c.phone LIKE ? OR o.imei LIKE ? OR o.model LIKE ? ORDER BY o.id DESC LIMIT 8`, s, s, s, s, s).map(withBalance) : [],
    customers: can(req.user, 'customers') ? q.all('SELECT id,name,phone FROM customers WHERE name LIKE ? OR phone LIKE ? OR dni LIKE ? ORDER BY id DESC LIMIT 6', s, s, s) : [],
    products: can(req.user, 'stock.view') ? q.all('SELECT id,name,kind,stock,price,code FROM products WHERE active=1 AND (name LIKE ? OR sku LIKE ? OR compatible LIKE ? OR code LIKE ? OR barcode LIKE ?) LIMIT 6', s, s, s, s, s) : [],
    devices: can(req.user, 'devices.view') ? q.all("SELECT id,code,brand,model,storage,status,price FROM devices WHERE deleted_at IS NULL AND (code LIKE ? OR brand || ' ' || model LIKE ? OR imei LIKE ? OR serial LIKE ?) ORDER BY (status='vendido'), id DESC LIMIT 6", s, s, s, s) : [],
  };
}));

// ---------- Configuración (allowlist y validación por tipo) ----------
const STR_SETTINGS = new Set([
  'business_name', 'business_tagline', 'phone', 'whatsapp', 'email', 'address', 'instagram', 'cuit', 'hours', 'public_url', 'wa_country',
  'order_terms', 'device_terms', 'tpl_budget', 'tpl_quote', 'tpl_appointment', 'email_footer',
  'ai_model', 'ai_fallback_model', 'ai_instructions', 'smtp_host', 'smtp_user', 'smtp_from',
]);
const NUM_SETTINGS = new Set([
  'default_warranty_days', 'budget_validity_days', 'labor_pct', 'shipping_cost', 'price_round_step',
  'device_warranty_new', 'device_warranty_used', 'device_stale_days', 'reservation_days', 'smtp_port', 'ai_daily_limit',
]);
const BOOL_SETTINGS = new Set(['smtp_secure', 'ai_enabled', 'ai_photos']);
const LIST_SETTINGS = new Set([
  'checklist_items', 'checklist_items_tablet', 'checklist_items_notebook', 'checklist_items_pc', 'checklist_items_otro',
  'payment_methods', 'income_categories', 'expense_categories', 'part_categories', 'accessory_categories', 'variants',
  'ai_roles', 'quick_colors', 'quick_storage', 'quick_ram',
  ...DEVICE_TYPE_IDS.flatMap((t) => [`quick_problems_${t}`, `quick_accessories_${t}`]),
]);
const ENUM_SETTINGS = {
  ticket_width: ['80mm', '58mm'],
  label_size: ['50x25', '60x40'],
};

r.get('/settings', perm('settings'), h(() => {
  const s = getSettings();
  s.smtp_pass = s.smtp_pass ? '••••••••' : '';
  s.ai_api_key = s.ai_api_key ? '••••••••' : '';
  s.ai_key_env = !!(process.env.AI_API_KEY || process.env.GEMINI_API_KEY);
  s.smtp_env = smtpFromEnv();
  s.email_ok = emailConfigured();
  return s;
}));
r.put('/settings', perm('settings'), h((req) => {
  const b = req.body || {};
  for (const [k, v] of Object.entries(b)) {
    if (['smtp_pass', 'ai_api_key'].includes(k) && v === '••••••••') continue;
    if (['email_ok', 'ai_key_env', 'smtp_env'].includes(k)) continue;
    if (k === 'ai_api_key') {
      const key = String(v || '').trim();
      setSetting(k, key ? encrypt(key) : '');
      // Si no se eligió proveedor a mano, se detecta por el formato de la clave
      if (key && !b.ai_provider) { const p = detectProvider(key); if (p) setSetting('ai_provider', p); }
      continue;
    }
    if (k === 'smtp_pass') {
      const pass = String(v || '').trim();
      setSetting(k, pass ? encrypt(pass) : '');
      continue;
    }
    if (k === 'ai_provider') {
      if (!PROVIDER_IDS.includes(v)) throw bad('Proveedor de IA inválido');
      setSetting(k, v);
      continue;
    }
    if (k === 'ai_model_caps') {
      if (v === null || v === '') { setSetting(k, null); continue; }
      if (typeof v !== 'object' || Array.isArray(v)) throw bad('ai_model_caps inválido');
      setSetting(k, { model: String(v.model || '').slice(0, 160), vision: !!v.vision, tools: !!v.tools });
      continue;
    }
    if (k === 'payment_fees') {
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad('payment_fees debe ser un objeto');
      const clean = {};
      for (const [m, pct] of Object.entries(v)) {
        const name = String(m || '').trim().slice(0, 80);
        if (!name) continue;
        const n = round2(pct);
        if (n < 0 || n > 50) throw bad(`El recargo de "${name}" debe estar entre 0% y 50%`);
        if (n > 0) clean[name] = n;
      }
      setSetting(k, clean);
      continue;
    }
    if (ENUM_SETTINGS[k]) {
      if (!ENUM_SETTINGS[k].includes(v)) throw bad(`Valor inválido para ${k}`);
      setSetting(k, v);
      continue;
    }
    if (STR_SETTINGS.has(k)) {
      if (v !== null && v !== undefined && typeof v !== 'string') throw bad(`${k} debe ser texto`);
      setSetting(k, String(v ?? '').slice(0, 8000));
      continue;
    }
    if (NUM_SETTINGS.has(k)) {
      const n = num(v, Number.NaN);
      if (!Number.isFinite(n) || n < 0) throw bad(`${k} debe ser un número mayor o igual a 0`);
      setSetting(k, n);
      continue;
    }
    if (BOOL_SETTINGS.has(k)) {
      setSetting(k, Boolean(v));
      continue;
    }
    if (LIST_SETTINGS.has(k)) {
      if (!Array.isArray(v)) throw bad(`${k} debe ser una lista`);
      const list = v.map((x) => String(x ?? '').trim()).filter(Boolean).slice(0, 200);
      if (k === 'ai_roles') setSetting(k, list.filter((x) => ['tecnico', 'mostrador'].includes(x)));
      else setSetting(k, list);
      continue;
    }
    // Claves desconocidas o internas (como device_catalog_version) se ignoran
  }
  return { ok: true };
}));
r.post('/settings/test-email', perm('settings'), h(async (req) => {
  await sendMail({ to: req.body?.to, by: req.user.id, subject: 'Prueba de email · CharTech', text: 'Si recibiste este mensaje, el envío de emails está funcionando correctamente. ✅' });
  return { ok: true };
}));

r.get('/statuses', h(() => q.all('SELECT * FROM statuses ORDER BY sort')));
r.post('/statuses', perm('settings'), h((req) => {
  const b = req.body || {};
  if (!str(b.name)) throw bad('Falta el nombre');
  const kind = STATUS_KINDS.includes(b.kind) ? b.kind : 'open';
  const sort = (q.get('SELECT MAX(sort) m FROM statuses').m || 0) + 1;
  q.run('INSERT INTO statuses(name,color,sort,kind,template) VALUES(?,?,?,?,?)', str(b.name), cleanColor(b.color), sort, kind, str(b.template) || '');
  return { ok: true };
}));
r.put('/statuses/:id', perm('settings'), h((req) => {
  const b = req.body || {};
  const cur = q.get('SELECT * FROM statuses WHERE id=?', req.params.id);
  if (!cur) throw bad('Estado no encontrado');
  const kind = STATUS_KINDS.includes(b.kind) ? b.kind : cur.kind;
  if (cur.kind === 'delivered' && kind !== 'delivered' && q.get("SELECT COUNT(*) n FROM statuses WHERE kind='delivered'").n < 2) {
    throw bad('Tiene que existir al menos un estado de tipo "Entregado"');
  }
  q.run('UPDATE statuses SET name=?, color=?, kind=?, template=?, sort=? WHERE id=?', str(b.name) || cur.name, cleanColor(b.color || cur.color), kind, str(b.template) || '', num(b.sort, cur.sort), cur.id);
  return { ok: true };
}));
r.delete('/statuses/:id', perm('settings'), h((req) => {
  if (q.get('SELECT COUNT(*) n FROM orders WHERE status_id=?', req.params.id).n) throw bad('Hay órdenes con este estado. Cambialas antes de borrarlo.');
  const st = q.get('SELECT kind FROM statuses WHERE id=?', req.params.id);
  if (st && ['delivered'].includes(st.kind) && q.get("SELECT COUNT(*) n FROM statuses WHERE kind='delivered'").n < 2) throw bad('Tiene que existir al menos un estado de tipo "Entregado"');
  q.run('DELETE FROM statuses WHERE id=?', req.params.id);
  return { ok: true };
}));

// ---------- Usuarios ----------
r.get('/users', perm('users'), h(() => q.all('SELECT id,name,username,role,active,created_at FROM users ORDER BY active DESC, name').map((u) => ({ ...u, role_name: ROLES[u.role] }))));
r.post('/users', perm('users'), h((req) => {
  const b = req.body || {};
  if (!str(b.name) || !str(b.username) || String(b.password || '').length < 6) throw bad('Completá nombre, usuario y contraseña (mínimo 6 caracteres)');
  if (!ROLES[b.role]) throw bad('Rol inválido');
  if (q.get('SELECT id FROM users WHERE username=?', str(b.username))) throw bad('Ese usuario ya existe');
  q.run('INSERT INTO users(name,username,password_hash,role) VALUES(?,?,?,?)', str(b.name), str(b.username), hashPw(b.password), b.role);
  return { ok: true };
}));
r.put('/users/:id', perm('users'), h((req) => {
  const b = req.body || {};
  const u = q.get('SELECT * FROM users WHERE id=?', req.params.id);
  if (!u) throw bad('Usuario no encontrado');
  if (!ROLES[b.role]) throw bad('Rol inválido');
  const active = b.active === false || b.active === 0 ? 0 : 1;
  if (u.role === 'admin' && (b.role !== 'admin' || !active) && q.get("SELECT COUNT(*) n FROM users WHERE role='admin' AND active=1").n < 2) throw bad('Tiene que quedar al menos un administrador activo');
  tx(() => {
    q.run('UPDATE users SET name=?, username=?, role=?, active=? WHERE id=?', str(b.name), str(b.username), b.role, active, u.id);
    if (b.password) { if (String(b.password).length < 6) throw bad('La contraseña debe tener al menos 6 caracteres'); q.run('UPDATE users SET password_hash=? WHERE id=?', hashPw(b.password), u.id); q.run('DELETE FROM sessions WHERE user_id=?', u.id); }
    if (!active) q.run('DELETE FROM sessions WHERE user_id=?', u.id);
  });
  return { ok: true };
}));

// ---------- Respaldos (DB, completo ZIP con fotos, y restauración en 1 clic) ----------
r.get('/backups', perm('settings'), h(() => listBackups()));
r.post('/backups', perm('settings'), h((req) => ({ name: backupNow({ full: !!req.body?.full }) })));
r.post('/backups/restore', perm('settings'), h((req) => {
  const name = str(req.body?.name);
  if (!name) throw bad('Indicá el respaldo a restaurar');
  try { return restoreBackup({ filename: name }); } catch (e) { throw bad(e.message); }
}));
r.post('/backups/restore-upload', perm('settings'), express.raw({ type: 'application/octet-stream', limit: '150mb' }), h((req) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw bad('Subí un archivo .db o .zip de CharTech');
  try { return restoreBackup({ buffer: req.body }); } catch (e) { throw bad(e.message); }
}));
r.get('/backups/:name', perm('settings'), (req, res) => {
  const f = backupPath(req.params.name);
  if (!f) return res.status(404).json({ error: 'Respaldo no encontrado' });
  res.download(f);
});
