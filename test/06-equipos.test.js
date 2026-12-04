// Equipos en venta: ingreso, libro de costos, permisos, reservas, venta atómica con caja, ficha pública y reporte.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, setupUsers, Client, findKeys } from './helpers.js';
import { feeCalc } from '../src/api/devices.js';

const COSTS = ['purchase_cost', 'total_cost', 'profit', 'margin', 'cost', 'unit_cost', 'fee_absorbed', 'pending_costs'];

test('recargo y comisión: la paga el cliente salvo promo', () => {
  assert.deepEqual(feeCalc(100000, 10, false), { pct: 10, surcharge: 11112, total: 111112, commission: 11111.2, absorbed: 0 });
  assert.deepEqual(feeCalc(100000, 10, true), { pct: 10, surcharge: 0, total: 100000, commission: 10000, absorbed: 10000 });
  assert.equal(feeCalc(100000, 0, false).surcharge, 0);
});

describe('equipos en venta', () => {
  let srv; let u; let db; let ana; let beto; let part; let dev;
  const cash = (devId) => db.prepare('SELECT type, category, method, amount FROM cash_movements WHERE device_id=? ORDER BY id').all(devId).map((r) => ({ ...r }));
  before(async () => {
    srv = await startServer(); u = await setupUsers(srv.base);
    db = new DatabaseSync(path.join(srv.dataDir, 'chartech.db'), { readOnly: true });
    ana = (await u.admin.ok('POST', '/api/customers', { name: 'Ana Compradora', phone: '3511111111' })).id;
    beto = (await u.admin.ok('POST', '/api/customers', { name: 'Beto Vendedor', phone: '3512222222' })).id;
    part = (await u.admin.ok('POST', '/api/products', { kind: 'repuesto', name: 'Batería A15', cost: 8000, price: 20000, stock: 2 })).id;
    await u.admin.ok('PUT', '/api/settings', { payment_fees: { 'Tarjeta de crédito': 10 } });
  });
  after(async () => { db.close(); await srv.stop(); });

  test('solo el administrador ingresa equipos; recibe código CTE y la compra pagada va a caja', async () => {
    assert.equal((await u.tecnico.post('/api/devices', { brand: 'Samsung', model: 'A15', purchase_cost: 1 })).status, 403);
    assert.equal((await u.mostrador.post('/api/devices', { brand: 'Samsung', model: 'A15', purchase_cost: 1 })).status, 403);
    const r = await u.admin.ok('POST', '/api/devices', { type: 'celular', condition: 'usado', brand: 'Samsung', model: 'A15', storage: '128 GB', imei: '356789012345671', price: 150000,
      origin: 'particular', seller: { name: 'Carlos Particular', dni: '30.111.222', phone: '3513333333' }, purchase_cost: 90000, paid_now: true, pay_method: 'Efectivo' });
    dev = r.id; assert.match(r.code, /^CTE\d{6}$/);
    assert.deepEqual(cash(dev), [{ type: 'egreso', category: 'Compra de equipos', method: 'Efectivo', amount: 90000 }]);
    const d = await u.admin.ok('GET', `/api/devices/${dev}`);
    assert.equal(d.purchase_cost, 90000); assert.equal(d.profit, 60000); assert.equal(d.status, 'preparacion');
    // el vendedor particular va a la agenda de Vendedores, NO a Clientes
    assert.equal(d.seller_name, 'Carlos Particular'); assert.equal(d.seller.dni, '30111222');
    assert.equal(db.prepare("SELECT COUNT(*) n FROM customers WHERE name='Carlos Particular'").get().n, 0);
  });
  test('vendedores: agenda aparte, reutilizable por id o DNI, solo el nombre es obligatorio; permuta exige cliente', async () => {
    const list = await u.admin.ok('GET', '/api/sellers?q=30111');
    assert.equal(list.length, 1); assert.equal(list[0].devices_count, 1);
    const sid = list[0].id;
    assert.equal((await u.admin.post('/api/sellers', { dni: '1' })).status, 400);
    const solo = await u.admin.ok('POST', '/api/sellers', { name: 'Solo Nombre' }); assert.ok(solo.id);
    const again = await u.admin.ok('POST', '/api/sellers', { name: 'Otro nombre', dni: '30111222' }); assert.equal(again.id, sid, 'mismo DNI = mismo vendedor');
    const r2 = await u.admin.ok('POST', '/api/devices', { brand: 'Motorola', model: 'Moto G24', origin: 'particular', seller_id: sid, purchase_cost: 0 });
    assert.equal((await u.admin.ok('GET', `/api/sellers/${sid}`)).devices.length, 2);
    assert.equal((await u.admin.del(`/api/sellers/${sid}`)).status, 400, 'no se borra si tiene equipos');
    assert.equal((await u.admin.ok('DELETE', `/api/sellers/${solo.id}`)).ok, true);
    assert.equal((await u.admin.post('/api/devices', { brand: 'X', model: 'Y', origin: 'permuta' })).status, 400);
    const p = await u.admin.ok('POST', '/api/devices', { brand: 'Xiaomi', model: 'Redmi 13C', origin: 'permuta', seller_customer_id: beto, purchase_cost: 0 });
    assert.equal((await u.admin.ok('GET', `/api/devices/${p.id}`)).seller_name, 'Beto Vendedor');
    assert.equal((await u.mostrador.get('/api/sellers')).status, 403); assert.equal((await u.tecnico.get('/api/sellers')).status, 403);
    // se borran para no alterar las cuentas de las pruebas siguientes
    for (const id of [r2.id, p.id]) await u.admin.ok('POST', `/api/devices/${id}/status`, { status: 'baja' });
  });
  test('IMEI repetido entre equipos no vendidos se rechaza; particular sin cliente se rechaza', async () => {
    assert.equal((await u.admin.post('/api/devices', { brand: 'X', model: 'Y', imei: '356789012345671' })).status, 409);
    assert.equal((await u.admin.post('/api/devices', { brand: 'X', model: 'Y', origin: 'particular' })).status, 400);
  });
  test('técnico: usa repuesto del stock y carga trabajos sin ver costos; el admin los valoriza y puede anular', async () => {
    await u.tecnico.ok('POST', `/api/devices/${dev}/costs`, { kind: 'repuesto', product_id: part, qty: 1 });
    assert.equal(db.prepare('SELECT stock FROM products WHERE id=?').get(part).stock, 1);
    assert.equal(db.prepare("SELECT type FROM stock_movements WHERE product_id=? ORDER BY id DESC").get(part).type, 'uso_equipo');
    await u.tecnico.ok('POST', `/api/devices/${dev}/costs`, { kind: 'mano_obra', description: 'Cambio de batería y limpieza', amount: 999999 });
    const t = await u.tecnico.ok('GET', `/api/devices/${dev}`);
    assert.equal(t.costs.length, 3); assert.deepEqual(findKeys(t, COSTS), []);
    assert.equal(t.seller_name, '(particular)');
    const a = await u.admin.ok('GET', `/api/devices/${dev}`);
    const labor = a.costs.find((c) => c.kind === 'mano_obra');
    assert.equal(labor.cost, null, 'el técnico no puede fijar importes'); assert.equal(a.pending_costs, 1);
    await u.admin.ok('PUT', `/api/devices/${dev}/costs/${labor.id}`, { amount: 5000 });
    const rep = a.costs.find((c) => c.kind === 'repuesto');
    assert.equal(rep.cost, 8000);
    assert.equal((await u.tecnico.post(`/api/devices/${dev}/costs/${rep.id}/void`, {})).status, 403);
    await u.admin.ok('POST', `/api/devices/${dev}/costs/${rep.id}/void`, { reason: 'prueba' });
    assert.equal(db.prepare('SELECT stock FROM products WHERE id=?').get(part).stock, 2, 'el repuesto vuelve al stock');
    await u.tecnico.ok('POST', `/api/devices/${dev}/costs`, { kind: 'repuesto', product_id: part, qty: 1 });
    assert.equal((await u.tecnico.post(`/api/devices/${dev}/costs`, { kind: 'repuesto', product_id: part, qty: 5 })).status, 400);
    const b = await u.admin.ok('GET', `/api/devices/${dev}`);
    assert.equal(b.total_cost, 90000 + 8000 + 5000); assert.equal(b.profit, 150000 - 103000);
  });
  test('mostrador ve la lista sin costos y no puede editar', async () => {
    const list = await u.mostrador.ok('GET', '/api/devices');
    assert.equal(list.length, 1); assert.deepEqual(findKeys(list, COSTS), []);
    assert.equal((await u.mostrador.put(`/api/devices/${dev}`, { price: 1 })).status, 403);
  });
  test('reserva con seña, venta a otro cliente bloqueada, venta con tarjeta con recargo e idempotencia', async () => {
    assert.equal((await u.mostrador.post(`/api/devices/${dev}/reserve`, { customer_id: ana, deposit: 20000 })).status, 409, 'en preparación no se reserva');
    await u.admin.ok('POST', `/api/devices/${dev}/status`, { status: 'disponible' });
    await u.mostrador.ok('POST', `/api/devices/${dev}/reserve`, { customer_id: ana, deposit: 20000, method: 'Efectivo' });
    assert.equal((await u.mostrador.post(`/api/devices/${dev}/reserve`, { customer_id: beto })).status, 409);
    assert.equal((await u.mostrador.post(`/api/devices/${dev}/sell`, { customer_id: beto, method: 'Efectivo' })).status, 409);
    const key = 'venta-prueba-1';
    const s = await u.mostrador.ok('POST', `/api/devices/${dev}/sell`, { customer_id: ana, method: 'Tarjeta de crédito', idempotency_key: key });
    assert.equal(s.surcharge, 16667); assert.equal(s.total, 166667); assert.equal(s.deposit, 20000); assert.equal(s.warranty_days, 90);
    const again = await u.mostrador.ok('POST', `/api/devices/${dev}/sell`, { customer_id: ana, method: 'Tarjeta de crédito', idempotency_key: key });
    assert.equal(again.sale_id, s.sale_id); assert.equal(again.repeated, true);
    assert.equal((await u.mostrador.post(`/api/devices/${dev}/sell`, { customer_id: ana, method: 'Efectivo' })).status, 409);
    assert.deepEqual(cash(dev), [
      { type: 'egreso', category: 'Compra de equipos', method: 'Efectivo', amount: 90000 },
      { type: 'ingreso', category: 'Señas de equipos', method: 'Efectivo', amount: 20000 },
      { type: 'ingreso', category: 'Venta de equipos', method: 'Tarjeta de crédito', amount: 146667 },
      { type: 'egreso', category: 'Comisiones de medios de pago', method: 'Tarjeta de crédito', amount: 16666.7 },
    ]);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM sales WHERE idem_key=?').get(key).n, 1);
    const d = await u.admin.ok('GET', `/api/devices/${dev}`);
    assert.equal(d.status, 'vendido'); assert.equal(d.customer_name, 'Ana Compradora'); assert.ok(d.warranty_until); assert.equal(d.profit, 47000);
  });
  test('promo: sin recargo, la comisión se descuenta de la ganancia', async () => {
    const { id } = await u.admin.ok('POST', '/api/devices', { brand: 'Motorola', model: 'G54', condition: 'nuevo', price: 200000, purchase_cost: 150000, status: 'disponible' });
    const s = await u.mostrador.ok('POST', `/api/devices/${id}/sell`, { customer_id: beto, method: 'Tarjeta de crédito', promo: true });
    assert.equal(s.total, 200000); assert.equal(s.surcharge, 0); assert.equal(s.warranty_days, 180);
    assert.equal((await u.admin.ok('GET', `/api/devices/${id}`)).profit, 30000);
  });
  test('equipo abandonado: se vincula a la orden una sola vez, costo 0', async () => {
    const o = await u.admin.ok('POST', '/api/orders', { customer_id: beto, brand: 'iPhone', model: '11', problem: 'No enciende' });
    const r = await u.admin.ok('POST', '/api/devices', { brand: 'iPhone', model: '11', origin: 'abandonado', order_id: o.code });
    const d = await u.admin.ok('GET', `/api/devices/${r.id}`);
    assert.equal(d.order_code, o.code); assert.equal(d.purchase_cost, 0);
    assert.equal((await u.admin.post('/api/devices', { brand: 'iPhone', model: '11', origin: 'abandonado', order_id: o.id })).status, 409);
  });
  test('ficha pública: fotos y precio sin IMEI ni costos; en preparación no se publica', async () => {
    const { id } = await u.admin.ok('POST', '/api/devices', { brand: 'Lenovo', model: 'IdeaPad 3', type: 'notebook', imei: '', serial: 'PF2ABC12', price: 450000, purchase_cost: 300000, specs: { cpu: 'Ryzen 5 5500U', screen: '15,6"' } });
    const png = 'data:image/png;base64,' + Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString('base64');
    await u.tecnico.ok('POST', `/api/devices/${id}/photos`, { data: png });
    assert.equal((await u.admin.post(`/api/devices/${id}/photos`, { data: 'data:image/png;base64,' + Buffer.from('<svg>').toString('base64') })).status, 400);
    const d = await u.admin.ok('GET', `/api/devices/${id}`);
    const anon = new Client(srv.base);
    assert.equal((await anon.get(`/e/${d.public_token}`)).status, 404);
    await u.admin.ok('POST', `/api/devices/${id}/status`, { status: 'disponible' });
    const p = await anon.get(`/e/${d.public_token}`);
    assert.equal(p.status, 200);
    assert.match(p.data, /Ryzen 5 5500U/); assert.match(p.data, /450\.000/); assert.match(p.data, /og:image/);
    assert.doesNotMatch(p.data, /300\.000|PF2ABC12|356789/);
    const sold = await u.admin.ok('GET', `/api/devices/${dev}`);
    const ps = await anon.get(`/e/${sold.public_token}`);
    assert.match(ps.data, /Vendido/); assert.doesNotMatch(ps.data, /356789012345671/);
  });
  test('comprobante: requiere sesión y muestra IMEI completo y garantía', async () => {
    assert.equal((await new Client(srv.base).get(`/imprimir/equipo/${dev}`)).status, 302);
    const r = await u.mostrador.get(`/imprimir/equipo/${dev}`);
    assert.equal(r.status, 200); assert.match(r.data, /356789012345671/); assert.match(r.data, /90 días/); assert.match(r.data, /Ana Compradora/);
  });
  test('escaneo encuentra el equipo por código CTE e IMEI', async () => {
    const d = await u.admin.ok('GET', `/api/devices/${dev}`);
    assert.equal((await u.mostrador.ok('GET', `/api/scan?code=${d.code}`)).matches[0].type, 'device');
    assert.equal((await u.tecnico.ok('GET', '/api/scan?code=356789012345671')).matches[0].id, dev);
  });
  test('reporte de equipos solo para el administrador', async () => {
    assert.equal((await u.mostrador.get('/api/devices/report')).status, 403);
    assert.equal((await u.tecnico.get('/api/devices/report')).status, 403);
    const r = await u.admin.ok('GET', '/api/devices/report');
    assert.equal(r.sold.count, 2); assert.equal(r.sold.profit, 77000); assert.equal(r.sold.fees_absorbed, 20000);
    assert.equal(r.stock.count, 2);
  });
});
