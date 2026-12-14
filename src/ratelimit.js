// Límite de frecuencia en memoria (ventana deslizante). Sin timers ni servicios externos:
// la limpieza se hace al usarlo, así que no consume recursos cuando está inactivo.
const buckets = new Map();

function prune(key, windowMs, now) {
  const a = (buckets.get(key) || []).filter((t) => now - t < windowMs);
  if (a.length) buckets.set(key, a); else buckets.delete(key);
  return a;
}

// rules: [{ key, limit, windowMs }]. Devuelve true y registra el uso solo si TODAS las reglas lo permiten.
export function take(rules) {
  const now = Date.now();
  for (const r of rules) if (prune(r.key, r.windowMs, now).length >= r.limit) return false;
  for (const r of rules) { const a = buckets.get(r.key) || []; a.push(now); buckets.set(r.key, a); }
  if (buckets.size > 5000) for (const [k, a] of buckets) if (!a.length || now - a[a.length - 1] > 3600_000) buckets.delete(k);
  return true;
}
