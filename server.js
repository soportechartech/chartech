import express from 'express';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UPLOADS_DIR, DATA_DIR, q, db } from './src/db.js';
import { authMiddleware, cleanIdleSessions } from './src/auth.js';
import { csrfGuard } from './src/security.js';
import api from './src/api/index.js';
import publicPages from './src/public.js';
import publicDevices from './src/public-devices.js';
import { scheduleBackups } from './src/backup.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
// Solo se confía en X-Forwarded-For/Proto cuando la conexión viene de esta misma máquina
// (Tailscale Serve/Funnel, Caddy o cloudflared). Se puede ajustar con TRUST_PROXY (false, true, número o regla Express).
const tp = process.env.TRUST_PROXY;
app.set('trust proxy', tp === undefined || tp === '' ? 'loopback' : tp === 'true' ? true : tp === 'false' ? false : /^\d+$/.test(tp) ? Number(tp) : tp);
app.disable('x-powered-by');
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: false }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  // CSP: solo se cargan scripts, estilos, imágenes y conexiones del propio CharTech (nada de terceros).
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'");
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
  next();
});
app.use(csrfGuard);
// Sesiones vencidas o sin uso: se borran al iniciar y cada hora
try { cleanIdleSessions(); } catch (e) { console.error('[sesiones]', e.message); }
setInterval(() => { try { cleanIdleSessions(); } catch { /* reintenta en la próxima */ } }, 3600000).unref();
app.use(authMiddleware);
// Fotos: con sesión iniciada se ven todas; sin sesión solo las fotos públicas de órdenes y las de equipos publicados.
const uploads = express.static(UPLOADS_DIR, { maxAge: '7d', index: false });
app.use('/uploads', (req, res, next) => {
  if (req.user) return uploads(req, res, next);
  let name;
  try { name = decodeURIComponent(req.path.replace(/^\/+/, '')); } catch { return res.status(400).end(); }
  const ok = name && !name.includes('/') && (
    q.get('SELECT 1 FROM order_photos WHERE filename=? AND public=1', name)
    || q.get("SELECT 1 FROM device_photos dp JOIN devices d ON d.id=dp.device_id WHERE dp.filename=? AND d.deleted_at IS NULL AND d.published=1 AND d.status NOT IN ('preparacion','baja')", name)
  );
  if (!ok) return res.status(404).end();
  res.setHeader('Cache-Control', 'private, max-age=3600');
  return uploads(req, res, next);
});
app.use(publicDevices);
app.use(publicPages);
app.use('/api', api);
app.use(express.static(path.join(__dirname, 'public'), { index: 'index.html' }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.use((err, req, res, next) => {
  const status = err.status || (err.type === 'entity.too.large' ? 413 : 500);
  // Los mensajes de errores inesperados (base de datos, librerías) no se muestran al navegador:
  // se registran en el journal con un número de referencia para poder buscarlos.
  if (status >= 500 && !err.expose) {
    const ref = Math.random().toString(36).slice(2, 8).toUpperCase();
    console.error(`[error ${ref}] ${req.method} ${req.originalUrl.split('?')[0]}`, err);
    return res.status(status).json({ error: `Error interno del servidor (referencia ${ref}). Si se repite, revisá el registro: journalctl -u chartech` });
  }
  res.status(status).json({ error: err.message });
});

const PORT = Number(process.env.PORT) || 3000;
const server = app.listen(PORT, '0.0.0.0', () => {
  const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
  console.log('\n  CharTech está funcionando ✅');
  console.log(`  En esta PC:        http://localhost:${PORT}`);
  for (const ip of ips) console.log(`  En la red local:   http://${ip}:${PORT}`);
  console.log(`  Datos guardados en: ${DATA_DIR}\n`);
});
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`\n  ⚠️  El puerto ${PORT} ya está en uso: CharTech probablemente ya está abierto.\n  Abrí http://localhost:${PORT} en el navegador.\n`);
  else console.error(e);
  process.exit(1);
});
scheduleBackups();

let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  server.close(() => {
    try { db.close(); } catch { /* ya cerrada */ }
    process.exit(0);
  });
  setTimeout(() => { try { db.close(); } catch { /* ya cerrada */ } process.exit(0); }, 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
