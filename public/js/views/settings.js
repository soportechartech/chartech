import { state, can, api, $, $$, esc, icon, fdatetime, toast, fail, modal, confirmBox, formData, opts, badge, empty, loading, pageHead } from '../lib.js';

const KINDS = [['open', 'En proceso'], ['budget', 'Presupuesto enviado'], ['waiting', 'En espera'], ['repair', 'En reparación (al aprobar presupuesto)'], ['ready', 'Listo para retirar'], ['delivered', 'Entregado (cierra la orden)'], ['cancelled', 'Sin reparación / cancelado']];
const VARS = '{cliente} {cliente_completo} {equipo} {codigo} {estado} {total} {saldo} {pagado} {items} {link} {negocio} {direccion} {horario} {telefono} {validez} {garantia}';
const refreshMe = async () => Object.assign(state, await api.get('/auth/me'));
const lines = (a) => (Array.isArray(a) ? a.join('\n') : a || '');
const toList = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);

export async function settings(el, _, query) {
  let tab = query.tab || 'negocio';
  el.innerHTML = pageHead('Configuración', 'Datos del negocio, mensajes, estados, usuarios y respaldos') + `<div class="tabs">${[['negocio', 'Negocio'], ['mensajes', 'Mensajes'], ['estados', 'Estados de reparación'], ['listas', 'Listas'], ['email', 'Email'], ['usuarios', 'Usuarios'], ['respaldos', 'Respaldos']].map(([k, l]) => `<a data-t="${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</div><div id="sc">${loading()}</div>`;
  let s = await api.get('/settings');
  const saveBtn = '<div class="mt"><button class="btn primary" id="sv">' + icon('check') + ' Guardar cambios</button></div>';
  const bindSave = (collect) => { $('#sv').onclick = async () => { try { await api.put('/settings', collect()); s = await api.get('/settings'); await refreshMe(); toast('Configuración guardada'); } catch (e) { fail(e); } }; };
  const views = {
    negocio() {
      $('#sc').innerHTML = `<div class="grid g2"><div class="card"><div class="card-h"><h3>Datos del negocio</h3></div><div class="card-b"><form class="fg c2" id="f">
        <label class="f">Nombre<input name="business_name" value="${esc(s.business_name)}"></label><label class="f">Bajada<input name="business_tagline" value="${esc(s.business_tagline)}"></label>
        <label class="f">Teléfono<input name="phone" value="${esc(s.phone)}"></label><label class="f">WhatsApp<input name="whatsapp" value="${esc(s.whatsapp)}"></label>
        <label class="f">Email<input name="email" value="${esc(s.email)}"></label><label class="f">Instagram<input name="instagram" value="${esc(s.instagram)}" placeholder="@chartech"></label>
        <label class="f">Dirección<input name="address" value="${esc(s.address)}"></label><label class="f">CUIT<input name="cuit" value="${esc(s.cuit)}"></label>
        <label class="f spanall">Horario de atención<input name="hours" value="${esc(s.hours)}"></label></form></div></div>
      <div class="stack"><div class="card"><div class="card-h"><h3>Reparaciones</h3></div><div class="card-b"><form class="fg c2" id="f2">
        <label class="f">Garantía por defecto (días)<input name="default_warranty_days" data-num value="${s.default_warranty_days}"><small>Si el servicio no define una propia</small></label>
        <label class="f">Validez del presupuesto (días)<input name="budget_validity_days" data-num value="${s.budget_validity_days}"></label>
        <label class="f">Código de país WhatsApp<input name="wa_country" value="${esc(s.wa_country)}"><small>549 = Argentina (celulares)</small></label><div></div>
        <label class="f spanall">Dirección pública (para el link de seguimiento)<input name="public_url" value="${esc(s.public_url)}" placeholder="https://chartech.tudominio.com"><small>Dejalo vacío mientras lo uses solo en el local. Para que tus clientes vean el seguimiento desde su casa, seguí la guía “Acceso desde internet” del LEEME.</small></label></form></div></div>
      <div class="card"><div class="card-h"><h3>Condiciones impresas en la orden</h3></div><div class="card-b"><textarea id="terms" style="min-height:170px">${esc(s.order_terms)}</textarea><div class="small muted mt-s">Una condición por línea. Podés usar {validez}.</div></div></div></div></div>${saveBtn}`;
      bindSave(() => ({ ...formData($('#f')), ...formData($('#f2')), order_terms: $('#terms').value }));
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
    listas() {
      const l = (k, label) => `<label class="f">${label}<textarea name="${k}" style="min-height:150px">${esc(lines(s[k]))}</textarea></label>`;
      $('#sc').innerHTML = `<div class="card"><div class="card-b"><div class="small muted mb">Un elemento por línea.</div><form class="fg c3" id="f">${l('checklist_items', 'Checklist de ingreso')}${l('payment_methods', 'Medios de pago')}${l('variants', 'Variantes / calidades de repuesto')}
        ${l('part_categories', 'Categorías de repuestos')}${l('accessory_categories', 'Categorías de accesorios')}${l('income_categories', 'Categorías de ingresos')}${l('expense_categories', 'Categorías de gastos')}</form></div></div>${saveBtn}`;
      bindSave(() => Object.fromEntries(Object.entries(formData($('#f'))).map(([k, v]) => [k, toList(v)])));
    },
    email() {
      $('#sc').innerHTML = `<div class="grid g2"><div class="card"><div class="card-h"><h3>Servidor de correo (SMTP)</h3>${s.email_ok ? '<span class="badge ok">Configurado</span>' : '<span class="badge warn">Sin configurar</span>'}</div><div class="card-b"><form class="fg c2" id="f">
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
    async respaldos() {
      const list = await api.get('/backups');
      $('#sc').innerHTML = `<div class="grid g2"><div class="card"><div class="card-h"><h3>Copias de seguridad</h3><button class="btn sm primary" id="bk">${icon('db')} Crear copia ahora</button></div><div class="list" style="max-height:480px;overflow:auto">${list.length ? list.map((b) => `<div class="li"><div class="dev-ic">${icon('db')}</div><div class="grow"><div class="t1">${esc(b.name)}</div><div class="t2">${fdatetime(b.created_at.replace('T', ' '))} · ${(b.size / 1024 / 1024).toFixed(2)} MB</div></div><a class="btn sm" href="/api/backups/${encodeURIComponent(b.name)}">${icon('download', 14)} Descargar</a></div>`).join('') : empty('Todavía no hay copias', 'db')}</div></div>
      <div class="card"><div class="card-h"><h3>Cómo funcionan</h3></div><div class="card-b small" style="line-height:1.7">
        <p style="margin-top:0">El sistema hace <b>una copia automática por día</b> (al iniciar y cada día a la madrugada) y guarda las últimas 30.</p>
        <p>Para tener una copia fuera de la PC, configurá la carpeta de respaldos dentro de <b>Google Drive para escritorio</b> o OneDrive (ver LEEME, sección “Respaldos”).</p>
        <p>Para restaurar: cerrá CharTech, reemplazá <code>data\\chartech.db</code> por la copia (renombrada a chartech.db) y volvé a abrirlo.</p>
        <p class="muted">Las fotos de las órdenes están en <code>data\\uploads</code>: copiá esa carpeta también cuando cambies de equipo.</p></div></div></div>`;
      $('#bk').onclick = async () => { try { const r = await api.post('/backups'); toast(`Copia creada: ${r.name}`); views.respaldos(); } catch (e) { fail(e); } };
    },
  };
  $$('.tabs a').forEach((a) => a.onclick = () => { tab = a.dataset.t; $$('.tabs a').forEach((x) => x.classList.toggle('on', x === a)); views[tab](); });
  await views[tab]();
}
