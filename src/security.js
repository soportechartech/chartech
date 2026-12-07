// Protecciones HTTP: control de origen (CSRF) y acceso a fotos
import { q } from './db.js';
import { getSettings } from './util.js';

const hostOf = (u) => { try { return new URL(u).host.toLowerCase(); } catch { return null; } };

// Los navegadores envían "Origin" en cada POST/PUT/DELETE. Si viene de otro sitio, se rechaza.
export function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (!origin || origin === 'null' && !req.headers.cookie) return next(); // clientes que no son navegador
  const o = hostOf(origin);
  const allowed = [req.get('host'), req.get('x-forwarded-host'), hostOf(getSettings().public_url || '')].filter(Boolean).map((h) => h.toLowerCase());
  if (o && allowed.includes(o)) return next();
  res.status(403).json({ error: 'Origen no permitido' });
}

// Las fotos privadas solo las ve quien inició sesión. Las marcadas como públicas se ven desde el seguimiento del cliente.
export function uploadsGuard(req, res, next) {
  if (req.user) return next();
  const name = decodeURIComponent(req.path.replace(/^\//, ''));
  const ph = q.get('SELECT public FROM order_photos WHERE filename=?', name);
  if (ph?.public) return next();
  res.status(404).end();
}
