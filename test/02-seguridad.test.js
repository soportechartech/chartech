// Pruebas de seguridad: correo (Nodemailer), exposición de costos por API y bloqueo de inicio de sesión.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { startServer, setupUsers, Client, findKeys } from './helpers.js';
import { startFakeSmtp, makeCert } from './smtp-fake.js';

const cert = makeCert();
let srv; let admin; let tecnico; let mostrador; let smtpTls; let smtpPlain;

before(async () => {
  smtpTls = await startFakeSmtp({ starttls: cert });
  smtpPlain = await startFakeSmtp({ starttls: null });
  srv = await startServer({ env: { NODE_EXTRA_CA_CERTS: cert.certPath } });
  ({ admin, tecnico, mostrador } = await setupUsers(srv.base));
});
after(async () => { await srv?.stop(); await smtpTls?.close(); await smtpPlain?.close(); });

const useSmtp = (s, extra = {}) => admin.ok('PUT', '/api/settings', { smtp_host: '127.0.0.1', smtp_port: s.port, smtp_secure: false, smtp_user: 'taller@example.com', smtp_pass: 'clave-super-secreta', smtp_from: '', business_name: 'CharTech', ...extra });

describe('correo electrónico', () => {
  test('envío normal: STARTTLS, un destinatario, remitente correcto y logo adjunto', async () => {
    await useSmtp(smtpTls); smtpTls.reset();
    await admin.ok('POST', '/api/settings/test-email', { to: 'cliente@example.com' });
    assert.equal(smtpTls.mails.length, 1);
    const m = smtpTls.mails[0];
    assert.equal(m.secure, true, 'el mensaje debe viajar cifrado');
    assert.deepEqual(m.rcpt, ['TO:<cliente@example.com>']);
    assert.match(m.data, /^From: CharTech <taller@example\.com>/m);
    assert.match(m.data, /Content-Type: image\/png/);
    assert.ok(smtpTls.auths.every((a) => a.secure), 'la contraseña SMTP solo debe enviarse cifrada');
  });

  test('si el servidor no ofrece STARTTLS, la contraseña NO se envía sin cifrar', async () => {
    await useSmtp(smtpPlain); smtpPlain.reset();
    const r = await admin.post('/api/settings/test-email', { to: 'cliente@example.com' });
    assert.ok(r.status >= 400);
    assert.equal(smtpPlain.auths.length, 0, `se enviaron credenciales en texto plano: ${JSON.stringify(smtpPlain.auths)}`);
    assert.equal(smtpPlain.mails.length, 0);
  });

  test('rechaza destinatarios múltiples o maliciosos (sin llegar al servidor SMTP)', async () => {
    await useSmtp(smtpTls); smtpTls.reset();
    const malos = ['a@example.com, b@evil.com', 'a@example.com;b@evil.com', '"x@example.com x"@evil.com', 'Juan <a@evil.com>', 'a@example.com\r\nBcc: z@evil.com',
      'grupo: a@evil.com, b@evil.com;', 'sinarroba', 'a@b', `${'a'.repeat(70)}@example.com`, '(comentario)a@evil.com'];
    for (const to of malos) {
      const r = await admin.post('/api/settings/test-email', { to });
      assert.equal(r.status, 400, `debería rechazar: ${JSON.stringify(to)} (fue ${r.status})`);
    }
    assert.equal(smtpTls.mails.length, 0, `se enviaron: ${JSON.stringify(smtpTls.mails.map((m) => m.rcpt))}`);
  });

  test('el email de clientes se valida al guardar', async () => {
    assert.equal((await mostrador.post('/api/customers', { name: 'X', email: 'a@x.com, b@y.com' })).status, 400);
    assert.equal((await mostrador.post('/api/orders', { customer: { name: 'Y', email: 'a@x.com,b@y.com' }, brand: 'A', model: 'B', problem: 'C' })).status, 400);
    const c = await mostrador.ok('POST', '/api/customers', { name: 'Válido', email: 'Valido@Example.com' });
    assert.ok(c.id);
  });

  test('aviso de orden por email: no se inyectan encabezados desde nombre del negocio ni estado', async () => {
    await useSmtp(smtpTls, { business_name: 'CharTech\r\nBcc: espia@evil.com' }); smtpTls.reset();
    const o = await mostrador.ok('POST', '/api/orders', { customer: { name: 'Lu', email: 'lu@example.com' }, brand: 'Apple', model: 'iPhone 11', problem: 'Batería' });
    await mostrador.ok('POST', `/api/orders/${o.id}/notify`, { channel: 'email', type: 'status' });
    assert.equal(smtpTls.mails.length, 1);
    const m = smtpTls.mails[0];
    assert.deepEqual(m.rcpt, ['TO:<lu@example.com>']);
    const headers = m.data.split('\r\n\r\n')[0];
    assert.doesNotMatch(headers, /^(Bcc|Cc|To):.*evil/mi, 'se inyectó un encabezado de destinatario');
  });

  test('límite de envíos: evita usar el sistema para mandar spam', async () => {
    await useSmtp(smtpTls); smtpTls.reset();
    let limited = false;
    for (let i = 0; i < 12; i++) { const r = await admin.post('/api/settings/test-email', { to: 'spam@example.com' }); if (r.status === 429) { limited = true; break; } }
    assert.ok(limited, 'nunca se aplicó un límite de envíos');
    assert.ok(smtpTls.mails.length <= 5, `se enviaron ${smtpTls.mails.length} correos al mismo destinatario`);
  });

  test('errores SMTP: no se muestran detalles internos ni credenciales al navegador', async () => {
    const bad = await startFakeSmtp({ starttls: cert, authFail: true });
    try {
      await useSmtp(bad);
      const r = await admin.post('/api/settings/test-email', { to: 'otro@example.com' });
      assert.ok(r.status >= 400);
      const body = JSON.stringify(r.data);
      assert.doesNotMatch(body, /secreto-del-servidor|clave-super-secreta|535/);
      assert.match(r.data.error, /usuario o la contraseña/i);
      assert.doesNotMatch(srv.log(), /clave-super-secreta/);
    } finally { await bad.close(); }
  });

  test('puerto 465 con SSL directo (otra configuración habitual de Gmail) sigue funcionando', async () => {
    const ssl = await startFakeSmtp({ implicitTls: cert });
    try {
      await useSmtp(ssl, { smtp_secure: true });
      await admin.ok('POST', '/api/settings/test-email', { to: 'ssl@example.com' });
      assert.equal(ssl.mails.length, 1); assert.equal(ssl.auths[0].secure, true);
    } finally { await ssl.close(); }
  });

  test('la contraseña SMTP nunca se devuelve por la API', async () => {
    const s = await admin.ok('GET', '/api/settings');
    assert.notEqual(s.smtp_pass, 'clave-super-secreta');
    assert.equal(JSON.stringify(s).includes('clave-super-secreta'), false);
  });

  test('técnico y mostrador no pueden usar la prueba de email', async () => {
    assert.equal((await mostrador.post('/api/settings/test-email', { to: 'a@example.com' })).status, 403);
    assert.equal((await tecnico.post('/api/settings/test-email', { to: 'a@example.com' })).status, 403);
  });
});

describe('credenciales SMTP desde config.env', () => {
  test('SMTP_* en el entorno tiene prioridad y no se expone', async () => {
    const s2 = await startServer({ env: { NODE_EXTRA_CA_CERTS: cert.certPath, SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtpTls.port), SMTP_USER: 'env@example.com', SMTP_PASS: 'clave-del-entorno' } });
    try {
      const { admin: a } = await setupUsers(s2.base);
      const st = await a.ok('GET', '/api/settings');
      assert.equal(st.email_ok, true);
      assert.equal(st.smtp_env, true);
      assert.equal(JSON.stringify(st).includes('clave-del-entorno'), false);
      smtpTls.reset();
      await a.ok('POST', '/api/settings/test-email', { to: 'cliente@example.com' });
      assert.equal(smtpTls.auths[0].user, 'env@example.com');
      assert.equal(smtpTls.auths[0].pass, 'clave-del-entorno');
    } finally { await s2.stop(); }
  });
});

describe('costos internos', () => {
  const COST_KEYS = ['cost', 'unit_cost', 'product_cost'];
  test('técnico y mostrador no reciben costos por la API (productos, lista de precios, órdenes)', async () => {
    const p = await admin.ok('POST', '/api/products', { kind: 'repuesto', name: 'Batería iPhone 11', cost: 12000, price: 0, stock: 3 });
    const model = (await admin.ok('GET', '/api/catalog/models?q=iPhone 11'))[0];
    const svc = (await admin.ok('GET', '/api/catalog/services'))[0];
    await admin.ok('POST', '/api/catalog/prices', { model_id: model.id, service_id: svc.id, price: 40000, product_id: p.id });
    const o = await mostrador.ok('POST', '/api/orders', { customer: { name: 'Costo' }, brand: 'Apple', model: 'iPhone 11', problem: 'x', items: [{ kind: 'repuesto', product_id: p.id, unit_price: 0 }, { kind: 'otro', description: 'Flex', unit_price: 1000, unit_cost: 300 }] });
    for (const [rol, u] of [['técnico', tecnico], ['mostrador', mostrador]]) {
      for (const url of ['/api/products', `/api/products/${p.id}`, '/api/catalog/prices', `/api/catalog/quote?model_id=${model.id}`, `/api/orders/${o.id}`]) {
        const r = await u.get(url);
        assert.equal(r.status, 200, `${rol} ${url}`);
        assert.deepEqual(findKeys(r.data, COST_KEYS), [], `${rol} recibe costos en ${url}`);
      }
    }
    // El administrador sí los ve
    assert.equal((await admin.ok('GET', `/api/products/${p.id}`)).cost, 12000);
    assert.ok((await admin.ok('GET', `/api/orders/${o.id}`)).items.some((i) => i.unit_cost === 12000));
  });

  test('editar un ítem sin enviar costo no borra el costo guardado', async () => {
    const o = await mostrador.ok('POST', '/api/orders', { customer: { name: 'Edit' }, brand: 'A', model: 'B', problem: 'C', items: [{ kind: 'otro', description: 'Pieza', unit_price: 500, unit_cost: 200 }] });
    const it = (await admin.ok('GET', `/api/orders/${o.id}`)).items[0];
    await mostrador.ok('PUT', `/api/orders/${o.id}/items/${it.id}`, { description: 'Pieza X', qty: 1, unit_price: 600 });
    assert.equal((await admin.ok('GET', `/api/orders/${o.id}`)).items[0].unit_cost, 200);
  });
});

describe('inicio de sesión', () => {
  const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
  test('X-Forwarded-For falso no evita el bloqueo por intentos (acceso directo por LAN)', { skip: !lan && 'sin IP de red local en este entorno' }, async () => {
    const c = new Client(`http://${lan.address}:${srv.port}`);
    let blocked = false;
    for (let i = 0; i < 8; i++) {
      const r = await c.post('/api/auth/login', { username: 'admin', password: 'mala' }, { 'X-Forwarded-For': `10.9.9.${i}` });
      if (r.status === 429) { blocked = true; break; }
    }
    assert.ok(blocked, 'el bloqueo se evitó cambiando X-Forwarded-For');
  });
});
