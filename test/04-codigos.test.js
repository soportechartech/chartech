// Códigos de barras: generación, migración de productos existentes y búsqueda por escaneo.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer, setupUsers, Client, APP_DIR, findKeys } from './helpers.js';
import { encode, code128Values, eanCheckDigit, validEan, detectFormat, cleanBarcode, svg } from '../src/barcode.js';

// Decodificador mínimo de Code 128 (solo para verificar lo que generamos)
const TABLE = ['212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213', '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132', '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211', '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313', '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331', '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111', '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214', '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111', '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141', '114131', '311141', '411131', '211412', '211214', '211232'];
function decode128(widths) {
  const vals = [];
  for (let i = 0; i + 6 <= widths.length - 7; i += 6) vals.push(TABLE.indexOf(widths.slice(i, i + 6).join('')));
  assert.equal(widths.slice(-7).join(''), '2331112', 'falta la barra de fin');
  const check = vals.pop(); let sum = vals[0];
  for (let k = 1; k < vals.length; k++) sum += vals[k] * k;
  assert.equal(sum % 103, check, 'dígito verificador incorrecto');
  let set = vals[0] === 105 ? 'C' : 'B'; let out = '';
  for (const v of vals.slice(1)) {
    if (v === 99) set = 'C'; else if (v === 100) set = 'B';
    else out += set === 'C' ? String(v).padStart(2, '0') : String.fromCharCode(v + 32);
  }
  return out;
}

describe('generación de códigos', () => {
  test('Code 128 se decodifica igual al texto original (letras, números y tramos mixtos)', () => {
    for (const t of ['CTP000123', 'CTE000045', 'CT-00012', 'ABC-12345678', '1234567', '12345678901234567890', 'x', '00', 'Funda a15!', 'SN:C02XK1ABJG5H']) {
      const enc = encode(t, 'code128');
      assert.equal(decode128(enc.widths), t);
      assert.equal(enc.widths.reduce((a, b) => a + b, 0), (code128Values(t).length - 1) * 11 + 13);
    }
  });
  test('los tramos numéricos largos usan el subconjunto C (código más corto)', () => {
    assert.ok(code128Values('CTP000123').length < 'CTP000123'.length + 3);
  });
  test('EAN/UPC de fábrica se reconocen y se respetan; un EAN con verificador inválido va en Code 128', () => {
    assert.equal(eanCheckDigit('779089500099'), 7);
    assert.ok(validEan('7790895000997'));
    assert.equal(detectFormat('7790895000997'), 'ean13');
    assert.equal(detectFormat('036000291452'), 'upca');
    assert.equal(detectFormat('96385074'), 'ean8');
    assert.equal(detectFormat('7798123456789'), 'code128');
    assert.equal(encode('7790895000997').widths.reduce((a, b) => a + b, 0), 95);
    assert.equal(encode('96385074').widths.reduce((a, b) => a + b, 0), 67);
  });
  test('validación del código de fábrica', () => {
    assert.equal(cleanBarcode('  7790895000997\r\n'), '7790895000997');
    assert.equal(cleanBarcode(''), null);
    assert.throws(() => cleanBarcode('CTP000001'), /reservado/);
    assert.throws(() => cleanBarcode('ct-00001'), /reservado/);
    assert.throws(() => cleanBarcode('con espacio'), /sin espacios/);
    assert.throws(() => encode('ñandú', 'code128'), /sin acento/);
  });
  test('el SVG no permite inyectar marcado', () => {
    const s = svg('<a>&"x"');
    assert.ok(!s.includes('<a>')); assert.ok(s.includes('&lt;a&gt;&amp;&quot;x&quot;'));
  });
});

describe('productos existentes (base 1.1.0)', () => {
  let srv; let admin;
  before(async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-cod-'));
    fs.copyFileSync(path.join(APP_DIR, 'test', 'fixtures', 'chartech-1.1.0.db'), path.join(dir, 'chartech.db'));
    srv = await startServer({ dataDir: dir });
    admin = new Client(srv.base); await admin.ok('POST', '/api/auth/login', { username: 'admin', password: 'admin123' });
  });
  after(() => srv.stop());
  test('reciben un código interno sin tocar el SKU ni inventar códigos de fábrica', async () => {
    const list = await admin.ok('GET', '/api/products');
    const p1 = list.find((p) => p.id === 1); const p2 = list.find((p) => p.id === 2);
    assert.equal(p1.code, 'CTP000001'); assert.equal(p1.sku, 'MOD-A15'); assert.equal(p1.barcode, null);
    assert.equal(p2.code, 'CTP000002'); assert.equal(p2.sku, '7798123456789'); assert.equal(p2.barcode, null);
  });
  test('se encuentran por código interno, por SKU y la orden por su código', async () => {
    let r = await admin.ok('GET', '/api/scan?code=ctp000001');
    assert.equal(r.matches[0].type, 'product'); assert.equal(r.matches[0].id, 1);
    r = await admin.ok('GET', '/api/scan?code=7798123456789');
    assert.equal(r.matches[0].id, 2); assert.equal(r.matches[0].by, 'SKU');
    r = await admin.ok('GET', '/api/scan?code=CT-00001');
    assert.equal(r.matches[0].type, 'order'); assert.equal(r.matches[0].url, '#/ordenes/1');
  });
});

describe('alta de productos y escaneo', () => {
  let srv; let u;
  before(async () => { srv = await startServer(); u = await setupUsers(srv.base); });
  after(() => srv.stop());

  test('el alta asigna un código interno y guarda el código de fábrica', async () => {
    const { id } = await u.admin.ok('POST', '/api/products', { kind: 'accesorio', name: 'Cargador 20W', price: 15000, cost: 7000, stock: 3, barcode: '7790895000997' });
    const p = (await u.admin.ok('GET', '/api/products')).find((x) => x.id === id);
    assert.equal(p.code, `CTP${String(id).padStart(6, '0')}`); assert.equal(p.barcode, '7790895000997');
    // editar sin enviar barcode no lo borra (compatibilidad con pantallas viejas)
    await u.admin.ok('PUT', `/api/products/${id}`, { kind: 'accesorio', name: 'Cargador 20W USB-C', price: 16000, cost: 7000 });
    assert.equal((await u.admin.ok('GET', '/api/products')).find((x) => x.id === id).barcode, '7790895000997');
  });
  test('un código de fábrica repetido o reservado se rechaza', async () => {
    let r = await u.admin.post('/api/products', { kind: 'accesorio', name: 'Otro', barcode: '7790895000997' });
    assert.equal(r.status, 409); assert.match(r.data.error, /Cargador/);
    r = await u.admin.post('/api/products', { kind: 'accesorio', name: 'Otro', barcode: 'CTP000999' });
    assert.equal(r.status, 400);
  });
  test('UPC-A de 12 dígitos y su forma EAN-13 con 0 adelante encuentran el mismo producto', async () => {
    const { id } = await u.admin.ok('POST', '/api/products', { kind: 'repuesto', name: 'Batería X', barcode: '036000291452' });
    for (const c of ['036000291452', '0036000291452']) {
      const r = await u.admin.ok('GET', `/api/scan?code=${c}`);
      assert.equal(r.matches[0].id, id, c); assert.equal(r.matches[0].by, 'código de fábrica');
    }
  });
  test('IMEI: encuentra la orden abierta del equipo', async () => {
    const c = await u.admin.ok('POST', '/api/customers', { name: 'Ana Prueba', phone: '3510000000' });
    const o = await u.admin.ok('POST', '/api/orders', { customer_id: c.id, brand: 'Samsung', model: 'A15', imei: '356789012345678', problem: 'No carga' });
    const r = await u.tecnico.ok('GET', '/api/scan?code=356789012345678');
    assert.equal(r.matches.length, 1); assert.equal(r.matches[0].type, 'order'); assert.equal(r.matches[0].id, o.id); assert.equal(r.matches[0].by, 'IMEI');
  });
  test('técnico y mostrador escanean sin recibir costos; código inexistente devuelve lista vacía', async () => {
    for (const who of [u.tecnico, u.mostrador]) {
      const r = await who.ok('GET', '/api/scan?code=7790895000997');
      assert.equal(r.matches.length, 1);
      assert.deepEqual(findKeys(r, ['cost', 'unit_cost', 'profit']), []);
    }
    assert.deepEqual((await u.admin.ok('GET', '/api/scan?code=NOEXISTE123')).matches, []);
    assert.equal((await u.admin.get('/api/scan?code=')).status, 400);
  });
  test('sin sesión no se puede escanear', async () => {
    assert.equal((await new Client(srv.base).get('/api/scan?code=CTP000001')).status, 401);
  });
  test('imagen SVG del código', async () => {
    const r = await u.mostrador.get('/api/barcode.svg?text=CTP000001');
    assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /image\/svg\+xml/);
    assert.match(r.data, /data-format="code128"/);
    assert.match((await u.mostrador.get('/api/barcode.svg?text=7790895000997')).data, /data-format="ean13"/);
  });
});
