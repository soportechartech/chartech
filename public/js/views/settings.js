import { state, can, api, $, $$, esc, icon, num, fdatetime, debounce, toast, fail, modal, confirmBox, formData, opts, badge, empty, loading, pageHead, qs } from '../lib.js';
import { refreshAiTop, openAssistant } from '../ai.js';
import { DEVICE_TYPES, typeLabel, resetDeviceQuick } from '../device-picker.js';

const KINDS = [['open', 'En proceso'], ['budget', 'Presupuesto enviado'], ['waiting', 'En espera'], ['repair', 'En reparación (al aprobar presupuesto)'], ['ready', 'Listo para retirar'], ['delivered', 'Entregado (cierra la orden)'], ['cancelled', 'Sin reparación / cancelado']];
const VARS = '{cliente} {cliente_completo} {equipo} {codigo} {estado} {total} {saldo} {pagado} {items} {link} {negocio} {direccion} {horario} {telefono} {validez} {garantia}';
const refreshMe = async () => { Object.assign(state, await api.get('/auth/me')); refreshAiTop(); };
const lines = (a) => (Array.isArray(a) ? a.join('\n') : a || '');
const toList = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);

export async function settings(el, _, query) {
  let tab = query.tab || 'negocio';
  el.innerHTML = pageHead('Configuración', 'Datos del negocio, equipos, mensajes, estados, usuarios y respaldos') + `<div class="tabs">${[['negocio', 'Negocio'], ['equipos', 'Equipos y recargos'], ['mensajes', 'Mensajes'], ['estados', 'Estados de reparación'], ['listas', 'Listas'], ['catalogo', 'Marcas y modelos'], ['email', 'Email'], ['ia', 'Inteligencia artificial'], ['usuarios', 'Usuarios'], ['respaldos', 'Respaldos']].map(([k, l]) => `<a data-t="${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</div><div id="sc">${loading()}</div>`;
  let s = await api.get('/settings');
  const saveBtn = '<div class="mt"><button class="btn primary" id="sv">' + icon('check') + ' Guardar cambios</button></div>';
  const bindSave = (collect) => { $('#sv').onclick = async () => { try { await api.put('/settings', collect()); s = await api.get('/settings'); await refreshMe(); toast('Configuración guardada'); } catch (e) { fail(e); } }; };
  const views = {
    negocio() {
      $('#sc').innerHTML = `<div class="grid g2"><div class="stack"><div class="card"><div class="card-h"><h3>Datos del negocio</h3></div><div class="card-b"><form class="fg c2" id="f">
        <label class="f">Nombre<input name="business_name" value="${esc(s.business_name)}"></label><label class="f">Bajada<input name="business_tagline" value="${esc(s.business_tagline)}"></label>
        <label class="f">Teléfono<input name="phone" value="${esc(s.phone)}"></label><label class="f">WhatsApp<input name="whatsapp" value="${esc(s.whatsapp)}"></label>
        <label class="f">Email<input name="email" value="${esc(s.email)}"></label><label class="f">Instagram<input name="instagram" value="${esc(s.instagram)}" placeholder="@chartech"></label>
        <label class="f">Dirección<input name="address" value="${esc(s.address)}"></label><label class="f">CUIT<input name="cuit" value="${esc(s.cuit)}"></label>
        <label class="f spanall">Horario de atención<input name="hours" value="${esc(s.hours)}"></label></form></div></div>
      <div class="card"><div class="card-h"><h3>Impresión térmica y etiquetas</h3></div><div class="card-b"><form class="fg c2" id="fp">
        <label class="f">Ancho de ticket térmico<select name="ticket_width">${opts([['80mm', '80 mm (estándar)'], ['58mm', '58 mm (compacta)']], s.ticket_width || '80mm')}</select><small>Se usa por defecto en tickets de orden, venta y arqueo</small></label>
        <label class="f">Tamaño de etiqueta adhesiva<select name="label_size">${opts([['50x25', '50×25 mm (chica)'], ['60x40', '60×40 mm (mediana con QR)']], s.label_size || '50x25')}</select><small>Para pegar en equipos al ingresar o exhibir</small></label>
      </form></div></div></div>
      <div class="stack"><div class="card"><div class="card-h"><h3>Reparaciones</h3></div><div class="card-b"><form class="fg c2" id="f2">
        <label class="f">Garantía por defecto (días)<input name="default_warranty_days" data-num value="${s.default_warranty_days}"><small>Si el servicio no define una propia</small></label>
        <label class="f">Validez del presupuesto (días)<input name="budget_validity_days" data-num value="${s.budget_validity_days}"></label>
        <label class="f">Código de país WhatsApp<input name="wa_country" value="${esc(s.wa_country)}"><small>549 = Argentina (celulares)</small></label><div></div>
        <label class="f">Mano de obra (%)<input name="labor_pct" data-num value="${s.labor_pct ?? 100}"><small>100 % = igual al repuesto + envío</small></label>
        <label class="f">Envío del repuesto ($)<input name="shipping_cost" data-num value="${s.shipping_cost ?? 0}"><small>Se suma al repuesto antes de calcular</small></label>
        <label class="f">Redondear precios hacia arriba a ($)<input name="price_round_step" data-num value="${s.price_round_step ?? 5000}"><small>0 = sin redondeo</small></label>
        <div class="small muted" style="align-self:center">Ejemplo: repuesto $15.000 + envío $4.000 = $19.000; mano de obra 100 % = $19.000; total $38.000 → <b>$40.000</b>. Para aplicar cambios a los precios ya calculados usá “Recalcular mano de obra” en la Lista de precios.</div>
        <label class="f spanall">Dirección pública (para el link de seguimiento)<input name="public_url" value="${esc(s.public_url)}" placeholder="https://chartech.tudominio.com"><small>Dejalo vacío mientras lo uses solo en el local. Para que tus clientes vean el seguimiento desde su casa, seguí la guía “Acceso desde internet” del LEEME.</small></label></form></div></div>
      <div class="card"><div class="card-h"><h3>Condiciones impresas en la orden</h3></div><div class="card-b"><textarea id="terms" style="min-height:170px">${esc(s.order_terms)}</textarea><div class="small muted mt-s">Una condición por línea. Podés usar {validez}.</div></div></div></div></div>${saveBtn}`;
      bindSave(() => ({ ...formData($('#f')), ...formData($('#fp')), ...formData($('#f2')), order_terms: $('#terms').value }));
    },
    equipos() {
      const methods = Array.isArray(s.payment_methods) && s.payment_methods.length ? s.payment_methods : ['Efectivo', 'Transferencia', 'Mercado Pago', 'Tarjeta de débito', 'Tarjeta de crédito'];
      const fees = s.payment_fees || {};
      $('#sc').innerHTML = `<div class="grid g2">
        <div class="card"><div class="card-h"><h3>Comisiones / recargos por medio de pago</h3></div><div class="card-b">
          <p class="small muted" style="margin-top:0">Porcentaje que cobra cada medio al vender un equipo (0 % = sin recargo). Al vender, el sistema suma el recargo al cliente automáticamente salvo que marques “Promo: sin recargo”.</p>
          <div class="tbl-wrap"><table class="t"><thead><tr><th>Medio de pago</th><th class="r" style="width:150px">Comisión / Recargo (%)</th></tr></thead><tbody>
            ${methods.map((m) => `<tr><td><b>${esc(m)}</b></td><td class="r"><input data-fee="${esc(m)}" data-num inputmode="decimal" value="${fees[m] ?? 0}" style="width:100px;text-align:right"></td></tr>`).join('')}
          </tbody></table></div>
          <p class="small muted mt-s">Los medios de pago se agregan o quitan desde la pestaña <b>Listas</b>. Máximo permitido: 50 %.</p>
        </div></div>
        <div class="stack">
          <div class="card"><div class="card-h"><h3>Garantías, reservas y stock de equipos</h3></div><div class="card-b"><form class="fg c2" id="feq">
            <label class="f">Garantía equipos nuevos (días)<input name="device_warranty_new" data-num value="${s.device_warranty_new ?? 180}"></label>
            <label class="f">Garantía usados / reacond. (días)<input name="device_warranty_used" data-num value="${s.device_warranty_used ?? 90}"></label>
            <label class="f">Duración de reserva (días)<input name="reservation_days" data-num value="${s.reservation_days ?? 7}"><small>Por defecto al reservar con seña</small></label>
            <label class="f">Alerta equipo estancado (días)<input name="device_stale_days" data-num value="${s.device_stale_days ?? 60}"><small>Marca el equipo como estancado</small></label>
          </form></div></div>
          <div class="card"><div class="card-h"><h3>Condiciones de garantía de equipos</h3></div><div class="card-b">
            <textarea id="dterms" style="min-height:130px">${esc(s.device_terms || '')}</textarea>
            <div class="small muted mt-s">Se imprime al pie del comprobante de venta de equipos.</div>
          </div></div>
        </div>
      </div>${saveBtn}`;
      bindSave(() => {
        const payment_fees = {};
        $$('[data-fee]').forEach((inp) => {
          const v = num(inp.value);
          if (v > 0) payment_fees[inp.dataset.fee] = v;
        });
        return { ...formData($('#feq')), device_terms: $('#dterms').value, payment_fees };
      });
    },
    mensajes() {
      const t = (k, label, help) => `<label class="f">${label}<textarea name="${k}" style="min-height:120px">${esc(s[k])}</textarea>${help ? `<small>${help}</small>` : ''}</label>`;
      $('#sc').innerHTML = `<div class="notice mb">${icon('wa')}<div>Variables que podés usar: <code>${VARS}</code>. Los mensajes de cada estado (ingresado, listo, entregado…) se editan en la pestaña <b>Estados de reparación</b>.</div></div>
      <div class="card"><div class="card-b"><form class="fg c2" id="f">${t('tpl_budget', 'Presupuesto de una orden', 'Se envía con el botón “Presupuesto por WhatsApp”. Incluí {link} para que lo aprueben online.')}${t('tpl_quote', 'Cotizador rápido', 'Para consultas sin orden. Variables: {equipo} {items} {total} {validez} {negocio} {direccion} {horario}')}
        ${t('tpl_appointment', 'Recordatorio de turno', 'Variables: {cliente} {fecha} {hora} {negocio} {direccion}')}${t('email_footer', 'Pie de los emails')}</form></div></div>${saveBtn}`;
      bindSave(() => formData($('#f')));
    },
    async estados() {
      const list = await api.get('/statuses');
      $('#sc').innerHTML = `<div class="notice mb">${icon('board')}<div>El <b>tipo</b> define el comportamiento: “Listo para retirar” aparece en el inicio, “Entregado” cierra la orden y fija la garantía, al aprobar un presupuesto la orden pasa al estado de tipo “En reparación”.</div></div>
      <div class="stack" id="sl">${list.map((st, i) => `<div class="card"><div class="card-b"><form class="fg c4" data-id="${st.id}">
        <label class="f">Nombre<input name="name" value="${esc(st.name)}"></label><label class="f">Tipo<select name="kind">${opts(KINDS, st.kind)}</select></label>
        <label class="f">Color<div class="row"><input type="color" name="color" value="${esc(st.color)}">${badge(st.name, st.color)}</div></label>
        <div class="row" style="justify-content:flex-end;align-items:flex-end"><button type="button" class="btn sm icon" data-up="${i}" ${i === 0 ? 'disabled' : ''}>${icon('up', 14)}</button><button type="button" class="btn sm icon" data-dn="${i}" ${i === list.length - 1 ? 'disabled' : ''}>${icon('down', 14)}</button><button type="button" class="btn sm ghost danger icon" data-rm="${st.id}">${icon('trash', 14)}</button><button class="btn sm primary">Guardar</button></div>
        <label class="f spanall">Mensaje de WhatsApp / email para este estado<textarea name="template" style="min-height:70px">${esc(st.template || '')}</textarea></label></form></div></div>`).join('')}</div>
      <button class="btn mt" id="ns">${icon('plus')} Nuevo estado</button>`;
      const save = async (form, extra = {}) => { const st = list.find((x) => String(x.id) === form.dataset.id); await api.put(`/statuses/${st.id}`, { ...formData(form), sort: st.sort, ...extra }); };
      $$('#sl form').forEach((f) => f.onsubmit = async (e) => { e.preventDefault(); try { await save(f); await refreshMe(); toast('Estado guardado'); views.estados(); } catch (err) { fail(err); } });
      const swap = async (i, j) => { const a = list[i], b = list[j]; const fa = $(`form[data-id="${a.id}"]`), fb = $(`form[data-id="${b.id}"]`); await save(fa, { sort: b.sort }); await save(fb, { sort: a.sort }); await refreshMe(); views.estados(); };
      $$('[data-up]').forEach((b) => b.onclick = () => swap(+b.dataset.up, +b.dataset.up - 1).catch(fail));
      $$('[data-dn]').forEach((b) => b.onclick = () => swap(+b.dataset.dn, +b.dataset.dn + 1).catch(fail));
      $$('[data-rm]').forEach((b) => b.onclick = async () => { if (await confirmBox('¿Borrar este estado?', { ok: 'Borrar', danger: true })) { try { await api.del(`/statuses/${b.dataset.rm}`); await refreshMe(); views.estados(); } catch (e) { fail(e); } } });
      $('#ns').onclick = async () => { await api.post('/statuses', { name: 'Nuevo estado', color: '#7C3AED', kind: 'open' }).catch(fail); await refreshMe(); views.estados(); };
    },
    async listas() {
      const l = (k, label) => `<label class="f">${label}<textarea name="${k}" style="min-height:150px">${esc(lines(s[k]))}</textarea></label>`;
      $('#sc').innerHTML = `<div class="card"><div class="card-b"><div class="small muted mb">Un elemento por línea.</div><form class="fg c3" id="f">${l('payment_methods', 'Medios de pago')}${l('variants', 'Variantes / calidades de repuesto')}
        ${l('part_categories', 'Categorías de repuestos')}${l('accessory_categories', 'Categorías de accesorios')}${l('income_categories', 'Categorías de ingresos')}${l('expense_categories', 'Categorías de gastos')}</form></div></div>
        <div class="card mt"><div class="card-h"><h3>Checklist de ingreso por tipo de equipo</h3><span class="small muted">Lo que se prueba al recibir el equipo</span></div><div class="card-b"><form class="fg c3" id="fck">
          ${l('checklist_items', 'Celular')}${l('checklist_items_tablet', 'Tablet')}${l('checklist_items_notebook', 'Notebook / netbook')}${l('checklist_items_pc', 'PC / All in one')}${l('checklist_items_otro', 'Otro')}</form></div></div>
        <div class="card mt"><div class="card-h"><h3>Botones rápidos al recibir equipos</h3><span class="small muted">Fallas, accesorios y colores que se marcan con un toque</span></div><div class="card-b" id="fq">${loading()}</div></div>${saveBtn}`;
      const qk = await api.get('/catalog/device-quick').catch(() => null);
      const ql = (k, label, list) => `<label class="f">${label}<textarea name="${k}" style="min-height:150px">${esc(lines(list || []))}</textarea></label>`;
      $('#fq').innerHTML = qk ? `<form class="fg c3" id="fqf">${ql('quick_colors', 'Colores', qk.colors)}
        ${DEVICE_TYPES.filter(([t]) => qk.problems?.[t]).map(([t]) => ql(`quick_problems_${t}`, `Fallas comunes · ${typeLabel(t)}`, qk.problems[t])).join('')}
        ${DEVICE_TYPES.filter(([t]) => qk.accessories?.[t]).map(([t]) => ql(`quick_accessories_${t}`, `Accesorios que deja · ${typeLabel(t)}`, qk.accessories[t])).join('')}</form><div class="small muted mt-s">Si dejás una lista vacía se usa la de fábrica.</div>` : '<div class="muted">No se pudieron cargar.</div>';
      bindSave(() => {
        const out = Object.fromEntries([...Object.entries(formData($('#f'))), ...Object.entries(formData($('#fck')))].map(([k, v]) => [k, toList(v)]));
        if ($('#fqf')) Object.assign(out, Object.fromEntries(Object.entries(formData($('#fqf'))).map(([k, v]) => [k, toList(v)])));
        resetDeviceQuick();
        return out;
      });
    },
    async catalogo() {
      const edit = can('settings');
      $('#sc').innerHTML = `<div class="card"><div class="card-h"><div class="row wrap" style="gap:6px">
          <select id="ct" style="width:auto">${opts(DEVICE_TYPES, '', { empty: 'Todos los tipos' })}</select>
          <select id="cb" style="width:auto"><option value="">Todas las marcas</option></select>
          <div class="search" style="max-width:260px">${icon('search')}<input id="cq" placeholder="Buscar modelo, código (SM-A155M)…"></div>
          <label class="check small"><input type="checkbox" id="ch"> Ver ocultos</label></div>
          ${edit ? `<button class="btn primary" id="cn">${icon('plus')} Agregar modelo</button>` : ''}</div>
        <div class="card-b"><div class="small muted mb">Lista de marcas y modelos que aparece al recibir equipos, cargar repuestos y equipos en venta. Los más usados en el taller salen primero. Los de fábrica se ocultan (no se borran); los agregados por el taller se borran.</div><div id="cl">${loading()}</div></div></div>`;
      const loadBrands = async () => {
        const bs = await api.get('/catalog/device-brands' + ($('#ct').value ? `?type=${$('#ct').value}` : '')).catch(() => []);
        const cur = $('#cb').value;
        $('#cb').innerHTML = `<option value="">Todas las marcas</option>${bs.map((b) => `<option value="${esc(b.brand)}" ${b.brand === cur ? 'selected' : ''}>${esc(b.brand)} (${b.n})</option>`).join('')}`;
      };
      const form = (d = { type: $('#ct').value || 'celular', brand: $('#cb').value }) => modal({ title: d.id ? 'Editar modelo' : 'Agregar modelo', body: `<form class="fg c2" id="cf">
          <label class="f">Tipo<select name="type">${opts(DEVICE_TYPES, d.type)}</select></label><label class="f">Marca<input name="brand" value="${esc(d.brand || '')}" required></label>
          <label class="f spanall">Modelo<input name="model" value="${esc(d.model || '')}" required placeholder="Ej: Galaxy A15"></label>
          <label class="f spanall">Otros nombres o códigos<input name="aliases" value="${esc(d.aliases || '')}" placeholder="Ej: SM-A155M, A15 4G"><small>Sirven para encontrarlo escribiendo el código de la etiqueta</small></label></form>`,
        actions: [{ label: 'Cancelar' }, { label: 'Guardar', cls: 'primary', onClick: async (m) => {
          const b = formData($('#cf', m));
          if (d.id) await api.put(`/catalog/devices/${d.id}`, b); else await api.post('/catalog/devices', b);
          toast('Modelo guardado'); loadBrands(); draw();
        } }] });
      let rows = [];
      const draw = debounce(async () => {
        rows = await api.get('/catalog/devices' + qs({ limit: 300, type: $('#ct').value, brand: $('#cb').value, q: $('#cq').value.trim(), hidden: $('#ch').checked ? 1 : '' })).catch((e) => { fail(e); return []; });
        $('#cl').innerHTML = rows.length ? `<div class="tbl-wrap"><table class="t"><thead><tr><th>Tipo</th><th>Marca</th><th>Modelo</th><th>Otros nombres</th><th class="c">Usos</th><th>Origen</th><th></th></tr></thead><tbody>${rows.map((d) => `<tr class="${d.hidden ? 'faint' : ''}">
            <td>${esc(typeLabel(d.type))}</td><td>${esc(d.brand)}</td><td><b>${esc(d.model)}</b>${d.hidden ? ' <span class="badge">Oculto</span>' : ''}</td><td class="small muted">${esc(d.aliases || '')}</td><td class="c">${d.uses || ''}</td>
            <td>${d.source === 'base' ? '<span class="small muted">De fábrica</span>' : '<span class="badge ok">Del taller</span>'}</td>
            <td class="r" style="white-space:nowrap">${edit ? `<button class="btn sm ghost icon" data-e="${d.id}" title="Editar">${icon('edit', 14)}</button>${d.hidden ? `<button class="btn sm ghost" data-sh="${d.id}">Mostrar</button>` : `<button class="btn sm ghost icon" data-x="${d.id}" title="${d.source === 'base' ? 'Ocultar' : 'Borrar'}">${icon('trash', 14)}</button>`}` : ''}</td></tr>`).join('')}</tbody></table></div>
            ${rows.length >= 300 ? '<div class="small muted mt-s">Se muestran los primeros 300. Filtrá por marca o buscá para ver el resto.</div>' : ''}` : empty('No hay modelos con ese filtro', 'phone');
        $$('[data-e]', $('#cl')).forEach((b) => b.onclick = () => form(rows.find((x) => String(x.id) === b.dataset.e)));
        $$('[data-sh]', $('#cl')).forEach((b) => b.onclick = async () => { await api.put(`/catalog/devices/${b.dataset.sh}`, { hidden: 0 }).catch(fail); draw(); });
        $$('[data-x]', $('#cl')).forEach((b) => b.onclick = async () => {
          const d = rows.find((x) => String(x.id) === b.dataset.x);
          if (!await confirmBox(d.source === 'base' ? `¿Ocultar ${d.brand} ${d.model} de la lista?` : `¿Borrar ${d.brand} ${d.model}?`, { ok: d.source === 'base' ? 'Ocultar' : 'Borrar', danger: true })) return;
          await api.del(`/catalog/devices/${d.id}`).catch(fail); draw();
        });
      }, 200);
      $('#ct').onchange = async () => { $('#cb').value = ''; await loadBrands(); draw(); };
      $('#cb').onchange = draw; $('#cq').oninput = draw; $('#ch').onchange = draw;
      if ($('#cn')) $('#cn').onclick = () => form();
      await loadBrands(); draw();
    },
    email() {
      $('#sc').innerHTML = `<div class="grid g2"><div class="card"><div class="card-h"><h3>Servidor de correo (SMTP)</h3>${s.email_ok ? '<span class="badge ok">Configurado</span>' : '<span class="badge warn">Sin configurar</span>'}</div><div class="card-b">${s.smtp_env ? '<div class="small muted mb">🔒 Hay datos SMTP definidos en <b>config.env</b> del servidor: tienen prioridad sobre los de este formulario.</div>' : ''}<form class="fg c2" id="f">
        <label class="f">Servidor<input name="smtp_host" value="${esc(s.smtp_host)}" placeholder="smtp.gmail.com"></label><label class="f">Puerto<input name="smtp_port" data-num value="${s.smtp_port}"></label>
        <label class="f">Usuario<input name="smtp_user" value="${esc(s.smtp_user)}" placeholder="tucuenta@gmail.com"></label><label class="f">Contraseña<input name="smtp_pass" type="password" value="${esc(s.smtp_pass)}" placeholder="contraseña de aplicación"></label>
        <label class="f spanall">Remitente<input name="smtp_from" value="${esc(s.smtp_from)}" placeholder="CharTech <tucuenta@gmail.com>"></label>
        <label class="check spanall"><input type="checkbox" name="smtp_secure" ${s.smtp_secure ? 'checked' : ''}> Conexión segura directa (puerto 465)</label></form>
        <div class="row mt"><button class="btn primary" id="sv">${icon('check')} Guardar</button><input id="tt" placeholder="Email de prueba" style="max-width:220px"><button class="btn" id="te">${icon('send')} Probar</button></div></div></div>
      <div class="card"><div class="card-h"><h3>Cómo usar Gmail (gratis)</h3></div><div class="card-b small"><ol style="margin:0;padding-left:18px;line-height:1.8">
        <li>Entrá a <b>myaccount.google.com</b> → Seguridad y activá la <b>Verificación en 2 pasos</b>.</li><li>Buscá <b>“Contraseñas de aplicaciones”</b> y creá una llamada “CharTech”.</li>
        <li>Google te da una clave de 16 letras: pegala en <b>Contraseña</b>.</li><li>Servidor <b>smtp.gmail.com</b>, puerto <b>587</b>, usuario = tu Gmail.</li><li>Guardá y tocá <b>Probar</b>.</li></ol>
        <p class="muted">Gmail permite unos 500 envíos por día: sobra para un local.</p></div></div></div>`;
      bindSave(() => formData($('#f')));
      $('#te').onclick = async () => { const to = $('#tt').value.trim(); if (!to) return toast('Escribí un email de prueba', 'err'); try { await api.post('/settings/test-email', { to }); toast('Email de prueba enviado'); } catch (e) { fail(e); } };
    },
    async usuarios() {
      const list = await api.get('/users');
      const ROLES = [['admin', 'Administrador'], ['tecnico', 'Técnico'], ['mostrador', 'Mostrador']];
      $('#sc').innerHTML = `<div class="grid g2"><div class="card"><div class="card-h"><h3>Usuarios</h3><button class="btn sm primary" id="nu">${icon('plus')} Nuevo usuario</button></div><div class="list">${list.map((u) => `<div class="li click" data-u="${u.id}"><span class="avatar">${esc(u.name.slice(0, 1).toUpperCase())}</span><div class="grow"><div class="t1">${esc(u.name)}</div><div class="t2">@${esc(u.username)}</div></div><span class="badge ${u.role === 'admin' ? 'violet' : ''}">${esc(u.role_name)}</span>${u.active ? '' : '<span class="badge danger">Inactivo</span>'}</div>`).join('')}</div></div>
      <div class="card"><div class="card-h"><h3>Qué puede hacer cada rol</h3></div><div class="card-b small"><dl class="kv"><dt>Administrador</dt><dd>Todo: finanzas, reportes, configuración, usuarios, edición de stock y precios, compras.</dd>
        <dt>Técnico</dt><dd>Órdenes, clientes, agenda, garantías. Ve precios y stock pero no los modifica. No ve la caja.</dd>
        <dt>Mostrador</dt><dd>Lo del técnico + ventas, caja del día, cobros y cuentas corrientes.</dd></dl></div></div></div>`;
      const form = (u = { role: 'tecnico', active: 1 }) => modal({ title: u.id ? 'Editar usuario' : 'Nuevo usuario', body: `<form class="fg c2" id="uf"><label class="f">Nombre<input name="name" value="${esc(u.name || '')}"></label><label class="f">Usuario<input name="username" value="${esc(u.username || '')}" autocomplete="off"></label>
        <label class="f">Rol<select name="role">${opts(ROLES, u.role)}</select></label><label class="f">${u.id ? 'Nueva contraseña' : 'Contraseña'}<input name="password" type="password" autocomplete="new-password" placeholder="${u.id ? 'Vacío = no cambiar' : 'Mínimo 6 caracteres'}"></label>
        ${u.id ? `<label class="check"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> Activo</label>` : ''}</form>`,
      actions: [{ label: 'Cancelar' }, { label: 'Guardar', cls: 'primary', onClick: async (m) => { const d = formData($('#uf', m)); if (u.id) await api.put(`/users/${u.id}`, d); else await api.post('/users', d); toast('Usuario guardado'); await refreshMe(); views.usuarios(); } }] });
      $('#nu').onclick = () => form();
      $$('[data-u]').forEach((li) => li.onclick = () => form(list.find((u) => String(u.id) === li.dataset.u)));
    },
    async ia() {
      const u = await api.get('/ai/usage');
      const fmt = (n) => Number(n || 0).toLocaleString('es-AR');
      const FEAT = { chat: 'Asistente (chat)', diagnostico: 'Diagnóstico de órdenes', mensaje: 'Mejorar mensajes', prueba: 'Pruebas de conexión' };
      const PROV = Object.fromEntries(u.providers.map((p) => [p.id, p]));
      const detect = (k) => (/^AIza/.test(k) ? 'gemini' : /^sk-ant-/.test(k) ? 'anthropic' : /^sk-or-/.test(k) ? 'openrouter' : /^sk-/.test(k) ? 'openai' : null);
      const hasKey = !!s.ai_api_key || s.ai_key_env;
      let provider = PROV[s.ai_provider] ? s.ai_provider : 'gemini';
      let models = []; let loadedFor = null;
      const help = (p) => `<ol style="margin:0;padding-left:18px;line-height:1.8">
          <li>Entrá a <a href="${PROV[p].keyUrl}" target="_blank" rel="noopener"><b>${esc(PROV[p].keyUrl.replace(/^https:\/\//, ''))}</b></a> e iniciá sesión.</li>
          <li>Creá una clave nueva (<b>Create API key</b> / <b>Crear clave</b>) y copiala.</li>
          <li>Pegala en <b>Clave de API</b>: el sistema reconoce la empresa y te muestra sus modelos.</li>
          <li>Elegí el modelo, si querés uno de respaldo, tocá <b>Guardar</b> y después <b>Probar conexión</b>.</li></ol>
          <p class="muted" style="margin-bottom:0">${p === 'gemini' ? 'Gemini tiene plan gratis con límite por minuto y por día. Si algún día no alcanza, se activa la facturación y se paga por uso.' : p === 'openrouter' ? 'OpenRouter da acceso a modelos de muchas empresas con una sola clave. Los marcados como GRATIS no cobran, pero suelen tener límites bajos.' : 'Esta empresa cobra por uso: cargá crédito en su página antes de usarla.'}</p>`;
      $('#sc').innerHTML = `<div class="grid g2"><div class="stack">
        <div class="card"><div class="card-h"><h3>${icon('sparkle')} Conexión con la IA</h3>${hasKey ? (s.ai_enabled !== false ? '<span class="badge ok">Conectada</span>' : '<span class="badge warn">Desactivada</span>') : '<span class="badge warn">Sin configurar</span>'}</div><div class="card-b"><form class="fg" id="f" onsubmit="return false">
          ${s.ai_key_env ? `<div class="notice">${icon('info')}<div>La clave está cargada en <code>config.env</code> (AI_API_KEY o GEMINI_API_KEY) y tiene prioridad sobre la de esta pantalla.</div></div>` : ''}
          <label class="f">Empresa de IA<select id="apv">${u.providers.map((p) => `<option value="${p.id}" ${p.id === provider ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select></label>
          ${s.ai_key_env ? '' : `<label class="f">Clave de API<div class="row"><input id="ak" type="password" autocomplete="off" placeholder="${s.ai_api_key ? '•••••••• guardada — pegá una nueva para cambiarla' : 'Pegá acá la clave'}">${s.ai_api_key ? `<button type="button" class="btn ghost" id="akx" title="Borrar la clave">${icon('trash', 15)}</button>` : ''}</div><small id="akh">${esc(PROV[provider].keyHint)}</small></label>`}
          <div class="row"><button type="button" class="btn sm" id="alm">${icon('refresh', 14)} Ver modelos disponibles</button><span class="small muted" id="alr"></span></div>
          <div id="amw">
            <input id="amf" placeholder="Filtrar modelos (ej: flash, mini, sonnet, gratis)…" hidden>
            <label class="f">Modelo principal<select id="am"></select></label>
            <label class="f" id="amo-w" hidden>Nombre del modelo<input id="amo" placeholder="nombre exacto del modelo"></label>
            <label class="f">Modelo de respaldo <small class="muted">(se usa solo si el principal falla o está saturado)</small><select id="af"></select></label>
            <div class="small muted" id="amc"></div>
          </div>
          <label class="check"><input type="checkbox" id="aen" ${s.ai_enabled !== false ? 'checked' : ''}> Inteligencia artificial activada</label>
          <div class="section-t mt-s">Quién puede usarla <small class="muted">(el administrador siempre puede)</small></div>
          <div class="row wrap"><label class="check"><input type="checkbox" data-role="tecnico" ${(s.ai_roles || []).includes('tecnico') ? 'checked' : ''}> Técnicos</label><label class="check"><input type="checkbox" data-role="mostrador" ${(s.ai_roles || []).includes('mostrador') ? 'checked' : ''}> Mostrador</label></div>
          <p class="small muted" style="margin:0">Cada usuario solo puede consultar lo que su rol permite. Por ejemplo, un técnico no puede preguntarle por la caja ni las ganancias.</p>
          <label class="check"><input type="checkbox" id="aph" ${s.ai_photos !== false ? 'checked' : ''}> Enviar las fotos de la orden al pedir un diagnóstico</label>
          </form>
          <div class="row mt"><button class="btn primary" id="sv">${icon('check')} Guardar</button><button class="btn" id="at">${icon('sparkle')} Probar conexión</button><span class="small muted" id="atr"></span></div></div></div>
        <div class="card"><div class="card-h"><h3>Instrucciones para el asistente</h3></div><div class="card-b">
          <p class="small muted" style="margin-top:0">Contale cómo trabajás: el asistente lo va a tener en cuenta en cada respuesta.</p>
          <textarea id="ain" style="min-height:150px" placeholder="Ej:&#10;- Trabajamos solo Android: Samsung, Motorola y Xiaomi.&#10;- Los módulos los compramos a Distribuidora X; preferimos OLED antes que Incell.&#10;- Garantía de 90 días en módulos y 30 en baterías. No cubre golpes ni humedad.&#10;- Horario: lunes a viernes de 10 a 19 y sábados de 10 a 14.&#10;- Tono cercano, con emojis moderados.">${esc(s.ai_instructions || '')}</textarea></div></div>
      </div><div class="stack">
        <div class="card"><div class="card-h"><h3>Cómo obtener la clave</h3></div><div class="card-b small" id="ahelp">${help(provider)}</div></div>
        <div class="card"><div class="card-h"><h3>Privacidad</h3></div><div class="card-b small" style="line-height:1.7">
          <p style="margin-top:0">El asistente solo puede <b>leer</b> datos: no modifica órdenes, stock ni caja sin que vos toques un botón.</p>
          <p><b>Nunca se envían a la empresa de IA</b> los teléfonos, emails, DNI, direcciones ni claves de desbloqueo de tus clientes.</p>
          <p class="muted" style="margin-bottom:0">La clave se guarda cifrada en esta instalación. Algunas empresas pueden usar las consultas de los planes gratis para mejorar sus productos: revisá sus condiciones.</p></div></div>
        <div class="card"><div class="card-h"><h3>Uso este mes</h3><span class="small muted">Hoy: ${fmt(u.today.consultas)} consultas</span></div><div class="card-b">
          <div class="grid g2"><div><div class="small muted">Consultas a la IA</div><div class="kpi-v" style="font-size:22px;font-weight:700">${fmt(u.month.consultas)}</div></div><div><div class="small muted">Tokens (entrada / salida)</div><div style="font-size:15px;font-weight:600;margin-top:4px">${fmt(u.month.tokens_in)} / ${fmt(u.month.tokens_out)}</div></div></div>
          ${u.byFeature.length ? `<div class="list mt">${u.byFeature.map((f) => `<div class="li"><div class="grow">${esc(FEAT[f.feature] || f.feature)}</div><b>${fmt(f.n)}</b></div>`).join('')}</div>` : '<p class="small muted">Todavía no se usó este mes.</p>'}
          ${u.byUser.length ? `<div class="small muted mt">Por usuario: ${u.byUser.map((x) => `${esc(x.name)} (${fmt(x.n)})`).join(' · ')}</div>` : ''}</div></div>
        ${u.errors?.length ? `<div class="card"><div class="card-h"><h3>Últimos errores de la IA</h3></div><div class="list">${u.errors.map((e) => `<div class="li"><div class="grow"><div class="t1 small">${esc(e.error)}</div><div class="t2">${fdatetime(e.created_at)} · ${esc(e.provider || '')} ${esc(e.model || '')} · ${esc(FEAT[e.feature] || e.feature || '')}</div></div></div>`).join('')}</div></div>` : ''}
      </div></div>`;
      const caps = (m) => [m.vision ? '👁 ve fotos' : '', m.tools ? '🔧 consulta tus datos' : '', m.free ? 'gratis' : ''].filter(Boolean).join(' · ');
      const optList = (sel, { withNone } = {}) => {
        const t = $('#amf').value.trim().toLowerCase();
        const list = models.filter((m) => !t || `${m.id} ${m.label}`.toLowerCase().includes(t) || m.id === sel);
        if (sel && !models.some((m) => m.id === sel)) list.unshift({ id: sel, label: `${sel} (actual)` });
        return (withNone ? `<option value="">Sin respaldo</option>` : '') + list.map((m) => `<option value="${esc(m.id)}" ${m.id === sel ? 'selected' : ''}>${esc(m.label)}${m.label !== m.id ? ` — ${esc(m.id)}` : ''}${caps(m) ? ` · ${caps(m)}` : ''}</option>`).join('')
          + (withNone ? '' : `<option value="__otro">Otro (escribir el nombre)…</option>`);
      };
      const drawCaps = () => {
        const m = models.find((x) => x.id === $('#am').value);
        $('#amc').innerHTML = m ? `${caps(m) || 'Solo texto'}${m.tools === false ? ' · <span class="danger-t">Este modelo no puede consultar los datos del sistema: el chat responde solo con conocimiento general.</span>' : ''}${m.vision === false ? ' · <span class="warn-t">No analiza fotos.</span>' : ''}` : '';
      };
      const drawModels = (selMain = s.ai_model, selFb = s.ai_fallback_model) => {
        $('#amf').hidden = models.length < 15;
        $('#am').innerHTML = optList(selMain); $('#af').innerHTML = optList(selFb, { withNone: true });
        if (!selMain && models[0]) $('#am').value = models[0].id;
        $('#amo-w').hidden = $('#am').value !== '__otro'; drawCaps();
      };
      const loadModels = async (key) => {
        $('#alr').textContent = 'Buscando modelos…';
        try {
          const r = await api.post('/ai/models', { provider, ...(key ? { key } : {}) });
          models = r.models; loadedFor = provider;
          const keep = models.some((m) => m.id === s.ai_model) && provider === s.ai_provider;
          drawModels(keep ? s.ai_model : models[0]?.id, provider === s.ai_provider ? s.ai_fallback_model : '');
          $('#alr').innerHTML = `<span style="color:var(--ok)">${icon('check', 13)} ${models.length} modelos de ${esc(PROV[provider].short)}</span>`;
        } catch (e) { $('#alr').innerHTML = `<span style="color:var(--danger)">${esc(e.message)}</span>`; }
      };
      const setProvider = (p) => {
        if (p === provider) return;
        provider = p; $('#apv').value = p; models = []; loadedFor = null;
        if ($('#akh')) $('#akh').textContent = PROV[p].keyHint; $('#ahelp').innerHTML = help(p);
        drawModels(p === s.ai_provider ? s.ai_model : '', p === s.ai_provider ? s.ai_fallback_model : '');
      };
      drawModels();
      $('#apv').onchange = () => { setProvider($('#apv').value); const k = $('#ak')?.value.trim(); if (k || (provider === s.ai_provider && hasKey)) loadModels(k); };
      $('#amf').oninput = () => drawModels($('#am').value, $('#af').value);
      $('#am').onchange = () => { $('#amo-w').hidden = $('#am').value !== '__otro'; drawCaps(); };
      $('#alm').onclick = () => loadModels($('#ak')?.value.trim());
      if ($('#ak')) $('#ak').oninput = debounce(() => { const k = $('#ak').value.trim(); if (k.length < 20) return; const d = detect(k); if (d) setProvider(d); loadModels(k); }, 500);
      if (hasKey) loadModels();
      const collect = () => {
        const model = $('#am').value === '__otro' ? $('#amo').value.trim() : $('#am').value;
        const info = models.find((m) => m.id === model);
        const d = { ai_provider: provider, ai_enabled: $('#aen').checked, ai_photos: $('#aph').checked, ai_instructions: $('#ain').value,
          ai_roles: $$('[data-role]').filter((x) => x.checked).map((x) => x.dataset.role),
          ai_model: model, ai_fallback_model: $('#af').value === model ? '' : $('#af').value,
          ai_model_caps: info ? { model, vision: !!info.vision, tools: !!info.tools } : null };
        const k = $('#ak')?.value.trim(); if (k) d.ai_api_key = k;
        if (provider !== s.ai_provider && !k && !s.ai_key_env) throw new Error('Pegá la clave de API de la empresa elegida');
        if (!d.ai_model) throw new Error('Elegí el modelo (tocá “Ver modelos disponibles”)');
        return d;
      };
      const save = async () => { await api.put('/settings', collect()); s = await api.get('/settings'); await refreshMe(); };
      $('#sv').onclick = async () => { try { await save(); toast('Configuración de IA guardada'); views.ia(); } catch (e) { fail(e); } };
      if ($('#akx')) $('#akx').onclick = async () => { try { await api.put('/settings', { ai_api_key: '' }); s = await api.get('/settings'); await refreshMe(); toast('Clave borrada'); views.ia(); } catch (e) { fail(e); } };
      $('#at').onclick = async (e) => {
        const b = e.currentTarget; b.disabled = true; $('#atr').textContent = 'Probando…';
        try { await save(); const r = await api.post('/ai/test'); $('#atr').innerHTML = `<span style="color:var(--ok)">${icon('check', 14)} Conectado con ${esc(r.provider)} · ${esc(r.model)}${r.fallback_used ? ' (respaldo)' : ''} (${(r.ms / 1000).toFixed(1)} s)</span>`; toast('¡IA conectada!'); }
        catch (err) { $('#atr').innerHTML = `<span style="color:var(--danger)">${esc(err.message)}</span>`; }
        finally { b.disabled = false; }
      };
    },
    async respaldos() {
      const list = await api.get('/backups');
      const fmtBk = (s) => { const d = new Date(s); return Number.isNaN(d.getTime()) ? fdatetime(String(s).replace('T', ' ')) : d.toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
      const tag = (b) => b.full ? '<span class="badge violet">Completo + fotos</span>' : b.premigration ? '<span class="badge warn">Pre-migración</span>' : b.prerestore ? '<span class="badge warn">Pre-restauración</span>' : '';
      $('#sc').innerHTML = `<div class="grid g2"><div class="card"><div class="card-h" style="flex-wrap:wrap;gap:8px"><h3>Copias de seguridad</h3><div class="row wrap" style="gap:6px"><button class="btn sm" id="bk">${icon('db', 14)} Solo base (.db)</button><button class="btn sm primary" id="bkf">${icon('download', 14)} Completo + fotos (.zip)</button></div></div>
      <div class="list" style="max-height:520px;overflow:auto">${list.length ? list.map((b) => `<div class="li"><div class="dev-ic">${icon('db')}</div><div class="grow"><div class="t1">${esc(b.name)} ${tag(b)}</div><div class="t2">${esc(fmtBk(b.created_at))} · ${(b.size / 1024 / 1024).toFixed(2)} MB</div></div>
        <div class="row" style="gap:4px"><a class="btn sm" href="/api/backups/${encodeURIComponent(b.name)}">${icon('download', 14)}</a><button class="btn sm ghost" data-rs="${esc(b.name)}" title="Restaurar esta copia">${icon('refresh', 14)} Restaurar</button></div></div>`).join('') : empty('Todavía no hay copias', 'db')}</div></div>
      <div class="stack">
        <div class="card"><div class="card-h"><h3>Restaurar desde un archivo</h3></div><div class="card-b small" style="line-height:1.7">
          <p style="margin-top:0">Subí una copia <code>.db</code> o un respaldo completo <code>.zip</code> descargado antes. Antes de reemplazar nada, el sistema valida el archivo y guarda automáticamente una copia de resguardo (<code>prerestauracion</code>) de tu base actual.</p>
          <div class="row wrap mt-s" style="gap:8px"><label class="btn primary">${icon('upload', 15)} Elegir archivo (.db o .zip)<input type="file" id="bkup" accept=".db,.zip" hidden></label><span id="bkst" class="muted"></span></div>
        </div></div>
        <div class="card"><div class="card-h"><h3>Cómo funcionan</h3></div><div class="card-b small" style="line-height:1.7">
          <p style="margin-top:0">El sistema hace <b>una copia automática por día</b> de la base de datos y guarda las últimas 30. Las copias <b>Completo + fotos (.zip)</b> incluyen también todas las fotos de órdenes y equipos.</p>
          <p>Para tener una copia fuera de la PC, configurá la carpeta de respaldos dentro de <b>Google Drive para escritorio</b> o OneDrive (ver LEEME, sección “Respaldos”).</p>
          <p class="muted" style="margin-bottom:0">Si restaurás una copia tomada en otra PC, las claves cifradas (IA / email) se vuelven a pegar desde su pestaña.</p></div></div>
      </div></div>`;
      const finishRestore = (r) => {
        toast(`Respaldo restaurado (${r.stats.orders} órdenes, ${r.stats.customers} clientes${r.photos_restored ? `, ${r.photos_restored} foto(s)` : ''}). Resguardo previo: ${r.safety_backup}`);
        setTimeout(() => location.reload(), 1200);
      };
      $('#bk').onclick = async () => { try { const r = await api.post('/backups', { full: false }); toast(`Copia creada: ${r.name}`); views.respaldos(); } catch (e) { fail(e); } };
      $('#bkf').onclick = async () => { const b = $('#bkf'); b.disabled = true; try { const r = await api.post('/backups', { full: true }); toast(`Copia completa creada: ${r.name}`); views.respaldos(); } catch (e) { fail(e); } finally { b.disabled = false; } };
      $$('[data-rs]').forEach((b) => b.onclick = async () => {
        const name = b.dataset.rs;
        if (!await confirmBox(`¿Restaurar la copia <b>${esc(name)}</b>? Se reemplazará la base actual (se crea antes una copia de resguardo automática).`, { ok: 'Restaurar ahora', danger: true })) return;
        try { finishRestore(await api.post('/backups/restore', { name })); } catch (e) { fail(e); }
      });
      $('#bkup').onchange = async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        if (!await confirmBox(`¿Restaurar el archivo <b>${esc(file.name)}</b> (${(file.size / 1024 / 1024).toFixed(2)} MB)? Se valida antes de aplicarlo y se crea un resguardo automático de tu base actual.`, { ok: 'Subir y restaurar', danger: true })) return;
        $('#bkst').textContent = 'Validando y restaurando…';
        try {
          const res = await fetch('/api/backups/restore-upload', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file, credentials: 'same-origin' });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
          finishRestore(data);
        } catch (err) { $('#bkst').textContent = ''; fail(err); }
      };
    },
  };
  $$('.tabs a').forEach((a) => a.onclick = () => { tab = a.dataset.t; $$('.tabs a').forEach((x) => x.classList.toggle('on', x === a)); views[tab](); });
  await views[tab]();
}
