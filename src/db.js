import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runMigrations, syncDeviceCatalog } from './migrations.js';
import * as deviceCatalog from './data/catalogo-equipos.js';

export const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = path.resolve(APP_DIR, process.env.DATA_DIR || 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const BACKUP_DIR = path.resolve(APP_DIR, process.env.BACKUP_DIR || path.join(DATA_DIR, 'backups'));
for (const d of [DATA_DIR, UPLOADS_DIR, BACKUP_DIR]) fs.mkdirSync(d, { recursive: true });

export const DB_FILE = path.join(DATA_DIR, 'chartech.db');
// fold(texto): minúsculas y sin acentos, para buscar "modulo" y encontrar "Módulo"
export const fold = (v) => (v == null ? '' : String(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase());
function openDb() {
  const inst = new DatabaseSync(DB_FILE);
  inst.function('fold', { deterministic: true }, fold);
  inst.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  return inst;
}
export let db = openDb();
export function closeDb() {
  try { db.close(); } catch { /* ya cerrada */ }
}
export function reopenDb() {
  closeDb();
  db = openDb();
  return migrate();
}

const norm = (v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);
export const q = {
  all: (sql, ...p) => db.prepare(sql).all(...p.map(norm)),
  get: (sql, ...p) => db.prepare(sql).get(...p.map(norm)),
  run: (sql, ...p) => db.prepare(sql).run(...p.map(norm)),
};

let depth = 0;
export function tx(fn) {
  if (depth > 0) return fn();
  db.exec('BEGIN');
  depth++;
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { try { db.exec('ROLLBACK'); } catch { /* ya cerrada */ } throw e; }
  finally { depth--; }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, username TEXT UNIQUE NOT NULL COLLATE NOCASE, password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'tecnico', active INTEGER NOT NULL DEFAULT 1, created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL, last_seen TEXT);
CREATE TABLE IF NOT EXISTS customers(id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, email TEXT, dni TEXT, address TEXT, notes TEXT, created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS statuses(id INTEGER PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL DEFAULT '#71717A', sort INTEGER NOT NULL DEFAULT 0, kind TEXT NOT NULL DEFAULT 'open', template TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS models(id INTEGER PRIMARY KEY, brand TEXT NOT NULL, model TEXT NOT NULL, UNIQUE(brand, model));
CREATE TABLE IF NOT EXISTS services(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, warranty_days INTEGER DEFAULT 30, minutes INTEGER DEFAULT 60, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS suppliers(id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, email TEXT, contact TEXT, notes TEXT, created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'repuesto', name TEXT NOT NULL, sku TEXT, category TEXT, brand TEXT, compatible TEXT, cost REAL DEFAULT 0, price REAL DEFAULT 0, stock REAL DEFAULT 0, min_stock REAL DEFAULT 0, location TEXT, supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL, active INTEGER DEFAULT 1, created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS prices(id INTEGER PRIMARY KEY, model_id INTEGER REFERENCES models(id) ON DELETE CASCADE, service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE, variant TEXT DEFAULT '', price REAL NOT NULL DEFAULT 0, product_id INTEGER REFERENCES products(id) ON DELETE SET NULL, updated_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS stock_movements(id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE, qty REAL NOT NULL, type TEXT NOT NULL, ref TEXT, note TEXT, user_id INTEGER, created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY, code TEXT UNIQUE, token TEXT UNIQUE, customer_id INTEGER NOT NULL REFERENCES customers(id), brand TEXT, model TEXT, model_id INTEGER, imei TEXT, color TEXT, unlock_type TEXT, unlock_code TEXT, problem TEXT, accessories TEXT, checklist_in TEXT, checklist_out TEXT, damages TEXT, status_id INTEGER REFERENCES statuses(id), technician_id INTEGER REFERENCES users(id), priority TEXT DEFAULT 'normal', due_date TEXT, diagnosis TEXT, internal_notes TEXT, budget_status TEXT DEFAULT 'ninguno', budget_sent_at TEXT, budget_answered_at TEXT, warranty_days INTEGER, delivered_at TEXT, warranty_until TEXT, warranty_of INTEGER REFERENCES orders(id), appointment_id INTEGER, created_by INTEGER, created_at TEXT DEFAULT (datetime('now','localtime')), updated_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS order_items(id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE, kind TEXT NOT NULL DEFAULT 'servicio', description TEXT NOT NULL, service_id INTEGER, product_id INTEGER, qty REAL DEFAULT 1, unit_price REAL DEFAULT 0, unit_cost REAL DEFAULT 0, stock_applied INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS order_events(id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE, type TEXT, message TEXT, public INTEGER DEFAULT 0, user_id INTEGER, created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS order_photos(id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE, filename TEXT NOT NULL, caption TEXT, public INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS sales(id INTEGER PRIMARY KEY, customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL, subtotal REAL DEFAULT 0, discount REAL DEFAULT 0, total REAL DEFAULT 0, method TEXT, on_account INTEGER DEFAULT 0, user_id INTEGER, note TEXT, created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS sale_items(id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE, product_id INTEGER, description TEXT, qty REAL, unit_price REAL, unit_cost REAL);
CREATE TABLE IF NOT EXISTS cash_movements(id INTEGER PRIMARY KEY, type TEXT NOT NULL, category TEXT, method TEXT, amount REAL NOT NULL, description TEXT, expense_kind TEXT, order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL, sale_id INTEGER REFERENCES sales(id) ON DELETE CASCADE, customer_id INTEGER, purchase_id INTEGER, user_id INTEGER, created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS account_movements(id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE, type TEXT NOT NULL, amount REAL NOT NULL, description TEXT, order_id INTEGER, sale_id INTEGER REFERENCES sales(id) ON DELETE CASCADE, user_id INTEGER, created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS purchases(id INTEGER PRIMARY KEY, supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL, status TEXT DEFAULT 'borrador', note TEXT, total REAL DEFAULT 0, received_at TEXT, paid INTEGER DEFAULT 0, user_id INTEGER, created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS purchase_items(id INTEGER PRIMARY KEY, purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE, product_id INTEGER REFERENCES products(id) ON DELETE SET NULL, description TEXT, qty REAL, unit_cost REAL);
CREATE TABLE IF NOT EXISTS appointments(id INTEGER PRIMARY KEY, customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL, name TEXT, phone TEXT, date TEXT NOT NULL, time TEXT, duration INTEGER DEFAULT 30, device TEXT, reason TEXT, status TEXT DEFAULT 'pendiente', order_id INTEGER, user_id INTEGER, created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS notifications(id INTEGER PRIMARY KEY, message TEXT, link TEXT, read INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS ai_usage(id INTEGER PRIMARY KEY, user_id INTEGER, feature TEXT, model TEXT, tokens_in INTEGER DEFAULT 0, tokens_out INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE INDEX IF NOT EXISTS ix_ai_usage_date ON ai_usage(created_at);
CREATE INDEX IF NOT EXISTS ix_orders_status ON orders(status_id);
CREATE INDEX IF NOT EXISTS ix_orders_customer ON orders(customer_id);
CREATE INDEX IF NOT EXISTS ix_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS ix_events_order ON order_events(order_id);
CREATE INDEX IF NOT EXISTS ix_cash_date ON cash_movements(created_at);
CREATE INDEX IF NOT EXISTS ix_cash_order ON cash_movements(order_id);
CREATE INDEX IF NOT EXISTS ix_acc_customer ON account_movements(customer_id);
CREATE INDEX IF NOT EXISTS ix_prices_model ON prices(model_id);
CREATE INDEX IF NOT EXISTS ix_appt_date ON appointments(date);
`;

export const DEFAULT_SETTINGS = {
  business_name: 'CharTech',
  business_tagline: 'Servicio técnico de celulares',
  phone: '', whatsapp: '', email: '', address: '', instagram: '', cuit: '',
  hours: 'Lunes a viernes de 10 a 19 hs · Sábados de 10 a 13 hs',
  public_url: '',
  wa_country: '549',
  default_warranty_days: 30,
  labor_pct: 100, shipping_cost: 0, price_round_step: 5000, // cálculo de precios de reparaciones
  // Equipos en venta
  device_warranty_new: 180, device_warranty_used: 90, device_stale_days: 60, reservation_days: 7,
  payment_fees: {}, // { 'Tarjeta de crédito': 10 } → % de comisión por medio de pago (lo paga el cliente como recargo, salvo promo)
  device_terms: 'La garantía cubre fallas de funcionamiento no provocadas por el uso. No cubre golpes, humedad, pantallas rotas ni intervenciones de terceros. Presentar este comprobante.',
  budget_validity_days: 7,
  order_terms: [
    'El presupuesto tiene una validez de {validez} días.',
    'La garantía cubre únicamente la reparación realizada y el repuesto colocado. No cubre golpes, humedad, roturas posteriores ni intervenciones de terceros.',
    'No nos responsabilizamos por la pérdida de información. Recomendamos hacer una copia de seguridad antes de dejar el equipo.',
    'Los equipos no retirados dentro de los 90 días de avisada su finalización podrán considerarse abandonados.',
    'El cliente declara ser el propietario legítimo del equipo.',
  ].join('\n'),
  checklist_items: ['Enciende', 'Pantalla / táctil', 'Cámara trasera', 'Cámara frontal', 'Huella / desbloqueo facial', 'Carga', 'Parlante / audio', 'Micrófono', 'Señal / SIM', 'WiFi / Bluetooth', 'Botones', 'Vibración'],
  // Checklist de ingreso según el tipo de equipo (el de celular es checklist_items)
  checklist_items_tablet: ['Enciende', 'Pantalla / táctil', 'Cámaras', 'Carga', 'Parlantes / audio', 'Micrófono', 'WiFi / Bluetooth', 'Botones', 'Señal / SIM (si tiene)'],
  checklist_items_notebook: ['Enciende', 'Pantalla / imagen', 'Teclado', 'Touchpad', 'Carga / cargador', 'Batería', 'WiFi', 'Puertos USB', 'Audio / parlantes', 'Cámara web', 'Bisagras', 'Disco / arranca el sistema'],
  checklist_items_pc: ['Enciende', 'Da video', 'Arranca el sistema', 'Puertos USB', 'Audio', 'Red / WiFi', 'Coolers', 'Lectora (si tiene)'],
  checklist_items_otro: ['Enciende', 'Carga', 'Botones', 'Estado general'],
  payment_methods: ['Efectivo', 'Transferencia', 'Mercado Pago', 'Tarjeta de débito', 'Tarjeta de crédito'],
  income_categories: ['Reparaciones', 'Venta de accesorios', 'Cobro cuenta corriente', 'Venta de equipos', 'Señas de equipos', 'Otros ingresos'],
  expense_categories: ['Compra de repuestos', 'Compra de accesorios', 'Alquiler', 'Servicios (luz, internet)', 'Sueldos', 'Impuestos', 'Publicidad', 'Herramientas e insumos', 'Compra de equipos', 'Comisiones de medios de pago', 'Devolución de señas', 'Otros gastos'],
  part_categories: ['Módulos / Pantallas', 'Baterías', 'Pines de carga', 'Cámaras', 'Tapas', 'Flex', 'Otros'],
  accessory_categories: ['Fundas', 'Vidrios templados', 'Cargadores', 'Cables', 'Auriculares', 'Soportes', 'Otros'],
  variants: ['Original', 'OLED', 'Incell', 'Genérico'],
  tpl_budget: 'Hola {cliente}! 👋 Te pasamos el presupuesto para tu {equipo} (orden {codigo}):\n{items}\n*Total: {total}*\nPodés aprobarlo o rechazarlo desde acá: {link}\nValidez: {validez} días. ¡Gracias por elegir {negocio}!',
  tpl_quote: 'Hola! 👋 Te paso el presupuesto para tu {equipo}:\n{items}\n*Total: {total}*\nValidez: {validez} días. Te esperamos en {negocio} ({direccion}). Horario: {horario}.',
  tpl_appointment: 'Hola {cliente}! Te recordamos tu turno en {negocio} el {fecha} a las {hora}. Dirección: {direccion}. ¡Te esperamos!',
  email_footer: 'Gracias por confiar en nosotros.',
  ai_enabled: true, ai_api_key: '', ai_model: '', ai_roles: ['tecnico', 'mostrador'], ai_instructions: '', ai_photos: true,
  smtp_host: '', smtp_port: 587, smtp_secure: false, smtp_user: '', smtp_pass: '', smtp_from: '',
  ticket_width: '80mm', label_size: '50x25',
};

const DEFAULT_STATUSES = [
  ['Ingresado', '#71717A', 'open', 'Hola {cliente}! 👋 Recibimos tu {equipo} en {negocio}. Tu número de orden es *{codigo}*. Podés seguir la reparación acá: {link}'],
  ['En diagnóstico', '#2563EB', 'open', 'Hola {cliente}, tu {equipo} (orden {codigo}) está en diagnóstico. Te avisamos apenas tengamos novedades. Seguimiento: {link}'],
  ['Presupuesto enviado', '#D97706', 'budget', 'Hola {cliente}! Te pasamos el presupuesto de tu {equipo}: {total}. Podés aprobarlo acá: {link}'],
  ['Esperando repuesto', '#DB2777', 'waiting', 'Hola {cliente}, estamos esperando el repuesto para tu {equipo} (orden {codigo}). Te avisamos cuando llegue. Seguimiento: {link}'],
  ['En reparación', '#7C3AED', 'repair', 'Hola {cliente}! 🔧 Ya estamos trabajando en tu {equipo} (orden {codigo}). Seguimiento: {link}'],
  ['Listo para retirar', '#059669', 'ready', 'Hola {cliente}! ✅ Tu {equipo} ya está listo para retirar en {negocio}.\nTotal: {total} · Saldo a pagar: {saldo}\nHorario: {horario}\nOrden: {codigo}'],
  ['Entregado', '#3F3F46', 'delivered', '¡Gracias por confiar en {negocio}, {cliente}! 🙌 Tu reparación tiene garantía hasta el {garantia}. Cualquier consulta escribinos por acá.'],
  ['Sin reparación / Devuelto', '#DC2626', 'cancelled', 'Hola {cliente}, lamentablemente tu {equipo} (orden {codigo}) no pudo ser reparado. Podés pasar a retirarlo en nuestro horario: {horario}.'],
];

const DEFAULT_SERVICES = [
  ['Cambio de módulo / pantalla', 90, 90], ['Cambio de batería', 90, 45], ['Cambio de pin de carga', 60, 60],
  ['Cambio de cámara trasera', 60, 60], ['Cambio de cámara frontal', 60, 60], ['Cambio de tapa trasera', 30, 45],
  ['Cambio de vidrio de cámara', 30, 30], ['Cambio de parlante / auricular', 60, 60], ['Limpieza por humedad', 0, 120],
  ['Reparación de placa', 30, 240], ['Software / Flasheo', 15, 60], ['Diagnóstico', 0, 30],
];

const DEFAULT_MODELS = {
  Samsung: ['Galaxy A05', 'Galaxy A06', 'Galaxy A15', 'Galaxy A16', 'Galaxy A25', 'Galaxy A35', 'Galaxy A55', 'Galaxy S23', 'Galaxy S24'],
  Motorola: ['Moto E14', 'Moto G05', 'Moto G24', 'Moto G34', 'Moto G54', 'Moto G85', 'Edge 50'],
  Xiaomi: ['Redmi 13C', 'Redmi 14C', 'Redmi Note 13', 'Redmi Note 14', 'Poco X6'],
};

export function migrate() {
  const hadData = (() => { try { return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='users'").get() && db.prepare('SELECT COUNT(*) n FROM users').get().n > 0; } catch { return false; } })();
  db.exec(SCHEMA);
  const ins = db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)');
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) ins.run(k, JSON.stringify(v));
  if (!q.get('SELECT COUNT(*) n FROM statuses').n) {
    DEFAULT_STATUSES.forEach(([name, color, kind, tpl], i) => q.run('INSERT INTO statuses(name,color,sort,kind,template) VALUES(?,?,?,?,?)', name, color, i + 1, kind, tpl));
  }
  if (!q.get('SELECT COUNT(*) n FROM services').n) {
    for (const [name, w, m] of DEFAULT_SERVICES) q.run('INSERT INTO services(name,warranty_days,minutes) VALUES(?,?,?)', name, w, m);
  }
  if (!q.get('SELECT COUNT(*) n FROM models').n) {
    for (const [b, list] of Object.entries(DEFAULT_MODELS)) for (const m of list) q.run('INSERT OR IGNORE INTO models(brand,model) VALUES(?,?)', b, m);
  }
  q.run("DELETE FROM sessions WHERE expires_at < datetime('now','localtime')");
  // Migraciones versionadas (1.2+): cambios aditivos con copia de seguridad previa
  const result = runMigrations(db, { backupDir: BACKUP_DIR, hadData });
  syncDeviceCatalog(db, deviceCatalog);
  return result;
}
export const migration = migrate();
