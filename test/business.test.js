import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startAppWithAdmin } from './helpers.js';

let app; let admin;
before(async () => { ({ app, admin } = await startAppWithAdmin()); });
after(() => app.stop());

const stockOf = async (id) => (await admin.get(`/api/products/${id}`)).json.stock;

test('stock y orden: agregar y quitar un repuesto descuenta y devuelve stock', async () => {
  const p = (await admin.post('/api/products', { name: 'Pantalla A15', kind: 'repuesto', stock: 5, price: 100, cost: 40 })).json;
  const o = (await admin.post('/api/orders', { customer: { name: 'Ana Pérez', phone: '1155551234' }, brand: 'Samsung', model: 'A15', problem: 'No enciende' })).json;
  assert.match(o.code, /^CT-\d{5}$/);
  const withItem = (await admin.post(`/api/orders/${o.id}/items`, { kind: 'repuesto', product_id: p.id, qty: 2, unit_price: 100 })).json;
  assert.equal(await stockOf(p.id), 3);
  assert.equal(withItem.total, 200);
  const item = (await admin.get(`/api/orders/${o.id}`)).json.items[0];
  await admin.del(`/api/orders/${o.id}/items/${item.id}`);
  assert.equal(await stockOf(p.id), 5);
});

test('caja: seña, saldo y entrega con garantía', async () => {
  const o = (await admin.post('/api/orders', { customer: { name: 'Beto' }, brand: 'Apple', model: 'iPhone 12', problem: 'Batería', items: [{ kind: 'servicio', description: 'Cambio de batería', unit_price: 1000 }] })).json;
  const pay = (await admin.post(`/api/orders/${o.id}/payments`, { amount: 400, method: 'Efectivo' })).json;
  assert.equal(pay.paid, 400);
  assert.equal(pay.balance, 600);
  const done = (await admin.post(`/api/orders/${o.id}/deliver`, { payment: { amount: 600, method: 'Transferencia' } })).json;
  assert.equal(done.balance, 0);
  assert.ok(done.warranty_until, 'queda garantía vigente');
  const cash = (await admin.get('/api/cash')).json;
  assert.equal(cash.ingresos, 1000);
});

test('ventas: descuentan stock y anular las devuelve', async () => {
  const p = (await admin.post('/api/products', { name: 'Vidrio templado', kind: 'accesorio', stock: 10, price: 50, cost: 10 })).json;
  const sale = (await admin.post('/api/sales', { items: [{ product_id: p.id, qty: 3 }], method: 'Efectivo' })).json;
  assert.equal(sale.total, 150);
  assert.equal(await stockOf(p.id), 7);
  await admin.del(`/api/sales/${sale.id}`);
  assert.equal(await stockOf(p.id), 10);
});

test('permisos: el técnico no ve caja ni finanzas', async () => {
  await admin.post('/api/users', { name: 'Tito', username: 'tito', password: 'clave-tecnico-1', role: 'tecnico' });
  const t = app.client();
  assert.equal((await t.post('/api/auth/login', { username: 'tito', password: 'clave-tecnico-1' })).status, 200);
  assert.equal((await t.get('/api/cash')).status, 403);
  assert.equal((await t.get('/api/reports')).status, 403);
  assert.equal((await t.get('/api/orders')).status, 200);
});

test('fotos privadas: no se ven sin sesión; las públicas sí', async () => {
  const o = (await admin.post('/api/orders', { customer: { name: 'Carla' }, brand: 'Moto', model: 'G24', problem: 'x' })).json;
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  await admin.post(`/api/orders/${o.id}/photos`, { data: png, public: false });
  await admin.post(`/api/orders/${o.id}/photos`, { data: png, public: true });
  const photos = (await admin.get(`/api/orders/${o.id}`)).json.photos;
  const anon = app.client();
  const priv = photos.find((p) => !p.public); const pub = photos.find((p) => p.public);
  assert.equal((await anon.get(`/uploads/${priv.filename}`)).status, 404);
  assert.equal((await anon.get(`/uploads/${pub.filename}`)).status, 200);
  assert.equal((await admin.get(`/uploads/${priv.filename}`)).status, 200);
});
