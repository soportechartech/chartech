import { state, can, api, $, $$, esc, icon, money, num, fdate, qs, toast, fail, modal, confirmBox, formData, opts, empty, loading, pageHead, debounce, waUrl, fill, copyText } from '../lib.js';
import { attachDevicePicker } from '../device-picker.js';
import { productSearch } from './widgets.js';

const modelPicker = (models, sel) => {
  const brands = [...new Set(models.map((m) => m.brand))];
  return `<div class="fg c2"><label class="f">Marca<select id="mb">${opts(brands, sel?.brand, { empty: 'Elegí la marca' })}</select></label><label class="f">Modelo<select id="mm"></select></label></div>`;
};
function bindModelPicker(root, models, onChange, selId) {
  const mb = $('#mb', root), mm = $('#mm', root);
  const fillM = (keep) => { mm.innerHTML = opts(models.filter((m) => m.brand === mb.value).map((m) => [m.id, m.model + (m.prices_count ? '' : ' (sin precios)')]), keep, { empty: mb.value ? 'Elegí el modelo' : '—' }); };
  mb.onchange = () => { fillM(); onChange(null); };
  mm.onchange = () => onChange(models.find((m) => String(m.id) === mm.value) || null);
  fillM(selId);
}

// ---------- Cotizador ----------
export async function quote(el, _, query) {
  const models = await api.get('/catalog/models');
  let model = models.find((m) => String(m.id) === query.model_id) || null; let list = []; let picked = new Set();
  el.innerHTML = pageHead('Cotizador rápido', 'Respondé consultas de precio en segundos: elegí el equipo, marcá los arreglos y mandalo por WhatsApp') + `
  <div class="split"><div class="stack"><div class="card"><div class="card-b">${modelPicker(models, model)}<div class="row mt-s"><div class="search" style="max-width:none">${icon('search')}<input id="ms" placeholder="…o buscá directo: “a32”, “iphone 11”, “g52”"></div></div><div id="msr" class="row wrap mt-s"></div></div></div>
    <div class="card"><div class="card-h"><h3>${icon('tag')} Precios</h3><span class="small muted" id="mt"></span></div><div class="card-b" id="pl">${empty('Elegí un modelo para ver los precios', 'phone')}</div></div></div>
  <div class="stack" style="position:sticky;top:80px"><div class="card"><div class="card-h"><h3>${icon('calc')} Presupuesto</h3></div><div class="card-b">
    <div id="sel"></div>
    <label class="f mt">Mensaje para el cliente<textarea id="msg" style="min-height:190px"></textarea></label>
    <label class="f mt-s">WhatsApp del cliente (opcional)<input id="ph" inputmode="tel" placeholder="Vacío = elegís el chat en WhatsApp"></label>
    <div class="grid g2 mt"><button class="btn" id="cp">${icon('copy')} Copiar</button><button class="btn wa" id="wa">${icon('wa')} WhatsApp</button></div>
    ${can('orders') ? `<button class="btn primary block mt-s" id="mk">${icon('wrench')} Crear orden con este presupuesto</button>` : ''}
  </div></div></div></div>`;
  const items = () => list.filter((p) => picked.has(p.id));
  const drawSel = () => {
    const its = items(); const tot = its.reduce((s, p) => s + p.price, 0);
    $('#sel').innerHTML = its.length ? `<div class="list" style="border:1px solid var(--border);border-radius:10px">${its.map((p) => `<div class="li" style="padding:8px 12px"><div class="grow">${esc(p.service_name)}${p.variant ? ` (${esc(p.variant)})` : ''}</div><b class="num">${money(p.price)}</b></div>`).join('')}<div class="li" style="padding:10px 12px"><b class="grow">Total</b><b class="num" style="font-size:17px">${money(tot)}</b></div></div>` : '<div class="small muted">Marcá uno o más arreglos.</div>';
    const s = state.settings;
    $('#msg').value = its.length ? fill(s.tpl_quote, { equipo: model ? `${model.brand} ${model.model}` : 'equipo', items: its.map((p) => `• ${p.service_name}${p.variant ? ` (${p.variant})` : ''}: ${money(p.price)}`).join('\n'), total: money(tot), validez: s.budget_validity_days, negocio: s.business_name, direccion: s.address, horario: s.hours, telefono: s.phone }) : '';
  };
  const drawPrices = async () => {
    picked = new Set();
    if (!model) { $('#pl').innerHTML = empty('Elegí un modelo para ver los precios', 'phone'); $('#mt').textContent = ''; drawSel(); return; }
    $('#pl').innerHTML = loading();
    list = await api.get(`/catalog/quote?model_id=${model.id}`);
    $('#mt').textContent = `${model.brand} ${model.model}`;
    const groups = {}; list.forEach((p) => { (groups[p.service_name] ||= []).push(p); });
    $('#pl').innerHTML = list.length ? `<div class="stack" style="gap:12px">${Object.entries(groups).map(([sname, ps]) => `<div><div class="bold mb" style="margin-bottom:6px">${esc(sname)}</div><div class="row wrap">${ps.map((p) => `<button class="chip" data-id="${p.id}">${esc(p.variant || 'Precio')} <span class="p">${money(p.price)}</span>${p.product_id ? `<span class="small ${p.product_stock > 0 ? 'ok-t' : 'danger-t'}" title="Stock del repuesto">● ${p.product_stock}</span>` : ''}</button>`).join('')}</div></div>`).join('')}</div>`
      : empty(`No hay precios cargados para este modelo.${can('prices.edit') ? ' <a href="#/precios">Cargalos acá</a>.' : ''}`, 'tag');
    $$('#pl .chip').forEach((c) => c.onclick = () => { const id = Number(c.dataset.id); picked.has(id) ? picked.delete(id) : picked.add(id); c.classList.toggle('on'); drawSel(); });
    drawSel();
  };
  bindModelPicker(el, models, (m) => { model = m; drawPrices(); }, model?.id);
  $('#ms').oninput = () => {
    const t = $('#ms').value.trim().toLowerCase();
    const found = t.length < 2 ? [] : models.filter((m) => `${m.brand} ${m.model}`.toLowerCase().includes(t)).slice(0, 12);
    $('#msr').innerHTML = found.map((m) => `<button class="chip" data-m="${m.id}">${esc(m.brand)} ${esc(m.model)}</button>`).join('');
    $$('[data-m]', $('#msr')).forEach((b) => b.onclick = () => { model = models.find((m) => String(m.id) === b.dataset.m); $('#mb').value = model.brand; $('#mb').onchange(); $('#mm').value = model.id; model = models.find((m) => String(m.id) === b.dataset.m); $('#msr').innerHTML = ''; $('#ms').value = ''; drawPrices(); });
  };
  $('#cp').onclick = () => $('#msg').value ? copyText($('#msg').value) : toast('Elegí al menos un arreglo', 'err');
  $('#wa').onclick = () => { if (!$('#msg').value) return toast('Elegí al menos un arreglo', 'err'); const ph = $('#ph').value.trim(); window.open(ph ? waUrl(ph, $('#msg').value) : `https://api.whatsapp.com/send?text=${encodeURIComponent($('#msg').value)}`, '_blank'); };
  if ($('#mk')) $('#mk').onclick = () => {
    if (!model) return toast('Elegí el modelo', 'err');
    const its = items().map((p) => ({ kind: 'servicio', description: p.service_name + (p.variant ? ` (${p.variant})` : ''), service_id: p.service_id, unit_price: p.price, price_id: p.id }));
    location.hash = `#/ordenes/nueva${qs({ model_id: model.id, items: JSON.stringify(its) })}`;
  };
  if (model) drawPrices(); else drawSel();
}

// ---------- Lista de precios ----------
export async function prices(el, _, query) {
  const edit = can('prices.edit');
  let tab = query.tab || 'precios';
  el.innerHTML = pageHead('Lista de precios', 'Precios por modelo y tipo de arreglo. Se usan en el cotizador, las órdenes y los presupuestos.', edit ? `<button class="btn" id="rc">${icon('up')} Recalcular mano de obra</button> <button class="btn" id="adj">${icon('up')} Ajuste masivo %</button>` : '') + `
    <div class="tabs">${[['precios', 'Precios por modelo'], ['todos', 'Ver todos'], ['modelos', 'Modelos'], ['servicios', 'Tipos de arreglo']].map(([k, l]) => `<a data-t="${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</div><div id="pc"></div>`;
  const [models, services, pd] = await Promise.all([api.get('/catalog/models'), api.get('/catalog/services'), edit ? api.get('/catalog/pricing') : null]);
  const variants = state.settings.variants || [];
  // Misma fórmula que el servidor (src/pricing.js), solo para la vista previa
  const calc = (part, ship, pct) => { const base = part + ship; const labor = Math.round(base * pct) / 100; const sub = base + labor; const st = pd.price_round_step; return { base, labor, sub, price: st > 0 ? Math.ceil(sub / st - 1e-9) * st : Math.ceil(sub - 1e-9) }; };
  const calcInfo = (p) => (p.part_cost != null ? `<span class="badge" title="Repuesto ${money(p.part_cost)} + envío ${money(p.shipping_cost ?? pd.shipping_cost)} + mano de obra ${p.labor_pct ?? pd.labor_pct}%${p.labor_pct == null ? ' (general)' : ''}">auto</span>` : '');
  // Calculadora: repuesto + envío + mano de obra %, redondeo hacia arriba
  const calcModal = ({ title, cur = {}, onSave, onManual }) => modal({ title, body: `<form class="fg c3" id="cf">
      <label class="f">Repuesto (costo)<input name="part_cost" inputmode="decimal" value="${cur.part_cost ?? cur.product_cost ?? ''}" placeholder="Ej: 15.000" autofocus></label>
      <label class="f">Envío<input name="shipping_cost" inputmode="decimal" value="${cur.shipping_cost ?? ''}" placeholder="${pd.shipping_cost} (general)"></label>
      <label class="f">Mano de obra %<input name="labor_pct" inputmode="decimal" value="${cur.labor_pct ?? ''}" placeholder="${pd.labor_pct} (general)"></label></form>
      <div id="cprev" class="mt"></div><div class="small muted mt-s">Vacío = usa el valor general de Configuración (${money(pd.shipping_cost)} de envío, ${pd.labor_pct}% de mano de obra, redondeo hacia arriba a ${pd.price_round_step ? money(pd.price_round_step) : '$1'}).</div>`,
    onMount: (m) => {
      const f = $('#cf', m.el || m);
      const upd = () => { const d = formData(f); const part = num(d.part_cost); const ship = d.shipping_cost === '' ? pd.shipping_cost : num(d.shipping_cost); const pct = d.labor_pct === '' ? pd.labor_pct : num(d.labor_pct); const c = calc(part, ship, pct);
        $('#cprev', m.el || m).innerHTML = `<div class="list" style="border:1px solid var(--border);border-radius:10px"><div class="li" style="padding:6px 12px"><span class="grow">Repuesto + envío</span><span class="num">${money(c.base)}</span></div><div class="li" style="padding:6px 12px"><span class="grow">Mano de obra (${pct}%)</span><span class="num">${money(c.labor)}</span></div><div class="li" style="padding:6px 12px"><span class="grow">Total</span><span class="num">${money(c.sub)}</span></div><div class="li" style="padding:8px 12px"><b class="grow">Precio al cliente</b><b class="num" style="font-size:17px">${money(c.price)}</b></div></div>`; };
      f.oninput = upd; upd();
    },
    actions: [...(onManual ? [{ label: 'Pasar a precio manual', onClick: onManual }] : []), { label: 'Cancelar' }, { label: 'Guardar', cls: 'primary', onClick: async (m) => { const d = formData($('#cf', m)); if (d.part_cost === '') { toast('Indicá el costo del repuesto', 'err'); return false; }
      await onSave({ part_cost: num(d.part_cost), shipping_cost: d.shipping_cost === '' ? null : num(d.shipping_cost), labor_pct: d.labor_pct === '' ? null : num(d.labor_pct) }); } }] });
  const views = {
    async precios() {
      const box = $('#pc');
      box.innerHTML = `<div class="card mb"><div class="card-b">${modelPicker(models)}<label class="check mt-s"><input type="checkbox" id="gen"> Precios generales (valen para todos los modelos que no tengan precio propio)</label></div></div><div id="grid"></div>`;
      let model = null;
      const draw = async () => {
        const g = $('#grid');
        const general = $('#gen').checked;
        if (!model && !general) { g.innerHTML = `<div class="card">${empty('Elegí marca y modelo para cargar o editar sus precios', 'tag')}</div>`; return; }
        g.innerHTML = loading();
        const rows = (await api.get('/catalog/prices' + qs({ model_id: general ? '' : model.id }))).filter((p) => (general ? !p.model_id : true));
        const act = services.filter((s) => s.active);
        g.innerHTML = `<div class="card"><div class="card-h"><h3>${general ? 'Precios generales' : `${esc(model.brand)} ${esc(model.model)}`}</h3><span class="small muted">${edit ? 'Escribí el precio y se guarda solo. Vacío = sin precio.' : ''}</span></div><div class="tbl-wrap"><table class="t"><thead><tr><th>Arreglo</th><th>Variante / calidad</th><th class="r">Precio</th><th>Repuesto vinculado</th><th>Actualizado</th></tr></thead><tbody>
        ${act.map((s) => { const ps = rows.filter((p) => p.service_id === s.id); const lines = ps.length ? ps : [{ service_id: s.id, variant: '', price: '' }];
          return lines.map((p, i) => `<tr><td>${i === 0 ? `<b>${esc(s.name)}</b>` : ''}</td><td>${p.id || !edit ? esc(p.variant || '—') : `<select data-v="${s.id}" style="width:auto">${opts(['', ...variants].map((v) => [v, v || 'Única']), '')}</select>`}</td>
            <td class="r" style="white-space:nowrap">${edit ? `${calcInfo(p)} <input data-sid="${s.id}" data-pid="${p.id || ''}" data-var="${esc(p.variant || '')}" value="${p.price === '' ? '' : p.price}" inputmode="decimal" placeholder="—" style="width:120px;text-align:right"> <button class="btn sm ghost icon" data-calc="${s.id}" data-pid="${p.id || ''}" title="Calcular: repuesto + envío + mano de obra">${icon('calc', 14)}</button>` : money(p.price)}</td>
            <td>${p.id ? `${p.product_name ? `<span class="badge">${icon('box', 12)} ${esc(p.product_name)} · stock ${p.product_stock}</span>` : '<span class="faint small">—</span>'}${edit && can('stock.view') ? ` <button class="btn sm ghost icon" data-link="${p.id}" title="Vincular repuesto">${icon('link', 14)}</button>` : ''}` : ''}</td>
            <td class="small muted">${p.updated_at ? fdate(p.updated_at) : ''}</td></tr>`).join('') + (edit && ps.length ? `<tr><td></td><td colspan="4"><button class="btn sm ghost" data-addv="${s.id}">${icon('plus', 14)} Otra variante</button></td></tr>` : ''); }).join('')}
        </tbody></table></div></div>`;
        if (!edit) return;
        $$('[data-sid]', g).forEach((inp) => inp.onchange = async () => {
          try {
            const sel = $(`[data-v="${inp.dataset.sid}"]`, g);
            const variant = inp.dataset.pid ? inp.dataset.var : sel ? sel.value : inp.dataset.var;
            if (inp.value.trim() === '' && inp.dataset.pid) { await api.del(`/catalog/prices/${inp.dataset.pid}`); toast('Precio quitado'); return draw(); }
            if (inp.value.trim() === '') return;
            if (inp.dataset.pid) { await api.put(`/catalog/prices/${inp.dataset.pid}`, { price: num(inp.value) }); draw(); }
            else { await api.post('/catalog/prices', { model_id: general ? null : model.id, service_id: inp.dataset.sid, variant, price: num(inp.value) }); draw(); }
            toast('Precio guardado');
          } catch (e) { fail(e); }
        });
        $$('[data-calc]', g).forEach((b) => b.onclick = () => {
          const cur = rows.find((r) => String(r.id) === b.dataset.pid) || {};
          const sname = services.find((s) => String(s.id) === b.dataset.calc)?.name || '';
          calcModal({ title: `Calcular precio · ${sname}`, cur,
            onManual: cur.part_cost != null ? async () => { await api.put(`/catalog/prices/${cur.id}`, { part_cost: null }); toast('Ahora el precio es manual'); draw(); } : null,
            onSave: async (d) => {
              if (cur.id) await api.put(`/catalog/prices/${cur.id}`, d);
              else { const sel = $(`[data-v="${b.dataset.calc}"]`, g); await api.post('/catalog/prices', { model_id: general ? null : model.id, service_id: b.dataset.calc, variant: sel ? sel.value : '', ...d }); }
              toast('Precio calculado y guardado'); draw();
            } });
        });
        $$('[data-addv]', g).forEach((b) => b.onclick = () => modal({ title: 'Nueva variante', body: `<form class="fg c2" id="nv"><label class="f">Variante<input name="variant" list="dlv" placeholder="Ej: OLED"><datalist id="dlv">${variants.map((v) => `<option value="${esc(v)}">`).join('')}</datalist></label><label class="f">Precio<input name="price" data-num inputmode="decimal"></label></form>`,
          actions: [{ label: 'Cancelar' }, { label: 'Agregar', cls: 'primary', onClick: async (m) => { const d = formData($('#nv', m)); await api.post('/catalog/prices', { model_id: general ? null : model.id, service_id: b.dataset.addv, ...d }); draw(); } }] }));
        $$('[data-link]', g).forEach((b) => b.onclick = () => {
          const m = modal({ title: 'Vincular repuesto del stock', size: 'wide', body: `<div class="small muted mb">Al usar este precio en una orden se ofrece descontar este repuesto. También muestra el stock en el cotizador.</div><div id="lk"></div>`, actions: [{ label: 'Quitar vínculo', onClick: async () => { await api.put(`/catalog/prices/${b.dataset.link}`, { product_id: null }); draw(); } }] });
          productSearch($('#lk', m.el), { kind: 'repuesto', onPick: async (p) => { await api.put(`/catalog/prices/${b.dataset.link}`, { product_id: p.id }).catch(fail); m.close(); toast('Repuesto vinculado'); draw(); } });
        });
      };
      bindModelPicker(box, models, (m) => { model = m; draw(); });
      $('#gen').onchange = draw;
      draw();
    },
    async todos() {
      $('#pc').innerHTML = `<div class="card"><div class="card-h"><div class="search" style="max-width:360px">${icon('search')}<input id="pq" placeholder="Buscar modelo o arreglo…"></div><span class="small muted" id="pn"></span></div><div id="pt">${loading()}</div></div>`;
      const load = async () => {
        const rows = await api.get('/catalog/prices' + qs({ q: $('#pq').value.trim() }));
        $('#pn').textContent = `${rows.length} precio(s)`;
        $('#pt').innerHTML = rows.length ? `<div class="tbl-wrap"><table class="t"><thead><tr><th>Equipo</th><th>Arreglo</th><th>Variante</th><th class="r">Precio</th><th>Actualizado</th></tr></thead><tbody>${rows.slice(0, 1000).map((p) => `<tr><td>${p.model_id ? `${esc(p.brand)} ${esc(p.model)}` : '<i>General</i>'}</td><td>${esc(p.service_name)}</td><td>${esc(p.variant || '—')}</td><td class="r num bold">${money(p.price)}</td><td class="small muted">${fdate(p.updated_at)}</td></tr>`).join('')}</tbody></table></div>` : empty('Sin precios cargados', 'tag');
      };
      $('#pq').oninput = debounce(load); load();
    },
    async modelos() {
      const list = await api.get('/catalog/models');
      $('#pc').innerHTML = `<div class="card"><div class="card-h"><div class="search" style="max-width:320px">${icon('search')}<input id="mq" placeholder="Filtrar…"></div>${can('orders') ? `<form class="row" id="nm"><input name="brand" placeholder="Marca" list="dlb" style="width:150px"><datalist id="dlb">${[...new Set(list.map((m) => m.brand))].map((b) => `<option value="${esc(b)}">`).join('')}</datalist><input name="model" placeholder="Modelo (escribí y elegí)" style="width:200px"><button class="btn primary">${icon('plus')} Agregar</button></form>` : ''}</div><div id="ml"></div></div>`;
      const draw = () => {
        const t = $('#mq').value.trim().toLowerCase();
        const rows = list.filter((m) => `${m.brand} ${m.model}`.toLowerCase().includes(t));
        $('#ml').innerHTML = `<div class="tbl-wrap"><table class="t"><thead><tr><th>Marca</th><th>Modelo</th><th class="c">Precios cargados</th><th></th></tr></thead><tbody>${rows.map((m) => `<tr><td>${esc(m.brand)}</td><td><b>${esc(m.model)}</b></td><td class="c">${m.prices_count || '<span class="faint">0</span>'}</td><td class="r">${edit ? `<button class="btn sm ghost icon" data-dm="${m.id}">${icon('trash', 14)}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
        $$('[data-dm]').forEach((b) => b.onclick = async () => { if (await confirmBox('¿Borrar este modelo y sus precios?', { ok: 'Borrar', danger: true })) { await api.del(`/catalog/models/${b.dataset.dm}`).catch(fail); views.modelos(); } });
      };
      $('#mq').oninput = draw; draw();
      if ($('#nm')) attachDevicePicker({ brand: $('#nm [name=brand]'), model: $('#nm [name=model]'), type: () => '' });
      if ($('#nm')) $('#nm').onsubmit = async (e) => { e.preventDefault(); try { await api.post('/catalog/models', formData(e.target)); toast('Modelo agregado'); views.modelos(); } catch (err) { fail(err); } };
    },
    async servicios() {
      const list = await api.get('/catalog/services');
      $('#pc').innerHTML = `<div class="card"><div class="card-h"><h3>Tipos de arreglo</h3>${edit ? `<button class="btn primary sm" id="ns">${icon('plus')} Nuevo</button>` : ''}</div><div class="tbl-wrap"><table class="t"><thead><tr><th>Arreglo</th><th class="c">Garantía (días)</th><th class="c">Tiempo estimado</th><th>Estado</th><th></th></tr></thead><tbody>
        ${list.map((s) => `<tr><td><b>${esc(s.name)}</b></td><td class="c">${s.warranty_days}</td><td class="c">${s.minutes} min</td><td>${s.active ? '<span class="badge ok">Activo</span>' : '<span class="badge">Inactivo</span>'}</td><td class="r">${edit ? `<button class="btn sm ghost" data-es="${s.id}">${icon('edit', 14)}</button>` : ''}</td></tr>`).join('')}</tbody></table></div></div>`;
      const form = (s = {}) => modal({ title: s.id ? 'Editar arreglo' : 'Nuevo arreglo', body: `<form class="fg c2" id="sf"><label class="f spanall">Nombre<input name="name" value="${esc(s.name || '')}"></label><label class="f">Garantía (días)<input name="warranty_days" data-num value="${s.warranty_days ?? 30}"></label><label class="f">Tiempo estimado (min)<input name="minutes" data-num value="${s.minutes ?? 60}"></label>${s.id ? `<label class="check"><input type="checkbox" name="active" ${s.active ? 'checked' : ''}> Activo</label>` : ''}</form>`,
        actions: [...(s.id ? [{ label: icon('trash'), cls: 'ghost danger', onClick: async () => { if (!await confirmBox('¿Borrar este arreglo y sus precios?', { ok: 'Borrar', danger: true })) return false; await api.del(`/catalog/services/${s.id}`); views.servicios(); } }] : []), { label: 'Cancelar' },
          { label: 'Guardar', cls: 'primary', onClick: async (m) => { const d = formData($('#sf', m)); if (s.id) await api.put(`/catalog/services/${s.id}`, { active: true, ...d }); else await api.post('/catalog/services', d); views.servicios(); } }] });
      $$('[data-es]').forEach((b) => b.onclick = () => form(list.find((s) => String(s.id) === b.dataset.es)));
      if ($('#ns')) $('#ns').onclick = () => form();
    },
  };
  $$('.tabs a').forEach((a) => a.onclick = () => { tab = a.dataset.t; $$('.tabs a').forEach((x) => x.classList.toggle('on', x === a)); views[tab](); });
  if ($('#adj')) $('#adj').onclick = () => modal({ title: 'Ajuste masivo de precios', body: `<p class="muted" style="margin-top:0">Ideal para actualizar por inflación o por cambio del dólar. Los precios con cálculo automático no se tocan: para esos usá “Recalcular mano de obra”.</p><form class="fg c2" id="aj">
    <label class="f">Porcentaje<input name="percent" data-num placeholder="Ej: 10 o -5"></label><label class="f">Redondear a<select name="round_to">${opts([[0, 'Sin redondeo'], [100, '$100'], [500, '$500'], [1000, '$1.000']], 500)}</select></label>
    <label class="f">Solo marca<select name="brand">${opts([...new Set(models.map((m) => m.brand))], '', { empty: 'Todas' })}</select></label><label class="f">Solo arreglo<select name="service_id">${opts(services.map((s) => [s.id, s.name]), '', { empty: 'Todos' })}</select></label></form>`,
  actions: [{ label: 'Cancelar' }, { label: 'Aplicar ajuste', cls: 'primary', onClick: async (m) => { const d = formData($('#aj', m)); if (!d.percent) { toast('Indicá el porcentaje', 'err'); return false; } if (!await confirmBox(`¿Aplicar ${d.percent > 0 ? '+' : ''}${d.percent}% a los precios seleccionados?`)) return false; const r = await api.post('/catalog/prices/adjust', d); toast(`${r.updated} precios actualizados`); views[tab](); } }] });
  if ($('#rc')) $('#rc').onclick = () => modal({ title: 'Recalcular precios automáticos', body: `<p class="muted" style="margin-top:0">Actualiza los precios que tienen cálculo automático (marcados <span class="badge">auto</span>). Los precios escritos a mano no se tocan.</p><form class="fg c2" id="rf">
    <label class="f">Nuevo % de mano de obra<input name="labor_pct" inputmode="decimal" placeholder="Vacío = no cambiar"><small>General actual: ${pd.labor_pct}%</small></label>
    <label class="f">Nuevo envío<input name="shipping_cost" inputmode="decimal" placeholder="Vacío = no cambiar"><small>General actual: ${money(pd.shipping_cost)}</small></label>
    <label class="f">Actualizar costo de repuestos %<input name="part_pct" inputmode="decimal" placeholder="Ej: 10 (inflación)"></label><div></div>
    <label class="f">Solo marca<select name="brand">${opts([...new Set(models.map((m) => m.brand))], '', { empty: 'Todas' })}</select></label><label class="f">Solo arreglo<select name="service_id">${opts(services.map((s) => [s.id, s.name]), '', { empty: 'Todos' })}</select></label></form>`,
  actions: [{ label: 'Cancelar' }, { label: 'Recalcular', cls: 'primary', onClick: async (m) => { const d = formData($('#rf', m));
    const body = { brand: d.brand, service_id: d.service_id, labor_pct: d.labor_pct === '' ? null : num(d.labor_pct), shipping_cost: d.shipping_cost === '' ? null : num(d.shipping_cost), part_pct: d.part_pct === '' ? 0 : num(d.part_pct) };
    if (!await confirmBox('¿Recalcular los precios automáticos seleccionados?')) return false;
    const r = await api.post('/catalog/prices/recalc', body); toast(`${r.updated} precios revisados, ${r.changed} cambiaron`); views[tab](); } }] });
  views[tab]();
}
