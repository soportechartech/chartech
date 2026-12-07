// Ejecuta UNA consulta SELECT en un proceso aparte. Si se pasa de tiempo, el proceso se mata
// y el sistema principal nunca se traba.
import { DatabaseSync } from 'node:sqlite';

process.on('message', ({ file, sql, max }) => {
  try {
    const db = new DatabaseSync(file, { readOnly: true });
    const rows = [];
    for (const r of db.prepare(sql).iterate()) { rows.push(r); if (rows.length >= max) break; }
    process.send({ rows });
  } catch (e) { process.send({ error: e.message }); }
  process.exit(0);
});
