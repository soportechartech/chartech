// Utilidades de prueba: un Gemini simulado y un arranque del servidor con base temporal.
import http from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const freePort = () => new Promise((res) => { const s = http.createServer().listen(0, () => { const p = s.address().port; s.close(() => res(p)); }); });

// Gemini simulado. handler({ body, n, stream }) devuelve { status?, json?, delay?, headers?, chunks? }
export async function startMockGemini(handler) {
  const log = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', async () => {
      const body = raw ? JSON.parse(raw) : {};
      const stream = req.url.includes('streamGenerateContent');
      const n = log.length; const entry = { url: req.url, body, stream, closed: false }; log.push(entry);
      res.on('close', () => { if (!res.writableEnded) entry.closed = true; });
      const out = (await handler({ body, n, stream, url: req.url })) || {};
      if (out.delay) await new Promise((r) => setTimeout(r, out.delay));
      if (entry.closed) return;
      const status = out.status || 200;
      if (status !== 200 || !stream) {
        res.writeHead(status, { 'Content-Type': 'application/json', ...(out.headers || {}) });
        return res.end(JSON.stringify(out.json || {}));
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      for (const j of out.chunks || [out.json]) { res.write(`data: ${JSON.stringify(j)}\n\n`); await new Promise((r) => setTimeout(r, 5)); }
      res.end();
    });
  });
  await new Promise((r) => server.listen(0, r));
  return { url: `http://127.0.0.1:${server.address().port}`, log, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}

export const textResp = (text, extra = {}) => ({ candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP', ...extra }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } });
export const callResp = (name, args = {}) => ({ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name, args }, thoughtSignature: 'sig-1' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } });

export async function startApp(env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-test-'));
  const port = await freePort();
  const child = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: dir, PORT: String(port), BACKUP_DIR: path.join(dir, 'bk'), ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) { try { await fetch(`${base}/api/auth/status`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  const app = {
    base, dir, port, output: () => out,
    async stop() { child.kill('SIGKILL'); await new Promise((r) => setTimeout(r, 50)); fs.rmSync(dir, { recursive: true, force: true }); },
    // Cliente HTTP con cookie de sesión
    client() {
      let cookie = '';
      const call = async (method, url, body, headers = {}) => {
        const res = await fetch(base + url, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
        const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
        const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch { /* no json */ }
        return { status: res.status, json, text, headers: res.headers };
      };
      return { get: (u, h) => call('GET', u, undefined, h), post: (u, b = {}, h) => call('POST', u, b, h), put: (u, b = {}, h) => call('PUT', u, b, h), del: (u, h) => call('DELETE', u, undefined, h), call };
    },
  };
  return app;
}

// Arranca la app con un administrador ya creado (setup desde "la misma PC")
export async function startAppWithAdmin(env = {}) {
  const app = await startApp(env);
  const c = app.client();
  const r = await c.post('/api/auth/setup', { name: 'Admin', username: 'admin', password: 'clave-segura-1' });
  if (r.status !== 200) throw new Error('setup falló: ' + r.text);
  return { app, admin: c };
}
