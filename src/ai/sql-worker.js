// Ejecuta UNA consulta SELECT en un proceso aparte sobre una copia en memoria sanitizada.
// Las tablas y columnas privadas (sesiones, configuración, hashes, contactos, IMEI, claves)
// NO existen en la base en memoria, por lo que ningún CTE o truco SQL puede acceder a ellas.
// Si la consulta excede el tiempo límite, el proceso padre mata este worker sin trabar el servidor.
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

const EXCLUDED_TABLES = new Set(['sessions', 'settings', 'ai_usage']);
const SECRET_COLS = new Set([
  'password_hash', 'token', 'public_token', 'unlock_code',
  'phone', 'email', 'dni', 'address', 'imei', 'imei2', 'serial',
]);

const qid = (name) => `"${String(name).replace(/"/g, '""')}"`;

function buildSanitizedMemoryDb(file) {
  const mem = new DatabaseSync(':memory:');
  const uri = `${pathToFileURL(file).href}?mode=ro`.replace(/'/g, "''");
  mem.exec(`ATTACH DATABASE '${uri}' AS src`);
  try {
    const tables = mem
      .prepare("SELECT name FROM src.sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all();
    for (const { name } of tables) {
      if (EXCLUDED_TABLES.has(name)) continue;
      const cols = mem
        .prepare(`PRAGMA src.table_info(${qid(name)})`)
        .all()
        .map((c) => c.name)
        .filter((c) => !SECRET_COLS.has(c));
      if (!cols.length) continue;
      const selectCols = cols.map(qid).join(', ');
      mem.exec(`CREATE TABLE main.${qid(name)} AS SELECT ${selectCols} FROM src.${qid(name)}`);
    }
  } finally {
    mem.exec('DETACH DATABASE src');
  }
  mem.exec('PRAGMA query_only = ON');
  return mem;
}

process.on('message', ({ file, sql, max }) => {
  try {
    const db = buildSanitizedMemoryDb(file);
    const rows = [];
    for (const r of db.prepare(sql).iterate()) {
      rows.push(r);
      if (rows.length >= max) break;
    }
    db.close();
    process.send({ rows });
  } catch (e) {
    process.send({ error: e.message });
  }
  process.exit(0);
});
