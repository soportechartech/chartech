import { aiOn, aiDiagnose, openAssistant, rewriteBar } from '../ai.js';
import { state, can, api, $, $$, esc, icon, money, num, fdate, fdatetime, ago, todayISO, addDays, device, qs, toast, fail, modal, confirmBox, formData, opts, statusBadge, badge, empty, loading, pageHead, debounce, openWhatsApp, copyText, resizeImage, lightbox, customerPicker, pager } from '../lib.js';
import { attachDevicePicker, quickChips, deviceQuick, checklistFor, DEVICE_TYPES, typeLabel } from '../device-picker.js';
import { checklistWidget, diagramWidget, patternWidget, pricePicker, productSearch, MARK_TYPES } from './widgets.js';

const PRIO = { baja: ['Baja', '#71717A'], normal: ['Normal', '#2563EB'], alta: ['Alta', '#D97706'], urgente: ['Urgente', '#DC2626'] };
const BUDGET = { pendiente: ['Sin enviar', '#71717A'], enviado: ['Presupuesto enviado', '#D97706'], aprobado: ['Presupuesto aprobado', '#059669'], rechazado: ['Presupuesto rechazado', '#DC2626'] };
const UNLOCK = [['', 'Sin bloqueo / no informado'], ['pin', 'PIN'], ['patron', 'Patrón'], ['password', 'Contraseña']];
const techs = () => state.users.filter((u) => ['admin', 'tecnico'].includes(u.role));
const prioBadge = (p) => (p && p !== 'normal' ? badge(...(PRIO[p] || PRIO.normal)) : '');
const overdue = (o) => o.due_date && o.due_date < todayISO() && !['ready', 'delivered', 'cancelled'].includes(o.status_kind);
const isClosed = (o) => ['delivered', 'cancelled'].includes(o.status_kind);

// ---------- Acciones de mensajería ----------
export async function sendWhatsApp(o, type = 'status') {
  if (!o?.customer_phone) { toast('El cliente no tiene teléfono cargado', 'err'); return; }
  try { await openWhatsApp(async () => (await api.post(`/orders/${o.id}/notify`, { type, channel: 'whatsapp' })).wa_url); } catch { /* ya avisado */ }
}
export async function composer(o, type = 'status', after) {
  const load = async (t) => api.get(`/orders/${o.id}/message${qs({ type: t })}`);
  let m = await load(type);
  const rw = rewriteBar(() => $('#mtext'));
  modal({ title: 'Mensaje al cliente', size: 'wide', body: `
    <div class="row between wrap mb"><div class="seg" id="mt"><button data-t="status" class="${type === 'status' ? 'on' : ''}">Aviso de estado</button><button data-t="budget" class="${type === 'budget' ? 'on' : ''}">Presupuesto</button></div>
      <span class="small muted">${icon('phone', 14)} ${esc(o.customer_phone || 'sin teléfono')} · ${icon('mail', 14)} ${esc(o.customer_email || 'sin email')}</span></div>
    <textarea id="mtext" style="min-height:220px">${esc(m.text)}</textarea>
    ${rw.html}
    <div class="small muted mt-s">Podés editar el texto antes de enviarlo. Los mensajes base se cambian en Configuración → Mensajes.</div>`,
  actions: [
    { label: `${icon('copy')} Copiar`, onClick: (el) => { copyText($('#mtext', el).value); return false; } },
    { label: `${icon('mail')} Enviar email`, onClick: async (el) => { if (!o.customer_email) { toast('El cliente no tiene email cargado', 'err'); return false; } await api.post(`/orders/${o.id}/notify`, { type, channel: 'email', text: $('#mtext', el).value }); toast('Email enviado'); after?.(); } },
    { label: `${icon('wa')} Enviar por WhatsApp`, cls: 'wa', onClick: async (el) => { const text = $('#mtext', el).value; if (!o.customer_phone) { toast('El cliente no tiene teléfono', 'err'); return false; } await openWhatsApp(async () => (await api.post(`/orders/${o.id}/notify`, { type, channel: 'whatsapp', text })).wa_url); after?.(); } },
  ],
  onMount: (el) => rw.bind(el) || $$('#mt button', el).forEach((b) => b.onclick = async () => { type = b.dataset.t; $$('#mt button', el).forEach((x) => x.classList.toggle('on', x === b)); m = await load(type); $('#mtext', el).value = m.text; }) });
}
export function printMenu(o) {
  const go = (url) => window.open(url, '_blank');
  const row = (url, ic, t, d) => `<div class="li click" data-url="${url}"><div class="dev-ic">${icon(ic)}</div><div class="grow"><div class="t1">${t}</div><div class="small muted">${d}</div></div>${icon('right')}</div>`;
  modal({ title: 'Imprimir / guardar PDF', body: `
    <div class="section-t" style="margin-top:0">Hoja A4</div>
    <div class="list mb" style="border:1px solid var(--border);border-radius:12px">
      ${row(`/imprimir/orden/${o.id}`, 'file', 'Orden de ingreso (A4)', 'Comprobante completo con equipo, checklist, daños, condiciones y QR.')}
      ${row(`/imprimir/presupuesto/${o.id}`, 'calc', 'Presupuesto (A4)', 'Detalle de trabajos y precios, validez y QR para aprobar online.')}
      ${row(`/imprimir/entrega/${o.id}`, 'check', 'Comprobante de entrega (A4)', 'Constancia de retiro con trabajos realizados, pagos y garantía.')}
    </div>
    <div class="section-t">Impresora térmica (58 / 80 mm) y etiqueta</div>
    <div class="list" style="border:1px solid var(--border);border-radius:12px">
      ${row(`/imprimir/ticket/orden/${o.id}`, 'printer', 'Ticket de ingreso (58 / 80 mm)', 'Formato rollo térmico compacto con QR de seguimiento y firma.')}
      ${row(`/imprimir/ticket/entrega/${o.id}`, 'printer', 'Ticket de entrega (58 / 80 mm)', 'Resumen de entrega con importes, garantía y QR.')}
      ${row(`/imprimir/etiqueta/orden/${o.id}`, 'barcode', 'Etiqueta adhesiva (50×25 / 60×40 mm)', 'Código de barras, cliente y equipo para pegar en el celular o bolsa.')}
    </div>`,
  onMount: (el, close) => $$('[data-url]', el).forEach((li) => li.onclick = () => { go(li.dataset.url); close(); }) });
}
export function deliverModal(o, after) {
  let getQc = () => ({});
  const bal = Math.max(o.balance, 0);
  modal({ title: `Entregar ${esc(o.code)}`, body: `
    <div class="grid g3 mb">${[['Total', o.total], ['Pagado', o.paid + o.on_account], ['Saldo', bal]].map(([l, v]) => `<div class="card stat" style="padding:12px"><div><div class="l">${l}</div><div class="v" style="font-size:19px">${money(v)}</div></div></div>`).join('')}</div>
    <form class="fg c2" id="dv">
      ${can('cash') ? `<label class="f">Cobro ahora<input name="amount" data-num value="${bal || ''}" inputmode="decimal"></label><label class="f">Medio de pago<select name="method">${opts(state.settings.payment_methods || [])}</select></label>` : '<div class="spanall notice">Tu usuario no registra cobros. El saldo quedará pendiente.</div>'}
      ${can('accounts') ? `<label class="check spanall"><input type="checkbox" name="to_account"> Dejar el saldo restante en la cuenta corriente del cliente</label>` : ''}
      <label class="f">Garantía (días)<input name="warranty_days" data-num placeholder="Automática según el servicio" value="${o.warranty_days ?? ''}"></label>
      <label class="f">Nota de entrega<input name="note" placeholder="Opcional"></label>
      <label class="check spanall"><input type="checkbox" name="wa" ${o.customer_phone ? 'checked' : ''}> Enviar mensaje de agradecimiento con la garantía por WhatsApp</label>
      <label class="check spanall"><input type="checkbox" name="print"> Imprimir comprobante de entrega</label>
    </form>
    <details class="mt"><summary class="bold" style="cursor:pointer">Control de calidad al entregar (opcional)</summary><div id="qc" class="mt-s"></div></details>`,
  actions: [{ label: 'Cancelar' }, { label: `${icon('check')} Confirmar entrega`, cls: 'primary', onClick: async (el) => {
    const d = formData($('#dv', el));
    const w = d.wa || d.print ? window.open('about:blank', '_blank') : null;
    try {
      const body = { warranty_days: d.warranty_days, note: d.note, to_account: d.to_account, checklist_out: getQc() };
      if (num(d.amount) > 0) body.payment = { amount: d.amount, method: d.method };
      await api.post(`/orders/${o.id}/deliver`, body);
      toast('Equipo entregado');
      if (d.wa) { const r = await api.post(`/orders/${o.id}/notify`, { type: 'status', channel: 'whatsapp' }); w.location.href = r.wa_url; if (d.print) window.open(`/imprimir/entrega/${o.id}`, '_blank'); }
      else if (d.print) w.location.href = `/imprimir/entrega/${o.id}`;
      after?.();
    } catch (e) { w?.close(); throw e; }
  } }],
  onMount: (el) => { getQc = checklistWidget($('#qc', el), o.checklist_out || {}, { items: checklistFor(o.device_type) }); } });
}

// ---------- Listado ----------
export async function list(el, _, query) {
  let tab = query.tab || 'open';
  let offset = 0; const limit = 50;
  el.innerHTML = pageHead('Órdenes de reparación', 'Todos los equipos que entraron al taller', `<a class="btn" href="#/tablero">${icon('board')} Tablero</a><a class="btn primary" href="#/ordenes/nueva">${icon('plus')} Nueva orden</a>`) + `
  <div class="card"><div class="card-h" style="flex-wrap:wrap">
    <div class="seg" id="tabs">${[['open', 'En taller'], ['ready', 'Listas para retirar'], ['closed', 'Entregadas / cerradas'], ['all', 'Todas']].map(([k, l]) => `<button data-t="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="row wrap" style="flex:1;justify-content:flex-end">
      <div class="search" style="max-width:300px">${icon('search')}<input id="q" placeholder="Código, cliente, IMEI, modelo…" value="${esc(query.q || '')}"></div>
      <select id="st" style="width:auto">${opts(state.statuses.map((s) => [s.id, s.name]), query.status_id, { empty: 'Todos los estados' })}</select>
      <select id="tec" style="width:auto">${opts(techs().map((u) => [u.id, u.name]), query.technician_id, { empty: 'Todos los técnicos' })}</select>
    </div></div><div id="tbl">${loading()}</div><div id="pg"></div></div>`;
  const load = async () => {
    const res = await api.get('/orders' + qs({ state: tab === 'all' ? '' : tab, q: $('#q').value.trim(), status_id: $('#st').value, technician_id: $('#tec').value, paged: 1, limit, offset }));
    const rows = res.rows;
    $('#tbl').innerHTML = rows.length ? `<div class="tbl-wrap"><table class="t"><thead><tr><th>Orden</th><th>Equipo</th><th>Cliente</th><th>Estado</th><th>Técnico</th><th>Entrega</th><th class="r">Total</th><th class="r">Saldo</th><th></th></tr></thead><tbody>
      ${rows.map((o) => `<tr class="click" data-id="${o.id}"><td><b>${esc(o.code)}</b><div class="small muted">${ago(o.created_at)}</div></td>
        <td><div class="bold">${esc(device(o))}</div><div class="small muted ellipsis">${esc(o.problem || '')}</div></td>
        <td>${esc(o.customer_name)}<div class="small muted">${esc(o.customer_phone || '')}</div></td>
        <td>${statusBadge(o)} ${prioBadge(o.priority)}</td><td>${esc(o.technician_name || '—')}</td>
        <td class="${overdue(o) ? 'danger-t bold' : ''}">${o.due_date ? fdate(o.due_date) : '<span class="faint">—</span>'}</td>
        <td class="r num">${money(o.total)}</td><td class="r num ${o.balance > 0 ? 'warn-t bold' : 'muted'}">${money(Math.max(o.balance, 0))}</td>
        <td class="r"><button class="btn sm wa icon" data-wa="${o.id}" title="Avisar por WhatsApp">${icon('wa', 15)}</button></td></tr>`).join('')}</tbody></table></div>`
      : empty(tab === 'ready' ? 'No hay equipos listos para retirar' : 'No hay órdenes para mostrar', 'wrench');
    pager($('#pg'), { total: res.total, offset, limit, label: 'órdenes', onChange: (o) => { offset = o; load(); } });
    $$('tr[data-id]').forEach((tr) => tr.onclick = (e) => { if (e.target.closest('[data-wa]')) return; location.hash = `#/ordenes/${tr.dataset.id}`; });
    $$('[data-wa]').forEach((b) => b.onclick = () => sendWhatsApp(rows.find((o) => String(o.id) === b.dataset.wa)));
  };
  const resetLoad = () => { offset = 0; load(); };
  $$('#tabs button').forEach((b) => b.onclick = () => { tab = b.dataset.t; $$('#tabs button').forEach((x) => x.classList.toggle('on', x === b)); resetLoad(); });
  $('#q').oninput = debounce(resetLoad, 250); $('#st').onchange = resetLoad; $('#tec').onchange = resetLoad;
  await load();
}

// ---------- Tablero kanban ----------
export async function board(el) {
  const ask = localStorage.getItem('ct_board_ask') !== '0';
  el.innerHTML = pageHead('Tablero del taller', 'Arrastrá las tarjetas para cambiar el estado', `<label class="check small"><input type="checkbox" id="ask" ${ask ? 'checked' : ''}> Ofrecer aviso por WhatsApp al mover</label><a class="btn primary" href="#/ordenes/nueva">${icon('plus')} Nueva orden</a>`) + `<div class="board" id="bd">${loading()}</div>`;
  $('#ask').onchange = (e) => localStorage.setItem('ct_board_ask', e.target.checked ? '1' : '0');
  const orders = await api.get('/orders?state=open&limit=1000');
  const cols = state.statuses.filter((s) => !['delivered', 'cancelled'].includes(s.kind));
  const card = (o) => `<div class="kc" draggable="true" data-id="${o.id}"><div class="code"><span>${esc(o.code)}</span><span>${ago(o.created_at)}</span></div>
    <div class="dev">${esc(device(o))}</div><div class="cus">${esc(o.customer_name)}</div>${o.problem ? `<div class="small muted ellipsis" style="max-width:100%">${esc(o.problem)}</div>` : ''}
    <div class="meta">${prioBadge(o.priority)}${o.technician_name ? `<span class="badge">${icon('user', 12)} ${esc(o.technician_name)}</span>` : ''}${o.due_date ? `<span class="badge ${overdue(o) ? 'danger' : ''}">${icon('clock', 12)} ${fdate(o.due_date).slice(0, 5)}</span>` : ''}${o.budget_status === 'aprobado' ? `<span class="badge ok">Aprobado</span>` : ''}
    ${o.status_kind === 'ready' ? `<button class="btn sm wa" data-wa="${o.id}" style="height:24px;margin-left:auto">${icon('wa', 13)} Avisar</button>` : ''}</div></div>`;
  const draw = () => {
    $('#bd').innerHTML = cols.map((s) => { const list = orders.filter((o) => o.status_id === s.id); return `<div class="col"><div class="col-h"><span style="width:10px;height:10px;border-radius:50%;background:${esc(s.color)}"></span>${esc(s.name)}<span class="n">${list.length}</span></div><div class="col-b" data-s="${s.id}">${list.map(card).join('')}</div></div>`; }).join('');
    $$('.kc').forEach((c) => {
      c.ondragstart = (e) => { e.dataTransfer.setData('text/plain', c.dataset.id); c.classList.add('drag'); };
      c.ondragend = () => c.classList.remove('drag');
      c.onclick = (e) => { if (e.target.closest('[data-wa]')) return; location.hash = `#/ordenes/${c.dataset.id}`; };
    });
    $$('[data-wa]', $('#bd')).forEach((b) => b.onclick = () => sendWhatsApp(orders.find((o) => String(o.id) === b.dataset.wa)));
    $$('.col-b').forEach((cb) => {
      cb.ondragover = (e) => { e.preventDefault(); cb.classList.add('over'); };
      cb.ondragleave = () => cb.classList.remove('over');
      cb.ondrop = async (e) => {
        e.preventDefault(); cb.classList.remove('over');
        const id = e.dataTransfer.getData('text/plain'); const o = orders.find((x) => String(x.id) === id);
        const sid = Number(cb.dataset.s); if (!o || o.status_id === sid) return;
        try {
          const upd = await api.post(`/orders/${o.id}/status`, { status_id: sid });
          Object.assign(o, upd); draw(); toast(`${o.code} → ${upd.status_name}`);
          if ($('#ask').checked && o.customer_phone) {
            modal({ title: 'Avisar al cliente', body: `<p style="margin:0">¿Le avisás a <b>${esc(o.customer_name)}</b> que su ${esc(device(o))} pasó a <b>${esc(upd.status_name)}</b>?</p>`,
              actions: [{ label: 'No' }, { label: 'Editar mensaje', onClick: () => composer(o) }, { label: `${icon('wa')} Avisar por WhatsApp`, cls: 'wa', onClick: () => sendWhatsApp(o) }] });
          }
        } catch (err) { fail(err); }
      };
    });
  };
  draw();
}

// ---------- Nueva orden ----------
export async function create(el, _, query) {
  const f = { device_type: 'celular', items: [], checklist_in: {}, damages: [], unlock_type: '', unlock_code: '', priority: 'normal', due_date: '', technician_id: state.user.role === 'tecnico' ? state.user.id : '' };
  let customer = null; let warrantyOf = null; let appointmentId = null;
  const [brands, models] = await Promise.all([api.get('/catalog/brands').catch(() => []), can('prices.view') ? api.get('/catalog/models').catch(() => []) : []]);
  if (query.customer_id) customer = await api.get(`/customers/${query.customer_id}`).catch(() => null);
  if (query.warranty_of) {
    const p = await api.get(`/orders/${query.warranty_of}`);
    warrantyOf = p; customer = p.customer; Object.assign(f, { device_type: p.device_type || 'celular', brand: p.brand, model: p.model, imei: p.imei, color: p.color, problem: 'Reclamo de garantía: ', priority: 'alta' });
  }
  if (query.appointment) {
    appointmentId = query.appointment;
    Object.assign(f, { brand: query.brand || '', model: query.model || '', problem: query.reason || '' });
    if (DEVICE_TYPES.some(([k]) => k === query.device_type)) f.device_type = query.device_type;
    if (query.cid) customer = await api.get(`/customers/${query.cid}`).catch(() => null);
    else if (query.name) customer = { _new: true, name: query.name, phone: query.phone || '' };
  }
  if (query.model_id) { const m = models.find((x) => String(x.id) === query.model_id); if (m) Object.assign(f, { brand: m.brand, model: m.model }); }
  if (query.items) { try { f.items = JSON.parse(query.items); } catch { /* nada */ } }

  el.innerHTML = pageHead(warrantyOf ? `Ingreso por garantía de ${esc(warrantyOf.code)}` : 'Nueva orden de reparación', 'Completá los datos del equipo y del cliente', '', '#/ordenes') + `
  <form id="of" autocomplete="off"><div class="split">
   <div class="stack">
    <div class="card"><div class="card-h"><h3>${icon('user')} Cliente</h3></div><div class="card-b" id="cust"></div></div>
    <div class="card"><div class="card-h"><h3>${icon('phone')} Equipo</h3></div><div class="card-b">
      <div class="seg mb" id="dty">${DEVICE_TYPES.map(([k, l]) => `<button type="button" data-ty="${k}" class="${k === f.device_type ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="fg c2">
      <label class="f">Marca<input name="brand" list="dl-brands" value="${esc(f.brand || '')}" placeholder="Samsung, Motorola, Xiaomi…" required></label>
      <label class="f">Modelo<input name="model" list="dl-models" value="${esc(f.model || '')}" placeholder="Escribí y elegí: A15, G24, Note 13…" required></label>
      <datalist id="dl-brands">${brands.map((b) => `<option value="${esc(b)}">`).join('')}</datalist><datalist id="dl-models"></datalist>
      <label class="f">IMEI / N° de serie<input name="imei" value="${esc(f.imei || '')}" inputmode="numeric" placeholder="*#06# para verlo"></label>
      <label class="f">Color<input name="color" value="${esc(f.color || '')}"></label>
      <div class="spanall" id="q-color"></div>
      <label class="f spanall">Falla que reporta el cliente<textarea name="problem" required placeholder="Ej: se cayó y no da imagen, carga solo en cierta posición…">${esc(f.problem || '')}</textarea></label>
      <div class="spanall" id="q-prob"></div>
      <label class="f spanall">Accesorios que deja<input name="accessories" placeholder="Ej: funda, chip, cargador (vacío = solo el equipo)"></label>
      <div class="spanall" id="q-acc"></div>
    </div>
    <div class="section-t mt">Desbloqueo</div>
    <div class="seg" id="ut">${UNLOCK.map(([k, l]) => `<button type="button" data-u="${k}" class="${k === f.unlock_type ? 'on' : ''}">${k ? l : 'Sin bloqueo'}</button>`).join('')}</div>
    <div id="uc" class="mt-s"></div></div></div>
    <div class="card"><div class="card-h"><h3>${icon('check')} Checklist de ingreso</h3><span class="small muted">Qué funciona al recibirlo</span></div><div class="card-b" id="ck"></div></div>
    <div class="card" id="dg-card"><div class="card-h"><h3>${icon('alert')} Daños visibles</h3><span class="small muted">Marcá dónde tiene rayones o golpes</span></div><div class="card-b" id="dg"></div></div>
   </div>
   <div class="stack" style="position:sticky;top:80px">
    <div class="card"><div class="card-h"><h3>${icon('calc')} Presupuesto estimado</h3></div><div class="card-b">
      ${can('prices.view') ? '<div id="pp"></div>' : ''}
      <div id="its" class="mt-s"></div>
      <div class="row mt-s"><input id="fi-d" placeholder="Agregar ítem a mano"><input id="fi-p" placeholder="${can('orders.prices') ? '$' : 'A cotizar'}" inputmode="decimal" style="width:110px" ${can('orders.prices') ? '' : 'disabled'}><button type="button" class="btn icon" id="fi-a">${icon('plus')}</button></div>
    </div></div>
    <div class="card"><div class="card-h"><h3>${icon('settings')} Asignación</h3></div><div class="card-b"><div class="fg c2">
      <label class="f">Técnico<select name="technician_id">${opts(techs().map((u) => [u.id, u.name]), f.technician_id, { empty: 'Sin asignar' })}</select></label>
      <label class="f">Prioridad<select name="priority">${opts(Object.entries(PRIO).map(([k, [l]]) => [k, l]), f.priority)}</select></label>
      <label class="f spanall">Fecha prometida<input type="date" name="due_date" value="${f.due_date}"></label>
      <div class="row wrap spanall">${[0, 1, 2, 3, 7].map((d) => `<button type="button" class="chip" data-due="${d}">${d === 0 ? 'Hoy' : d === 1 ? 'Mañana' : `+${d} días`}</button>`).join('')}</div>
      <label class="f spanall">Notas internas<textarea name="internal_notes" style="min-height:60px" placeholder="Solo las ve el equipo de trabajo"></textarea></label>
    </div></div></div>
    ${can('cash') ? `<div class="card"><div class="card-h"><h3>${icon('dollar')} Seña</h3></div><div class="card-b"><div class="fg c2">
      <label class="f">Monto<input name="dep_amount" data-num inputmode="decimal" placeholder="0"></label><label class="f">Medio<select name="dep_method">${opts(state.settings.payment_methods || [])}</select></label></div></div></div>` : ''}
    <div class="card"><div class="card-b stack" style="gap:10px">
      <label class="check"><input type="checkbox" name="send_wa" checked> Enviar comprobante y link de seguimiento por WhatsApp</label>
      <label class="check"><input type="checkbox" name="print"> Imprimir orden de ingreso (A4 / PDF)</label>
      <button class="btn primary block" style="height:46px;font-size:15px">${icon('check')} Crear orden</button>
    </div></div>
   </div></div></form>`;

  // Cliente
  const drawCustomer = () => {
    const box = $('#cust');
    if (!customer) {
      customerPicker(box, (c) => { customer = c; drawCustomer(); }, { inlineNew: true });
      box.insertAdjacentHTML('beforeend', '<div class="small muted mt-s">Escribí al menos 2 letras. Si no existe, lo creás en el momento.</div>');
      return;
    }
    if (customer._new) {
      box.innerHTML = `<div class="fg c2"><label class="f">Nombre y apellido<input id="cn" value="${esc(customer.name)}" required></label><label class="f">WhatsApp / teléfono<input id="cp" value="${esc(customer.phone || '')}" inputmode="tel" placeholder="11 2345 6789"></label>
        <label class="f">Email<input id="ce" type="email" placeholder="opcional"></label><label class="f">DNI<input id="cd" placeholder="opcional"></label></div><button type="button" class="btn sm ghost mt-s" id="cx">${icon('x', 14)} Buscar otro cliente</button>`;
    } else {
      box.innerHTML = `<div class="row"><div class="avatar">${esc(customer.name.slice(0, 1).toUpperCase())}</div><div class="grow"><b>${esc(customer.name)}</b><div class="small muted">${esc([customer.phone, customer.email, customer.dni && 'DNI ' + customer.dni].filter(Boolean).join(' · ') || 'Sin datos de contacto')}</div></div>
        ${customer.balance > 0 ? `<span class="badge warn">Debe ${money(customer.balance)}</span>` : ''}<button type="button" class="btn sm" id="cx">Cambiar</button></div>`;
    }
    $('#cx').onclick = () => { customer = null; drawCustomer(); };
  };
  drawCustomer();

  // Modelos y precios
  const brandIn = $('[name=brand]'), modelIn = $('[name=model]');
  const modelId = () => models.find((m) => m.brand.toLowerCase() === brandIn.value.trim().toLowerCase() && m.model.toLowerCase() === modelIn.value.trim().toLowerCase())?.id;
  const fillModels = () => { const b = brandIn.value.trim().toLowerCase(); $('#dl-models').innerHTML = models.filter((m) => !b || m.brand.toLowerCase() === b).map((m) => `<option value="${esc(m.model)}">`).join(''); };
  const drawItems = () => {
    const tot = f.items.reduce((s, i) => s + num(i.unit_price) * (i.qty || 1), 0);
    $('#its').innerHTML = f.items.length ? `<div class="list" style="border:1px solid var(--border);border-radius:10px">${f.items.map((i, k) => `<div class="li" style="padding:8px 12px"><div class="grow">${esc(i.description)}</div><input data-ip="${k}" value="${i.unit_price}" inputmode="decimal" style="width:100px;height:30px;text-align:right" ${can('orders.prices') ? '' : 'disabled title="Solo mostrador o administración cambian precios"'}><button type="button" class="btn sm ghost icon" data-ix="${k}">${icon('x', 14)}</button></div>`).join('')}
      <div class="li" style="padding:10px 12px"><b class="grow">Total estimado</b><b class="num">${money(tot)}</b></div></div>` : '<div class="small muted">Sin ítems. Podés dejarlo vacío y presupuestar después del diagnóstico.</div>';
    $$('[data-ix]').forEach((b) => b.onclick = () => { const it = f.items.splice(Number(b.dataset.ix), 1)[0]; drawItems(); if (it.price_id) $(`#pp [data-id="${it.price_id}"]`)?.classList.remove('on'); });
    $$('[data-ip]').forEach((inp) => inp.onchange = () => { f.items[Number(inp.dataset.ip)].unit_price = num(inp.value); drawItems(); });
  };
  let lastModel;
  const loadPrices = () => { if (!$('#pp')) return; const mid = modelId() || null; if (mid === lastModel) return; lastModel = mid; pricePicker($('#pp'), modelId(), { selected: f.items.map((i) => i.price_id), onToggle: (p, on) => {
    if (on) f.items.push({ kind: 'servicio', description: p.service_name + (p.variant ? ` (${p.variant})` : ''), service_id: p.service_id, unit_price: p.price, price_id: p.id });
    else f.items = f.items.filter((i) => i.price_id !== p.id);
    drawItems();
  } }); };
  brandIn.oninput = () => { fillModels(); };
  brandIn.onchange = () => { fillModels(); loadPrices(); };
  modelIn.onchange = loadPrices; modelIn.oninput = debounce(loadPrices, 400);
  fillModels(); loadPrices(); drawItems();
  $('#fi-a').onclick = () => { const d = $('#fi-d').value.trim(); if (!d) return; f.items.push({ kind: 'servicio', description: d, unit_price: num($('#fi-p').value) }); $('#fi-d').value = ''; $('#fi-p').value = ''; drawItems(); };
  $('#fi-d').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#fi-a').click(); } };

  // Desbloqueo
  let getPattern = () => '';
  const drawUnlock = () => {
    const t = f.unlock_type; const box = $('#uc');
    if (t === 'patron') getPattern = patternWidget(box, f.unlock_code, { onChange: (v) => { f.unlock_code = v; } });
    else box.innerHTML = t ? `<input id="ucode" placeholder="${t === 'pin' ? 'PIN' : 'Contraseña'}" value="${esc(f.unlock_code)}" style="max-width:260px">` : '';
    $('#ucode')?.addEventListener('input', (e) => { f.unlock_code = e.target.value; });
  };
  $$('#ut button').forEach((b) => b.onclick = () => { f.unlock_type = b.dataset.u; f.unlock_code = ''; $$('#ut button').forEach((x) => x.classList.toggle('on', x === b)); drawUnlock(); });
  drawUnlock();
  // Tipo de equipo: cambia el checklist, las fallas y accesorios sugeridos, y la lista de marcas y modelos
  let ckVal = { ...f.checklist_in };
  let getCk = () => ckVal;
  const quick = await deviceQuick();
  const drawType = () => {
    const t = f.device_type;
    getCk = checklistWidget($('#ck'), ckVal, { items: checklistFor(t), onChange: (v) => { ckVal = v; } });
    $('#dg-card').hidden = !['celular', 'tablet'].includes(t);
    quickChips($('#q-prob'), quick.problems?.[t] || quick.problems?.celular || [], $('[name=problem]'), { mode: 'append' });
    quickChips($('#q-acc'), quick.accessories?.[t] || quick.accessories?.celular || [], $('[name=accessories]'), { mode: 'toggle' });
  };
  quickChips($('#q-color'), quick.colors || [], $('[name=color]'), { mode: 'set' });
  $$('#dty button').forEach((b) => b.onclick = () => {
    f.device_type = b.dataset.ty; $$('#dty button').forEach((x) => x.classList.toggle('on', x === b));
    ckVal = Object.fromEntries(Object.entries(getCk()).filter(([k]) => checklistFor(f.device_type).includes(k)));
    drawType();
  });
  drawType();
  attachDevicePicker({ brand: brandIn, model: modelIn, imei: $('[name=imei]'), type: () => f.device_type, onPick: (d) => {
    if (d.type && d.type !== f.device_type && DEVICE_TYPES.some(([k]) => k === d.type)) $(`#dty [data-ty="${d.type}"]`)?.click();
    if (!$('[name=imei]').value) $('[name=imei]').focus();
  } });
  const getDmg = diagramWidget($('#dg'), f.damages);
  $$('[data-due]').forEach((b) => b.onclick = () => { $('[name=due_date]').value = addDays(todayISO(), Number(b.dataset.due)); });

  $('#of').onsubmit = async (e) => {
    e.preventDefault();
    if (!customer) return toast('Elegí o creá el cliente', 'err');
    const d = formData($('#of'));
    const body = { device_type: f.device_type, brand: d.brand, model: d.model, imei: d.imei, color: d.color, problem: d.problem, accessories: d.accessories, technician_id: d.technician_id || null, priority: d.priority, due_date: d.due_date, internal_notes: d.internal_notes,
      unlock_type: f.unlock_type, unlock_code: f.unlock_type === 'patron' ? getPattern() : f.unlock_code, checklist_in: getCk(), damages: ['celular', 'tablet'].includes(f.device_type) ? getDmg() : [], items: f.items.map(({ price_id, ...i }) => i), warranty_of: warrantyOf?.id, appointment_id: appointmentId };
    if (customer._new) body.customer = { name: $('#cn').value.trim(), phone: $('#cp').value.trim(), email: $('#ce').value.trim(), dni: $('#cd').value.trim() };
    else body.customer_id = customer.id;
    if (customer._new && !body.customer.name) return toast('Falta el nombre del cliente', 'err');
    if (num(d.dep_amount) > 0) body.deposit = { amount: d.dep_amount, method: d.dep_method };
    const wantWa = d.send_wa && (customer._new ? body.customer.phone : customer.phone);
    const w = wantWa || d.print ? window.open('about:blank', '_blank') : null;
    const btn = $('#of button.primary'); btn.disabled = true;
    try {
      const o = await api.post('/orders', body);
      toast(`Orden ${o.code} creada`);
      if (wantWa) { const r = await api.post(`/orders/${o.id}/notify`, { type: 'status', channel: 'whatsapp' }); w.location.href = r.wa_url; if (d.print) window.open(`/imprimir/orden/${o.id}?auto=1`, '_blank'); }
      else if (d.print) w.location.href = `/imprimir/orden/${o.id}?auto=1`;
      location.hash = `#/ordenes/${o.id}`;
    } catch (err) { w?.close(); fail(err); } finally { btn.disabled = false; }
  };
}

// ---------- Detalle ----------
export async function detail(el, [id]) {
  let o = await api.get(`/orders/${id}`);
  const refresh = async () => { o = await api.get(`/orders/${id}`); draw(); };
  const draw = () => {
    const closed = isClosed(o);
    const bs = BUDGET[o.budget_status] || BUDGET.pendiente;
    const link = o.public_link;
    el.innerHTML = `<a class="back" href="#/ordenes">${icon('back', 16)} Órdenes</a>
    <div class="od-head"><div class="dev-ic">${icon('phone')}</div><div class="grow"><div class="row wrap"><h1 style="font-size:22px">${esc(o.code)} · ${esc(device(o))}</h1>${statusBadge(o)}${prioBadge(o.priority)}${o.warranty_parent ? `<a class="badge warn" href="#/ordenes/${o.warranty_parent.id}">Garantía de ${esc(o.warranty_parent.code)}</a>` : ''}</div>
      <div class="muted">${esc(o.customer_name)} · ingresó ${fdatetime(o.created_at)}${o.due_date ? ` · prometido para el <b class="${overdue(o) ? 'danger-t' : ''}">${fdate(o.due_date)}</b>` : ''}</div></div></div>
    <div class="toolbar">
      <select id="stsel" style="width:auto;min-width:190px">${opts(state.statuses.map((s) => [s.id, s.name]), o.status_id)}</select>
      <button class="btn wa" id="b-wa">${icon('wa')} Avisar estado</button>
      <button class="btn" id="b-bud">${icon('send')} Presupuesto por WhatsApp</button>
      <button class="btn" id="b-msg">${icon('mail')} Mensaje / email</button>
      <button class="btn" id="b-print">${icon('printer')} Imprimir</button>
      ${aiOn() ? `<button class="btn ai" id="b-ai">${icon('sparkle')} Diagnóstico IA</button><button class="btn ghost" id="b-ask" title="Preguntarle a la IA sobre esta orden">${icon('sparkle')} Preguntar</button>` : ''}
      ${!closed ? `<button class="btn ${o.status_kind === 'ready' ? 'primary' : ''}" id="b-del">${icon('check')} Entregar</button>` : `<button class="btn" id="b-war">${icon('shield')} Ingresar por garantía</button>`}
      ${can('orders.delete') ? `<button class="btn ghost danger icon" id="b-rm" title="Eliminar orden">${icon('trash')}</button>` : ''}
    </div>
    <div class="split"><div class="stack">
      <div class="card"><div class="card-h"><h3>${icon('calc')} Presupuesto y trabajos</h3><div class="row">${badge(...bs)}${o.budget_status === 'enviado' ? `<button class="btn sm" data-ans="1">${icon('check', 14)} Aprobado</button><button class="btn sm" data-ans="0">${icon('x', 14)} Rechazado</button>` : ''}</div></div>
        ${o.items.length ? `<div class="tbl-wrap"><table class="t"><thead><tr><th>Descripción</th><th class="c">Cant.</th><th class="r">Precio</th><th class="r">Subtotal</th><th></th></tr></thead><tbody>
        ${o.items.map((i) => `<tr><td><div class="bold">${esc(i.description)}</div><div class="small muted">${i.kind === 'repuesto' ? `Repuesto de stock${can('finance') && i.unit_cost ? ` · costo ${money(i.unit_cost)}` : ''}${!i.unit_price ? ' · <i>no se muestra al cliente</i>' : ''}` : i.kind === 'servicio' ? 'Servicio' : 'Ítem'}</div></td>
          <td class="c"><input data-q="${i.id}" value="${i.qty}" style="width:58px;text-align:center" ${closed ? 'disabled' : ''}></td>
          <td class="r"><input data-p="${i.id}" value="${i.unit_price}" inputmode="decimal" style="width:110px;text-align:right" ${closed || !can('orders.prices') ? 'disabled' : ''}></td>
          <td class="r num bold">${money(i.qty * i.unit_price)}</td><td class="r">${closed ? '' : `<button class="btn sm ghost icon" data-rm="${i.id}">${icon('trash', 15)}</button>`}</td></tr>`).join('')}</tbody></table></div>` : empty('Todavía no hay trabajos cargados', 'calc')}
        ${closed ? '' : `<div class="card-b row wrap" style="border-top:1px solid var(--border)">${can('prices.view') ? `<button class="btn sm" id="add-s">${icon('tag', 15)} Servicio de la lista</button>` : ''}<button class="btn sm" id="add-p">${icon('box', 15)} Repuesto del stock</button><button class="btn sm" id="add-f">${icon('plus', 15)} Ítem libre</button></div>`}
        <div class="totals"><div class="r"><span class="muted">Total</span><b class="num">${money(o.total)}</b></div>
          <div class="r"><span class="muted">Pagado / señas</span><span class="num">${money(o.paid)}</span></div>
          ${o.on_account ? `<div class="r"><span class="muted">A cuenta corriente</span><span class="num">${money(o.on_account)}</span></div>` : ''}
          <div class="r big"><span>Saldo</span><span class="num ${o.balance > 0 ? 'warn-t' : 'ok-t'}">${money(Math.max(o.balance, 0))}</span></div>
          ${can('cash') ? `<div class="row mt-s" style="justify-content:flex-end"><button class="btn sm" id="b-pay">${icon('dollar', 15)} Registrar pago / seña</button></div>` : ''}
          ${o.payments?.length ? `<div class="small muted">${o.payments.map((p) => `${fdate(p.created_at)} · ${esc(p.method)} · ${money(p.amount)}`).join('<br>')}</div>` : ''}
        </div></div>

      <div class="card"><div class="card-h"><h3>${icon('wrench')} Diagnóstico y notas</h3></div><div class="card-b fg">
        <label class="f">Falla reportada<textarea id="d-problem" style="min-height:60px">${esc(o.problem || '')}</textarea></label>
        <label class="f">Diagnóstico técnico <small>(lo ve el cliente en el seguimiento)</small><textarea id="d-diag" placeholder="Ej: módulo dañado, se recomienda cambio…">${esc(o.diagnosis || '')}</textarea></label>
        <label class="f">Notas internas <small>(solo el equipo)</small><textarea id="d-notes" style="min-height:60px">${esc(o.internal_notes || '')}</textarea></label>
        <div><button class="btn primary sm" id="d-save">${icon('check', 15)} Guardar</button></div></div></div>

      <div class="card"><div class="card-h"><h3>${icon('camera')} Fotos</h3><span class="small muted">Las marcadas como “visible” aparecen en el seguimiento del cliente</span></div><div class="card-b"><div class="photos">
        ${o.photos.map((p) => `<div class="photo"><img src="/uploads/${esc(p.filename)}" data-src="/uploads/${esc(p.filename)}">${p.public ? '<span class="badge violet pub">Visible</span>' : ''}<div class="ov"><button data-pv="${p.id}" data-v="${p.public ? 0 : 1}">${p.public ? 'Ocultar' : 'Mostrar'}</button><button data-pd="${p.id}">Borrar</button></div></div>`).join('')}
        <label class="upload">${icon('camera')}<span>Agregar fotos</span><input type="file" accept="image/*" multiple hidden id="ph-in"></label></div></div></div>

      <div class="card"><div class="card-h"><h3>${icon('check')} Estado del equipo al ingresar</h3><button class="btn sm" id="ck-save">${icon('check', 14)} Guardar cambios</button></div><div class="card-b"><div id="ck"></div><div class="section-t mt">Daños visibles</div><div id="dg"></div>
        ${Object.keys(o.checklist_out || {}).length ? `<div class="section-t mt">Control al entregar</div><div id="ckout"></div>` : ''}</div></div>
    </div>

    <div class="stack">
      <div class="card"><div class="card-h"><h3>${icon('user')} Cliente</h3><a class="btn sm ghost" href="#/clientes/${o.customer_id}">Ver ficha</a></div><div class="card-b"><dl class="kv">
        <dt>Nombre</dt><dd>${esc(o.customer_name)}</dd><dt>WhatsApp</dt><dd>${o.customer_phone ? `<a href="#" id="c-wa">${esc(o.customer_phone)}</a>` : '<span class="faint">—</span>'}</dd>
        <dt>Email</dt><dd>${esc(o.customer_email || '—')}</dd>${o.customer_dni ? `<dt>DNI</dt><dd>${esc(o.customer_dni)}</dd>` : ''}
        ${o.customer.history.length ? `<dt>Otras órdenes</dt><dd>${o.customer.history.map((h) => `<a href="#/ordenes/${h.id}">${esc(h.code)}</a> <span class="muted small">${esc(device(h))}</span>`).join('<br>')}</dd>` : ''}</dl></div></div>

      <div class="card"><div class="card-h"><h3>${icon('phone')} Equipo</h3><button class="btn sm ghost" id="e-edit">${icon('edit', 14)} Editar</button></div><div class="card-b"><dl class="kv">
        <dt>Equipo</dt><dd>${o.device_type && o.device_type !== 'celular' ? `<span class="badge">${esc(typeLabel(o.device_type))}</span> ` : ''}${esc(device(o))}${o.color ? ` · ${esc(o.color)}` : ''}</dd><dt>IMEI</dt><dd>${esc(o.imei || '—')}</dd>
        <dt>Accesorios</dt><dd>${esc(o.accessories || 'Solo el equipo')}</dd>
        <dt>Desbloqueo</dt><dd>${o.unlock_type ? `${esc((UNLOCK.find((u) => u[0] === o.unlock_type) || [])[1] || o.unlock_type)} ${o.unlock_type === 'patron' ? '' : `<span id="uv" class="bold" data-c="${esc(o.unlock_code || '')}">••••</span> <button class="btn sm ghost icon" id="ushow">${icon('eye', 14)}</button>`}${o.unlock_code_error ? `<div class="small muted">${esc(o.unlock_code_error)}</div>` : ''}` : 'Sin bloqueo'}</dd></dl>
        ${o.unlock_type === 'patron' && o.unlock_code ? '<div id="upat" class="mt-s"></div>' : ''}
        <div class="fg c2 mt"><label class="f">Técnico<select id="e-tech">${opts(techs().map((u) => [u.id, u.name]), o.technician_id, { empty: 'Sin asignar' })}</select></label>
        <label class="f">Prioridad<select id="e-prio">${opts(Object.entries(PRIO).map(([k, [l]]) => [k, l]), o.priority)}</select></label>
        <label class="f spanall">Fecha prometida<input type="date" id="e-due" value="${esc(o.due_date || '')}"></label></div>
        ${o.warranty_until ? `<div class="notice mt">${icon('shield')}<div>Garantía hasta el <b>${fdate(o.warranty_until)}</b> (${o.warranty_days} días)${o.warranty_until < todayISO() ? ' · <span class="danger-t">vencida</span>' : ''}</div></div>` : ''}
      </div></div>

      <div class="card"><div class="card-h"><h3>${icon('link')} Seguimiento online</h3></div><div class="card-b"><div class="row" style="align-items:flex-start">
        <img src="/qr.svg?text=${encodeURIComponent(link)}" width="104" height="104" style="border-radius:8px;background:#fff;padding:4px;border:1px solid var(--border)">
        <div class="grow small"><div class="muted">El cliente ve el estado, el presupuesto (y puede aprobarlo) y las fotos visibles.</div>
        <div class="row wrap mt-s"><button class="btn sm" id="l-copy">${icon('copy', 14)} Copiar link</button><a class="btn sm" href="${esc(link)}" target="_blank">${icon('eye', 14)} Ver</a></div></div></div>
        ${!state.settings.public_url ? `<div class="small muted mt-s">${icon('alert', 13)} Este link funciona dentro del WiFi del local. Para que el cliente lo abra desde cualquier lugar, configurá la dirección pública (ver LEEME, sección 8).</div>` : ''}</div></div>

      <div class="card"><div class="card-h"><h3>${icon('clock')} Historial</h3></div><div class="card-b">
        <div class="row mb"><input id="ev-t" placeholder="Agregar nota…"><label class="check small" title="Visible para el cliente en el seguimiento"><input type="checkbox" id="ev-p"> Cliente</label><button class="btn icon" id="ev-a">${icon('plus')}</button></div>
        <ul class="timeline">${o.events.map((e) => `<li class="${e.public ? 'pub' : ''}"><div class="m">${esc(e.message)}</div><div class="w">${fdatetime(e.created_at)}${e.user_name ? ` · ${esc(e.user_name)}` : ''}${e.public ? ' · visible al cliente' : ''}</div></li>`).join('')}</ul></div></div>
    </div></div>`;
    bind();
  };

  const upd = async (body, msg = 'Guardado') => { try { await api.put(`/orders/${o.id}`, body); toast(msg); await refresh(); } catch (e) { fail(e); } };
  const bind = () => {
    $('#stsel').onchange = async (e) => {
      const sid = Number(e.target.value); const s = state.statuses.find((x) => x.id === sid);
      if (s.kind === 'delivered') { e.target.value = o.status_id; return deliverModal(o, refresh); }
      try {
        o = { ...o, ...(await api.post(`/orders/${o.id}/status`, { status_id: sid })) };
        await refresh();
        if (o.customer_phone) modal({ title: 'Estado actualizado', body: `<p style="margin:0">La orden pasó a <b>${esc(s.name)}</b>. ¿Le avisás al cliente?</p>`, actions: [{ label: 'Ahora no' }, { label: 'Editar mensaje', onClick: () => composer(o, s.kind === 'budget' ? 'budget' : 'status', refresh) }, { label: `${icon('wa')} Avisar por WhatsApp`, cls: 'wa', onClick: () => sendWhatsApp(o, s.kind === 'budget' ? 'budget' : 'status').then(refresh) }] });
      } catch (err) { fail(err); }
    };
    $('#b-wa').onclick = () => sendWhatsApp(o).then(refresh);
    $('#b-bud').onclick = () => { if (!o.items.length) return toast('Cargá al menos un trabajo para presupuestar', 'err'); sendWhatsApp(o, 'budget').then(refresh); };
    $('#b-msg').onclick = () => composer(o, 'status', refresh);
    $('#b-print').onclick = () => printMenu(o);
    if ($('#b-ai')) { $('#b-ai').onclick = () => aiDiagnose(o, refresh); $('#b-ask').onclick = () => openAssistant({ order: o }); }
    if ($('#b-del')) $('#b-del').onclick = () => deliverModal(o, refresh);
    if ($('#b-war')) $('#b-war').onclick = () => { location.hash = `#/ordenes/nueva?warranty_of=${o.id}`; };
    if ($('#b-rm')) $('#b-rm').onclick = async () => { if (await confirmBox(`¿Eliminar la orden ${esc(o.code)}? Se devuelven al stock los repuestos usados. Esta acción no se puede deshacer.`, { ok: 'Eliminar', danger: true })) { try { await api.del(`/orders/${o.id}`); toast('Orden eliminada'); location.hash = '#/ordenes'; } catch (e) { fail(e); } } };
    $$('[data-ans]').forEach((b) => b.onclick = async () => { await api.post(`/orders/${o.id}/budget/answer`, { approved: b.dataset.ans === '1' }).catch(fail); refresh(); });
    $$('[data-q]').forEach((i) => i.onchange = async () => { await api.put(`/orders/${o.id}/items/${i.dataset.q}`, { qty: num(i.value) }).catch(fail); refresh(); });
    $$('[data-p]').forEach((i) => i.onchange = async () => { await api.put(`/orders/${o.id}/items/${i.dataset.p}`, { unit_price: num(i.value) }).catch(fail); refresh(); });
    $$('[data-rm]').forEach((b) => b.onclick = async () => { await api.del(`/orders/${o.id}/items/${b.dataset.rm}`).catch(fail); refresh(); });
    if ($('#add-s')) $('#add-s').onclick = addService;
    if ($('#add-p')) $('#add-p').onclick = addPart;
    if ($('#add-f')) $('#add-f').onclick = addFree;
    if ($('#b-pay')) $('#b-pay').onclick = payModal;
    $('#d-save').onclick = () => upd({ problem: $('#d-problem').value, diagnosis: $('#d-diag').value, internal_notes: $('#d-notes').value });
    $$('.photo img').forEach((img) => img.onclick = () => lightbox(img.dataset.src));
    $$('[data-pv]').forEach((b) => b.onclick = async () => { await api.put(`/orders/${o.id}/photos/${b.dataset.pv}`, { public: b.dataset.v === '1' }).catch(fail); refresh(); });
    $$('[data-pd]').forEach((b) => b.onclick = async () => { if (await confirmBox('¿Borrar esta foto?', { ok: 'Borrar', danger: true })) { await api.del(`/orders/${o.id}/photos/${b.dataset.pd}`).catch(fail); refresh(); } });
    $('#ph-in').onchange = async (e) => {
      const files = [...e.target.files]; if (!files.length) return;
      toast(`Subiendo ${files.length} foto(s)…`);
      for (const f of files) { try { await api.post(`/orders/${o.id}/photos`, { data: await resizeImage(f), public: false }); } catch (err) { fail(err); } }
      refresh();
    };
    const getCk = checklistWidget($('#ck'), o.checklist_in, { items: checklistFor(o.device_type) });
    const getDmg = diagramWidget($('#dg'), o.damages);
    if ($('#ckout')) checklistWidget($('#ckout'), o.checklist_out, { readonly: true, items: checklistFor(o.device_type) });
    $('#ck-save').onclick = () => upd({ checklist_in: getCk(), damages: getDmg() });
    if ($('#upat')) patternWidget($('#upat'), o.unlock_code, { readonly: true });
    if ($('#ushow')) $('#ushow').onclick = () => { const s = $('#uv'); s.textContent = s.textContent === '••••' ? s.dataset.c || '(vacío)' : '••••'; };
    if ($('#c-wa')) $('#c-wa').onclick = (e) => { e.preventDefault(); composer(o, 'status', refresh); };
    $('#e-tech').onchange = (e) => upd({ technician_id: e.target.value || null }, 'Técnico asignado');
    $('#e-prio').onchange = (e) => upd({ priority: e.target.value });
    $('#e-due').onchange = (e) => upd({ due_date: e.target.value || null });
    $('#e-edit').onclick = editDevice;
    $('#l-copy').onclick = () => copyText(o.public_link);
    $('#ev-a').onclick = async () => { const t = $('#ev-t').value.trim(); if (!t) return; await api.post(`/orders/${o.id}/events`, { message: t, public: $('#ev-p').checked }).catch(fail); refresh(); };
    $('#ev-t').onkeydown = (e) => { if (e.key === 'Enter') $('#ev-a').click(); };
  };

  async function addService() {
    let list = [];
    const m = modal({ title: 'Agregar servicio de la lista de precios', size: 'wide', body: `<div class="search" style="max-width:none">${icon('search')}<input id="sq" placeholder="Filtrar…"></div><div id="sl" class="list mt-s" style="max-height:420px;overflow:auto;border:1px solid var(--border);border-radius:10px">${loading()}</div>` });
    list = o.model_id ? await api.get(`/catalog/quote?model_id=${o.model_id}`).catch(() => []) : [];
    if (!list.length) list = await api.get('/catalog/prices' + qs({ brand: o.brand })).catch(() => []);
    const draw = () => {
      const t = $('#sq', m.el).value.trim().toLowerCase();
      const rows = list.filter((p) => !t || `${p.service_name} ${p.variant} ${p.brand} ${p.model}`.toLowerCase().includes(t));
      $('#sl', m.el).innerHTML = rows.map((p) => `<div class="li click" data-id="${p.id}"><div class="grow"><div class="t1">${esc(p.service_name)}${p.variant ? ` · ${esc(p.variant)}` : ''}</div><div class="t2">${esc(p.model ? `${p.brand} ${p.model}` : 'Precio general')}${p.product_name ? ` · repuesto: ${esc(p.product_name)} (stock ${p.product_stock})` : ''}</div></div><b class="num">${money(p.price)}</b></div>`).join('') || empty('No hay precios cargados para este equipo');
      $$('[data-id]', m.el).forEach((li) => li.onclick = () => pick(rows.find((p) => String(p.id) === li.dataset.id)));
    };
    const pick = async (p) => {
      const desc = p.service_name + (p.variant ? ` (${p.variant})` : '');
      let usePart = false;
      if (p.product_id) {
        usePart = await new Promise((res) => {
          let settled = false;
          const done = (v) => { if (!settled) { settled = true; res(v); } };
          modal({
            title: 'Repuesto vinculado',
            body: `<p style="margin:0">Este servicio usa <b>${esc(p.product_name)}</b> (stock actual: ${p.product_stock}). ¿Lo descontamos del stock ahora?</p>`,
            onClose: () => done(null),
            actions: [
              { label: 'No, después', onClick: () => done(false) },
              { label: 'Sí, descontar', cls: 'primary', onClick: () => done(true) },
            ],
          });
        });
        if (usePart === null) return;
      }
      try {
        const items = [{ kind: 'servicio', description: desc, service_id: p.service_id, unit_price: p.price }];
        if (usePart) items.push({ kind: 'repuesto', product_id: p.product_id, unit_price: 0 });
        await api.post(`/orders/${o.id}/items`, items.length > 1 ? { items } : items[0]);
        m.close(); toast(usePart ? 'Servicio y repuesto agregados' : 'Servicio agregado'); refresh();
      } catch (e) { fail(e); }
    };
    $('#sq', m.el).oninput = draw; draw();
  }
  function addPart() {
    const m = modal({ title: 'Agregar repuesto del stock', size: 'wide', body: `<div id="ps"></div><div class="small muted mt-s">Se descuenta del stock al agregarlo. Si lo cobrás dentro de un servicio, dejá el precio en $0 y no se mostrará al cliente.</div>` });
    productSearch($('#ps', m.el), { kind: 'repuesto', forModel: o.model || '', onPick: (p) => {
      m.close();
      modal({ title: esc(p.name), body: `<form class="fg c2" id="pf"><label class="f">Cantidad<input name="qty" data-num value="1"></label><label class="f">Precio al cliente<input name="unit_price" data-num value="0" inputmode="decimal" ${can('orders.prices') ? '' : `disabled`}><small>$0 = incluido en el servicio</small></label></form>
        <div class="small muted mt-s">Stock disponible: ${p.stock}${can('finance') ? ` · costo ${money(p.cost)}` : ''} · precio sugerido ${money(p.price)}</div>`,
      actions: [{ label: 'Cancelar' }, { label: 'Agregar', cls: 'primary', onClick: async (el) => { const d = formData($('#pf', el)); await api.post(`/orders/${o.id}/items`, { kind: 'repuesto', product_id: p.id, qty: d.qty || 1, unit_price: d.unit_price || 0 }); toast('Repuesto agregado y descontado del stock'); refresh(); } }] });
    } });
  }
  function addFree() {
    modal({ title: 'Agregar ítem', body: `<form class="fg c2" id="ff"><label class="f spanall">Descripción<input name="description" required placeholder="Ej: Limpieza por humedad"></label><label class="f">Cantidad<input name="qty" data-num value="1"></label><label class="f">Precio unitario<input name="unit_price" data-num inputmode="decimal" ${can('orders.prices') ? '' : 'disabled placeholder="A cotizar"'}></label>
      ${can('finance') || can('orders.prices') ? '<label class="f spanall">Costo (opcional)<input name="unit_cost" data-num inputmode="decimal"><small>Para calcular tu ganancia en reportes</small></label>' : ''}</form>`,
    actions: [{ label: 'Cancelar' }, { label: 'Agregar', cls: 'primary', onClick: async (el) => { const d = formData($('#ff', el)); await api.post(`/orders/${o.id}/items`, { kind: 'otro', ...d }); refresh(); } }] });
  }
  function payModal() {
    modal({ title: 'Registrar pago o seña', body: `<form class="fg c2" id="pyf"><label class="f">Monto<input name="amount" data-num value="${Math.max(o.balance, 0) || ''}" inputmode="decimal"></label><label class="f">Medio<select name="method">${opts(state.settings.payment_methods || [])}</select></label><label class="f spanall">Nota<input name="note" placeholder="Opcional"></label></form>`,
      actions: [{ label: 'Cancelar' }, { label: 'Registrar', cls: 'primary', onClick: async (el) => { await api.post(`/orders/${o.id}/payments`, formData($('#pyf', el))); toast('Pago registrado en caja'); refresh(); } }] });
  }
  function editDevice() {
    let getPat = () => o.unlock_code; let ut = o.unlock_type || '';
    modal({ title: 'Editar datos del equipo', size: 'wide', body: `<form class="fg c2" id="edf">
      <label class="f spanall">Tipo de equipo<select name="device_type" id="edty">${opts(DEVICE_TYPES, o.device_type || 'celular')}</select></label>
      <label class="f">Marca<input name="brand" value="${esc(o.brand || '')}"></label><label class="f">Modelo<input name="model" value="${esc(o.model || '')}"></label>
      <label class="f">IMEI<input name="imei" value="${esc(o.imei || '')}"></label><label class="f">Color<input name="color" value="${esc(o.color || '')}"></label>
      <label class="f spanall">Accesorios<input name="accessories" value="${esc(o.accessories || '')}"></label>
      <label class="f">Tipo de bloqueo<select name="unlock_type" id="edut">${opts(UNLOCK, ut)}</select></label><div id="eduv"></div></form>`,
    onMount: (el) => {
      const drawU = () => { const box = $('#eduv', el); if (ut === 'patron') getPat = patternWidget(box, o.unlock_type === 'patron' ? o.unlock_code : ''); else { box.innerHTML = ut ? `<label class="f">Código<input id="educ" value="${esc(o.unlock_type === ut ? o.unlock_code || '' : '')}"></label>` : ''; getPat = () => $('#educ', el)?.value || ''; } };
      $('#edut', el).onchange = (e) => { ut = e.target.value; drawU(); }; drawU();
      attachDevicePicker({ brand: $('[name=brand]', el), model: $('[name=model]', el), imei: $('[name=imei]', el), type: () => $('#edty', el).value });
    },
    actions: [{ label: 'Cancelar' }, { label: 'Guardar', cls: 'primary', onClick: async (el) => { const d = formData($('#edf', el)); d.unlock_code = getPat(); await api.put(`/orders/${o.id}`, d); toast('Datos actualizados'); refresh(); } }] });
  }
  draw();
}
