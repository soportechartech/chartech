// Páginas públicas de equipos en venta: ficha compartible (/e/:token), comprobante A4 y etiqueta adhesiva.
import { Router } from 'express';
import { q } from './db.js';
import { getSettings, esc, money, fdate, publicUrl, waLink } from './util.js';
import { can } from './auth.js';
import { svg as barcodeSvg } from './barcode.js';
import { take } from './ratelimit.js';

const r = Router();
const TYPE = { celular: 'Celular', notebook: 'Notebook', pc: 'PC', tablet: 'Tablet', otro: 'Equipo' };
const COND = { nuevo: 'Nuevo', usado: 'Usado', reacondicionado: 'Reacondicionado' };
const SPEC_LABEL = { cpu: 'Procesador', gpu: 'Gráficos', screen: 'Pantalla', disk_type: 'Disco', os: 'Sistema', battery_cycles: 'Ciclos de batería', keyboard: 'Teclado', charger: 'Cargador', other: 'Otros' };

function featureList(d) {
  const sp = (() => { try { return JSON.parse(d.specs || '{}'); } catch { return {}; } })();
  const rows = [
    ['Estado', COND[d.condition]], ['Almacenamiento', d.storage], ['RAM', d.ram], ['Color', d.color],
    ['Batería', d.battery_health != null ? `${d.battery_health}%` : null],
    ...Object.entries(SPEC_LABEL).map(([k, l]) => [l, sp[k]]),
    ['Incluye', d.includes], ['Estética', d.cosmetic],
  ];
  return rows.filter(([, v]) => v);
}

const css = `*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#f4f4f5;color:#18181b;line-height:1.45}
.top{background:#5b21b6;color:#fff;padding:14px 16px}.top .in{max-width:680px;margin:0 auto;display:flex;align-items:center;gap:12px}.top img{height:34px}
main{max-width:680px;margin:16px auto;padding:0 12px 40px}.card{background:#fff;border-radius:14px;padding:18px;box-shadow:0 1px 3px rgba(0,0,0,.06);margin-bottom:14px}
.gal{display:flex;gap:8px;overflow-x:auto;scroll-snap-type:x mandatory;-webkit-overflow-scrolling:touch}.gal img{height:300px;width:100%;max-width:100%;flex:0 0 100%;object-fit:contain;background:#09090b;border-radius:10px;scroll-snap-align:center}
h1{font-size:22px;margin:8px 0 4px}.price{font-size:28px;font-weight:800;color:#5b21b6}.tag{display:inline-block;padding:3px 10px;border-radius:99px;font-size:12px;font-weight:600;background:#ede9fe;color:#5b21b6;margin-right:6px}
.tag.no{background:#fee2e2;color:#b91c1c}table{width:100%;border-collapse:collapse}td{padding:7px 0;border-bottom:1px solid #f4f4f5;font-size:14px}td:first-child{color:#71717a;width:42%}
.wa{display:block;text-align:center;background:#16a34a;color:#fff;text-decoration:none;font-weight:700;padding:14px;border-radius:12px;font-size:16px}.m{color:#71717a;font-size:13px}`;

const pubLimit = () => Math.max(10, Number(process.env.PUBLIC_RATE_LIMIT) || 60);

// Ficha pública del equipo (sin costo, sin proveedor ni vendedor, sin IMEI completo)
r.get('/e/:token', (req, res) => {
  if (!take([{ key: `pub-dev:${req.ip}`, limit: pubLimit(), windowMs: 60_000 }])) {
    return res.status(429).send('Demasiadas consultas. Esperá un minuto e intentá de nuevo.');
  }
  const d = q.get('SELECT * FROM devices WHERE public_token=? AND deleted_at IS NULL', String(req.params.token).slice(0, 40));
  const s = getSettings();
  res.set('X-Robots-Tag', 'noindex').set('Cache-Control', 'no-store');
  if (!d || !d.published || ['baja', 'preparacion'].includes(d.status)) {
    return res.status(404).send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><main style="margin-top:40px"><div class="card"><h1>Publicación no disponible</h1><p class="m">Este equipo ya no está publicado. Consultanos por otros equipos en ${esc(s.business_name)}.</p></div></main>`);
  }
  const photos = q.all('SELECT filename FROM device_photos WHERE device_id=? ORDER BY sort, id', d.id);
  const base = publicUrl(req);
  const title = `${TYPE[d.type] || 'Equipo'} ${d.brand} ${d.model}${d.storage ? ` ${d.storage}` : ''}`;
  const sold = d.status === 'vendido';
  const waRaw = s.whatsapp || s.phone || '';
  const waMsg = `Hola! Me interesa el ${title} (${d.code}) que vi en ${base}/e/${d.public_token}`;
  const waHref = waRaw ? waLink(waRaw, waMsg, s.wa_country || '549') : '';
  const warranty = d.warranty_days ?? (d.condition === 'nuevo' ? s.device_warranty_new : s.device_warranty_used);
  res.send(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · ${esc(s.business_name)}</title><link rel="icon" href="/img/favicon.png">
<meta property="og:title" content="${esc(title)}${sold ? ' (vendido)' : ` · ${esc(money(d.price))}`}"><meta property="og:description" content="${esc([COND[d.condition], d.storage, d.color, warranty > 0 ? `Garantía ${warranty} días` : null].filter(Boolean).join(' · '))} — ${esc(s.business_name)}">
${photos[0] ? `<meta property="og:image" content="${esc(`${base}/uploads/${photos[0].filename}`)}">` : ''}<meta property="og:type" content="product"><meta name="robots" content="noindex">
<style>${css}</style></head><body><div class="top"><div class="in"><img src="/img/logo-blanco.png" alt=""><div><b>${esc(s.business_name)}</b><div style="opacity:.85;font-size:13px">${esc(s.business_tagline || '')}</div></div></div></div>
<main><div class="card">${photos.length ? `<div class="gal">${photos.map((p) => `<img src="/uploads/${esc(p.filename)}" alt="" loading="lazy">`).join('')}</div>${photos.length > 1 ? '<div class="m" style="text-align:center;margin-top:6px">Deslizá para ver más fotos</div>' : ''}` : ''}
<h1>${esc(title)}</h1><div><span class="tag">${esc(COND[d.condition] || '')}</span>${sold ? '<span class="tag no">Vendido</span>' : d.status === 'reservado' ? '<span class="tag no">Reservado</span>' : ''}${warranty > 0 ? `<span class="tag">Garantía ${esc(warranty)} días</span>` : ''}</div>
${sold ? '' : `<div class="price" style="margin-top:10px">${esc(money(d.price))}</div>`}
${d.public_description ? `<p>${esc(d.public_description).replace(/\n/g, '<br>')}</p>` : ''}</div>
<div class="card"><table>${featureList(d).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}<tr><td>Código</td><td>${esc(d.code)}</td></tr></table></div>
${!sold && waHref ? `<a class="wa" href="${esc(waHref)}">Consultar por WhatsApp</a>` : ''}
<p class="m" style="text-align:center">${esc([s.address, s.hours].filter(Boolean).join(' · '))}</p></main></body></html>`);
});

// Comprobante de venta (requiere sesión con permiso de equipos)
r.get('/imprimir/equipo/:id', (req, res) => {
  if (!req.user) return res.redirect('/#/login');
  if (!can(req.user, 'devices.view')) return res.status(403).send('Sin permiso');
  const d = q.get('SELECT * FROM devices WHERE id=? AND deleted_at IS NULL', Number(req.params.id));
  if (!d || d.status !== 'vendido') return res.status(404).send('El equipo no existe o todavía no se vendió');
  const s = getSettings();
  const c = q.get('SELECT * FROM customers WHERE id=?', d.customer_id) || {};
  const sale = q.get('SELECT * FROM sales WHERE id=?', d.sale_id) || {};
  const items = q.all('SELECT description, qty, unit_price FROM sale_items WHERE sale_id=?', d.sale_id);
  const dep = q.get("SELECT deposit FROM device_reservations WHERE device_id=? AND status='convertida' ORDER BY id DESC", d.id)?.deposit || 0;
  const title = `${TYPE[d.type] || 'Equipo'} ${d.brand} ${d.model}${d.storage ? ` ${d.storage}` : ''}`;
  const rawDays = d.warranty_until && d.sold_at ? Math.round((Date.parse(d.warranty_until) - Date.parse(String(d.sold_at).slice(0, 10))) / 86400000) : NaN;
  const wDays = Number.isFinite(rawDays) && rawDays >= 0 ? rawDays : (d.warranty_days ?? 0);
  const warrantyHtml = d.warranty_until && wDays > 0
    ? `<b>${esc(wDays)} días, hasta el ${esc(fdate(d.warranty_until))}.</b> ${esc(s.device_terms || '')}`
    : `<b>Sin garantía.</b> ${esc(s.device_terms || '')}`;
  res.set('Cache-Control', 'no-store').send(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Comprobante ${esc(d.code)}</title>
<style>@page{size:A4;margin:14mm}body{font-family:Arial,Helvetica,sans-serif;color:#111;font-size:12.5px;max-width:780px;margin:0 auto}h1{font-size:18px;margin:0}h2{font-size:14px;margin:18px 0 6px;border-bottom:1px solid #999;padding-bottom:3px}
table{width:100%;border-collapse:collapse}td,th{padding:5px 4px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}.r{text-align:right}.hd{display:flex;justify-content:space-between;gap:20px;align-items:flex-start}
.sig{display:flex;gap:40px;margin-top:50px}.sig div{flex:1;border-top:1px solid #000;padding-top:4px;text-align:center}.bc svg{height:44px;width:200px}.no-print{margin:12px 0}@media print{.no-print{display:none}}</style></head><body>
<div class="no-print"><button onclick="print()">Imprimir</button></div>
<div class="hd"><div><h1>${esc(s.business_name)}</h1><div>${esc([s.address, s.phone, s.email].filter(Boolean).join(' · '))}</div>${s.cuit ? `<div>CUIT ${esc(s.cuit)}</div>` : ''}</div>
<div style="text-align:right"><b>Comprobante de venta de equipo</b><div>Venta #${esc(d.sale_id)} · ${esc(fdate(d.sold_at))}</div><div class="bc">${barcodeSvg(d.code, { height: 40 })}</div><div style="font-size:10px">Documento no válido como factura</div></div></div>
<h2>Cliente</h2><div>${esc(c.name || '')}${c.dni ? ` · DNI ${esc(c.dni)}` : ''}${c.phone ? ` · Tel. ${esc(c.phone)}` : ''}</div>
<h2>Equipo</h2><table><tr><td style="width:30%">Equipo</td><td><b>${esc(title)}</b> (${esc(COND[d.condition] || '')})</td></tr>
${d.imei ? `<tr><td>IMEI</td><td>${esc(d.imei)}${d.imei2 ? ` / ${esc(d.imei2)}` : ''}</td></tr>` : ''}${d.serial ? `<tr><td>N.º de serie</td><td>${esc(d.serial)}</td></tr>` : ''}
${featureList(d).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>
<h2>Pago</h2><table>${items.map((i) => `<tr><td>${esc(i.description)}</td><td class="r">${esc(money(i.unit_price * i.qty))}</td></tr>`).join('')}
<tr><td><b>Total</b></td><td class="r"><b>${esc(money(sale.total))}</b></td></tr>${dep ? `<tr><td>Seña cobrada antes</td><td class="r">${esc(money(dep))}</td></tr><tr><td>Cobrado hoy</td><td class="r">${esc(money(sale.total - dep))}</td></tr>` : ''}
<tr><td>Medio de pago</td><td class="r">${esc(sale.method || '')}</td></tr></table>
<h2>Garantía</h2><p>${warrantyHtml}</p>
<div class="sig"><div>Firma del cliente</div><div>Aclaración y DNI</div><div>Por ${esc(s.business_name)}</div></div></body></html>`);
});

// Etiqueta adhesiva para equipo en venta (50x25 mm o 60x40 mm)
r.get('/imprimir/etiqueta/equipo/:id', (req, res) => {
  if (!req.user) return res.redirect('/#/login');
  if (!can(req.user, 'devices.view')) return res.status(403).send('Sin permiso');
  const d = q.get('SELECT * FROM devices WHERE id=? AND deleted_at IS NULL', Number(req.params.id));
  if (!d) return res.status(404).send('Equipo no encontrado');
  const s = getSettings();
  const sz = ['50x25', '60x40'].includes(req.query.size) ? req.query.size : (s.label_size || '50x25');
  const [w, h] = sz === '60x40' ? [60, 40] : [50, 25];
  const showPrice = req.query.price !== '0';
  const name = `${d.brand} ${d.model}${d.storage ? ' ' + d.storage : ''}`.trim();
  const sub = [COND[d.condition], d.color, d.imei ? `IMEI …${d.imei.slice(-4)}` : d.serial ? `S/N ${d.serial.slice(-6)}` : ''].filter(Boolean).join(' · ');
  res.set('Cache-Control', 'no-store').send(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Etiqueta ${esc(d.code)}</title><link rel="icon" href="/img/favicon.png">
<style>
@page{size:${w}mm ${h}mm;margin:0}*{box-sizing:border-box}
body{margin:0;font-family:Arial,Helvetica,sans-serif;background:#E4E4E7;color:#000}
.bar{position:sticky;top:0;background:#18181B;color:#fff;padding:10px;display:flex;gap:8px;justify-content:center;align-items:center;flex-wrap:wrap;font-size:13px}
.bar a,.bar button{background:#3F3F46;color:#fff;border:0;padding:7px 12px;border-radius:7px;font-weight:600;cursor:pointer;text-decoration:none;font-size:13px}
.bar .on,.bar .pri{background:#5B21B6}
.wrap{display:flex;justify-content:center;padding:24px}
.lbl{width:${w}mm;height:${h}mm;background:#fff;padding:${sz === '60x40' ? '2.5mm 3mm' : '1.5mm 2mm'};display:flex;flex-direction:column;justify-content:space-between;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,.18)}
.row{display:flex;justify-content:space-between;align-items:baseline;gap:2mm}
.biz{font-size:${sz === '60x40' ? '8px' : '7px'};font-weight:700;text-transform:uppercase;letter-spacing:.3px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.code{font-size:${sz === '60x40' ? '10px' : '8.5px'};font-weight:800;font-family:monospace}
.name{font-size:${sz === '60x40' ? '11.5px' : '9px'};font-weight:700;line-height:1.15;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.sub{font-size:${sz === '60x40' ? '8.5px' : '7px'};color:#222;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.pr{font-size:${sz === '60x40' ? '14px' : '10.5px'};font-weight:800}
.bc{text-align:center;line-height:0}.bc svg{max-width:100%;height:${sz === '60x40' ? '11mm' : '7.5mm'}}
@media print{body{background:#fff}.bar{display:none!important}.wrap{padding:0}.lbl{box-shadow:none}}
</style></head><body>
<div class="bar">
  <a class="${sz === '50x25' ? 'on' : ''}" href="?size=50x25&price=${showPrice ? '1' : '0'}">50×25 mm</a>
  <a class="${sz === '60x40' ? 'on' : ''}" href="?size=60x40&price=${showPrice ? '1' : '0'}">60×40 mm</a>
  <a href="?size=${sz}&price=${showPrice ? '0' : '1'}">${showPrice ? 'Ocultar precio' : 'Mostrar precio'}</a>
  <button class="pri" onclick="window.print()">Imprimir etiqueta</button>
  <button onclick="window.close()">Cerrar</button>
</div>
<div class="wrap"><div class="lbl">
  <div class="row"><span class="biz">${esc(s.business_name)}</span><span class="code">${esc(d.code)}</span></div>
  <div>
    <div class="name">${esc(name)}</div>
    <div class="row"><span class="sub">${esc(sub)}</span>${showPrice && d.price > 0 ? `<span class="pr">${esc(money(d.price))}</span>` : ''}</div>
  </div>
  <div class="bc">${barcodeSvg(d.code, { height: sz === '60x40' ? 30 : 22, showText: false })}</div>
</div></div>
</body></html>`);
});

export default r;
