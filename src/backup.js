import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { db, DB_FILE, BACKUP_DIR, UPLOADS_DIR, closeDb, reopenDb } from './db.js';
import { createZip, extractZip } from './zip.js';

const KEEP = Number(process.env.BACKUP_KEEP || 30);
const pad = (n) => String(n).padStart(2, '0');
function stamp(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}
function uniqueName(prefix, ext) {
  const base = `${prefix}-${stamp()}`;
  let name = `${base}.${ext}`;
  let i = 2;
  while (fs.existsSync(path.join(BACKUP_DIR, name))) { name = `${base}-${i++}.${ext}`; }
  return name;
}

const isProtected = (f) => f.startsWith('chartech-premigracion-') || f.startsWith('chartech-prerestauracion-');
const SAFE_UPLOAD_RE = /^[A-Za-z0-9._-]+\.(jpg|jpeg|png|webp)$/i;
const SQLITE_MAGIC = Buffer.from('SQLite format 3\0', 'ascii');
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

export function listBackups() {
  return fs.readdirSync(BACKUP_DIR).filter((f) => /^chartech-[\w.-]+\.(db|zip)$/.test(f))
    .map((f) => {
      const st = fs.statSync(path.join(BACKUP_DIR, f));
      return {
        name: f, size: st.size, created_at: st.mtime.toISOString(),
        premigration: f.startsWith('chartech-premigracion-'),
        prerestore: f.startsWith('chartech-prerestauracion-'),
        protected: isProtected(f),
        full: f.endsWith('.zip'),
      };
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

function rotateBackups() {
  const all = listBackups();
  // Solo se rotan las copias diarias/manuales; las premigración y prerestauración quedan intactas
  for (const b of all.filter((x) => !x.protected).slice(KEEP)) {
    try { fs.unlinkSync(path.join(BACKUP_DIR, b.name)); } catch { /* ignorar */ }
  }
}

export function backupNow({ full = false, prefix } = {}) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  if (!full) {
    const name = uniqueName(prefix || 'chartech', 'db');
    const file = path.join(BACKUP_DIR, name);
    db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    rotateBackups();
    return name;
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chartech-zip-'));
  try {
    const snap = path.join(tmpDir, 'chartech.db');
    db.exec(`VACUUM INTO '${snap.replace(/'/g, "''")}'`);
    const entries = [{ name: 'chartech.db', data: fs.readFileSync(snap), compress: true }];
    if (fs.existsSync(UPLOADS_DIR)) {
      for (const f of fs.readdirSync(UPLOADS_DIR)) {
        if (!SAFE_UPLOAD_RE.test(f)) continue;
        const fullPath = path.join(UPLOADS_DIR, f);
        try {
          if (fs.statSync(fullPath).isFile()) entries.push({ name: `uploads/${f}`, data: fs.readFileSync(fullPath), compress: false });
        } catch { /* ignorar archivos inaccesibles */ }
      }
    }
    const name = uniqueName(prefix || 'chartech-completo', 'zip');
    fs.writeFileSync(path.join(BACKUP_DIR, name), createZip(entries));
    rotateBackups();
    return name;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export function backupPath(name) {
  if (!name || path.basename(name) !== name || !/^chartech-[\w.-]+\.(db|zip)$/.test(name)) return null;
  const f = path.join(BACKUP_DIR, name);
  return fs.existsSync(f) ? f : null;
}

export function validateSqliteFile(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const head = Buffer.alloc(16);
    const n = fs.readSync(fd, head, 0, 16, 0);
    if (n < 16 || !head.equals(SQLITE_MAGIC)) throw new Error('El archivo no es una base de datos SQLite válida');
  } finally { fs.closeSync(fd); }

  const probe = new DatabaseSync(filePath, { readOnly: true });
  try {
    const ic = probe.prepare('PRAGMA integrity_check').get();
    if (!ic || ic.integrity_check !== 'ok') throw new Error('La base de datos de respaldo está dañada (falló integrity_check)');
    const tables = new Set(probe.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));
    for (const req of ['users', 'orders', 'settings', 'statuses']) {
      if (!tables.has(req)) throw new Error(`El archivo no parece una copia de CharTech (falta la tabla "${req}")`);
    }
    return {
      users: probe.prepare('SELECT COUNT(*) n FROM users').get().n,
      orders: probe.prepare('SELECT COUNT(*) n FROM orders').get().n,
      customers: tables.has('customers') ? probe.prepare('SELECT COUNT(*) n FROM customers').get().n : 0,
      schema_version: probe.prepare('PRAGMA user_version').get().user_version,
    };
  } finally { probe.close(); }
}

/**
 * Restaura una copia de seguridad (.db o .zip completo con fotos).
 * Crea antes una copia de seguridad protegida (prerestauracion), valida integridad y reabre la base en vivo.
 */
export function restoreBackup({ filename, buffer } = {}) {
  let srcBuf = buffer;
  if (!srcBuf) {
    const p = backupPath(filename);
    if (!p) throw new Error('Copia de seguridad no encontrada');
    srcBuf = fs.readFileSync(p);
  }
  if (!Buffer.isBuffer(srcBuf) || srcBuf.length < 32) throw new Error('Archivo de respaldo vacío o inválido');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chartech-restore-'));
  let safetyName = null;
  let safetyPath = null;
  try {
    let stagedDb = null;
    const stagedPhotos = [];

    if (srcBuf.subarray(0, 4).equals(ZIP_MAGIC)) {
      const entries = extractZip(srcBuf);
      for (const e of entries) {
        if (e.name === 'chartech.db') {
          stagedDb = path.join(tmpDir, 'chartech.db');
          fs.writeFileSync(stagedDb, e.data);
        } else if (e.name.startsWith('uploads/')) {
          const base = e.name.slice('uploads/'.length);
          if (!base.includes('/') && SAFE_UPLOAD_RE.test(base)) {
            stagedPhotos.push({ name: base, data: e.data });
          }
        }
      }
      if (!stagedDb) throw new Error('El archivo ZIP no contiene chartech.db');
    } else if (srcBuf.subarray(0, 16).equals(SQLITE_MAGIC)) {
      stagedDb = path.join(tmpDir, 'chartech.db');
      fs.writeFileSync(stagedDb, srcBuf);
    } else {
      throw new Error('Formato no reconocido: subí una copia .db o un respaldo completo .zip de CharTech');
    }

    const stats = validateSqliteFile(stagedDb);

    // Copia de resguardo obligatoria de la base actual antes de tocar nada
    safetyName = uniqueName('chartech-prerestauracion', 'db');
    safetyPath = path.join(BACKUP_DIR, safetyName);
    db.exec(`VACUUM INTO '${safetyPath.replace(/'/g, "''")}'`);

    closeDb();
    try {
      for (const suf of ['-wal', '-shm']) {
        try { fs.rmSync(DB_FILE + suf, { force: true }); } catch { /* ignorar */ }
      }
      fs.copyFileSync(stagedDb, DB_FILE);
      if (stagedPhotos.length) {
        fs.mkdirSync(UPLOADS_DIR, { recursive: true });
        for (const ph of stagedPhotos) fs.writeFileSync(path.join(UPLOADS_DIR, ph.name), ph.data);
      }
      reopenDb();
    } catch (e) {
      // Rollback automático si algo falló al reemplazar o migrar
      try {
        closeDb();
        for (const suf of ['-wal', '-shm']) fs.rmSync(DB_FILE + suf, { force: true });
        if (safetyPath && fs.existsSync(safetyPath)) fs.copyFileSync(safetyPath, DB_FILE);
        reopenDb();
      } catch { /* sin rollback posible */ }
      throw new Error(`No se pudo completar la restauración (se volvió al estado anterior): ${e.message}`);
    }

    return { ok: true, safety_backup: safetyName, stats, photos_restored: stagedPhotos.length };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function dailyCheck() {
  try {
    const today = stamp().slice(0, 10);
    if (!listBackups().some((b) => b.name.startsWith(`chartech-${today}`))) { const n = backupNow(); console.log(`[respaldo] creado ${n}`); }
  } catch (e) { console.error('[respaldo] error', e.message); }
}
export function scheduleBackups() {
  if (process.env.CHARTECH_NO_SCHEDULE === '1') return;
  setTimeout(dailyCheck, 15000).unref();
  setInterval(dailyCheck, 60 * 60 * 1000).unref();
}
