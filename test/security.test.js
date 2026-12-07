import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.js';

let app;
before(async () => { app = await startApp(); });
after(() => app.stop());

test('instalación: desde la misma PC no pide código; con proxy/remoto sí', async () => {
  const c = app.client();
  const st = await c.get('/api/auth/status');
  assert.equal(st.json.setup, true);
  assert.equal(st.json.needs_code, false);
  // Simula acceso desde internet (llega con X-Forwarded-For)
  const remote = await c.get('/api/auth/status', { 'x-forwarded-for': '8.8.8.8' });
  assert.equal(remote.json.needs_code, true);
  const bad = await c.post('/api/auth/setup', { name: 'X', username: 'x', password: 'abcdefgh' }, { 'x-forwarded-for': '8.8.8.8' });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /Código de instalación/);
  const code = (await import('node:fs')).readFileSync(`${app.dir}/.setup-code`, 'utf8').trim();
  const ok = await c.post('/api/auth/setup', { name: 'Admin', username: 'admin', password: 'clave-segura-1', code }, { 'x-forwarded-for': '8.8.8.8' });
  assert.equal(ok.status, 200);
  // Una vez creado el admin, el setup se cierra
  const again = await app.client().post('/api/auth/setup', { name: 'Otro', username: 'otro', password: 'abcdefgh' });
  assert.equal(again.status, 400);
});

test('login: el bloqueo por usuario no se evade cambiando la IP falsa', async () => {
  const c = app.client();
  let last;
  for (let i = 0; i < 12; i++) last = await c.post('/api/auth/login', { username: 'admin', password: 'mala' }, { 'x-forwarded-for': `10.0.0.${i}` });
  assert.equal(last.status, 429);
  const good = await c.post('/api/auth/login', { username: 'admin', password: 'clave-segura-1' }, { 'x-forwarded-for': '10.9.9.9' });
  assert.equal(good.status, 429, 'ni con la clave correcta mientras dura el bloqueo');
});

test('CSRF: un POST con Origin ajeno se rechaza', async () => {
  const c = app.client();
  const r = await c.post('/api/auth/logout', {}, { origin: 'https://sitio-malicioso.example' });
  assert.equal(r.status, 403);
  const ok = await c.post('/api/auth/logout', {}, { origin: app.base });
  assert.equal(ok.status, 200);
});

test('sin sesión no se accede a la API', async () => {
  const r = await app.client().get('/api/orders');
  assert.equal(r.status, 401);
});
