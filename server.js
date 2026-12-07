import express from 'express';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UPLOADS_DIR, DATA_DIR } from './src/db.js';
import { authMiddleware, setupCode } from './src/auth.js';
import { csrfGuard, uploadsGuard } from './src/security.js';
import api from './src/api/index.js';
import publicPages from './src/public.js';
import { scheduleBackups } from './src/backup.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
// Solo se confía en el proxy (Tailscale, Caddy, Nginx) si está en el mismo equipo. Con TRUST_PROXY se puede ajustar (ej: false, 1, uniquelocal).
const tp = process.env.TRUST_PROXY;
app.set('trust proxy', tp === undefined || tp === '' ? 'loopback' : tp === 'true' ? true : tp === 'false' ? false : /^\d+$/.test(tp) ? Number(tp) : tp);
app.disable('x-powered-by');
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: false }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});
app.use(csrfGuard);
app.use(authMiddleware);
app.use('/uploads', uploadsGuard, express.static(UPLOADS_DIR, { maxAge: '7d' }));
app.use(publicPages);
app.use('/api', api);
app.use(express.static(path.join(__dirname, 'public'), { index: 'index.html' }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.use((err, req, res, next) => {
  const status = err.status || (err.type === 'entity.too.large' ? 413 : 500);
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? `Error interno: ${err.message}` : err.message });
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
const code = setupCode();
if (code) console.log(`  Primera configuración: desde otro equipo o desde internet se pide este código: ${code}\n  (desde esta misma PC no hace falta; también está en data/.setup-code)\n`);
