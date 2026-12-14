// Lista de precios: cálculo automático repuesto + envío + mano de obra %, con redondeo hacia arriba.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, setupUsers, findKeys } from './helpers.js';
import { calcPrice } from '../src/pricing.js';

test('ejemplo del negocio: 15.000 + 4.000 de envío, mano de obra 100 % → 38.000 → 40.000', () => {
  assert.deepEqual(calcPrice({ part: 15000, shipping: 4000, pct: 100, step: 5000 }), { base: 19000, labor: 19000, subtotal: 38000, price: 40000 });
  assert.equal(calcPrice({ part: 15000, shipping: 4000, pct: 100, step: 10000 }).price, 40000);
  assert.equal(calcPrice({ part: 16000, shipping: 4000, pct: 100, step: 5000 }).price, 40000); // exacto: no sube
  assert.equal(calcPrice({ part: 16001, shipping: 4000, pct: 100, step: 5000 }).price, 45000); // siempre hacia arriba
  assert.equal(calcPrice({ part: 10000, shipping: 0, pct: 80, step: 0 }).price, 18000);
  assert.equal(calcPrice({ part: 10000.5, shipping: 0, pct: 100, step: 0 }).price, 20001);
});

describe('API de precios', () => {
  let srv; let u; let sid; let mid;
  before(async () => {
    srv = await startServer(); u = await setupUsers(srv.base);
    await u.admin.ok('PUT', '/api/settings', { shipping_cost: 4000, labor_pct: 100, price_round_step: 5000 });
    sid = (await u.admin.ok('GET', '/api/catalog/services'))[0].id;
    mid = (await u.admin.ok('POST', '/api/catalog/models', { brand: 'Samsung', model: 'A15' })).id;
  });
  after(() => srv.stop());

  test('alta con costo de repuesto: el servidor calcula el precio con los valores generales', async () => {
    const r = await u.admin.ok('POST', '/api/catalog/prices', { model_id: mid, service_id: sid, variant: 'OLED', part_cost: 15000 });
    assert.equal(r.price, 40000);
    const p = (await u.admin.ok('GET', `/api/catalog/prices?model_id=${mid}`))[0];
    assert.equal(p.price, 40000); assert.equal(p.part_cost, 15000); assert.equal(p.shipping_cost, null); assert.equal(p.labor_pct, null);
  });
  test('porcentaje propio por precio y recálculo masivo al cambiar el porcentaje general', async () => {
    const p = (await u.admin.ok('GET', `/api/catalog/prices?model_id=${mid}`))[0];
    assert.equal((await u.admin.ok('PUT', `/api/catalog/prices/${p.id}`, { part_cost: 15000, labor_pct: 50 })).price, 30000); // 19.000 + 9.500 = 28.500 → 30.000
    await u.admin.ok('POST', '/api/catalog/prices', { model_id: mid, service_id: sid, variant: 'Incell', part_cost: 8000 }); // 12.000×2 = 24.000 → 25.000
    await u.admin.ok('PUT', '/api/settings', { labor_pct: 120 });
    const r = await u.admin.ok('POST', '/api/catalog/prices/recalc', {});
    assert.equal(r.updated, 2);
    const rows = await u.admin.ok('GET', `/api/catalog/prices?model_id=${mid}`);
    assert.equal(rows.find((x) => x.variant === 'OLED').price, 30000); // tiene 50 % propio: no cambia
    assert.equal(rows.find((x) => x.variant === 'Incell').price, 30000); // 12.000 + 14.400 = 26.400 → 30.000
    await u.admin.ok('POST', '/api/catalog/prices/recalc', { labor_pct: 100, part_pct: 10 }); // fija 100 % y repuestos +10 %
    const r2 = await u.admin.ok('GET', `/api/catalog/prices?model_id=${mid}`);
    assert.equal(r2.find((x) => x.variant === 'OLED').part_cost, 16500); assert.equal(r2.find((x) => x.variant === 'OLED').price, 45000); // (16.500+4.000)×2 = 41.000 → 45.000
  });
  test('escribir un precio a mano lo vuelve manual; el ajuste masivo % no toca los automáticos', async () => {
    const rows = await u.admin.ok('GET', `/api/catalog/prices?model_id=${mid}`);
    const inc = rows.find((x) => x.variant === 'Incell');
    await u.admin.ok('PUT', `/api/catalog/prices/${inc.id}`, { price: 27000 });
    const after1 = (await u.admin.ok('GET', `/api/catalog/prices?model_id=${mid}`)).find((x) => x.id === inc.id);
    assert.equal(after1.price, 27000); assert.equal(after1.part_cost, null);
    await u.admin.ok('POST', '/api/catalog/prices/adjust', { percent: 10 });
    const after2 = await u.admin.ok('GET', `/api/catalog/prices?model_id=${mid}`);
    assert.equal(after2.find((x) => x.id === inc.id).price, 29700);
    assert.equal(after2.find((x) => x.variant === 'OLED').price, 45000);
  });
  test('técnico y mostrador ven el precio pero no el costo del repuesto, el envío ni el porcentaje', async () => {
    for (const who of [u.tecnico, u.mostrador]) {
      const rows = await who.ok('GET', `/api/catalog/prices?model_id=${mid}`);
      assert.ok(rows.length >= 2 && rows.every((x) => x.price > 0));
      assert.deepEqual(findKeys(rows, ['part_cost', 'shipping_cost', 'labor_pct', 'product_cost']), []);
      assert.equal((await who.get('/api/catalog/pricing')).status, 403);
      assert.equal((await who.post('/api/catalog/prices/recalc', {})).status, 403);
    }
  });
  test('valores inválidos se rechazan', async () => {
    assert.equal((await u.admin.post('/api/catalog/prices', { model_id: mid, service_id: sid, part_cost: -5 })).status, 400);
    assert.equal((await u.admin.post('/api/catalog/prices/recalc', { labor_pct: 5000 })).status, 400);
  });
});
