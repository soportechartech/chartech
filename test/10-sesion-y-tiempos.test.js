// 1.2.1: cierre de sesión por inactividad y tope de tiempo del chat de IA (antes podía quedar "pensando" varios minutos).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, setupUsers, Client } from './helpers.js';
import { startFakeAi } from './ai-fake.js';

describe('sesión por inactividad y tiempos de la IA', () => {
  let srv; let admin; let db; let fake;
  before(async () => {
    fake = await startFakeAi();
    srv = await startServer({ env: { ...fake.env, AI_CHAT_TIMEOUT_MS: '6000', SESSION_IDLE_MINUTES: '180' } });
    ({ admin } = await setupUsers(srv.base));
    db = new DatabaseSync(path.join(srv.dataDir, 'chartech.db'));
  });
  after(async () => { db.close(); await srv.stop(); await fake.stop(); });

  const tokenOf = (c) => c.cookie.split('=')[1];
  const lastSeen = () => db.prepare('SELECT last_seen FROM sessions ORDER BY rowid DESC LIMIT 1').get().last_seen;
  const ageSession = (minutes) => db.prepare(`UPDATE sessions SET last_seen=datetime('now','localtime',?) WHERE rowid=(SELECT MAX(rowid) FROM sessions)`).run(`-${minutes} minutes`);

  test('la sesión se cierra tras 3 h sin uso y las consultas automáticas no la mantienen viva', async () => {
    const c = new Client(srv.base);
    await c.ok('POST', '/api/auth/login', { username: 'tecnico', password: 'tecnico123' });
    assert.ok(tokenOf(c));
    const me = await c.ok('GET', '/api/auth/me');
    assert.equal(me.session_idle_minutes, 180);
    assert.ok(lastSeen(), 'la sesión nueva guarda la última actividad');

    // 2 h 50 min sin uso: sigue abierta; una consulta automática no renueva la actividad
    ageSession(170);
    const before = lastSeen();
    assert.equal((await c.get('/api/notifications', { 'X-CT-Background': '1' })).status, 200);
    assert.equal(lastSeen(), before, 'la consulta automática no cuenta como uso');
    // un uso real sí la renueva
    assert.equal((await c.get('/api/orders')).status, 200);
    assert.notEqual(lastSeen(), before);

    // 3 h 1 min sin uso: se cierra y hay que volver a ingresar
    ageSession(181);
    const r = await c.get('/api/orders');
    assert.equal(r.status, 401); assert.match(r.data.error, /inactividad \(3 h/);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM sessions s JOIN users u ON u.id=s.user_id WHERE u.username=?').get('tecnico').n, 1, 'solo queda la sesión del otro cliente de pruebas');
    // aunque vuelva a usarla, sigue cerrada
    assert.equal((await c.get('/api/auth/me')).status, 401);
    // volver a ingresar funciona
    await c.ok('POST', '/api/auth/login', { username: 'tecnico', password: 'tecnico123' });
    assert.equal((await c.get('/api/orders')).status, 200);
  });

  test('IA: si el modelo no responde, el chat termina con un aviso en vez de quedar pensando', async () => {
    await admin.ok('PUT', '/api/settings', { ai_api_key: 'sk-or-GOOD', ai_model: 'google/gemini-3.8-flash' });
    const t0 = Date.now();
    const r = await admin.post('/api/ai/chat', { messages: [{ role: 'user', text: 'Hola todo-lento' }] });
    const secs = (Date.now() - t0) / 1000;
    assert.equal(r.status, 424, JSON.stringify(r.data)); assert.match(r.data.error, /tardó demasiado/);
    assert.ok(secs < 9, `respondió en ${secs}s (tope 6 s)`);
  });

  test('IA: si un paso se cuelga después de consultar datos, responde con lo que ya consultó', async () => {
    const t0 = Date.now();
    const r = await admin.post('/api/ai/chat', { messages: [{ role: 'user', text: 'Resumen del taller paso-lento' }] });
    const secs = (Date.now() - t0) / 1000;
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.match(r.data.reply, /Respuesta final a tiempo/); assert.deepEqual(r.data.tools, ['resumen_taller']);
    assert.ok(secs < 9, `respondió en ${secs}s`);
  });
});
