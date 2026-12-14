// Componentes reutilizables: checklist, diagrama de daños, patrón de desbloqueo, selector de precios
import { $, $$, esc, icon, money, api, qs, state, debounce } from '../lib.js';

export const CK_OPTS = [['ok', 'OK'], ['falla', 'Falla'], ['np', 'N/P']];
export function checklistWidget(el, value = {}, { items = state.settings.checklist_items || [], readonly = false, onChange } = {}) {
  const v = { ...value };
  const keys = [...new Set([...items, ...Object.keys(v)])];
  el.innerHTML = `<div class="cklist">${keys.map((k) => `<div class="ck" data-k="${esc(k)}"><span>${esc(k)}</span><div class="opts">${CK_OPTS.map(([o, l]) => `<button type="button" class="${o} ${v[k] === o ? 'on' : ''}" data-o="${o}" ${readonly ? 'disabled' : ''}>${l}</button>`).join('')}</div></div>`).join('')}</div>
  ${readonly ? '' : '<div class="small muted mt-s">OK = funciona · Falla = no funciona · N/P = no se pudo probar</div>'}`;
  if (!readonly) $$('.ck', el).forEach((row) => $$('button', row).forEach((b) => b.onclick = () => {
    const k = row.dataset.k;
    if (v[k] === b.dataset.o) delete v[k]; else v[k] = b.dataset.o;
    $$('button', row).forEach((x) => x.classList.toggle('on', v[k] === x.dataset.o));
    onChange?.(v);
  }));
  return () => ({ ...v });
}

export const MARK_TYPES = { rayon: ['Rayón', '#F59E0B'], golpe: ['Golpe / abolladura', '#F97316'], roto: ['Rotura / fisura', '#EF4444'], otro: ['Otro', '#6B7280'] };
function phoneSvg(side, marks) {
  const body = side === 'front'
    ? '<rect x="4" y="2" width="92" height="196" rx="14" fill="var(--surface)" stroke="var(--text-2)" stroke-width="2"/><rect x="10" y="10" width="80" height="180" rx="8" fill="var(--surface-2)" stroke="var(--faint)"/><circle cx="50" cy="17" r="3" fill="var(--text-2)"/>'
    : '<rect x="4" y="2" width="92" height="196" rx="14" fill="var(--surface)" stroke="var(--text-2)" stroke-width="2"/><rect x="12" y="12" width="34" height="42" rx="9" fill="var(--surface-2)" stroke="var(--faint)"/><circle cx="23" cy="24" r="6" fill="none" stroke="var(--text-2)"/><circle cx="35" cy="24" r="6" fill="none" stroke="var(--text-2)"/><circle cx="23" cy="41" r="6" fill="none" stroke="var(--text-2)"/>';
  const ms = marks.map((m, i) => ({ ...m, n: i + 1 })).filter((m) => m.side === side).map((m) => {
    const c = (MARK_TYPES[m.type] || MARK_TYPES.otro)[1];
    const x = Math.min(100, Math.max(0, Number(m.x) || 0));
    const y = Math.min(100, Math.max(0, Number(m.y) || 0));
    return `<circle cx="${x}" cy="${y * 2}" r="6" fill="${c}" stroke="#fff" stroke-width="1.5"/><text x="${x}" y="${y * 2 + 2.6}" font-size="7" text-anchor="middle" fill="#fff" font-family="Arial" font-weight="700">${m.n}</text>`;
  }).join('');
  return `<svg class="phone" data-side="${side}" viewBox="0 0 100 200" width="110">${body}${ms}</svg>`;
}
export function diagramWidget(el, marks = [], { readonly = false, onChange } = {}) {
  let list = marks.map((m) => ({ ...m }));
  let type = 'rayon';
  const draw = () => {
    el.innerHTML = `${readonly ? '' : `<div class="row wrap" style="margin-bottom:10px"><span class="small muted">Tipo de daño:</span>${Object.entries(MARK_TYPES).map(([k, [l, c]]) => `<button type="button" class="chip ${k === type ? 'on' : ''}" data-t="${k}"><span style="width:9px;height:9px;border-radius:50%;background:${c}"></span>${l}</button>`).join('')}</div>`}
    <div class="diagram"><div class="ph-side">Frente${phoneSvg('front', list)}</div><div class="ph-side">Dorso${phoneSvg('back', list)}</div>
    <div class="marks-legend">${list.length ? list.map((m, i) => { const [l, c] = MARK_TYPES[m.type] || MARK_TYPES.otro; return `<div class="mk"><span class="n" style="background:${c}">${i + 1}</span><span style="min-width:120px">${l} <span class="muted small">(${m.side === 'front' ? 'frente' : 'dorso'})</span></span>${readonly ? (m.note ? `<span class="muted">${esc(m.note)}</span>` : '') : `<input class="mnote" data-i="${i}" placeholder="Detalle (opcional)" value="${esc(m.note || '')}" style="height:30px"><button type="button" class="btn sm ghost icon" data-del="${i}">${icon('x', 14)}</button>`}</div>`; }).join('') : `<div class="muted small">${readonly ? 'Sin daños marcados' : 'Tocá el dibujo para marcar rayones, golpes o roturas.'}</div>`}</div></div>`;
    if (readonly) return;
    $$('[data-t]', el).forEach((b) => b.onclick = () => { type = b.dataset.t; draw(); });
    $$('svg.phone', el).forEach((svg) => svg.onclick = (e) => {
      const r = svg.getBoundingClientRect();
      list.push({ side: svg.dataset.side, x: Math.round(((e.clientX - r.left) / r.width) * 100), y: Math.round(((e.clientY - r.top) / r.height) * 100), type });
      draw(); onChange?.(list);
    });
    $$('[data-del]', el).forEach((b) => b.onclick = () => { list.splice(Number(b.dataset.del), 1); draw(); onChange?.(list); });
    $$('.mnote', el).forEach((inp) => inp.oninput = () => { list[Number(inp.dataset.i)].note = inp.value; onChange?.(list); });
  };
  draw();
  return () => list.map((m) => ({ ...m }));
}

// Patrón de desbloqueo 3x3 (se guarda como "1-5-9-6")
export function patternWidget(el, value = '', { readonly = false, onChange } = {}) {
  let seq = String(value || '').split('-').map(Number).filter((n) => n >= 1 && n <= 9);
  const center = (n) => { const i = n - 1; return [12 + (i % 3) * 54 + 22, 12 + Math.floor(i / 3) * 54 + 22]; };
  const draw = () => {
    const pts = seq.map(center);
    el.innerHTML = `<div class="row" style="align-items:flex-start;gap:14px"><div class="pattern">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<div class="pd ${seq.includes(n) ? 'on' : ''}" data-n="${n}">${seq.includes(n) ? seq.indexOf(n) + 1 : ''}</div>`).join('')}
      <svg width="174" height="174"><polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="#A78BFA" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" opacity=".8"/></svg></div>
      <div class="small muted">${seq.length ? `Secuencia: <b>${seq.join(' → ')}</b>` : readonly ? 'Sin patrón' : 'Tocá los puntos en orden.'}${readonly ? '' : `<br><button type="button" class="btn sm mt-s" data-clear>${icon('refresh', 14)} Borrar</button>`}</div></div>`;
    if (readonly) return;
    $$('.pd', el).forEach((d) => d.onclick = () => { const n = Number(d.dataset.n); if (!seq.includes(n)) { seq.push(n); draw(); onChange?.(seq.join('-')); } });
    $('[data-clear]', el).onclick = () => { seq = []; draw(); onChange?.(''); };
  };
  draw();
  return () => seq.join('-');
}

// Selector de precios de la lista para un modelo. onPick(precio)
export async function pricePicker(el, modelId, { selected = [], onToggle } = {}) {
  if (!modelId) { el._tok = (el._tok || 0) + 1; el.innerHTML = '<div class="small muted">Elegí marca y modelo para ver los precios cargados.</div>'; return; }
  const tok = el._tok = (el._tok || 0) + 1;
  if (!el.querySelector('.chip')) el.innerHTML = '<div class="small muted">Cargando precios…</div>';
  const list = await api.get('/catalog/quote' + qs({ model_id: modelId })).catch(() => []);
  if (el._tok !== tok) return list;
  if (!list.length) { el.innerHTML = '<div class="small muted">No hay precios cargados para este modelo. Podés cargarlos en <a href="#/precios">Lista de precios</a> o agregar ítems a mano.</div>'; return; }
  el.innerHTML = `<div class="row wrap">${list.map((p) => `<button type="button" class="chip ${selected.includes(p.id) ? 'on' : ''}" data-id="${p.id}">${esc(p.service_name)}${p.variant ? ` · ${esc(p.variant)}` : ''} <span class="p">${money(p.price)}</span></button>`).join('')}</div>`;
  $$('.chip', el).forEach((c) => c.onclick = () => { const p = list.find((x) => String(x.id) === c.dataset.id); c.classList.toggle('on'); onToggle?.(p, c.classList.contains('on')); });
  return list;
}

// Selector de producto del stock (modal interno)
export function productSearch(el, { kind, onPick, forModel = '' }) {
  el.innerHTML = `<div class="search" style="max-width:none">${icon('search')}<input placeholder="Buscar en stock…"></div><div class="list mt-s" style="max-height:320px;overflow:auto;border:1px solid var(--border);border-radius:10px"></div>`;
  const input = $('input', el), out = $('.list', el);
  const fm = String(forModel || '').trim().toLowerCase(); const fw = fm.split(/\s+/);
  const keys = fm ? [fm, fw.length > 1 && /\d/.test(fw.slice(1).join(' ')) ? fw.slice(1).join(' ') : null].filter(Boolean) : [];
  const fits = (p) => keys.some((k) => `${p.compatible || ''} ${p.name}`.toLowerCase().includes(k));
  if (fm) input.placeholder = `Buscar en stock (primero lo compatible con ${forModel})…`;
  const run = debounce(async () => {
    const list = await api.get('/products' + qs({ kind, q: input.value.trim(), for: forModel })).catch(() => []);
    out.innerHTML = list.slice(0, 60).map((p) => `<div class="li click" data-id="${p.id}"><div class="grow"><div class="t1">${esc(p.name)}${fits(p) ? ' <span class="badge ok">Compatible</span>' : ''}</div><div class="t2">${esc([p.category, p.compatible].filter(Boolean).join(' · '))}</div></div><span class="badge ${p.stock <= 0 ? 'danger' : p.stock <= p.min_stock ? 'warn' : 'ok'}">Stock ${p.stock}</span><b class="num">${money(p.price)}</b></div>`).join('') || '<div class="empty">Sin productos</div>';
    $$('.li', out).forEach((li) => li.onclick = () => onPick(list.find((p) => String(p.id) === li.dataset.id)));
  }, 200);
  input.oninput = run; run();
}
