// Asistente de IA (Gemini, ChatGPT, Claude u OpenRouter): panel de chat, diagnóstico asistido y mejora de mensajes
import { state, can, api, $, $$, esc, icon, toast, fail, modal, money, copyText, resizeImage, openWhatsApp, loading, badge } from './lib.js';

const KEY = 'ct_ai_chat_v1';
let chat = []; let busy = false; let ctxOrder = null; let image = null; let ctrl = null; let convo = 0; let owner = null;
let live = { text: '', status: '' };
// El servidor corta la consulta a los 85 s; este es un margen por si se pierde la conexión (celular bloqueado, wifi, túnel)
const CLIENT_TIMEOUT_MS = 120000;
const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify({ uid: owner, chat: chat.slice(-40) })); } catch { /* sin espacio */ } };
function ensureOwner() {
  const uid = state.user?.id ?? null;
  if (owner === uid && owner !== null) return;
  owner = uid; chat = []; ctxOrder = null; image = null; live = { text: '', status: '' };
  try {
    const d = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    if (d && d.uid === uid && Array.isArray(d.chat)) chat = d.chat;
  } catch { chat = []; }
}
export function resetAssistant() {
  convo++; ctrl?.abort('stop'); ctrl = null;
  chat = []; image = null; ctxOrder = null; owner = null; busy = false; live = { text: '', status: '' };
  try { sessionStorage.removeItem(KEY); } catch { /* nada */ }
  $('#aip')?.remove();
  document.body.classList.remove('ai-open');
}

export const aiOn = () => !!state.ai?.allowed;
const TOOL_NAMES = {
  resumen_taller: 'panel del taller', buscar_ordenes: 'órdenes', ver_orden: 'detalle de orden', reparaciones_similares: 'reparaciones anteriores',
  estadisticas_reparaciones: 'estadísticas', buscar_clientes: 'clientes', consultar_precios: 'lista de precios', consultar_stock: 'stock',
  sugerir_compras: 'reposición de stock', finanzas: 'finanzas', caja: 'caja', cuentas_corrientes: 'cuentas corrientes', garantias: 'garantías',
  turnos: 'agenda', proveedores_y_compras: 'proveedores', preparar_whatsapp: 'WhatsApp', consulta_sql: 'base de datos',
};

// ---------- Markdown seguro (se escapa todo y se habilita un subconjunto) ----------
function inline(s) {
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (m, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  return s
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,;:!?]|$)/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, u) => (u.startsWith('#/') ? `<a href="${u}" data-nav-ai>${t}</a>` : /^https?:\/\//.test(u) ? `<a href="${u}" target="_blank" rel="noopener">${t}</a>` : t))
    .replace(/\u0000(\d+)\u0000/g, (m, i) => `<code>${codes[Number(i)]}</code>`);
}
export function md(src) {
  const lines = esc(src).replace(/\r/g, '').split('\n');
  const out = []; let list = null; let para = [];
  const flushP = () => { if (para.length) { out.push(`<p>${inline(para.join('<br>'))}</p>`); para = []; } };
  const flushL = () => { if (list) { out.push(`<${list.t}>${list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${list.t}>`); list = null; } };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^```/.test(l)) { flushP(); flushL(); const buf = []; i++; while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]); out.push(`<pre><code>${buf.join('\n')}</code></pre>`); continue; }
    if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] || '')) {
      flushP(); flushL();
      const row = (x) => x.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = row(l); i += 2; const body = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) body.push(row(lines[i++]));
      i--;
      out.push(`<div class="tbl-wrap"><table class="t"><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    const h = l.match(/^#{1,4}\s+(.*)/);
    if (h) { flushP(); flushL(); out.push(`<h4>${inline(h[1])}</h4>`); continue; }
    const li = l.match(/^\s*(?:[-*•]|(\d+)[.)])\s+(.*)/);
    if (li) { flushP(); const t = li[1] ? 'ol' : 'ul'; if (!list || list.t !== t) { flushL(); list = { t, items: [] }; } list.items.push(li[2]); continue; }
    if (!l.trim()) { flushP(); flushL(); continue; }
    if (list && /^\s{2,}/.test(l)) { list.items[list.items.length - 1] += '<br>' + l.trim(); continue; }
    flushL(); para.push(l);
  }
  flushP(); flushL();
  return out.join('');
}

// ---------- Panel ----------
function suggestions() {
  const s = [];
  if (can('orders')) s.push(['📋', 'Resumen del día: ¿qué tengo pendiente, qué está atrasado y qué priorizo?']);
  if (can('finance')) s.push(['📈', '¿Cómo viene el mes comparado con el anterior?']);
  if (can('stock.view')) s.push(['📦', '¿Qué repuestos y accesorios tengo que comprar? Agrupalo por proveedor.']);
  if (can('accounts')) s.push(['💸', '¿Quiénes me deben plata en cuenta corriente?']);
  if (can('orders')) s.push(['🔧', 'Un Samsung A32 no carga y se calienta: ¿qué reviso primero?']);
  s.push(['💡', 'Dame 5 ideas concretas para conseguir más clientes este mes.']);
  return s;
}
function panel() {
  let p = $('#aip');
  if (p) return p;
  p = document.createElement('aside');
  p.id = 'aip'; p.className = 'ai-panel';
  p.innerHTML = `<div class="ai-h"><div class="ai-logo">${icon('sparkle')}</div><div class="grow"><b>Asistente CharTech</b><small>Con ${esc(state.ai?.provider_label || 'IA')}</small></div>
      <button class="btn ghost icon" id="ai-new" title="Nueva conversación">${icon('refresh')}</button><button class="btn ghost icon" id="ai-x" title="Cerrar (Esc)">${icon('x')}</button></div>
    <div class="ai-body" id="aib"></div>
    <div class="ai-foot"><div id="ai-ctx"></div><div id="ai-imgp"></div>
      <div class="ai-input"><label class="btn ghost icon" title="Adjuntar foto (placa, pantalla, lista de precios…)">${icon('camera')}<input type="file" accept="image/*" hidden id="ai-img"></label>
        <textarea id="ai-t" rows="1" placeholder="Preguntá lo que quieras…"></textarea>
        <button class="btn primary icon" id="ai-send" title="Enviar (Enter)">${icon('send')}</button></div>
      <div class="ai-note">La IA puede equivocarse: verificá precios y montos importantes antes de usarlos.</div></div>`;
  document.body.appendChild(p);
  const ta = $('#ai-t', p);
  ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(160, ta.scrollHeight) + 'px'; });
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
  $('#ai-send', p).onclick = () => (busy ? ctrl?.abort('stop') : send());
  $('#ai-x', p).onclick = closeAssistant;
  $('#ai-new', p).onclick = () => { convo++; ctrl?.abort('stop'); chat = []; live = { text: '', status: '' }; save(); image = null; draw(); };
  $('#ai-img', p).onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { image = await resizeImage(f, 1600); drawImg(); } catch { toast('No se pudo leer la imagen', 'err'); } };
  p.addEventListener('click', (e) => {
    const a = e.target.closest('[data-nav-ai]'); if (a && matchMedia('(max-width: 900px)').matches) closeAssistant();
    if (e.target.closest('[data-ai-stop]')) { ctrl?.abort('stop'); return; }
    const sug = e.target.closest('[data-sug]'); if (sug) send(sug.dataset.sug);
    const cp = e.target.closest('[data-copy]'); if (cp) copyText(chat[Number(cp.dataset.copy)]?.text || '');
    const wa = e.target.closest('[data-wa]'); if (wa) { const [mi, ai] = wa.dataset.wa.split(':').map(Number); const act = chat[mi]?.actions?.[ai]; if (act) openWhatsApp(async () => act.url); }
  });
  return p;
}
function drawImg() {
  const el = $('#ai-imgp'); if (!el) return;
  el.innerHTML = image ? `<div class="ai-chip"><img src="${image}" alt="">Foto adjunta<button class="btn ghost icon sm" id="ai-imgx">${icon('x', 14)}</button></div>` : '';
  if (image) $('#ai-imgx').onclick = () => { image = null; drawImg(); };
}
function drawCtx() {
  const el = $('#ai-ctx'); if (!el) return;
  el.innerHTML = ctxOrder ? `<div class="ai-chip">${icon('wrench', 14)}Hablando de la orden <b>${esc(ctxOrder.code)}</b><button class="btn ghost icon sm" id="ai-ctxx" title="Quitar">${icon('x', 14)}</button></div>` : '';
  if (ctxOrder) $('#ai-ctxx').onclick = () => { ctxOrder = null; drawCtx(); };
}
function draw() {
  const body = $('#aib'); if (!body) return;
  if (!chat.length) {
    body.innerHTML = `<div class="ai-welcome"><div class="ai-logo big">${icon('sparkle', 26)}</div><h3>¡Hola, ${esc(state.user.name.split(' ')[0])}!</h3>
      <p>Consultá órdenes, stock, precios, caja y finanzas, pedí ayuda con un diagnóstico o ideas para el negocio. Respondo con los datos reales del sistema.</p>
      <div class="ai-sugs">${suggestions().map(([e, t]) => `<button data-sug="${esc(t)}"><span>${e}</span>${esc(t)}</button>`).join('')}</div></div>`;
  } else {
    body.innerHTML = chat.map((m, i) => m.role === 'user'
      ? `<div class="ai-msg u"><div class="bub">${m.img ? `<div class="small muted">${icon('camera', 13)} foto adjunta</div>` : ''}${esc(m.text).replace(/\n/g, '<br>')}</div></div>`
      : `<div class="ai-msg a${m.error ? ' err' : ''}"><div class="bub">${m.error ? `${icon('alert', 16)} ${esc(m.text)}` : md(m.text)}
          ${m.actions?.length ? `<div class="ai-acts">${m.actions.map((a, j) => `<button class="btn wa sm" data-wa="${i}:${j}">${icon('wa', 15)} ${esc(a.label)}</button>`).join('')}</div>` : ''}
          <div class="ai-meta">${m.tools?.length ? `<span>${icon('db', 12)} Consultó: ${esc(m.tools.map((t) => TOOL_NAMES[t] || t).join(', '))}</span>` : '<span></span>'}${m.error ? '' : `<button class="btn ghost sm" data-copy="${i}">${icon('copy', 13)} Copiar</button>`}</div></div></div>`).join('')
      + (busy ? (live.text
        ? `<div class="ai-msg a"><div class="bub">${md(live.text)}<div class="mt-s"><button class="btn ghost sm" data-ai-stop>Detener</button></div></div></div>`
        : `<div class="ai-msg a"><div class="bub ai-typing"><span></span><span></span><span></span> ${esc(live.status || 'Pensando…')} <button class="btn ghost sm" data-ai-stop>Detener</button></div></div>`) : '');
  }
  body.scrollTop = body.scrollHeight;
  const b = $('#ai-send'); if (b) { b.innerHTML = icon(busy ? 'x' : 'send'); b.title = busy ? 'Detener' : 'Enviar (Enter)'; b.disabled = false; }
}
let raf = 0;
const redraw = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };
async function send(text) {
  ensureOwner();
  const ta = $('#ai-t');
  const t = String(text ?? ta.value).trim();
  if (!t || busy) return;
  ta.value = ''; ta.style.height = 'auto';
  chat.push({ role: 'user', text: t, img: !!image });
  const img = image; image = null; drawImg();
  busy = true; live = { text: '', status: 'Pensando…' }; draw(); save();
  ctrl = new AbortController();
  const c = ctrl; const my = convo;
  const timer = setTimeout(() => c.abort('timeout'), CLIENT_TIMEOUT_MS);
  const payload = { messages: chat.filter((m) => !m.error).map((m) => ({ role: m.role, text: m.text })), order_id: ctxOrder?.id, image: img || undefined };
  try {
    const res = await fetch('/api/ai/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(payload), credentials: 'same-origin', signal: c.signal,
    });
    if (res.status === 401) {
      const d = await res.json().catch(() => ({}));
      const msg = d.error || 'Sesión expirada. Volvé a ingresar.';
      dispatchEvent(new CustomEvent('ct:session-ended', { detail: msg }));
      throw new Error(msg);
    }
    if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error || `Error ${res.status}`); }
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('text/event-stream') || !res.body) {
      const r = await res.json();
      if (my === convo) chat.push({ role: 'assistant', text: r.reply, tools: r.tools, actions: r.actions });
    } else {
      const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = ''; let done = null; let streamErr = null;
      const handle = (ev) => {
        if (my !== convo) return;
        if (ev.type === 'status') { live.status = ev.text || 'Pensando…'; redraw(); }
        else if (ev.type === 'delta') { live.text += ev.text || ''; redraw(); }
        else if (ev.type === 'reset') { live.text = ''; redraw(); }
        else if (ev.type === 'done') done = ev;
        else if (ev.type === 'error') streamErr = ev.message || 'Error en la consulta';
      };
      for (;;) {
        const { value, done: end } = await reader.read(); if (end) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (line.startsWith('data:')) { try { handle(JSON.parse(line.slice(5).trim())); } catch { /* ignorar */ } }
        }
      }
      if (my === convo) {
        if (streamErr) chat.push({ role: 'assistant', text: streamErr, error: true });
        else if (done) chat.push({ role: 'assistant', text: done.reply, tools: done.tools, actions: done.actions });
        else if (live.text) chat.push({ role: 'assistant', text: live.text });
        else chat.push({ role: 'assistant', text: 'Se cortó la respuesta. Probá de nuevo.', error: true });
      }
    }
  } catch (e) {
    if (my !== convo) return; // se empezó una conversación nueva o se cerró sesión
    const msg = !c.signal.aborted ? (e.message === 'Failed to fetch' || /network|load failed/i.test(e.message) ? 'Se cortó la conexión con CharTech. Revisá internet y probá de nuevo.' : e.message)
      : c.signal.reason === 'stop' ? 'Consulta detenida.'
        : 'La IA no respondió a tiempo. Probá de nuevo, con una pregunta más concreta, o elegí un modelo más rápido en Configuración → Inteligencia artificial.';
    chat.push({ role: 'assistant', text: msg, error: true });
  } finally { clearTimeout(timer); if (ctrl === c) ctrl = null; live = { text: '', status: '' }; busy = false; save(); draw(); }
}
export function openAssistant({ prompt, order, fresh = false } = {}) {
  if (!aiOn()) { toast(state.user?.role === 'admin' ? 'Primero configurá la IA en Configuración → Inteligencia artificial' : 'El asistente de IA no está habilitado para tu usuario', 'err'); return; }
  ensureOwner();
  const p = panel();
  if (fresh) { convo++; ctrl?.abort('stop'); chat = []; live = { text: '', status: '' }; }
  if (order !== undefined) ctxOrder = order ? { id: order.id, code: order.code } : null;
  p.classList.add('open'); document.body.classList.add('ai-open');
  drawCtx(); drawImg(); draw();
  if (prompt) send(prompt); else setTimeout(() => $('#ai-t')?.focus(), 60);
}
export function closeAssistant() { $('#aip')?.classList.remove('open'); document.body.classList.remove('ai-open'); }
export const toggleAssistant = () => ($('#aip')?.classList.contains('open') ? closeAssistant() : openAssistant());

// Botón de la barra superior (se actualiza al cambiar la configuración)
export function aiTopButton() {
  if (aiOn()) return `<button class="btn ai-btn" id="aibtn" title="Asistente de IA (Ctrl+J)">${icon('sparkle')}<span class="hide-m">Asistente IA</span></button>`;
  if (state.user?.role === 'admin' && !state.ai?.ready) return `<a class="btn ghost ai-btn off" id="aibtn" href="#/config?tab=ia" title="Conectar la IA">${icon('sparkle')}<span class="hide-m">Activar IA</span></a>`;
  return '<span id="aibtn" hidden></span>';
}
export function bindAiTop() {
  const b = $('#aibtn'); if (b && b.tagName === 'BUTTON') b.onclick = toggleAssistant;
}
export function refreshAiTop() {
  const b = $('#aibtn'); if (!b) return;
  b.outerHTML = aiTopButton(); bindAiTop();
  if (!aiOn()) closeAssistant();
}
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j' && state.user) { e.preventDefault(); toggleAssistant(); }
  if (e.key === 'Escape' && $('#aip.open') && !$('.modal-bg')) closeAssistant();
});

// ---------- Mejorar mensaje (composer) ----------
const STYLES = [['amable', 'Más amable'], ['corto', 'Más corto'], ['formal', 'Formal'], ['corregir', 'Corregir'], ['vender', '+ Ofrecer accesorio']];
export function rewriteBar(getTa) {
  if (!aiOn()) return { html: '', bind: () => {} };
  return {
    html: `<div class="ai-rw mt-s"><span class="small muted">${icon('sparkle', 14)} Mejorar con IA:</span>${STYLES.map(([k, l]) => `<button type="button" class="btn sm" data-rw="${k}">${l}</button>`).join('')}<button type="button" class="btn sm ghost" data-rw-undo hidden>${icon('back', 14)} Deshacer</button></div>`,
    bind(root) {
      let prev = null;
      $$('[data-rw]', root).forEach((b) => b.onclick = async () => {
        const ta = getTa(); if (!ta.value.trim()) return;
        const all = $$('[data-rw]', root); all.forEach((x) => (x.disabled = true));
        const old = b.innerHTML; b.innerHTML = `${icon('refresh', 14)} Escribiendo…`;
        try { const r = await api.post('/ai/rewrite', { text: ta.value, style: b.dataset.rw }); prev = ta.value; ta.value = r.text; $('[data-rw-undo]', root).hidden = false; }
        catch (e) { fail(e); } finally { b.innerHTML = old; all.forEach((x) => (x.disabled = false)); }
      });
      $('[data-rw-undo]', root).onclick = (e) => { if (prev !== null) { getTa().value = prev; prev = null; e.currentTarget.hidden = true; } };
    },
  };
}

// ---------- Diagnóstico asistido ----------
const PROB = { alta: ['Alta', '#DC2626'], media: ['Media', '#D97706'], baja: ['Baja', '#71717A'] };
export function aiDiagnose(o, refresh) {
  if (!aiOn()) return openAssistant();
  const m = modal({ title: `${icon('sparkle')} Diagnóstico con IA · ${esc(o.code)}`, size: 'wide', body: `
    <div class="notice mb">${icon('sparkle')}<div>La IA analiza la falla, el checklist, los daños${o.photos?.length ? `, las fotos (${Math.min(4, o.photos.length)})` : ''}, las reparaciones parecidas que ya hiciste y tu lista de precios. Es una ayuda: la decisión final es tuya.</div></div>
    <label class="f">¿Mediciones o pruebas que ya hiciste? <small>(opcional, mejora mucho el resultado)</small><textarea id="dg-n" style="min-height:70px" placeholder="Ej: consume 0,8 A fijo en fuente sin encender, el pin de carga está limpio, probé con otra batería y sigue igual…"></textarea></label>
    <div id="dg-r"></div>`,
  actions: [{ label: 'Cerrar' }, { label: `${icon('sparkle')} Analizar`, cls: 'primary', onClick: async (el) => { await run(el); return false; } }] });
  const run = async (el) => {
    $('#dg-r', el).innerHTML = `<div class="ai-wait">${loading()}<div class="muted small">Analizando la orden… puede tardar unos segundos.</div></div>`;
    try { const d = await api.post(`/ai/orders/${o.id}/diagnose`, { notes: $('#dg-n', el).value }); show(el, d); }
    catch (e) { $('#dg-r', el).innerHTML = `<div class="err-box">${esc(e.message)}</div>`; }
  };
  const show = (el, d) => {
    const L = (arr, f) => (arr.length ? `<ul class="ai-ul">${arr.map(f).join('')}</ul>` : '<div class="muted small">—</div>');
    $('#dg-r', el).innerHTML = `<div class="ai-diag">
      <div class="ai-res">${icon('sparkle')}<div>${esc(d.resumen)}</div></div>
      <div class="grid g2 mt">
        <div><div class="section-t">Causas probables</div>${L(d.causas, (c) => `<li>${badge(...(PROB[c.probabilidad] || PROB.media))} <b>${esc(c.causa)}</b>${c.por_que ? `<div class="small muted">${esc(c.por_que)}</div>` : ''}</li>`)}</div>
        <div><div class="section-t">Pruebas para confirmar</div>${L(d.pruebas, (p) => `<li>${esc(p)}</li>`)}</div>
      </div>
      ${d.servicios.length || d.servicio_sin_precio ? `<div class="section-t mt">Trabajos sugeridos (de tu lista de precios)</div><div class="list ai-box">${d.servicios.map((s, i) => `<div class="li"><div class="grow"><div class="t1">${esc(s.servicio)}${s.variante ? ` · ${esc(s.variante)}` : ''}</div><div class="t2">${esc(s.motivo)}${s.repuesto_vinculado ? ` · repuesto: ${esc(s.repuesto_vinculado.nombre)} (stock ${s.repuesto_vinculado.stock})` : ''}</div></div><b class="num">${money(s.precio)}</b>${o.status_kind === 'delivered' || o.status_kind === 'cancelled' ? '' : `<button class="btn sm" data-addsv="${i}">${icon('plus', 14)} Agregar</button>`}</div>`).join('')}
        ${d.servicio_sin_precio ? `<div class="li"><div class="grow"><div class="t1">${esc(d.servicio_sin_precio)}</div><div class="t2">No está en tu lista de precios: cargalo como ítem libre</div></div></div>` : ''}</div>` : ''}
      ${d.repuestos.length ? `<div class="section-t mt">Repuestos en stock que podrían servir</div><div class="list ai-box">${d.repuestos.map((p) => `<div class="li"><div class="grow"><div class="t1">${esc(p.nombre)}</div><div class="t2">Stock ${p.stock}${p.ubicacion ? ` · ${esc(p.ubicacion)}` : ''} · ${esc(p.motivo)}</div></div></div>`).join('')}</div>` : ''}
      ${d.precauciones.length ? `<div class="notice warn mt">${icon('alert')}<div>${d.precauciones.map(esc).join('<br>')}</div></div>` : ''}
      ${d.observaciones_fotos ? `<div class="section-t mt">Lo que se ve en las fotos</div><p class="small" style="margin:0">${esc(d.observaciones_fotos)}</p>` : ''}
      <div class="grid g2 mt">
        <div class="ai-box pad"><div class="section-t">Para el cliente <small class="muted">(se ve en el seguimiento)</small></div><p class="small" id="dg-c">${esc(d.diagnostico_cliente)}</p><button class="btn sm primary" id="dg-uc">${icon('check', 14)} Usar como diagnóstico</button></div>
        <div class="ai-box pad"><div class="section-t">Nota técnica <small class="muted">(solo el equipo)</small></div><p class="small">${esc(d.nota_interna)}</p><button class="btn sm" id="dg-un">${icon('plus', 14)} Agregar a notas internas</button></div>
      </div></div>`;
    $$('[data-addsv]', el).forEach((b) => b.onclick = async () => {
      const s = d.servicios[Number(b.dataset.addsv)]; b.disabled = true;
      try {
        await api.post(`/orders/${o.id}/items`, { kind: 'servicio', description: s.servicio + (s.variante ? ` (${s.variante})` : ''), service_id: s.service_id, unit_price: s.precio });
        b.innerHTML = `${icon('check', 14)} Agregado`; toast('Trabajo agregado a la orden'); refresh?.();
      } catch (e) { b.disabled = false; fail(e); }
    });
    $('#dg-uc', el).onclick = async (e) => {
      const btn = e.currentTarget; btn.disabled = true;
      try { await api.put(`/orders/${o.id}`, { diagnosis: d.diagnostico_cliente }); btn.innerHTML = `${icon('check', 14)} Guardado`; toast('Diagnóstico guardado'); refresh?.(); } catch (err) { btn.disabled = false; fail(err); }
    };
    $('#dg-un', el).onclick = async (e) => {
      const btn = e.currentTarget; btn.disabled = true;
      try { const cur = (await api.get(`/orders/${o.id}`)).internal_notes || ''; await api.put(`/orders/${o.id}`, { internal_notes: (cur ? cur + '\n\n' : '') + `[IA] ${d.nota_interna}` }); btn.innerHTML = `${icon('check', 14)} Agregada`; toast('Nota agregada'); refresh?.(); } catch (err) { btn.disabled = false; fail(err); }
    };
  };
  return m;
}
