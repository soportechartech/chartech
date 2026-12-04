// IA con cualquier proveedor: detección por clave, listado de modelos, chat con herramientas, reintentos,
// modelo de respaldo, errores con detalle real y clave cifrada en la base.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, setupUsers } from './helpers.js';
import { startFakeAi } from './ai-fake.js';
import { detectProvider } from '../src/ai/providers.js';

test('detecta la empresa por el formato de la clave', () => {
  assert.equal(detectProvider('AIzaSy123'), 'gemini');
  assert.equal(detectProvider('sk-ant-api03-xyz'), 'anthropic');
  assert.equal(detectProvider('sk-or-v1-xyz'), 'openrouter');
  assert.equal(detectProvider('sk-proj-xyz'), 'openai');
  assert.equal(detectProvider('cualquier-cosa'), null);
});

describe('asistente de IA multi-proveedor', () => {
  let fake; let srv; let u; let db;
  const setting = (k) => { const r = db.prepare('SELECT value FROM settings WHERE key=?').get(k); return r ? JSON.parse(r.value) : undefined; };
  const chat = (text) => u.admin.req('POST', '/api/ai/chat', { messages: [{ role: 'user', text }] });
  before(async () => {
    fake = await startFakeAi();
    srv = await startServer({ env: fake.env }); u = await setupUsers(srv.base);
    db = new DatabaseSync(path.join(srv.dataDir, 'chartech.db'), { readOnly: true });
  });
  after(async () => { db.close(); await srv.stop(); await fake.stop(); });

  test('Gemini: la clave se guarda cifrada, se detecta el proveedor y se listan solo modelos de chat', async () => {
    const bad = await u.admin.post('/api/ai/models', { key: 'AIzaMALA' });
    assert.equal(bad.status, 400); assert.match(bad.data.error, /no es válida/); assert.match(bad.data.error, /API key not valid/);
    const r = await u.admin.ok('POST', '/api/ai/models', { key: 'AIzaGOOD' });
    assert.equal(r.provider, 'gemini');
    assert.deepEqual(r.models.map((m) => m.id).sort(), ['gemini-3.8-flash', 'gemini-4-hydrogen']);
    assert.equal(r.models[0].id, 'gemini-3.8-flash', 'el Flash va primero como recomendado');
    await u.admin.ok('PUT', '/api/settings', { ai_api_key: 'AIzaGOOD', ai_model: 'gemini-3.8-flash' });
    assert.match(setting('ai_api_key'), /^enc:v1:/); assert.ok(!JSON.stringify(setting('ai_api_key')).includes('AIzaGOOD'));
    assert.equal(setting('ai_provider'), 'gemini');
    assert.equal((await u.admin.ok('GET', '/api/settings')).ai_api_key, '••••••••');
    const me = await u.admin.ok('GET', '/api/auth/me');
    assert.equal(me.ai.ready, true); assert.equal(me.ai.provider_label, 'Gemini');
  });

  test('Gemini: chat con herramientas; las herramientas sin parámetros no se mandan con objeto vacío', async () => {
    const r = await chat('Dame el resumen del taller');
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.match(r.data.reply, /Listo \(gemini-3.8-flash\)/); assert.deepEqual(r.data.tools, ['resumen_taller']);
    assert.equal(fake.log.emptyParams, 0);
    // la firma de pensamiento de Gemini se reenvía tal cual en el segundo paso
    const second = fake.log.requests.filter((x) => x.path.includes(':generateContent')).at(-1);
    assert.ok(JSON.stringify(second.body.contents).includes('firma-123'));
  });

  test('error temporal 503: se reintenta y responde', async () => {
    await u.admin.ok('PUT', '/api/settings', { ai_model: 'gemini-flaky' });
    const r = await u.admin.ok('POST', '/api/ai/test');
    assert.match(r.text, /gemini-flaky/); assert.equal(fake.counters['gemini-flaky'], 3);
  });

  test('modelo caído: sin respaldo muestra el detalle real; con respaldo responde el respaldo', async () => {
    await u.admin.ok('PUT', '/api/settings', { ai_model: 'gemini-down', ai_fallback_model: '' });
    const e = await u.admin.post('/api/ai/test');
    assert.equal(e.status, 424); assert.match(e.data.error, /saturado/); assert.match(e.data.error, /503 · The model is overloaded/);
    const usage = await u.admin.ok('GET', '/api/ai/usage');
    assert.ok(usage.errors.some((x) => /503/.test(x.error) && x.model === 'gemini-down'));
    await u.admin.ok('PUT', '/api/settings', { ai_fallback_model: 'gemini-3.8-flash' });
    const ok = await u.admin.ok('POST', '/api/ai/test');
    assert.equal(ok.fallback_used, true); assert.equal(ok.model, 'gemini-3.8-flash');
  });

  test('ChatGPT (OpenAI): lista modelos de chat y usa herramientas', async () => {
    const r = await u.admin.ok('POST', '/api/ai/models', { key: 'sk-GOOD' });
    assert.equal(r.provider, 'openai'); assert.deepEqual(r.models.map((m) => m.id), ['gpt-9-mini', 'gpt-9']);
    await u.admin.ok('PUT', '/api/settings', { ai_api_key: 'sk-GOOD', ai_model: 'gpt-9-mini', ai_fallback_model: '' });
    assert.equal(setting('ai_provider'), 'openai');
    const c = await chat('resumen por favor');
    assert.equal(c.status, 200, JSON.stringify(c.data)); assert.match(c.data.reply, /Listo \(gpt-9-mini\)/);
    const req2 = fake.log.requests.filter((x) => x.path === '/openai/chat/completions').at(-1);
    assert.ok(req2.body.messages.some((m) => m.role === 'tool' && m.tool_call_id === 'call_abc'));
  });

  test('Claude (Anthropic): lista modelos y usa herramientas', async () => {
    const bad = await u.admin.post('/api/ai/models', { key: 'sk-ant-MALA' });
    assert.equal(bad.status, 400);
    const r = await u.admin.ok('POST', '/api/ai/models', { key: 'sk-ant-GOOD' });
    assert.equal(r.provider, 'anthropic'); assert.equal(r.models[0].id, 'claude-sonnet-9');
    await u.admin.ok('PUT', '/api/settings', { ai_api_key: 'sk-ant-GOOD', ai_model: 'claude-sonnet-9' });
    const c = await chat('resumen');
    assert.equal(c.status, 200, JSON.stringify(c.data)); assert.match(c.data.reply, /Listo \(claude-sonnet-9\)/);
  });

  test('OpenRouter: marca gratis, visión y herramientas; descarta modelos que no dan texto', async () => {
    const r = await u.admin.ok('POST', '/api/ai/models', { key: 'sk-or-GOOD' });
    assert.equal(r.provider, 'openrouter');
    const ids = r.models.map((m) => m.id);
    assert.ok(!ids.includes('some/image-gen'));
    const free = r.models.find((m) => m.id === 'some/free-model:free');
    assert.equal(free.free, true); assert.equal(free.tools, false); assert.match(free.label, /GRATIS/);
    const g = r.models.find((m) => m.id === 'google/gemini-3.8-flash');
    assert.equal(g.vision, true); assert.equal(g.tools, true);
    await u.admin.ok('PUT', '/api/settings', { ai_api_key: 'sk-or-GOOD', ai_model: 'google/gemini-3.8-flash' });
    const c = await chat('resumen');
    assert.equal(c.status, 200, JSON.stringify(c.data)); assert.match(c.data.reply, /Listo \(google\/gemini-3.8-flash\)/);
    // modelo sin herramientas: responde igual, sin mandar herramientas
    await u.admin.ok('PUT', '/api/settings', { ai_model: 'some/free-model:free', ai_model_caps: { model: 'some/free-model:free', vision: false, tools: false } });
    const c2 = await chat('resumen');
    assert.equal(c2.status, 200); assert.deepEqual(c2.data.tools, []);
    const img = await u.admin.req('POST', '/api/ai/chat', { messages: [{ role: 'user', text: 'mirá' }], image: 'data:image/png;base64,iVBORw0KGgo=' });
    assert.equal(img.status, 400); assert.match(img.data.error, /no puede ver fotos/);
  });

  test('solo el administrador puede listar modelos', async () => {
    assert.equal((await u.tecnico.post('/api/ai/models', { key: 'AIzaGOOD' })).status, 403);
  });
});
