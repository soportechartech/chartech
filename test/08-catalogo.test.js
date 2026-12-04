// Catálogo de marcas y modelos: búsqueda rápida, códigos de modelo, agregar/ocultar, ranking por uso,
// reconocimiento por IMEI, tipo de equipo en órdenes con su checklist, y migración desde una base 1.1.0.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, setupUsers, Client, APP_DIR } from './helpers.js';

describe('catálogo de equipos', () => {
  let srv; let u;
  before(async () => { srv = await startServer(); u = await setupUsers(srv.base); });
  after(async () => { await srv.stop(); });

  test('viene cargado, sin Apple, con celulares, tablets, notebooks y PC', async () => {
    const brands = await u.tecnico.ok('GET', '/api/catalog/device-brands?type=celular');
    const names = brands.map((b) => b.brand);
    for (const b of ['Samsung', 'Motorola', 'Xiaomi']) assert.ok(names.includes(b), `falta ${b}`);
    assert.equal(names[0], 'Samsung', 'Samsung debería salir primero en Latinoamérica');
    assert.ok(!names.some((b) => /apple|iphone/i.test(b)));
    for (const t of ['tablet', 'notebook', 'pc']) {
      const bs = await u.tecnico.ok('GET', `/api/catalog/device-brands?type=${t}`);
      assert.ok(bs.length > 0, `sin marcas para ${t}`); assert.ok(!bs.some((b) => /apple/i.test(b.brand)));
    }
    const all = await u.tecnico.ok('GET', '/api/catalog/devices?limit=2000&q=iphone');
    assert.equal(all.length, 0);
  });

  test('"a15" encuentra el Samsung Galaxy A15 primero, y también por código SM-A155M', async () => {
    const r = await u.mostrador.ok('GET', '/api/catalog/devices?q=a15&type=celular&limit=5');
    assert.equal(`${r[0].brand} ${r[0].model}`, 'Samsung Galaxy A15');
    const c = await u.mostrador.ok('GET', '/api/catalog/devices?q=SM-A155M');
    assert.ok(c.some((d) => d.model === 'Galaxy A15'));
    const m = await u.mostrador.ok('GET', '/api/catalog/devices?q=g24&brand=Motorola');
    assert.ok(m.length && m.every((d) => d.brand === 'Motorola'));
    assert.ok(m.some((d) => /G24/.test(d.model)));
  });

  test('cualquier usuario agrega un modelo que falta; solo configuración edita y oculta/borra', async () => {
    const d = await u.tecnico.ok('POST', '/api/catalog/devices', { type: 'celular', brand: 'Marca Rara', model: 'X1 Pro' });
    assert.equal(d.source, 'usuario');
    assert.ok((await u.tecnico.ok('GET', '/api/catalog/devices?q=x1 pro')).some((x) => x.id === d.id));
    assert.equal((await u.tecnico.req('DELETE', `/api/catalog/devices/${d.id}`)).status, 403);
    // de fábrica: se oculta, no se borra
    const base = (await u.admin.ok('GET', '/api/catalog/devices?q=galaxy a05s'))[0];
    await u.admin.ok('DELETE', `/api/catalog/devices/${base.id}`);
    assert.ok(!(await u.admin.ok('GET', '/api/catalog/devices?q=galaxy a05s')).some((x) => x.id === base.id));
    assert.ok((await u.admin.ok('GET', '/api/catalog/devices?q=galaxy a05s&hidden=1')).find((x) => x.id === base.id).hidden);
    await u.admin.ok('PUT', `/api/catalog/devices/${base.id}`, { hidden: 0 });
    // propio: se borra
    await u.admin.ok('DELETE', `/api/catalog/devices/${d.id}`);
    assert.equal((await u.admin.ok('GET', '/api/catalog/devices?q=x1 pro&hidden=1')).length, 0);
    // renombrar uno de fábrica deja una copia propia y oculta el original
    const g = (await u.admin.ok('GET', '/api/catalog/devices?q=galaxy a01 core'))[0];
    const ren = await u.admin.ok('PUT', `/api/catalog/devices/${g.id}`, { model: 'Galaxy A01 Core (Dual)' });
    assert.equal(ren.source, 'usuario'); assert.notEqual(ren.id, g.id);
  });

  test('los modelos más usados en el taller suben en la lista', async () => {
    const q = '/api/catalog/devices?q=galaxy a3&type=celular&limit=30';
    const before = await u.mostrador.ok('GET', q);
    const last = before[before.length - 1];
    for (let i = 0; i < 3; i++) await u.mostrador.ok('POST', '/api/catalog/devices/use', { type: 'celular', brand: last.brand, model: last.model });
    const after_ = await u.mostrador.ok('GET', q);
    const pos = after_.findIndex((d) => d.model === last.model);
    assert.ok(pos >= 0 && pos < before.length - 1, `debería subir (quedó en ${pos})`);
    assert.ok(after_.slice(pos + 1).every((d) => (d.uses || 0) < 3));
  });

  test('orden con tipo de equipo; el modelo nuevo y su IMEI quedan aprendidos', async () => {
    const o = await u.mostrador.ok('POST', '/api/orders', { customer: { name: 'Nora Notebook' }, device_type: 'notebook', brand: 'Lenovo', model: 'IdeaPad Slim 3 Test', imei: 'PF3XYZ12', problem: 'No enciende' });
    const got = await u.mostrador.ok('GET', `/api/orders/${o.id}`);
    assert.equal(got.device_type, 'notebook');
    assert.ok((await u.mostrador.ok('GET', '/api/catalog/devices?type=notebook&q=slim 3 test')).length === 1, 'el modelo nuevo se agrega al catálogo');
    // tipo inválido → celular
    const o2 = await u.mostrador.ok('POST', '/api/orders', { customer: { name: 'Pepe' }, device_type: 'heladera', brand: 'Samsung', model: 'Galaxy A15', imei: '352345678901234', problem: 'Pantalla rota' });
    assert.equal((await u.mostrador.ok('GET', `/api/orders/${o2.id}`)).device_type, 'celular');
    // otro IMEI del mismo modelo (mismo TAC = primeros 8 dígitos) → se reconoce el modelo
    const r = await u.mostrador.ok('GET', '/api/catalog/imei/352345679999999');
    assert.equal(r.brand, 'Samsung'); assert.equal(r.model, 'Galaxy A15');
    assert.deepEqual(await u.mostrador.ok('GET', '/api/catalog/imei/111111119999999'), {});
    // editar el tipo desde el detalle
    await u.mostrador.ok('PUT', `/api/orders/${o2.id}`, { device_type: 'tablet' });
    assert.equal((await u.mostrador.ok('GET', `/api/orders/${o2.id}`)).device_type, 'tablet');
  });

  test('checklists por tipo y listas rápidas personalizables', async () => {
    const me = await u.tecnico.ok('GET', '/api/auth/me');
    assert.ok(me.settings.checklist_items_notebook.includes('Teclado'));
    assert.ok(me.settings.checklist_items.includes('Huella / desbloqueo facial'));
    assert.ok(!me.settings.checklist_items.some((x) => /face id/i.test(x)));
    const qk = await u.tecnico.ok('GET', '/api/catalog/device-quick');
    assert.ok(qk.problems.celular.length && qk.accessories.notebook.length && qk.colors.length);
    await u.admin.ok('PUT', '/api/settings', { quick_problems_celular: ['Mojado', 'No carga'] });
    assert.deepEqual((await u.tecnico.ok('GET', '/api/catalog/device-quick')).problems.celular, ['Mojado', 'No carga']);
  });

  test('repuestos: búsqueda por palabras y primero los compatibles con el modelo de la orden', async () => {
    await u.admin.ok('POST', '/api/products', { kind: 'repuesto', name: 'Módulo genérico', compatible: 'Motorola Moto G24', stock: 1 });
    await u.admin.ok('POST', '/api/products', { kind: 'repuesto', name: 'Módulo OLED', compatible: 'Samsung Galaxy A15, Samsung Galaxy A15 5G', stock: 1 });
    const r = await u.admin.ok('GET', '/api/products?kind=repuesto&q=modulo a15');
    assert.deepEqual(r.map((p) => p.name), ['Módulo OLED']);
    const f = await u.admin.ok('GET', '/api/products?kind=repuesto&for=Galaxy A15');
    assert.equal(f[0].name, 'Módulo OLED');
  });
});

test('una base 1.1.0 pasa sus modelos al catálogo, las órdenes quedan como celular y el checklist sin Face ID', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-cat-'));
  fs.copyFileSync(path.join(APP_DIR, 'test', 'fixtures', 'chartech-1.1.0.db'), path.join(dir, 'chartech.db'));
  const srv = await startServer({ dataDir: dir });
  try {
    const admin = new Client(srv.base);
    await admin.ok('POST', '/api/auth/login', { username: 'admin', password: 'admin123' });
    assert.equal((await admin.ok('GET', '/api/orders/1')).device_type, 'celular');
    const a15 = (await admin.ok('GET', '/api/catalog/devices?q=galaxy a15&brand=Samsung')).find((d) => d.model === 'Galaxy A15');
    assert.equal(a15.source, 'base', 'si coincide con uno de fábrica queda como de fábrica (con su código de modelo)');
    assert.match(a15.aliases || '', /SM-A155M/);
    const s = await admin.ok('GET', '/api/settings');
    assert.ok(s.checklist_items.includes('Huella / desbloqueo facial')); assert.ok(!s.checklist_items.includes('Face ID / Huella'));
  } finally { await srv.stop(); }
  const d = new DatabaseSync(path.join(dir, 'chartech.db'), { readOnly: true });
  assert.ok(d.prepare("SELECT COUNT(*) n FROM device_catalog WHERE source='base'").get().n > 500);
  d.close();
});
