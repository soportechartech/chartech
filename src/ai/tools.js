// Herramientas (solo lectura) que Gemini puede usar para consultar el sistema.
// Cada herramienta exige el mismo permiso que la pantalla equivalente, así la IA nunca muestra
// a un usuario algo que su rol no puede ver. Nunca se envían a Gemini teléfonos, emails, DNI,
// direcciones ni claves de desbloqueo de los clientes.
import { DatabaseSync } from 'node:sqlite';
import { q, DB_FILE } from '../db.js';
import { can } from '../auth.js';
import { getSettings, waLink } from '../util.js';
import { ORDER_SELECT, withBalance, orderItems } from '../orders-core.js';
import { computeReport } from '../api/admin.js';
import { enrich as enrichDevice, deviceStats, ORIGINS, DSTATUS } from '../api/devices.js';

export const today = () => q.get("SELECT date('now','localtime') d").d;
const dev = (o) => [o.brand, o.model].filter(Boolean).join(' ') || 'Equipo';
const isoDate = (v, d) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '').trim()) ? String(v).trim() : d);
const lim = (v, d, max) => Math.min(max, Math.max(1, parseInt(v, 10) || d));
const cut = (s, n = 200) => { const t = String(s ?? '').trim(); return t.length > n ? t.slice(0, n) + '…' : t || null; };
const like = (s) => `%${String(s || '').trim()}%`;
const shiftDays = (iso, n) => q.get('SELECT date(?, ?) d', iso, `${n >= 0 ? '+' : ''}${n} days`).d;
const OPEN = "s.kind NOT IN ('delivered','cancelled')";

export function slimOrder(o) {
  return {
    id: o.id, codigo: o.code, link: `#/ordenes/${o.id}`, equipo: dev(o), cliente: o.customer_name, cliente_id: o.customer_id,
    estado: o.status_name, tecnico: o.technician_name || null, prioridad: o.priority, ingreso: o.created_at, fecha_prometida: o.due_date || null,
    entregado: o.delivered_at || null, total: o.total, saldo: Math.max(0, o.balance), presupuesto: o.budget_status, falla: cut(o.problem, 160),
  };
}
export function findOrder(ref) {
  const s = String(ref ?? '').trim();
  if (!s) throw new Error('Indicá el código o número de la orden');
  let row = q.get('SELECT id FROM orders WHERE code=? COLLATE NOCASE', s);
  const n = s.match(/(\d+)\s*$/);
  if (!row && n) row = q.get('SELECT id FROM orders WHERE id=?', Number(n[1]));
  if (!row) throw new Error(`No existe la orden "${s}"`);
  return withBalance(q.get(`${ORDER_SELECT} WHERE o.id=?`, row.id));
}
const zone = (m) => `${m.y < 33 ? 'arriba' : m.y > 66 ? 'abajo' : 'centro'}${m.x < 33 ? ' izquierda' : m.x > 66 ? ' derecha' : ''}`;
const MARKS = { rayon: 'rayón', golpe: 'golpe/abolladura', roto: 'rotura/fisura', otro: 'otro' };
export function describeDamages(d) {
  return (Array.isArray(d) ? d : []).map((m) => `${MARKS[m.type] || m.type || 'marca'} en ${m.side === 'back' ? 'dorso' : 'frente'} (${zone(m)})${m.note ? `: ${m.note}` : ''}`);
}
export function describeChecklist(c) {
  const out = { funciona: [], falla: [], sin_probar: [] };
  for (const [k, v] of Object.entries(c || {})) (v === 'ok' ? out.funciona : v === 'falla' ? out.falla : out.sin_probar).push(k);
  return out;
}
export function orderDetail(o, user) {
  const items = orderItems(o.id).map((i) => ({ tipo: i.kind, descripcion: i.description, cantidad: i.qty, precio_unitario: i.unit_price, ...(can(user, 'finance') ? { costo_unitario: i.unit_cost } : {}) }));
  const events = q.all('SELECT e.message, e.public, e.created_at, u.name user_name FROM order_events e LEFT JOIN users u ON u.id=e.user_id WHERE order_id=? ORDER BY e.id DESC LIMIT 25', o.id)
    .map((e) => ({ fecha: e.created_at, quien: e.user_name || null, texto: cut(e.message, 300), visible_cliente: !!e.public }));
  return {
    ...slimOrder(o), color: o.color || null, accesorios_entregados: o.accessories || null, tiene_bloqueo: !!o.unlock_type,
    falla_reportada: o.problem || null, diagnostico: o.diagnosis || null, notas_internas: o.internal_notes || null,
    checklist_ingreso: describeChecklist(o.checklist_in), danos_visibles: describeDamages(o.damages),
    trabajos: items, pagado: o.paid, a_cuenta_corriente: o.on_account,
    presupuesto_enviado: o.budget_sent_at, presupuesto_respondido: o.budget_answered_at,
    garantia_dias: o.warranty_days, garantia_hasta: o.warranty_until, es_garantia_de: o.warranty_of ? q.get('SELECT code FROM orders WHERE id=?', o.warranty_of)?.code : null,
    fotos: q.get('SELECT COUNT(*) n FROM order_photos WHERE order_id=?', o.id).n,
    otras_ordenes_del_cliente: q.all('SELECT id,code,brand,model,created_at FROM orders WHERE customer_id=? AND id<>? ORDER BY id DESC LIMIT 8', o.customer_id, o.id)
      .map((h) => ({ codigo: h.code, link: `#/ordenes/${h.id}`, equipo: dev(h), fecha: h.created_at })),
    historial: events,
  };
}

export function similarRepairs({ modelo, falla, excluir } = {}, limit = 10) {
  const where = [`s.kind IN ('delivered','ready','cancelled','repair')`]; const p = [];
  const ors = [];
  if (modelo) { ors.push("(COALESCE(o.brand,'') || ' ' || COALESCE(o.model,'')) LIKE ?"); p.push(like(modelo)); }
  const words = String(falla || '').toLowerCase().split(/[^a-záéíóúñü0-9]+/).filter((w) => w.length > 3).slice(0, 6);
  for (const w of words) { ors.push('(o.problem LIKE ? OR o.diagnosis LIKE ?)'); p.push(like(w), like(w)); }
  if (ors.length) where.push(`(${ors.join(' OR ')})`);
  if (excluir) { where.push('o.id<>?'); p.push(excluir); }
  return q.all(`${ORDER_SELECT} WHERE ${where.join(' AND ')} ORDER BY o.id DESC LIMIT ?`, ...p, limit).map((o) => {
    withBalance(o);
    return { codigo: o.code, link: `#/ordenes/${o.id}`, equipo: dev(o), falla: cut(o.problem, 200), diagnostico: cut(o.diagnosis, 300), resultado: o.status_name,
      trabajos: orderItems(o.id).filter((i) => i.unit_price > 0 || i.kind === 'repuesto').map((i) => `${i.description}${i.unit_price ? ` ($${i.unit_price})` : ''}`), fecha: o.created_at };
  });
}

export function pricesFor({ modelo, servicio, model_id } = {}, limit = 60) {
  const where = []; const p = [];
  if (model_id) { where.push('(p.model_id=? OR p.model_id IS NULL)'); p.push(model_id); }
  else if (modelo) { where.push("((m.brand || ' ' || m.model) LIKE ? OR m.model LIKE ? OR p.model_id IS NULL)"); p.push(like(modelo), like(modelo)); }
  if (servicio) { where.push('s.name LIKE ?'); p.push(like(servicio)); }
  return q.all(`SELECT p.id price_id, p.service_id, p.variant, p.price, m.brand, m.model, s.name service, s.warranty_days, s.minutes, pr.id product_id, pr.name product_name, pr.stock product_stock
    FROM prices p LEFT JOIN models m ON m.id=p.model_id JOIN services s ON s.id=p.service_id LEFT JOIN products pr ON pr.id=p.product_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY (p.model_id IS NULL), m.brand, m.model, s.name, p.price LIMIT ?`, ...p, limit)
    .map((r) => ({ price_id: r.price_id, service_id: r.service_id, servicio: r.service, variante: r.variant || null, equipo: r.model ? `${r.brand} ${r.model}` : 'Precio general (todos los modelos)',
      precio: r.price, garantia_dias: r.warranty_days, demora_min: r.minutes, repuesto_vinculado: r.product_id ? { product_id: r.product_id, nombre: r.product_name, stock: r.product_stock } : null }));
}

export function partsFor(modelo, limit = 15) {
  const words = String(modelo || '').split(/\s+/).filter((w) => w.length > 1);
  if (!words.length) return [];
  const last = words.slice(-2).join(' ');
  return q.all("SELECT id,name,kind,stock,price,compatible,location FROM products WHERE active=1 AND kind='repuesto' AND (name LIKE ? OR compatible LIKE ?) ORDER BY stock DESC LIMIT ?", like(last), like(last), limit)
    .map((r) => ({ product_id: r.id, nombre: r.name, stock: r.stock, precio: r.price, compatible: r.compatible, ubicacion: r.location }));
}

// ---------- Consulta SQL de solo lectura (solo administradores) ----------
let roDb = null;
const SECRET_COLS = new Set(['password_hash', 'token', 'unlock_code', 'phone', 'email', 'dni', 'address', 'imei', 'imei2', 'serial', 'barcode']);
const SECRET_RE = /\b(sessions|settings|password_hash|token|unlock_code|phone|email|dni|address|ai_usage|imei|imei2|serial)\b/i;
function readOnlyDb() {
  if (!roDb) roDb = new DatabaseSync(DB_FILE, { readOnly: true });
  return roDb;
}
export function schemaText() {
  const tables = q.all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT IN ('sessions','settings','ai_usage') AND name NOT LIKE 'sqlite_%' ORDER BY name");
  return tables.map(({ name }) => `${name}(${q.all(`PRAGMA table_info(${name})`).map((c) => c.name).filter((c) => !SECRET_COLS.has(c)).join(',')})`).join('; ');
}
function runSql(sql) {
  const s = String(sql || '').trim().replace(/;\s*$/, '');
  if (!/^(select|with)\b/i.test(s)) throw new Error('Solo se permiten consultas SELECT');
  if (s.includes(';')) throw new Error('Una sola consulta por vez');
  if (SECRET_RE.test(s)) throw new Error('Esa consulta usa datos privados (contactos, claves o sesiones) que no se comparten con la IA');
  const rows = [];
  for (const r of readOnlyDb().prepare(s).iterate()) {
    for (const k of Object.keys(r)) if (SECRET_COLS.has(k)) delete r[k];
    rows.push(r);
    if (rows.length >= 200) break;
  }
  return { filas: rows.length, datos: rows, nota: rows.length >= 200 ? 'Se cortó en 200 filas' : undefined };
}

// ---------- Declaración de herramientas ----------
const O = (props, required = []) => ({ type: 'object', properties: props, ...(required.length ? { required } : {}) });
const S = (description) => ({ type: 'string', description });
const N = (description) => ({ type: 'integer', description });
const B = (description) => ({ type: 'boolean', description });
const D = (what) => S(`${what} en formato AAAA-MM-DD`);

export function toolsFor(user, ctx) {
  const T = [];
  const add = (perm, name, description, parameters, run) => { if (!perm || can(user, perm)) T.push({ decl: { name, description, parameters }, run }); };

  add('orders', 'resumen_taller', 'Panorama actual del taller: órdenes abiertas por estado, equipos listos para retirar, atrasados, presupuestos sin respuesta, órdenes sin técnico, turnos de hoy y stock bajo.', O({}), () => {
    const t = today();
    const sl = (sql, ...p) => q.all(`${ORDER_SELECT} WHERE ${sql}`, ...p).map((o) => slimOrder(withBalance(o)));
    const out = {
      hoy: t,
      abiertas_por_estado: q.all(`SELECT s.name estado, COUNT(*) cantidad FROM orders o JOIN statuses s ON s.id=o.status_id WHERE ${OPEN} GROUP BY s.id ORDER BY s.sort`),
      listos_para_retirar: sl("s.kind='ready' ORDER BY o.updated_at LIMIT 40"),
      atrasados: sl(`o.due_date < ? AND s.kind NOT IN ('ready','delivered','cancelled') ORDER BY o.due_date LIMIT 40`, t),
      presupuestos_sin_respuesta: sl("o.budget_status='enviado' ORDER BY o.budget_sent_at LIMIT 30"),
      presupuestos_respondidos_ultimos_3_dias: sl("o.budget_status IN ('aprobado','rechazado') AND o.budget_answered_at >= datetime('now','localtime','-3 days') LIMIT 20"),
      sin_tecnico_asignado: q.get(`SELECT COUNT(*) n FROM orders o JOIN statuses s ON s.id=o.status_id WHERE ${OPEN} AND o.technician_id IS NULL`).n,
      ingresadas_hoy: q.get('SELECT COUNT(*) n FROM orders WHERE date(created_at)=?', t).n,
      entregadas_hoy: q.get('SELECT COUNT(*) n FROM orders WHERE date(delivered_at)=?', t).n,
    };
    if (can(user, 'agenda')) out.turnos_de_hoy = q.all("SELECT a.time hora, COALESCE(c.name,a.name) cliente, a.device equipo, a.reason motivo, a.status estado FROM appointments a LEFT JOIN customers c ON c.id=a.customer_id WHERE a.date=? AND a.status<>'cancelado' ORDER BY a.time", t);
    if (can(user, 'stock.view')) out.productos_con_stock_bajo = q.get('SELECT COUNT(*) n FROM products WHERE active=1 AND stock<=min_stock AND min_stock>0').n;
    return out;
  });

  add('orders', 'buscar_ordenes', 'Busca órdenes de reparación por texto (código, cliente, marca, modelo, IMEI o falla), estado, técnico o fechas de ingreso. Devuelve una lista resumida.', O({
    texto: S('Texto a buscar (opcional)'), estado: S('Nombre del estado o parte de él, ej: "listo", "esperando repuesto" (opcional)'),
    solo_abiertas: B('true para excluir entregadas y canceladas'), tecnico: S('Nombre del técnico (opcional)'),
    desde: D('Fecha de ingreso desde'), hasta: D('Fecha de ingreso hasta'), limite: N('Máximo de resultados (por defecto 25, máximo 100)'),
  }), (a) => {
    const where = []; const p = [];
    if (a.texto) { where.push("(o.code LIKE ? OR c.name LIKE ? OR o.imei LIKE ? OR (COALESCE(o.brand,'') || ' ' || COALESCE(o.model,'')) LIKE ? OR o.problem LIKE ?)"); p.push(...Array(5).fill(like(a.texto))); }
    if (a.estado) { where.push('(s.name LIKE ? OR s.kind LIKE ?)'); p.push(like(a.estado), like(a.estado)); }
    if (a.solo_abiertas) where.push(OPEN);
    if (a.tecnico) { where.push('u.name LIKE ?'); p.push(like(a.tecnico)); }
    if (isoDate(a.desde)) { where.push('date(o.created_at)>=?'); p.push(isoDate(a.desde)); }
    if (isoDate(a.hasta)) { where.push('date(o.created_at)<=?'); p.push(isoDate(a.hasta)); }
    const n = lim(a.limite, 25, 100);
    const rows = q.all(`${ORDER_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY o.id DESC LIMIT ?`, ...p, n + 1).map((o) => slimOrder(withBalance(o)));
    return { cantidad: Math.min(rows.length, n), hay_mas: rows.length > n, ordenes: rows.slice(0, n) };
  });

  add('orders', 'ver_orden', 'Detalle completo de una orden: equipo, falla, diagnóstico, checklist y daños al ingresar, trabajos y precios, pagos, garantía e historial.', O({ orden: S('Código (ej: CT-00012) o número de la orden') }, ['orden']),
    (a) => orderDetail(findOrder(a.orden), user));

  add('orders', 'reparaciones_similares', 'Busca reparaciones anteriores del taller con el mismo modelo o una falla parecida, con su diagnóstico y lo que se hizo. Útil para diagnosticar y presupuestar.', O({
    modelo: S('Marca y/o modelo, ej: "Samsung A15"'), falla: S('Descripción de la falla'),
  }), (a) => ({ reparaciones: similarRepairs(a, 15) }));

  add('orders', 'estadisticas_reparaciones', 'Estadísticas de reparaciones en un período: marcas y modelos más frecuentes, servicios más hechos, tiempo promedio de reparación, aprobación de presupuestos y reingresos por garantía.', O({
    desde: D('Desde'), hasta: D('Hasta'),
  }), (a) => {
    const to = isoDate(a.hasta, today()); const from = isoDate(a.desde, shiftDays(to, -29));
    const R = (sql) => q.all(sql, from, to);
    return {
      desde: from, hasta: to,
      ordenes_ingresadas: q.get('SELECT COUNT(*) n FROM orders WHERE date(created_at) BETWEEN ? AND ?', from, to).n,
      marcas: R("SELECT COALESCE(brand,'—') marca, COUNT(*) cantidad FROM orders WHERE date(created_at) BETWEEN ? AND ? GROUP BY marca ORDER BY cantidad DESC LIMIT 10"),
      modelos: R("SELECT COALESCE(brand,'') || ' ' || COALESCE(model,'') modelo, COUNT(*) cantidad FROM orders WHERE date(created_at) BETWEEN ? AND ? GROUP BY modelo ORDER BY cantidad DESC LIMIT 15"),
      servicios: R("SELECT i.description servicio, COUNT(*) cantidad, SUM(i.qty*i.unit_price) facturado FROM order_items i JOIN orders o ON o.id=i.order_id WHERE i.kind='servicio' AND date(o.created_at) BETWEEN ? AND ? GROUP BY i.description ORDER BY cantidad DESC LIMIT 15"),
      dias_promedio_ingreso_a_entrega: q.get("SELECT ROUND(AVG(julianday(o.delivered_at)-julianday(o.created_at)),1) v FROM orders o JOIN statuses s ON s.id=o.status_id WHERE s.kind='delivered' AND date(o.delivered_at) BETWEEN ? AND ?", from, to).v,
      presupuestos: R("SELECT budget_status estado, COUNT(*) cantidad FROM orders WHERE date(created_at) BETWEEN ? AND ? AND budget_status NOT IN ('ninguno','pendiente') GROUP BY budget_status"),
      sin_reparacion: q.get("SELECT COUNT(*) n FROM orders o JOIN statuses s ON s.id=o.status_id WHERE s.kind='cancelled' AND date(o.created_at) BETWEEN ? AND ?", from, to).n,
      reingresos_por_garantia: q.get('SELECT COUNT(*) n FROM orders WHERE warranty_of IS NOT NULL AND date(created_at) BETWEEN ? AND ?', from, to).n,
    };
  });

  add('customers', 'buscar_clientes', 'Busca clientes por nombre. Devuelve cantidad de órdenes, última visita y saldo de cuenta corriente (si el usuario tiene acceso). No incluye datos de contacto.', O({ texto: S('Nombre o parte del nombre') }, ['texto']), (a) => {
    const acc = can(user, 'accounts');
    return q.all(`SELECT c.id, c.name, (SELECT COUNT(*) FROM orders WHERE customer_id=c.id) ordenes, (SELECT MAX(created_at) FROM orders WHERE customer_id=c.id) ultima_orden,
      ${acc ? "(SELECT COALESCE(SUM(CASE WHEN type='cargo' THEN amount ELSE -amount END),0) FROM account_movements WHERE customer_id=c.id)" : 'NULL'} saldo_cuenta, c.notes
      FROM customers c WHERE c.name LIKE ? ORDER BY ordenes DESC LIMIT 20`, like(a.texto))
      .map((c) => ({ id: c.id, link: `#/clientes/${c.id}`, nombre: c.name, ordenes: c.ordenes, ultima_orden: c.ultima_orden, ...(acc ? { debe: c.saldo_cuenta } : {}), notas: cut(c.notes, 150) }));
  });

  add('prices.view', 'consultar_precios', 'Lista de precios de servicios de reparación del negocio, por modelo y/o servicio, con variantes de calidad (Original, OLED, Incell…), garantía y repuesto vinculado.', O({
    modelo: S('Marca y/o modelo, ej: "iPhone 13" (opcional)'), servicio: S('Servicio, ej: "módulo", "batería" (opcional)'),
  }), (a) => {
    const rows = pricesFor(a, 80);
    return { cantidad: rows.length, precios: rows, servicios_configurados: rows.length ? undefined : q.all('SELECT name servicio, warranty_days garantia_dias, minutes demora_min FROM services WHERE active=1 ORDER BY name') };
  });

  add('stock.view', 'consultar_stock', 'Consulta el stock de repuestos y/o accesorios: cantidad, mínimo, precio de venta, ubicación y proveedor.', O({
    texto: S('Nombre, SKU, categoría o modelo compatible (opcional)'), tipo: { type: 'string', enum: ['repuesto', 'accesorio'], description: 'Filtrar por tipo (opcional)' },
    solo_bajo: B('true para ver solo productos con stock en o por debajo del mínimo'),
  }), (a) => {
    const where = ['p.active=1']; const p = [];
    if (a.texto) { where.push('(p.name LIKE ? OR p.sku LIKE ? OR p.category LIKE ? OR p.compatible LIKE ? OR p.brand LIKE ?)'); p.push(...Array(5).fill(like(a.texto))); }
    if (a.tipo) { where.push('p.kind=?'); p.push(a.tipo); }
    if (a.solo_bajo) where.push('p.stock<=p.min_stock');
    const costs = can(user, 'finance') || can(user, 'purchases');
    const rows = q.all(`SELECT p.*, s.name supplier FROM products p LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE ${where.join(' AND ')} ORDER BY p.kind, p.name LIMIT 101`, ...p);
    return { cantidad: Math.min(rows.length, 100), hay_mas: rows.length > 100, productos: rows.slice(0, 100).map((r) => ({
      id: r.id, tipo: r.kind, nombre: r.name, sku: r.sku || null, categoria: r.category || null, compatible: r.compatible || null, stock: r.stock, minimo: r.min_stock,
      precio_venta: r.price, ...(costs ? { costo: r.cost } : {}), ubicacion: r.location || null, proveedor: r.supplier || null })) };
  });

  add('devices.view', 'equipos_en_venta', 'Consulta los equipos a la venta (celulares nuevos y usados, computadoras, tablets): estado, precio, características y días a la venta. También los vendidos.' + (can(user, 'devices.cost') ? ' Incluye costo total (compra + repuestos + mano de obra + gastos) y ganancia.' : ''), O({
    texto: S('Marca, modelo, color, almacenamiento o código EQ-xxxxx (opcional)'),
    estado: { type: 'string', enum: ['stock', 'preparacion', 'venta', 'reservado', 'vendido'], description: 'stock = todo lo que no se vendió (opcional; por defecto stock)' },
    tipo: { type: 'string', enum: ['celular', 'computadora', 'notebook', 'tablet', 'otro'], description: 'opcional' },
    condicion: { type: 'string', enum: ['nuevo', 'usado'], description: 'opcional' },
  }), (a) => {
    const where = []; const p = [];
    const st = a.estado || 'stock';
    if (st === 'stock') where.push("d.status IN ('preparacion','venta','reservado')"); else { where.push('d.status=?'); p.push(st); }
    if (a.tipo) { where.push('d.kind=?'); p.push(a.tipo); }
    if (a.condicion) { where.push('d.condition=?'); p.push(a.condicion); }
    if (a.texto) { where.push("(d.code || ' ' || COALESCE(d.brand,'') || ' ' || COALESCE(d.model,'') || ' ' || COALESCE(d.color,'') || ' ' || COALESCE(d.storage,'')) LIKE ?"); p.push(like(a.texto)); }
    const costs = can(user, 'devices.cost');
    const rows = q.all(`SELECT d.*, c.name customer_name, rc.name reserved_name, COALESCE((SELECT SUM(qty*amount) FROM device_costs WHERE device_id=d.id),0) extra_cost
      FROM devices d LEFT JOIN customers c ON c.id=d.customer_id LEFT JOIN customers rc ON rc.id=d.reserved_customer_id WHERE ${where.join(' AND ')} ORDER BY COALESCE(d.sold_at,d.created_at) DESC LIMIT 101`, ...p).map(enrichDevice);
    return { cantidad: Math.min(rows.length, 100), hay_mas: rows.length > 100, equipos: rows.slice(0, 100).map((d) => ({
      id: d.id, codigo: d.code, link: `#/equipos/${d.id}`, equipo: d.name, tipo: d.kind, condicion: d.condition, estado: DSTATUS[d.status], almacenamiento: d.storage || null, ram: d.ram || null, color: d.color || null,
      bateria: d.battery ?? null, grado: d.grade || null, procesador: d.cpu || null, disco: d.disk || null, precio_venta: d.price, dias: d.days,
      ...(d.status === 'reservado' ? { reservado_por: d.reserved_name, sena: d.deposit } : {}),
      ...(d.status === 'vendido' ? { vendido_a: d.customer_name || 'Consumidor final', fecha_venta: d.sold_at, total_venta: d.sale_total } : {}),
      ...(costs ? { origen: ORIGINS[d.origin], costo_compra: d.purchase_cost, otros_costos: d.extra_cost, costo_total: d.total_cost, comision: d.sale_fee || 0,
        ...(d.status === 'vendido' ? { ganancia: d.profit, margen_pct: d.margin } : { ganancia_si_se_vende_al_precio: d.potential_profit }) } : {}),
    })) };
  });

  add('devices.cost', 'ganancia_equipos', 'Resumen de la venta de equipos en un período: cantidad vendida, facturado, costo, comisiones, ganancia y margen, por tipo y por origen, ganancia por mes (últimos 12), stock actual valorizado y equipos que llevan mucho tiempo a la venta.', O({
    desde: S('Fecha AAAA-MM-DD (por defecto, inicio del mes)'), hasta: S('Fecha AAAA-MM-DD (por defecto, hoy)'),
  }), (a) => {
    const t = q.get("SELECT date('now','localtime') d").d;
    return deviceStats(a.desde || t.slice(0, 8) + '01', a.hasta || t);
  });

  add('stock.view', 'sugerir_compras', 'Calcula qué repuestos y accesorios conviene reponer: stock actual, mínimo, consumo de los últimos 30 y 90 días y cantidad sugerida, agrupado por proveedor.', O({
    tipo: { type: 'string', enum: ['repuesto', 'accesorio'], description: 'Filtrar por tipo (opcional)' },
  }), (a) => {
    const rows = q.all(`SELECT p.id, p.kind, p.name, p.stock, p.min_stock, p.cost, s.name supplier,
      COALESCE((SELECT -SUM(qty) FROM stock_movements m WHERE m.product_id=p.id AND m.qty<0 AND m.type IN ('venta','uso_reparacion') AND m.created_at >= datetime('now','localtime','-30 days')),0) c30,
      COALESCE((SELECT -SUM(qty) FROM stock_movements m WHERE m.product_id=p.id AND m.qty<0 AND m.type IN ('venta','uso_reparacion') AND m.created_at >= datetime('now','localtime','-90 days')),0) c90
      FROM products p LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE p.active=1 ${a.tipo ? 'AND p.kind=?' : ''}`, ...(a.tipo ? [a.tipo] : []));
    const costs = can(user, 'finance') || can(user, 'purchases');
    const list = rows.map((r) => {
      const target = Math.max(r.min_stock * 2, Math.ceil(r.c30 * 1.2), Math.ceil(r.c90 / 3));
      return { ...r, sugerido: Math.max(0, Math.ceil(target - r.stock)) };
    }).filter((r) => r.sugerido > 0 && (r.stock <= r.min_stock || r.c30 > 0)).sort((x, y) => y.c30 - x.c30).slice(0, 80);
    return { productos: list.map((r) => ({ id: r.id, tipo: r.kind, nombre: r.name, stock: r.stock, minimo: r.min_stock, vendidos_o_usados_30d: r.c30, en_90d: r.c90, comprar: r.sugerido,
      proveedor: r.supplier || 'Sin proveedor', ...(costs ? { costo_estimado: Math.round(r.sugerido * r.cost) } : {}) })),
    criterio: 'Se sugiere llegar al mayor entre: el doble del mínimo, el consumo de 30 días +20% o el promedio mensual de 90 días.' };
  });

  add('finance', 'finanzas', 'Reporte financiero de un período: ingresos, egresos, gastos por categoría, medios de pago, ganancia de reparaciones y ventas, ticket promedio, servicios y productos más vendidos, rendimiento por técnico, y comparación con el período anterior.', O({
    desde: D('Desde (por defecto, inicio del mes)'), hasta: D('Hasta (por defecto, hoy)'),
  }), (a) => {
    const t = today(); const to = isoDate(a.hasta, t); const from = isoDate(a.desde, t.slice(0, 8) + '01');
    const r = computeReport(from, to);
    const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
    const pTo = shiftDays(from, -1); const pFrom = shiftDays(pTo, -(days - 1));
    const prev = computeReport(pFrom, pTo);
    const pick = (x) => ({ ingresos: x.cash.ingresos, egresos: x.cash.egresos, ganancia_bruta: x.grossProfit, gastos_operativos: x.expensesOp, ganancia_neta: x.netProfit, reparaciones_entregadas: x.repairs.n, ventas_mostrador: x.sales.n });
    return {
      periodo: { desde: from, hasta: to, dias: days }, resumen: pick(r),
      reparaciones: { entregadas: r.repairs.n, facturado: r.repairs.total, costo_repuestos: r.repairs.cost, ticket_promedio: Math.round(r.avgTicket) },
      ventas_mostrador: { cantidad: r.sales.n, total: r.sales.total, costo: r.sales.cost },
      ordenes_ingresadas: r.created, ingresos_por_categoria: r.incomeByCat, egresos_por_categoria: r.expByCat, ingresos_por_medio_de_pago: r.byMethod,
      servicios_top: r.topServices, productos_top: r.topProducts, por_tecnico: r.byTech, marcas_top: r.topBrands,
      por_dia: r.daily.length > 62 ? undefined : r.daily,
      periodo_anterior: { desde: pFrom, hasta: pTo, ...pick(prev) },
      nota: 'Los egresos incluyen compras de stock. Ganancia bruta = ventas − costo de repuestos/productos. Ganancia neta = bruta − gastos operativos.',
    };
  });

  add('cash', 'caja', 'Movimientos de caja (ingresos y egresos) con totales por medio de pago. Sin permiso de finanzas solo se puede ver el día de hoy.', O({ desde: D('Desde'), hasta: D('Hasta') }), (a) => {
    const t = today(); let from = isoDate(a.desde, t); let to = isoDate(a.hasta, t);
    if (!can(user, 'finance')) { from = t; to = t; }
    const R = (sql) => q.all(sql, from, to);
    return {
      desde: from, hasta: to,
      totales: q.get("SELECT COALESCE(SUM(CASE WHEN type='ingreso' THEN amount END),0) ingresos, COALESCE(SUM(CASE WHEN type='egreso' THEN amount END),0) egresos FROM cash_movements WHERE date(created_at) BETWEEN ? AND ?", from, to),
      por_medio: R("SELECT COALESCE(method,'Efectivo') medio, SUM(CASE WHEN type='ingreso' THEN amount ELSE 0 END) ingresos, SUM(CASE WHEN type='egreso' THEN amount ELSE 0 END) egresos FROM cash_movements WHERE date(created_at) BETWEEN ? AND ? GROUP BY medio"),
      ultimos_movimientos: q.all('SELECT m.created_at fecha, m.type tipo, m.category categoria, m.method medio, m.amount monto, m.description detalle FROM cash_movements m WHERE date(m.created_at) BETWEEN ? AND ? ORDER BY m.id DESC LIMIT 40', from, to),
    };
  });

  add('accounts', 'cuentas_corrientes', 'Clientes que deben plata en cuenta corriente (saldo a cobrar), ordenados de mayor a menor, con el total.', O({}), () => {
    const rows = q.all(`SELECT c.id, c.name, SUM(CASE WHEN m.type='cargo' THEN m.amount ELSE -m.amount END) saldo, MAX(m.created_at) ultimo FROM account_movements m JOIN customers c ON c.id=m.customer_id
      GROUP BY c.id HAVING saldo > 0.009 ORDER BY saldo DESC LIMIT 50`);
    return { total_a_cobrar: rows.reduce((s, r) => s + r.saldo, 0), clientes: rows.map((r) => ({ id: r.id, link: `#/clientes/${r.id}`, nombre: r.name, debe: r.saldo, ultimo_movimiento: r.ultimo })) };
  });

  add('warranties', 'garantias', 'Garantías de reparaciones entregadas: vigentes, por vencer en 7 días, o reingresos por garantía.', O({
    tipo: { type: 'string', enum: ['por_vencer', 'vigentes', 'reingresos'], description: 'Qué listar (por defecto por_vencer)' },
  }), (a) => {
    const t = today(); const tipo = a.tipo || 'por_vencer';
    const sql = tipo === 'reingresos' ? 'o.warranty_of IS NOT NULL ORDER BY o.id DESC LIMIT 40'
      : tipo === 'vigentes' ? 'o.warranty_until >= ? ORDER BY o.warranty_until LIMIT 60' : "o.warranty_until BETWEEN ? AND date(?, '+7 days') ORDER BY o.warranty_until LIMIT 60";
    const p = tipo === 'reingresos' ? [] : tipo === 'vigentes' ? [t] : [t, t];
    return { tipo, ordenes: q.all(`${ORDER_SELECT} WHERE ${sql}`, ...p).map((o) => ({ ...slimOrder(withBalance(o)), garantia_hasta: o.warranty_until })) };
  });

  add('agenda', 'turnos', 'Agenda de turnos entre dos fechas.', O({ desde: D('Desde (por defecto hoy)'), hasta: D('Hasta (por defecto 7 días después)') }), (a) => {
    const from = isoDate(a.desde, today()); const to = isoDate(a.hasta, shiftDays(from, 7));
    return { desde: from, hasta: to, turnos: q.all("SELECT a.date fecha, a.time hora, a.duration minutos, COALESCE(c.name,a.name) cliente, a.device equipo, a.reason motivo, a.status estado, a.order_id FROM appointments a LEFT JOIN customers c ON c.id=a.customer_id WHERE a.date BETWEEN ? AND ? ORDER BY a.date, a.time LIMIT 100", from, to) };
  });

  if (can(user, 'purchases') || can(user, 'suppliers.view')) add(null, 'proveedores_y_compras', 'Proveedores (con cantidad de productos que proveen) y órdenes de compra pendientes de recibir.', O({}), () => ({
    proveedores: q.all('SELECT s.id, s.name nombre, s.contact contacto, s.notes notas, (SELECT COUNT(*) FROM products p WHERE p.supplier_id=s.id AND p.active=1) productos FROM suppliers s ORDER BY s.name LIMIT 60'),
    compras_pendientes: can(user, 'purchases') ? q.all("SELECT p.id, p.status estado, p.total, p.created_at fecha, s.name proveedor, (SELECT COUNT(*) FROM purchase_items WHERE purchase_id=p.id) items FROM purchases p LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE p.status<>'recibida' ORDER BY p.id DESC LIMIT 30") : undefined,
  }));

  if (can(user, 'orders') || can(user, 'customers')) add(null, 'preparar_whatsapp', 'Prepara un mensaje de WhatsApp para el cliente de una orden. El sistema muestra un botón para que el usuario lo revise y lo envíe; vos no ves el teléfono. Usalo solo cuando el usuario pida escribirle o avisarle a un cliente.', O({
    orden: S('Código o número de la orden'), mensaje: S('Texto completo del mensaje, en tono cordial y rioplatense. Podés usar *negrita* de WhatsApp.'),
  }, ['orden', 'mensaje']), (a) => {
    const o = findOrder(a.orden);
    if (!o.customer_phone) return { ok: false, error: 'El cliente de esa orden no tiene teléfono cargado' };
    ctx.actions.push({ type: 'whatsapp', label: `Enviar WhatsApp a ${o.customer_name} (${o.code})`, url: waLink(o.customer_phone, String(a.mensaje || ''), getSettings().wa_country), text: String(a.mensaje || '') });
    return { ok: true, nota: 'Se le mostró al usuario un botón para abrir WhatsApp con el mensaje. Avisale que lo revise y toque Enviar.' };
  });

  if (user.role === 'admin') add(null, 'consulta_sql', `Consulta SQL de solo lectura (SQLite) para preguntas que las otras herramientas no cubren. Solo SELECT, máximo 200 filas. Fechas guardadas como texto 'AAAA-MM-DD HH:MM:SS' en hora local. Los montos están en pesos. Tablas: ${schemaText()}`,
    O({ sql: S('Una consulta SELECT') }, ['sql']), (a) => runSql(a.sql));

  return T;
}
