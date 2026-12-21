// Pruebas de integración — Fase 2 (Operación diaria profesional · v1.3.0):
// Arqueo/cierre de caja, historial de ventas con filtros, tickets térmicos (58/80 mm),
// etiquetas adhesivas (50x25 / 60x40 mm), respaldo completo ZIP (DB + fotos),
// restauración en 1 clic (desde lista y subiendo archivo) y paginación real.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, setupUsers } from './helpers.js';
import { createZip, extractZip } from '../src/zip.js';

const PNG_1X1_BUF = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const PNG_1X1_DATA = `data:image/png;base64,${PNG_1X1_BUF.toString('base64')}`;

test('zip.js: compresión/descompresión STORE y DEFLATE + validación de rutas seguras', () => {
  const bigText = Buffer.from('CharTech respaldo de prueba '.repeat(200), 'utf8');
  const buf = createZip([
    { name: 'chartech.db', data: bigText, compress: true },
    { name: 'uploads/foto.png', data: PNG_1X1_BUF, compress: false },
  ]);
  const out = extractZip(buf);
  assert.equal(out.length, 2);
  assert.equal(out[0].name, 'chartech.db');
  assert.deepEqual(out[0].data, bigText);
  assert.equal(out[1].name, 'uploads/foto.png');
  assert.deepEqual(out[1].data, PNG_1X1_BUF);

  assert.throws(() => createZip([{ name: '../evil.txt', data: Buffer.from('x') }]), /Nombre inválido/);
  assert.throws(() => extractZip(Buffer.from('no es un zip')), /inválido/i);
});

describe('operación diaria profesional (Fase 2 · v1.3.0)', () => {
  let srv; let u; let db;
  before(async () => {
    srv = await startServer();
    u = await setupUsers(srv.base);
    db = new DatabaseSync(path.join(srv.dataDir, 'chartech.db'), { readOnly: true });
  });
  after(async () => { db.close(); await srv.stop(); });

  test('arqueo y cierre de caja: cálculo esperado/diferencia, unicidad diaria, permisos e impresión', async () => {
    await u.mostrador.ok('POST', '/api/cash', { type: 'ingreso', amount: 25000, method: 'Efectivo', category: 'Otros ingresos', description: 'Cobro 1' });
    await u.mostrador.ok('POST', '/api/cash', { type: 'egreso', amount: 5000, method: 'Efectivo', category: 'Otros gastos', description: 'Insumos' });
    await u.mostrador.ok('POST', '/api/cash', { type: 'ingreso', amount: 40000, method: 'Transferencia', category: 'Reparaciones', description: 'Transf' });

    // Técnico no puede ver ni cerrar caja
    assert.equal((await u.tecnico.get('/api/cash/closures')).status, 403);

    const prev1 = await u.mostrador.ok('GET', '/api/cash/closures');
    assert.equal(prev1.preview.cash_ingresos, 25000);
    assert.equal(prev1.preview.cash_egresos, 5000);
    assert.equal(prev1.preview.expected_cash, 20000);
    assert.equal(prev1.preview.by_method.Transferencia.ingresos, 40000);

    // Mostrador cierra caja con saldo inicial 10.000 y contado 29.500 (esperado 30.000 -> faltante -500)
    const cl = await u.mostrador.ok('POST', '/api/cash/closures', { opening_balance: 10000, counted_cash: 29500, note: 'Faltaron $500 de cambio' });
    assert.equal(cl.expected_cash, 30000);
    assert.equal(cl.difference, -500);

    // Doble cierre el mismo día bloqueado
    assert.equal((await u.mostrador.post('/api/cash/closures', { opening_balance: 10000, counted_cash: 30000 })).status, 400);
    // Fecha futura bloqueada
    assert.equal((await u.admin.post('/api/cash/closures', { date: '2099-01-01', opening_balance: 0, counted_cash: 0 })).status, 400);

    // Comprobante de arqueo imprimible
    const pr = await u.mostrador.get(`/imprimir/arqueo/${cl.id}`);
    assert.equal(pr.status, 200);
    assert.match(pr.data, /ARQUEO Y CIERRE DE CAJA/);
    assert.match(pr.data, /Faltante/);
    assert.equal((await u.tecnico.get(`/imprimir/arqueo/${cl.id}`)).status, 403);

    // Solo admin puede borrar un cierre para rehacerlo
    assert.equal((await u.mostrador.del(`/api/cash/closures/${cl.id}`)).status, 403);
    await u.admin.ok('DELETE', `/api/cash/closures/${cl.id}`);
    assert.equal((await u.admin.ok('GET', '/api/cash/closures')).preview.closed, null);
  });

  test('historial completo de ventas con filtros (mostrador vs equipos, medio, búsqueda) y detalle + ticket térmico', async () => {
    const prod = await u.admin.ok('POST', '/api/products', { kind: 'accesorio', name: 'Vidrio 9D Historial', cost: 800, price: 3500, stock: 20 });
    const cust = await u.admin.ok('POST', '/api/customers', { name: 'Lucía Compradora' });
    const sAcc = await u.mostrador.ok('POST', '/api/sales', { items: [{ product_id: prod.id, qty: 2 }], method: 'Efectivo', customer_id: cust.id });

    const dev = await u.admin.ok('POST', '/api/devices', { brand: 'Motorola', model: 'G85 Hist', price: 350000, status: 'disponible' });
    const sDev = await u.mostrador.ok('POST', `/api/devices/${dev.id}/sell`, { customer_id: cust.id, method: 'Transferencia' });

    const onlyAcc = await u.mostrador.ok('GET', '/api/sales?paged=1&kind=accesorios');
    assert.ok(onlyAcc.rows.some((x) => x.id === sAcc.id));
    assert.ok(!onlyAcc.rows.some((x) => x.id === sDev.sale_id));

    const onlyDev = await u.mostrador.ok('GET', '/api/sales?paged=1&kind=equipos&method=Transferencia');
    assert.ok(onlyDev.rows.some((x) => x.id === sDev.sale_id && x.device_id === dev.id));
    assert.ok(!onlyDev.rows.some((x) => x.id === sAcc.id));

    const det = await u.mostrador.ok('GET', `/api/sales/${sAcc.id}`);
    assert.equal(det.items.length, 1);
    assert.equal(det.items[0].description, 'Vidrio 9D Historial');

    // Ticket térmico de venta (58 y 80 mm) + RBAC técnico
    const t80 = await u.mostrador.get(`/imprimir/venta/${sAcc.id}?w=80`);
    assert.equal(t80.status, 200);
    assert.match(t80.data, /COMPROBANTE DE VENTA/);
    assert.match(t80.data, /Vidrio 9D Historial/);
    assert.equal((await u.tecnico.get(`/imprimir/venta/${sAcc.id}`)).status, 403);
  });

  test('impresión térmica de órdenes (58/80 mm) y etiquetas adhesivas (50x25 / 60x40 mm) para órdenes y equipos', async () => {
    const cust = await u.admin.ok('POST', '/api/customers', { name: 'Marcos Ticket', phone: '1155559999' });
    const o = await u.mostrador.ok('POST', '/api/orders', {
      customer_id: cust.id, brand: 'Samsung', model: 'Galaxy A55', problem: 'No carga',
      items: [{ kind: 'servicio', description: 'Cambio pin', unit_price: 25000 }],
    });

    const t58 = await u.tecnico.get(`/imprimir/ticket/orden/${o.id}?w=58`);
    assert.equal(t58.status, 200);
    assert.match(t58.data, /size:58mm auto/);
    assert.match(t58.data, new RegExp(o.code));
    assert.match(t58.data, /<svg/); // QR incluido

    const lblOrd50 = await u.tecnico.get(`/imprimir/etiqueta/orden/${o.id}?size=50x25`);
    assert.equal(lblOrd50.status, 200);
    assert.match(lblOrd50.data, /size:50mm 25mm/);
    assert.match(lblOrd50.data, new RegExp(o.code));

    const lblOrd60 = await u.tecnico.get(`/imprimir/etiqueta/orden/${o.id}?size=60x40`);
    assert.equal(lblOrd60.status, 200);
    assert.match(lblOrd60.data, /size:60mm 40mm/);

    const dev = await u.admin.ok('POST', '/api/devices', { brand: 'Xiaomi', model: 'Redmi Note 14', storage: '256 GB', price: 290000, status: 'disponible' });
    const lblDev = await u.mostrador.get(`/imprimir/etiqueta/equipo/${dev.id}?size=60x40&price=1`);
    assert.equal(lblDev.status, 200);
    assert.match(lblDev.data, new RegExp(dev.code));
    assert.match(lblDev.data, /290\.000/);

    const lblDevNoPrice = await u.mostrador.get(`/imprimir/etiqueta/equipo/${dev.id}?size=50x25&price=0`);
    assert.equal(lblDevNoPrice.status, 200);
    assert.ok(!lblDevNoPrice.data.includes('290.000'));
  });

  test('paginación real con conteo total en órdenes, clientes, productos y caja', async () => {
    for (let i = 1; i <= 7; i++) {
      await u.admin.ok('POST', '/api/customers', { name: `Paginado Cliente ${i}` });
      await u.admin.ok('POST', '/api/products', { kind: 'repuesto', name: `Repuesto Pag ${i}`, cost: 1000, price: 2000, stock: 2, min_stock: 5 });
    }
    const cPage1 = await u.admin.ok('GET', '/api/customers?q=Paginado&paged=1&limit=3&offset=0');
    const cPage2 = await u.admin.ok('GET', '/api/customers?q=Paginado&paged=1&limit=3&offset=3');
    assert.equal(cPage1.total, 7);
    assert.equal(cPage1.rows.length, 3);
    assert.equal(cPage2.rows.length, 3);
    assert.notEqual(cPage1.rows[0].id, cPage2.rows[0].id);

    const pPage = await u.admin.ok('GET', '/api/products?kind=repuesto&q=Repuesto Pag&paged=1&limit=4&offset=0');
    assert.equal(pPage.total, 7);
    assert.equal(pPage.rows.length, 4);
    assert.ok(pPage.stats.count >= 7 && pPage.stats.low >= 7 && pPage.stats.value >= 14000);
    // Técnico no recibe stats.value
    const pTech = await u.tecnico.ok('GET', '/api/products?kind=repuesto&paged=1&limit=2&offset=0');
    assert.equal(pTech.stats.value, undefined);

    const oPage = await u.admin.ok('GET', '/api/orders?paged=1&limit=1&offset=0');
    assert.equal(typeof oPage.total, 'number');
    assert.ok(oPage.total >= 1 && oPage.rows.length === 1);
  });

  test('respaldo sin colisión, respaldo completo ZIP con fotos y restauración en 1 clic (lista y subida)', async () => {
    // Dos copias rápidas en el mismo segundo no se sobrescriben
    const b1 = await u.admin.ok('POST', '/api/backups', { full: false });
    const b2 = await u.admin.ok('POST', '/api/backups', { full: false });
    assert.notEqual(b1.name, b2.name);

    // Crear orden con foto antes de tomar respaldo completo ZIP
    const cKeep = await u.admin.ok('POST', '/api/customers', { name: 'Cliente En Backup ZIP' });
    const oKeep = await u.admin.ok('POST', '/api/orders', { customer_id: cKeep.id, brand: 'Samsung', model: 'A35', problem: 'Backup test' });
    await u.admin.ok('POST', `/api/orders/${oKeep.id}/photos`, { data: PNG_1X1_DATA });
    const photoFile = (await u.admin.ok('GET', `/api/orders/${oKeep.id}`)).photos[0].filename;
    const photoDiskPath = path.join(srv.dataDir, 'uploads', photoFile);
    assert.ok(fs.existsSync(photoDiskPath));

    // Crear respaldo completo (.zip)
    const fullBk = await u.admin.ok('POST', '/api/backups', { full: true });
    assert.ok(fullBk.name.endsWith('.zip'));
    const list = await u.admin.ok('GET', '/api/backups');
    assert.ok(list.some((x) => x.name === fullBk.name && x.full === true));

    // Descargar el ZIP para probar luego restore-upload
    const zipBuf = Buffer.from(await (await fetch(`${srv.base}/api/backups/${fullBk.name}`, { headers: { Cookie: u.admin.cookie } })).arrayBuffer());
    assert.ok(zipBuf.length > 100);

    // Modificar estado después del backup: crear otro cliente y borrar la foto del disco
    const cAfter = await u.admin.ok('POST', '/api/customers', { name: 'Cliente Posterior Al Backup' });
    fs.rmSync(photoDiskPath, { force: true });
    assert.equal(fs.existsSync(photoDiskPath), false);

    // Archivo basura rechazado sin tocar la base viva
    const badUp = await fetch(`${srv.base}/api/backups/restore-upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', Cookie: u.admin.cookie },
      body: Buffer.from('esto no es sqlite ni zip'),
    });
    assert.equal(badUp.status, 400);

    // Restaurar desde el ZIP guardado -> desaparece cAfter, reaparece la foto y crea safety_backup
    const res1 = await u.admin.ok('POST', '/api/backups/restore', { name: fullBk.name });
    assert.equal(res1.ok, true);
    assert.ok(res1.safety_backup.startsWith('chartech-prerestauracion-'));
    assert.ok(res1.photos_restored >= 1);
    assert.ok(fs.existsSync(photoDiskPath), 'la foto debe restaurarse desde el ZIP');
    const afterRestoreList = await u.admin.ok('GET', '/api/customers?q=Cliente Posterior Al Backup');
    assert.equal(afterRestoreList.length, 0, 'el cliente creado tras el backup ya no existe tras restaurar');
    assert.equal((await u.admin.ok('GET', '/api/customers?q=Cliente En Backup ZIP')).length, 1);

    // Probar restore-upload subiendo el binario .zip directamente
    await u.admin.ok('POST', '/api/customers', { name: 'Cliente Temporal 2' });
    const upRes = await fetch(`${srv.base}/api/backups/restore-upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', Cookie: u.admin.cookie },
      body: zipBuf,
    });
    assert.equal(upRes.status, 200);
    const upData = await upRes.json();
    assert.equal(upData.ok, true);
    assert.equal((await u.admin.ok('GET', '/api/customers?q=Cliente Temporal 2')).length, 0);
  });
});
