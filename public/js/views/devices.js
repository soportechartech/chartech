// Equipos en venta: listado, ficha, ingreso, libro de costos, fotos, reservas, venta y reporte.
import { state, can, api, $, $$, esc, icon, money, num, fdate, fdatetime, todayISO, qs, toast, fail, modal, confirmBox, formData, opts, badge, empty, loading, pageHead, debounce, copyText, resizeImage, lightbox, customerPicker, sellerPicker, quickSeller } from '../lib.js';
import { productSearch } from './widgets.js';
import { openCamera, camButton } from '../scan.js';
import { attachDevicePicker, quickChips, deviceQuick } from '../device-picker.js';

const TYPES = [['celular', 'Celular'], ['notebook', 'Notebook'], ['pc', 'PC de escritorio'], ['tablet', 'Tablet'], ['otro', 'Otro']];
const CONDS = [['usado', 'Usado'], ['nuevo', 'Nuevo'], ['reacondicionado', 'Reacondicionado']];
const ORIGINS = [['proveedor', 'Compra a proveedor'], ['particular', 'Compra a particular'], ['permuta', 'Permuta (lo entrega un cliente)'], ['abandonado', 'Abandonado en el taller']];
const ST = { preparacion: ['En preparación', '#F59E0B'], disponible: ['Disponible', '#16A34A'], reservado: ['Reservado', '#2563EB'], vendido: ['Vendido', '#71717A'], baja: ['De baja', '#DC2626'] };
const KIND = { compra: 'Compra', repuesto: 'Repuesto', mano_obra: 'Mano de obra', servicio: 'Servicio externo', otro: 'Otro gasto' };
const SPECS = [['cpu', 'Procesador'], ['screen', 'Pantalla'], ['gpu', 'Placa de video'], ['disk_type', 'Disco (SSD/HDD)'], ['os', 'Sistema operativo'], ['battery_cycles', 'Ciclos de batería'], ['keyboard', 'Teclado'], ['charger', 'Cargador'], ['other', 'Otros']];
const stBadge = (s) => badge(...(ST[s] || [s, '#71717A']).slice(0, 1).concat((ST[s] || [s, '#71717A'])[1]));
const title = (d) => `${d.brand} ${d.model}${d.storage ? ` ${d.storage}` : ''}`;
const costs = () => can('devices.edit'); // solo el administrador ve costos
const newKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
const pubBase = () => (state.settings.public_url || location.origin).replace(/\/$/, '');

// ---------- Listado ----------
export async function list(el, _, query) {
  let st = query.estado || 'stock';
  const tab = query.tab === 'reporte' && can('finance') ? 'reporte' : 'lista';
  el.innerHTML = pageHead('Equipos en venta', 'Celulares, notebooks y PC usados, nuevos o reacondicionados', `${can('finance') ? `<a class="btn" href="#/equipos${tab === 'reporte' ? '' : '?tab=reporte'}">${icon(tab === 'reporte' ? 'phone2' : 'chart')} ${tab === 'reporte' ? 'Ver equipos' : 'Reporte'}</a>` : ''}${can('devices.edit') ? `<button class="btn primary" id="nd">${icon('plus')} Ingresar equipo</button>` : ''}`) + '<div id="body"></div>';
  if ($('#nd')) $('#nd').onclick = () => deviceForm();
  if (tab === 'reporte') return report($('#body'));
  $('#body').innerHTML = `<div class="card"><div class="card-h" style="flex-wrap:wrap;gap:8px"><div class="seg" id="sts">${[['stock', 'En stock'], ['disponible', 'Disponibles'], ['reservado', 'Reservados'], ['preparacion', 'En preparación'], ['vendido', 'Vendidos'], ['todos', 'Todos']].map(([k, l]) => `<button data-s="${k}" class="${k === st ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="row wrap" style="gap:6px"><select id="ty" style="width:auto">${opts(TYPES, '', { empty: 'Todos los tipos' })}</select><div class="search" style="max-width:260px">${icon('search')}<input id="q" placeholder="Modelo, código, IMEI…"></div>${camButton('qcam')}</div></div><div class="card-b" id="grid">${loading()}</div></div>`;
  const load = async () => {
    const rows = await api.get('/devices' + qs({ status: st, type: $('#ty').value, q: $('#q').value.trim() }));
    $('#grid').innerHTML = rows.length ? `<div class="dev-grid">${rows.map((d) => `<a class="dev-card" href="#/equipos/${d.id}">
      <div class="dev-ph">${d.photo ? `<img src="/uploads/${esc(d.photo)}" alt="" loading="lazy">` : icon(d.type === 'celular' || d.type === 'tablet' ? 'phone2' : 'box', 34)}</div>
      <div class="dev-in"><div class="row between" style="gap:6px"><b class="t1">${esc(title(d))}</b>${stBadge(d.status)}</div>
      <div class="small muted">${esc(d.code)} · ${esc((CONDS.find((c) => c[0] === d.condition) || [, ''])[1])}${d.color ? ' · ' + esc(d.color) : ''}${d.imei_tail ? ` · IMEI …${esc(d.imei_tail)}` : ''}</div>
      <div class="row between mt-s"><b style="font-size:17px">${money(d.status === 'vendido' ? d.sold_price : d.price)}</b>${costs() ? `<span class="small ${d.profit < 0 ? 'danger-t' : 'muted'}">Ganancia ${money(d.profit)}${d.margin != null ? ` (${d.margin}%)` : ''}</span>` : ''}</div>
      <div class="small muted">${d.status === 'vendido' ? `Vendido ${fdate(d.sold_at)} a ${esc(d.customer_name || '')}` : `${d.days_in_stock} días en stock${d.stale ? ' · <span class="danger-t">estancado</span>' : ''}${d.reserved_by ? ` · reservado por ${esc(d.reserved_by)}` : ''}`}${costs() && d.pending_costs ? ` · <span class="danger-t">${d.pending_costs} trabajo(s) sin valorizar</span>` : ''}</div></div></a>`).join('')}</div>` : empty('No hay equipos para mostrar', 'phone2');
  };
  $$('[data-s]').forEach((b) => b.onclick = () => { st = b.dataset.s; $$('[data-s]').forEach((x) => x.classList.toggle('on', x === b)); load(); });
  $('#ty').onchange = load; $('#q').oninput = debounce(load, 250);
  $('#q').addEventListener('scan', (e) => { $('#q').value = e.detail.code; st = 'todos'; load(); });
  $('#qcam').onclick = () => openCamera((c) => { $('#q').value = c; st = 'todos'; $$('[data-s]').forEach((x) => x.classList.toggle('on', x.dataset.s === 'todos')); load(); });
  load().catch(fail);
}

// ---------- Ingreso / edición ----------
function deviceForm(d = null, onSaved) {
  const v = d || { type: 'celular', condition: 'usado', origin: 'proveedor', published: 1, specs: {} };
  const sp = v.specs || {};
  let seller = null; let vendor = null; let suppliers = [];
  const m = modal({ title: d ? `Editar ${esc(d.code)}` : 'Ingresar equipo', size: 'wide', body: `<form id="df" class="stack">
    <div class="fg c3"><label class="f">Tipo<select name="type">${opts(TYPES, v.type)}</select></label><label class="f">Estado<select name="condition">${opts(CONDS, v.condition)}</select></label><label class="f">Precio de venta<input name="price" data-num inputmode="decimal" value="${v.price ?? ''}"></label>
    <label class="f">Marca<input name="brand" value="${esc(v.brand || '')}" placeholder="Samsung, Motorola, Lenovo…"></label><label class="f">Modelo<input name="model" value="${esc(v.model || '')}" placeholder="Escribí y elegí: A15, G24, IdeaPad 3…"></label><label class="f">Color<input name="color" value="${esc(v.color || '')}"></label>
    <label class="f">Almacenamiento<input name="storage" value="${esc(v.storage || '')}" placeholder="128 GB"></label><label class="f">RAM<input name="ram" value="${esc(v.ram || '')}" placeholder="4 GB"></label><label class="f">Salud de batería %<input name="battery_health" inputmode="numeric" value="${v.battery_health ?? ''}"></label>
    <label class="f">IMEI<div class="row" style="gap:6px"><input name="imei" data-scan inputmode="numeric" value="${esc(v.imei || '')}" style="flex:1">${camButton('c-imei', 'Escanear IMEI')}</div></label><label class="f">IMEI 2<input name="imei2" data-scan inputmode="numeric" value="${esc(v.imei2 || '')}"></label>
    <label class="f">N.º de serie<div class="row" style="gap:6px"><input name="serial" data-scan value="${esc(v.serial || '')}" style="flex:1">${camButton('c-ser', 'Escanear número de serie')}</div></label></div>
    <div class="fg c3" id="pcspecs">${SPECS.map(([k, l]) => `<label class="f">${l}<input data-spec="${k}" value="${esc(sp[k] || '')}"></label>`).join('')}</div>
    <div class="fg c2"><label class="f">Incluye<input name="includes" value="${esc(v.includes || '')}" placeholder="Caja, cargador, funda…"></label><label class="f">Estado estético<input name="cosmetic" value="${esc(v.cosmetic || '')}" placeholder="Impecable, rayones leves…"></label>
    <label class="f">Descripción para la publicación<textarea name="public_description" rows="2">${esc(v.public_description || '')}</textarea></label><label class="f">Notas internas<textarea name="notes" rows="2">${esc(v.notes || '')}</textarea></label>
    <label class="f">Garantía (días)<input name="warranty_days" inputmode="numeric" value="${v.warranty_days ?? ''}" placeholder="Nuevo ${state.settings.device_warranty_new ?? 180} · usado ${state.settings.device_warranty_used ?? 90}"></label>
    <label class="f">Código de barras de fábrica<input name="barcode" data-scan value="${esc(v.barcode || '')}" placeholder="Opcional"></label></div>
    <label class="check"><input type="checkbox" name="published" ${v.published ? 'checked' : ''}> Ficha pública para compartir por WhatsApp</label>
    ${d ? '' : `<div class="card" style="padding:12px;background:var(--surface-2)"><b>Origen y costo de compra</b><div class="fg c3 mt-s"><label class="f">Origen<select name="origin">${opts(ORIGINS, v.origin)}</select></label>
      <label class="f" id="o-sup">Proveedor<select name="supplier_id"><option value="">—</option></select></label><div class="f" id="o-sel" hidden><span>Vendedor (a quién se lo compraste)</span><div id="sbox"></div></div><div class="f" id="o-cus" hidden><span>Cliente que lo entrega en permuta</span><div id="cbox"></div></div>
      <label class="f" id="o-ord" hidden>Orden (CT-00012)<input name="order_id" placeholder="CT-00012"></label>
      <label class="f">Precio de compra<input name="purchase_cost" data-num inputmode="decimal" placeholder="0"></label>
      <label class="check" id="o-paid"><input type="checkbox" name="paid_now" checked> Pagado ahora (sale de la caja)</label><label class="f" id="o-meth">Medio de pago<select name="pay_method">${opts(state.settings.payment_methods || ['Efectivo'])}</select></label>
      <label class="f">Estado inicial<select name="status">${opts([['preparacion', 'En preparación'], ['disponible', 'Disponible para la venta']], 'preparacion')}</select></label></div></div>`}</form>`,
  actions: [{ label: 'Cancelar' }, { label: d ? 'Guardar' : 'Ingresar equipo', cls: 'primary', onClick: async (el) => {
    const f = $('#df', el); const b = formData(f);
    b.published = $('[name=published]', f).checked;
    b.specs = Object.fromEntries($$('[data-spec]', f).map((i) => [i.dataset.spec, i.value.trim()]));
    if (!d) { b.paid_now = $('[name=paid_now]', f).checked; if (b.origin === 'permuta' && seller) b.seller_customer_id = seller.id; if (b.origin === 'particular' && vendor) b.seller_id = vendor.id; if (b.origin === 'particular' && !vendor) { toast('Indicá a quién le compraste el equipo', 'err'); return false; } if (b.origin === 'permuta' && !seller) { toast('Elegí el cliente que entrega el equipo', 'err'); return false; } }
    const r = d ? await api.put(`/devices/${d.id}`, b) : await api.post('/devices', b);
    toast(d ? 'Equipo actualizado' : `Equipo ingresado: ${r.code}`);
    if (onSaved) onSaved(); else location.hash = `#/equipos/${r.id}`;
  } }] });
  const el = m.el; const f = $('#df', el);
  const pcToggle = () => { $('#pcspecs', el).hidden = !['notebook', 'pc', 'tablet', 'otro'].includes($('[name=type]', f).value); };
  $('[name=type]', f).onchange = pcToggle; pcToggle();
  // Marca y modelo desde la lista; chips de color, almacenamiento y RAM
  attachDevicePicker({ brand: $('[name=brand]', f), model: $('[name=model]', f), imei: $('[name=imei]', f), type: () => $('[name=type]', f).value,
    onPick: (x) => { if (x.type && x.type !== $('[name=type]', f).value) { $('[name=type]', f).value = x.type; pcToggle(); } } });
  deviceQuick().then((qk) => {
    for (const [name, list] of [['color', qk.colors], ['storage', qk.storage], ['ram', qk.ram]]) {
      const inp = $(`[name=${name}]`, f); if (!inp || !list?.length) continue;
      const box = document.createElement('div'); box.style.marginTop = '6px'; inp.after(box);
      quickChips(box, name === 'color' ? list.slice(0, 10) : list, inp, { mode: 'set' });
    }
  });
  $('#c-imei', el).onclick = () => openCamera((c) => { $('[name=imei]', f).value = c.replace(/\D/g, ''); }, { title: 'Escanear IMEI (caja o *#06#)' });
  $('#c-ser', el).onclick = () => openCamera((c) => { $('[name=serial]', f).value = c; }, { title: 'Escanear número de serie' });
  if (!d) {
    api.get('/suppliers').then((s) => { suppliers = s; $('[name=supplier_id]', f).innerHTML = opts(suppliers.map((x) => [x.id, x.name]), '', { empty: '—' }); }).catch(() => {});
    const drawSeller = () => { const box = $('#cbox', el); if (seller) { box.innerHTML = `<div class="row between"><b>${esc(seller.name)}</b><button type="button" class="btn sm ghost" id="cx">Cambiar</button></div>`; $('#cx', box).onclick = () => { seller = null; drawSeller(); }; } else customerPicker(box, (c) => { seller = c; drawSeller(); }); };
    drawSeller();
    const drawVendor = () => { const box = $('#sbox', el); if (vendor) { box.innerHTML = `<div class="row between"><span><b>${esc(vendor.name)}</b>${vendor.dni ? ` <span class="small muted">DNI ${esc(vendor.dni)}</span>` : ''}</span><button type="button" class="btn sm ghost" id="sx">Cambiar</button></div>`; $('#sx', box).onclick = () => { vendor = null; drawVendor(); }; } else sellerPicker(box, (c) => { vendor = c; drawVendor(); }); };
    drawVendor();
    const og = () => { const o = $('[name=origin]', f).value; $('#o-sup', el).hidden = o !== 'proveedor'; $('#o-cus', el).hidden = o !== 'permuta'; $('#o-sel', el).hidden = o !== 'particular'; $('#o-ord', el).hidden = o !== 'abandonado'; $('#o-paid', el).hidden = o === 'abandonado' || o === 'permuta'; $('#o-meth', el).hidden = o === 'abandonado' || o === 'permuta'; if (o === 'permuta' || o === 'abandonado') $('[name=paid_now]', f).checked = false; };
    $('[name=origin]', f).onchange = og; og();
  }
}

// ---------- Ficha ----------
export async function detail(el, [id]) {
  const d = await api.get(`/devices/${id}`);
  const sell = can('devices.sell'); const edit = can('devices.edit'); const prep = can('devices.prep') || edit;
  const link = `${pubBase()}/e/${d.public_token}`;
  const fees = state.settings.payment_fees || {};
  const reload = () => detail(el, [id]);
  el.innerHTML = pageHead(title(d), `${d.code} · ${(TYPES.find((t) => t[0] === d.type) || [, ''])[1]} ${(CONDS.find((c) => c[0] === d.condition) || [, ''])[1].toLowerCase()}`, `
    ${d.published && ['disponible', 'reservado'].includes(d.status) ? `<button class="btn" id="wa">${icon('whatsapp')} Compartir</button><button class="btn" id="cp">${icon('link')} Link</button>` : ''}
    ${d.status === 'vendido' ? `<a class="btn" href="/imprimir/equipo/${d.id}" target="_blank">${icon('print')} Comprobante</a>` : ''}
    <a class="btn" href="/imprimir/etiqueta/equipo/${d.id}" target="_blank">${icon('barcode')} Etiqueta</a>
    ${edit && d.status !== 'vendido' ? `<button class="btn" id="ed">${icon('edit')} Editar</button>` : ''}
    ${sell && d.status === 'disponible' ? `<button class="btn" id="rs">${icon('calendar')} Reservar</button>` : ''}
    ${sell && ['disponible', 'reservado'].includes(d.status) ? `<button class="btn primary" id="sl">${icon('cart')} Vender</button>` : ''}`, '#/equipos') + `
  <div class="grid g2" style="align-items:start"><div class="stack">
    <div class="card"><div class="card-h"><h3>Fotos</h3>${prep ? `<label class="btn sm">${icon('camera', 14)} Agregar<input type="file" id="ph" accept="image/*" capture="environment" multiple hidden></label>` : ''}</div><div class="card-b"><div class="dev-photos">${d.photos.map((p, i) => `<div class="dev-thumb"><img src="/uploads/${esc(p.filename)}" data-lb="${esc(p.filename)}" alt="">${edit ? `<div class="row" style="gap:2px">${i ? `<button class="btn sm ghost icon" data-first="${p.id}" title="Usar como principal">★</button>` : ''}<button class="btn sm ghost icon" data-delph="${p.id}" title="Borrar">${icon('trash', 13)}</button></div>` : ''}</div>`).join('') || '<span class="muted small">Sin fotos. La primera foto es la que se ve al compartir.</span>'}</div></div></div>
    <div class="card"><div class="card-h"><h3>Características</h3>${stBadge(d.status)}</div><div class="card-b"><table class="kv">${[
      ['IMEI', [d.imei, d.imei2].filter(Boolean).join(' / ')], ['N.º de serie', d.serial], ['Almacenamiento', d.storage], ['RAM', d.ram], ['Color', d.color], ['Batería', d.battery_health != null ? d.battery_health + '%' : ''],
      ...SPECS.map(([k, l]) => [l, d.specs?.[k]]), ['Incluye', d.includes], ['Estética', d.cosmetic], ['Garantía', `${d.warranty_days_effective} días`], ['Código de barras', d.barcode], ['Notas', d.notes],
      ['Origen', `${(ORIGINS.find((o) => o[0] === d.origin) || [, d.origin])[1]}${d.supplier_name ? ' · ' + d.supplier_name : ''}${d.seller_name ? ' · ' + d.seller_name + (d.seller?.dni ? ` (DNI ${d.seller.dni})` : '') + (d.seller?.phone ? ` · ${d.seller.phone}` : '') : ''}${d.order_code ? ' · orden ' + d.order_code : ''}`], ['Ingresó', fdatetime(d.created_at)]]
      .filter(([, x]) => x).map(([k, x]) => `<tr><td class="muted">${esc(k)}</td><td>${esc(x)}</td></tr>`).join('')}</table>${d.public_description ? `<p class="small">${esc(d.public_description)}</p>` : ''}</div></div>
  </div><div class="stack">
    <div class="card"><div class="card-b"><div class="row between"><span class="muted">${d.status === 'vendido' ? 'Vendido en' : 'Precio'}</span><b style="font-size:26px">${money(d.status === 'vendido' ? d.sold_price : d.price)}</b></div>
      ${costs() ? `<div class="row between mt-s"><span class="muted">Costo total</span><b>${money(d.total_cost)}</b></div><div class="row between"><span class="muted">Ganancia${d.fee_absorbed ? ' (con comisión absorbida)' : ''}</span><b class="${d.profit < 0 ? 'danger-t' : 'ok-t'}">${money(d.profit)}${d.margin != null ? ` · ${d.margin}%` : ''}</b></div>${d.pending_costs ? `<div class="small danger-t mt-s">${d.pending_costs} trabajo(s) cargados sin importe: valorizalos para ver la ganancia real.</div>` : ''}` : ''}
      ${d.status === 'vendido' ? `<div class="small mt-s">Cliente: <b>${esc(d.customer_name || '')}</b> · ${fdate(d.sold_at)} · garantía hasta <b>${fdate(d.warranty_until)}</b></div>` : `<div class="small muted mt-s">${d.days_in_stock} días en stock</div>`}
      ${d.reservation ? `<div class="card mt-s" style="padding:10px;background:var(--surface-2)"><b>Reservado por ${esc(d.reservation.customer_name)}</b><div class="small">Seña ${money(d.reservation.deposit)} (${esc(d.reservation.method || '')}) · vence ${fdate(d.reservation.expires_at)}${d.reservation.expires_at < todayISO() ? ' · <span class="danger-t">vencida</span>' : ''}</div>${sell ? '<button class="btn sm mt-s" id="rc">Cancelar reserva</button>' : ''}</div>` : ''}
      ${edit && !['vendido', 'reservado'].includes(d.status) ? `<div class="row wrap mt" style="gap:6px">${d.status !== 'disponible' ? '<button class="btn sm" data-st="disponible">Marcar disponible</button>' : '<button class="btn sm" data-st="preparacion">Volver a preparación</button>'}${d.status !== 'baja' ? '<button class="btn sm ghost danger" data-st="baja">Dar de baja</button>' : ''}<button class="btn sm ghost danger" id="deldev" title="Eliminar equipo cargado por error">${icon('trash', 13)} Eliminar</button></div>` : ''}</div></div>
    <div class="card"><div class="card-h"><h3>${costs() ? 'Libro de costos' : 'Trabajos y repuestos'}</h3><div class="row" style="gap:6px">${edit && d.status !== 'vendido' ? `<button class="btn sm ghost" id="fixp" title="Corregir costo de compra">${icon('edit', 14)} Compra</button>` : ''}${prep && d.status !== 'vendido' ? `<button class="btn sm" id="addc">${icon('plus', 14)} Agregar</button>` : ''}</div></div>
      <div class="list">${d.costs.map((c) => `<div class="li" style="padding:9px 14px;${c.voided_at ? 'opacity:.5;text-decoration:line-through' : ''}"><div class="grow"><div class="t1" style="font-size:13px">${esc(KIND[c.kind] || c.kind)}: ${esc(c.description || c.product_name || '')}${c.qty ? ` ×${c.qty}` : ''}</div><div class="small muted">${fdatetime(c.created_at)}${c.user_name ? ' · ' + esc(c.user_name) : ''}${c.voided_at ? ' · anulado' + (c.void_reason ? ': ' + esc(c.void_reason) : '') : ''}</div></div>
        ${costs() ? `<b>${c.cost == null ? '<span class="danger-t">sin importe</span>' : money(c.cost)}</b>${!c.voided_at ? `${c.cost == null || (c.kind !== 'repuesto' && !c.product_id) ? `<button class="btn sm ghost icon" data-val="${c.id}" title="Poner importe">${icon('edit', 13)}</button>` : ''}<button class="btn sm ghost icon" data-void="${c.id}" title="Anular">${icon('x', 13)}</button>` : ''}` : ''}</div>`).join('') || '<div class="empty small">Sin registros</div>'}</div></div>
  </div></div>`;

  const on = (sel, fn) => { const b = $(sel, el); if (b) b.onclick = fn; };
  const waText = () => `📱 *${title(d)}*${d.color ? ' ' + d.color : ''} — ${(CONDS.find((c) => c[0] === d.condition) || [, ''])[1]}\n💲 ${money(d.price)}\n✅ Garantía ${d.warranty_days_effective} días\nFotos y detalles: ${link}`;
  on('#wa', () => window.open(`https://wa.me/?text=${encodeURIComponent(waText())}`, '_blank'));
  on('#cp', () => copyText(link));
  on('#ed', () => deviceForm(d, reload));
  on('#deldev', async () => {
    if (!await confirmBox(`¿Eliminar el equipo ${esc(d.code)}? Solo se permite si no fue vendido ni tiene gastos activos en caja o stock.`, { ok: 'Eliminar', danger: true })) return;
    try { await api.del(`/devices/${d.id}`); toast('Equipo eliminado'); location.hash = '#/equipos'; } catch (e) { fail(e); }
  });
  on('#fixp', () => modal({
    title: 'Corregir costo de compra',
    body: `<form class="fg" id="fpf"><label class="f">Nuevo importe de compra<input name="amount" data-num inputmode="decimal" value="${d.purchase_cost || ''}" autofocus></label>
      <label class="f">Motivo / detalle<input name="description" placeholder="Ej: ajuste precio acordado"></label></form>
      <p class="small muted mt-s">Anula el costo de compra anterior y registra el nuevo (si la compra salió de caja, anulala primero desde el libro de costos).</p>`,
    actions: [{ label: 'Cancelar' }, { label: 'Guardar', cls: 'primary', onClick: async (m) => { const b = formData($('#fpf', m)); await api.post(`/devices/${d.id}/purchase`, b); toast('Costo de compra actualizado'); reload(); } }],
  }));
  $$('[data-lb]', el).forEach((i) => i.onclick = () => lightbox('/uploads/' + i.dataset.lb));
  $$('[data-st]', el).forEach((b) => b.onclick = async () => { if (b.dataset.st === 'baja' && !await confirmBox('¿Dar de baja este equipo? (no se borra)', { danger: true })) return; await api.post(`/devices/${d.id}/status`, { status: b.dataset.st }).catch(fail); reload(); });
  $$('[data-first]', el).forEach((b) => b.onclick = async () => { await api.post(`/devices/${d.id}/photos/${b.dataset.first}/first`); reload(); });
  $$('[data-delph]', el).forEach((b) => b.onclick = async () => { if (!await confirmBox('¿Borrar esta foto?', { danger: true })) return; await api.del(`/devices/${d.id}/photos/${b.dataset.delph}`); reload(); });
  const ph = $('#ph', el);
  if (ph) ph.onchange = async () => { for (const file of ph.files) { try { await api.post(`/devices/${d.id}/photos`, { data: await resizeImage(file, 1600) }); } catch (e) { fail(e); } } toast('Fotos guardadas'); reload(); };
  $$('[data-void]', el).forEach((b) => b.onclick = () => modal({ title: 'Anular registro', body: '<p class="muted" style="margin-top:0">No se borra: queda tachado. Si era un repuesto del stock, vuelve al stock; si salió de la caja, se registra la devolución.</p><label class="f">Motivo<input id="vr"></label>',
    actions: [{ label: 'Cancelar' }, { label: 'Anular', cls: 'danger', onClick: async (m) => { await api.post(`/devices/${d.id}/costs/${b.dataset.void}/void`, { reason: $('#vr', m).value }); reload(); } }] }));
  $$('[data-val]', el).forEach((b) => b.onclick = () => { const c = d.costs.find((x) => String(x.id) === b.dataset.val); modal({ title: 'Importe', body: `<label class="f">${esc(c.description || '')}<input id="va" data-num inputmode="decimal" value="${c.cost ?? ''}" autofocus></label>`,
    actions: [{ label: 'Cancelar' }, { label: 'Guardar', cls: 'primary', onClick: async (m) => { await api.put(`/devices/${d.id}/costs/${c.id}`, { amount: num($('#va', m).value) }); reload(); } }] }); });
  on('#addc', () => costForm(d, reload));
  on('#rs', () => reserveForm(d, reload));
  on('#rc', async () => {
    const r = d.reservation;
    modal({ title: 'Cancelar reserva', body: `<p style="margin-top:0">Reserva de <b>${esc(r.customer_name)}</b> con seña de ${money(r.deposit)}.</p>${r.deposit ? '<label class="check"><input type="checkbox" id="rf"> Devolver la seña (sale de la caja)</label>' : ''}`,
      actions: [{ label: 'Volver' }, { label: 'Cancelar reserva', cls: 'danger', onClick: async (m) => { await api.post(`/devices/${d.id}/reservation/cancel`, { refund: !!$('#rf', m)?.checked }); toast('Reserva cancelada'); reload(); } }] });
  });
  on('#sl', () => sellForm(d, fees, reload));
}

function costForm(d, done) {
  const admin = can('devices.edit'); let product = null;
  const m = modal({ title: 'Agregar al libro de costos', size: 'wide', body: `<div class="seg mb" id="ck"><button data-k="repuesto" class="on">Repuesto del stock</button><button data-k="mano_obra">Mano de obra</button><button data-k="servicio">Servicio externo</button><button data-k="otro">Otro gasto</button></div>
    <div id="k-rep"><div id="psr"></div><div id="psel" class="mt-s"></div><label class="f mt-s" style="max-width:160px">Cantidad<input id="qty" inputmode="numeric" value="1"></label></div>
    <div id="k-oth" hidden class="fg c2"><label class="f">Descripción<input id="desc" placeholder="Ej: cambio de batería, limpieza, formateo"></label>${admin ? `<label class="f">Importe<input id="amt" data-num inputmode="decimal" placeholder="Vacío = lo valorizás después"></label><label class="check"><input type="checkbox" id="paid"> Pagado ahora (sale de la caja)</label>` : '<p class="small muted">El administrador le pone el importe después.</p>'}</div>`,
  actions: [{ label: 'Cancelar' }, { label: 'Agregar', cls: 'primary', onClick: async (el) => {
    const k = $('#ck .on', el).dataset.k;
    if (k === 'repuesto') { if (!product) { toast('Elegí el repuesto', 'err'); return false; } await api.post(`/devices/${d.id}/costs`, { kind: 'repuesto', product_id: product.id, qty: num($('#qty', el).value) || 1 }); }
    else await api.post(`/devices/${d.id}/costs`, { kind: k, description: $('#desc', el).value, ...(admin ? { amount: $('#amt', el).value === '' ? null : num($('#amt', el).value), paid_now: $('#paid', el).checked } : {}) });
    toast('Agregado'); done();
  } }] });
  const el = m.el;
  $$('#ck button', el).forEach((b) => b.onclick = () => { $$('#ck button', el).forEach((x) => x.classList.toggle('on', x === b)); $('#k-rep', el).hidden = b.dataset.k !== 'repuesto'; $('#k-oth', el).hidden = b.dataset.k === 'repuesto'; });
  productSearch($('#psr', el), { kind: 'repuesto', onPick: (p) => { product = p; $('#psel', el).innerHTML = `Elegido: <b>${esc(p.name)}</b> (stock ${p.stock})`; } });
}

function reserveForm(d, done) {
  let cust = null;
  const m = modal({ title: `Reservar ${esc(title(d))}`, body: `<div id="cb"></div><div class="fg c3 mt"><label class="f">Seña<input id="dep" data-num inputmode="decimal" placeholder="0"></label><label class="f">Medio de pago<select id="mt">${opts(state.settings.payment_methods || ['Efectivo'])}</select></label><label class="f">Días de reserva<input id="dy" inputmode="numeric" value="${state.settings.reservation_days ?? 7}"></label></div>`,
    actions: [{ label: 'Cancelar' }, { label: 'Reservar', cls: 'primary', onClick: async (el) => { if (!cust) { toast('Elegí el cliente', 'err'); return false; } await api.post(`/devices/${d.id}/reserve`, { customer_id: cust.id, deposit: num($('#dep', el).value), method: $('#mt', el).value, days: num($('#dy', el).value) }); toast('Equipo reservado'); done(); } }] });
  const draw = () => { const box = $('#cb', m.el); if (cust) { box.innerHTML = `<div class="row between"><b>${esc(cust.name)}</b><button class="btn sm ghost" id="cx">Cambiar</button></div>`; $('#cx', box).onclick = () => { cust = null; draw(); }; } else customerPicker(box, (c) => { cust = c; draw(); }); };
  draw();
}

function sellForm(d, fees, done) {
  const key = newKey(); let cust = d.reservation ? { id: d.reservation.customer_id, name: d.reservation.customer_name } : null; let busy = false;
  const dep = d.reservation?.deposit || 0;
  const m = modal({ title: `Vender ${esc(title(d))}`, body: `<div id="cb"></div>
    <div class="fg c2 mt"><label class="f">Precio<input id="pr" data-num inputmode="decimal" value="${d.price}"></label><label class="f">Medio de pago<select id="mt">${opts(state.settings.payment_methods || ['Efectivo'])}</select></label></div>
    <label class="check mt-s"><input type="checkbox" id="promo"> Promo: sin recargo (la comisión la paga el negocio)</label><div id="sum" class="mt"></div>`,
  actions: [{ label: 'Cancelar' }, { label: 'Confirmar venta', cls: 'primary', onClick: async (el) => {
    if (busy) return false;
    if (!cust) { toast('Elegí el cliente (hace falta para la garantía)', 'err'); return false; }
    busy = true;
    try {
      const r = await api.post(`/devices/${d.id}/sell`, { customer_id: cust.id, price: num($('#pr', el).value), method: $('#mt', el).value, promo: $('#promo', el).checked, idempotency_key: key, override_reservation: d.reservation && d.reservation.customer_id !== cust.id ? false : undefined });
      toast(`Venta registrada: ${money(r.total)}`); window.open(`/imprimir/equipo/${d.id}`, '_blank'); done();
    } catch (e) { busy = false; throw e; }
  } }] });
  const el = m.el;
  const calc = () => {
    const price = num($('#pr', el).value); const pct = Math.min(Math.max(num(fees[$('#mt', el).value]), 0), 50); const promo = $('#promo', el).checked;
    const sur = promo || !pct ? 0 : Math.ceil((price * pct) / (100 - pct)); const total = price + sur;
    $('#sum', el).innerHTML = `<div class="list" style="border:1px solid var(--border);border-radius:10px">
      <div class="li" style="padding:6px 12px"><span class="grow">Equipo</span>${money(price)}</div>
      ${pct ? `<div class="li" style="padding:6px 12px"><span class="grow">Recargo ${esc($('#mt', el).value)} (${pct}%)${promo ? ' · promo' : ''}</span>${money(sur)}</div>` : ''}
      ${dep ? `<div class="li" style="padding:6px 12px"><span class="grow">Seña ya cobrada</span>− ${money(dep)}</div>` : ''}
      <div class="li" style="padding:8px 12px"><b class="grow">${dep ? 'A cobrar ahora' : 'Total a cobrar'}</b><b style="font-size:18px">${money(total - dep)}</b></div></div>
      ${pct && promo && costs() ? `<div class="small muted mt-s">Comisión que absorbe el negocio: ${money(Math.round(total * pct) / 100)}</div>` : ''}<div class="small muted mt-s">Garantía: ${d.warranty_days_effective} días.</div>`;
  };
  ['#pr', '#mt', '#promo'].forEach((s) => { $(s, el).oninput = calc; $(s, el).onchange = calc; }); calc();
  const draw = () => { const box = $('#cb', el); if (cust) { box.innerHTML = `<div class="row between"><span>Cliente: <b>${esc(cust.name)}</b>${d.reservation && d.reservation.customer_id === cust.id ? ' (reservó)' : ''}</span><button class="btn sm ghost" id="cx">Cambiar</button></div>`; $('#cx', box).onclick = () => { cust = null; draw(); }; } else customerPicker(box, (c) => { cust = c; draw(); }); };
  draw();
}

// ---------- Reporte (solo administrador) ----------
async function report(box) {
  const today = todayISO(); const from0 = today.slice(0, 8) + '01';
  box.innerHTML = `<div class="card mb"><div class="card-b row wrap" style="gap:8px"><label class="f">Desde<input type="date" id="f1" value="${from0}"></label><label class="f">Hasta<input type="date" id="f2" value="${today}"></label><button class="btn" id="go" style="align-self:end">Ver</button></div></div><div id="rp">${loading()}</div>`;
  const load = async () => {
    const r = await api.get('/devices/report' + qs({ from: $('#f1').value, to: $('#f2').value }));
    const kpi = (l, v, s = '') => `<div class="card"><div class="card-b"><div class="small muted">${l}</div><b style="font-size:22px">${v}</b><div class="small muted">${s}</div></div></div>`;
    $('#rp').innerHTML = `<div class="grid g4 mb">${kpi('Equipos vendidos', r.sold.count, r.sold.avg_days != null ? `${r.sold.avg_days} días promedio en stock` : '')}${kpi('Ventas', money(r.sold.revenue))}${kpi('Ganancia', money(r.sold.profit), `Costo ${money(r.sold.cost)}${r.sold.fees_absorbed ? ` · comisiones absorbidas ${money(r.sold.fees_absorbed)}` : ''}`)}${kpi('En stock', r.stock.count, `Invertido ${money(r.stock.cost)} · a precio ${money(r.stock.price)}`)}</div>
    <div class="grid g2" style="align-items:start"><div class="card"><div class="card-h"><h3>Más rentables</h3></div><div class="list">${r.top.map((d) => `<a class="li" href="#/equipos/${d.id}"><div class="grow">${esc(d.brand)} ${esc(d.model)}<div class="small muted">${esc(d.code)} · ${d.days_in_stock} días</div></div><b>${money(d.profit)}</b><span class="small muted">${d.margin ?? '-'}%</span></a>`).join('') || '<div class="empty small">Sin ventas en el período</div>'}</div></div>
    <div class="card"><div class="card-h"><h3>Estancados (${state.settings.device_stale_days ?? 60}+ días)</h3></div><div class="list">${r.stale.map((d) => `<a class="li" href="#/equipos/${d.id}"><div class="grow">${esc(d.brand)} ${esc(d.model)}<div class="small muted">${esc(d.code)} · costo ${money(d.total_cost)}</div></div><b class="danger-t">${d.days_in_stock} días</b></a>`).join('') || '<div class="empty small">Ninguno</div>'}</div></div></div>
    ${r.by_type.length ? `<div class="card mt"><div class="card-h"><h3>Por tipo</h3></div><div class="list">${r.by_type.map((t) => `<div class="li"><span class="grow">${esc((TYPES.find((x) => x[0] === t.type) || [, t.type])[1])}</span>${t.count} · ${money(t.revenue)} · <b>${money(t.profit)}</b></div>`).join('')}</div></div>` : ''}`;
  };
  $('#go').onclick = () => load().catch(fail); load().catch(fail);
}

// ---------- Agenda de vendedores (particulares a los que se les compró un usado) ----------
export async function sellers(el) {
  el.innerHTML = pageHead('Vendedores de usados', 'Personas a las que les compraste equipos. Están separadas de Clientes: no aparecen en órdenes ni cuentas corrientes.', `<button class="btn primary" id="ns">${icon('plus')} Nuevo vendedor</button>`) + `
    <div class="card"><div class="card-h"><div class="search" style="max-width:340px">${icon('search')}<input id="q" placeholder="Nombre, DNI o teléfono…"></div></div><div id="sl">${loading()}</div></div>`;
  const load = async () => {
    const list = await api.get('/sellers' + qs({ q: $('#q').value.trim() }));
    $('#sl').innerHTML = list.length ? `<div class="tbl-wrap"><table class="t"><thead><tr><th>Nombre</th><th>DNI</th><th>Teléfono</th><th class="r">Equipos comprados</th></tr></thead><tbody>
      ${list.map((x) => `<tr class="click" data-id="${x.id}"><td><b>${esc(x.name)}</b></td><td>${esc(x.dni || '—')}</td><td>${esc(x.phone || '—')}</td><td class="r">${x.devices_count}</td></tr>`).join('')}</tbody></table></div>` : empty('Todavía no hay vendedores. Se agregan solos cuando ingresás un equipo comprado a un particular.', 'users');
    $$('tr[data-id]', el).forEach((tr) => tr.onclick = () => detail(tr.dataset.id));
  };
  const detail = async (id) => {
    const x = await api.get(`/sellers/${id}`);
    modal({ title: esc(x.name), size: 'wide', body: `<table class="kv">${[['DNI', x.dni], ['Teléfono', x.phone], ['Email', x.email], ['Dirección', x.address], ['Notas', x.notes]].filter(([, v]) => v).map(([k, v]) => `<tr><td class="muted">${k}</td><td>${esc(v)}</td></tr>`).join('')}</table>
      <div class="section-t mt">Equipos que le compraste</div>${x.devices.length ? `<div class="list">${x.devices.map((d) => `<a class="li" href="#/equipos/${d.id}"><div class="grow"><div class="t1">${esc(`${d.brand} ${d.model}${d.storage ? ' ' + d.storage : ''}`)}</div><div class="t2">${esc(d.code)} · ${fdate(d.created_at)}${d.imei ? ' · IMEI ' + esc(d.imei) : ''}</div></div>${d.purchase_cost != null ? `<b>${money(d.purchase_cost)}</b>` : ''}</a>`).join('')}</div>` : '<p class="small muted">Ninguno.</p>'}`,
    actions: [...(x.devices.length ? [] : [{ label: 'Borrar', cls: 'danger', onClick: async () => { if (!(await confirmBox('¿Borrar este vendedor?', { ok: 'Borrar', danger: true }))) return false; await api.del(`/sellers/${x.id}`); toast('Vendedor borrado'); load(); } }]),
      { label: 'Cerrar' }, { label: `${icon('edit')} Editar`, cls: 'primary', onClick: () => { quickSeller('', () => load(), x); } }] });
  };
  $('#q').oninput = debounce(load, 250);
  $('#ns').onclick = () => quickSeller('', () => load());
  load().catch(fail);
}
