// Pruebas de regresión de los módulos que ya existían en CharTech 1.1.0.
// Deben seguir pasando después de cada cambio.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, setupUsers } from './helpers.js';

let srv; let admin; let tecnico; let mostrador;
before(async () => { srv = await startServer(); ({ admin, tecnico, mostrador } = await setupUsers(srv.base)); });
after(async () => { await srv?.stop(); });

test('login: credenciales incorrectas y bloqueo tras 5 intentos', async () => {
  const { Client } = await import('./helpers.js');
  const c = new Client(srv.base);
  for (let i = 0; i < 5; i++) assert.equal((await c.post('/api/auth/login', { username: 'nadie', password: 'x' })).status, 400);
  assert.equal((await c.post('/api/auth/login', { username: 'nadie', password: 'x' })).status, 429);
  assert.equal((await c.get('/api/orders')).status, 401);
});

test('permisos de rol: mostrador y técnico no acceden a áreas de admin', async () => {
  for (const u of [tecnico, mostrador]) {
    for (const p of ['/api/reports', '/api/settings', '/api/users', '/api/backups', '/api/purchases']) assert.equal((await u.get(p)).status, 403, p);
  }
  assert.equal((await tecnico.get('/api/cash')).status, 403);
  assert.equal((await mostrador.get('/api/cash')).status, 200);
});

let part; let acc;
test('stock: alta de repuesto y accesorio con stock inicial y ajuste', async () => {
  part = await admin.ok('POST', '/api/products', { kind: 'repuesto', name: 'Módulo A15 OLED', cost: 15000, price: 30000, stock: 5, min_stock: 1, sku: 'MOD-A15' });
  acc = await admin.ok('POST', '/api/products', { kind: 'accesorio', name: 'Funda A15', cost: 2000, price: 6000, stock: 10 });
  assert.equal(part.stock, 5);
  const adj = await admin.ok('POST', `/api/products/${acc.id}/adjust`, { qty: 2, note: 'conteo' });
  assert.equal(adj.stock, 12);
  const det = await admin.ok('GET', `/api/products/${acc.id}`);
  assert.equal(det.movements.length, 2);
  assert.equal((await mostrador.post('/api/products', { name: 'x' })).status, 403);
});

let order;
test('órdenes: alta con cliente nuevo, ítem de stock (descuenta), seña, entrega con garantía', async () => {
  order = await mostrador.ok('POST', '/api/orders', {
    customer: { name: 'Juan Pérez', phone: '3511234567', email: 'juan@example.com' }, brand: 'Samsung', model: 'Galaxy A15', imei: '356789012345678',
    problem: 'Pantalla rota', items: [{ kind: 'servicio', description: 'Cambio de módulo', unit_price: 45000 }, { kind: 'repuesto', product_id: part.id, unit_price: 0 }],
    deposit: { amount: 10000, method: 'Efectivo' },
  });
  assert.match(order.code, /^CT-\d{5}$/);
  assert.equal(order.total, 45000);
  assert.equal(order.paid, 10000);
  assert.equal(order.balance, 35000);
  assert.equal((await admin.ok('GET', `/api/products/${part.id}`)).stock, 4);
  const delivered = await mostrador.ok('POST', `/api/orders/${order.id}/deliver`, { payment: { amount: 35000, method: 'Transferencia' } });
  assert.equal(delivered.status_kind, 'delivered');
  assert.equal(delivered.balance, 0);
  assert.ok(delivered.warranty_until);
  const w = await mostrador.ok('GET', '/api/warranties?state=active');
  assert.ok(w.some((o) => o.id === order.id));
});

test('órdenes: quitar ítem de stock devuelve el stock', async () => {
  const o = await tecnico.ok('POST', '/api/orders', { customer: { name: 'Ana' }, brand: 'Motorola', model: 'Moto G24', problem: 'No carga' });
  const o2 = await tecnico.ok('POST', `/api/orders/${o.id}/items`, { kind: 'repuesto', product_id: part.id, unit_price: 0 });
  assert.equal((await admin.ok('GET', `/api/products/${part.id}`)).stock, 3);
  const full = await tecnico.ok('GET', `/api/orders/${o2.id}`);
  const it = full.items.find((i) => i.product_id === part.id);
  await tecnico.ok('DELETE', `/api/orders/${o.id}/items/${it.id}`);
  assert.equal((await admin.ok('GET', `/api/products/${part.id}`)).stock, 4);
  assert.equal((await tecnico.post(`/api/orders/${o.id}/payments`, { amount: 100 })).status, 403);
});

test('venta mostrador: descuenta stock y registra caja; anular repone', async () => {
  const sale = await mostrador.ok('POST', '/api/sales', { items: [{ product_id: acc.id, qty: 2 }], method: 'Efectivo' });
  assert.equal(sale.total, 12000);
  assert.equal((await admin.ok('GET', `/api/products/${acc.id}`)).stock, 10);
  const cash = await mostrador.ok('GET', '/api/cash');
  assert.ok(cash.rows.some((m) => m.sale_id === sale.id && m.amount === 12000));
  assert.equal((await mostrador.del(`/api/sales/${sale.id}`)).status, 403);
  await admin.ok('DELETE', `/api/sales/${sale.id}`);
  assert.equal((await admin.ok('GET', `/api/products/${acc.id}`)).stock, 12);
});

test('compras: recibir suma stock, actualiza costo y registra egreso', async () => {
  const sup = await admin.ok('POST', '/api/suppliers', { name: 'Mayorista Córdoba' });
  const { id } = await admin.ok('POST', '/api/purchases', { supplier_id: sup.id, items: [{ product_id: part.id, qty: 3, unit_cost: 16000 }] });
  await admin.ok('POST', `/api/purchases/${id}/status`, { status: 'recibida', pay: true, method: 'Transferencia' });
  const p = await admin.ok('GET', `/api/products/${part.id}`);
  assert.equal(p.stock, 7); assert.equal(p.cost, 16000);
  const cash = await admin.ok('GET', '/api/cash');
  assert.ok(cash.rows.some((m) => m.purchase_id === id && m.type === 'egreso' && m.amount === 48000));
});

test('caja manual, cuenta corriente y reportes', async () => {
  await mostrador.ok('POST', '/api/cash', { type: 'egreso', amount: 1500, category: 'Otros gastos', method: 'Efectivo' });
  const c = await admin.ok('POST', '/api/customers', { name: 'Cliente Fiado' });
  await admin.ok('POST', `/api/customers/${c.id}/account`, { type: 'cargo', amount: 5000 });
  await mostrador.ok('POST', `/api/customers/${c.id}/account`, { type: 'pago', amount: 2000, method: 'Efectivo' });
  const det = await admin.ok('GET', `/api/customers/${c.id}`);
  assert.equal(det.balance, 3000);
  const rep = await admin.ok('GET', '/api/reports');
  assert.ok(rep.repairs.n >= 1);
  assert.equal(typeof rep.netProfit, 'number');
  const dash = await mostrador.ok('GET', '/api/dashboard');
  assert.ok(dash.cashToday);
  assert.equal(dash.month, undefined);
});

test('lista de precios, cotizador y búsqueda global', async () => {
  const svc = (await admin.ok('GET', '/api/catalog/services'))[0];
  const model = (await admin.ok('GET', '/api/catalog/models?q=A15'))[0];
  await admin.ok('POST', '/api/catalog/prices', { model_id: model.id, service_id: svc.id, variant: 'OLED', price: 45000, product_id: part.id });
  const qte = await tecnico.ok('GET', `/api/catalog/quote?model_id=${model.id}`);
  assert.ok(qte.some((p) => p.price === 45000));
  const s = await mostrador.ok('GET', '/api/search?q=Juan');
  assert.ok(s.orders.length >= 1);
});

test('seguimiento público e impresión', async () => {
  const o = await admin.ok('GET', `/api/orders/${order.id}`);
  const r = await fetch(`${srv.base}/t/${o.token}`);
  assert.equal(r.status, 200);
  assert.match(await r.text(), new RegExp(o.code));
  const pr = await admin.get(`/imprimir/orden/${order.id}`);
  assert.equal(pr.status, 200);
  assert.match(pr.data, /Orden de servicio/);
});
