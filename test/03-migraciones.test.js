// Migraciones: una base creada con CharTech 1.1.0 se actualiza sin perder información.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, Client, APP_DIR } from './helpers.js';
import { runMigrations, targetVersion } from '../src/migrations.js';

const FIXTURE = path.join(APP_DIR, 'test', 'fixtures', 'chartech-1.1.0.db');
const TABLES = ['users', 'customers', 'orders', 'order_items', 'order_events', 'products', 'stock_movements', 'sales', 'sale_items', 'cash_movements', 'account_movements', 'statuses', 'services', 'models', 'prices', 'suppliers', 'purchases'];
const counts = (file) => { const d = new DatabaseSync(file, { readOnly: true }); const r = Object.fromEntries(TABLES.map((t) => [t, d.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n])); d.close(); return r; };

test('una base 1.1.0 se actualiza conservando todos los registros y la configuración', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-mig-'));
  fs.copyFileSync(FIXTURE, path.join(dir, 'chartech.db'));
  const before = counts(path.join(dir, 'chartech.db'));
  const srv = await startServer({ dataDir: dir });
  try {
    const admin = new Client(srv.base);
    await admin.ok('POST', '/api/auth/login', { username: 'admin', password: 'admin123' });
    const o = await admin.ok('GET', '/api/orders/1');
    assert.equal(o.code, 'CT-00001'); assert.equal(o.customer_name, 'Cliente Histórico'); assert.equal(o.balance, 35000);
    const s = await admin.ok('GET', '/api/settings');
    assert.ok(s.income_categories.includes('Mi categoría propia'), 'se perdió una categoría propia del usuario');
    assert.equal(s.smtp_host, 'smtp.gmail.com');
  } finally { await srv.stop(); }
  const after = counts(path.join(dir, 'chartech.db'));
  for (const t of TABLES) assert.ok(after[t] >= before[t], `${t}: había ${before[t]} y quedaron ${after[t]}`);
  const d = new DatabaseSync(path.join(dir, 'chartech.db'), { readOnly: true });
  assert.equal(d.prepare('PRAGMA user_version').get().user_version, targetVersion());
  assert.equal(d.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  assert.equal(d.prepare('PRAGMA foreign_key_check').all().length, 0);
  d.close();
  const backups = fs.readdirSync(path.join(dir, 'backups')).filter((f) => f.startsWith('chartech-premigracion-'));
  if (targetVersion() > 0) {
    assert.equal(backups.length, 1, 'debe existir exactamente una copia previa a la migración');
    assert.deepEqual(counts(path.join(dir, 'backups', backups[0])), before, 'la copia previa debe ser idéntica a la base original');
    // Segundo arranque: ya está migrada, no se crea otra copia
    const srv2 = await startServer({ dataDir: dir }); await srv2.stop();
    assert.equal(fs.readdirSync(path.join(dir, 'backups')).filter((f) => f.startsWith('chartech-premigracion-')).length, 1);
  }
});

test('si una migración falla, la base queda intacta (rollback) y se informa la copia', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-mig2-'));
  const db = new DatabaseSync(path.join(dir, 'x.db'));
  db.exec("CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT); CREATE TABLE t(a); INSERT INTO t VALUES(1)");
  const mod = { up(d) { d.exec('ALTER TABLE t ADD COLUMN b TEXT'); d.exec('INSERT INTO t(a) VALUES(2)'); throw new Error('falla simulada'); } };
  // Se prueba runMigrations con una lista propia, sin tocar las migraciones reales
  const run = () => runMigrationsWith(db, [{ version: 1, name: 'prueba', ...mod }], dir);
  assert.throws(run, /Falló la migración v1.*copia/);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM t').get().n, 1);
  assert.deepEqual(db.prepare('PRAGMA table_info(t)').all().map((c) => c.name), ['a']);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 0);
  assert.equal(fs.readdirSync(dir).filter((f) => f.startsWith('chartech-premigracion-')).length, 1);
});

// Ejecuta runMigrations reemplazando temporalmente la lista exportada
import * as M from '../src/migrations.js';
function runMigrationsWith(db, list, backupDir) {
  const saved = M.MIGRATIONS.splice(0, M.MIGRATIONS.length, ...list);
  try { return runMigrations(db, { backupDir, hadData: true, log: () => {} }); } finally { M.MIGRATIONS.splice(0, M.MIGRATIONS.length, ...saved); }
}
