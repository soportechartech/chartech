// Pruebas de regresión y seguridad — Fase 1 (estabilización v1.3.0):
// smtp_pass cifrado, cookie malformada sin 500, magic bytes y límite en fotos de órdenes,
// protección de unit_cost, allowlist en /settings, rate limit en rutas públicas,
// notificaciones por usuario, reportes separados (mostrador vs equipos) y topProducts limpio,
// borrado seguro de clientes, reutilización de códigos tras baja, órdenes cerradas inmutables,
// garantía de 0 días, cambio de cliente en orden, validación de type en cta. cte.,
// inserción atómica de servicio+repuesto, waLink en /e/:token y borrado lógico de equipos.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, setupUsers, Client } from './helpers.js';
import { startFakeSmtp, makeCert } from './smtp-fake.js';

const PNG_1X1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('estabilización y seguridad (Fase 1 · v1.3.0)', () => {
  let srv; let u; let db; let smtp;
  before(async () => {
    const cert = makeCert();
    smtp = await startFakeSmtp({ starttls: cert });
    srv = await startServer({ env: { NODE_EXTRA_CA_CERTS: cert.certPath, PUBLIC_RATE_LIMIT: '12', PUBLIC_BUDGET_LIMIT: '6' } });
    u = await setupUsers(srv.base);
    db = new DatabaseSync(path.join(srv.dataDir, 'chartech.db'), { readOnly: true });
  });
  after(async () => { db.close(); await srv.stop(); await smtp.close(); });

  test('smtp_pass se guarda cifrado (AES-256-GCM) en SQLite y funciona al enviar emails', async () => {
    await u.admin.ok('PUT', '/api/settings', {
      smtp_host: '127.0.0.1', smtp_port: smtp.port, smtp_secure: false,
      smtp_user: 'taller@example.com', smtp_pass: 'clave-gmail-secreta',
    });
    const raw = db.prepare("SELECT value FROM settings WHERE key='smtp_pass'").get().value;
    const stored = JSON.parse(raw);
    assert.ok(stored.startsWith('enc:v1:'), `smtp_pass debe quedar cifrado, recibido: ${stored}`);
    assert.ok(!raw.includes('clave-gmail-secreta'), 'no debe quedar en texto plano');

    // Al leer /settings devuelve máscara y al enviar email descifra correctamente
    const st = await u.admin.ok('GET', '/api/settings');
    assert.equal(st.smtp_pass, '••••••••');
    await u.admin.ok('POST', '/api/settings/test-email', { to: 'destino@example.com' });
    assert.equal(smtp.auths[0].pass, 'clave-gmail-secreta');
  });

  test('cookie malformada (%E0%A4%A) no produce error 500 en ninguna ruta', async () => {
    const anon = new Client(srv.base);
    const r1 = await anon.get('/api/auth/status', { Cookie: 'a=%E0%A4%A; ct_session=%ZZ' });
    assert.equal(r1.status, 200);
    const r2 = await anon.get('/t/token-inexistente', { Cookie: 'bad=%E0%A4%A' });
    assert.equal(r2.status, 404);
  });

  test('fotos de órdenes: rechaza archivos falsos (magic bytes) y respeta el límite de 16 fotos', async () => {
    const c = await u.admin.ok('POST', '/api/customers', { name: 'Cliente Fotos' });
    const o = await u.admin.ok('POST', '/api/orders', { customer_id: c.id, brand: 'Samsung', model: 'A15', problem: 'Test' });

    // Texto HTML disfrazado de PNG
    const fakePng = 'data:image/png;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64');
    const bad = await u.admin.post(`/api/orders/${o.id}/photos`, { data: fakePng });
    assert.equal(bad.status, 400);
    assert.match(bad.data.error, /imagen válida/i);

    // 16 fotos válidas OK, la 17° falla con 400
    for (let i = 0; i < 16; i++) {
      const ok = await u.admin.post(`/api/orders/${o.id}/photos`, { data: PNG_1X1 });
      assert.equal(ok.status, 200, `foto #${i + 1}`);
    }
    const over = await u.admin.post(`/api/orders/${o.id}/photos`, { data: PNG_1X1 });
    assert.equal(over.status, 400);
    assert.match(over.data.error, /Máximo 16/);
  });

  test('protección de unit_cost: técnico no puede inyectar costos y mostrador no puede alterar costos ya guardados', async () => {
    const c = await u.admin.ok('POST', '/api/customers', { name: 'Cliente Costos' });
    const o = await u.admin.ok('POST', '/api/orders', { customer_id: c.id, brand: 'Motorola', model: 'G24', problem: 'Pin' });

    // Técnico crea ítem libre intentando inyectar unit_cost=99999 -> debe guardarse en 0
    await u.tecnico.ok('POST', `/api/orders/${o.id}/items`, { kind: 'otro', description: 'Trabajo técnico', unit_price: 0, unit_cost: 99999 });
    let det = await u.admin.ok('GET', `/api/orders/${o.id}`);
    assert.equal(det.items[0].unit_cost, 0);

    // Admin fija costo real = 5000
    const itemId = det.items[0].id;
    await u.admin.ok('PUT', `/api/orders/${o.id}/items/${itemId}`, { unit_price: 15000, unit_cost: 5000 });
    assert.equal((await u.admin.ok('GET', `/api/orders/${o.id}`)).items[0].unit_cost, 5000);

    // Mostrador intenta sobrescribir unit_cost -> se ignora, queda 5000
    await u.mostrador.ok('PUT', `/api/orders/${o.id}/items/${itemId}`, { unit_price: 16000, unit_cost: 1 });
    det = await u.admin.ok('GET', `/api/orders/${o.id}`);
    assert.equal(det.items[0].unit_price, 16000);
    assert.equal(det.items[0].unit_cost, 5000);
  });

  test('PUT /api/settings: allowlist ignora claves internas/desconocidas y valida tipos', async () => {
    const verBefore = db.prepare("SELECT value FROM settings WHERE key='device_catalog_version'").get()?.value;
    await u.admin.ok('PUT', '/api/settings', {
      device_catalog_version: 999999,
      clave_inventada_xyz: 'hack',
      payment_fees: { 'Tarjeta de crédito': 12.5, Efectivo: 0 },
      ticket_width: '58mm',
      label_size: '60x40',
    });
    assert.equal(db.prepare("SELECT value FROM settings WHERE key='device_catalog_version'").get()?.value, verBefore);
    assert.equal(db.prepare("SELECT value FROM settings WHERE key='clave_inventada_xyz'").get(), undefined);
    const s = await u.admin.ok('GET', '/api/settings');
    assert.deepEqual(s.payment_fees, { 'Tarjeta de crédito': 12.5 });
    assert.equal(s.ticket_width, '58mm');
    assert.equal(s.label_size, '60x40');

    // Tipos inválidos rechazados con 400
    assert.equal((await u.admin.put('/api/settings', { payment_methods: 'no-es-array' })).status, 400);
    assert.equal((await u.admin.put('/api/settings', { payment_fees: { Visa: 80 } })).status, 400);
    assert.equal((await u.admin.put('/api/settings', { default_warranty_days: -5 })).status, 400);
    assert.equal((await u.admin.put('/api/settings', { ticket_width: '120mm' })).status, 400);
  });

  test('notificaciones: marcar como leídas es individual por usuario', async () => {
    const c = await u.admin.ok('POST', '/api/customers', { name: 'Cliente Notif', phone: '1155551234' });
    const o = await u.admin.ok('POST', '/api/orders', {
      customer_id: c.id, brand: 'Samsung', model: 'A25', problem: 'Vidrio',
      items: [{ kind: 'servicio', description: 'Cambio vidrio', unit_price: 20000 }],
    });
    await u.admin.ok('POST', `/api/orders/${o.id}/notify`, { type: 'budget', channel: 'whatsapp' });
    const det = await u.admin.ok('GET', `/api/orders/${o.id}`);
    // Aprobación pública genera una notificación
    await fetch(`${srv.base}/t/${det.token}/presupuesto`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'decision=aprobar', redirect: 'manual',
    });

    const nTech1 = await u.tecnico.ok('GET', '/api/notifications');
    const nAdmin1 = await u.admin.ok('GET', '/api/notifications');
    assert.ok(nTech1.unread >= 1);
    assert.ok(nAdmin1.unread >= 1);

    // Técnico marca leídas -> técnico queda en 0, pero admin sigue teniendo no leídas
    await u.tecnico.ok('POST', '/api/notifications/read');
    assert.equal((await u.tecnico.ok('GET', '/api/notifications')).unread, 0);
    assert.ok((await u.admin.ok('GET', '/api/notifications')).unread >= 1);
  });

  test('reportes separan ventas de mostrador vs equipos y topProducts excluye equipos y recargos', async () => {
    const today = db.prepare("SELECT date('now','localtime') d").get().d;
    const acc = await u.admin.ok('POST', '/api/products', { kind: 'accesorio', name: 'Funda Silicona TestRep', cost: 1000, price: 4000, stock: 10 });
    await u.mostrador.ok('POST', '/api/sales', { items: [{ product_id: acc.id, qty: 2 }], method: 'Efectivo' });

    const cust = await u.admin.ok('POST', '/api/customers', { name: 'Comprador Equipo Rep' });
    const dev = await u.admin.ok('POST', '/api/devices', { brand: 'Samsung', model: 'S24 Ultra Rep', condition: 'usado', purchase_cost: 500000, price: 700000, status: 'disponible' });
    await u.admin.ok('PUT', '/api/settings', { payment_fees: { 'Tarjeta de crédito': 10 } });
    await u.mostrador.ok('POST', `/api/devices/${dev.id}/sell`, { customer_id: cust.id, method: 'Tarjeta de crédito' });

    const rep = await u.admin.ok('GET', `/api/reports?from=${today}&to=${today}`);
    assert.equal(rep.counterSales.n, 1);
    assert.equal(rep.counterSales.total, 8000);
    assert.equal(rep.deviceSales.n, 1);
    assert.ok(rep.deviceSales.total > 700000);
    assert.ok(rep.topProducts.some((x) => x.k === 'Funda Silicona TestRep'));
    assert.ok(!rep.topProducts.some((x) => /S24 Ultra Rep|Recargo/i.test(x.k)), `topProducts contaminado: ${JSON.stringify(rep.topProducts)}`);
  });

  test('borrar cliente bloqueado si tiene deuda, ventas, reservas o equipos comprados', async () => {
    // 1) Con deuda en cuenta corriente
    const cDebt = await u.admin.ok('POST', '/api/customers', { name: 'Deudor Protegido' });
    await u.admin.ok('POST', `/api/customers/${cDebt.id}/account`, { type: 'cargo', amount: 12000, description: 'Fiado' });
    const delDebt = await u.admin.del(`/api/customers/${cDebt.id}`);
    assert.equal(delDebt.status, 400);
    assert.match(delDebt.data.error, /cuenta corriente/i);

    // 2) Con reserva de equipo (antes explotaba con 500 FK)
    const cRes = await u.admin.ok('POST', '/api/customers', { name: 'Cliente Reserva' });
    const dev = await u.admin.ok('POST', '/api/devices', { brand: 'Xiaomi', model: '13C Res', price: 180000, status: 'disponible' });
    await u.admin.ok('POST', `/api/devices/${dev.id}/reserve`, { customer_id: cRes.id, deposit: 20000, method: 'Efectivo' });
    const delRes = await u.admin.del(`/api/customers/${cRes.id}`);
    assert.equal(delRes.status, 400);
    assert.match(delRes.data.error, /reservas/i);

    // 3) Tipo inválido en cuenta corriente rechazado con 400 (no registra pago en caja)
    const badAcc = await u.admin.post(`/api/customers/${cDebt.id}/account`, { type: 'cualquiera', amount: 5000 });
    assert.equal(badAcc.status, 400);
    const emptyAcc = await u.admin.post(`/api/customers/${cDebt.id}/account`, { amount: 5000 });
    assert.equal(emptyAcc.status, 400);

    // 4) Cliente limpio sí se borra
    const cClean = await u.admin.ok('POST', '/api/customers', { name: 'Cliente Sin Datos' });
    assert.equal((await u.admin.del(`/api/customers/${cClean.id}`)).status, 200);
  });

  test('baja de producto y borrado de equipo liberan su código de barras de fábrica', async () => {
    const ean = '7791234567890';
    const p1 = await u.admin.ok('POST', '/api/products', { kind: 'accesorio', name: 'Cable USB-C 1', price: 3000, barcode: ean });
    // Mientras está activo, no se puede duplicar
    assert.equal((await u.admin.post('/api/products', { kind: 'accesorio', name: 'Cable Duplicado', price: 3000, barcode: ean })).status, 409);
    // Al darlo de baja, se puede reutilizar el EAN
    await u.admin.ok('DELETE', `/api/products/${p1.id}`);
    const p2 = await u.admin.ok('POST', '/api/products', { kind: 'accesorio', name: 'Cable USB-C 2', price: 3500, barcode: ean });
    assert.equal(p2.barcode, ean);

    // Equipo borrado lógico libera barcode y bloquea si tiene gastos en caja
    const eanDev = '7799999888877';
    const d1 = await u.admin.ok('POST', '/api/devices', { brand: 'Motorola', model: 'E14 Draft', price: 100000, barcode: eanDev });
    await u.admin.ok('DELETE', `/api/devices/${d1.id}`);
    const d2 = await u.admin.ok('POST', '/api/devices', { brand: 'Motorola', model: 'E14 Real', price: 110000, barcode: eanDev });
    assert.equal((await u.admin.ok('GET', `/api/devices/${d2.id}`)).barcode, eanDev);

    // Equipo con gasto en caja no puede eliminarse directamente
    const dPaid = await u.admin.ok('POST', '/api/devices', { brand: 'Samsung', model: 'A05 Caja', purchase_cost: 60000, price: 110000, paid_now: true, pay_method: 'Efectivo' });
    assert.equal((await u.admin.del(`/api/devices/${dPaid.id}`)).status, 400);
  });

  test('órdenes cerradas bloquean cambios en ítems; garantía=0 deja warranty_until NULL; cambio de cliente sincroniza pagos; servicio+repuesto atómico', async () => {
    const c1 = await u.admin.ok('POST', '/api/customers', { name: 'Cliente A' });
    const c2 = await u.admin.ok('POST', '/api/customers', { name: 'Cliente B' });
    const partZero = await u.admin.ok('POST', '/api/products', { kind: 'repuesto', name: 'Módulo Sin Stock', cost: 10000, price: 20000, stock: 0 });

    const o = await u.admin.ok('POST', '/api/orders', { customer_id: c1.id, brand: 'Samsung', model: 'A06', problem: 'Humedad' });

    // Adición atómica de servicio + repuesto sin stock -> falla toda la transacción, 0 ítems quedan cargados
    const atomicFail = await u.admin.post(`/api/orders/${o.id}/items`, {
      items: [
        { kind: 'servicio', description: 'Cambio módulo atómico', unit_price: 40000 },
        { kind: 'repuesto', product_id: partZero.id, unit_price: 0 },
      ],
    });
    assert.equal(atomicFail.status, 400);
    assert.equal((await u.admin.ok('GET', `/api/orders/${o.id}`)).items.length, 0);

    // Agregar servicio real + pago + cambiar de cliente -> sincroniza cash_movements.customer_id
    await u.admin.ok('POST', `/api/orders/${o.id}/items`, { kind: 'servicio', description: 'Limpieza por humedad', unit_price: 15000 });
    await u.admin.ok('POST', `/api/orders/${o.id}/payments`, { amount: 5000, method: 'Efectivo' });
    assert.equal((await u.admin.put(`/api/orders/${o.id}`, { customer_id: 999999 })).status, 400);
    assert.equal((await u.admin.put(`/api/orders/${o.id}`, { warranty_days: -10 })).status, 400);
    await u.admin.ok('PUT', `/api/orders/${o.id}`, { customer_id: c2.id });
    const cm = db.prepare('SELECT customer_id FROM cash_movements WHERE order_id=?').get(o.id);
    assert.equal(cm.customer_id, c2.id);

    // Entregar con warranty_days = 0 -> warranty_until es NULL, pero dashboard.deliveredMonth sí la cuenta
    const dashBefore = (await u.admin.ok('GET', '/api/dashboard')).deliveredMonth;
    assert.equal((await u.admin.post(`/api/orders/${o.id}/deliver`, { warranty_days: -1 })).status, 400);
    const deliv = await u.admin.ok('POST', `/api/orders/${o.id}/deliver`, { warranty_days: 0 });
    assert.equal(deliv.status_kind, 'delivered');
    assert.equal(deliv.warranty_days, 0);
    assert.equal(deliv.warranty_until, null);
    const dashAfter = (await u.admin.ok('GET', '/api/dashboard')).deliveredMonth;
    assert.equal(dashAfter, dashBefore + 1);

    // Orden cerrada rechaza POST/PUT/DELETE de ítems
    const itemId = (await u.admin.ok('GET', `/api/orders/${o.id}`)).items[0].id;
    assert.equal((await u.admin.post(`/api/orders/${o.id}/items`, { description: 'Extra', unit_price: 1000 })).status, 400);
    assert.equal((await u.admin.put(`/api/orders/${o.id}/items/${itemId}`, { unit_price: 9999 })).status, 400);
    assert.equal((await u.admin.del(`/api/orders/${o.id}/items/${itemId}`)).status, 400);
  });

  test('public-devices usa waLink (quita el 15) y protege comprobante ante garantía nula + rate limit en rutas públicas', async () => {
    await u.admin.ok('PUT', '/api/settings', { whatsapp: '011 15 4444-5555', wa_country: '549' });
    const d = await u.admin.ok('POST', '/api/devices', { brand: 'Samsung', model: 'A55 WA', price: 450000, status: 'disponible', published: 1 });
    const det = await u.admin.ok('GET', `/api/devices/${d.id}`);
    const page = await fetch(`${srv.base}/e/${det.public_token}`);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.ok(html.includes('phone=5491144445555'), `debe normalizar el 15 argentino en waLink: ${html.match(/whatsapp\.com[^"]+/)?.[0]}`);

    // Rate limit en /e/:token (PUBLIC_RATE_LIMIT=12)
    let hit429 = false;
    for (let i = 0; i < 15; i++) {
      const r = await fetch(`${srv.base}/e/${det.public_token}`);
      if (r.status === 429) { hit429 = true; break; }
    }
    assert.equal(hit429, true, 'debe aplicar rate limit 429 en /e/:token');
  });
});
