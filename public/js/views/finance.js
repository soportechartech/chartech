import { state, can, api, $, $$, esc, icon, money, num, fdate, fdatetime, ago, todayISO, addDays, device, qs, toast, fail, modal, confirmBox, formData, opts, statusBadge, badge, empty, loading, pageHead, waUrl } from '../lib.js';
import { sendWhatsApp } from './orders.js';
import { aiOn, openAssistant } from '../ai.js';

const orderLi = (o, extra = '') => `<div class="li click" data-o="${o.id}"><div class="dev-ic">${icon('phone')}</div><div class="grow"><div class="t1">${esc(device(o))} <span class="muted small">· ${esc(o.code)}</span></div><div class="t2">${esc(o.customer_name)}${o.problem ? ' · ' + esc(o.problem) : ''}</div></div>${extra}</div>`;
const bindOrders = (root, list) => {
  $$('[data-o]', root).forEach((li) => li.onclick = (e) => { if (e.target.closest('[data-wa]')) return; location.hash = `#/ordenes/${li.dataset.o}`; });
  $$('[data-wa]', root).forEach((b) => b.onclick = () => sendWhatsApp(list.find((o) => String(o.id) === b.dataset.wa)));
};

export async function dashboard(el) {
  const d = await api.get('/dashboard');
  const inShop = d.open.reduce((s, x) => s + x.n, 0);
  const hour = new Date().getHours();
  const hi = hour < 13 ? 'Buen día' : hour < 20 ? 'Buenas tardes' : 'Buenas noches';
  const maxN = Math.max(1, ...d.open.map((x) => x.n));
  const all = [...d.ready, ...d.overdue, ...d.recent, ...d.budgets];
  el.innerHTML = `<div class="hero mb"><div style="position:relative;z-index:1"><h1>${hi}, ${esc(state.user.name.split(' ')[0])} 👋</h1><p>${new Date().toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })} · ${inShop} equipo(s) en el taller${d.ready.length ? ` · ${d.ready.length} para entregar` : ''}</p></div>
    <div class="row wrap" style="position:relative;z-index:1">${can('orders') ? `<a class="btn primary" href="#/ordenes/nueva">${icon('plus')} Nueva orden</a>` : ''}${can('prices.view') ? `<a class="btn" href="#/cotizador">${icon('calc')} Cotizar</a>` : ''}${can('sales') ? `<a class="btn" href="#/ventas">${icon('cart')} Vender</a>` : ''}${aiOn() ? `<button class="btn ai" id="h-ai">${icon('sparkle')} Resumen con IA</button>` : ''}</div></div>
  <div class="grid g4 mb">
    <a class="card stat" href="#/ordenes" style="color:inherit"><div class="ic">${icon('wrench')}</div><div><div class="l">En el taller</div><div class="v">${inShop}</div><div class="s">${state.user.role === 'tecnico' ? `${d.mine} asignadas a vos` : 'órdenes abiertas'}</div></div></a>
    <a class="card stat" href="#/ordenes?tab=ready" style="color:inherit"><div class="ic ok">${icon('check')}</div><div><div class="l">Listos para retirar</div><div class="v">${d.ready.length}</div><div class="s">avisá con un click</div></div></a>
    <div class="card stat"><div class="ic ${d.overdue.length ? 'danger' : ''}">${icon('clock')}</div><div><div class="l">Atrasados</div><div class="v ${d.overdue.length ? 'danger-t' : ''}">${d.overdue.length}</div><div class="s">pasaron la fecha prometida</div></div></div>
    ${d.cashToday ? `<a class="card stat" href="#/caja" style="color:inherit"><div class="ic ok">${icon('wallet')}</div><div><div class="l">Caja de hoy</div><div class="v">${money(d.cashToday.ingresos - d.cashToday.egresos)}</div><div class="s">${money(d.cashToday.ingresos)} ingresos · ${money(d.cashToday.egresos)} egresos</div></div></a>`
      : `<a class="card stat" href="#/garantias" style="color:inherit"><div class="ic">${icon('shield')}</div><div><div class="l">Garantías por vencer</div><div class="v">${d.expiring}</div><div class="s">próximos 7 días</div></div></a>`}
  </div>
  ${d.month ? `<div class="grid g4 mb">
    <div class="card stat"><div class="ic ok">${icon('up')}</div><div><div class="l">Ingresos del mes</div><div class="v">${money(d.month.ingresos)}</div></div></div>
    <div class="card stat"><div class="ic danger">${icon('down')}</div><div><div class="l">Egresos del mes</div><div class="v">${money(d.month.egresos)}</div></div></div>
    <div class="card stat"><div class="ic">${icon('chart')}</div><div><div class="l">Resultado del mes</div><div class="v ${d.month.ingresos - d.month.egresos >= 0 ? 'ok-t' : 'danger-t'}">${money(d.month.ingresos - d.month.egresos)}</div><div class="s"><a href="#/reportes">ver reportes</a></div></div></div>
    <a class="card stat" href="#/cuentas" style="color:inherit"><div class="ic warn">${icon('book')}</div><div><div class="l">Te deben (cta. cte.)</div><div class="v">${money(d.receivable)}</div></div></a></div>` : ''}
  <div class="split"><div class="stack">
    <div class="card"><div class="card-h"><h3>${icon('check')} Listos para retirar</h3><a class="btn sm ghost" href="#/ordenes?tab=ready">Ver todos</a></div><div class="list" id="l-ready">${d.ready.length ? d.ready.map((o) => orderLi(o, `${o.balance > 0 ? `<span class="badge warn">Saldo ${money(o.balance)}</span>` : '<span class="badge ok">Pagado</span>'}<span class="small muted hide-m">${ago(o.updated_at)}</span><button class="btn sm wa" data-wa="${o.id}">${icon('wa', 14)} Avisar</button>`)).join('') : empty('No hay equipos esperando retiro', 'check')}</div></div>
    ${d.overdue.length ? `<div class="card"><div class="card-h"><h3>${icon('clock')} Atrasados</h3></div><div class="list" id="l-over">${d.overdue.map((o) => orderLi(o, `${statusBadge(o)}<span class="badge danger">${fdate(o.due_date)}</span>`)).join('')}</div></div>` : ''}
    ${d.budgets.length ? `<div class="card"><div class="card-h"><h3>${icon('send')} Presupuestos respondidos</h3><span class="small muted">últimos 3 días</span></div><div class="list" id="l-bud">${d.budgets.map((o) => orderLi(o, o.budget_status === 'aprobado' ? '<span class="badge ok">Aprobado</span>' : '<span class="badge danger">Rechazado</span>')).join('')}</div></div>` : ''}
    <div class="card"><div class="card-h"><h3>${icon('list')} Últimas órdenes</h3><a class="btn sm ghost" href="#/ordenes">Ver todas</a></div><div class="list" id="l-rec">${d.recent.length ? d.recent.map((o) => orderLi(o, `${statusBadge(o)}<span class="small muted hide-m">${ago(o.created_at)}</span>`)).join('') : empty('Todavía no cargaste órdenes. <a href="#/ordenes/nueva">Crear la primera</a>', 'wrench')}</div></div>
  </div><div class="stack">
    <div class="card"><div class="card-h"><h3>${icon('board')} Estado del taller</h3><a class="btn sm ghost" href="#/tablero">Tablero</a></div><div class="card-b hbar">${d.open.map((x) => `<a class="r" href="#/ordenes?status_id=${x.id}&tab=all" style="color:inherit;grid-template-columns:130px 1fr 30px"><span class="row" style="gap:6px"><span style="width:8px;height:8px;border-radius:50%;background:${esc(x.color)}"></span>${esc(x.name)}</span><span class="track"><i style="width:${(x.n / maxN) * 100}%;background:${esc(x.color)}"></i></span><b class="num">${x.n}</b></a>`).join('')}</div></div>
    ${can('agenda') ? `<div class="card"><div class="card-h"><h3>${icon('calendar')} Turnos de hoy</h3><a class="btn sm ghost" href="#/agenda">Agenda</a></div><div class="list">${d.appointments.length ? d.appointments.map((a) => `<div class="li"><b style="min-width:44px">${esc(a.time || '--')}</b><div class="grow"><div class="t1">${esc(a.display_name)}</div><div class="t2">${esc([a.device, a.reason].filter(Boolean).join(' · '))}</div></div><span class="badge">${esc(a.status)}</span></div>`).join('') : empty('Sin turnos para hoy', 'calendar')}</div></div>` : ''}
    ${d.lowStock.length ? `<div class="card"><div class="card-h"><h3>${icon('alert')} Stock bajo</h3><a class="btn sm ghost" href="#/repuestos?low=1">Ver</a></div><div class="list">${d.lowStock.map((p) => `<div class="li"><div class="grow"><div class="t1" style="font-size:13px">${esc(p.name)}</div><div class="t2">${p.kind === 'accesorio' ? 'Accesorio' : 'Repuesto'} · mínimo ${p.min_stock}</div></div><span class="badge ${p.stock <= 0 ? 'danger' : 'warn'}">${p.stock}</span></div>`).join('')}</div></div>` : ''}
    ${d.expiring && d.cashToday ? `<a class="card notice" href="#/garantias?state=expiring" style="color:inherit">${icon('shield')}<div><b>${d.expiring} garantía(s)</b> vencen en los próximos 7 días.</div></a>` : ''}
  </div></div>`;
  bindOrders(el, all);
  if ($('#h-ai')) $('#h-ai').onclick = () => openAssistant({ prompt: 'Dame el resumen del día: qué tengo pendiente, qué está atrasado, qué hay para entregar o avisar, y qué debería priorizar hoy.' });
}

// ---------- Caja ----------
export async function cash(el, _, query) {
  const fin = can('finance');
  let from = query.from || todayISO(); let to = query.to || todayISO();
  el.innerHTML = pageHead('Caja', fin ? 'Ingresos y egresos por día y medio de pago' : 'Movimientos de hoy', `${fin ? `<input type="date" id="f1" value="${from}" style="width:auto"><input type="date" id="f2" value="${to}" style="width:auto">` : ''}
    <button class="btn" id="in">${icon('plus')} Ingreso</button><button class="btn" id="out">${icon('minus')} Egreso / gasto</button><button class="btn ghost icon" id="pr" title="Imprimir">${icon('printer')}</button>`) + '<div id="cb"></div>';
  const load = async () => {
    const c = await api.get('/cash' + qs({ from, to }));
    $('#cb').innerHTML = `<div class="grid g3 mb"><div class="card stat"><div class="ic ok">${icon('up')}</div><div><div class="l">Ingresos</div><div class="v">${money(c.ingresos)}</div></div></div>
      <div class="card stat"><div class="ic danger">${icon('down')}</div><div><div class="l">Egresos</div><div class="v">${money(c.egresos)}</div></div></div>
      <div class="card stat"><div class="ic">${icon('wallet')}</div><div><div class="l">Neto</div><div class="v ${c.neto >= 0 ? 'ok-t' : 'danger-t'}">${money(c.neto)}</div></div></div></div>
    <div class="split"><div class="card">${c.rows.length ? `<div class="tbl-wrap"><table class="t"><thead><tr><th>Fecha</th><th>Detalle</th><th>Categoría</th><th>Medio</th><th class="r">Monto</th><th></th></tr></thead><tbody>
      ${c.rows.map((m) => `<tr><td class="small">${from === to ? m.created_at.slice(11, 16) : fdatetime(m.created_at)}</td><td>${esc(m.description || '')}${m.order_code ? ` <a href="#/ordenes/${m.order_id}" class="small">${esc(m.order_code)}</a>` : ''}<div class="small muted">${esc(m.user_name || '')}</div></td><td>${esc(m.category || '')}${m.expense_kind ? ` <span class="small muted">(${esc(m.expense_kind)})</span>` : ''}</td><td>${esc(m.method || '')}</td>
      <td class="r num bold ${m.type === 'ingreso' ? 'ok-t' : 'danger-t'}">${m.type === 'ingreso' ? '+' : '−'} ${money(m.amount)}</td><td>${fin && !m.sale_id && !m.purchase_id && !m.device_id && m.category !== 'Cobro cuenta corriente' ? `<button class="btn sm ghost icon" data-d="${m.id}">${icon('trash', 14)}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : empty('Sin movimientos en el período', 'wallet')}</div>
      <div class="card"><div class="card-h"><h3>Por medio de pago</h3></div><div class="list">${Object.entries(c.byMethod).map(([k, v]) => `<div class="li"><div class="grow"><div class="t1">${esc(k)}</div><div class="t2">+${money(v.ingresos)} · −${money(v.egresos)}</div></div><b class="num">${money(v.ingresos - v.egresos)}</b></div>`).join('') || empty('—')}</div></div></div>`;
    $$('[data-d]').forEach((b) => b.onclick = async () => { if (await confirmBox('¿Borrar este movimiento de caja?', { ok: 'Borrar', danger: true })) { await api.del(`/cash/${b.dataset.d}`).catch(fail); load(); } });
  };
  const form = (type) => modal({ title: type === 'ingreso' ? 'Nuevo ingreso' : 'Nuevo egreso / gasto', body: `<form class="fg c2" id="mf">
    <label class="f">Monto<input name="amount" data-num inputmode="decimal"></label><label class="f">Medio<select name="method">${opts(state.settings.payment_methods || [])}</select></label>
    <label class="f">Categoría<select name="category">${opts(state.settings[type === 'ingreso' ? 'income_categories' : 'expense_categories'] || [])}</select></label>
    ${type === 'egreso' ? `<label class="f">Tipo de gasto<select name="expense_kind">${opts([['variable', 'Variable'], ['fijo', 'Fijo (alquiler, sueldos…)']])}</select></label>` : '<div></div>'}
    <label class="f spanall">Detalle<input name="description" placeholder="${type === 'ingreso' ? 'Ej: aporte de capital' : 'Ej: pago de luz'}"></label></form>`,
  actions: [{ label: 'Cancelar' }, { label: 'Guardar', cls: 'primary', onClick: async (m) => { await api.post('/cash', { ...formData($('#mf', m)), type }); toast('Movimiento registrado'); load(); } }] });
  $('#in').onclick = () => form('ingreso'); $('#out').onclick = () => form('egreso'); $('#pr').onclick = () => window.print();
  if (fin) { $('#f1').onchange = (e) => { from = e.target.value; load(); }; $('#f2').onchange = (e) => { to = e.target.value; load(); }; }
  await load();
}

// ---------- Garantías ----------
export async function warranties(el, _, query) {
  let st = query.state || 'active';
  el.innerHTML = pageHead('Garantías', 'Reparaciones entregadas con garantía vigente o vencida') + `<div class="card"><div class="card-h"><div class="seg" id="ws">${[['active', 'Vigentes'], ['expiring', 'Vencen en 7 días'], ['expired', 'Vencidas'], ['all', 'Todas']].map(([k, l]) => `<button data-s="${k}" class="${k === st ? 'on' : ''}">${l}</button>`).join('')}</div><input id="wq" placeholder="Buscar cliente, IMEI, código…" style="max-width:280px"></div><div id="wl">${loading()}</div></div>`;
  let rows = [];
  const draw = () => {
    const t = $('#wq').value.trim().toLowerCase(); const today = todayISO();
    const list = rows.filter((o) => !t || `${o.code} ${o.customer_name} ${o.imei || ''} ${o.brand} ${o.model}`.toLowerCase().includes(t));
    $('#wl').innerHTML = list.length ? `<div class="tbl-wrap"><table class="t"><thead><tr><th>Orden</th><th>Cliente</th><th>Equipo</th><th>Trabajo</th><th>Entregado</th><th>Vence</th><th></th></tr></thead><tbody>
      ${list.map((o) => { const days = Math.round((new Date(o.warranty_until + 'T12:00:00') - new Date(today + 'T12:00:00')) / 864e5);
        return `<tr><td><a href="#/ordenes/${o.id}"><b>${esc(o.code)}</b></a>${o.claims ? `<div><span class="badge warn">${o.claims} reclamo(s)</span></div>` : ''}</td><td>${esc(o.customer_name)}<div class="small muted">${esc(o.customer_phone || '')}</div></td><td>${esc(device(o))}<div class="small muted">${esc(o.imei || '')}</div></td>
        <td class="small ellipsis">${esc(o.items_desc || '')}</td><td>${fdate(o.delivered_at)}</td><td><b class="${days < 0 ? 'muted' : days <= 7 ? 'warn-t' : 'ok-t'}">${fdate(o.warranty_until)}</b><div class="small muted">${days < 0 ? `venció hace ${-days} días` : days === 0 ? 'vence hoy' : `quedan ${days} días`}</div></td>
        <td class="r" style="white-space:nowrap">${o.customer_phone ? `<a class="btn sm ghost icon" target="_blank" href="${esc(waUrl(o.customer_phone, `Hola ${o.customer_name.split(' ')[0]}! `))}">${icon('wa', 15)}</a>` : ''}${can('orders') ? `<a class="btn sm" href="#/ordenes/nueva?warranty_of=${o.id}">${icon('shield', 14)} Reclamo</a>` : ''}</td></tr>`; }).join('')}</tbody></table></div>` : empty('No hay garantías en esta vista', 'shield');
  };
  const load = async () => { $('#wl').innerHTML = loading(); rows = await api.get('/warranties' + qs({ state: st })); draw(); };
  $$('#ws button').forEach((b) => b.onclick = () => { st = b.dataset.s; $$('#ws button').forEach((x) => x.classList.toggle('on', x === b)); load(); });
  $('#wq').oninput = draw;
  await load();
}

// ---------- Reportes ----------
const hbar = (rows, fmt = money, valKey = 'v') => { const max = Math.max(1, ...rows.map((r) => r[valKey])); return rows.length ? `<div class="hbar">${rows.map((r) => `<div class="r"><span class="ellipsis" title="${esc(r.k)}" style="max-width:150px">${esc(r.k)}</span><span class="track"><i style="width:${(r[valKey] / max) * 100}%"></i></span><b class="num small">${fmt(r[valKey])}${r.n !== undefined && valKey === 'v' ? ` <span class="muted">(${r.n})</span>` : ''}</b></div>`).join('')}</div>` : '<div class="muted small">Sin datos</div>'; };
export async function reports(el, _, query) {
  const t = todayISO();
  const presets = { mes: [t.slice(0, 8) + '01', t], ant: (() => { const d = new Date(t.slice(0, 8) + '01T12:00:00'); d.setDate(0); const e = d.toISOString().slice(0, 10); return [e.slice(0, 8) + '01', e]; })(), d30: [addDays(t, -29), t], anio: [t.slice(0, 4) + '-01-01', t] };
  let [from, to] = [query.from || presets.mes[0], query.to || presets.mes[1]];
  el.innerHTML = pageHead('Reportes', 'Cómo viene el negocio', `<div class="seg" id="pre">${[['mes', 'Este mes'], ['ant', 'Mes anterior'], ['d30', 'Últimos 30 días'], ['anio', 'Este año']].map(([k, l]) => `<button data-p="${k}">${l}</button>`).join('')}</div>
    <input type="date" id="f1" value="${from}" style="width:auto"><input type="date" id="f2" value="${to}" style="width:auto"><button class="btn" id="csv">${icon('download')} Exportar caja</button>${aiOn() ? `<button class="btn ai" id="r-ai">${icon('sparkle')} Analizar con IA</button>` : ''}`) + '<div id="rb"></div>';
  if ($('#r-ai')) $('#r-ai').onclick = () => openAssistant({ prompt: `Analizá las finanzas del ${fdate(from)} al ${fdate(to)}: cómo viene el negocio, comparación con el período anterior, qué servicios y productos dejan más ganancia, qué gastos revisar y 3 recomendaciones concretas para mejorar.` });
  const load = async () => {
    $('#rb').innerHTML = loading();
    const r = await api.get('/reports' + qs({ from, to }));
    const days = []; for (let d = from; d <= to && days.length < 400; d = addDays(d, 1)) days.push(d);
    const byDay = Object.fromEntries(r.daily.map((x) => [x.d, x]));
    const maxD = Math.max(1, ...r.daily.map((x) => Math.max(x.ingresos, x.egresos)));
    $('#rb').innerHTML = `<div class="grid g4 mb">
      <div class="card stat"><div class="ic ok">${icon('up')}</div><div><div class="l">Ingresos</div><div class="v">${money(r.cash.ingresos)}</div></div></div>
      <div class="card stat"><div class="ic danger">${icon('down')}</div><div><div class="l">Egresos</div><div class="v">${money(r.cash.egresos)}</div><div class="s">incluye compras de stock</div></div></div>
      <div class="card stat"><div class="ic">${icon('chart')}</div><div><div class="l">Ganancia bruta</div><div class="v">${money(r.grossProfit)}</div><div class="s">ventas − costo de repuestos</div></div></div>
      <div class="card stat"><div class="ic ${r.netProfit >= 0 ? 'ok' : 'danger'}">${icon('dollar')}</div><div><div class="l">Ganancia neta estimada</div><div class="v ${r.netProfit >= 0 ? 'ok-t' : 'danger-t'}">${money(r.netProfit)}</div><div class="s">bruta − gastos operativos (${money(r.expensesOp)})</div></div></div>
      <div class="card stat"><div class="ic">${icon('wrench')}</div><div><div class="l">Órdenes ingresadas</div><div class="v">${r.created}</div></div></div>
      <div class="card stat"><div class="ic ok">${icon('check')}</div><div><div class="l">Reparaciones entregadas</div><div class="v">${r.repairs.n}</div><div class="s">${money(r.repairs.total)} facturado</div></div></div>
      <div class="card stat"><div class="ic">${icon('tag')}</div><div><div class="l">Ticket promedio</div><div class="v">${money(r.avgTicket)}</div></div></div>
      <div class="card stat"><div class="ic">${icon('cart')}</div><div><div class="l">Ventas de mostrador</div><div class="v">${money(r.sales.total)}</div><div class="s">${r.sales.n} ventas</div></div></div></div>
    <div class="card mb"><div class="card-h"><h3>Ingresos y egresos por día</h3><span class="small muted"><span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:var(--primary-2)"></span> ingresos &nbsp;<span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:var(--surface-3)"></span> egresos</span></div><div class="card-b">
      <div class="bars">${days.map((d) => { const x = byDay[d] || { ingresos: 0, egresos: 0 }; return `<div class="b" title="${fdate(d)} · +${money(x.ingresos)} / −${money(x.egresos)}"><div style="display:flex;gap:1px;align-items:flex-end;width:100%;height:100%"><i style="height:${(x.ingresos / maxD) * 100}%"></i><i class="e" style="height:${(x.egresos / maxD) * 100}%"></i></div></div>`; }).join('')}</div>
      <div class="row between small muted mt-s"><span>${fdate(from)}</span><span>${fdate(to)}</span></div></div></div>
    <div class="grid g2">
      <div class="card"><div class="card-h"><h3>Arreglos más hechos</h3></div><div class="card-b">${hbar(r.topServices)}</div></div>
      <div class="card"><div class="card-h"><h3>Marcas que más entran</h3></div><div class="card-b">${hbar(r.topBrands, (v) => v, 'n')}</div></div>
      <div class="card"><div class="card-h"><h3>Ingresos por medio de pago</h3></div><div class="card-b">${hbar(r.byMethod)}</div></div>
      <div class="card"><div class="card-h"><h3>Ingresos por categoría</h3></div><div class="card-b">${hbar(r.incomeByCat)}</div></div>
      <div class="card"><div class="card-h"><h3>Gastos por categoría</h3></div><div class="card-b">${hbar(r.expByCat)}</div></div>
      <div class="card"><div class="card-h"><h3>Accesorios más vendidos</h3></div><div class="card-b">${hbar(r.topProducts)}</div></div>
      <div class="card"><div class="card-h"><h3>Entregas por técnico</h3></div><div class="card-b">${hbar(r.byTech)}</div></div>
    </div>`;
  };
  $$('#pre button').forEach((b) => b.onclick = () => { [from, to] = presets[b.dataset.p]; $('#f1').value = from; $('#f2').value = to; load(); });
  $('#f1').onchange = (e) => { from = e.target.value; load(); }; $('#f2').onchange = (e) => { to = e.target.value; load(); };
  $('#csv').onclick = async () => {
    const c = await api.get('/cash' + qs({ from, to }));
    const safe = (v) => {
      const s = String(v ?? '');
      return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
    };
    const cell = (v, raw = false) => `"${(raw ? String(v ?? '') : safe(v)).replace(/"/g, '""')}"`;
    const csv = ['Fecha;Tipo;Categoría;Medio;Detalle;Orden;Monto;Usuario', ...c.rows.map((m) => [
      cell(m.created_at), cell(m.type), cell(m.category), cell(m.method), cell(m.description), cell(m.order_code),
      cell(String(m.type === 'ingreso' ? m.amount : -m.amount).replace('.', ','), true), cell(m.user_name),
    ].join(';'))].join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' })); a.download = `caja_${from}_${to}.csv`; a.click();
  };
  await load();
}
