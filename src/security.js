// Protecciones HTTP: control de origen (CSRF)
import { getSettings } from './util.js';

const hostOf = (u) => { try { return new URL(u).host.toLowerCase(); } catch { return null; } };

// Los navegadores envían "Origin" en cada POST/PUT/DELETE. Si viene de otro sitio, se rechaza.
export function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (!origin || (origin === 'null' && !req.headers.cookie)) return next(); // clientes que no son navegador
  const o = hostOf(origin);
  const allowed = [req.get('host'), hostOf(getSettings().public_url || '')]
    .filter(Boolean)
    .map((h) => h.toLowerCase());
  if (o && allowed.includes(o)) return next();
  res.status(403).json({ error: 'Origen no permitido' });
}
