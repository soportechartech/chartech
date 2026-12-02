import { q } from './db.js';
import { getSettings, money, fdate, firstName, publicUrl, fill, bad, notFound } from './util.js';

export const ORDER_SELECT = `SELECT o.*, c.name customer_name, c.phone customer_phone, c.email customer_email, c.dni customer_dni,
  s.name status_name, s.color status_color, s.kind status_kind, u.name technician_name,
  COALESCE((SELECT SUM(qty*unit_price) FROM order_items WHERE order_id=o.id),0) total,
  COALESCE((SELECT SUM(CASE WHEN type='ingreso' THEN amount ELSE -amount END) FROM cash_movements WHERE order_id=o.id),0) paid,
  COALESCE((SELECT SUM(amount) FROM account_movements WHERE order_id=o.id AND type='cargo'),0) on_account
  FROM orders o JOIN customers c ON c.id=o.customer_id LEFT JOIN statuses s ON s.id=o.status_id LEFT JOIN users u ON u.id=o.technician_id`;

export function withBalance(o) {
  if (!o) return o;
  o.balance = Math.round((o.total - o.paid - o.on_account) * 100) / 100;
  for (const k of ['checklist_in', 'checklist_out', 'damages']) { try { o[k] = o[k] ? JSON.parse(o[k]) : (k === 'damages' ? [] : {}); } catch { o[k] = k === 'damages' ? [] : {}; } }
  return o;
}
export function getOrder(id) {
  const o = withBalance(q.get(`${ORDER_SELECT} WHERE o.id=?`, id));
  if (!o) throw notFound('Orden no encontrada');
  return o;
}
export function getOrderByToken(token) {
  return withBalance(q.get(`${ORDER_SELECT} WHERE o.token=?`, token));
}
export const orderItems = (id) => q.all('SELECT * FROM order_items WHERE order_id=? ORDER BY id', id);
// Ítems visibles para el cliente: se ocultan repuestos internos a $0 (ya incluidos en el precio del servicio)
export const customerItems = (id) => orderItems(id).filter((i) => !(i.kind === 'repuesto' && !i.unit_price));

export function addEvent(orderId, type, message, isPublic = false, userId = null) {
  q.run('INSERT INTO order_events(order_id,type,message,public,user_id) VALUES(?,?,?,?,?)', orderId, type, message, isPublic ? 1 : 0, userId);
  q.run("UPDATE orders SET updated_at=datetime('now','localtime') WHERE id=?", orderId);
}

export function warrantyDays(order) {
  if (order.warranty_days !== null && order.warranty_days !== undefined && order.warranty_days !== '') return Number(order.warranty_days);
  const r = q.get('SELECT MAX(s.warranty_days) w FROM order_items i JOIN services s ON s.id=i.service_id WHERE i.order_id=?', order.id);
  if (r && r.w !== null) return r.w;
  return Number(getSettings().default_warranty_days) || 30;
}

export function setStatus(order, statusId, user, note = '', isPublic = true) {
  const st = q.get('SELECT * FROM statuses WHERE id=?', statusId);
  if (!st) throw bad('Estado inválido');
  q.run("UPDATE orders SET status_id=?, updated_at=datetime('now','localtime') WHERE id=?", st.id, order.id);
  if (st.kind === 'delivered' && !order.delivered_at) {
    const wd = warrantyDays(order);
    q.run("UPDATE orders SET delivered_at=datetime('now','localtime'), warranty_days=?, warranty_until=date('now','localtime',?) WHERE id=?", wd, `+${wd} days`, order.id);
  }
  if (st.kind === 'cancelled' && !order.delivered_at) q.run("UPDATE orders SET delivered_at=datetime('now','localtime') WHERE id=?", order.id);
  addEvent(order.id, 'status', `Estado: ${st.name}${note ? ' — ' + note : ''}`, isPublic, user?.id);
  return st;
}

export const statusByKind = (kind) => q.get('SELECT * FROM statuses WHERE kind=? ORDER BY sort LIMIT 1', kind);

export function orderVars(o, req) {
  const s = getSettings();
  const items = customerItems(o.id);
  return {
    cliente: firstName(o.customer_name), cliente_completo: o.customer_name,
    equipo: [o.brand, o.model].filter(Boolean).join(' ') || 'equipo',
    codigo: o.code, estado: o.status_name, total: money(o.total), saldo: money(Math.max(o.balance, 0)), pagado: money(o.paid),
    link: `${publicUrl(req)}/t/${o.token}`, negocio: s.business_name, horario: s.hours, direccion: s.address, telefono: s.phone,
    validez: s.budget_validity_days, garantia: o.warranty_until ? fdate(o.warranty_until) : '',
    items: items.map((i) => `• ${i.description}${i.qty != 1 ? ` x${i.qty}` : ''}: ${money(i.qty * i.unit_price)}`).join('\n') || '• (a definir)',
  };
}

export function messageFor(o, type, req) {
  const s = getSettings();
  const vars = orderVars(o, req);
  if (type === 'budget') return fill(s.tpl_budget, vars);
  const st = q.get('SELECT template FROM statuses WHERE id=?', o.status_id);
  return fill(st?.template || 'Hola {cliente}! Tu {equipo} (orden {codigo}) está en estado: {estado}. Seguimiento: {link}', vars);
}
