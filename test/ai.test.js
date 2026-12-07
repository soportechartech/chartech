import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startMockGemini, startApp, textResp, callResp } from './helpers.js';
import { scrub, deepScrub } from '../src/ai/privacy.js';

let mock; let app; let admin; let handler;
before(async () => {
  mock = await startMockGemini((ctx) => handler(ctx));
  app = await startApp({ GEMINI_API_KEY: 'clave-de-prueba', GEMINI_BASE_URL: mock.url, GEMINI_BACKOFF_MS: '10,10', AI_SQL_TIMEOUT_MS: '600', GEMINI_TOTAL_MS: '3000' });
  admin = app.client();
  await admin.post('/api/auth/setup', { name: 'Admin', username: 'admin', password: 'clave-segura-1' });
});
after(async () => { await app.stop(); await mock.close(); });
beforeEach(() => { mock.log.length = 0; handler = () => ({ json: textResp('ok') }); });

// Lee el flujo de eventos del chat
async function chat(messages, extra = {}, client = admin) {
  const r = await client.post('/api/ai/chat', { messages, ...extra }, { accept: 'text/event-stream' });
  const events = r.text.split('\n\n').filter((l) => l.startsWith('data:')).map((l) => JSON.parse(l.slice(5)));
  return { status: r.status, events, done: events.find((e) => e.type === 'done'), error: events.find((e) => e.type === 'error'), text: r.text, raw: r };
}
const u = (text) => ({ role: 'user', text });

test('pregunta simple: el texto llega por streaming, con razonamiento reducido', async () => {
  handler = ({ stream }) => ({ chunks: [textResp('Hola, '), textResp('¿en qué te ayudo?')], json: textResp('x') });
  const r = await chat([u('hola')]);
  assert.equal(r.status, 200);
  assert.deepEqual(r.events.filter((e) => e.type === 'delta').map((e) => e.text), ['Hola, ', '¿en qué te ayudo?']);
  assert.equal(r.done.reply, 'Hola, ¿en qué te ayudo?');
  assert.equal(mock.log.length, 1, 'una sola llamada a Gemini');
  assert.equal(mock.log[0].body.generationConfig.thinkingConfig.thinkingLevel, 'low');
  assert.ok(mock.log[0].stream);
});

test('herramientas: una ronda de consulta y luego la respuesta', async () => {
  handler = ({ n }) => (n === 0 ? { json: callResp('resumen_taller') } : { json: textResp('Tenés 0 órdenes abiertas.') });
  const r = await chat([u('¿cómo está el taller?')]);
  assert.equal(r.done.reply, 'Tenés 0 órdenes abiertas.');
  assert.deepEqual(r.done.tools, ['resumen_taller']);
  assert.ok(r.events.some((e) => e.type === 'status' && /panel del taller/.test(e.text)));
  // La segunda llamada debe devolver la firma de razonamiento intacta y el resultado de la herramienta
  const second = mock.log[1].body.contents;
  assert.equal(second[1].parts[0].thoughtSignature, 'sig-1');
  assert.ok(second[2].parts[0].functionResponse);
});

test('reintentos: 429 dos veces y luego responde', async () => {
  handler = ({ n }) => (n < 2 ? { status: 429, json: { error: { message: 'cuota' } } } : { json: textResp('Listo') });
  const r = await chat([u('hola')]);
  assert.equal(r.done.reply, 'Listo');
  assert.equal(mock.log.length, 3);
  assert.ok(r.events.some((e) => e.type === 'status' && /reintentando/i.test(e.text)));
});

test('429 persistente: mensaje claro y sin detalles técnicos', async () => {
  handler = () => ({ status: 429, json: { error: { message: 'Resource exhausted: quota XYZ' } } });
  const r = await chat([u('hola')]);
  assert.match(r.error.message, /límite de uso de Gemini/);
  assert.doesNotMatch(r.error.message, /XYZ/);
});

test('si el modelo rechaza el razonamiento, reintenta sin esa opción', async () => {
  handler = ({ body }) => (body.generationConfig.thinkingConfig ? { status: 400, json: { error: { message: 'Unknown field thinkingConfig' } } } : { json: textResp('sin thinking') });
  const r = await chat([u('hola')]);
  assert.equal(r.done.reply, 'sin thinking');
  assert.equal(mock.log.length, 2);
});

test('historial: siempre empieza con el usuario y no repite roles', async () => {
  await chat([{ role: 'assistant', text: 'huérfano' }, u('uno'), u('dos'), { role: 'assistant', text: 'resp' }, u('tres')]);
  const c = mock.log[0].body.contents;
  assert.deepEqual(c.map((x) => x.role), ['user', 'model', 'user']);
  assert.equal(c[0].parts[0].text, 'uno\n\ndos');
});

test('respuesta cortada por límite de longitud: se avisa', async () => {
  handler = () => ({ chunks: [textResp('texto largo', { finishReason: 'MAX_TOKENS' })] });
  const r = await chat([u('hola')]);
  assert.match(r.done.reply, /se cortó/);
});

test('privacidad: teléfonos y emails de las notas no llegan a Gemini', async () => {
  const o = (await admin.post('/api/orders', { customer: { name: 'Luis', phone: '1144443333' }, brand: 'Samsung', model: 'A15', problem: 'No carga. Llamar al 11 5555-1234 o a luis@correo.com', internal_notes: 'IMEI 356938035643809 DNI 30123456' })).json;
  await chat([u('¿qué le pasa a este equipo?')], { order_id: o.id });
  const sys = mock.log[0].body.systemInstruction.parts[0].text;
  assert.doesNotMatch(sys, /5555-1234|luis@correo|356938035643809|30123456|1144443333/);
  assert.match(sys, /dato oculto/);
});

test('scrub: oculta datos personales pero no toca montos', () => {
  assert.equal(scrub('llamá al +54 9 11 5555-1234'), 'llamá al [dato oculto]');
  assert.equal(scrub('mail a pepe@x.com ya'), 'mail a [dato oculto] ya');
  assert.equal(scrub('IMEI 356938035643809'), '[dato oculto]');
  assert.equal(scrub('Pantalla $ 45.000 más envío'), 'Pantalla $ 45.000 más envío');
  assert.deepEqual(deepScrub({ total: 1500000, nota: 'tel 1155551234' }), { total: 1500000, nota: 'tel [dato oculto]' });
});

test('SQL de la IA: una consulta infinita se corta y el sistema sigue vivo', async () => {
  handler = ({ n }) => (n === 0
    ? { json: callResp('consulta_sql', { sql: 'WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c) SELECT count(*) FROM c' }) }
    : { json: textResp('fin') });
  const t0 = Date.now();
  const r = await chat([u('hacé una consulta enorme')]);
  assert.equal(r.done.reply, 'fin');
  assert.ok(Date.now() - t0 < 4000);
  const fr = mock.log[1].body.contents.at(-1).parts[0].functionResponse.response.result;
  assert.match(fr.error, /se canceló/);
  assert.equal((await admin.get('/api/auth/status')).status, 200);
});

test('SQL de la IA: bloquea datos privados y no-SELECT', async () => {
  for (const sql of ['SELECT phone FROM customers', 'DELETE FROM orders', 'PRAGMA table_info(users)']) {
    mock.log.length = 0;
    handler = ({ n }) => (n === 0 ? { json: callResp('consulta_sql', { sql }) } : { json: textResp('fin') });
    await chat([u('x')]);
    assert.ok(mock.log[1].body.contents.at(-1).parts[0].functionResponse.response.result.error, sql);
  }
});

test('cancelar: el servidor abandona la llamada a Gemini', async () => {
  handler = () => ({ delay: 2000, json: textResp('tarde') });
  const ctl = new AbortController();
  const p = fetch(`${app.base}/api/ai/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', cookie: await cookieOf(admin) }, body: JSON.stringify({ messages: [u('hola')] }), signal: ctl.signal }).catch(() => {});
  await new Promise((r) => setTimeout(r, 300)); ctl.abort(); await p;
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(mock.log.length, 1);
  assert.equal(mock.log[0].closed, true, 'la conexión con Gemini se cerró');
});
async function cookieOf(c) { const r = await c.post('/api/auth/login', { username: 'admin', password: 'clave-segura-1' }); return r.headers.get('set-cookie').split(';')[0]; }

test('límite diario por usuario', async () => {
  await admin.put('/api/settings', { ai_daily_limit: 2 });
  await admin.post('/api/users', { name: 'Tina', username: 'tina', password: 'clave-tecnico-1', role: 'tecnico' });
  const t = app.client(); await t.post('/api/auth/login', { username: 'tina', password: 'clave-tecnico-1' });
  assert.equal((await chat([u('1')], {}, t)).status, 200);
  assert.equal((await chat([u('2')], {}, t)).status, 200);
  const third = await t.post('/api/ai/chat', { messages: [u('3')] });
  assert.equal(third.status, 429);
  assert.match(third.json.error, /límite diario/);
});

test('rol sin acceso: el técnico no puede pedir finanzas', async () => {
  await admin.put('/api/settings', { ai_daily_limit: 300 });
  const t = app.client(); await t.post('/api/auth/login', { username: 'tina', password: 'clave-tecnico-1' });
  handler = ({ n }) => (n === 0 ? { json: callResp('finanzas') } : { json: textResp('sin acceso') });
  await chat([u('¿cuánto ganamos?')], {}, t);
  const res = mock.log[1].body.contents.at(-1).parts[0].functionResponse.response.result;
  assert.match(res.error, /no está disponible/);
});

test('modo sin streaming sigue funcionando (compatibilidad)', async () => {
  handler = () => ({ json: textResp('respuesta normal') });
  const r = await admin.post('/api/ai/chat', { messages: [u('hola')] });
  assert.equal(r.status, 200);
  assert.equal(r.json.reply, 'respuesta normal');
});
