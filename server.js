import express from 'express';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UPLOADS_DIR, DATA_DIR } from './src/db.js';
import { authMiddleware } from './src/auth.js';
import api from './src/api/index.js';
import publicPages from './src/public.js';
import publicDevices from './src/public-devices.js';
import { scheduleBackups } from './src/backup.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
// Solo se confía en X-Forwarded-For/Proto cuando la conexión viene de esta misma máquina
// (Tailscale Serve/Funnel, Caddy o cloudflared). Antes se confiaba en cualquiera y desde la LAN se podía
// falsear la IP para evitar el bloqueo de intentos de inicio de sesión.
app.set('trust proxy', 'loopback');
app.disable('x-powered-by');
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: false }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});
app.use(authMiddleware);
app.use('/uploads', express.static(UPLOADS_DIR, { maxAge: '7d' }));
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
