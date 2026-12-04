// Páginas públicas: seguimiento del cliente (/t/:token), aprobación de presupuesto, QR e impresión A4
import { Router } from 'express';
import QRCode from 'qrcode';
import { q } from './db.js';
import { getSettings, esc, money, fdate, fdatetime, publicUrl, fill, notify, waLink } from './util.js';
import { getOrder, getOrderByToken, customerItems as orderItems, addEvent, setStatus, statusByKind } from './orders-core.js';
import { phoneSvg, MARK_TYPES } from './diagram.js';

const r = Router();

// Un presupuesto enviado vence a los "budget_validity_days" días (0 o vacío = no vence)
export function budgetExpired(o, s) {
  const days = Number(s.budget_validity_days) || 0;
  if (!days || !o.budget_sent_at) return false;
  const sent = new Date(String(o.budget_sent_at).replace(' ', 'T'));
  return !Number.isNaN(sent.getTime()) && Date.now() - sent.getTime() > days * 86400000;
}

const qrSvg = (text) => QRCode.toString(text, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#18181B', light: '#FFFFFF00' } });

// Solo para usuarios del sistema o para links del propio negocio (no es un generador de QR abierto).
r.get('/qr.svg', async (req, res) => {
  const text = String(req.query.text || '').slice(0, 600);
  if (!text) return res.status(400).end();
  if (!req.user && !text.startsWith(publicUrl(req))) return res.status(403).end();
  res.type('image/svg+xml').send(await qrSvg(text));
});

// ---------- Seguimiento público ----------
function trackingPage(o, s, req, flash = '') {
  const steps = q.all("SELECT * FROM statuses WHERE kind NOT IN ('cancelled') ORDER BY sort");
  const curIdx = steps.findIndex((x) => x.id === o.status_id);
  const items = orderItems(o.id);
  const events = q.all('SELECT * FROM order_events WHERE order_id=? AND public=1 ORDER BY id DESC', o.id);
  const photos = q.all('SELECT * FROM order_photos WHERE order_id=? AND public=1', o.id);
  const showBudget = items.length > 0 && o.status_kind !== 'cancelled';
  const expired = budgetExpired(o, s);
  const canAnswer = o.budget_status === 'enviado' && !expired;
  const wa = s.whatsapp || s.phone;
  const budgetLabel = { enviado: 'Pendiente de aprobación', aprobado: 'Aprobado ✅', rechazado: 'Rechazado' }[o.budget_status] || '';
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Orden ${esc(o.code)} · ${esc(s.business_name)}</title><link rel="icon" href="/img/favicon.png"><meta name="robots" content="noindex">
<style>
:root{--p:#5B21B6;--bg:#F4F4F5;--card:#fff;--t:#18181B;--m:#71717A;--b:#E4E4E7;--soft:#EDE9FE}
@media (prefers-color-scheme:dark){:root{--bg:#0B0B0F;--card:#16161B;--t:#F4F4F5;--m:#A1A1AA;--b:#2A2A32;--soft:#2E1065}}
*{box-sizing:border-box}body{margin:0;font-family:Inter,'Segoe UI',system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--t)}
.top{background:linear-gradient(135deg,#4C1D95,#5B21B6 55%,#7C3AED);color:#fff;padding:28px 20px 70px}
.top .in{max-width:640px;margin:0 auto;display:flex;align-items:center;gap:14px}.top img{height:46px}
.top h1{margin:0;font-size:20px}.top p{margin:2px 0 0;opacity:.85;font-size:13px}
main{max-width:640px;margin:-50px auto 40px;padding:0 14px}
.card{background:var(--card);border:1px solid var(--b);border-radius:18px;padding:20px;margin-bottom:14px;box-shadow:0 8px 24px rgba(0,0,0,.05)}
.code{font-size:13px;color:var(--m)}.big{font-size:22px;font-weight:700;margin:4px 0 10px}
.badge{display:inline-flex;align-items:center;gap:8px;padding:8px 14px;border-radius:999px;font-weight:600;font-size:15px}
.dot{width:9px;height:9px;border-radius:50%;background:currentColor}
.steps{display:flex;gap:4px;margin-top:18px}.steps div{flex:1;height:6px;border-radius:4px;background:var(--b)}.steps .on{background:var(--p)}
.stepl{display:flex;justify-content:space-between;font-size:11px;color:var(--m);margin-top:6px}
h2{font-size:15px;margin:0 0 12px}.row{display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px dashed var(--b);font-size:14px;gap:10px}
.row:last-child{border:0}.tot{font-weight:700;font-size:17px}.m{color:var(--m)}
.btns{display:flex;gap:10px;margin-top:16px;flex-wrap:wrap}.btn{flex:1;border:0;border-radius:12px;padding:13px 16px;font-size:15px;font-weight:600;cursor:pointer;text-align:center;text-decoration:none;font-family:inherit}
.ok{background:var(--p);color:#fff}.no{background:transparent;color:var(--t);border:1px solid var(--b)}.wa{background:#16A34A;color:#fff}
.tl{list-style:none;margin:0;padding:0}.tl li{position:relative;padding:0 0 14px 22px;font-size:14px}.tl li:before{content:'';position:absolute;left:4px;top:5px;width:9px;height:9px;border-radius:50%;background:var(--p)}
.tl li:after{content:'';position:absolute;left:8px;top:16px;bottom:0;width:1px;background:var(--b)}.tl li:last-child:after{display:none}.tl small{display:block;color:var(--m);font-size:12px}
.ph{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.ph img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:10px}
.flash{background:var(--soft);color:var(--t);border-radius:12px;padding:12px 14px;margin-bottom:14px;font-weight:500}
.kv{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;font-size:14px}.kv b{color:var(--m);font-weight:500}
footer{text-align:center;color:var(--m);font-size:12px;margin-top:20px}
</style></head><body>
<div class="top"><div class="in"><img src="/img/logo-blanco.png" alt=""><div><h1>${esc(s.business_name)}</h1><p>${esc(s.business_tagline || '')}</p></div></div></div>
<main>
${flash ? `<div class="flash">${esc(flash)}</div>` : ''}
<div class="card">
  <div class="code">Orden ${esc(o.code)} · Ingresó el ${fdate(o.created_at)}</div>
  <div class="big">${esc([o.brand, o.model].filter(Boolean).join(' ') || 'Tu equipo')}</div>
  <span class="badge" style="color:${esc(o.status_color)};background:${esc(o.status_color)}1f"><span class="dot"></span>${esc(o.status_name)}</span>
  ${o.status_kind !== 'cancelled' && curIdx >= 0 ? `<div class="steps">${steps.map((x, i) => `<div class="${i <= curIdx ? 'on' : ''}"></div>`).join('')}</div><div class="stepl"><span>${esc(steps[0].name)}</span><span>${esc(steps[steps.length - 1].name)}</span></div>` : ''}
  ${o.due_date && !['delivered', 'cancelled', 'ready'].includes(o.status_kind) ? `<p class="m" style="margin:14px 0 0;font-size:14px">Fecha estimada de entrega: <b>${fdate(o.due_date)}</b></p>` : ''}
  ${o.warranty_until ? `<p style="margin:14px 0 0;font-size:14px">🛡️ Garantía vigente hasta el <b>${fdate(o.warranty_until)}</b></p>` : ''}
</div>
<div class="card"><h2>Detalle</h2><div class="kv">
  <b>Cliente</b><span>${esc(o.customer_name)}</span>
  <b>Falla declarada</b><span>${esc(o.problem || '—')}</span>
  ${o.diagnosis ? `<b>Diagnóstico</b><span>${esc(o.diagnosis)}</span>` : ''}
</div></div>
${showBudget ? `<div class="card"><h2>Presupuesto ${budgetLabel ? `<span class="m" style="font-weight:500">· ${budgetLabel}</span>` : ''}</h2>
  ${items.map((i) => `<div class="row"><span>${esc(i.description)}${i.qty != 1 ? ` <span class="m">x${i.qty}</span>` : ''}</span><span>${money(i.qty * i.unit_price)}</span></div>`).join('')}
  <div class="row tot"><span>Total</span><span>${money(o.total)}</span></div>
  ${o.paid > 0 ? `<div class="row"><span class="m">Pagado / seña</span><span>${money(o.paid)}</span></div><div class="row"><span class="m">Saldo</span><span>${money(Math.max(o.balance, 0))}</span></div>` : ''}
  ${canAnswer ? `<form method="post" action="/t/${esc(o.token)}/presupuesto" class="btns">
    <button class="btn ok" name="decision" value="aprobar">Aprobar presupuesto</button>
    <button class="btn no" name="decision" value="rechazar" onclick="return confirm('¿Seguro que querés rechazar el presupuesto?')">Rechazar</button></form>
    <p class="m" style="font-size:12px;margin:10px 0 0">Validez: ${esc(s.budget_validity_days)} días desde el envío.</p>` : ''}
  ${o.budget_status === 'enviado' && expired ? `<p class="m" style="margin:12px 0 0">Este presupuesto venció (validez ${esc(s.budget_validity_days)} días). Escribinos para actualizarlo.</p>` : ''}
</div>` : ''}
${photos.length ? `<div class="card"><h2>Fotos</h2><div class="ph">${photos.map((p) => `<a href="/uploads/${esc(p.filename)}" target="_blank"><img src="/uploads/${esc(p.filename)}" alt=""></a>`).join('')}</div></div>` : ''}
<div class="card"><h2>Historial</h2><ul class="tl">${events.map((e) => `<li>${esc(e.message)}<small>${fdatetime(e.created_at)}</small></li>`).join('') || '<li>Sin novedades todavía</li>'}</ul></div>
<div class="card"><h2>¿Consultas?</h2><div class="kv">
  ${s.address ? `<b>Dirección</b><span>${esc(s.address)}</span>` : ''}${s.hours ? `<b>Horario</b><span>${esc(s.hours)}</span>` : ''}${s.phone ? `<b>Teléfono</b><span>${esc(s.phone)}</span>` : ''}
</div>${wa ? `<div class="btns"><a class="btn wa" href="${esc(waLink(wa, `Hola! Consulto por mi orden ${o.code}`, s.wa_country))}">Escribinos por WhatsApp</a></div>` : ''}</div>
<footer>${esc(s.business_name)} · Esta página se actualiza automáticamente con cada novedad.</footer>
</main></body></html>`;
}

r.get('/t/:token', (req, res) => {
  const o = getOrderByToken(req.params.token);
  if (!o) return res.status(404).send('<h2 style="font-family:sans-serif;text-align:center;margin-top:60px">Orden no encontrada</h2>');
  const flash = { aprobado: '¡Gracias! Registramos tu aprobación. Ya seguimos con la reparación.', rechazado: 'Registramos que rechazaste el presupuesto. Te contactamos para coordinar el retiro.' }[req.query.r] || '';
  res.send(trackingPage(o, getSettings(), req, flash));
});

r.post('/t/:token/presupuesto', (req, res) => {
  const o = getOrderByToken(req.params.token);
  if (!o) return res.status(404).send('Orden no encontrada');
  if (o.budget_status === 'enviado' && !budgetExpired(o, getSettings())) {
    const ok = req.body?.decision === 'aprobar';
    q.run("UPDATE orders SET budget_status=?, budget_answered_at=datetime('now','localtime') WHERE id=?", ok ? 'aprobado' : 'rechazado', o.id);
    addEvent(o.id, 'budget', ok ? 'El cliente aprobó el presupuesto' : 'El cliente rechazó el presupuesto', true, null);
    notify(`${o.customer_name} ${ok ? 'aprobó' : 'rechazó'} el presupuesto de la orden ${o.code}`, `#/ordenes/${o.id}`);
    if (ok && ['open', 'budget'].includes(o.status_kind)) { const rs = statusByKind('repair'); if (rs) setStatus(o, rs.id, null, '', true); }
    return res.redirect(303, `/t/${o.token}?r=${ok ? 'aprobado' : 'rechazado'}`);
  }
  res.redirect(303, `/t/${o.token}`);
});

// ---------- Impresión A4 ----------
r.get('/imprimir/:kind/:id', async (req, res, next) => {
  try {
    if (!req.user) return res.redirect('/#/login');
    const o = getOrder(req.params.id);
    const s = getSettings();
    const kind = ['orden', 'presupuesto', 'entrega'].includes(req.params.kind) ? req.params.kind : 'orden';
    const items = orderItems(o.id);
    const link = `${publicUrl(req)}/t/${o.token}`;
    const qr = await qrSvg(link);
    const title = { orden: 'Orden de servicio', presupuesto: 'Presupuesto', entrega: 'Comprobante de entrega' }[kind];
    const checklist = kind === 'entrega' ? o.checklist_out : o.checklist_in;
    const ckItems = Object.entries(checklist || {});
    const ckLabel = { ok: '✔ OK', falla: '✖ Falla', np: '— No se pudo probar' };
    const terms = fill(s.order_terms, { validez: s.budget_validity_days }).split('\n').filter(Boolean);
    const payments = q.all("SELECT * FROM cash_movements WHERE order_id=? AND type='ingreso' ORDER BY id", o.id);
    res.send(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${title} ${esc(o.code)}</title><link rel="icon" href="/img/favicon.png">
<style>
@page{size:A4;margin:12mm}*{box-sizing:border-box}body{font-family:Inter,'Segoe UI',Arial,sans-serif;color:#18181B;font-size:11.5px;margin:0;background:#E4E4E7}
.page{width:210mm;min-height:297mm;margin:16px auto;background:#fff;padding:12mm;box-shadow:0 4px 30px rgba(0,0,0,.15)}
@media print{body{background:#fff}.page{margin:0;box-shadow:none;width:auto;min-height:auto;padding:0}.noprint{display:none!important}}
.head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #5B21B6;padding-bottom:10px}
.brand{display:flex;gap:12px;align-items:center}.brand img{height:54px}.brand h1{margin:0;font-size:22px;color:#5B21B6}.brand p{margin:2px 0 0;color:#52525B;font-size:11px;line-height:1.4}
.doc{text-align:right;display:flex;gap:12px;align-items:flex-start}.doc h2{margin:0;font-size:16px;text-transform:uppercase;letter-spacing:.5px}.doc .c{font-size:20px;font-weight:800;color:#5B21B6}.doc svg{width:78px;height:78px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px}.box{border:1px solid #E4E4E7;border-radius:10px;padding:10px}
.box h3{margin:0 0 6px;font-size:10px;text-transform:uppercase;color:#5B21B6;letter-spacing:.6px}.kv{display:grid;grid-template-columns:92px 1fr;gap:3px 8px}.kv b{color:#71717A;font-weight:500}
table{width:100%;border-collapse:collapse;margin-top:4px}th{text-align:left;font-size:10px;text-transform:uppercase;color:#71717A;border-bottom:1px solid #E4E4E7;padding:6px 4px}
td{padding:6px 4px;border-bottom:1px solid #F4F4F5}.r{text-align:right}.tot td{font-weight:700;font-size:13px;border:0}
.ck{display:grid;grid-template-columns:repeat(3,1fr);gap:3px 10px;font-size:10.5px}.ck .falla{color:#DC2626}.ck .np{color:#71717A}
.diag{display:flex;gap:14px;align-items:flex-start}.legend{font-size:10.5px;line-height:1.6}
.terms{font-size:9.5px;color:#52525B;margin-top:10px;padding-left:14px}.sign{display:flex;gap:40px;margin-top:34px}.sign div{flex:1;border-top:1px solid #A1A1AA;text-align:center;padding-top:4px;color:#71717A;font-size:10px}
.foot{margin-top:12px;font-size:10px;color:#71717A;text-align:center}.bar{position:sticky;top:0;background:#18181B;color:#fff;padding:10px;text-align:center}
.bar button{background:#5B21B6;color:#fff;border:0;padding:9px 18px;border-radius:8px;font-weight:600;cursor:pointer;font-size:14px;margin:0 4px}
</style></head><body>
<div class="bar noprint"><button onclick="window.print()">Imprimir / Guardar PDF</button><button onclick="window.close()" style="background:#3F3F46">Cerrar</button></div>
<div class="page">
<div class="head"><div class="brand"><img src="/img/logo-violeta.png" alt=""><div><h1>${esc(s.business_name)}</h1>
<p>${esc(s.business_tagline || '')}<br>${esc([s.address, s.phone, s.email].filter(Boolean).join(' · '))}${s.cuit ? `<br>CUIT ${esc(s.cuit)}` : ''}</p></div></div>
<div class="doc"><div><h2>${title}</h2><div class="c">${esc(o.code)}</div><div>${fdatetime(kind === 'entrega' ? o.delivered_at || o.updated_at : o.created_at)}</div></div>${qr}</div></div>
<div class="grid">
<div class="box"><h3>Cliente</h3><div class="kv"><b>Nombre</b><span>${esc(o.customer_name)}</span><b>Teléfono</b><span>${esc(o.customer_phone || '—')}</span>${o.customer_email ? `<b>Email</b><span>${esc(o.customer_email)}</span>` : ''}${o.customer_dni ? `<b>DNI</b><span>${esc(o.customer_dni)}</span>` : ''}</div></div>
<div class="box"><h3>Equipo</h3><div class="kv"><b>Equipo</b><span>${esc([o.brand, o.model].filter(Boolean).join(' ') || '—')}</span><b>IMEI / Serie</b><span>${esc(o.imei || '—')}</span>${o.color ? `<b>Color</b><span>${esc(o.color)}</span>` : ''}<b>Desbloqueo</b><span>${o.unlock_type && o.unlock_type !== 'ninguno' ? 'Registrado (' + esc(o.unlock_type) + ')' : 'Sin bloqueo / no informado'}</span>${o.accessories ? `<b>Accesorios</b><span>${esc(o.accessories)}</span>` : ''}</div></div>
</div>
<div class="box" style="margin-top:10px"><h3>Falla declarada</h3>${esc(o.problem || '—')}${o.diagnosis ? `<h3 style="margin-top:8px">Diagnóstico</h3>${esc(o.diagnosis)}` : ''}</div>
${kind !== 'presupuesto' && (ckItems.length || (o.damages || []).length) ? `<div class="grid">
<div class="box"><h3>${kind === 'entrega' ? 'Control de calidad al entregar' : 'Estado al ingresar'}</h3>${ckItems.length ? `<div class="ck">${ckItems.map(([k, v]) => `<span class="${esc(v)}">${esc(k)}: ${ckLabel[v] || esc(v)}</span>`).join('')}</div>` : '<span style="color:#71717A">Sin checklist</span>'}</div>
<div class="box"><h3>Daños visibles</h3>${(o.damages || []).length ? `<div class="diag">${phoneSvg('front', o.damages, { width: 52 })}${phoneSvg('back', o.damages, { width: 52 })}<div class="legend">${o.damages.map((m, i) => `<b>${i + 1}.</b> ${esc((MARK_TYPES[m.type] || MARK_TYPES.otro).label)} (${m.side === 'front' ? 'frente' : 'dorso'})${m.note ? ' — ' + esc(m.note) : ''}`).join('<br>')}</div></div>` : '<span style="color:#71717A">Sin daños marcados</span>'}</div>
</div>` : ''}
${items.length ? `<div class="box" style="margin-top:10px"><h3>${kind === 'orden' ? 'Presupuesto estimado' : 'Detalle'}</h3><table><thead><tr><th>Descripción</th><th class="r">Cant.</th><th class="r">Precio</th><th class="r">Subtotal</th></tr></thead><tbody>
${items.map((i) => `<tr><td>${esc(i.description)}</td><td class="r">${i.qty}</td><td class="r">${money(i.unit_price)}</td><td class="r">${money(i.qty * i.unit_price)}</td></tr>`).join('')}
<tr class="tot"><td colspan="3" class="r">Total</td><td class="r">${money(o.total)}</td></tr>
${o.paid > 0 ? `<tr><td colspan="3" class="r">Pagado${payments.length ? ` (${payments.map((p) => esc(p.method)).join(', ')})` : ''}</td><td class="r">${money(o.paid)}</td></tr>` : ''}
${o.on_account > 0 ? `<tr><td colspan="3" class="r">A cuenta corriente</td><td class="r">${money(o.on_account)}</td></tr>` : ''}
<tr><td colspan="3" class="r"><b>Saldo</b></td><td class="r"><b>${money(Math.max(o.balance, 0))}</b></td></tr></tbody></table>
${kind === 'presupuesto' ? `<p style="margin:8px 0 0">Validez del presupuesto: <b>${esc(s.budget_validity_days)} días</b>. Aprobalo online escaneando el código QR o en <b>${esc(link)}</b></p>` : ''}</div>` : ''}
${kind === 'entrega' && o.warranty_until ? `<div class="box" style="margin-top:10px;border-color:#5B21B6"><h3>Garantía</h3>La reparación tiene garantía de <b>${esc(o.warranty_days)} días</b>, válida hasta el <b>${fdate(o.warranty_until)}</b>, presentando este comprobante.</div>` : ''}
<ol class="terms">${terms.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>
<div class="sign"><div>Firma y aclaración del cliente</div><div>Por ${esc(s.business_name)}</div></div>
<div class="foot">Seguí tu reparación online escaneando el QR o en ${esc(link)}${s.hours ? ` · Horario: ${esc(s.hours)}` : ''}</div>
</div>${req.query.auto ? '<script>window.onload=()=>setTimeout(()=>window.print(),300)</script>' : ''}</body></html>`);
  } catch (e) { next(e); }
});

export default r;
