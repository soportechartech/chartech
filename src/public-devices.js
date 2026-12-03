// Páginas de equipos en venta: ficha pública (/e/:token) y comprobante de venta A4 (/imprimir/equipo/:id)
import { Router } from 'express';
import QRCode from 'qrcode';
import { q } from './db.js';
import { getSettings, esc, money, fdate, fdatetime, publicUrl, waLink } from './util.js';
import { getDevice, deviceName, deviceDetailText, DSTATUS } from './api/devices.js';

const r = Router();
export default r;

const specRows = (d) => [
  ['Estado', d.condition === 'nuevo' ? 'Nuevo' : `Usado${d.grade ? ' · ' + d.grade : ''}`], ['Almacenamiento', d.storage], ['Memoria RAM', d.ram], ['Color', d.color],
  ['Batería', d.battery != null ? `${d.battery}%` : ''], ['Procesador', d.cpu], ['Disco', d.disk], ['Pantalla', d.screen], ['Incluye', d.includes], ['Detalles', d.specs],
].filter(([, v]) => v);

r.get('/e/:token', (req, res) => {
  const d0 = q.get('SELECT id FROM devices WHERE token=?', req.params.token);
  if (!d0) return res.status(404).send('Equipo no encontrado');
  const d = getDevice(d0.id); const s = getSettings();
  const photos = q.all('SELECT filename FROM device_photos WHERE device_id=? AND public=1 ORDER BY id', d.id);
  const wd = d.warranty_days ?? (d.condition === 'nuevo' ? s.device_warranty_new : s.device_warranty_used) ?? 0;
  const wa = s.whatsapp || s.phone;
  const msg = `Hola! Me interesa el ${deviceName(d)} (${d.code}) que vi en ${publicUrl(req)}/e/${d.token}`;
  const avail = d.status === 'venta' ? '' : d.status === 'reservado' ? '<div class="tag warn">Reservado</div>' : d.status === 'vendido' ? '<div class="tag">Vendido</div>' : '<div class="tag">Próximamente</div>';
  res.send(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(deviceName(d))} · ${esc(s.business_name)}</title><link rel="icon" href="/img/favicon.png"><meta name="robots" content="noindex">
<meta property="og:title" content="${esc(deviceName(d))} · ${esc(money(d.price))}"><meta property="og:description" content="${esc(deviceDetailText(d))}">${photos[0] ? `<meta property="og:image" content="${publicUrl(req)}/uploads/${esc(photos[0].filename)}">` : ''}
<style>
:root{--p:#5B21B6;--bg:#F4F4F5;--card:#fff;--t:#18181B;--m:#71717A;--b:#E4E4E7;--soft:#EDE9FE}
@media (prefers-color-scheme:dark){:root{--bg:#0B0B0F;--card:#16161B;--t:#F4F4F5;--m:#A1A1AA;--b:#2A2A32;--soft:#2E1065}}
*{box-sizing:border-box}body{margin:0;font-family:Inter,'Segoe UI',system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--t)}
.top{background:linear-gradient(135deg,#4C1D95,#5B21B6 55%,#7C3AED);color:#fff;padding:24px 20px 70px}.top .in{max-width:640px;margin:0 auto;display:flex;align-items:center;gap:14px}.top img{height:42px}.top h1{margin:0;font-size:18px}.top p{margin:2px 0 0;opacity:.85;font-size:13px}
main{max-width:640px;margin:-50px auto 40px;padding:0 14px}.card{background:var(--card);border:1px solid var(--b);border-radius:18px;padding:20px;margin-bottom:14px;box-shadow:0 8px 24px rgba(0,0,0,.05)}
.gal{display:flex;gap:8px;overflow-x:auto;scroll-snap-type:x mandatory;margin:-4px -4px 14px}.gal img{height:300px;max-width:88%;object-fit:cover;border-radius:14px;scroll-snap-align:start;flex:none}
h2{margin:0 0 4px;font-size:24px}.sub{color:var(--m);font-size:14px}.price{font-size:32px;font-weight:800;color:var(--p);margin:14px 0 4px}@media (prefers-color-scheme:dark){.price{color:#C4B5FD}}
table{width:100%;border-collapse:collapse;font-size:14px}td{padding:9px 0;border-bottom:1px solid var(--b)}td:first-child{color:var(--m);width:42%}
.tag{display:inline-block;background:var(--soft);color:var(--p);font-weight:700;border-radius:99px;padding:4px 12px;font-size:13px;margin-top:8px}.tag.warn{background:#FEF3C7;color:#92400E}
.btn{display:flex;align-items:center;justify-content:center;gap:8px;background:#16A34A;color:#fff;text-decoration:none;font-weight:700;border-radius:14px;padding:15px;font-size:16px;margin-top:16px}
.foot{text-align:center;color:var(--m);font-size:12px;margin-top:20px}.note{font-size:14px;line-height:1.5;white-space:pre-wrap}
</style></head><body>
<div class="top"><div class="in"><img src="/img/logo-blanco.png" alt=""><div><h1>${esc(s.business_name)}</h1><p>${esc([s.address, s.hours].filter(Boolean).join(' · '))}</p></div></div></div>
<main><div class="card">
${photos.length ? `<div class="gal">${photos.map((p) => `<img src="/uploads/${esc(p.filename)}" alt="">`).join('')}</div>` : ''}
<h2>${esc(deviceName(d))}</h2><div class="sub">${esc(deviceDetailText(d))}</div>${avail}
${d.status !== 'vendido' && d.price ? `<div class="price">${esc(money(d.price))}</div>` : ''}
${wd ? `<div class="sub">🛡️ Garantía de ${wd} días${d.condition === 'usado' ? ' · equipo revisado por nuestro servicio técnico' : ''}</div>` : ''}
${wa && d.status !== 'vendido' ? `<a class="btn" href="${esc(waLink(wa, msg, s.wa_country))}">Consultar por WhatsApp</a>` : ''}
</div>
<div class="card"><table>${specRows(d).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}<tr><td>Código</td><td>${esc(d.code)}</td></tr></table>
${d.public_notes ? `<p class="note">${esc(d.public_notes)}</p>` : ''}</div>
<div class="foot">${esc(s.business_name)}${s.phone ? ' · ' + esc(s.phone) : ''}</div></main></body></html>`);
});

r.get('/imprimir/equipo/:id', async (req, res, next) => {
  try {
    if (!req.user) return res.redirect('/#/login');
    const d = getDevice(req.params.id); const s = getSettings();
    if (d.status !== 'vendido') return res.status(400).send('El equipo todavía no está vendido');
    const c = d.customer_id ? q.get('SELECT * FROM customers WHERE id=?', d.customer_id) : null;
    const seller = d.sold_by ? q.get('SELECT name FROM users WHERE id=?', d.sold_by) : null;
    const ti = d.trade_in_device_id ? q.get('SELECT * FROM devices WHERE id=?', d.trade_in_device_id) : null;
    const payments = q.all("SELECT * FROM cash_movements WHERE device_id=? AND category='Venta de equipos' AND type='ingreso' ORDER BY id", d.id);
    const qr = await QRCode.toString(`${publicUrl(req)}/e/${d.token}`, { type: 'svg', margin: 0, color: { dark: '#18181B', light: '#FFFFFF00' } });
    const terms = String(s.device_sale_terms || `El equipo se entrega funcionando y revisado. La garantía cubre fallas de funcionamiento no causadas por mal uso. No cubre golpes, humedad, pantallas o vidrios rotos, ni equipos abiertos por terceros. Para hacerla válida presentá este comprobante.`);
    res.send(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Venta ${esc(d.code)}</title><link rel="icon" href="/img/favicon.png">
<style>
@page{size:A4;margin:12mm}*{box-sizing:border-box}body{font-family:Inter,'Segoe UI',Arial,sans-serif;color:#18181B;font-size:12px;margin:0;background:#E4E4E7}
.page{width:210mm;min-height:297mm;margin:16px auto;background:#fff;padding:12mm;box-shadow:0 4px 30px rgba(0,0,0,.15)}@media print{body{background:#fff}.page{margin:0;box-shadow:none;width:auto;min-height:auto;padding:0}.noprint{display:none!important}}
.head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #5B21B6;padding-bottom:10px}.brand{display:flex;gap:12px;align-items:center}.brand img{height:54px}.brand h1{margin:0;font-size:22px;color:#5B21B6}.brand p{margin:2px 0 0;color:#52525B;font-size:11px;line-height:1.4}
.doc{text-align:right;display:flex;gap:12px}.doc h2{margin:0;font-size:16px;text-transform:uppercase}.doc .c{font-size:20px;font-weight:800;color:#5B21B6}.doc svg{width:74px;height:74px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:14px 0}.box{border:1px solid #E4E4E7;border-radius:10px;padding:10px 12px}.box h3{margin:0 0 6px;font-size:11px;text-transform:uppercase;color:#71717A;letter-spacing:.5px}
table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:7px 8px;border-bottom:1px solid #E4E4E7}th{background:#F4F4F5;font-size:11px;text-transform:uppercase;color:#52525B}.r{text-align:right}
.tot td{font-weight:800;font-size:14px;border:0}.w{background:#EDE9FE;border-radius:10px;padding:12px;margin-top:14px}.w b{color:#5B21B6}.terms{font-size:10.5px;color:#52525B;margin-top:14px;line-height:1.5}
.sig{display:flex;gap:40px;margin-top:60px}.sig div{flex:1;border-top:1px solid #A1A1AA;text-align:center;padding-top:6px;color:#71717A;font-size:11px}
.bar{position:sticky;top:0;background:#18181B;padding:10px;text-align:center}.bar button{background:#5B21B6;color:#fff;border:0;border-radius:8px;padding:10px 18px;font-weight:700;cursor:pointer;font-size:14px}
</style></head><body><div class="bar noprint"><button onclick="print()">Imprimir / Guardar PDF</button></div><div class="page">
<div class="head"><div class="brand"><img src="/img/logo-violeta.png" alt=""><div><h1>${esc(s.business_name)}</h1><p>${esc([s.address, s.phone, s.email].filter(Boolean).join(' · '))}${s.cuit ? '<br>CUIT ' + esc(s.cuit) : ''}</p></div></div>
<div class="doc"><div><h2>Comprobante de venta</h2><div class="c">${esc(d.code)}</div><div>${esc(fdatetime(d.sold_at))}</div></div>${qr}</div></div>
<div class="grid"><div class="box"><h3>Cliente</h3><b>${esc(c?.name || 'Consumidor final')}</b>${c?.dni ? '<br>DNI ' + esc(c.dni) : ''}${c?.phone ? '<br>' + esc(c.phone) : ''}</div>
<div class="box"><h3>Equipo</h3><b>${esc(deviceName(d))}</b><br>${esc(deviceDetailText(d))}${d.imei ? '<br>IMEI ' + esc(d.imei) : ''}${d.imei2 ? ' / ' + esc(d.imei2) : ''}${d.serial ? '<br>N° de serie ' + esc(d.serial) : ''}</div></div>
<table><tr><th>Detalle</th><th class="r">Importe</th></tr>
<tr><td>${esc(deviceName(d))} (${d.condition === 'nuevo' ? 'nuevo' : 'usado'})${d.includes ? ' · incluye ' + esc(d.includes) : ''}</td><td class="r">${esc(money(d.sale_price))}</td></tr>
${d.sale_discount ? `<tr><td>Descuento</td><td class="r">− ${esc(money(d.sale_discount))}</td></tr>` : ''}
<tr class="tot"><td>Total</td><td class="r">${esc(money(d.sale_total))}</td></tr></table>
<table style="margin-top:10px"><tr><th>Forma de pago</th><th class="r">Importe</th></tr>
${payments.map((p) => `<tr><td>${esc(p.description.startsWith('Seña') ? 'Seña' : 'Pago')} · ${esc(p.method)} · ${esc(fdate(p.created_at))}</td><td class="r">${esc(money(p.amount))}</td></tr>`).join('')}
${ti ? `<tr><td>Equipo entregado en parte de pago: ${esc(deviceName(ti))}${ti.imei ? ' · IMEI ' + esc(ti.imei) : ''}</td><td class="r">${esc(money(d.trade_in_value))}</td></tr>` : ''}</table>
${d.warranty_until ? `<div class="w">🛡️ <b>Garantía: ${d.warranty_days} días</b>, hasta el <b>${esc(fdate(d.warranty_until))}</b>.</div>` : ''}
<div class="terms">${esc(terms)}${d.sale_note ? '<br><br>' + esc(d.sale_note) : ''}</div>
<div class="sig"><div>Firma del cliente</div><div>${esc(s.business_name)}${seller ? ' · ' + esc(seller.name) : ''}</div></div>
</div><script>if(location.hash==='#print')setTimeout(()=>print(),400)</script></body></html>`);
  } catch (e) { next(e); }
});
