import fs from 'node:fs';
import path from 'node:path';
import { db, BACKUP_DIR } from './db.js';

const KEEP = Number(process.env.BACKUP_KEEP || 30);
const pad = (n) => String(n).padStart(2, '0');
function stamp(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`; }

export function listBackups() {
  return fs.readdirSync(BACKUP_DIR).filter((f) => /^chartech-.*\.db$/.test(f))
    .map((f) => { const st = fs.statSync(path.join(BACKUP_DIR, f)); return { name: f, size: st.size, created_at: st.mtime.toISOString(), premigration: f.startsWith('chartech-premigracion-') }; })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}
export function backupNow() {
  const name = `chartech-${stamp()}.db`;
  const file = path.join(BACKUP_DIR, name);
  if (fs.existsSync(file)) fs.unlinkSync(file);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  const all = listBackups();
  // Solo se rotan las copias diarias/manuales; las "premigracion" se guardan hasta que las borres a mano
  for (const b of all.filter((x) => !x.premigration).slice(KEEP)) fs.unlinkSync(path.join(BACKUP_DIR, b.name));
  return name;
}
export function backupPath(name) {
  if (!/^chartech-[\w-]+\.db$/.test(name)) return null;
  const f = path.join(BACKUP_DIR, name);
  return fs.existsSync(f) ? f : null;
}
function dailyCheck() {
  try {
    const today = stamp().slice(0, 10);
    if (!listBackups().some((b) => b.name.startsWith(`chartech-${today}`))) { const n = backupNow(); console.log(`[respaldo] creado ${n}`); }
  } catch (e) { console.error('[respaldo] error', e.message); }
}
export function scheduleBackups() { setTimeout(dailyCheck, 15000); setInterval(dailyCheck, 60 * 60 * 1000); }
