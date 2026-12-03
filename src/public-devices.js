// Páginas de equipos en venta:
//   /e/:token                → ficha pública para compartir por WhatsApp (fotos, características y precio; sin costos ni IMEI)
//   /imprimir/equipo/:id     → comprobante de venta con garantía (requiere sesión)
import { Router } from 'express';
import { q } from './db.js';
import { getSettings, esc, money, fdate, publicUrl } from './util.js';
import { can } from './auth.js';
import { svg as barcodeSvg } from './barcode.js';

const r = Router();
const TYPE = { celular: 'Celular', notebook: 'Notebook', pc: 'PC', tablet: 'Tablet', otro: 'Equipo' };
const COND = { nuevo: 'Nuevo', usado: 'Usado', reacondicionado: 'Reacondicionado' };
const SPEC = { cpu: 'Procesador', gpu: 'Placa de video', screen: 'Pantalla', disk_type: 'Disco', os: 'Sistema operativo', battery_cycles: 'Ciclos de batería', keyboard: 'Teclado', charger: 'Cargador', other: 'Otros' };
const specs = (d) => { try { return JSON.parse(d.specs || '{}'); } catch { return {}; } };
export function featureList(d) {
  const f = [['Estado', COND[d.condition] || d.condition], ['Almacenamiento', d.storage], ['Memoria RAM', d.ram], ['Color', d.color],
    ['Salud de batería', d.battery_health != null ? `${d.battery_health}%` : null]];
  for (const [k, v] of Object.entries(specs(d))) f.push([SPEC[k] || k, v]);
  f.push(['Estética', d.cosmetic], ['Incluye', d.includes]);
  return f.filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '');
}
const css = `:root{--p:#5B21B6;--bg:#F4F4F5;--card:#fff;--t:#18181B;--m:#71717A;--b:#E4E4E7}
@media (prefers-color-scheme:dark){:root{--bg:#0B0B0F;--card:#16161B;--t:#F4F4F5;--m:#A1A1AA;--b:#2A2A32}}
*{box-sizing:border-box}body{margin:0;font-family:Inter,'Segoe UI',system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--t)}
.top{background:linear-gradient(135deg,#4C1D95,#5B21B6 55%,#7C3AED);color:#fff;padding:22px 18px 60px}.top .in{max-width:640px;margin:0 auto;display:flex;align-items:center;gap:12px}.top img{height:40px}.top b{font-size:18px}
main{max-width:640px;margin:-44px auto 40px;padding:0 12px}.card{background:var(--card);border:1px solid var(--b);border-radius:18px;padding:18px;margin-bottom:14px}
.gal{display:flex;gap:8px;overflow-x:auto;scroll-snap-type:x mandatory;border-radius:14px}.gal img{width:100%;flex:0 0 100%;aspect-ratio:1;object-fit:cover;border-radius:14px;scroll-snap-align:center;background:#000}
h1{font-size:22px;margin:14px 0 4px}.price{font-size:30px;font-weight:800;color:var(--p)}@media (prefers-color-scheme:dark){.price{color:#C4B5FD}}
.tag{display:inline-block;padding:3px 10px;border-radius:99px;font-size:12px;font-weight:600;background:#EDE9FE;color:#5B21B6;margin-right:6px}
.tag.no{background:#FEE2E2;color:#991B1B}table{width:100%;border-collapse:collapse}td{padding:9px 0;border-bottom:1px solid var(--b);font-size:14px;vertical-align:top}td:first-child{color:var(--m);width:42%}
.wa{display:flex;align-items:center;justify-content:center;gap:8px;background:#16A34A;color:#fff;text-decoration:none;font-weight:700;padding:14px;border-radius:14px;font-size:16px}
.m{color:var(--m);font-size:13px}p{line-height:1.5}`;

r.get('/e/:token', (req, res) => {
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
  const wa = String(s.whatsapp || s.phone || '').replace(/\D/g, '');
  const waNum = wa ? (wa.startsWith(s.wa_country || '549') ? wa : `${s.wa_country || '549'}${wa.replace(/^0/, '')}`) : '';
  const waText = encodeURIComponent(`Hola! Me interesa el ${title} (${d.code}) que vi en ${base}/e/${d.public_token}`);
  const warranty = d.warranty_days ?? (d.condition === 'nuevo' ? s.device_warranty_new : s.device_warranty_used);
  res.send(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · ${esc(s.business_name)}</title><link rel="icon" href="/img/favicon.png">
<meta property="og:title" content="${esc(title)}${sold ? ' (vendido)' : ` · ${esc(money(d.price))}`}"><meta property="og:description" content="${esc([COND[d.condition], d.storage, d.color, `Garantía ${warranty} días`].filter(Boolean).join(' · '))} — ${esc(s.business_name)}">
${photos[0] ? `<meta property="og:image" content="${esc(`${base}/uploads/${photos[0].filename}`)}">` : ''}<meta property="og:type" content="product"><meta name="robots" content="noindex">
<style>${css}</style></head><body><div class="top"><div class="in"><img src="/img/logo-blanco.png" alt=""><div><b>${esc(s.business_name)}</b><div style="opacity:.85;font-size:13px">${esc(s.business_tagline || '')}</div></div></div></div>
<main><div class="card">${photos.length ? `<div class="gal">${photos.map((p) => `<img src="/uploads/${esc(p.filename)}" alt="" loading="lazy">`).join('')}</div>${photos.length > 1 ? '<div class="m" style="text-align:center;margin-top:6px">Deslizá para ver más fotos</div>' : ''}` : ''}
<h1>${esc(title)}</h1><div><span class="tag">${esc(COND[d.condition] || '')}</span>${sold ? '<span class="tag no">Vendido</span>' : d.status === 'reservado' ? '<span class="tag no">Reservado</span>' : ''}<span class="tag">Garantía ${esc(warranty)} días</span></div>
${sold ? '' : `<div class="price" style="margin-top:10px">${esc(money(d.price))}</div>`}
${d.public_description ? `<p>${esc(d.public_description).replace(/\n/g, '<br>')}</p>` : ''}</div>
<div class="card"><table>${featureList(d).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}<tr><td>Código</td><td>${esc(d.code)}</td></tr></table></div>
${!sold && waNum ? `<a class="wa" href="https://wa.me/${waNum}?text=${waText}">Consultar por WhatsApp</a>` : ''}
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
<h2>Garantía</h2><p><b>${esc(Math.round((Date.parse(d.warranty_until) - Date.parse(d.sold_at.slice(0, 10))) / 86400000))} días, hasta el ${esc(fdate(d.warranty_until))}.</b> ${esc(s.device_terms || '')}</p>
<div class="sig"><div>Firma del cliente</div><div>Aclaración y DNI</div><div>Por ${esc(s.business_name)}</div></div></body></html>`);
});

export default r;
