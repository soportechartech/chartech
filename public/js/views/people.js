import { state, can, api, $, $$, esc, icon, money, fdate, fdatetime, ago, todayISO, addDays, device, qs, toast, fail, modal, confirmBox, formData, opts, badge, empty, loading, pageHead, debounce, openWhatsApp, waUrl, initials, customerPicker, pager } from '../lib.js';
import { attachDeviceSearch } from '../device-picker.js';

export function customerForm(c = {}, after) {
  modal({ title: c.id ? 'Editar cliente' : 'Nuevo cliente', body: `<form class="fg c2" id="cf">
    <label class="f spanall">Nombre y apellido<input name="name" value="${esc(c.name || '')}" required></label>
    <label class="f">WhatsApp / teléfono<input name="phone" value="${esc(c.phone || '')}" inputmode="tel" placeholder="11 2345 6789"></label>
    <label class="f">Email<input name="email" type="email" value="${esc(c.email || '')}"></label>
    <label class="f">DNI / CUIT<input name="dni" value="${esc(c.dni || '')}"></label>
    <label class="f">Dirección<input name="address" value="${esc(c.address || '')}"></label>
    <label class="f spanall">Notas<textarea name="notes" style="min-height:60px">${esc(c.notes || '')}</textarea></label></form>`,
  actions: [{ label: 'Cancelar' }, { label: 'Guardar', cls: 'primary', onClick: async (el) => { const d = formData($('#cf', el)); const r = c.id ? await api.put(`/customers/${c.id}`, d) : await api.post('/customers', d); toast('Cliente guardado'); after?.(r); } }] });
}

export async function customers(el, _, query) {
  let offset = 0; const limit = 50;
  el.innerHTML = pageHead('Clientes', 'Tu base de clientes con historial de reparaciones', `<button class="btn primary" id="nc">${icon('plus')} Nuevo cliente</button>`) + `
  <div class="card"><div class="card-h"><div class="search" style="max-width:380px">${icon('search')}<input id="q" placeholder="Nombre, teléfono, email o DNI…" value="${esc(query.q || '')}"></div><span class="small muted" id="cnt"></span></div><div id="tbl">${loading()}</div><div id="pg"></div></div>`;
  const load = async () => {
    const res = await api.get('/customers' + qs({ q: $('#q').value.trim(), paged: 1, limit, offset }));
    const rows = res.rows;
    $('#cnt').textContent = `${res.total} cliente(s)`;
    $('#tbl').innerHTML = rows.length ? `<div class="tbl-wrap"><table class="t"><thead><tr><th>Cliente</th><th>Contacto</th><th class="c">Órdenes</th><th>Última visita</th><th class="r">Cuenta corriente</th><th></th></tr></thead><tbody>
      ${rows.map((c) => `<tr class="click" data-id="${c.id}"><td><div class="row"><span class="avatar" style="width:30px;height:30px;font-size:11px">${esc(initials(c.name))}</span><b>${esc(c.name)}</b></div></td>
      <td>${esc(c.phone || '')}<div class="small muted">${esc(c.email || '')}</div></td><td class="c">${c.orders_count}</td><td>${c.last_order ? ago(c.last_order) : '<span class="faint">—</span>'}</td>
      <td class="r num ${c.balance > 0 ? 'warn-t bold' : 'muted'}">${c.balance ? money(c.balance) : '—'}</td>
      <td class="r">${c.phone ? `<a class="btn sm ghost icon" target="_blank" href="${esc(waUrl(c.phone, `Hola ${c.name.split(' ')[0]}! `))}" title="WhatsApp">${icon('wa', 15)}</a>` : ''}</td></tr>`).join('')}</tbody></table></div>` : empty('No hay clientes', 'users');
    pager($('#pg'), { total: res.total, offset, limit, label: 'clientes', onChange: (o) => { offset = o; load(); } });
    $$('tr[data-id]').forEach((tr) => tr.onclick = (e) => { if (!e.target.closest('a')) location.hash = `#/clientes/${tr.dataset.id}`; });
  };
  $('#q').oninput = debounce(() => { offset = 0; load(); }); $('#nc').onclick = () => customerForm({}, (c) => { location.hash = `#/clientes/${c.id}`; });
  await load();
}

export async function customer(el, [id]) {
  const c = await api.get(`/customers/${id}`);
  const totalSpent = c.orders.reduce((s, o) => s + o.total, 0);
  const canDel = can('customers.delete') && !c.orders.length && !c.sales.length && !c.account.length;
  el.innerHTML = pageHead(esc(c.name), esc([c.phone, c.email, c.dni && 'DNI ' + c.dni].filter(Boolean).join(' · ')), `
    ${c.phone ? `<a class="btn wa" target="_blank" href="${esc(waUrl(c.phone, `Hola ${c.name.split(' ')[0]}! `))}">${icon('wa')} WhatsApp</a>` : ''}
    <button class="btn" id="ed">${icon('edit')} Editar</button>${canDel ? `<button class="btn ghost danger icon" id="rm">${icon('trash')}</button>` : ''}
    <a class="btn primary" href="#/ordenes/nueva?customer_id=${c.id}">${icon('plus')} Nueva orden</a>`, '#/clientes') + `
  <div class="grid g4 mb">
    <div class="card stat"><div class="ic">${icon('wrench')}</div><div><div class="l">Reparaciones</div><div class="v">${c.orders.length}</div></div></div>
    <div class="card stat"><div class="ic ok">${icon('dollar')}</div><div><div class="l">Total facturado</div><div class="v">${money(totalSpent)}</div></div></div>
    <div class="card stat"><div class="ic ${c.balance > 0 ? 'warn' : ''}">${icon('book')}</div><div><div class="l">Cuenta corriente</div><div class="v ${c.balance > 0 ? 'warn-t' : ''}">${money(c.balance)}</div><div class="s">${c.balance > 0 ? 'Saldo a favor del local' : 'Sin deuda'}</div></div></div>
    <div class="card stat"><div class="ic">${icon('clock')}</div><div><div class="l">Cliente desde</div><div class="v" style="font-size:18px">${fdate(c.created_at)}</div></div></div>
  </div>
  <div class="split"><div class="stack">
    <div class="card"><div class="card-h"><h3>${icon('wrench')} Órdenes</h3></div>${c.orders.length ? `<div class="tbl-wrap"><table class="t"><thead><tr><th>Orden</th><th>Equipo</th><th>Estado</th><th>Garantía</th><th class="r">Total</th></tr></thead><tbody>
      ${c.orders.map((o) => `<tr class="click" data-o="${o.id}"><td><b>${esc(o.code)}</b><div class="small muted">${fdate(o.created_at)}</div></td><td>${esc(device(o))}<div class="small muted ellipsis">${esc(o.problem || '')}</div></td><td>${badge(o.status_name, o.status_color)}</td>
      <td>${o.warranty_until ? `<span class="${o.warranty_until < todayISO() ? 'muted' : 'ok-t'}">${fdate(o.warranty_until)}</span>` : '—'}</td><td class="r num">${money(o.total)}</td></tr>`).join('')}</tbody></table></div>` : empty('Sin órdenes todavía', 'wrench')}</div>
    ${c.sales.length ? `<div class="card"><div class="card-h"><h3>${icon('cart')} Compras en mostrador</h3></div><div class="list">${c.sales.map((s) => `<div class="li"><div class="grow"><div class="t1">Venta #${s.id}</div><div class="t2">${fdatetime(s.created_at)} · ${esc(s.method)}</div></div><b class="num">${money(s.total)}</b></div>`).join('')}</div></div>` : ''}
  </div><div class="stack">
    ${can('accounts') ? `<div class="card"><div class="card-h"><h3>${icon('book')} Cuenta corriente</h3><div class="row"><button class="btn sm" id="ac-c">Cargo</button>${can('cash') ? `<button class="btn sm primary" id="ac-p">Registrar pago</button>` : ''}</div></div>
      <div class="list" style="max-height:360px;overflow:auto">${c.account.length ? c.account.map((a) => `<div class="li"><div class="grow"><div class="t1">${esc(a.description || '')}</div><div class="t2">${fdatetime(a.created_at)}${a.user_name ? ' · ' + esc(a.user_name) : ''}</div></div><b class="num ${a.type === 'cargo' ? 'warn-t' : 'ok-t'}">${a.type === 'cargo' ? '+' : '−'} ${money(a.amount)}</b></div>`).join('') : empty('Sin movimientos', 'book')}</div></div>` : ''}
    <div class="card"><div class="card-h"><h3>${icon('user')} Datos</h3></div><div class="card-b"><dl class="kv"><dt>Teléfono</dt><dd>${esc(c.phone || '—')}</dd><dt>Email</dt><dd>${esc(c.email || '—')}</dd><dt>DNI / CUIT</dt><dd>${esc(c.dni || '—')}</dd><dt>Dirección</dt><dd>${esc(c.address || '—')}</dd><dt>Notas</dt><dd>${esc(c.notes || '—')}</dd></dl></div></div>
    ${c.appointments.length ? `<div class="card"><div class="card-h"><h3>${icon('calendar')} Turnos</h3></div><div class="list">${c.appointments.map((a) => `<div class="li"><div class="grow"><div class="t1">${fdate(a.date)} ${esc(a.time || '')}</div><div class="t2">${esc(a.reason || a.device || '')}</div></div><span class="badge">${esc(a.status)}</span></div>`).join('')}</div></div>` : ''}
  </div></div>`;
  $$('tr[data-o]').forEach((tr) => tr.onclick = () => { location.hash = `#/ordenes/${tr.dataset.o}`; });
  $('#ed').onclick = () => customerForm(c, () => customer(el, [id]));
  if ($('#rm')) $('#rm').onclick = async () => { if (await confirmBox('¿Eliminar este cliente?', { ok: 'Eliminar', danger: true })) { try { await api.del(`/customers/${c.id}`); location.hash = '#/clientes'; } catch (e) { fail(e); } } };
  if ($('#ac-p')) $('#ac-p').onclick = () => accountModal(c, 'pago', () => customer(el, [id]));
  if ($('#ac-c')) $('#ac-c').onclick = () => accountModal(c, 'cargo', () => customer(el, [id]));
}

export function accountModal(c, type, after) {
  modal({ title: type === 'pago' ? `Cobrar a ${esc(c.name)}` : `Cargo a ${esc(c.name)}`, body: `<form class="fg c2" id="af">
    <label class="f">Monto<input name="amount" data-num inputmode="decimal" value="${type === 'pago' && c.balance > 0 ? c.balance : ''}"></label>
    ${type === 'pago' ? `<label class="f">Medio de pago<select name="method">${opts(state.settings.payment_methods || [])}</select></label>` : '<div></div>'}
    <label class="f spanall">Detalle<input name="description" placeholder="${type === 'pago' ? 'Pago a cuenta' : 'Ej: Funda + vidrio'}"></label></form>
    ${type === 'pago' ? '<div class="small muted mt-s">El pago entra en la caja del día.</div>' : ''}`,
  actions: [{ label: 'Cancelar' }, { label: 'Guardar', cls: 'primary', onClick: async (el) => { await api.post(`/customers/${c.id}/account`, { ...formData($('#af', el)), type }); toast('Movimiento registrado'); after?.(); } }] });
}

export async function accounts(el) {
  const rows = await api.get('/customers?debt=1');
  const total = rows.reduce((s, c) => s + c.balance, 0);
  el.innerHTML = pageHead('Cuentas corrientes', 'Clientes con saldo pendiente (fiado, saldos de reparaciones, señas a cuenta)') + `
  <div class="grid g3 mb"><div class="card stat"><div class="ic warn">${icon('book')}</div><div><div class="l">Total a cobrar</div><div class="v">${money(total)}</div></div></div>
  <div class="card stat"><div class="ic">${icon('users')}</div><div><div class="l">Clientes con deuda</div><div class="v">${rows.length}</div></div></div></div>
  <div class="card">${rows.length ? `<div class="tbl-wrap"><table class="t"><thead><tr><th>Cliente</th><th>Teléfono</th><th class="r">Saldo</th><th class="r"></th></tr></thead><tbody>
    ${rows.map((c) => `<tr><td><a href="#/clientes/${c.id}"><b>${esc(c.name)}</b></a></td><td>${esc(c.phone || '—')}</td><td class="r num warn-t bold">${money(c.balance)}</td>
    <td class="r"><div class="row" style="justify-content:flex-end">${c.phone ? `<a class="btn sm wa" target="_blank" href="${esc(waUrl(c.phone, `Hola ${c.name.split(' ')[0]}! Te recordamos que tenés un saldo pendiente de ${money(c.balance)} en ${state.settings.business_name}. ¡Gracias!`))}">${icon('wa', 14)} Recordar</a>` : ''}
    ${can('cash') ? `<button class="btn sm primary" data-pay="${c.id}">Cobrar</button>` : ''}</div></td></tr>`).join('')}</tbody></table></div>` : empty('Nadie te debe plata 🎉', 'book')}</div>`;
  $$('[data-pay]').forEach((b) => b.onclick = () => accountModal(rows.find((c) => String(c.id) === b.dataset.pay), 'pago', () => accounts(el)));
}

// ---------- Agenda ----------
const A_ST = { pendiente: 'Pendiente', confirmado: 'Confirmado', cumplido: 'Vino / cumplido', cancelado: 'Cancelado' };
const monday = (iso) => { const d = new Date(iso + 'T12:00:00'); const w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return d.toISOString().slice(0, 10); };
export async function agenda(el, _, query) {
  let start = monday(query.d || todayISO());
  el.innerHTML = pageHead('Agenda de turnos', 'Turnos para recibir equipos o hacer reparaciones en el momento', `<div class="btn-group"><button class="btn icon" id="pw">${icon('left')}</button><button class="btn" id="tw">Hoy</button><button class="btn icon" id="nw">${icon('right')}</button></div><button class="btn primary" id="na">${icon('plus')} Nuevo turno</button>`) + '<div id="wk"></div>';
  const load = async () => {
    const end = addDays(start, 6);
    const list = await api.get('/appointments' + qs({ from: start, to: end }));
    const t = todayISO();
    $('#wk').innerHTML = `<div class="muted mb">Semana del ${fdate(start)} al ${fdate(end)}</div><div class="week">${[0, 1, 2, 3, 4, 5, 6].map((i) => { const d = addDays(start, i); const dd = new Date(d + 'T12:00:00');
      return `<div class="day ${d === t ? 'today' : ''}"><div class="day-h"><b>${dd.toLocaleDateString('es-AR', { weekday: 'long' })}</b><span>${dd.getDate()}</span></div><div class="day-b">
      ${list.filter((a) => a.date === d).map((a) => `<div class="appt ${esc(a.status)}" data-a="${a.id}"><b>${esc(a.time || '--:--')} · ${esc(a.display_name)}</b>${esc(a.device || '')}${a.reason ? ` — ${esc(a.reason)}` : ''}</div>`).join('')}
      <div class="add-day" data-d="${d}">+ turno</div></div></div>`; }).join('')}</div>`;
    $$('[data-a]').forEach((x) => x.onclick = () => form(list.find((a) => String(a.id) === x.dataset.a)));
    $$('[data-d]').forEach((x) => x.onclick = () => form({ date: x.dataset.d }));
  };
  const form = (a = {}) => {
    let cust = a.customer_id ? { id: a.customer_id, name: a.display_name, phone: a.display_phone } : null;
    const m = modal({ title: a.id ? 'Turno' : 'Nuevo turno', size: 'wide', body: `<form class="fg c2" id="apf">
      <div class="spanall"><div class="section-t">Cliente</div><div id="apc"></div></div>
      <label class="f">Fecha<input type="date" name="date" value="${esc(a.date || todayISO())}" required></label><label class="f">Hora<input type="time" name="time" value="${esc(a.time || '')}"></label>
      <label class="f">Equipo<input name="device" value="${esc(a.device || '')}" placeholder="Escribí el modelo: A15, G24, Note 13…"></label><label class="f">Duración (min)<input name="duration" data-num value="${a.duration || 30}"></label>
      <label class="f spanall">Motivo<input name="reason" value="${esc(a.reason || '')}" placeholder="Ej: cambio de módulo"></label>
      ${a.id ? `<label class="f">Estado<select name="status">${opts(Object.entries(A_ST), a.status)}</select></label>` : ''}</form>`,
    actions: [
      ...(a.id ? [{ label: `${icon('trash')}`, cls: 'ghost danger', onClick: async () => { if (!await confirmBox('¿Borrar el turno?', { ok: 'Borrar', danger: true })) return false; await api.del(`/appointments/${a.id}`); load(); } },
        { label: `${icon('wa')} Recordatorio`, cls: 'wa', onClick: async () => { await openWhatsApp(async () => (await api.get(`/appointments/${a.id}/reminder`)).wa_url); return false; } },
        ...(a.order_id ? [{ label: `Ver orden`, onClick: () => { location.hash = `#/ordenes/${a.order_id}`; } }] : [{ label: `${icon('wrench')} Recibir equipo`, onClick: () => {
          const [brand, ...rest] = String(a.device || '').split(' ');
          location.hash = `#/ordenes/nueva${qs({ appointment: a.id, cid: a.customer_id || '', name: a.customer_id ? '' : a.display_name, phone: a.display_phone, brand, model: rest.join(' '), reason: a.reason })}`;
        } }])] : []),
      { label: 'Guardar', cls: 'primary', onClick: async (el) => {
        const d = formData($('#apf', el));
        if (cust && !cust._new) d.customer_id = cust.id; else if (cust?._new) { d.customer_id = null; d.name = $('#apn', el).value.trim(); d.phone = $('#app', el).value.trim(); } else { toast('Elegí el cliente', 'err'); return false; }
        if (a.id) await api.put(`/appointments/${a.id}`, d); else await api.post('/appointments', d);
        toast('Turno guardado'); load();
      } }] });
    const drawC = () => {
      const box = $('#apc', m.el);
      if (!cust) { customerPicker(box, (c) => { cust = c; drawC(); }, { inlineNew: true }); return; }
      if (cust._new) box.innerHTML = `<div class="fg c2"><label class="f">Nombre<input id="apn" value="${esc(cust.name)}"></label><label class="f">Teléfono<input id="app" value="${esc(cust.phone || '')}"></label></div>`;
      else { box.innerHTML = `<div class="row"><b class="grow">${esc(cust.name)}</b><span class="muted">${esc(cust.phone || '')}</span><button type="button" class="btn sm" id="apx">Cambiar</button></div>`; $('#apx', m.el).onclick = () => { cust = null; drawC(); }; }
    };
    if (a.id && !a.customer_id) cust = { _new: true, name: a.name, phone: a.phone };
    drawC();
    attachDeviceSearch($('[name=device]', m.el));
  };
  $('#pw').onclick = () => { start = addDays(start, -7); load(); };
  $('#nw').onclick = () => { start = addDays(start, 7); load(); };
  $('#tw').onclick = () => { start = monday(todayISO()); load(); };
  $('#na').onclick = () => form({});
  await load();
}
