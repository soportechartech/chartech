// Utilidades de prueba: levanta CharTech en un proceso aparte con una base de datos temporal
// (nunca toca data/) y ofrece un cliente HTTP con cookies por usuario.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

export const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const freePort = () => new Promise((res, rej) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); s.on('error', rej); });

export async function startServer({ env = {}, dataDir } = {}) {
  const port = await freePort();
  const dir = dataDir || fs.mkdtempSync(path.join(os.tmpdir(), 'chartech-test-'));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: APP_DIR,
    env: { ...process.env, PORT: String(port), DATA_DIR: dir, BACKUP_DIR: path.join(dir, 'backups'), GEMINI_API_KEY: '', CHARTECH_NO_SCHEDULE: '1', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(`El servidor terminó: ${log}`);
    try { const r = await fetch(`${base}/api/auth/status`); if (r.ok) break; } catch { /* todavía arrancando */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  return {
    base, dataDir: dir, port, child,
    log: () => log,
    stop: () => new Promise((res) => { if (child.exitCode !== null) return res(); child.once('exit', res); child.kill('SIGTERM'); }),
  };
}

export class Client {
  constructor(base) { this.base = base; this.cookie = ''; }
  async req(method, url, body, headers = {}) {
    const r = await fetch(this.base + url, {
      method, redirect: 'manual',
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(this.cookie ? { Cookie: this.cookie } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const sc = r.headers.get('set-cookie');
    if (sc) { const m = /ct_session=([^;]*)/.exec(sc); if (m) this.cookie = m[1] ? `ct_session=${m[1]}` : ''; }
    const ct = r.headers.get('content-type') || '';
    const data = ct.includes('json') ? await r.json() : await r.text();
    return { status: r.status, data, headers: r.headers };
  }
  get(u, h) { return this.req('GET', u, undefined, h); }
  post(u, b = {}, h) { return this.req('POST', u, b, h); }
  put(u, b = {}, h) { return this.req('PUT', u, b, h); }
  del(u, h) { return this.req('DELETE', u, undefined, h); }
  // Igual que req pero falla si el estado no es 2xx
  async ok(method, url, body) {
    const r = await this.req(method, url, body);
    if (r.status < 200 || r.status >= 300) throw new Error(`${method} ${url} → ${r.status}: ${JSON.stringify(r.data)}`);
    return r.data;
  }
}

// Crea el admin inicial y usuarios técnico y mostrador. Devuelve un cliente logueado por rol.
export async function setupUsers(base) {
  const admin = new Client(base);
  await admin.ok('POST', '/api/auth/setup', { name: 'Admin', username: 'admin', password: 'admin123' });
  await admin.ok('POST', '/api/users', { name: 'Tito Técnico', username: 'tecnico', password: 'tecnico123', role: 'tecnico' });
  await admin.ok('POST', '/api/users', { name: 'Mora Mostrador', username: 'mostrador', password: 'mostrador123', role: 'mostrador' });
  const tecnico = new Client(base); await tecnico.ok('POST', '/api/auth/login', { username: 'tecnico', password: 'tecnico123' });
  const mostrador = new Client(base); await mostrador.ok('POST', '/api/auth/login', { username: 'mostrador', password: 'mostrador123' });
  return { admin, tecnico, mostrador };
}

// Busca recursivamente claves en una respuesta (para verificar que no se filtran costos)
export function findKeys(obj, keys, pathStr = '$', out = []) {
  if (Array.isArray(obj)) obj.forEach((v, i) => findKeys(v, keys, `${pathStr}[${i}]`, out));
  else if (obj && typeof obj === 'object') for (const [k, v] of Object.entries(obj)) { if (keys.includes(k)) out.push(`${pathStr}.${k}`); findKeys(v, keys, `${pathStr}.${k}`, out); }
  return out;
}
