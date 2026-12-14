// Catálogo de equipos: búsqueda rápida de marca/modelo y reconocimiento de modelo por IMEI (TAC).
// El TAC (primeros 8 dígitos del IMEI) identifica el modelo. El sistema aprende de cada equipo que se carga
// con IMEI + marca + modelo, así la próxima vez que se escanea un IMEI de ese modelo se completa solo.
import { q, fold } from './db.js';

const hay = "(d.brand || ' ' || d.model || ' ' || COALESCE(d.aliases,''))";

export function searchDevices({ text = '', type, brand, limit = 20, includeHidden = false } = {}) {
  const where = []; const p = [];
  if (!includeHidden) where.push('d.hidden=0');
  if (type) { where.push('d.type=?'); p.push(type); }
  if (brand) { where.push('d.brand=?'); p.push(brand); }
  const tokens = fold(String(text || '').trim()).split(/\s+/).filter(Boolean).slice(0, 6);
  for (const t of tokens) {
    where.push(`(fold(${hay}) LIKE ? OR REPLACE(fold(${hay}),' ','') LIKE ?)`);
    p.push(`%${t}%`, `%${t.replace(/[\s-]/g, '')}%`);
  }
  const last = tokens[tokens.length - 1] || '';
  return q.all(`SELECT d.id, d.type, d.brand, d.model, d.aliases, d.source, d.hidden, d.uses FROM device_catalog d
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY CASE WHEN fold(d.model)=? OR fold(d.model) LIKE ? THEN 0 WHEN fold(d.model) LIKE ? OR fold(d.model) LIKE ? THEN 1 ELSE 2 END,
      d.uses DESC, d.brand_rank, LENGTH(d.model), d.model
    LIMIT ${Math.min(Number(limit) || 20, 2000)}`, ...p, last, `% ${last}`, `${last}%`, `% ${last}%`);
}

export function deviceBrands(type) {
  return q.all(`SELECT brand, MIN(brand_rank) rank, SUM(uses) uses, COUNT(*) n FROM device_catalog WHERE hidden=0 ${type ? 'AND type=?' : ''}
    GROUP BY brand ORDER BY uses DESC, rank, brand`, ...(type ? [type] : []));
}

// Suma un uso (los más usados aparecen primero) y agrega el modelo si no existía
export function useDevice({ type = 'celular', brand, model }) {
  brand = String(brand || '').trim(); model = String(model || '').trim();
  if (!brand || !model) return;
  const r = q.run('UPDATE device_catalog SET uses=uses+1, hidden=0 WHERE type=? AND brand=? AND model=?', type, brand, model);
  if (!r.changes) q.run("INSERT OR IGNORE INTO device_catalog(type,brand,model,source,uses) VALUES(?,?,?,'usuario',1)", type, brand, model);
}

const tacOf = (imei) => { const d = String(imei || '').replace(/\D/g, ''); return d.length >= 14 ? d.slice(0, 8) : null; };

export function learnImei({ imei, type = 'celular', brand, model }) {
  const tac = tacOf(imei);
  if (!tac || !String(brand || '').trim() || !String(model || '').trim()) return;
  try {
    q.run(`INSERT INTO imei_tac(tac,type,brand,model) VALUES(?,?,?,?)
      ON CONFLICT(tac) DO UPDATE SET hits=CASE WHEN brand=excluded.brand AND model=excluded.model THEN hits+1 ELSE 1 END,
        type=excluded.type, brand=excluded.brand, model=excluded.model, updated_at=datetime('now','localtime')`, tac, type, String(brand).trim(), String(model).trim());
  } catch { /* aprender nunca debe romper el guardado */ }
}

export function lookupImei(imei) {
  const tac = tacOf(imei);
  return tac ? q.get('SELECT tac, type, brand, model, hits FROM imei_tac WHERE tac=?', tac) || null : null;
}

// Al guardar un equipo (orden o equipo en venta): suma uso al modelo y aprende el TAC del IMEI
export function rememberDevice({ imei, type, brand, model }) {
  try { useDevice({ type: type || 'celular', brand, model }); learnImei({ imei, type, brand, model }); } catch { /* no bloquea */ }
}
