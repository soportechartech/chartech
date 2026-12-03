// Estado y aplicación de migraciones de la base de datos.
//   npm run migrate              → aplica las pendientes (crea una copia previa) y muestra el estado
//   npm run migrate -- --estado  → solo muestra el estado, sin cambiar nada
import { MIGRATIONS, currentVersion, targetVersion } from '../src/migrations.js';

if (process.argv.includes('--estado')) {
  const { DatabaseSync } = await import('node:sqlite');
  const path = await import('node:path');
  const fs = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const file = path.join(path.resolve(appDir, process.env.DATA_DIR || 'data'), 'chartech.db');
  if (!fs.existsSync(file)) { console.log(`No existe la base ${file} (se crea al iniciar CharTech).`); process.exit(0); }
  const db = new DatabaseSync(file, { readOnly: true });
  const v = currentVersion(db);
  console.log(`Base: ${file}\nVersión de esquema: ${v} · disponible: ${targetVersion()}`);
  const pend = MIGRATIONS.filter((m) => m.version > v);
  console.log(pend.length ? `Pendientes:\n${pend.map((m) => `  v${m.version} · ${m.name}`).join('\n')}` : 'No hay migraciones pendientes.');
  db.close();
  process.exit(0);
}
const { migration, DB_FILE } = await import('../src/db.js');
console.log(`Base: ${DB_FILE}`);
console.log(migration.applied.length ? `Migraciones aplicadas: v${migration.from} → v${migration.to}` : `Sin cambios (versión ${migration.to}).`);
if (migration.backup) console.log(`Copia previa: ${migration.backup}`);
process.exit(0);
