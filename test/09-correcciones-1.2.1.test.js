// Correcciones 1.2.1: inicio de sesión, precios del técnico, stock, sobrepagos, ventas, claves de desbloqueo,
// primera cuenta, presupuestos vencidos, fotos internas, QR, encabezados de seguridad y respuestas de la IA.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, setupUsers, Client } from './helpers.js';
import { startFakeAi } from './ai-fake.js';
import { extractTextCalls, hasToolMarkup } from '../src/ai/providers.js';

describe('correcciones 1.2.1', () => {
  let srv; let admin; let tecnico; let mostrador; let db; let fake;
  before(async () => {
    fake = await startFakeAi();
    srv = await startServer({ env: fake.env });
    ({ admin, tecnico, mostrador } = await setupUsers(srv.base));
    db = new DatabaseSync(path.join(srv.dataDir, 'chartech.db'), { readOnly: true });
  });
  after(async () => { db.close(); await srv.stop(); await fake.stop(); });

  test('el bloqueo por usuario no se saltea cambiando X-Forwarded-For', async () => {
    await admin.ok('POST', '/api/users', { name: 'Vic', username: 'victima', password: 'victima123', role: 'tecnico' });
    const c = new Client(srv.base);
    for (let i = 0; i < 10; i++) await c.post('/api/auth/login', { username: 'victima', password: 'mala' }, { 'X-Forwarded-For': `203.0.113.${i}` });
    const r = await c.post('/api/auth/login', { username: 'victima', password: 'victima123' }, { 'X-Forwarded-For': '198.51.100.7' });
    assert.equal(r.status, 429);
  });

  test('el técnico no puede poner ni cambiar precios a mano; mostrador sí', async () => {
    const svc = (await admin.ok('GET', '/api/catalog/services'))[0];
    await mostrador.ok('POST', '/api/orders', { customer: { name: 'Modelo' }, brand: 'Apple', model: 'iPhone 11', problem: 'x' });
    const model = (await admin.ok('GET', '/api/catalog/models?q=iPhone 11'))[0];
    await admin.ok('POST', '/api/catalog/prices', { model_id: model.id, service_id: svc.id, price: 40000 });
    // de la lista de precios: permitido
    const o = await tecnico.ok('POST', '/api/orders', { customer: { name: 'Lista' }, brand: 'Apple', model: 'iPhone 11', problem: 'x', items: [{ kind: 'servicio', description: svc.name, service_id: svc.id, unit_price: 40000 }, { kind: 'otro', description: 'A cotizar', unit_price: 0 }] }).then((x) => tecnico.ok('GET', `/api/orders/${x.id}`));
    assert.equal(o.total, 40000);
    // precio libre: rechazado
    const r = await tecnico.post('/api/orders', { customer: { name: 'Libre' }, brand: 'A', model: 'B', problem: 'x', items: [{ kind: 'otro', description: 'Trabajo', unit_price: 1 }] });
    assert.equal(r.status, 403);
    // bajar un precio cargado: rechazado
    const it = o.items.find((i) => i.unit_price === 40000);
    assert.equal((await tecnico.put(`/api/orders/${o.id}/items/${it.id}`, { unit_price: 1 })).status, 403);
    assert.equal((await tecnico.ok('GET', `/api/orders/${o.id}`)).total, 40000);
    // mostrador sí puede
    assert.equal((await mostrador.ok('PUT', `/api/orders/${o.id}/items/${it.id}`, { unit_price: 35000 })).total, 35000);
  });

  test('no se puede usar ni vender más stock del que hay', async () => {
    const p = await admin.ok('POST', '/api/products', { kind: 'repuesto', name: 'Módulo A15', cost: 10000, price: 25000, stock: 1 });
    const r = await mostrador.post('/api/orders', { customer: { name: 'Stock' }, brand: 'Samsung', model: 'A15', problem: 'x', items: [{ kind: 'repuesto', product_id: p.id, qty: 3, unit_price: 0 }] });
    assert.equal(r.status, 400); assert.match(r.data.error, /stock suficiente/);
    assert.equal((await admin.ok('GET', `/api/products/${p.id}`)).stock, 1, 'la orden fallida no tocó el stock');
    const s = await mostrador.post('/api/sales', { items: [{ product_id: p.id, qty: 1 }, { product_id: p.id, qty: 1 }] });
    assert.equal(s.status, 400);
    const o = await mostrador.ok('POST', '/api/orders', { customer: { name: 'Stock2' }, brand: 'Samsung', model: 'A15', problem: 'x', items: [{ kind: 'repuesto', product_id: p.id, qty: 1, unit_price: 0 }] }).then((x) => mostrador.ok('GET', `/api/orders/${x.id}`));
    assert.equal((await admin.ok('GET', `/api/products/${p.id}`)).stock, 0);
    const it = o.items[0];
    assert.equal((await mostrador.put(`/api/orders/${o.id}/items/${it.id}`, { qty: 2 })).status, 400);
  });

  test('no se aceptan sobrepagos, precios negativos ni descuentos mayores al subtotal', async () => {
    const o = await mostrador.ok('POST', '/api/orders', { customer: { name: 'Pago' }, brand: 'A', model: 'B', problem: 'x', items: [{ kind: 'servicio', description: 'Cambio', unit_price: 40000 }] });
    assert.equal((await mostrador.ok('GET', `/api/orders/${o.id}`)).total, 40000);
    const big = await mostrador.post(`/api/orders/${o.id}/payments`, { amount: 999999 });
    assert.equal(big.status, 400); assert.match(big.data.error, /supera el saldo/);
    assert.equal((await mostrador.ok('POST', `/api/orders/${o.id}/payments`, { amount: 40000 })).balance, 0);
    assert.equal((await mostrador.post(`/api/orders/${o.id}/payments`, { amount: 1 })).status, 400);
    // seña sin presupuesto (total $0): se permite
    const s = await mostrador.ok('POST', '/api/orders', { customer: { name: 'Seña' }, brand: 'A', model: 'B', problem: 'x', deposit: { amount: 5000 } });
    assert.equal((await mostrador.ok('GET', `/api/orders/${s.id}`)).paid, 5000);
    assert.equal((await mostrador.post('/api/sales', { items: [{ description: 'x', qty: 1, unit_price: -5000 }] })).status, 400);
    assert.equal((await mostrador.post('/api/sales', { items: [{ description: 'x', qty: 1, unit_price: 100 }], discount: 500 })).status, 400);
    assert.equal((await mostrador.post('/api/sales', { items: [{ description: 'x', qty: 1, unit_price: 100 }], discount: 20 })).status, 200);
  });

  test('la clave de desbloqueo se guarda cifrada y solo aparece en el detalle', async () => {
    const o = await tecnico.ok('POST', '/api/orders', { customer: { name: 'PIN' }, brand: 'A', model: 'B', problem: 'x', unlock_type: 'pin', unlock_code: '4321' });
    assert.equal((await tecnico.ok('GET', `/api/orders/${o.id}`)).unlock_code, '4321');
    const raw = db.prepare('SELECT unlock_code FROM orders WHERE id=?').get(o.id).unlock_code;
    assert.match(raw, /^enc:v1:/); assert.ok(!raw.includes('4321'));
    const list = await tecnico.ok('GET', '/api/orders');
    assert.ok(list.every((x) => !('unlock_code' in x)));
    assert.equal(list.find((x) => x.id === o.id).has_unlock_code, true);
    await tecnico.ok('PUT', `/api/orders/${o.id}`, { unlock_code: '9999' });
    assert.equal((await tecnico.ok('GET', `/api/orders/${o.id}`)).unlock_code, '9999');
  });

  test('presupuesto vencido no se puede aprobar desde el link', async () => {
    const o = await mostrador.ok('POST', '/api/orders', { customer: { name: 'Vence' }, brand: 'A', model: 'B', problem: 'x', items: [{ kind: 'servicio', description: 'Cambio', unit_price: 1000 }] });
    await mostrador.ok('POST', `/api/orders/${o.id}/notify`, { type: 'budget', channel: 'whatsapp' }).catch(() => {});
    const w = new DatabaseSync(path.join(srv.dataDir, 'chartech.db'));
    w.prepare("UPDATE orders SET budget_status='enviado', budget_sent_at=datetime('now','localtime','-60 days') WHERE id=?").run(o.id); w.close();
    const page = await (await fetch(`${srv.base}/t/${o.token}`)).text();
    assert.match(page, /venció/); assert.ok(!page.includes('Aprobar presupuesto'));
    await fetch(`${srv.base}/t/${o.token}/presupuesto`, { method: 'POST', body: new URLSearchParams({ decision: 'aprobar' }), redirect: 'manual' });
    assert.equal((await admin.ok('GET', `/api/orders/${o.id}`)).budget_status, 'enviado');
  });

  test('fotos internas, QR, encabezados y primera cuenta', async () => {
    const o = await mostrador.ok('POST', '/api/orders', { customer: { name: 'Foto' }, brand: 'A', model: 'B', problem: 'x' });
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    await mostrador.ok('POST', `/api/orders/${o.id}/photos`, { data: png, public: false });
    await mostrador.ok('POST', `/api/orders/${o.id}/photos`, { data: png, public: true });
    const [priv, pub] = db.prepare('SELECT filename FROM order_photos WHERE order_id=? ORDER BY id').all(o.id).map((x) => x.filename);
    assert.equal((await fetch(`${srv.base}/uploads/${priv}`)).status, 404, 'sin sesión no se ve la foto interna');
    assert.equal((await fetch(`${srv.base}/uploads/${pub}`)).status, 200, 'la foto pública sí');
    assert.equal((await mostrador.get(`/uploads/${priv}`)).status, 200);
    assert.equal((await fetch(`${srv.base}/qr.svg?text=hola`)).status, 403);
    assert.equal((await mostrador.get('/qr.svg?text=hola')).status, 200);
    const h = await fetch(`${srv.base}/`);
    assert.match(h.headers.get('content-security-policy') || '', /default-src 'self'/);
    const fresh = await startServer();
    try {
      const viaFunnel = await new Client(fresh.base).post('/api/auth/setup', { name: 'X', username: 'x', password: 'secreto1' }, { 'Tailscale-Funnel-Request': '?1' });
      assert.equal(viaFunnel.status, 400); assert.match(viaFunnel.data.error, /primera cuenta/);
      const local = await new Client(fresh.base).post('/api/auth/setup', { name: 'X', username: 'x', password: 'secreto1' });
      assert.equal(local.status, 200);
    } finally { await fresh.stop(); }
  });

  test('IA: detecta llamadas a herramientas escritas como texto', () => {
    const roto = '<tool_call>buscar_clientes_2</arg_value>\n</tool_call>\n<tool_call>estado_caja_1</arg_value></tool_call>';
    assert.ok(hasToolMarkup(roto));
    const a = extractTextCalls(roto, ['resumen_taller']);
    assert.equal(a.calls.length, 0); assert.equal(a.garbled, true); assert.equal(a.text, '');
    const b = extractTextCalls('Reviso. <tool_call>{"name": "resumen_taller", "arguments": {}}</tool_call>', ['resumen_taller']);
    assert.equal(b.calls[0].name, 'resumen_taller'); assert.equal(b.text, 'Reviso.');
    const c = extractTextCalls('<function=consultar_stock>{"buscar":"modulo"}</function>', ['consultar_stock']);
    assert.deepEqual(c.calls[0].args, { buscar: 'modulo' });
    assert.ok(!hasToolMarkup('Respuesta normal con <b>negrita</b>'));
  });

  test('IA (OpenRouter): nunca muestra <tool_call> al usuario', async () => {
    await admin.ok('PUT', '/api/settings', { ai_api_key: 'sk-or-GOOD', ai_model: 'google/gemini-3.8-flash' });
    const chat = (text) => admin.ok('POST', '/api/ai/chat', { messages: [{ role: 'user', text }] });
    const r1 = await chat('Dame 5 ideas para conseguir clientes texto-roto');
    assert.ok(!/tool_call|arg_value/.test(r1.reply), r1.reply); assert.match(r1.reply, /Promociones/);
    const r2 = await chat('Cómo viene el taller texto-valido');
    assert.ok(!/tool_call/.test(r2.reply), r2.reply); assert.match(r2.reply, /Listo/); assert.deepEqual(r2.tools, ['resumen_taller']);
    const sent = fake.log.requests.filter((x) => x.path.endsWith('/chat/completions') && x.body.tools);
    assert.ok(sent.length && sent.every((x) => x.body.provider?.require_parameters === true), 'OpenRouter recibe require_parameters con herramientas');
  });
});
