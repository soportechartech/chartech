// Migraciones versionadas de la base de datos (desde CharTech 1.2).
//
// Reglas:
//  - Solo se AGREGAN cosas (tablas, columnas, índices, datos de configuración). Nunca DROP/DELETE de datos existentes.
//  - Cada migración corre dentro de una transacción: si falla, la base queda exactamente como estaba.
//  - Antes de aplicar migraciones pendientes sobre una base con datos se crea una copia
//    data/backups/chartech-premigracion-vX-a-vY-FECHA.db que NO se borra con la rotación diaria.
//  - La versión aplicada se guarda en PRAGMA user_version y en la tabla schema_migrations (historial legible).
//  - Son idempotentes: addColumn/CREATE ... IF NOT EXISTS permiten re-ejecutarlas sin error.
import fs from 'node:fs';
import path from 'node:path';

export const MIGRATIONS = [
  {
    version: 1,
    name: 'Códigos de barras en productos (código interno permanente + código de fábrica)',
    up(db, h) {
      // code: código interno CTP000123, permanente (los productos no se borran, se desactivan)
      // barcode: código de fábrica (EAN/UPC/otro) cuando el producto lo trae
      h.addColumn('products', 'code', 'TEXT');
      h.addColumn('products', 'barcode', 'TEXT');
      db.exec("UPDATE products SET code = 'CTP' || substr('000000' || id, -6, 6) WHERE code IS NULL AND id < 1000000");
      db.exec("UPDATE products SET code = 'CTP' || id WHERE code IS NULL");
      db.exec('CREATE UNIQUE INDEX IF NOT EXISTS ux_products_code ON products(code) WHERE code IS NOT NULL');
      db.exec('CREATE UNIQUE INDEX IF NOT EXISTS ux_products_barcode ON products(barcode) WHERE barcode IS NOT NULL');
      db.exec('CREATE INDEX IF NOT EXISTS idx_products_sku ON products(sku)');
      db.exec('CREATE INDEX IF NOT EXISTS idx_orders_imei ON orders(imei)');
    },
  },
  {
    version: 2,
    name: 'Lista de precios: cálculo automático (repuesto + envío + mano de obra %)',
    up(db, h) {
      // Si part_cost tiene valor, el precio se calcula; si es NULL el precio es manual como hasta ahora
      h.addColumn('prices', 'part_cost', 'REAL');
      h.addColumn('prices', 'shipping_cost', 'REAL');
      h.addColumn('prices', 'labor_pct', 'REAL'); // NULL = usa el porcentaje general de Configuración
    },
  },
  {
    version: 3,
    name: 'Equipos en venta (celulares, notebooks y PC): fichas, libro de costos, fotos, reservas y ventas',
    up(db, h) {
      db.exec(`
CREATE TABLE IF NOT EXISTS devices(id INTEGER PRIMARY KEY, code TEXT UNIQUE, type TEXT NOT NULL DEFAULT 'celular', condition TEXT NOT NULL DEFAULT 'usado',
  brand TEXT NOT NULL, model TEXT NOT NULL, color TEXT, storage TEXT, ram TEXT, battery_health INTEGER, imei TEXT, imei2 TEXT, serial TEXT, barcode TEXT,
  specs TEXT, includes TEXT, cosmetic TEXT, notes TEXT, public_description TEXT,
  origin TEXT NOT NULL DEFAULT 'proveedor', supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL, seller_customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL, price REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'preparacion', warranty_days INTEGER,
  public_token TEXT UNIQUE, published INTEGER NOT NULL DEFAULT 1, customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL, sale_id INTEGER REFERENCES sales(id) ON DELETE SET NULL,
  sold_price REAL, sold_at TEXT, warranty_until TEXT, fee_absorbed REAL NOT NULL DEFAULT 0, created_by INTEGER, created_at TEXT DEFAULT (datetime('now','localtime')),
  updated_at TEXT DEFAULT (datetime('now','localtime')), deleted_at TEXT);
CREATE INDEX IF NOT EXISTS ix_devices_status ON devices(status);
CREATE INDEX IF NOT EXISTS ix_devices_imei ON devices(imei);
CREATE INDEX IF NOT EXISTS ix_devices_serial ON devices(serial);
CREATE UNIQUE INDEX IF NOT EXISTS ux_devices_barcode ON devices(barcode) WHERE barcode IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_devices_order ON devices(order_id) WHERE order_id IS NOT NULL AND deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS device_costs(id INTEGER PRIMARY KEY, device_id INTEGER NOT NULL REFERENCES devices(id), kind TEXT NOT NULL, description TEXT, amount REAL,
  product_id INTEGER REFERENCES products(id), qty REAL, cash_movement_id INTEGER, created_by INTEGER, created_at TEXT DEFAULT (datetime('now','localtime')),
  voided_at TEXT, voided_by INTEGER, void_reason TEXT);
CREATE INDEX IF NOT EXISTS ix_device_costs_device ON device_costs(device_id);
CREATE UNIQUE INDEX IF NOT EXISTS ux_device_costs_purchase ON device_costs(device_id) WHERE kind='compra' AND voided_at IS NULL;
CREATE TABLE IF NOT EXISTS device_photos(id INTEGER PRIMARY KEY, device_id INTEGER NOT NULL REFERENCES devices(id), filename TEXT NOT NULL, sort INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS device_reservations(id INTEGER PRIMARY KEY, device_id INTEGER NOT NULL REFERENCES devices(id), customer_id INTEGER NOT NULL REFERENCES customers(id),
  deposit REAL NOT NULL DEFAULT 0, method TEXT, status TEXT NOT NULL DEFAULT 'activa', expires_at TEXT, note TEXT, user_id INTEGER,
  created_at TEXT DEFAULT (datetime('now','localtime')), closed_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_device_res_active ON device_reservations(device_id) WHERE status='activa';`);
      h.addColumn('sales', 'idem_key', 'TEXT');
      db.exec('CREATE UNIQUE INDEX IF NOT EXISTS ux_sales_idem ON sales(idem_key) WHERE idem_key IS NOT NULL');
      h.addColumn('sale_items', 'device_id', 'INTEGER');
      h.addColumn('cash_movements', 'device_id', 'INTEGER');
      // Categorías nuevas: se AGREGAN a las del usuario, nunca se reemplazan
      const add = (key, items) => {
        const row = db.prepare('SELECT value FROM settings WHERE key=?').get(key);
        if (!row) return;
        let list; try { list = JSON.parse(row.value); } catch { return; }
        if (!Array.isArray(list)) return;
        for (const it of items) if (!list.includes(it)) list.push(it);
        db.prepare('UPDATE settings SET value=? WHERE key=?').run(JSON.stringify(list), key);
      };
      add('income_categories', ['Venta de equipos', 'Señas de equipos']);
      add('expense_categories', ['Compra de equipos', 'Comisiones de medios de pago', 'Devolución de señas']);
    },
  },
];

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

export function helpers(db) {
  const cols = (table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  return {
    hasColumn: (table, col) => cols(table).includes(col),
    addColumn(table, col, def) { if (!cols(table).includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`); },
    // Agrega valores a una lista de configuración (JSON array) sin quitar ni reordenar los del usuario
    appendSettingList(key, values) {
      const row = db.prepare('SELECT value FROM settings WHERE key=?').get(key);
      let list = []; try { list = row ? JSON.parse(row.value) : []; } catch { list = []; }
      if (!Array.isArray(list)) return;
      let changed = false;
      for (const v of values) if (!list.includes(v)) { list.push(v); changed = true; }
      if (changed || !row) db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, JSON.stringify(list));
    },
    setDefault(key, value) { db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)').run(key, JSON.stringify(value)); },
  };
}

export function currentVersion(db) { return db.prepare('PRAGMA user_version').get().user_version; }
export const targetVersion = () => MIGRATIONS.reduce((m, x) => Math.max(m, x.version), 0);

export function runMigrations(db, { backupDir, hadData, log = console.log } = {}) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))`);
  const from = currentVersion(db);
  const pending = MIGRATIONS.filter((m) => m.version > from).sort((a, b) => a.version - b.version);
  if (!pending.length) return { from, to: from, applied: [], backup: null };
  const to = pending[pending.length - 1].version;
  let backup = null;
  if (hadData && backupDir) {
    backup = path.join(backupDir, `chartech-premigracion-v${from}-a-v${to}-${stamp()}.db`);
    fs.mkdirSync(backupDir, { recursive: true });
    // Si la copia falla (por ejemplo, disco lleno) NO se migra: se aborta el arranque con la base intacta.
    db.exec(`VACUUM INTO '${backup.replace(/'/g, "''")}'`);
    log(`[migraciones] Copia de seguridad previa: ${backup}`);
  }
  const h = helpers(db);
  const applied = [];
  for (const m of pending) {
    db.exec('BEGIN IMMEDIATE');
    try {
      m.up(db, h);
      db.prepare('INSERT OR REPLACE INTO schema_migrations(version,name) VALUES(?,?)').run(m.version, m.name);
      db.exec(`PRAGMA user_version = ${Number(m.version)}`);
      db.exec('COMMIT');
      applied.push(m.version);
      log(`[migraciones] Aplicada v${m.version}: ${m.name}`);
    } catch (e) {
      db.exec('ROLLBACK');
      e.message = `Falló la migración v${m.version} (${m.name}). La base quedó sin cambios${backup ? ` y hay una copia en ${backup}` : ''}. Detalle: ${e.message}`;
      throw e;
    }
  }
  return { from, to, applied, backup };
}
