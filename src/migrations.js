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
  {
    version: 4,
    name: 'IA con cualquier proveedor (Gemini, ChatGPT, Claude, OpenRouter): registro de proveedor y errores',
    up(db, h) {
      h.addColumn('ai_usage', 'provider', 'TEXT');
      h.addColumn('ai_usage', 'error', 'TEXT');
      // Las instalaciones anteriores usaban siempre Google Gemini
      const key = db.prepare("SELECT value FROM settings WHERE key='ai_api_key'").get();
      if (key && JSON.parse(key.value || '""')) h.setDefault('ai_provider', 'gemini');
      db.exec("UPDATE ai_usage SET provider='gemini' WHERE provider IS NULL");
    },
  },
  {
    version: 5,
    name: 'Agenda de vendedores (compras de usados a particulares, separada de clientes)',
    up(db, h) {
      db.exec(`CREATE TABLE IF NOT EXISTS sellers(id INTEGER PRIMARY KEY, name TEXT NOT NULL, dni TEXT, phone TEXT, email TEXT, address TEXT, notes TEXT,
        created_at TEXT DEFAULT (datetime('now','localtime')), updated_at TEXT DEFAULT (datetime('now','localtime')));
        CREATE INDEX IF NOT EXISTS ix_sellers_name ON sellers(name);
        CREATE INDEX IF NOT EXISTS ix_sellers_dni ON sellers(dni);`);
      h.addColumn('devices', 'seller_id', 'INTEGER REFERENCES sellers(id)');
      db.exec('CREATE INDEX IF NOT EXISTS ix_devices_seller ON devices(seller_id)');
      // Los equipos comprados a particulares que se cargaron como "cliente" pasan a la agenda de vendedores
      const rows = db.prepare(`SELECT DISTINCT c.id, c.name, c.dni, c.phone, c.email, c.address FROM devices d JOIN customers c ON c.id=d.seller_customer_id
        WHERE d.origin='particular' AND d.seller_id IS NULL`).all();
      for (const c of rows) {
        const sid = db.prepare('INSERT INTO sellers(name,dni,phone,email,address,notes) VALUES(?,?,?,?,?,?)').run(c.name, c.dni, c.phone, c.email, c.address, 'Pasado desde Clientes al actualizar').lastInsertRowid;
        db.prepare("UPDATE devices SET seller_id=? WHERE origin='particular' AND seller_customer_id=?").run(sid, c.id);
      }
    },
  },
  {
    version: 6,
    name: 'Catálogo de marcas y modelos, tipo de equipo en órdenes y reconocimiento de modelo por IMEI',
    up(db, h) {
      db.exec(`CREATE TABLE IF NOT EXISTS device_catalog(id INTEGER PRIMARY KEY, type TEXT NOT NULL DEFAULT 'celular', brand TEXT NOT NULL COLLATE NOCASE, model TEXT NOT NULL COLLATE NOCASE,
          aliases TEXT, brand_rank INTEGER DEFAULT 99, source TEXT DEFAULT 'base', hidden INTEGER DEFAULT 0, uses INTEGER DEFAULT 0,
          created_at TEXT DEFAULT (datetime('now','localtime')), UNIQUE(type, brand, model));
        CREATE INDEX IF NOT EXISTS ix_device_catalog_brand ON device_catalog(type, brand);
        CREATE TABLE IF NOT EXISTS imei_tac(tac TEXT PRIMARY KEY, type TEXT, brand TEXT, model TEXT, hits INTEGER DEFAULT 1, updated_at TEXT DEFAULT (datetime('now','localtime')));`);
      h.addColumn('orders', 'device_type', "TEXT DEFAULT 'celular'");
      // Los modelos que el taller ya usó (lista de precios, órdenes, equipos en venta) quedan en el catálogo como propios.
      // Los iPhone que venían de ejemplo en la lista de precios no se pasan (el catálogo es solo Android); los precios quedan.
      db.exec(`INSERT OR IGNORE INTO device_catalog(type,brand,model,source) SELECT 'celular', brand, model, 'usuario' FROM models WHERE brand IS NOT NULL AND brand<>'' AND model IS NOT NULL AND model<>'' AND brand NOT IN ('Apple','iPhone');
        INSERT OR IGNORE INTO device_catalog(type,brand,model,source) SELECT 'celular', TRIM(brand), TRIM(model), 'usuario' FROM orders WHERE TRIM(COALESCE(brand,''))<>'' AND TRIM(COALESCE(model,''))<>''
          GROUP BY LOWER(TRIM(brand)), LOWER(TRIM(model)) HAVING COUNT(*) >= 2;
        INSERT OR IGNORE INTO device_catalog(type,brand,model,source) SELECT COALESCE(type,'celular'), TRIM(brand), TRIM(model), 'usuario' FROM devices WHERE TRIM(COALESCE(brand,''))<>'' AND TRIM(COALESCE(model,''))<>'';`);
      // Checklist: el taller trabaja con Android (huella / reconocimiento facial en lugar de Face ID)
      const row = db.prepare("SELECT value FROM settings WHERE key='checklist_items'").get();
      if (row) {
        const list = JSON.parse(row.value || '[]');
        if (Array.isArray(list) && list.includes('Face ID / Huella')) db.prepare("UPDATE settings SET value=? WHERE key='checklist_items'").run(JSON.stringify(list.map((x) => (x === 'Face ID / Huella' ? 'Huella / desbloqueo facial' : x))));
      }
    },
  },
  {
    version: 7,
    name: 'Cierre de sesión por inactividad (3 h sin uso)',
    up(db, h) {
      h.addColumn('sessions', 'last_seen', 'TEXT');
    },
  },
  {
    version: 8,
    name: 'Arqueo de caja, notificaciones por usuario, códigos reutilizables tras baja e impresión térmica',
    up(db, h) {
      // Permite reutilizar un código de barras de fábrica si el producto/equipo anterior fue dado de baja/eliminado
      db.exec('DROP INDEX IF EXISTS ux_products_barcode');
      db.exec('CREATE UNIQUE INDEX IF NOT EXISTS ux_products_barcode ON products(barcode) WHERE barcode IS NOT NULL AND active = 1');
      db.exec('DROP INDEX IF EXISTS ux_devices_barcode');
      db.exec('CREATE UNIQUE INDEX IF NOT EXISTS ux_devices_barcode ON devices(barcode) WHERE barcode IS NOT NULL AND deleted_at IS NULL');
      // Estado de lectura individual de notificaciones por usuario
      db.exec(`CREATE TABLE IF NOT EXISTS notification_reads(
        notification_id INTEGER NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        read_at TEXT DEFAULT (datetime('now','localtime')),
        PRIMARY KEY(notification_id, user_id)
      )`);
      // Arqueos y cierres diarios de caja
      db.exec(`CREATE TABLE IF NOT EXISTS cash_closures(
        id INTEGER PRIMARY KEY,
        date TEXT NOT NULL,
        opening_balance REAL NOT NULL DEFAULT 0,
        cash_ingresos REAL NOT NULL DEFAULT 0,
        cash_egresos REAL NOT NULL DEFAULT 0,
        expected_cash REAL NOT NULL DEFAULT 0,
        counted_cash REAL NOT NULL DEFAULT 0,
        difference REAL NOT NULL DEFAULT 0,
        by_method TEXT,
        note TEXT,
        closed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT DEFAULT (datetime('now','localtime'))
      );
      CREATE INDEX IF NOT EXISTS ix_cash_closures_date ON cash_closures(date);`);
      h.setDefault('ticket_width', '80mm');
      h.setDefault('label_size', '50x25');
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

// Carga en la base los modelos nuevos del catálogo incluido en CharTech (sin tocar los que el taller editó u ocultó).
export function syncDeviceCatalog(db, { CATALOG_VERSION, catalogRows }) {
  const cur = db.prepare("SELECT value FROM settings WHERE key='device_catalog_version'").get();
  if (cur && Number(JSON.parse(cur.value)) >= CATALOG_VERSION) return 0;
  // Si el taller ya lo tenía cargado como propio, pasa a ser "de fábrica" (y suma los códigos de modelo); lo oculto sigue oculto
  const ins = db.prepare(`INSERT INTO device_catalog(type,brand,model,aliases,brand_rank,source) VALUES(?,?,?,?,?,?)
    ON CONFLICT(type,brand,model) DO UPDATE SET source='base', aliases=COALESCE(device_catalog.aliases, excluded.aliases)`);
  const count = () => db.prepare('SELECT COUNT(*) n FROM device_catalog').get().n;
  const before = count();
  const rank = db.prepare("UPDATE device_catalog SET brand_rank=? WHERE type=? AND brand=? AND brand_rank=99");
  let n = 0;
  db.exec('BEGIN');
  try {
    for (const r of catalogRows()) { ins.run(r.type, r.brand, r.model, r.aliases || null, r.brand_rank, 'base'); rank.run(r.brand_rank, r.type, r.brand); }
    n = count() - before;
    db.prepare("INSERT INTO settings(key,value) VALUES('device_catalog_version',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(CATALOG_VERSION));
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  if (n) console.log(`[catálogo] ${n} modelos de equipos agregados`);
  return n;
}
