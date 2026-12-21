import { state, can, api, $, $$, esc, icon, money, num, fdate, fdatetime, todayISO, addDays, qs, toast, fail, modal, confirmBox, formData, opts, badge, empty, loading, pageHead, debounce, waUrl, customerPicker, pager } from '../lib.js';
import { productSearch } from './widgets.js';
import { openCamera, findProduct, camButton, onPageScan } from '../scan.js';
import { aiOn, openAssistant } from '../ai.js';
import { compatPicker, quickChips } from '../device-picker.js';

const stockBadge = (p) => `<span class="badge ${p.stock <= 0 ? 'danger' : p.stock <= p.min_stock ? 'warn' : 'ok'}">${p.stock}</span>`;
const MOV = { inicial: 'Stock inicial', ajuste: 'Ajuste', compra: 'Compra', venta: 'Venta', uso_reparacion: 'Usado en reparación', devolucion: 'Devolución' };

export const parts = (el, p, q) => products(el, 'repuesto', q);
export const accessories = (el, p, q) => products(el, 'accesorio', q);

async function products(el, kind, query) {
  const edit = can('stock.edit');
  const cats = state.settings[kind === 'repuesto' ? 'part_categories' : 'accessory_categories'] || [];
  const suppliers = can('suppliers.view') ? await api.get('/suppliers').catch(() => []) : [];
  const title = kind === 'repuesto' ? 'Repuestos' : 'Accesorios';
  let offset = 0; const limit = 60;
  el.innerHTML = pageHead(title, kind === 'repuesto' ? 'Módulos, baterías, pines y todo lo que usás en las reparaciones' : 'Fundas, vidrios templados, cargadores y todo lo que vendés en el mostrador',
    `${aiOn() ? `<button class="btn ai" id="p-ai">${icon('sparkle')} ¿Qué compro?</button>` : ''}${kind === 'accesorio' && can('sales') ? `<a class="btn" href="#/ventas">${icon('cart')} Venta mostrador</a>` : ''}${edit ? `<button class="btn primary" id="np">${icon('plus')} Nuevo ${kind}</button>` : ''}`) + `
  <div class="grid g4 mb" id="kp"></div>
  <div class="card"><div class="card-h" style="flex-wrap:wrap"><div class="row wrap"><div class="search" style="max-width:320px">${icon('search')}<input id="q" placeholder="Nombre, código, modelo compatible… o escaneá" value="${esc(query.q || '')}"></div>${camButton('qcam')}
    <select id="cat" style="width:auto">${opts(cats, '', { empty: 'Todas las categorías' })}</select><label class="check small"><input type="checkbox" id="low" ${query.low ? 'checked' : ''}> Solo stock bajo</label></div></div><div id="tbl">${loading()}</div><div id="ppg"></div></div>`;
  const load = async () => {
    const res = await api.get('/products' + qs({
      kind, q: $('#q').value.trim(), category: $('#cat').value, low: $('#low').checked ? 1 : '',
      paged: 1, limit, offset,
    }));
    const rows = res.rows;
    const st = res.stats || { count: res.total, units: 0, value: 0, low: 0 };
    $('#kp').innerHTML = `<div class="card stat"><div class="ic">${icon('box')}</div><div><div class="l">Productos</div><div class="v">${st.count}</div></div></div>
      <div class="card stat"><div class="ic">${icon('list')}</div><div><div class="l">Unidades en stock</div><div class="v">${st.units}</div></div></div>
      ${can('finance') ? `<div class="card stat"><div class="ic ok">${icon('dollar')}</div><div><div class="l">Valor al costo</div><div class="v">${money(st.value)}</div></div></div>` : ''}
      <div class="card stat click" id="lowk" style="cursor:pointer"><div class="ic ${st.low ? 'danger' : 'ok'}">${icon('alert')}</div><div><div class="l">Stock bajo / sin stock</div><div class="v">${st.low}</div><div class="s">${st.low ? 'Tocá para ver' : 'Todo en orden'}</div></div></div>`;
    $('#lowk').onclick = () => { $('#low').checked = !$('#low').checked; offset = 0; load(); };
    $('#tbl').innerHTML = rows.length ? `<div class="tbl-wrap"><table class="t"><thead><tr><th>Producto</th><th>Categoría</th><th class="c">Stock</th><th class="c">Mín.</th>${can('finance') || edit ? '<th class="r">Costo</th>' : ''}<th class="r">Precio</th>${edit ? '<th class="r">Margen</th>' : ''}<th>Ubicación</th><th></th></tr></thead><tbody>
      ${rows.map((p) => `<tr><td><b>${esc(p.name)}</b><div class="small muted">${esc([p.code, p.barcode, p.sku, p.compatible && 'Compatible: ' + p.compatible, p.supplier_name].filter(Boolean).join(' · '))}</div></td><td>${esc(p.category || '—')}</td>
        <td class="c">${stockBadge(p)}</td><td class="c muted">${p.min_stock}</td>${can('finance') || edit ? `<td class="r num">${money(p.cost)}</td>` : ''}<td class="r num bold">${money(p.price)}</td>
        ${edit ? `<td class="r small ${p.price > p.cost ? 'ok-t' : 'danger-t'}">${p.cost ? Math.round(((p.price - p.cost) / p.cost) * 100) + '%' : '—'}</td>` : ''}<td class="muted">${esc(p.location || '')}</td>
        <td class="r" style="white-space:nowrap"><button class="btn sm ghost icon" data-mv="${p.id}" title="Movimientos">${icon('clock', 15)}</button>${edit ? `<button class="btn sm ghost icon" data-adj="${p.id}" title="Ajustar stock">${icon('refresh', 15)}</button><button class="btn sm ghost icon" data-ed="${p.id}" title="Editar">${icon('edit', 15)}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`
      : empty('No hay productos para mostrar', 'box');
    pager($('#ppg'), { total: res.total, offset, limit, label: 'productos', onChange: (o) => { offset = o; load(); } });
    $$('[data-ed]').forEach((b) => b.onclick = () => form(rows.find((p) => String(p.id) === b.dataset.ed)));
    $$('[data-adj]').forEach((b) => b.onclick = () => adjust(rows.find((p) => String(p.id) === b.dataset.adj)));
    $$('[data-mv]').forEach((b) => b.onclick = () => movements(b.dataset.mv));
  };
  const form = (p = { kind, min_stock: 1 }) => {
    modal({ title: p.id ? 'Editar producto' : `Nuevo ${kind}`, size: 'wide', body: `<form class="fg c3" id="pf">
      <label class="f span2">Nombre<input name="name" value="${esc(p.name || '')}" placeholder="${kind === 'repuesto' ? 'Ej: Módulo Samsung A32 OLED' : 'Ej: Vidrio templado 9D Samsung A15'}"></label>
      <label class="f">Código / SKU<input name="sku" value="${esc(p.sku || '')}"></label>
      <label class="f">Código de barras de fábrica<div class="row" style="gap:6px"><input name="barcode" data-scan value="${esc(p.barcode || '')}" placeholder="Escaneá o escribí (opcional)" style="flex:1">${camButton('bcam')}</div><small>${p.code ? `Código interno: <b>${esc(p.code)}</b> · <a href="/api/barcode.svg?text=${encodeURIComponent(p.barcode || p.code)}" target="_blank">ver código</a>` : 'El código interno CTP se asigna al guardar'}</small></label>
      <label class="f">Categoría<input name="category" list="dlc" value="${esc(p.category || '')}"><datalist id="dlc">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label>
      <label class="f">Marca<input name="brand" list="dlb" value="${esc(p.brand || '')}" placeholder="Samsung, Motorola…"><datalist id="dlb"></datalist></label>
      <div class="f spanall"><span>Compatible con <small class="muted">(elegí uno o varios modelos; se usa para encontrarlo al reparar)</small></span><input name="compatible" value="${esc(p.compatible || '')}"></div>
      <div class="spanall"><div class="small muted">Categoría</div><div id="q-cat"></div>${(state.settings.variants || []).length ? `<div class="small muted mt-s">Calidad (se agrega al nombre)</div><div id="q-var"></div>` : ''}</div>
      <label class="f">Costo<input name="cost" data-num value="${p.cost ?? ''}" inputmode="decimal"></label>
      <label class="f">Precio de venta<input name="price" data-num value="${p.price ?? ''}" inputmode="decimal"></label>
      <label class="f">o margen %<input id="mg" data-num placeholder="Ej: 60" inputmode="decimal"></label>
      ${p.id ? '' : '<label class="f">Stock inicial<input name="stock" data-num value="0"></label>'}
      <label class="f">Stock mínimo<input name="min_stock" data-num value="${p.min_stock ?? 1}"><small>Avisa cuando queda poco</small></label>
      <label class="f">Ubicación<input name="location" value="${esc(p.location || '')}" placeholder="Cajón 3"></label>
      ${suppliers.length ? `<label class="f">Proveedor<select name="supplier_id">${opts(suppliers.map((s) => [s.id, s.name]), p.supplier_id, { empty: '—' })}</select></label>` : ''}
      <input type="hidden" name="kind" value="${esc(p.kind || kind)}"></form>`,
    onMount: (m) => {
      // Lista de marcas, modelos compatibles y chips de categoría / calidad para cargar rápido
      const nameIn = $('[name=name]', m); const brandIn = $('[name=brand]', m); const catIn = $('[name=category]', m);
      api.get('/catalog/device-brands').then((bs) => { $('#dlb', m).innerHTML = bs.map((b) => `<option value="${esc(b.brand)}">`).join(''); }).catch(() => {});
      quickChips($('#q-cat', m), cats, catIn, { mode: 'set' });
      const qualities = state.settings.variants || [];
      const suggestName = () => {
        if (nameIn.dataset.touched) return;
        const first = $('[name=compatible]', m).value.split(',')[0]?.trim() || '';
        const q = qualities.find((v) => (nameIn.dataset.q || '') === v) || '';
        nameIn.value = [catIn.value.replace(/s\s*\/.*$|s$/i, '').trim(), first, q].filter(Boolean).join(' ');
      };
      if (!p.id) { nameIn.addEventListener('input', () => { nameIn.dataset.touched = nameIn.value ? '1' : ''; }); catIn.addEventListener('change', suggestName); }
      compatPicker($('[name=compatible]', m), { onAdd: (txt, d) => { if (d && !brandIn.value.trim()) brandIn.value = d.brand; setTimeout(() => { if (!p.id) suggestName(); }, 0); } });
      if ($('#q-var', m)) {
        const drawQ = () => {
          const words = nameIn.value.split(/\s+/);
          $('#q-var', m).innerHTML = qualities.map((v) => `<button type="button" class="chip ${words.some((w) => w.toLowerCase() === v.toLowerCase()) ? 'on' : ''}" data-q="${esc(v)}">${esc(v)}</button>`).join('');
          $$('[data-q]', m).forEach((b) => b.onclick = () => {
            const v = b.dataset.q; let w = nameIn.value.split(/\s+/).filter(Boolean);
            const on = w.some((x) => x.toLowerCase() === v.toLowerCase());
            w = w.filter((x) => !qualities.some((qq) => qq.toLowerCase() === x.toLowerCase()));
            if (!on) w.push(v);
            nameIn.value = w.join(' '); nameIn.dataset.q = on ? '' : v; drawQ();
          });
        };
        $('#q-var', m).classList.add('row', 'wrap', 'quick-chips');
        nameIn.addEventListener('input', drawQ); drawQ();
      }
      $('#bcam', m).onclick = () => openCamera((c) => { $('[name=barcode]', m).value = c; }, { title: 'Escanear código de fábrica' }); $('#mg', m).oninput = () => { const c = num($('[name=cost]', m).value); if (c) $('[name=price]', m).value = Math.round(c * (1 + num($('#mg', m).value) / 100)); }; },
    actions: [...(p.id ? [{ label: icon('trash'), cls: 'ghost danger', onClick: async () => { if (!await confirmBox('¿Dar de baja este producto?', { ok: 'Dar de baja', danger: true })) return false; await api.del(`/products/${p.id}`); load(); } }] : []), { label: 'Cancelar' },
      { label: 'Guardar', cls: 'primary', onClick: async (m) => { const d = formData($('#pf', m)); if (p.id) await api.put(`/products/${p.id}`, d); else await api.post('/products', d); toast('Producto guardado'); load(); } }] });
  };
  const adjust = (p) => modal({ title: `Ajustar stock · ${esc(p.name)}`, body: `<p class="muted" style="margin-top:0">Stock actual: <b>${p.stock}</b></p><form class="fg c2" id="af">
    <label class="f">Tipo<select name="mode">${opts([['add', 'Sumar / restar'], ['set', 'Fijar stock exacto (conteo)']], 'add')}</select></label><label class="f">Cantidad<input name="qty" data-num placeholder="Ej: 5 o -2"></label>
    <label class="f spanall">Motivo<input name="note" placeholder="Ej: conteo, roto, devolución"></label></form>`,
  actions: [{ label: 'Cancelar' }, { label: 'Aplicar', cls: 'primary', onClick: async (m) => { await api.post(`/products/${p.id}/adjust`, formData($('#af', m))); toast('Stock actualizado'); load(); } }] });
  const movements = async (id) => {
    const p = await api.get(`/products/${id}`);
    modal({ title: `Movimientos · ${esc(p.name)}`, size: 'wide', body: p.movements.length ? `<div class="tbl-wrap"><table class="t"><thead><tr><th>Fecha</th><th>Tipo</th><th>Referencia</th><th class="r">Cantidad</th><th>Usuario</th></tr></thead><tbody>${p.movements.map((m) => `<tr><td>${fdatetime(m.created_at)}</td><td>${esc(MOV[m.type] || m.type)}</td><td>${esc([m.ref, m.note].filter(Boolean).join(' · '))}</td><td class="r num bold ${m.qty > 0 ? 'ok-t' : 'danger-t'}">${m.qty > 0 ? '+' : ''}${m.qty}</td><td class="muted">${esc(m.user_name || '')}</td></tr>`).join('')}</tbody></table></div>` : empty('Sin movimientos') });
  };
  const resetLoad = () => { offset = 0; load(); };
  $('#q').oninput = debounce(resetLoad, 220); $('#cat').onchange = resetLoad; $('#low').onchange = resetLoad;
  $('#q').addEventListener('scan', (e) => { $('#q').value = e.detail.code; resetLoad(); });
  $('#qcam').onclick = () => openCamera((c) => { $('#q').value = c; resetLoad(); });
  if ($('#np')) $('#np').onclick = () => form();
  if ($('#p-ai')) $('#p-ai').onclick = () => openAssistant({ prompt: kind === 'repuesto' ? '¿Qué repuestos tengo que comprar? Agrupalo por proveedor, con cantidades y costo estimado.' : '¿Qué accesorios tengo que reponer? Agrupalo por proveedor, con cantidades y costo estimado.' });
  await load();
}

// ---------- Venta mostrador + Historial ----------
export async function sales(el, _, query = {}) {
  let view = query.tab === 'historial' ? 'historial' : 'pos';
  el.innerHTML = pageHead('Venta mostrador', 'Vendé accesorios y repuestos sueltos o consultá el historial de ventas',
    `<div class="seg" id="svt"><button data-v="pos" class="${view === 'pos' ? 'on' : ''}">Nueva venta</button><button data-v="historial" class="${view === 'historial' ? 'on' : ''}">Historial de ventas</button></div>`) + '<div id="svb"></div>';

  const openSaleDetail = async (id, afterVoid) => {
    const s = await api.get(`/sales/${id}`);
    modal({
      title: `Venta #${s.id}`,
      size: 'wide',
      body: `<div class="small muted mb">${fdatetime(s.created_at)} · ${esc(s.method || '')}${s.customer_name ? ` · Cliente: <b>${esc(s.customer_name)}</b>` : ''}${s.user_name ? ` · ${esc(s.user_name)}` : ''}</div>
        <div class="tbl-wrap"><table class="t"><thead><tr><th>Ítem</th><th class="c">Cant.</th><th class="r">Precio</th><th class="r">Subtotal</th></tr></thead><tbody>
          ${s.items.map((i) => `<tr><td>${esc(i.description)}</td><td class="c">${i.qty}</td><td class="r num">${money(i.unit_price)}</td><td class="r num bold">${money(i.qty * i.unit_price)}</td></tr>`).join('')}
        </tbody></table></div>
        <div class="totals mt-s">
          ${s.discount > 0 ? `<div class="r"><span class="muted">Subtotal</span><span class="num">${money(s.subtotal)}</span></div><div class="r"><span class="muted">Descuento</span><span class="num">− ${money(s.discount)}</span></div>` : ''}
          <div class="r big"><span>Total</span><span class="num">${money(s.total)}</span></div>
        </div>${s.note ? `<p class="small muted mt-s">${esc(s.note)}</p>` : ''}`,
      actions: [
        ...(can('finance') ? [{ label: `${icon('trash', 14)} Anular venta`, cls: 'danger', onClick: async () => { if (!await confirmBox('¿Anular esta venta? Se devuelve el stock/equipo y se quita de la caja.', { ok: 'Anular', danger: true })) return false; await api.del(`/sales/${s.id}`); toast('Venta anulada'); afterVoid?.(); } }] : []),
        ...(s.device_id ? [{ label: 'Comprobante equipo', onClick: () => { window.open(`/imprimir/equipo/${s.device_id}`, '_blank'); return false; } }] : []),
        { label: `${icon('printer', 14)} Ticket térmico`, cls: 'primary', onClick: () => { window.open(`/imprimir/venta/${s.id}`, '_blank'); return false; } },
        { label: 'Cerrar' },
      ],
    });
  };

  const renderPos = async () => {
    let all = []; let kind = 'accesorio'; let cat = ''; const cart = []; let customer = null;
    $('#svb').innerHTML = `<div class="pos"><div class="card"><div class="card-h" style="flex-wrap:wrap"><div class="row wrap"><div class="seg" id="kd"><button data-k="accesorio" class="on">Accesorios</button><button data-k="repuesto">Repuestos</button></div>
      <div class="search" style="max-width:280px">${icon('search')}<input id="q" data-scan placeholder="Buscar o escanear producto…"></div>${camButton('qcam')}</div></div><div class="card-b"><div class="row wrap mb" id="cats"></div><div class="prod-grid" id="pg">${loading()}</div></div></div>
    <div class="stack" style="position:sticky;top:80px"><div class="card"><div class="card-h"><h3>${icon('cart')} Venta</h3><button class="btn sm ghost" id="free">${icon('plus', 14)} Ítem libre</button></div><div id="ct"></div>
      <div class="card-b fg" style="border-top:1px solid var(--border)">
        <div id="cus"></div>
        <div class="fg c2"><label class="f">Descuento $<input id="disc" data-num inputmode="decimal" placeholder="0"></label><label class="f">Medio de pago<select id="meth">${opts(state.settings.payment_methods || [])}</select></label></div>
        ${can('accounts') ? '<label class="check"><input type="checkbox" id="acc"> Fiado (a cuenta corriente del cliente)</label>' : ''}
        <div class="row between"><span class="muted">Total</span><b id="tot" style="font-size:24px">$ 0</b></div>
        <button class="btn primary block" id="go" style="height:46px">${icon('check')} Cobrar</button></div></div>
      <div class="card"><div class="card-h"><h3>Ventas de hoy</h3></div><div id="today"></div></div></div></div>`;
    const loadProducts = async () => { all = await api.get('/products' + qs({ kind })); const cs = [...new Set(all.map((p) => p.category).filter(Boolean))]; $('#cats').innerHTML = ['', ...cs].map((c) => `<button class="chip ${c === cat ? 'on' : ''}" data-c="${esc(c)}">${esc(c || 'Todo')}</button>`).join(''); $$('[data-c]').forEach((b) => b.onclick = () => { cat = b.dataset.c; $$('[data-c]').forEach((x) => x.classList.toggle('on', x === b)); drawGrid(); }); drawGrid(); };
    const drawGrid = () => {
      const t = $('#q').value.trim().toLowerCase();
      const rows = all.filter((p) => (!cat || p.category === cat) && (!t || `${p.name} ${p.sku || ''} ${p.code || ''} ${p.barcode || ''} ${p.compatible || ''}`.toLowerCase().includes(t)));
      $('#pg').innerHTML = rows.map((p) => `<div class="prod ${p.stock <= 0 ? 'out' : ''}" data-id="${p.id}"><div class="n">${esc(p.name)}</div><div class="s">${esc(p.compatible || p.category || '')}</div><div class="row between"><div class="p">${money(p.price)}</div><span class="s">Stock ${p.stock}</span></div></div>`).join('') || empty('Sin productos', 'box');
      $$('.prod').forEach((d) => d.onclick = () => { const p = all.find((x) => String(x.id) === d.dataset.id); const ex = cart.find((i) => i.product_id === p.id); if (ex) ex.qty++; else cart.push({ product_id: p.id, description: p.name, qty: 1, unit_price: p.price, stock: p.stock }); drawCart(); });
    };
    const total = () => Math.max(0, cart.reduce((s, i) => s + i.qty * i.unit_price, 0) - num($('#disc').value));
    const drawCart = () => {
      $('#ct').innerHTML = cart.length ? `<div class="list">${cart.map((i, k) => `<div class="li" style="padding:9px 14px"><div class="grow"><div class="t1" style="font-size:13px">${esc(i.description)}</div>${i.product_id && i.qty > i.stock ? '<div class="small danger-t">Supera el stock</div>' : ''}</div>
        <div class="row" style="gap:4px"><button class="btn sm icon" data-m="${k}">${icon('minus', 13)}</button><b style="min-width:22px;text-align:center">${i.qty}</b><button class="btn sm icon" data-p="${k}">${icon('plus', 13)}</button></div>
        <input data-pr="${k}" value="${i.unit_price}" style="width:90px;height:30px;text-align:right" inputmode="decimal"></div>`).join('')}</div>` : empty('Tocá productos para agregarlos', 'cart');
      $$('[data-m]').forEach((b) => b.onclick = () => { const i = cart[b.dataset.m]; i.qty--; if (i.qty <= 0) cart.splice(b.dataset.m, 1); drawCart(); });
      $$('[data-p]').forEach((b) => b.onclick = () => { cart[b.dataset.p].qty++; drawCart(); });
      $$('[data-pr]').forEach((inp) => inp.onchange = () => { cart[inp.dataset.pr].unit_price = num(inp.value); drawCart(); });
      $('#tot').textContent = money(total());
    };
    const drawCus = () => {
      const box = $('#cus');
      if (!customer) { customerPicker(box, (c) => { customer = c; drawCus(); }); box.insertAdjacentHTML('afterbegin', '<div class="small muted" style="margin-bottom:6px">Cliente (opcional)</div>'); return; }
      box.innerHTML = `<div class="row"><span class="avatar" style="width:28px;height:28px;font-size:11px">${esc(customer.name[0])}</span><b class="grow">${esc(customer.name)}</b><button class="btn sm ghost icon" id="cx">${icon('x', 14)}</button></div>`;
      $('#cx').onclick = () => { customer = null; drawCus(); };
    };
    const loadToday = async () => {
      const t = todayISO();
      const list = await api.get('/sales' + qs({ from: t, to: t }));
      $('#today').innerHTML = list.length ? `<div class="list">${list.map((s) => `<div class="li"><div class="grow click" data-det="${s.id}"><div class="t1">#${s.id} · ${money(s.total)}</div><div class="t2">${esc(s.detail || '')} · ${esc(s.method)}${s.customer_name ? ' · ' + esc(s.customer_name) : ''}</div></div><a class="btn sm ghost icon" target="_blank" href="/imprimir/venta/${s.id}" title="Ticket térmico">${icon('printer', 14)}</a>${can('finance') ? `<button class="btn sm ghost icon" data-an="${s.id}" title="Anular">${icon('trash', 14)}</button>` : ''}</div>`).join('')}</div>` : empty('Todavía no hubo ventas hoy', 'cart');
      $$('[data-det]', $('#today')).forEach((d) => d.onclick = () => openSaleDetail(d.dataset.det, () => { loadToday(); loadProducts(); }).catch(fail));
      $$('[data-an]', $('#today')).forEach((b) => b.onclick = async () => { if (await confirmBox('¿Anular la venta? Se devuelve el stock y se quita de la caja.', { ok: 'Anular', danger: true })) { await api.del(`/sales/${b.dataset.an}`).catch(fail); loadToday(); loadProducts(); } });
    };
    $$('#kd button').forEach((b) => b.onclick = () => { kind = b.dataset.k; cat = ''; $$('#kd button').forEach((x) => x.classList.toggle('on', x === b)); loadProducts(); });
    $('#q').oninput = drawGrid;
    // Escaneo (lector USB o cámara): agrega el producto al carrito, sea accesorio o repuesto
    const addScanned = async (code) => {
      if (view !== 'pos') return;
      const f = await findProduct(code); if ($('#q')) { $('#q').value = ''; drawGrid(); }
      if (!f) return;
      const ex = cart.find((i) => i.product_id === f.id);
      if (ex) ex.qty++; else cart.push({ product_id: f.id, description: f.title, qty: 1, unit_price: f.price, stock: f.stock });
      drawCart(); toast(`${f.title} agregado`); try { navigator.vibrate?.(40); } catch {}
    };
    $('#q').addEventListener('scan', (e) => addScanned(e.detail.code));
    onPageScan(addScanned); // lector USB aunque el cursor no esté en el buscador
    $('#qcam').onclick = () => openCamera(addScanned, { title: 'Escanear producto' });
    $('#disc').oninput = () => { $('#tot').textContent = money(total()); };
    $('#free').onclick = () => modal({ title: 'Ítem libre', body: '<form class="fg c2" id="fi"><label class="f spanall">Descripción<input name="description"></label><label class="f">Cantidad<input name="qty" data-num value="1"></label><label class="f">Precio<input name="unit_price" data-num></label></form>',
      actions: [{ label: 'Cancelar' }, { label: 'Agregar', cls: 'primary', onClick: (m) => { const d = formData($('#fi', m)); if (!d.description) { toast('Falta la descripción', 'err'); return false; } cart.push({ ...d, qty: d.qty || 1 }); drawCart(); } }] });
    $('#go').onclick = async () => {
      if (!cart.length) return toast('Agregá productos', 'err');
      const acc = $('#acc')?.checked;
      if (acc && !customer) return toast('Para fiar elegí el cliente', 'err');
      const b = $('#go'); b.disabled = true;
      try {
        const s = await api.post('/sales', { items: cart.map(({ stock, ...i }) => i), discount: num($('#disc').value), method: $('#meth').value, customer_id: customer?.id, on_account: acc });
        toast(`Venta #${s.id} registrada · ${money(s.total)}`);
        cart.length = 0; customer = null; $('#disc').value = ''; if ($('#acc')) $('#acc').checked = false; drawCart(); drawCus(); loadToday(); loadProducts();
      } catch (e) { fail(e); } finally { b.disabled = false; }
    };
    drawCart(); drawCus(); loadToday(); await loadProducts();
  };

  const renderHistory = async () => {
    const t = todayISO();
    let from = addDays(t, -29); let to = t; let offset = 0; const limit = 50;
    $('#svb').innerHTML = `<div class="grid g2 mb" id="hkp"></div>
    <div class="card"><div class="card-h" style="flex-wrap:wrap;gap:8px">
      <div class="row wrap" style="gap:6px">
        <input type="date" id="hf1" value="${from}" style="width:auto">
        <input type="date" id="hf2" value="${to}" style="width:auto">
        <select id="hk" style="width:auto">${opts([['', 'Todas'], ['accesorios', 'Mostrador / accesorios'], ['equipos', 'Equipos']])}</select>
        <select id="hm" style="width:auto">${opts([...(state.settings.payment_methods || []), 'Cuenta corriente'], '', { empty: 'Todos los medios' })}</select>
      </div>
      <div class="search" style="max-width:260px">${icon('search')}<input id="hq" placeholder="Buscar #venta, cliente o ítem…"></div>
    </div><div id="htbl">${loading()}</div><div id="hpg"></div></div>`;
    const loadH = async () => {
      const res = await api.get('/sales' + qs({ from, to, kind: $('#hk').value, method: $('#hm').value, q: $('#hq').value.trim(), paged: 1, limit, offset }));
      const sum = res.summary || { count: res.total, total_amount: 0 };
      $('#hkp').innerHTML = `<div class="card stat"><div class="ic">${icon('cart')}</div><div><div class="l">Ventas en el período</div><div class="v">${sum.count}</div></div></div>
        <div class="card stat"><div class="ic ok">${icon('dollar')}</div><div><div class="l">Total vendido</div><div class="v">${money(sum.total_amount)}</div></div></div>`;
      $('#htbl').innerHTML = res.rows.length ? `<div class="tbl-wrap"><table class="t"><thead><tr><th>#</th><th>Fecha</th><th>Detalle</th><th>Cliente</th><th>Medio</th><th class="r">Total</th><th></th></tr></thead><tbody>
        ${res.rows.map((s) => `<tr class="click" data-id="${s.id}"><td><b>#${s.id}</b>${s.device_id ? '<div><span class="badge violet">Equipo</span></div>' : ''}</td>
          <td class="small">${fdatetime(s.created_at)}<div class="muted">${esc(s.user_name || '')}</div></td>
          <td class="small ellipsis" style="max-width:280px">${esc(s.detail || s.note || '—')}</td>
          <td>${esc(s.customer_name || '—')}</td><td>${esc(s.method || '')}</td>
          <td class="r num bold">${money(s.total)}</td>
          <td class="r" style="white-space:nowrap"><a class="btn sm ghost icon" target="_blank" href="/imprimir/venta/${s.id}" title="Ticket térmico">${icon('printer', 14)}</a>${can('finance') ? `<button class="btn sm ghost icon" data-an="${s.id}" title="Anular">${icon('trash', 14)}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : empty('No hay ventas con esos filtros', 'cart');
      pager($('#hpg'), { total: res.total, offset, limit, label: 'ventas', onChange: (o) => { offset = o; loadH(); } });
      $$('tr[data-id]', $('#htbl')).forEach((tr) => tr.onclick = (e) => { if (e.target.closest('a,button')) return; openSaleDetail(tr.dataset.id, loadH).catch(fail); });
      $$('[data-an]', $('#htbl')).forEach((b) => b.onclick = async () => { if (await confirmBox('¿Anular la venta? Se devuelve el stock/equipo y se quita de la caja.', { ok: 'Anular', danger: true })) { await api.del(`/sales/${b.dataset.an}`).catch(fail); toast('Venta anulada'); loadH(); } });
    };
    const resetH = () => { offset = 0; loadH(); };
    $('#hf1').onchange = (e) => { from = e.target.value; resetH(); };
    $('#hf2').onchange = (e) => { to = e.target.value; resetH(); };
    $('#hk').onchange = resetH; $('#hm').onchange = resetH;
    $('#hq').oninput = debounce(resetH, 250);
    await loadH();
  };

  $$('#svt button').forEach((b) => b.onclick = () => { view = b.dataset.v; $$('#svt button').forEach((x) => x.classList.toggle('on', x === b)); (view === 'historial' ? renderHistory : renderPos)(); });
  await (view === 'historial' ? renderHistory : renderPos)();
}

// ---------- Proveedores y compras ----------
const PST = { borrador: ['Borrador', '#71717A'], pedida: ['Pedida', '#D97706'], recibida: ['Recibida', '#059669'], cancelada: ['Cancelada', '#DC2626'] };
export async function purchases(el, _, query) {
  let tab = query.tab || 'compras';
  el.innerHTML = pageHead('Proveedores y compras', 'Órdenes de compra, pedidos por WhatsApp y recepción de mercadería', `<a class="btn primary" href="#/compras/nueva">${icon('plus')} Nueva compra</a>`) + `
    <div class="tabs"><a data-t="compras" class="${tab === 'compras' ? 'on' : ''}">Compras</a><a data-t="proveedores" class="${tab === 'proveedores' ? 'on' : ''}">Proveedores</a></div><div id="pc"></div>`;
  const views = {
    async compras() {
      const list = await api.get('/purchases');
      $('#pc').innerHTML = `<div class="card">${list.length ? `<div class="tbl-wrap"><table class="t"><thead><tr><th>#</th><th>Proveedor</th><th>Fecha</th><th class="c">Ítems</th><th class="r">Total</th><th>Estado</th><th>Pago</th></tr></thead><tbody>
        ${list.map((p) => `<tr class="click" data-id="${p.id}"><td><b>#${p.id}</b></td><td>${esc(p.supplier_name || '—')}</td><td>${fdate(p.created_at)}</td><td class="c">${p.items_count}</td><td class="r num bold">${money(p.total)}</td><td>${badge(...(PST[p.status] || PST.borrador))}</td><td>${p.status === 'recibida' ? (p.paid ? '<span class="badge ok">Pagada</span>' : '<span class="badge warn">A pagar</span>') : ''}</td></tr>`).join('')}</tbody></table></div>` : empty('Todavía no hay compras', 'truck')}</div>`;
      $$('tr[data-id]').forEach((tr) => tr.onclick = () => { location.hash = `#/compras/${tr.dataset.id}`; });
    },
    async proveedores() {
      const list = await api.get('/suppliers');
      $('#pc').innerHTML = `<div class="card"><div class="card-h"><h3>Proveedores</h3><button class="btn sm primary" id="ns">${icon('plus')} Nuevo proveedor</button></div>${list.length ? `<div class="tbl-wrap"><table class="t"><thead><tr><th>Proveedor</th><th>Contacto</th><th class="c">Productos</th><th class="c">Compras</th><th></th></tr></thead><tbody>
        ${list.map((s) => `<tr><td><b>${esc(s.name)}</b><div class="small muted">${esc(s.notes || '')}</div></td><td>${esc([s.contact, s.phone, s.email].filter(Boolean).join(' · ') || '—')}</td><td class="c">${s.products_count}</td><td class="c">${s.purchases_count}</td>
        <td class="r">${s.phone ? `<a class="btn sm ghost icon" target="_blank" href="${esc(waUrl(s.phone, 'Hola! '))}">${icon('wa', 15)}</a>` : ''}<button class="btn sm ghost icon" data-e="${s.id}">${icon('edit', 15)}</button></td></tr>`).join('')}</tbody></table></div>` : empty('Cargá tus proveedores para hacerles pedidos', 'truck')}</div>`;
      const form = (s = {}) => modal({ title: s.id ? 'Editar proveedor' : 'Nuevo proveedor', body: `<form class="fg c2" id="sf"><label class="f spanall">Nombre<input name="name" value="${esc(s.name || '')}"></label><label class="f">Contacto<input name="contact" value="${esc(s.contact || '')}"></label><label class="f">WhatsApp / teléfono<input name="phone" value="${esc(s.phone || '')}"></label><label class="f spanall">Email<input name="email" value="${esc(s.email || '')}"></label><label class="f spanall">Notas<textarea name="notes" style="min-height:60px">${esc(s.notes || '')}</textarea></label></form>`,
        actions: [...(s.id ? [{ label: icon('trash'), cls: 'ghost danger', onClick: async () => { if (!await confirmBox('¿Borrar el proveedor?', { ok: 'Borrar', danger: true })) return false; await api.del(`/suppliers/${s.id}`); views.proveedores(); } }] : []), { label: 'Cancelar' },
          { label: 'Guardar', cls: 'primary', onClick: async (m) => { const d = formData($('#sf', m)); if (s.id) await api.put(`/suppliers/${s.id}`, d); else await api.post('/suppliers', d); views.proveedores(); } }] });
      $('#ns').onclick = () => form();
      $$('[data-e]').forEach((b) => b.onclick = () => form(list.find((s) => String(s.id) === b.dataset.e)));
    },
  };
  $$('.tabs a').forEach((a) => a.onclick = () => { tab = a.dataset.t; $$('.tabs a').forEach((x) => x.classList.toggle('on', x === a)); views[tab](); });
  await views[tab]();
}

export async function purchase(el, [id]) {
  const isNew = id === 'nueva';
  const [suppliers, pu] = await Promise.all([api.get('/suppliers'), isNew ? { items: [], status: 'borrador' } : api.get(`/purchases/${id}`)]);
  const items = pu.items.map((i) => ({ product_id: i.product_id, description: i.description, qty: i.qty, unit_cost: i.unit_cost, stock: i.product_stock }));
  const locked = pu.status === 'recibida' || pu.status === 'cancelada';
  el.innerHTML = pageHead(isNew ? 'Nueva compra' : `Compra #${pu.id}`, isNew ? 'Armá el pedido, mandalo por WhatsApp y al recibirlo se suma al stock' : `${badge(...(PST[pu.status] || PST.borrador))} ${pu.received_at ? ' · recibida el ' + fdate(pu.received_at) : ''}`, '', '#/compras') + `
  <div class="split"><div class="card"><div class="card-h"><h3>${icon('box')} Productos</h3>${locked ? '' : `<div class="row"><button class="btn sm" id="sug">${icon('alert', 14)} Agregar faltantes</button><button class="btn sm" id="addp">${icon('plus', 14)} Producto</button><button class="btn sm ghost" id="addf">Ítem libre</button></div>`}</div><div id="its"></div></div>
  <div class="stack"><div class="card"><div class="card-b fg">
    <label class="f">Proveedor<select id="sup" ${locked ? 'disabled' : ''}>${opts(suppliers.map((s) => [s.id, s.name]), pu.supplier_id, { empty: 'Sin proveedor' })}</select></label>
    <label class="f">Nota<textarea id="note" style="min-height:60px" ${locked ? 'disabled' : ''}>${esc(pu.note || '')}</textarea></label>
    <div class="row between"><span class="muted">Total</span><b id="tot" style="font-size:22px"></b></div>
    ${locked ? '' : `<button class="btn primary block" id="save">${icon('check')} Guardar</button><button class="btn wa block" id="wa">${icon('wa')} Pedir por WhatsApp</button>${!isNew ? `<button class="btn block" id="rec">${icon('truck')} Marcar como recibida</button><button class="btn ghost danger block" id="del">${icon('trash')} Eliminar</button>` : ''}`}
  </div></div></div></div>`;
  const draw = () => {
    $('#its').innerHTML = items.length ? `<div class="tbl-wrap"><table class="t"><thead><tr><th>Producto</th><th class="c">Cantidad</th><th class="r">Costo unit.</th><th class="r">Subtotal</th><th></th></tr></thead><tbody>${items.map((i, k) => `<tr><td><b>${esc(i.description)}</b>${i.product_id ? `<div class="small muted">Stock actual: ${i.stock ?? '—'}</div>` : '<div class="small muted">No suma stock</div>'}</td>
      <td class="c"><input data-q="${k}" value="${i.qty}" style="width:70px;text-align:center" ${locked ? 'disabled' : ''}></td><td class="r"><input data-c="${k}" value="${i.unit_cost}" style="width:110px;text-align:right" ${locked ? 'disabled' : ''}></td><td class="r num">${money(i.qty * i.unit_cost)}</td><td>${locked ? '' : `<button class="btn sm ghost icon" data-x="${k}">${icon('x', 14)}</button>`}</td></tr>`).join('')}</tbody></table></div>` : empty('Agregá productos a la compra', 'box');
    $('#tot').textContent = money(items.reduce((s, i) => s + i.qty * i.unit_cost, 0));
    $$('[data-q]').forEach((x) => x.onchange = () => { items[x.dataset.q].qty = num(x.value); draw(); });
    $$('[data-c]').forEach((x) => x.onchange = () => { items[x.dataset.c].unit_cost = num(x.value); draw(); });
    $$('[data-x]').forEach((x) => x.onclick = () => { items.splice(x.dataset.x, 1); draw(); });
  };
  const save = async () => {
    const body = { supplier_id: $('#sup').value || null, note: $('#note').value, items };
    if (isNew) { const r = await api.post('/purchases', body); return r.id; }
    await api.put(`/purchases/${pu.id}`, body); return pu.id;
  };
  draw();
  if (locked) return;
  $('#addp').onclick = () => { const m = modal({ title: 'Agregar producto', size: 'wide', body: '<div id="ps"></div>' }); productSearch($('#ps', m.el), { onPick: (p) => { const ex = items.find((i) => i.product_id === p.id); if (ex) ex.qty++; else items.push({ product_id: p.id, description: p.name, qty: 1, unit_cost: p.cost, stock: p.stock }); m.close(); draw(); } }); };
  $('#addf').onclick = () => modal({ title: 'Ítem libre', body: '<form class="fg c2" id="fi"><label class="f spanall">Descripción<input name="description"></label><label class="f">Cantidad<input name="qty" data-num value="1"></label><label class="f">Costo unitario<input name="unit_cost" data-num></label></form>', actions: [{ label: 'Cancelar' }, { label: 'Agregar', cls: 'primary', onClick: (m) => { items.push(formData($('#fi', m))); draw(); } }] });
  $('#sug').onclick = async () => {
    const low = await api.get('/products?low=1'); const sid = $('#sup').value;
    const pick = low.filter((p) => !sid || !p.supplier_id || String(p.supplier_id) === sid);
    let n = 0; for (const p of pick) if (!items.find((i) => i.product_id === p.id)) { items.push({ product_id: p.id, description: p.name, qty: Math.max(1, p.min_stock * 2 - p.stock), unit_cost: p.cost, stock: p.stock }); n++; }
    toast(n ? `${n} producto(s) con stock bajo agregados` : 'No hay faltantes para agregar'); draw();
  };
  $('#save').onclick = async () => { try { const nid = await save(); toast('Compra guardada'); if (isNew) location.hash = `#/compras/${nid}`; } catch (e) { fail(e); } };
  $('#wa').onclick = async () => {
    if (!items.length) return toast('Agregá productos', 'err');
    const sup = suppliers.find((s) => String(s.id) === $('#sup').value);
    const text = `Hola${sup?.contact ? ' ' + sup.contact : ''}! Te paso un pedido de ${state.settings.business_name}:\n${items.map((i) => `• ${i.qty} x ${i.description}`).join('\n')}\n¿Me confirmás disponibilidad y precio? ¡Gracias!`;
    const w = window.open('about:blank', '_blank');
    try { const nid = await save(); await api.post(`/purchases/${nid}/status`, { status: 'pedida' }); w.location.href = sup?.phone ? waUrl(sup.phone, text) : `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`; location.hash = `#/compras/${nid}`; if (!isNew) purchase(el, [nid]); } catch (e) { w?.close(); fail(e); }
  };
  if ($('#rec')) $('#rec').onclick = () => modal({ title: 'Recibir mercadería', body: `<p style="margin-top:0">Se suma al stock lo recibido y se actualiza el costo de cada producto.</p><form class="fg c2" id="rf"><label class="check spanall"><input type="checkbox" name="pay" checked> Registrar el pago en la caja (egreso)</label>
    <label class="f">Medio de pago<select name="method">${opts(state.settings.payment_methods || [])}</select></label><label class="f">Categoría<select name="category">${opts(state.settings.expense_categories || [], 'Compra de repuestos')}</select></label></form>`,
  actions: [{ label: 'Cancelar' }, { label: 'Confirmar recepción', cls: 'primary', onClick: async (m) => { await save(); await api.post(`/purchases/${pu.id}/status`, { status: 'recibida', ...formData($('#rf', m)) }); toast('Mercadería ingresada al stock'); purchase(el, [pu.id]); } }] });
  if ($('#del')) $('#del').onclick = async () => { if (await confirmBox('¿Eliminar esta compra?', { ok: 'Eliminar', danger: true })) { try { await api.del(`/purchases/${pu.id}`); location.hash = '#/compras'; } catch (e) { fail(e); } } };
}
