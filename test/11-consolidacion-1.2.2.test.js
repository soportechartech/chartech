// Pruebas de regresión y seguridad de CharTech v1.2.2:
// CSRF, privacidad IA, sandbox y timeout de consulta_sql, streaming SSE y límite diario,
// revocación de sesiones al cambiar contraseña, RBAC en clientes, validación anti-XSS,
// /uploads restringido, reportes sin doble conteo, reversión de equipos al anular ventas,
// protección de caja, integridad de órdenes/compras y normalización de teléfonos argentinos.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { startServer, setupUsers, Client, APP_DIR } from './helpers.js';
import { startFakeAi } from './ai-fake.js';
import { scrub, deepScrub } from '../src/ai/privacy.js';
import { normalizePhone } from '../src/util.js';
import { phoneSvg } from '../src/diagram.js';

// ---------- Pruebas unitarias rápidas ----------

test('privacy.js: oculta emails, DNI, IMEI y teléfonos sin tocar montos ni códigos', () => {
  const txt = 'Cliente juan@ejemplo.com DNI 35.123.456 tel +54 9 11 5555-6666 IMEI 354123456789012, presupuesto $ 45.000, orden CT-2026-0001 del 2026-12-14';
  const out = scrub(txt);
  assert.ok(!out.includes('juan@ejemplo.com'));
  assert.ok(!out.includes('35.123.456'));
  assert.ok(!out.includes('5555-6666'));
  assert.ok(!out.includes('354123456789012'));
  assert.ok(out.includes('$ 45.000'));
  assert.ok(out.includes('CT-2026-0001'));
  assert.ok(out.includes('2026-12-14'));
  const obj = deepScrub({ note: 'llamar al 011 15 2345-6789', total: 45000, nested: [{ email: 'a@b.com' }] });
  assert.equal(obj.total, 45000);
  assert.ok(!obj.note.includes('2345-6789'));
  assert.ok(!obj.nested[0].email.includes('a@b.com'));
});

test('normalizePhone: quita el prefijo móvil argentino 15 tras característica de 2, 3 o 4 dígitos', () => {
  assert.equal(normalizePhone('011 15 2345-6789'), '5491123456789');
  assert.equal(normalizePhone('0351 15 555-1234'), '5493515551234');
  assert.equal(normalizePhone('03462 15 123456'), '5493462123456');
  assert.equal(normalizePhone('+54 9 11 2345-6789'), '5491123456789');
  assert.equal(normalizePhone('11 5555-1234'), '5491155551234');
});

test('phoneSvg: sanitiza coordenadas maliciosas y las acota a 0..100', () => {
  const svg = phoneSvg('front', [{ side: 'front', x: '50" onload="alert(1)', y: 999, label: '<script>x</script>' }]);
  assert.ok(!svg.includes('onload'));
  assert.ok(!svg.includes('<script>'));
  assert.ok(svg.includes('cx="0"'));
  assert.ok(svg.includes('cy="200"'));
});

test('db.tx: si BEGIN falla no deja el contador de profundidad colgado', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chartech-tx-'));
  try {
    const out = execFileSync(process.execPath, ['-e', `
      import { db, tx } from './src/db.js';
      const orig = db.exec.bind(db);
      let failOnce = true;
      db.exec = (sql) => {
        if (failOnce && sql === 'BEGIN') { failOnce = false; throw new Error('simulated BEGIN failure'); }
        return orig(sql);
      };
      let threw = false;
      try { tx(() => 1); } catch { threw = true; }
      const ok = tx(() => 42);
      console.log(JSON.stringify({ threw, ok }));
      db.close();
    `], { cwd: APP_DIR, env: { ...process.env, DATA_DIR: tmpDir, CHARTECH_NO_SCHEDULE: '1' }, encoding: 'utf8' });
    const parsed = JSON.parse(out.trim().split('\n').pop());
    assert.equal(parsed.threw, true);
    assert.equal(parsed.ok, 42);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// ---------- Pruebas de integración HTTP ----------

describe('consolidación, seguridad e integridad v1.2.2', () => {
  let fake; let srv; let u; let db;
  before(async () => {
    fake = await startFakeAi();
    srv = await startServer({ env: { ...fake.env, AI_SQL_TIMEOUT_MS: '600' } });
    u = await setupUsers(srv.base);
    db = new DatabaseSync(path.join(srv.dataDir, 'chartech.db'), { readOnly: true });
  });
  after(async () => { db.close(); await srv.stop(); await fake.stop(); });

  test('CSRF: rechaza POST con Origin externo y acepta mismo origen', async () => {
    const bad = await u.admin.post('/api/customers', { name: 'Intruso' }, { Origin: 'https://atacante.example' });
    assert.equal(bad.status, 403);
    assert.match(bad.data.error, /Origen no permitido/);
    const ok = await u.admin.post('/api/customers', { name: 'Cliente CSRF OK', phone: '1155550000' }, { Origin: srv.base });
    assert.equal(ok.status, 200);
    // GET con Origin externo sigue permitido
    const g = await u.admin.get('/api/customers', { Origin: 'https://otro.example' });
    assert.equal(g.status, 200);
  });

  test('cambiar contraseña revoca otras sesiones pero mantiene la sesión actual', async () => {
    const other = new Client(srv.base);
    await other.ok('POST', '/api/auth/login', { username: 'admin', password: 'admin123' });
    assert.equal((await other.get('/api/auth/me')).status, 200);

    await u.admin.ok('POST', '/api/auth/password', { current: 'admin123', password: 'admin456' });
    assert.equal((await u.admin.get('/api/auth/me')).status, 200, 'la sesión actual sigue activa');
    assert.equal((await other.get('/api/auth/me')).status, 401, 'la otra sesión fue revocada');

    // Restaurar contraseña original para el resto de los tests
    await u.admin.ok('POST', '/api/auth/password', { current: 'admin456', password: 'admin123' });
  });

  test('RBAC en clientes: técnico no ve saldos ni puede filtrar deudores (?debt=1)', async () => {
    const c = await u.admin.ok('POST', '/api/customers', { name: 'Deudor RBAC', phone: '1155551111' });
    await u.admin.ok('POST', `/api/customers/${c.id}/account`, { type: 'cargo', amount: 15000, description: 'Saldo prueba' });

    const rDebt = await u.tecnico.get('/api/customers?debt=1');
    assert.equal(rDebt.status, 403);
    const listTech = await u.tecnico.ok('GET', '/api/customers?q=Deudor');
    assert.equal(listTech[0].balance, undefined);
    const detTech = await u.tecnico.ok('GET', `/api/customers/${c.id}`);
    assert.equal(detTech.balance, undefined);

    const listMost = await u.mostrador.ok('GET', '/api/customers?debt=1');
    assert.ok(listMost.some((x) => x.id === c.id && x.balance === 15000));
  });

  test('validación anti-XSS en caja, turnos, órdenes y estados', async () => {
    // Caja: expense_kind forzado a allowlist
    await u.admin.ok('POST', '/api/cash', { type: 'egreso', category: 'Varios', amount: 1000, expense_kind: '"><img src=x onerror=alert(1)>' });
    const rowM = db.prepare('SELECT id, expense_kind FROM cash_movements ORDER BY id DESC LIMIT 1').get();
    assert.equal(rowM.expense_kind, 'variable');
    await u.admin.ok('DELETE', `/api/cash/${rowM.id}`); // manual sí se puede borrar

    // Turnos: status forzado a allowlist
    const ap = await u.admin.ok('POST', '/api/appointments', { name: 'Ana', date: '2026-12-20', status: '<script>alert(1)</script>' });
    const rowAp = db.prepare('SELECT status FROM appointments WHERE id=?').get(ap.id);
    assert.equal(rowAp.status, 'pendiente');
    await u.admin.ok('PUT', `/api/appointments/${ap.id}`, { status: '"><svg onload=1>' });
    assert.equal(db.prepare('SELECT status FROM appointments WHERE id=?').get(ap.id).status, 'pendiente');

    // Estados: color inválido sanitizado a hex seguro; último estado delivered protegido
    await u.admin.ok('POST', '/api/statuses', { name: 'ColorSanitizado', color: 'red;background:url(x)', kind: 'open' });
    const stRow = db.prepare('SELECT id, color FROM statuses WHERE name=?').get('ColorSanitizado');
    assert.equal(stRow.color, '#71717A');
    await u.admin.ok('DELETE', `/api/statuses/${stRow.id}`);
    const delivered = (await u.admin.ok('GET', '/api/statuses')).find((s) => s.kind === 'delivered');
    const badKind = await u.admin.put(`/api/statuses/${delivered.id}`, { name: delivered.name, color: delivered.color, kind: 'open' });
    assert.equal(badKind.status, 400);

    // Órdenes: damages[].x/y sanitizados en API e impresión A4
    const cust = await u.admin.ok('POST', '/api/customers', { name: 'Cliente Daños' });
    const ord = await u.admin.ok('POST', '/api/orders', {
      customer_id: cust.id, brand: 'Samsung', model: 'A15', problem: 'Vidrio',
      damages: [{ side: 'front', x: '25" onload="alert(1)', y: 500, label: 'Marca' }],
    });
    const pr = await u.admin.get(`/print/order/${ord.id}`);
    assert.equal(pr.status, 200);
    assert.ok(!pr.data.includes('onload="alert(1)"'));
  });

  test('/uploads: URI malformada da 400 y fotos de equipos no publicados/preparación/baja dan 404 sin sesión', async () => {
    const anon = new Client(srv.base);
    const badUri = await anon.get('/uploads/%E0%A4%A');
    assert.equal(badUri.status, 400);

    const png1x1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const dev = await u.admin.ok('POST', '/api/devices', {
      brand: 'Motorola', model: 'G54', condition: 'usado', price: 250000, status: 'preparacion', published: 0,
    });
    await u.admin.ok('POST', `/api/devices/${dev.id}/photos`, { data: png1x1 });
    const fname = (await u.admin.ok('GET', `/api/devices/${dev.id}`)).photos[0].filename;
    assert.equal((await anon.get(`/uploads/${fname}`)).status, 404, 'no publicada en preparación no es accesible');

    await u.admin.ok('PUT', `/api/devices/${dev.id}`, { published: 1 });
    assert.equal((await anon.get(`/uploads/${fname}`)).status, 404, 'publicada pero en preparación sigue bloqueada');

    await u.admin.ok('POST', `/api/devices/${dev.id}/status`, { status: 'disponible' });
    assert.equal((await anon.get(`/uploads/${fname}`)).status, 200, 'publicada y disponible sí es accesible');

    await u.admin.ok('POST', `/api/devices/${dev.id}/status`, { status: 'baja' });
    assert.equal((await anon.get(`/uploads/${fname}`)).status, 404, 'equipo dado de baja deja de ser público');
  });

  test('reportes no duplican compra de equipos en gastos operativos y excluyen órdenes canceladas de topServices', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const beforeRep = await u.admin.ok('GET', `/api/reports?from=${today}&to=${today}`);

    // Comprar un usado con pago en caja (genera egreso 'Compra de equipos' con device_id)
    const dev = await u.admin.ok('POST', '/api/devices', {
      brand: 'Xiaomi', model: 'Redmi Note 13', condition: 'usado', purchase_cost: 120000, price: 200000,
      paid_now: true, pay_method: 'Efectivo',
    });
    const afterRep = await u.admin.ok('GET', `/api/reports?from=${today}&to=${today}`);
    assert.equal(afterRep.expensesOp, beforeRep.expensesOp, 'Compra de equipos no debe sumarse a expensesOp');

    // Movimiento de caja ligado al equipo no puede borrarse manualmente
    const cashRow = db.prepare('SELECT id FROM cash_movements WHERE device_id=?').get(dev.id);
    assert.ok(cashRow);
    assert.equal((await u.admin.del(`/api/cash/${cashRow.id}`)).status, 400);

    // Orden cancelada no aparece en topServices
    const cust = await u.admin.ok('POST', '/api/customers', { name: 'Cliente Cancelado' });
    const ord = await u.admin.ok('POST', '/api/orders', { customer_id: cust.id, brand: 'LG', model: 'K40', problem: 'No enciende' });
    await u.admin.ok('POST', `/api/orders/${ord.id}/items`, { kind: 'service', description: 'ServicioFantasmaCancelado', qty: 1, unit_price: 50000 });
    const cancelSt = (await u.admin.ok('GET', '/api/statuses')).find((s) => s.kind === 'cancelled');
    await u.admin.ok('POST', `/api/orders/${ord.id}/status`, { status_id: cancelSt.id });
    const rep2 = await u.admin.ok('GET', `/api/reports?from=${today}&to=${today}`);
    assert.ok(!rep2.topServices.some((x) => x.k === 'ServicioFantasmaCancelado'));
  });

  test('anular una venta revierte equipos vendidos a disponible o reservado', async () => {
    const cust = await u.admin.ok('POST', '/api/customers', { name: 'Cliente Venta Equipo' });

    // 1) Equipo disponible -> vendido -> anular venta -> disponible
    const d1 = await u.admin.ok('POST', '/api/devices', { brand: 'Samsung', model: 'A35', condition: 'nuevo', purchase_cost: 200000, price: 320000, status: 'disponible' });
    const s1 = await u.admin.ok('POST', `/api/devices/${d1.id}/sell`, { customer_id: cust.id, method: 'Efectivo' });
    assert.equal((await u.admin.ok('GET', `/api/devices/${d1.id}`)).status, 'vendido');
    await u.admin.ok('DELETE', `/api/sales/${s1.sale_id}`);
    const d1After = await u.admin.ok('GET', `/api/devices/${d1.id}`);
    assert.equal(d1After.status, 'disponible');
    assert.equal(d1After.sale_id, null);

    // 2) Equipo reservado -> vendido -> anular venta -> reservado + reserva activa
    const d2 = await u.admin.ok('POST', '/api/devices', { brand: 'Motorola', model: 'Edge 50', condition: 'usado', purchase_cost: 180000, price: 290000, status: 'disponible' });
    await u.admin.ok('POST', `/api/devices/${d2.id}/reserve`, { customer_id: cust.id, deposit: 50000, method: 'Efectivo' });
    const resvRow = db.prepare('SELECT id FROM device_reservations WHERE device_id=? ORDER BY id DESC LIMIT 1').get(d2.id);
    const s2 = await u.admin.ok('POST', `/api/devices/${d2.id}/sell`, { customer_id: cust.id, method: 'Efectivo' });
    assert.equal((await u.admin.ok('GET', `/api/devices/${d2.id}`)).status, 'vendido');
    await u.admin.ok('DELETE', `/api/sales/${s2.sale_id}`);
    const d2After = await u.admin.ok('GET', `/api/devices/${d2.id}`);
    assert.equal(d2After.status, 'reservado');
    assert.equal(db.prepare('SELECT status FROM device_reservations WHERE id=?').get(resvRow.id).status, 'activa');
  });

  test('protección de caja en cobros de cuenta corriente + integridad de órdenes y compras', async () => {
    // Cobro de cuenta corriente protegido contra borrado directo en /api/cash
    const cust = await u.admin.ok('POST', '/api/customers', { name: 'Cliente Cta Cte' });
    await u.admin.ok('POST', `/api/customers/${cust.id}/account`, { type: 'cargo', amount: 20000, description: 'Cargo' });
    await u.admin.ok('POST', `/api/customers/${cust.id}/account`, { type: 'pago', amount: 10000, method: 'Efectivo', description: 'Pago' });
    const ccCash = db.prepare("SELECT id FROM cash_movements WHERE category='Cobro cuenta corriente' ORDER BY id DESC LIMIT 1").get();
    assert.ok(ccCash);
    assert.equal((await u.admin.del(`/api/cash/${ccCash.id}`)).status, 400);

    // Doble entrega bloqueada + transición cancelada->entregada calcula garantía + reabrir limpia garantía
    const ord = await u.admin.ok('POST', '/api/orders', { customer_id: cust.id, brand: 'Samsung', model: 'A54', problem: 'Batería', warranty_days: 30 });
    await u.admin.ok('POST', `/api/orders/${ord.id}/deliver`, { pay: 0 });
    const dupDel = await u.admin.post(`/api/orders/${ord.id}/deliver`, { pay: 0 });
    assert.equal(dupDel.status, 400);

    const statuses = await u.admin.ok('GET', '/api/statuses');
    const openSt = statuses.find((s) => s.kind === 'open');
    const cancelSt = statuses.find((s) => s.kind === 'cancelled');
    const delivSt = statuses.find((s) => s.kind === 'delivered');

    // Reabrir limpia delivered_at y warranty_until
    await u.admin.ok('POST', `/api/orders/${ord.id}/status`, { status_id: openSt.id });
    let det = await u.admin.ok('GET', `/api/orders/${ord.id}`);
    assert.equal(det.delivered_at, null);
    assert.equal(det.warranty_until, null);

    // Cancelada -> entregada calcula warranty_until
    await u.admin.ok('POST', `/api/orders/${ord.id}/status`, { status_id: cancelSt.id });
    await u.admin.ok('POST', `/api/orders/${ord.id}/status`, { status_id: delivSt.id });
    det = await u.admin.ok('GET', `/api/orders/${ord.id}`);
    assert.ok(det.warranty_until, 'warranty_until debe calcularse al pasar de cancelada a entregada');

    // Borrar orden limpia account_movements y desvincula appointments.order_id
    const ord2 = await u.admin.ok('POST', '/api/orders', { customer_id: cust.id, brand: 'Xiaomi', model: 'A2', problem: 'Pin' });
    await u.admin.ok('POST', `/api/orders/${ord2.id}/items`, { kind: 'service', description: 'Pin', qty: 1, unit_price: 15000 });
    await u.admin.ok('POST', `/api/orders/${ord2.id}/deliver`, { pay: 0, to_account: true });
    const ap2 = await u.admin.ok('POST', '/api/appointments', { customer_id: cust.id, name: cust.name, date: '2026-12-22', order_id: ord2.id });
    // Vincular order_id directamente si la creación de turno no lo acepta
    const rwDb = new DatabaseSync(path.join(srv.dataDir, 'chartech.db'));
    rwDb.prepare('UPDATE appointments SET order_id=? WHERE id=?').run(ord2.id, ap2.id);
    rwDb.close();
    assert.ok(db.prepare('SELECT id FROM account_movements WHERE order_id=?').get(ord2.id));
    await u.admin.ok('DELETE', `/api/orders/${ord2.id}`);
    assert.equal(db.prepare('SELECT id FROM account_movements WHERE order_id=?').get(ord2.id), undefined);
    assert.equal(db.prepare('SELECT order_id FROM appointments WHERE id=?').get(ap2.id).order_id, null);

    // Recibir compra con unit_cost=0 preserva el costo previo del producto
    const prod = await u.admin.ok('POST', '/api/products', { name: 'Módulo Test Costo', kind: 'repuesto', cost: 5000, price: 15000, stock: 2 });
    const pu = await u.admin.ok('POST', '/api/purchases', { items: [{ product_id: prod.id, description: prod.name, qty: 3, unit_cost: 0 }] });
    await u.admin.ok('POST', `/api/purchases/${pu.id}/status`, { status: 'recibida', pay: false });
    const prodAfter = await u.admin.ok('GET', `/api/products/${prod.id}`);
    assert.equal(prodAfter.stock, 5);
    assert.equal(prodAfter.cost, 5000, 'un costo 0 en la compra no debe pisar el costo real');
  });

  test('consulta_sql aislada en worker :memory: bloquea CTE bypass, tablas privadas y hace timeout en CTE infinito', async () => {
    const res = execFileSync(process.execPath, ['-e', `
      import { toolsFor } from './src/ai/tools.js';
      const admin = { id: 1, role: 'admin', name: 'Admin' };
      const sqlTool = toolsFor(admin).find((t) => t.decl.name === 'consulta_sql');
      const safe = async (sql) => { try { return await sqlTool.run({ sql }); } catch (e) { return { error: e.message }; } };
      const ok = await safe('SELECT COUNT(*) AS n FROM orders');
      const cte7 = await safe('WITH u(a,b,c,d,e,f,g) AS (SELECT * FROM users) SELECT * FROM u');
      const cte6 = await safe('WITH u(a,b,c,d,e,f) AS (SELECT * FROM users) SELECT * FROM u');
      const usersAll = await safe('SELECT * FROM users');
      const custAll = await safe('SELECT * FROM customers');
      const sess = await safe('SELECT * FROM sessions');
      const t0 = Date.now();
      const slow = await safe('WITH RECURSIVE x(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM x) SELECT SUM(n) FROM x');
      const ms = Date.now() - t0;
      console.log(JSON.stringify({ ok, cte7, cte6, usersAll, custAll, sess, slow, ms }));
    `], { cwd: APP_DIR, env: { ...process.env, DATA_DIR: srv.dataDir, AI_SQL_TIMEOUT_MS: '500', CHARTECH_NO_SCHEDULE: '1' }, encoding: 'utf8' });

    const r = JSON.parse(res.trim().split('\n').pop());
    assert.ok(r.ok.filas === 1 && r.ok.datos?.[0]?.n >= 1, `consulta válida funciona: ${JSON.stringify(r.ok)}`);
    assert.ok(r.cte7.error, 'users ya no tiene 7 columnas (password_hash no existe en :memory:)');
    assert.ok(!JSON.stringify(r.cte6).includes('$2a$') && !JSON.stringify(r.cte6).includes('$2b$'), 'CTE bypass de 6 cols no filtra hashes');
    assert.ok(!JSON.stringify(r.usersAll).includes('password_hash') && !JSON.stringify(r.usersAll).includes('$2'), 'users no tiene password_hash');
    assert.ok(!JSON.stringify(r.custAll).includes('1155551111'), 'customers no tiene phone en memoria');
    assert.ok(r.sess.error, 'tabla sessions no existe en el sandbox');
    assert.ok(r.slow.error && /tardó más de/i.test(r.slow.error), `CTE infinito debe cortar por timeout: ${JSON.stringify(r.slow)}`);
    assert.ok(r.ms < 4000, `el timeout debe ser rápido (${r.ms} ms)`);
  });

  test('IA: streaming SSE en Gemini y límite diario por usuario (ai_daily_limit)', async () => {
    await u.admin.ok('PUT', '/api/settings', { ai_api_key: 'AIzaGOOD', ai_model: 'gemini-3.8-flash', ai_fallback_model: '', ai_daily_limit: 2 });

    // Streaming SSE con Accept: text/event-stream
    const sseRes = await fetch(`${srv.base}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', Cookie: u.admin.cookie },
      body: JSON.stringify({ messages: [{ role: 'user', text: 'Hola en vivo' }] }),
    });
    assert.equal(sseRes.status, 200);
    assert.match(sseRes.headers.get('content-type') || '', /text\/event-stream/);
    const sseText = await sseRes.text();
    assert.ok(sseText.includes('"type":"delta"'), `debe emitir deltas SSE: ${sseText}`);
    assert.ok(sseText.includes('"type":"done"'), `debe emitir done SSE: ${sseText}`);
    assert.ok(sseText.includes('CharTech conectado'), `debe incluir respuesta completa: ${sseText}`);

    // Segunda consulta (llega al límite de 2)
    const r2 = await u.admin.post('/api/ai/chat', { messages: [{ role: 'user', text: 'Segunda consulta' }] });
    assert.equal(r2.status, 200);

    // Tercera consulta supera ai_daily_limit=2 -> 429
    const r3 = await u.admin.post('/api/ai/chat', { messages: [{ role: 'user', text: 'Tercera consulta' }] });
    assert.equal(r3.status, 429);
    assert.match(r3.data.error, /límite diario/i);
  });
});
